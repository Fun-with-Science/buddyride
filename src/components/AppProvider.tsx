"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { TabKey } from "./TabBar";
import { CRASH_HOLD_MS, CRASH_TILT_DEG, EMPTY_RIDER, INDIA_CENTER, RECOVERY_TILT_DEG } from "@/lib/profile";
import { bearer, supabase, supabaseReady } from "@/lib/supabase";
import { addRide, listRides, loadAccount, saveContacts, saveProfile, type RideRow } from "@/lib/account";
import type { RiderProfile } from "@/lib/types";
import type { ChatTurn, CompanionAction, CompanionContext, CompanionReply, LatLng, NavRoute } from "@/lib/companion-types";
import { crashGuard, hasNativeCrashGuard, hasNativeWakeWord, installNativeLinks, messenger, nativeRecognizer, startNativeWake, type Rec } from "@/lib/native";
import { hasRideVoice, onRideHeard, pauseRideVoice, resumeRideVoice } from "@/lib/rideVoice";
import { matchWake } from "@/lib/wake";
import { spotifyCommand, spotifyConnected, spotifyNowPlaying, spotifyPlaySearch } from "@/lib/spotify";
import { api } from "@/lib/api";

/* ------------------------------------------------------------------ types */

export type Prefs = {
  companionName: string;
  callMe: string;
  voice: string;
  speak: boolean;
  handsFree: boolean;
  checkInMins: number;
};
export type Connectors = { youtube: boolean; whatsapp: boolean; phone: boolean; maps: boolean; weather: boolean };
export type Notice = { id: string; at: string; title: string; body: string; kind: "alert" | "companion" | "system" | "ride"; read: boolean; href?: string };
export type NowPlaying = { source: "spotify" | "player"; id: string; title: string; artist: string; art?: string; playing: boolean; progressMs: number; durationMs: number; full: string; preview: boolean } | null;
export type MediaCmd = "pause" | "resume" | "next" | "previous" | "stop";
type Track = { id: string; title: string; artist: string; art?: string; src: string };
// 0.1 s of silence, played on the first tap so later songs may start without a tap (mobile autoplay rules).
const SILENCE = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA";
const ytFull = (q: string) => `https://music.youtube.com/search?q=${encodeURIComponent(q)}`;
export type CompanionState = "idle" | "listening" | "thinking" | "speaking";
export type ChatMsg = ChatTurn & { id: string; event?: boolean; error?: boolean };

const DEFAULT_PREFS: Prefs = { companionName: "Ridey", callMe: "Boss", voice: "krishna", speak: true, handsFree: true, checkInMins: 20 };
const DEFAULT_CONNECTORS: Connectors = { youtube: true, whatsapp: true, phone: true, maps: true, weather: true };
const now = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);

const SEED_NOTICES: Notice[] = [
  { id: "n1", at: new Date(Date.now() - 5 * 60_000).toISOString(), title: "Phone Mode is ready", body: "Start a ride and keep the phone on the handlebar. We watch for falls.", kind: "system", read: false },
  { id: "n2", at: new Date(Date.now() - 60 * 60_000).toISOString(), title: "Add your family’s numbers", body: "Your companion can call or WhatsApp them only after you add their numbers.", kind: "system", read: false, href: "/?tab=account" },
];

/* ------------------------------------------------------------- speech bits */

/** Two soft notes, like a voice assistant saying "I'm listening". */
function chime() {
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!AC) return;
    const ctx = new AC();
    [[660, 0], [990, 0.11]].forEach(([f, t]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.25);
    });
    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch { /* no audio */ }
}

function newRecognizer(): Rec | null {
  if (typeof window === "undefined") return null;
  const native = nativeRecognizer();
  if (native) return native;
  const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = W.SpeechRecognition || W.webkitSpeechRecognition;
  return C ? new C() : null;
}
export const speechSupported = () => !!newRecognizer();

/* ----------------------------------------------------------------- context */

export type AuthStatus = "loading" | "signedOut" | "onboarding" | "ready";
export type OnboardingData = { name: string; callMe: string; phone: string; age: number; bloodGroup: string; allergies: string; conditions: string; contacts: RiderProfile["contacts"]; companionName: string; voice: string };

type Ctx = {
  hydrated: boolean;
  auth: { status: AuthStatus; email: string | null; userId: string | null };
  signOut: () => Promise<void>;
  completeOnboarding: (d: OnboardingData) => Promise<void>;
  place: string;
  rides: RideRow[]; refreshRides: () => void;
  tab: TabKey; setTab: (t: TabKey) => void;
  profile: RiderProfile; setProfile: (p: RiderProfile) => void;
  prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void;
  connectors: Connectors; setConnector: (k: keyof Connectors, v: boolean) => void;
  spotifyOn: boolean; refreshSpotify: () => void;
  noticesOpen: boolean; setNoticesOpen: (open: boolean) => void;
  notices: Notice[]; unread: number; notify: (n: Omit<Notice, "id" | "at" | "read">) => void; markAllRead: () => void; clearNotices: () => void;
  riding: boolean; rideStart: number | null; setRiding: (on: boolean) => void;
  here: LatLng; hereKnown: boolean; accuracy: number | null; speedKmh: number | null; geoError: string | null;
  nav: NavRoute | null; navStep: number; setNav: (r: NavRoute | null) => void; nextStep: () => void;
  nowPlaying: NowPlaying; media: (cmd: MediaCmd) => void; seek: (fraction: number) => void; mediaError: string | null; unlockAudio: () => void;
  companion: { open: boolean; state: CompanionState; messages: ChatMsg[]; interim: string; wakeListening: boolean; hot: boolean };
  openCompanion: (listen?: boolean) => void; closeCompanion: () => void;
  ask: (text: string, opts?: { event?: boolean }) => Promise<void>;
  listen: () => void; stopVoice: () => void; speak: (text: string) => Promise<void>;
};

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp must be inside AppProvider");
  return c;
};

