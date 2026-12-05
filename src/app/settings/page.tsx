"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { RiderShell } from "@/components/RiderShell";
import { useApp, speechSupported, type Connectors } from "@/components/AppProvider";
import { Orb, Switch, Tilt } from "@/components/Depth";
import { Icon } from "@/components/Icon";
import { spotifyConfigured, spotifyConnect, spotifyDisconnect } from "@/lib/spotify";
import { requestMotionPermission } from "@/hooks/usePhoneMode";
import { api } from "@/lib/api";

const VOICES = [
  { id: "shubh", label: "Shubh", note: "Calm male" },
  { id: "aditya", label: "Aditya", note: "Bright male" },
  { id: "rohan", label: "Rohan", note: "Deep male" },
  { id: "ritu", label: "Ritu", note: "Warm female" },
  { id: "priya", label: "Priya", note: "Clear female" },
  { id: "kavya", label: "Kavya", note: "Soft female" },
];

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <Settings />
    </Suspense>
  );
}

function Section({ title, children, delay = 0 }: { title: string; children: React.ReactNode; delay?: number }) {
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 className="mono" style={{ margin: "6px 6px 0", fontSize: 9.5, fontWeight: 500, color: "var(--muted)" }}>{title}</h2>
      {children}
    </motion.section>
  );
}

function Row({ icon, iconBg, title, sub, right }: { icon: React.ReactNode; iconBg: string; title: string; sub: string; right: React.ReactNode }) {
  return (
    <Tilt className="neu" max={4} style={{ borderRadius: 20, padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}>
      <span style={{ width: 40, height: 40, borderRadius: 13, background: iconBg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "inset 0 1px 0 rgba(255,255,255,.2), 0 6px 14px rgba(0,0,0,.4)" }}>{icon}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: 11.5, lineHeight: 1.4, color: "var(--muted)" }}>{sub}</span>
      </div>
      {right}
    </Tilt>
  );
}

