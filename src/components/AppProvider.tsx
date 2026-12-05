"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { TabKey } from "./TabBar";
import { CRASH_HOLD_MS, CRASH_TILT_DEG, RECOVERY_TILT_DEG, RIDER } from "@/lib/profile";
import type { RiderProfile } from "@/lib/types";
import type { ChatTurn, CompanionAction, CompanionContext, CompanionReply, LatLng, NavRoute } from "@/lib/companion-types";
import { crashGuard, hasNativeCrashGuard, hasNativeWakeWord, installNativeLinks, nativeRecognizer, startNativeWake, type Rec } from "@/lib/native";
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

const DEFAULT_PREFS: Prefs = { companionName: "Ridey", callMe: "Boss", voice: "shubh", speak: true, handsFree: true, checkInMins: 20 };
const DEFAULT_CONNECTORS: Connectors = { youtube: true, whatsapp: true, phone: true, maps: true, weather: true };
const FALLBACK_HERE: LatLng = { lat: 12.8862, lng: 74.8417 };
const now = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);

const SEED_NOTICES: Notice[] = [
  { id: "n1", at: new Date(Date.now() - 5 * 60_000).toISOString(), title: "Phone Mode is ready", body: "Start a ride and keep the phone on the handlebar. We watch for falls.", kind: "system", read: false },
  { id: "n2", at: new Date(Date.now() - 60 * 60_000).toISOString(), title: "Add your family’s numbers", body: "Your companion can call or WhatsApp them only after you add their numbers.", kind: "system", read: false, href: "/?tab=account" },
  { id: "n3", at: new Date(Date.now() - 26 * 3600_000).toISOString(), title: "Ride finished · no incidents", body: "Bejai → Kadri · 12.4 km · 38 min", kind: "ride", read: true },
];

/* ------------------------------------------------------------- speech bits */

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