function usePersisted<T>(key: string, initial: T, hydrated: boolean, setHydrated?: () => void): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(initial);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        setV(Array.isArray(initial) ? parsed : ({ ...(initial as object), ...parsed } as T));
      }
    } catch { /* ignore */ }
    loaded.current = true;
    setHydrated?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (loaded.current && hydrated) localStorage.setItem(key, JSON.stringify(v));
  }, [key, v, hydrated]);
  return [v, setV];
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const markHydrated = useCallback(() => setHydrated(true), []);

  const [profile, setProfileLocal] = usePersisted<RiderProfile>("buddyride.profile", EMPTY_RIDER, hydrated);
  const [prefs, setPrefsState] = usePersisted<Prefs>("buddyride.prefs", DEFAULT_PREFS, hydrated);
  const [connectors, setConnectors] = usePersisted<Connectors>("accidiox.connectors", DEFAULT_CONNECTORS, hydrated);
  const [notices, setNotices] = usePersisted<Notice[]>("buddyride.notices", SEED_NOTICES, hydrated, markHydrated);

  const [tab, setTab] = useState<TabKey>("home");
  const [riding, setRidingState] = useState(false);
  const [rideStart, setRideStart] = useState<number | null>(null);
  const [nav, setNavState] = useState<NavRoute | null>(null);
  const [navStep, setNavStep] = useState(0);
  const [spotifyOn, setSpotifyOn] = useState(false);
  const [spotifyNp, setSpotifyNp] = useState<NowPlaying>(null);
  const [player, setPlayer] = useState<{ track: Track; playing: boolean; progressMs: number; durationMs: number } | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [cState, setCState] = useState<CompanionState>("idle");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [interim, setInterim] = useState("");
  const [wakeListening, setWakeListening] = useState(false);
  // "Hey Ridey" was heard; the mic is waiting for the rider's request.
  const [wakeHot, setWakeHot] = useState(false);

  // ---------------------------------------------------------- tab from URL
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab") as TabKey | null;
    if (t && ["home", "rides", "map", "family", "account"].includes(t)) setTab(t);
    installNativeLinks();
    setSpotifyOn(spotifyConnected());
  }, []);
  const refreshSpotify = useCallback(() => setSpotifyOn(spotifyConnected()), []);

  // ---------------------------------------------------------- account (Supabase)
  const [authStatus, setAuthStatus] = useState<AuthStatus>(supabaseReady ? "loading" : "signedOut");
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [rides, setRides] = useState<RideRow[]>([]);
  const userRef = useRef<{ id: string; email: string } | null>(null);
  userRef.current = user;

  const applyAccount = useCallback(async (u: { id: string; email: string }) => {
    try {
      const a = await loadAccount(u.id, u.email);
      setProfileLocal(a.profile);
      setPrefsState((p) => ({ ...p, companionName: a.companionName, voice: a.voice, callMe: a.callMe }));
      setAuthStatus(a.onboarded ? "ready" : "onboarding");
      listRides(u.id).then(setRides).catch(() => {});
    } catch {
      // Offline: keep what this phone remembers and let the rider in.
      setAuthStatus((s) => (s === "loading" ? "ready" : s));
    }
  }, [setProfileLocal, setPrefsState]);

  useEffect(() => {
    if (!supabaseReady) return;
    const db = supabase();
    let alive = true;
    db.auth.getSession().then(({ data }) => {
      if (!alive) return;
      const u = data.session?.user;
      if (u) { setUser({ id: u.id, email: u.email ?? "" }); applyAccount({ id: u.id, email: u.email ?? "" }); }
      else setAuthStatus("signedOut");
    });
    const { data: sub } = db.auth.onAuthStateChange((event, session) => {
      const u = session?.user;
      if (event === "SIGNED_IN" && u && userRef.current?.id !== u.id) {
        setUser({ id: u.id, email: u.email ?? "" });
        setAuthStatus("loading");
        applyAccount({ id: u.id, email: u.email ?? "" });
      }
      if (event === "SIGNED_OUT") { setUser(null); setAuthStatus("signedOut"); }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [applyAccount]);

  const signOut = useCallback(async () => {
    await supabase().auth.signOut().catch(() => {});
    setProfileLocal(EMPTY_RIDER);
    setRides([]);
    setUser(null);
    setAuthStatus("signedOut");
  }, [setProfileLocal]);

  // Profile edits save to the account a moment after the rider stops typing.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setProfile = useCallback((p: RiderProfile) => {
    setProfileLocal(p);
    const u = userRef.current;
    if (!u) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveProfile(u.id, { profile: p }).catch(() => {});
      saveContacts(u.id, p.contacts).catch(() => {});
    }, 900);
  }, [setProfileLocal]);

  const completeOnboarding = useCallback(async (d: OnboardingData) => {
    const u = userRef.current;
    if (!u) throw new Error("Please sign in again");
    const next: RiderProfile = {
      id: u.id, name: d.name.trim(), initials: d.name.trim().split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase(),
      age: d.age, bloodGroup: d.bloodGroup, allergies: d.allergies.trim(), conditions: d.conditions.trim(), contacts: d.contacts,
    };
    await saveProfile(u.id, { profile: next, callMe: d.callMe.trim(), phone: d.phone.trim(), companionName: d.companionName.trim() || "Ridey", voice: d.voice, onboarded: true });
    await saveContacts(u.id, d.contacts);
    setProfileLocal(next);
    setPrefsState((p) => ({ ...p, callMe: d.callMe.trim() || d.name.split(" ")[0], companionName: d.companionName.trim() || "Ridey", voice: d.voice }));
    setAuthStatus("ready");
  }, [setProfileLocal, setPrefsState]);

  const refreshRides = useCallback(() => {
    const u = userRef.current;
    if (u) listRides(u.id).then(setRides).catch(() => {});
  }, []);

  // ---------------------------------------------------------- location
  const [here, setHere] = useState<LatLng>(INDIA_CENTER);
  const [hereKnown, setHereKnown] = useState(false);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  // Location is always on while the app is open (that's how the header and map know where
  // you are); GPS-grade accuracy only while riding, navigating or on the map.
  const precise = riding || !!nav || tab === "map";
  useEffect(() => {
    if (authStatus !== "ready" || !("geolocation" in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setHereKnown(true);
        setAccuracy(Math.round(p.coords.accuracy));
        setSpeedKmh(p.coords.speed == null ? null : Math.round(p.coords.speed * 3.6));
        setGeoError(null);
      },
      (e) => setGeoError(e.code === e.PERMISSION_DENIED ? "Location blocked" : "No GPS fix"),
      { enableHighAccuracy: precise, maximumAge: precise ? 2000 : 30000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [precise, authStatus]);

  // Place name for the header and the companion ("Zoo Road, Guwahati").
  const [place, setPlace] = useState("");
  const placeAt = useRef<LatLng | null>(null);
  useEffect(() => {
    if (!hereKnown) return;
    const last = placeAt.current;
    if (last && Math.hypot((last.lat - here.lat) * 111_000, (last.lng - here.lng) * 111_000) < 400) return;
    placeAt.current = here;
    fetch(api(`/api/where?lat=${here.lat.toFixed(5)}&lng=${here.lng.toFixed(5)}`))
      .then((r) => r.json())
      .then((j: { short?: string; city?: string }) => { if (j.short || j.city) setPlace(j.short || j.city || ""); })
      .catch(() => {});
  }, [here, hereKnown]);

  // Distance ridden, from GPS fixes during the ride (jumps from poor fixes are ignored).
  const rideDist = useRef(0);
  const ridePrev = useRef<LatLng | null>(null);
  const rideStartPlace = useRef("");
  useEffect(() => {
    if (!riding || !hereKnown || (accuracy != null && accuracy > 60)) return;
    const prev = ridePrev.current;
    ridePrev.current = here;
    if (!prev) return;
    const d = Math.hypot((prev.lat - here.lat) * 111_000, (prev.lng - here.lng) * 111_000 * Math.cos((here.lat * Math.PI) / 180));
    if (d > 3 && d < 500) rideDist.current += d;
  }, [here, hereKnown, riding, accuracy]);

  // advance navigation steps as the rider passes each turn
  useEffect(() => {
    if (!nav || !hereKnown) return;
    const s = nav.steps[navStep + 1];
    if (!s) return;
    const d = Math.hypot((s.lat - here.lat) * 111_000, (s.lng - here.lng) * 111_000 * Math.cos((here.lat * Math.PI) / 180));
    if (d < 35) setNavStep((i) => Math.min(i + 1, nav.steps.length - 1));
  }, [here, hereKnown, nav, navStep]);

  // ---------------------------------------------------------- notifications
  const notify = useCallback((n: Omit<Notice, "id" | "at" | "read">) => {
    setNotices((list) => [{ ...n, id: uid(), at: now(), read: false }, ...list].slice(0, 60));
  }, [setNotices]);
  const markAllRead = useCallback(() => setNotices((l) => l.map((n) => ({ ...n, read: true }))), [setNotices]);
  const clearNotices = useCallback(() => setNotices([]), [setNotices]);
  const unread = notices.filter((n) => !n.read).length;
  // The bell opens a sheet; closing it counts as having read everything.
  const [noticesOpen, setNoticesOpenState] = useState(false);
  const setNoticesOpen = useCallback((o: boolean) => {
    setNoticesOpenState((was) => {
      if (was && !o) setNotices((l) => l.map((n) => ({ ...n, read: true })));
      return o;
    });
  }, [setNotices]);

  // ---------------------------------------------------------- music
  // Spotify (when connected): poll what is really playing. A track paused for over two
  // minutes drops out of the island so it never shows a song that isn't playing.
  const lastPlayingAt = useRef(0);
  useEffect(() => {
    if (!spotifyOn) { setSpotifyNp(null); return; }
    let stop = false;
    const poll = async () => {
      try {
        const n = await spotifyNowPlaying();
        if (stop) return;
        if (n?.playing) lastPlayingAt.current = Date.now();
        const fresh = n && (n.playing || Date.now() - lastPlayingAt.current < 120_000);
        setSpotifyNp(fresh ? { ...n, id: n.title, source: "spotify", full: "https://open.spotify.com", preview: false } : null);
      } catch { /* not playing or token issue */ }
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => { stop = true; clearInterval(id); };
  }, [spotifyOn]);

  // Built-in player: one audio element for the whole app, so its state is the truth.
  const playerRef = useRef<HTMLAudioElement | null>(null);
  const queue = useRef<{ tracks: Track[]; i: number }>({ tracks: [], i: 0 });
  const unlocked = useRef(false);
  const getPlayer = useCallback(() => {
    if (playerRef.current) return playerRef.current;
    const a = new Audio();
    a.preload = "auto";
    const sync = () => {
      const t = queue.current.tracks[queue.current.i];
      if (!t || a.src !== t.src) return;
      setPlayer({ track: t, playing: !a.paused, progressMs: a.currentTime * 1000, durationMs: (Number.isFinite(a.duration) ? a.duration : 30) * 1000 });
    };
    a.addEventListener("play", sync);
    a.addEventListener("pause", sync);
    a.addEventListener("timeupdate", sync);
    a.addEventListener("loadedmetadata", sync);
    a.addEventListener("ended", () => {
      const q = queue.current;
      if (!q.tracks[q.i] || a.src !== q.tracks[q.i].src) return;
      if (q.i + 1 < q.tracks.length) { q.i += 1; a.src = q.tracks[q.i].src; a.play().catch(() => {}); }
      else { q.tracks = []; setPlayer(null); }
    });
    a.addEventListener("error", () => {
      if (queue.current.tracks.length) setMediaError("That song wouldn't load. Try another.");
    });
    playerRef.current = a;
    return a;
  }, []);
  const unlockAudio = useCallback(() => {
    if (unlocked.current) return;
    unlocked.current = true;
    const a = getPlayer();
    if (queue.current.tracks.length) return;
    a.src = SILENCE;
    a.play().then(() => a.pause()).catch(() => { unlocked.current = false; });
  }, [getPlayer]);
  const playTrack = useCallback((i: number) => {
    const q = queue.current;
    const t = q.tracks[i];
    if (!t) return;
    q.i = i;
    const a = getPlayer();
    a.src = t.src;
    setPlayer({ track: t, playing: true, progressMs: 0, durationMs: 30_000 });
    a.play().catch(() => setPlayer((p) => (p ? { ...p, playing: false } : p)));
  }, [getPlayer]);
  const playSearch = useCallback(async (query: string) => {
    setMediaError(null);
    const r = await fetch(api(`/api/music?q=${encodeURIComponent(query)}`));
    const j = (await r.json()) as { tracks: Track[]; error?: string };
    if (!j.tracks?.length) { setMediaError(j.error ?? `No songs found for “${query}”`); return false; }
    queue.current = { tracks: j.tracks, i: 0 };
    playTrack(0);
    return true;
  }, [playTrack]);

  const nowPlaying = useMemo<NowPlaying>(() => {
    if (player) {
      const t = player.track;
      return { source: "player", id: t.id, title: t.title, artist: t.artist, art: t.art, playing: player.playing, progressMs: player.progressMs, durationMs: player.durationMs, full: ytFull(`${t.title} ${t.artist}`), preview: true };
    }
    return spotifyNp;
  }, [player, spotifyNp]);

  const media = useCallback(async (cmd: MediaCmd) => {
    setMediaError(null);
    if (player) {
      const a = getPlayer();
      const q = queue.current;
      if (cmd === "pause") a.pause();
      else if (cmd === "resume") a.play().catch(() => setMediaError("Tap play to start the song."));
      else if (cmd === "next") { if (q.i + 1 < q.tracks.length) playTrack(q.i + 1); }
      else if (cmd === "previous") { if (a.currentTime > 3 || q.i === 0) a.currentTime = 0; else playTrack(q.i - 1); }
      else { a.pause(); q.tracks = []; setPlayer(null); }
      return;
    }
    if (!spotifyNp) return;
    const c = cmd === "stop" ? "pause" : cmd;
    setSpotifyNp((n) => (n ? { ...n, playing: c === "pause" ? false : c === "resume" ? true : n.playing } : n));
    if (cmd === "stop") setSpotifyNp(null);
    try {
      await spotifyCommand(c);
    } catch (e) {
      setMediaError(e instanceof Error ? e.message : "Spotify didn't respond");
    }
  }, [player, spotifyNp, getPlayer, playTrack]);
  const seek = useCallback((fraction: number) => {
    const a = playerRef.current;
    if (!player || !a || !Number.isFinite(a.duration)) return;
    a.currentTime = Math.max(0, Math.min(1, fraction)) * a.duration;
  }, [player]);

  // ---------------------------------------------------------- voice output
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopVoice = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    recRef.current?.abort();
    setCState("idle");
    setInterim("");
  }, []);

  const speak = useCallback(async (text: string) => {
    if (!prefs.speak || !text) return;
    audioRef.current?.pause();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    setCState("speaking");
    const music = playerRef.current;
    if (music && !music.paused) music.volume = 0.25;
    const done = () => {
      if (music) music.volume = 1;
      setCState((s) => (s === "speaking" ? "idle" : s));
    };
    // Stream the voice: the audio starts as soon as its first part arrives.
    const ok = await new Promise<boolean>((resolve) => {
      const a = new Audio(api(`/api/tts?voice=${encodeURIComponent(prefs.voice)}&text=${encodeURIComponent(text.slice(0, 600))}`));
      audioRef.current = a;
      let started = false;
      a.onplaying = () => { started = true; };
      a.onended = () => resolve(true);
      a.onpause = () => resolve(true); // stopped because a newer answer started
      a.onerror = () => resolve(started);
      a.play().catch(() => resolve(false));
    });
    if (!ok && typeof speechSynthesis !== "undefined") {
      // Fallback: the phone's own voice.
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "en-IN";
        u.onend = () => resolve();
        u.onerror = () => resolve();
        speechSynthesis.speak(u);
      });
    }
    done();
  }, [prefs.speak, prefs.voice]);

  // ---------------------------------------------------------- actions from the companion
  const runActions = useCallback(async (actions: CompanionAction[]) => {
    for (const a of actions) {
      switch (a.type) {
        case "navigate":
          setNavState(a.route);
          setNavStep(0);
          // Do it, don't just talk about it: close the chat and show the route.
          setOpen(false);
          setTab("map");
          if (window.location.pathname !== "/") router.push("/");
          notify({ kind: "companion", title: `Navigating to ${a.route.destination}`, body: `${(a.route.distanceM / 1000).toFixed(1)} km · about ${Math.round(a.route.durationS / 60)} min` });
          break;
        case "stop_navigation":
          setNavState(null);
          break;
        case "play_music":
          setOpen(false);
          if (a.app === "youtube") {
            window.open(ytFull(a.query), "_blank", "noopener");
            notify({ kind: "companion", title: "Opened YouTube Music", body: a.query });
          } else if (a.app === "spotify" && spotifyConnected()) {
            try {
              if (player) media("stop");
              const t = await spotifyPlaySearch(a.query);
              lastPlayingAt.current = Date.now();
              setSpotifyNp({ source: "spotify", id: t.title, title: t.title, artist: t.artist, playing: true, progressMs: 0, durationMs: 0, full: "https://open.spotify.com", preview: false });
            } catch (e) {
              setMediaError(e instanceof Error ? e.message : "Spotify didn't respond");
            }
          } else {
            await playSearch(a.query).catch(() => setMediaError("Music search didn't answer"));
          }
          break;
        case "media":
          media(a.command);
          break;
        case "call":
          notify({ kind: "companion", title: `Calling ${a.name}`, body: a.phone });
          setOpen(false);
          messenger.call(a.phone).catch(() => { window.location.href = `tel:${a.phone.replace(/[^\d+]/g, "")}`; });
          break;
        case "sms":
          messenger.sms([a.phone], a.text)
            .then((r) => notify({ kind: "companion", title: r.direct ? `Message sent to ${a.name}` : `Message to ${a.name}`, body: a.text }))
            .catch(() => notify({ kind: "alert", title: `Couldn't text ${a.name}`, body: "Allow SMS for BuddyRide in the phone's settings." }));
          break;
        case "whatsapp": {
          // Sent automatically by the server (Twilio). If that isn't set up, open WhatsApp with the message ready.
          const openChat = () => {
            const digits = a.phone.replace(/\D/g, "");
            window.open(`https://wa.me/${digits}?text=${encodeURIComponent(a.text)}`, "_blank", "noopener");
            notify({ kind: "companion", title: `WhatsApp to ${a.name}`, body: a.text });
          };
          bearer()
            .then((auth) => fetch(api("/api/notify"), { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ phone: a.phone, text: a.text, via: "whatsapp" }) }))
            .then((r) => (r.ok ? notify({ kind: "companion", title: `WhatsApp sent to ${a.name}`, body: a.text }) : openChat()))
            .catch(openChat);
          break;
        }
        case "sos":
          setOpen(false);
          router.push(`/crash?voice=1&reason=${encodeURIComponent(a.reason)}`);
          break;
        case "open":
          setOpen(false);
          if (a.screen === "settings") router.push("/settings");
          else if (a.screen === "notifications") setNoticesOpen(true);
          else setTab(a.screen as TabKey);
          break;
      }
    }
  }, [media, notify, router, player, playSearch, setNoticesOpen]);

  // ---------------------------------------------------------- talking to the companion
  const msgsRef = useRef<ChatMsg[]>([]);
  msgsRef.current = messages;
  const busy = useRef(false);

  const buildContext = useCallback((): CompanionContext => ({
    riding,
    rideMinutes: rideStart ? Math.round((Date.now() - rideStart) / 60000) : 0,
    location: hereKnown ? here : null,
    place: place || "unknown (location not shared yet)",
    callMe: prefs.callMe,
    companionName: prefs.companionName,
    contacts: profile.contacts,
    connectors: { spotify: spotifyConnected(), youtube: connectors.youtube, whatsapp: connectors.whatsapp, phone: connectors.phone, weather: connectors.weather },
    nowPlaying: nowPlaying ? `${nowPlaying.title} · ${nowPlaying.artist}` : null,
    navigatingTo: nav?.destination ?? null,
    localTime: new Date().toLocaleString("en-IN", { weekday: "long", hour: "numeric", minute: "2-digit" }),
  }), [riding, rideStart, here, hereKnown, place, prefs.callMe, prefs.companionName, profile.contacts, connectors, nowPlaying, nav]);

  // The latest question wins: asking again stops the old voice and drops the old answer,
  // so two replies never talk over each other.
  const askSeq = useRef(0);
  const askCtrl = useRef<AbortController | null>(null);
  const askingUser = useRef(false);
  const ask = useCallback(async (text: string, opts?: { event?: boolean }) => {
    const t = text.trim();
    if (!t) return;
    // App events (ride started, check-ins) never interrupt the rider's own question.
    if (opts?.event && askingUser.current) return;
    const mine = ++askSeq.current;
    askCtrl.current?.abort();
    const ctrl = new AbortController();
    askCtrl.current = ctrl;
    audioRef.current?.pause();
    audioRef.current = null;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    askingUser.current = !opts?.event;
    busy.current = true;
    const userMsg: ChatMsg = { id: uid(), role: "user", text: t, event: opts?.event };
    const history = [...msgsRef.current, userMsg];
    setMessages(history);
    setCState("thinking");
    setInterim("");
    try {
      const r = await fetch(api("/api/companion"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.map(({ role, text }) => ({ role, text })), context: buildContext() }),
        signal: ctrl.signal,
      });
      const j = (await r.json()) as CompanionReply & { error?: string };
      if (mine !== askSeq.current) return; // a newer question took over
      const reply = j.reply || j.error || "Sorry, I didn't catch that.";
      setMessages((m) => [...m, { id: uid(), role: "assistant", text: reply, error: !r.ok }]);
      if (opts?.event) notify({ kind: "companion", title: `${prefs.companionName} checked in`, body: reply });
      busy.current = false;
      await runActions(j.actions ?? []);
      if (mine !== askSeq.current) return;
      await speak(reply);
    } catch {
      if (mine !== askSeq.current || ctrl.signal.aborted) return;
      setMessages((m) => [...m, { id: uid(), role: "assistant", text: "I can't reach the internet right now.", error: true }]);
      busy.current = false;
    } finally {
      if (mine === askSeq.current) askingUser.current = false;
    }
    if (mine === askSeq.current) setCState((s) => (s === "thinking" ? "idle" : s));
  }, [buildContext, notify, prefs.companionName, runActions, speak]);

  // ---------------------------------------------------------- listening (push to talk)
  const recRef = useRef<Rec | null>(null);
  const listen = useCallback(() => {
    stopVoice();
    const rec = newRecognizer();
    if (!rec) {
      setMessages((m) => [...m, { id: uid(), role: "assistant", text: "Voice input needs Chrome or Edge. You can type below.", error: true }]);
      return;
    }
    recRef.current = rec;
    rec.lang = "en-IN";
    rec.continuous = false;
    rec.interimResults = true;
    let finalText = "";
    rec.onresult = (e) => {
      let s = "";
      for (let i = 0; i < e.results.length; i++) {
        s += e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText = s;
      }
      setInterim(s);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setMessages((m) => [...m, { id: uid(), role: "assistant", text: "The microphone is blocked. Allow it in Settings, Permissions.", error: true }]);
      }
    };
    rec.onend = () => {
      recRef.current = null;
      setCState((s) => (s === "listening" ? "idle" : s));
      const said = finalText.trim();
      if (said) ask(said);
      else setInterim("");
    };
    setCState("listening");
    try { rec.start(); } catch { setCState("idle"); }
  }, [ask, stopVoice]);

  // Stable handles, so background listeners don't restart every time GPS moves.
  const askRef = useRef(ask);
  askRef.current = ask;
  const listenRef = useRef(listen);
  listenRef.current = listen;

  const openCompanion = useCallback((andListen = false) => {
    unlockAudio();
    setOpen(true);
    if (andListen) setTimeout(listen, 150);
  }, [listen, unlockAudio]);
  const closeCompanion = useCallback(() => {
    setOpen(false);
    recRef.current?.abort();
    setCState((s) => (s === "listening" ? "idle" : s));
  }, []);

  // ---------------------------------------------------------- "Hey Ridey", always listening
  // Like "Hey Siri": while the app is open and the companion is idle, the phone listens for
  // its name. It answers by voice without opening the chat: "Hey Ridey" gives a soft chime
  // and listens; "Hey Ridey, take me home" runs the command straight away.
  useEffect(() => {
    const active = authStatus === "ready" && prefs.handsFree && cState === "idle" && !open;
    if (!active) { setWakeListening(false); return; }
    const name = prefs.companionName;
    let done = false;
    let lastPartial = 0;
    let wakeTimer: ReturnType<typeof setTimeout> | undefined;
    let hotTimer: ReturnType<typeof setTimeout> | undefined;
    let hotUntil = 0;

    // "Hey Ridey" alone: chime and keep this same microphone open for the next sentence,
    // like Siri. No switching to another recognizer, so nothing is lost and there's no delay.
    const goHot = () => {
      hotUntil = Date.now() + 7000;
      chime();
      setWakeHot(true);
      setInterim("");
      clearTimeout(hotTimer);
      hotTimer = setTimeout(() => { hotUntil = 0; setWakeHot(false); setInterim(""); }, 7000);
    };
    const fire = async (command: string, stop: () => Promise<void> | void) => {
      if (done) return;
      if (!command) { goHot(); return; }
      done = true;
      clearTimeout(hotTimer);
      clearTimeout(wakeTimer);
      setWakeHot(false);
      await stop();
      unlockAudio();
      askRef.current(command);
    };
    // Every phrase the microphone hears, from whichever listener is running. Phones keep
    // listening a while after you stop talking, so once the words stop changing for about a
    // second we act on them instead of waiting for the phone to finish.
    let settle: ReturnType<typeof setTimeout> | undefined;
    const heard = (text: string, final: boolean, stop: () => Promise<void> | void) => {
      if (done || !text) return;
      clearTimeout(settle);
      if (hotUntil > Date.now()) {
        setInterim(text);
        hotUntil = Date.now() + 7000; // still talking: keep the window open
        const go = () => fire(matchWake(text, name) ?? text.trim(), stop);
        if (final) go();
        else settle = setTimeout(go, 1100);
        return;
      }
      const command = matchWake(text, name);
      if (command === null) return;
      clearTimeout(wakeTimer);
      if (final) { fire(command, stop); return; }
      lastPartial = Date.now();
      if (command) {
        // "Hey Ridey, take me home" as one phrase: run it when the rider stops talking.
        setWakeHot(true);
        setInterim(command);
        settle = setTimeout(() => fire(command, stop), 1100);
      } else {
        // Just the name so far: if the rider pauses, chime and listen for the request.
        wakeTimer = setTimeout(() => { if (!done && hotUntil < Date.now() && Date.now() - lastPartial >= 750) goHot(); }, 800);
      }
    };
    const cleanupHot = () => { clearTimeout(wakeTimer); clearTimeout(hotTimer); clearTimeout(settle); setWakeHot(false); };

    // Android app during a ride: the ride service listens, even with the screen off.
    if (riding && hasRideVoice()) {
      let handle: { remove(): void } | null = null;
      resumeRideVoice();
      onRideHeard((text, final) => heard(text, final, pauseRideVoice))
        .then((h) => { handle = h; setWakeListening(true); if (done) h.remove(); });
      return () => {
        done = true;
        cleanupHot();
        handle?.remove();
        // The app is about to talk or listen itself: free the mic and stop hearing ourselves.
        pauseRideVoice();
        setWakeListening(false);
      };
    }

    // Android app, not riding: native loop while the app is open.
    if (hasNativeWakeWord()) {
      let stopNative: (() => Promise<void>) | null = null;
      const stop = () => stopNative?.();
      startNativeWake("en-IN", (text, final) => heard(text, final, stop))
        .then((s) => { stopNative = s; setWakeListening(true); if (done) s(); })
        .catch(() => setWakeListening(false));
      return () => { done = true; cleanupHot(); stopNative?.(); setWakeListening(false); };
    }

    // Browser / iPhone web app: the browser's own speech recognition.
    const rec = newRecognizer();
    if (!rec) return;
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      heard(r[0].transcript, r.isFinal, () => rec.abort());
    };
    rec.onerror = () => {};
    rec.onend = () => { if (!done) { try { rec.start(); } catch { /* restarting */ } } };
    const begin = () => { try { rec.start(); setWakeListening(true); } catch { /* mic busy */ } };
    // Browsers ask for the mic; do that after the rider's first tap, not the moment the page opens.
    const kick = () => { if (!done) { sessionStorage.setItem("buddyride.tapped", "1"); begin(); } };
    if (sessionStorage.getItem("buddyride.tapped")) begin();
    else window.addEventListener("pointerdown", kick, { once: true });
    return () => { done = true; cleanupHot(); window.removeEventListener("pointerdown", kick); rec.abort(); setWakeListening(false); };
  }, [authStatus, prefs.handsFree, prefs.companionName, cState, open, unlockAudio, riding]);

  // ---------------------------------------------------------- ride + check-ins
  const setRiding = useCallback((on: boolean) => {
    if (on) {
      setRideStart(Date.now());
      setRidingState(true);
      rideDist.current = 0;
      ridePrev.current = null;
      rideStartPlace.current = place;
      notify({ kind: "ride", title: "Ride started", body: "Crash watch is on." });
      setTimeout(() => askRef.current("[event] ride_started", { event: true }), 600);
    } else {
      const end = Date.now();
      const mins = rideStart ? Math.max(1, Math.round((end - rideStart) / 60000)) : 0;
      const km = rideDist.current / 1000;
      setRidingState(false);
      setRideStart(null);
      notify({ kind: "ride", title: "Ride finished · no incidents", body: `${mins} min${km >= 0.1 ? ` · ${km.toFixed(1)} km` : ""}` });
      askRef.current(`[event] ride_ended after ${mins} minutes`, { event: true });
      const u = userRef.current;
      if (u && rideStart) {
        addRide(u.id, { startedAt: rideStart, endedAt: end, distanceM: rideDist.current, startPlace: rideStartPlace.current, endPlace: place, incidents: 0 })
          .then(() => listRides(u.id).then(setRides))
          .catch(() => {});
      }
    }
  }, [notify, rideStart, place]);

  useEffect(() => {
    if (!riding || !prefs.checkInMins) return;
    const id = setInterval(() => {
      const mins = rideStart ? Math.round((Date.now() - rideStart) / 60000) : 0;
      ask(`[event] check_in: riding for ${mins} minutes`, { event: true });
    }, prefs.checkInMins * 60_000);
    return () => clearInterval(id);
  }, [riding, prefs.checkInMins, rideStart, ask]);

  // Android app: the crash check also runs as a background service, so it keeps
  // working with the screen off or another app open. It re-arms whenever the rider is
  // back on a normal screen (e.g. after "I'm okay"), and stops when the ride ends.
  const pathname = usePathname();
  const onCrashScreen = pathname?.startsWith("/crash") ?? false;
  useEffect(() => {
    if (!hasNativeCrashGuard()) return;
    if (riding && !onCrashScreen) crashGuard.start({ tiltDeg: CRASH_TILT_DEG, recoveryDeg: RECOVERY_TILT_DEG, holdMs: CRASH_HOLD_MS, rider: profile.name || "Rider", voice: prefs.handsFree, language: "en-IN" });
    else if (!riding) crashGuard.stop();
  }, [riding, onCrashScreen, profile.name, prefs.handsFree]);
  useEffect(() => {
    const h = crashGuard.onCrash((d) => {
      if (window.location.pathname.startsWith("/crash")) return;
      router.push(`/crash?tilt=${d.tiltDeg}&held=${d.heldSeconds}`);
    });
    return () => { h?.then((x) => x.remove()); };
  }, [router]);

  const value = useMemo<Ctx>(() => ({
    hydrated,
    tab, setTab,
    profile, setProfile,
    prefs, setPrefs: (p) => {
      setPrefsState((old) => ({ ...old, ...p }));
      const u = userRef.current;
      if (u && (p.companionName !== undefined || p.voice !== undefined || p.callMe !== undefined)) {
        saveProfile(u.id, { companionName: p.companionName, voice: p.voice, callMe: p.callMe }).catch(() => {});
      }
    },
    auth: { status: authStatus, email: user?.email ?? null, userId: user?.id ?? null }, signOut, completeOnboarding,
    place, rides, refreshRides,
    connectors, setConnector: (k, v) => setConnectors((old) => ({ ...old, [k]: v })),
    spotifyOn, refreshSpotify,
    noticesOpen, setNoticesOpen,
    notices, unread, notify, markAllRead, clearNotices,
    riding, rideStart, setRiding,
    here, hereKnown, accuracy, speedKmh, geoError,
    nav, navStep, setNav: (r) => { setNavState(r); setNavStep(0); }, nextStep: () => setNavStep((i) => (nav ? Math.min(i + 1, nav.steps.length - 1) : 0)),
    nowPlaying, media, seek, mediaError, unlockAudio,
    companion: { open, state: cState, messages, interim, wakeListening, hot: wakeHot },
    openCompanion, closeCompanion, ask, listen, stopVoice, speak,
  }), [hydrated, tab, profile, setProfile, prefs, setPrefsState, connectors, setConnectors, spotifyOn, refreshSpotify, noticesOpen, setNoticesOpen, notices, unread, notify, markAllRead, clearNotices, riding, rideStart, setRiding, here, hereKnown, accuracy, speedKmh, geoError, nav, navStep, nowPlaying, media, seek, mediaError, unlockAudio, open, cState, messages, interim, wakeListening, wakeHot, openCompanion, closeCompanion, ask, listen, stopVoice, speak]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