const Glyph = ({ d, color = "#fff" }: { d: string; color?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill={color} aria-hidden="true"><path d={d} /></svg>
);
const SPOTIFY = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.62.62 0 0 1-.86.2c-2.35-1.44-5.3-1.76-8.79-.96a.62.62 0 1 1-.28-1.21c3.81-.87 7.09-.5 9.72 1.11.3.18.39.56.21.86zm1.23-2.73a.78.78 0 0 1-1.07.26c-2.69-1.65-6.79-2.13-9.97-1.17a.78.78 0 0 1-.45-1.49c3.63-1.1 8.15-.57 11.24 1.33.37.23.48.71.25 1.07zm.1-2.84C14.7 8.92 9.37 8.75 6.29 9.68a.94.94 0 1 1-.54-1.8c3.53-1.07 9.42-.86 13.13 1.34a.94.94 0 0 1-.95 1.61z";
const YT = "M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3z";
const WA = "M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-3.4-.9-2.9-1.2-4.6-4.1-4.8-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.1.1.6-.1 1.2z";

function Settings() {
  const app = useApp();
  const params = useSearchParams();
  const [status, setStatus] = useState<{ ai: boolean; aiModel: string; voice: boolean } | null>(null);
  const [perm, setPerm] = useState<Record<string, string>>({});
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [spotifyErr, setSpotifyErr] = useState<string | null>(null);
  const [canListen, setCanListen] = useState(true);
  useEffect(() => setCanListen(speechSupported()), []);

  useEffect(() => {
    fetch(api("/api/status")).then((r) => r.json()).then(setStatus).catch(() => setStatus(null));
    const check = async () => {
      const out: Record<string, string> = {};
      for (const name of ["geolocation", "microphone", "notifications"] as const) {
        try {
          const s = await navigator.permissions.query({ name: name as PermissionName });
          out[name] = s.state;
        } catch {
          out[name] = "unknown";
        }
      }
      out.motion = typeof DeviceMotionEvent === "undefined" ? "unsupported" : "available";
      setPerm(out);
    };
    check();
  }, []);

  useEffect(() => {
    if (params.get("connect") === "spotify" && spotifyConfigured() && !app.spotifyOn) spotifyConnect().catch((e) => setSpotifyErr(e.message));
  }, [params, app.spotifyOn]);

  const ask = async (what: string) => {
    if (what === "geolocation") navigator.geolocation.getCurrentPosition(() => setPerm((p) => ({ ...p, geolocation: "granted" })), () => setPerm((p) => ({ ...p, geolocation: "denied" })));
    if (what === "microphone") navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); setPerm((p) => ({ ...p, microphone: "granted" })); }).catch(() => setPerm((p) => ({ ...p, microphone: "denied" })));
    if (what === "notifications" && "Notification" in window) Notification.requestPermission().then((r) => setPerm((p) => ({ ...p, notifications: r === "default" ? "prompt" : r })));
    if (what === "motion") requestMotionPermission().then((ok) => setPerm((p) => ({ ...p, motion: ok ? "granted" : "denied" })));
  };

  const preview = async (voice: string) => {
    setPreviewing(voice);
    app.setPrefs({ voice });
    try {
      const r = await fetch(api("/api/tts"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice, text: `Hey ${app.prefs.callMe}, I'm ${app.prefs.companionName}. I'll ride along with you today.` }) });
      if (r.ok) {
        const a = new Audio(URL.createObjectURL(await r.blob()));
        await a.play();
        a.onended = () => setPreviewing(null);
        return;
      }
    } catch { /* fall through */ }
    setPreviewing(null);
  };

  const connectorRow = (key: keyof Connectors, title: string, sub: string, icon: React.ReactNode, bg: string) => (
    <Row key={key} icon={icon} iconBg={bg} title={title} sub={sub} right={<Switch on={app.connectors[key]} onChange={(v) => app.setConnector(key, v)} label={title} />} />
  );

  const permRow = (key: string, title: string, why: string, icon: React.ReactNode) => {
    const s = perm[key];
    const ok = s === "granted" || s === "available";
    return (
      <Row key={key} icon={icon} iconBg="linear-gradient(145deg,#262a1f,#161812)" title={title} sub={why}
        right={ok ? <span className="chip chip-accent">On</span> : s === "denied" ? <span className="chip" style={{ background: "rgba(255, 59, 48, .15)", color: "#ff3b30" }}>Blocked</span> : <button type="button" className="btn btn-accent" style={{ height: 34, padding: "0 14px", fontSize: 12 }} onClick={() => ask(key)}>Allow</button>} />
    );
  };

  return (
    <RiderShell orbBottom={24}>
      <div className="screen" style={{ paddingBottom: 100 }}>
        <div style={{ padding: "58px 16px 14px", display: "flex", alignItems: "center", gap: 12 }}>
          <Link href="/?tab=account" className="neu-btn icon-btn" aria-label="Back"><Icon name="chevronLeft" size={20} /></Link>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>BuddyRide</span>
            <h1 style={{ margin: 0, fontSize: 25, fontWeight: 600, letterSpacing: "-.035em" }}>Settings</h1>
          </div>
        </div>

        <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 18 }}>
          <Section title="Companion">
            <div className="neu" style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <Orb size={56} state={previewing ? "speaking" : "idle"} />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8, flex: 1 }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Its name</span>
                    <input className="field" value={app.prefs.companionName} onChange={(e) => app.setPrefs({ companionName: e.target.value || "Rider" })} style={{ height: 40 }} />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Calls you</span>
                    <input className="field" value={app.prefs.callMe} onChange={(e) => app.setPrefs({ callMe: e.target.value || "Boss" })} style={{ height: 40 }} />
                  </label>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Voice · Hey Koala, Indian English · tap to hear</span>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
                  {VOICES.map((v) => {
                    const on = app.prefs.voice === v.id;
                    return (
                      <button key={v.id} type="button" onClick={() => preview(v.id)} className={on ? "" : "neu-btn"} aria-pressed={on}
                        style={{ borderRadius: 14, padding: "9px 8px", display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start", border: on ? "1px solid rgba(0, 122, 255, .5)" : undefined, background: on ? "rgba(0, 122, 255, .1)" : undefined, color: "var(--text)", cursor: "pointer" }}>
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: on ? "var(--accent)" : undefined }}>{v.label}{previewing === v.id ? " ♪" : ""}</span>
                        <span style={{ fontSize: 10, color: "var(--dim)" }}>{v.note}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {[
                  { k: "speak" as const, t: "Speak replies out loud", s: "Through your earphones or helmet speaker" },
                  { k: "handsFree" as const, t: `Hands-free “Hey ${app.prefs.companionName}”`, s: canListen ? "Always listening while the app is open, like Hey Siri" : "Needs Chrome or Edge" },
                ].map((r) => (
                  <div key={r.k} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid rgba(60, 60, 67, .12)" }}>
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 13, fontWeight: 500 }}>{r.t}</span>
                      <span style={{ fontSize: 11, color: "var(--dim)" }}>{r.s}</span>
                    </div>
                    <Switch on={app.prefs[r.k]} onChange={(v) => app.setPrefs({ [r.k]: v })} label={r.t} />
                  </div>
                ))}
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid rgba(60, 60, 67, .12)" }}>
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 13, fontWeight: 500 }}>Check on me during rides</span>
                    <span style={{ fontSize: 11, color: "var(--dim)" }}>“How are you doing, {app.prefs.callMe}?”</span>
                  </div>
                  <div className="neu-in" style={{ display: "flex", borderRadius: 999, padding: 3, gap: 2 }}>
                    {[0, 10, 20, 40].map((m) => (
                      <button key={m} type="button" aria-pressed={app.prefs.checkInMins === m} onClick={() => app.setPrefs({ checkInMins: m })} style={{ height: 28, padding: "0 9px", borderRadius: 999, border: 0, cursor: "pointer", fontSize: 11, fontWeight: 600, background: app.prefs.checkInMins === m ? "var(--accent)" : "transparent", color: app.prefs.checkInMins === m ? "#ffffff" : "var(--dim)" }}>
                        {m ? `${m}m` : "Off"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </Section>

          <Section title="Connectors · apps your companion can use" delay={0.06}>
            <Row
              icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="#ffffff" aria-hidden="true"><path d="M9 18V6l11-2v12" stroke="#ffffff" strokeWidth="2" fill="none" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>}
              iconBg="linear-gradient(145deg,#4da3ff,#0055cc)"
              title="BuddyRide player"
              sub={app.spotifyOn ? "Standby · Spotify plays your songs now" : "Always on · plays 30-second song previews with full controls in the island"}
              right={<span className="chip" style={{ background: "rgba(0, 122, 255, .12)", color: "var(--accent)" }}>Built in</span>}
            />
            <Row
              icon={<Glyph d={SPOTIFY} />}
              iconBg="linear-gradient(145deg,#1ed760,#0e7a37)"
              title="Spotify"
              sub={app.spotifyOn ? "Connected · play and control music from the island" : spotifyConfigured() ? "Play songs by voice and control them from the island (Premium)" : "Needs a Spotify app ID first; see the note below"}
              right={app.spotifyOn
                ? <button type="button" className="neu-btn" onClick={() => { spotifyDisconnect(); app.refreshSpotify(); }} style={{ height: 34, padding: "0 12px", borderRadius: 999, color: "var(--text)", fontSize: 12 }}>Disconnect</button>
                : <button type="button" className="btn btn-accent" disabled={!spotifyConfigured()} onClick={() => spotifyConnect().catch((e) => setSpotifyErr(e.message))} style={{ height: 34, padding: "0 14px", fontSize: 12 }}>Connect</button>}
            />
            {!spotifyConfigured() && (
              <p className="neu-in" style={{ margin: 0, borderRadius: 16, padding: 12, fontSize: 11.5, lineHeight: 1.55, color: "var(--muted)" }}>
                To turn Spotify on: create a free app at developer.spotify.com/dashboard, add the redirect URI <b style={{ color: "var(--text)" }}>http://127.0.0.1:3100/callback</b>, then put its Client ID in <b style={{ color: "var(--text)" }}>NEXT_PUBLIC_SPOTIFY_CLIENT_ID</b> in .env.local and restart the app.
              </p>
            )}
            {spotifyErr && <span style={{ fontSize: 12, color: "var(--red-soft)", padding: "0 6px" }}>{spotifyErr}</span>}
            {connectorRow("youtube", "YouTube Music", "Say “play … on YouTube” to open the full song in YouTube Music", <Glyph d={YT} />, "linear-gradient(145deg,#ff4545,#a30f0f)")}
            {connectorRow("whatsapp", "WhatsApp", "Send messages and your live location to family by voice", <Glyph d={WA} />, "linear-gradient(145deg,#2ee06c,#0f8a3c)")}
            {connectorRow("phone", "Phone calls", "“Call Mom” dials from your phone", <Icon name="phone" size={19} color="#fff" />, "linear-gradient(145deg,#4aa3ff,#1556b8)")}
            {connectorRow("weather", "Weather", "Rain warnings from Open-Meteo", <Icon name="sparkle" size={19} color="#fff" />, "linear-gradient(145deg,#ff9500,#b86a0b)")}
            {connectorRow("maps", "Google Maps", "Open the current route in Google Maps", <Icon name="map" size={19} color="#fff" />, "linear-gradient(145deg,#7ad1a8,#23795a)")}
          </Section>

          <Section title="Built-in services" delay={0.1}>
            <Row icon={<Icon name="sparkle" size={19} color="#ffffff" />} iconBg="linear-gradient(145deg,#4da3ff,#0055cc)" title="Claude on AWS Bedrock" sub={status ? (status.ai ? `Connected · ${status.aiModel.replace("anthropic/", "")}` : "Key missing in .env.local") : "Checking…"} right={<span className="chip" style={{ background: status?.ai ? "rgba(0, 122, 255, .12)" : "rgba(255, 59, 48, .15)", color: status?.ai ? "var(--accent)" : "#ff3b30" }}>{status?.ai ? "Live" : "Off"}</span>} />
            <Row icon={<Icon name="mic" size={19} color="#ffffff" />} iconBg="linear-gradient(145deg,#4da3ff,#0055cc)" title="Hey Koala voice" sub={status ? (status.voice ? "Connected · Sarvam Bulbul v3 voices" : "Key missing in .env.local") : "Checking…"} right={<span className="chip" style={{ background: status?.voice ? "rgba(0, 122, 255, .12)" : "rgba(255, 59, 48, .15)", color: status?.voice ? "var(--accent)" : "#ff3b30" }}>{status?.voice ? "Live" : "Off"}</span>} />
          </Section>

          <Section title="Permissions" delay={0.14}>
            {permRow("geolocation", "Location", "For navigation and to tell family where you are", <Icon name="pin" size={19} color="var(--accent)" />)}
            {permRow("microphone", "Microphone", "So you can talk to your companion", <Icon name="mic" size={19} color="var(--accent)" />)}
            {permRow("motion", "Motion sensors", "To detect a fall during a ride", <Icon name="bike" size={19} color="var(--accent)" />)}
            {permRow("notifications", "Notifications", "Ride alerts and check-ins", <Icon name="bell" size={19} color="var(--accent)" />)}
          </Section>

          <Section title="Data" delay={0.18}>
            <button type="button" className="neu-btn" onClick={() => { if (confirm("Reset your profile, settings and notifications on this device?")) { localStorage.clear();
              // Full reload on purpose: it clears the app state held in memory too.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              location.href = "/"; } }} style={{ height: 46, borderRadius: 999, color: "var(--red-soft)", fontSize: 13 }}>Reset this device</button>
          </Section>
        </div>
      </div>
    </RiderShell>
  );
}