type Ctx = {
  hydrated: boolean;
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
  companion: { open: boolean; state: CompanionState; messages: ChatMsg[]; interim: string; wakeListening: boolean };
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

  const [profile, setProfile] = usePersisted<RiderProfile>("accidiox.profile", RIDER, hydrated);
  const [prefs, setPrefsState] = usePersisted<Prefs>("buddyride.prefs", DEFAULT_PREFS, hydrated);
  const [connectors, setConnectors] = usePersisted<Connectors>("accidiox.connectors", DEFAULT_CONNECTORS, hydrated);
  const [notices, setNotices] = usePersisted<Notice[]>("accidiox.notices", SEED_NOTICES, hydrated, markHydrated);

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

  // ---------------------------------------------------------- tab from URL
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab") as TabKey | null;
    if (t && ["home", "rides", "map", "family", "account"].includes(t)) setTab(t);
    installNativeLinks();
    setSpotifyOn(spotifyConnected());
  }, []);
  const refreshSpotify = useCallback(() => setSpotifyOn(spotifyConnected()), []);

  // ---------------------------------------------------------- location
  const [here, setHere] = useState<LatLng>(FALLBACK_HERE);
  const [hereKnown, setHereKnown] = useState(false);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const wantGeo = riding || !!nav || tab === "map";
  useEffect(() => {
    if (!wantGeo || !("geolocation" in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setHereKnown(true);
        setAccuracy(Math.round(p.coords.accuracy));
        setSpeedKmh(p.coords.speed == null ? null : Math.round(p.coords.speed * 3.6));
        setGeoError(null);
      },
      (e) => setGeoError(e.code === e.PERMISSION_DENIED ? "Location blocked" : "No GPS fix"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [wantGeo]);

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
    setCState("speaking");
    const music = playerRef.current;
    if (music && !music.paused) music.volume = 0.25;
    const done = () => {
      if (music) music.volume = 1;
      setCState((s) => (s === "speaking" ? "idle" : s));
    };
    try {
      const r = await fetch(api("/api/tts"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: prefs.voice }) });
      if (!r.ok) throw new Error("tts");
      const url = URL.createObjectURL(await r.blob());
      const a = new Audio(url);
      audioRef.current = a;
      await new Promise<void>((resolve) => {
        a.onended = () => resolve();
        a.onerror = () => resolve();
        a.play().catch(() => resolve());
      });
      URL.revokeObjectURL(url);
    } catch {
      // Fallback: the browser's own voice.
      if (typeof speechSynthesis !== "undefined") {
        await new Promise<void>((resolve) => {
          const u = new SpeechSynthesisUtterance(text);
          u.lang = "en-IN";
          u.onend = () => resolve();
          u.onerror = () => resolve();
          speechSynthesis.speak(u);
        });
      }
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
          setTab("map");
          notify({ kind: "companion", title: `Navigating to ${a.route.destination}`, body: `${(a.route.distanceM / 1000).toFixed(1)} km · about ${Math.round(a.route.durationS / 60)} min` });
          break;
        case "stop_navigation":
          setNavState(null);
          break;
        case "play_music":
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
          notify({ kind: "companion", title: `Called ${a.name}`, body: a.phone });
          window.location.href = `tel:${a.phone.replace(/[^\d+]/g, "")}`;
          break;
        case "whatsapp": {
          const digits = a.phone.replace(/\D/g, "");
          window.open(`https://wa.me/${digits}?text=${encodeURIComponent(a.text)}`, "_blank", "noopener");
          notify({ kind: "companion", title: `WhatsApp to ${a.name}`, body: a.text });
          break;
        }
        case "sos":
          setOpen(false);
          router.push(`/crash?voice=1&reason=${encodeURIComponent(a.reason)}`);
          break;
        case "open":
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
    location: here,
    place: "Bejai, Mangaluru",
    callMe: prefs.callMe,
    companionName: prefs.companionName,
    contacts: profile.contacts,
    connectors: { spotify: spotifyConnected(), youtube: connectors.youtube, whatsapp: connectors.whatsapp, phone: connectors.phone, weather: connectors.weather },
    nowPlaying: nowPlaying ? `${nowPlaying.title} · ${nowPlaying.artist}` : null,
    navigatingTo: nav?.destination ?? null,
    localTime: new Date().toLocaleString("en-IN", { weekday: "long", hour: "numeric", minute: "2-digit" }),
  }), [riding, rideStart, here, prefs.callMe, prefs.companionName, profile.contacts, connectors, nowPlaying, nav]);

  const ask = useCallback(async (text: string, opts?: { event?: boolean }) => {
    const t = text.trim();
    if (!t || busy.current) return;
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
      });
      const j = (await r.json()) as CompanionReply & { error?: string };
      const reply = j.reply || j.error || "Sorry, I didn't catch that.";
      setMessages((m) => [...m, { id: uid(), role: "assistant", text: reply, error: !r.ok }]);
      if (opts?.event) notify({ kind: "companion", title: `${prefs.companionName} checked in`, body: reply });
      busy.current = false;
      await runActions(j.actions ?? []);
      await speak(reply);
    } catch {
      setMessages((m) => [...m, { id: uid(), role: "assistant", text: "I can't reach the internet right now.", error: true }]);
      busy.current = false;
    }
    setCState((s) => (s === "thinking" ? "idle" : s));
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
  // its name. "Hey Ridey" opens the companion; "Hey Ridey, take me home" runs the command.
  useEffect(() => {
    const active = prefs.handsFree && cState === "idle" && !open;
    if (!active) { setWakeListening(false); return; }
    const names = Array.from(new Set([prefs.companionName.toLowerCase(), "ridey", "ready", "riddy", "ridy", "rydee", "righty", "rider", "ryder", "raider", "buddy ?ride", "buddy"]))
      .map((n) => n.replace(/[^a-z ?]/g, "")).filter(Boolean).join("|");
    const wake = new RegExp(String.raw`\b(?:hey|hi|ok|okay|hay)\s+(?:${names})\b[,.!?]?\s*(.*)`, "i");
    let done = false;
    let lastPartial = 0;
    const fire = async (command: string, stop: () => Promise<void> | void) => {
      if (done) return;
      done = true;
      await stop();
      setOpen(true);
      if (command) ask(command);
      else setTimeout(listen, 120);
    };

    // Android app: native loop.
    if (hasNativeWakeWord()) {
      let stopNative: (() => Promise<void>) | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      startNativeWake("en-IN", (text, final) => {
        const m = text.match(wake);
        if (!m) return;
        clearTimeout(timer);
        const stop = () => stopNative?.();
        if (final) fire(m[1]?.trim() ?? "", stop);
        // Heard the name but the phrase isn't finished: wait a moment for a command.
        else { lastPartial = Date.now(); timer = setTimeout(() => { if (Date.now() - lastPartial >= 900) fire("", stop); }, 1000); }
      }).then((s) => { stopNative = s; setWakeListening(true); if (done) s(); }).catch(() => setWakeListening(false));
      return () => { done = true; clearTimeout(timer); stopNative?.(); setWakeListening(false); };
    }

    // Browser / iPhone web app: the browser's own speech recognition.
    const rec = newRecognizer();
    if (!rec) return;
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = e.results[e.results.length - 1][0].transcript;
      const m = said.match(wake);
      if (m) fire(m[1]?.trim() ?? "", () => rec.abort());
    };
    rec.onerror = () => {};
    rec.onend = () => { if (!done) { try { rec.start(); } catch { /* restarting */ } } };
    const begin = () => { try { rec.start(); setWakeListening(true); } catch { /* mic busy */ } };
    // Browsers ask for the mic; do that after the rider's first tap, not the moment the page opens.
    const kick = () => { if (!done) { sessionStorage.setItem("buddyride.tapped", "1"); begin(); } };
    if (sessionStorage.getItem("buddyride.tapped")) begin();
    else window.addEventListener("pointerdown", kick, { once: true });
    return () => { done = true; window.removeEventListener("pointerdown", kick); rec.abort(); setWakeListening(false); };
  }, [prefs.handsFree, prefs.companionName, cState, open, ask, listen]);

  // ---------------------------------------------------------- ride + check-ins
  const setRiding = useCallback((on: boolean) => {
    if (on) {
      setRideStart(Date.now());
      setRidingState(true);
      notify({ kind: "ride", title: "Ride started", body: "Crash watch is on." });
      setTimeout(() => ask("[event] ride_started", { event: true }), 600);
    } else {
      const mins = rideStart ? Math.max(1, Math.round((Date.now() - rideStart) / 60000)) : 0;
      setRidingState(false);
      setRideStart(null);
      notify({ kind: "ride", title: "Ride finished · no incidents", body: `${mins} min` });
      ask(`[event] ride_ended after ${mins} minutes`, { event: true });
    }
  }, [ask, notify, rideStart]);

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
    if (riding && !onCrashScreen) crashGuard.start({ tiltDeg: CRASH_TILT_DEG, recoveryDeg: RECOVERY_TILT_DEG, holdMs: CRASH_HOLD_MS, rider: profile.name || "Rider" });
    else if (!riding) crashGuard.stop();
  }, [riding, onCrashScreen, profile.name]);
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
    prefs, setPrefs: (p) => setPrefsState((old) => ({ ...old, ...p })),
    connectors, setConnector: (k, v) => setConnectors((old) => ({ ...old, [k]: v })),
    spotifyOn, refreshSpotify,
    noticesOpen, setNoticesOpen,
    notices, unread, notify, markAllRead, clearNotices,
    riding, rideStart, setRiding,
    here, hereKnown, accuracy, speedKmh, geoError,
    nav, navStep, setNav: (r) => { setNavState(r); setNavStep(0); }, nextStep: () => setNavStep((i) => (nav ? Math.min(i + 1, nav.steps.length - 1) : 0)),
    nowPlaying, media, seek, mediaError, unlockAudio,
    companion: { open, state: cState, messages, interim, wakeListening },
    openCompanion, closeCompanion, ask, listen, stopVoice, speak,
  }), [hydrated, tab, profile, setProfile, prefs, setPrefsState, connectors, setConnectors, spotifyOn, refreshSpotify, noticesOpen, setNoticesOpen, notices, unread, notify, markAllRead, clearNotices, riding, rideStart, setRiding, here, hereKnown, accuracy, speedKmh, geoError, nav, navStep, nowPlaying, media, seek, mediaError, unlockAudio, open, cState, messages, interim, wakeListening, openCompanion, closeCompanion, ask, listen, stopVoice, speak]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
