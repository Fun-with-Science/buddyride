"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { TabBar } from "@/components/TabBar";
import { SlideToStart } from "@/components/SlideToStart";
import { CityMap, PersonPin, WORLD } from "@/components/CityMap";
import { Icon, PersonGlyph } from "@/components/Icon";
import { RiderShell } from "@/components/RiderShell";
import { HoloCard, Orb, Parallax, ShineText, Tilt } from "@/components/Depth";
import { useApp } from "@/components/AppProvider";
import { useIslandMode } from "@/components/DynamicIsland";
import { requestMotionPermission, usePhoneMode } from "@/hooks/usePhoneMode";
import { useBattery } from "@/hooks/useDevice";
import { CRASH_HOLD_MS } from "@/lib/profile";
import type { NavRoute } from "@/lib/companion-types";
import type { EmergencyContact } from "@/lib/types";
import { api } from "@/lib/api";
import { hasNativeCrashGuard } from "@/lib/native";

const LiveMap = dynamic(() => import("@/components/LiveMap"), { ssr: false, loading: () => <div style={{ height: "100%", background: "#0f110d" }} /> });

const MAP_LABELS = [
  { x: 631, y: 312, text: "Bejai" },
  { x: 425, y: 422, text: "Kadri" },
  { x: 695, y: 422, text: "Kapikad" },
];

export default function RiderApp() {
  const app = useApp();
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());

  const onCrash = useCallback((info: { tiltDeg: number; heldSeconds: number }) => {
    if (hasNativeCrashGuard()) return; // the Android background service raises it instead
    router.push(`/crash?tilt=${info.tiltDeg}&held=${info.heldSeconds}`);
  }, [router]);
  const { tilt, sensor, heldMs } = usePhoneMode(app.riding, onCrash);
  const battery = useBattery();

  useEffect(() => {
    if (!app.riding) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [app.riding]);

  const elapsed = app.riding && app.rideStart ? Math.max(0, Math.floor((now - app.rideStart) / 1000)) : 0;
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;

  const toggleRide = async (next: boolean) => {
    if (next) await requestMotionPermission();
    app.setRiding(next);
  };

  return (
    <RiderShell orbBottom={app.tab === "map" && app.nav ? 252 : 98}>
      <div className="screen" style={{ paddingBottom: app.tab === "map" ? 0 : 112 }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={app.tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} style={app.tab === "map" ? { height: "100%" } : undefined}>
            {app.tab === "home" && (
              <HomeTab
                clock={clock}
                tilt={tilt}
                sensor={sensor}
                heldMs={heldMs}
                battery={battery}
                onToggle={toggleRide}
                onTestCrash={() => router.push("/crash?tilt=90&held=10&test=1")}
              />
            )}
            {app.tab === "rides" && <RidesTab />}
            {app.tab === "map" && <MapTab />}
            {app.tab === "family" && <FamilyTab />}
            {app.tab === "account" && <AccountTab />}
          </motion.div>
        </AnimatePresence>
      </div>
      <TabBar active={app.tab} onChange={app.setTab} />
    </RiderShell>
  );
}

/* ------------------------------------------------------------------ shared bits */

function Header({ floating = true }: { floating?: boolean }) {
  const app = useApp();
  const island = useIslandMode();
  return (
    <header style={{ position: floating ? "absolute" : "relative", left: 16, right: 16, top: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, zIndex: 3 }}>
      <button
        type="button"
        className="press"
        aria-label={`Your account, ${app.profile.name}`}
        onClick={() => app.setTab("account")}
        style={{ position: "relative", width: 42, height: 42, borderRadius: "50%", padding: 2, border: 0, cursor: "pointer", background: "conic-gradient(from 200deg, #d4f25a, rgba(212,242,90,.15), #d4f25a)" }}
      >
        <span style={{ display: "flex", width: "100%", height: "100%", borderRadius: "50%", background: "linear-gradient(180deg,#2a2e23,#171a13)", alignItems: "flex-end", justifyContent: "center", overflow: "hidden" }}>
          <span style={{ marginBottom: -4, display: "flex" }}><PersonGlyph size={30} color="#c9cbc2" /></span>
        </span>
        <span style={{ position: "absolute", right: 0, bottom: 0, width: 11, height: 11, borderRadius: "50%", background: "var(--lime)", border: "2.5px solid #0f110d" }} />
      </button>
      {!island && (
        <span className="glass" style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 42, padding: "0 14px 0 11px", borderRadius: 999, fontSize: 13, fontWeight: 500 }}>
          <Icon name="pin" size={16} stroke={1.9} color="var(--lime)" />
          Bejai, Mangaluru
        </span>
      )}
      <button type="button" onClick={() => app.setNoticesOpen(true)} className="glass press icon-btn" aria-label={`Notifications, ${app.unread} unread`} aria-haspopup="dialog" style={{ position: "relative", cursor: "pointer", color: "var(--text)" }}>
        <Icon name="bell" size={18} />
        {app.unread > 0 && (
          <span className="tnum" style={{ position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 999, background: "var(--red)", color: "#fff", fontSize: 9.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 0 2px #1a1c15" }}>{app.unread}</span>
        )}
      </button>
    </header>
  );
}

function Dot() {
  return <span style={{ width: 3, height: 3, borderRadius: "50%", background: "#4a4d44" }} />;
}

function Tile({ label, value, tint, children }: { label: string; value: string; tint?: string; children: React.ReactNode }) {
  return (
    <Tilt className="neu" style={{ borderRadius: 20, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <span style={{ width: tint ? 32 : "auto", height: 32, borderRadius: 11, background: tint, display: "flex", alignItems: "center", justifyContent: tint ? "center" : "flex-start", boxShadow: tint ? "inset 0 1px 0 rgba(255,255,255,.08)" : undefined }}>{children}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{label}</span>
        <span className="tnum" style={{ fontSize: 17, fontWeight: 600, letterSpacing: "-.02em", lineHeight: 1 }}>{value}</span>
      </div>
    </Tilt>
  );
}

const AVATAR_COLORS = [["#e9d8ff", "#2c1d47"], ["#ffd9b8", "#47280d"], ["#c8f0ff", "#0d3447"], ["#ffd0e0", "#4a1027"]];
function Avatar({ name, i, overlap, size = 28 }: { name: string; i: number; overlap?: boolean; size?: number }) {
  const [bg, fg] = AVATAR_COLORS[i % AVATAR_COLORS.length];
  const text = name.split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase() || "?";
  return (
    <span style={{ width: size, height: size, marginLeft: overlap ? -9 : 0, borderRadius: "50%", background: bg, color: fg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.34, fontWeight: 600, border: "2px solid var(--surface)", flexShrink: 0 }}>
      {text}
    </span>
  );
}

function PageTitle({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div style={{ padding: "58px 20px 14px", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>{eyebrow}</span>
        <h1 style={{ margin: 0, fontSize: 25, fontWeight: 600, letterSpacing: "-.035em" }}>{title}</h1>
      </div>
      {action}
    </div>
  );
}

const fmtKm = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

/* ------------------------------------------------------------------ Home */

function HomeTab(p: {
  clock: string; tilt: number | null; sensor: string; heldMs: number; battery: number | null;
  onToggle: (next: boolean) => void; onTestCrash: () => void;
}) {
  const app = useApp();
  const pct = p.battery ?? 0;
  const circ = 2 * Math.PI * 20;
  const warning = p.heldMs > 0;
  const sensorText = !app.riding ? "Ready" : p.sensor === "live" ? "Live" : p.sensor === "unavailable" ? "None" : "…";
  const lastReply = [...app.companion.messages].reverse().find((m) => m.role === "assistant");

  return (
    <div>
      <div style={{ position: "relative" }}>
        <div style={{ height: 330, overflow: "hidden", position: "relative" }}>
        <Parallax depth={-14} style={{ position: "absolute", inset: -16 }}>
        <CityMap centerX={WORLD.rider.x} topY={214} height={362} labels={MAP_LABELS}>
          {(place) => (
            <>
              <svg className="cone" width="88" height="96" viewBox="0 0 88 96" aria-hidden="true" style={{ ...place(WORLD.rider.x - 44, WORLD.rider.y - 104) }}>
                <defs><radialGradient id="cone-g" cx="50%" cy="100%" r="100%"><stop offset="0" stopColor="#d4f25a" stopOpacity=".5" /><stop offset="1" stopColor="#d4f25a" stopOpacity="0" /></radialGradient></defs>
                <path d="M44 96 L10 10 A 90 90 0 0 1 78 10 Z" fill="url(#cone-g)" />
              </svg>
              <PersonPin style={place(WORLD.rider.x, WORLD.rider.y)} bob />
            </>
          )}
        </CityMap>
        </Parallax>
        </div>
        <Header />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(9,10,8,.65) 0%, rgba(9,10,8,0) 30%, rgba(9,10,8,0) 55%, #090a08 100%)", pointerEvents: "none" }} />
      </div>

      <div style={{ position: "relative", marginTop: -78, padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <HoloCard className="glass" wrapClassName="rise" style={{ borderRadius: 26, padding: 16, display: "flex", flexDirection: "column", gap: 11 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 9, minWidth: 0 }}>
              <span className="chip chip-lime" style={{ alignSelf: "flex-start" }}>
                <Icon name="shield" size={12} stroke={2} />
                <span className={app.riding ? "live" : undefined}>{app.riding ? "Ride live · watching" : "Phone mode · armed"}</span>
              </span>
              <h1 className="hero-title tnum">
                {app.riding ? "On ride," : "Ready to ride,"}
                <ShineText className="serif">{app.riding ? p.clock : app.profile.name.split(" ")[0]}</ShineText>
              </h1>
            </div>
            <div style={{ position: "relative", width: 50, height: 50, flexShrink: 0 }} aria-label={p.battery == null ? "Battery level not shared by this browser" : `Phone battery ${pct} percent`}>
              <svg width="50" height="50" viewBox="0 0 50 50" aria-hidden="true" style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}>
                <circle cx="25" cy="25" r="20" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="3.5" />
                <motion.circle cx="25" cy="25" r="20" fill="none" stroke="var(--lime)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={circ} initial={{ strokeDashoffset: circ }} animate={{ strokeDashoffset: circ * (1 - pct / 100) }} transition={{ duration: 1.3, ease: [0.6, 0, 0.2, 1], delay: 0.2 }} />
              </svg>
              <div className="tnum" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 600 }}>
                {p.battery == null ? "—" : <>{pct}<span style={{ fontSize: 8.5, color: "#9a9d92" }}>%</span></>}
              </div>
            </div>
          </div>

          {warning ? (
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--red-soft)" }}>
              Bike tilted {p.tilt}° · alert in {Math.max(0, Math.ceil((CRASH_HOLD_MS - p.heldMs) / 1000))} s unless it comes back up
            </p>
          ) : (
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--muted)", maxWidth: 280 }}>
              If your bike stays on its side for 10 seconds, we ask if you’re okay before alerting family.
            </p>
          )}

          <div className="mono" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid rgba(255,255,255,.07)", fontSize: 9, color: "var(--dim)" }}>
            <span>GPS <b style={{ color: "var(--text)", fontWeight: 500 }}>{app.accuracy != null ? `±${app.accuracy} m` : app.riding ? app.geoError ?? "Finding…" : "Off"}</b></span>
            <Dot />
            <span>Speed <b style={{ color: "var(--text)", fontWeight: 500 }}>{app.speedKmh ?? 0} km/h</b></span>
            <Dot />
            <span>Sensor <b style={{ color: "var(--text)", fontWeight: 500 }}>{sensorText}</b></span>
          </div>
        </HoloCard>

        <button type="button" onClick={() => app.openCompanion(true)} className="neu rise" style={{ borderRadius: 22, padding: "12px 14px", display: "flex", alignItems: "center", gap: 12, textAlign: "left", cursor: "pointer", color: "var(--text)", animationDelay: ".05s" }}>
          <Orb size={40} state={app.companion.state} />
          <span style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
            <span className="mono" style={{ fontSize: 8.5, color: "var(--lime)" }}>{app.prefs.companionName} · your companion</span>
            <span style={{ fontSize: 12.5, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {lastReply ? lastReply.text : `“Hey ${app.prefs.companionName}, take me to Panambur Beach”`}
            </span>
          </span>
          <Icon name="mic" size={18} color="var(--lime)" />
        </button>

        <div className="rise" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, animationDelay: ".08s" }}>
          <Tile label="Tilt" value={app.riding && p.tilt != null ? `${p.tilt}°` : "—"} tint="rgba(212,242,90,.12)">
            <Icon name="bike" size={19} color="var(--lime)" className="lean" />
          </Tile>
          <Tile label="Blood" value={app.profile.bloodGroup} tint="rgba(255,77,79,.13)">
            <Icon name="drop" size={17} color="#ff7a7c" />
          </Tile>
          <Tile label="Family" value={String(app.profile.contacts.length)}>
            <span style={{ display: "flex" }}>
              {app.profile.contacts.slice(0, 2).map((c, i) => <Avatar key={c.name + i} name={c.name} i={i} overlap={i > 0} />)}
            </span>
          </Tile>
        </div>

        {app.nav && (
          <button type="button" onClick={() => app.setTab("map")} className="hair" style={{ borderRadius: 18, padding: "10px 12px", display: "flex", alignItems: "center", gap: 11, color: "var(--text)", cursor: "pointer", textAlign: "left" }}>
            <span style={{ width: 30, height: 30, borderRadius: 10, background: "var(--lime)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon name="navigate" size={15} stroke={2.2} color="#0b0c0a" /></span>
            <span style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>Heading to {app.nav.destination}</span>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{fmtKm(app.nav.distanceM)} · {Math.round(app.nav.durationS / 60)} min</span>
            </span>
            <Icon name="chevronRight" size={16} color="var(--dim)" />
          </button>
        )}

        <div className="rise" style={{ marginTop: 6, animationDelay: ".2s" }}>
          <SlideToStart active={app.riding} onChange={p.onToggle} activeLabel={`Ride on · ${p.clock} · slide back to end`} />
        </div>

        {app.riding && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "2px 6px" }}>
            <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>
              {p.sensor === "unavailable" ? "No tilt sensor on this device" : "Keep the phone on the handlebar"}
            </span>
            <button type="button" onClick={p.onTestCrash} style={{ border: 0, background: "none", color: "var(--red-soft)", fontSize: 11.5, fontWeight: 500, cursor: "pointer", padding: "6px 0" }}>
              Test crash alert
            </button>
          </motion.div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Rides */

function RidesTab() {
  const app = useApp();
  const finished = app.notices.filter((n) => n.kind === "ride" && n.title.startsWith("Ride finished"));
  return (
    <div>
      <PageTitle eyebrow="Your history" title="Rides" />
      <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="neu" style={{ borderRadius: 24, padding: 16, display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
          {[["Rides", String(finished.length)], ["Incidents", "0"], ["Companion", `${app.companion.messages.filter((m) => m.role === "user" && !m.event).length} asks`]].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{k}</span>
              <span className="tnum" style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-.02em" }}>{v}</span>
            </div>
          ))}
        </div>
        {finished.length === 0 && <p style={{ margin: 4, fontSize: 13, color: "var(--muted)" }}>Finished rides show up here.</p>}
        {finished.map((r, i) => (
          <motion.div key={r.id} className="neu" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} style={{ borderRadius: 18, padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 36, height: 36, borderRadius: 12, background: "rgba(212,242,90,.1)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name="bike" size={18} color="var(--lime)" />
            </span>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{r.body}</span>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{new Date(r.at).toLocaleString("en-IN", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · no incidents</span>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Map */

const QUICK = ["Panambur Beach", "KMC Hospital Mangalore", "Mangalore Central railway station", "Kadri Park"];

function MapTab() {
  const app = useApp();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const go = async (to: string) => {
    if (!to.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(api(`/api/navigate?to=${encodeURIComponent(to)}&lat=${app.here.lat}&lng=${app.here.lng}`));
      const j = (await r.json()) as { route?: NavRoute; error?: string };
      if (!r.ok || !j.route) throw new Error(j.error || "No route found");
      app.setNav(j.route);
      setQ("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No route found");
    }
    setBusy(false);
  };

  const nav = app.nav;
  const step = nav ? nav.steps[Math.min(app.navStep + 1, nav.steps.length - 1)] : null;
  const left = nav ? nav.steps.slice(app.navStep).reduce((s, x) => s + x.distanceM, 0) : 0;

  return (
    <div style={{ position: "relative", height: "100%" }}>
      <LiveMap here={app.here} route={nav} height="100%" />
      <div style={{ position: "absolute", left: 14, right: 14, top: 56, zIndex: 5, display: "flex", flexDirection: "column", gap: 8 }}>
        {!nav && (
          <>
            <form onSubmit={(e) => { e.preventDefault(); go(q); }} className="glass" style={{ display: "flex", alignItems: "center", gap: 8, borderRadius: 999, padding: "5px 5px 5px 16px" }}>
              <Icon name="pin" size={17} color="var(--lime)" />
              <label htmlFor="map-search" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Where to?</label>
              <input id="map-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Where to?" autoComplete="off" style={{ flex: 1, background: "none", border: 0, outline: "none", color: "var(--text)", font: "500 14px var(--font-ui)", minWidth: 0 }} />
              <button type="submit" disabled={busy} className="btn btn-lime" style={{ height: 38, padding: "0 16px", fontSize: 13 }}>{busy ? "…" : "Go"}</button>
            </form>
            <div style={{ display: "flex", gap: 6, overflowX: "auto", scrollbarWidth: "none" }}>
              {QUICK.map((d) => (
                <button key={d} type="button" className="glass" onClick={() => go(d)} style={{ flexShrink: 0, height: 32, padding: "0 12px", borderRadius: 999, color: "var(--text)", fontSize: 11.5, cursor: "pointer" }}>{d}</button>
              ))}
            </div>
            {err && <span className="glass" style={{ alignSelf: "flex-start", padding: "6px 12px", borderRadius: 999, fontSize: 12, color: "var(--red-soft)" }}>{err}</span>}
          </>
        )}
      </div>

      <AnimatePresence>
        {nav && step && (
          <motion.div key="navcard" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} className="glass" style={{ position: "absolute", left: 14, right: 14, bottom: 96, zIndex: 5, borderRadius: 24, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <span style={{ width: 46, height: 46, borderRadius: 15, background: "linear-gradient(180deg,#e4fc80,#c6e647)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "inset 0 1px 0 rgba(255,255,255,.7)" }}>
                <Icon name="navigate" size={20} stroke={2.2} color="#0b0c0a" />
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.2 }}>{step.text}</span>
                <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>To {nav.destination} · {fmtKm(left)} · {Math.max(1, Math.round((nav.durationS * left) / Math.max(1, nav.distanceM) / 60))} min</span>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
              <button type="button" className="btn btn-ghost" style={{ height: 40, fontSize: 12.5 }} onClick={app.nextStep}>Next step</button>
              <a className="btn btn-ghost" style={{ height: 40, fontSize: 12.5 }} target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${nav.to.lat},${nav.to.lng}&travelmode=two-wheeler`}>Google Maps</a>
              <button type="button" className="btn btn-red" style={{ height: 40, fontSize: 12.5 }} onClick={() => app.setNav(null)}>End</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ Family */

function FamilyTab() {
  const app = useApp();
  return (
    <div>
      <PageTitle eyebrow="Emergency contacts" title="Family" action={<button type="button" className="neu-btn" onClick={() => app.setTab("account")} style={{ height: 34, padding: "0 14px", borderRadius: 999, color: "var(--text)", fontSize: 12 }}>Edit</button>} />
      <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="glass" style={{ borderRadius: 22, padding: 14, display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ width: 36, height: 36, borderRadius: 12, background: "rgba(212,242,90,.12)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Icon name="chat" size={17} color="var(--lime)" />
          </span>
          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--muted)" }}>
            If you crash and don’t answer, they get your live location. You can also say “{app.prefs.companionName}, call Mom”.
          </p>
        </div>
        {app.profile.contacts.map((c, i) => (
          <Tilt key={c.name + i} className="neu" max={4} style={{ borderRadius: 20, padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}>
            <Avatar name={c.name} i={i} size={42} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>{c.name}</span>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{c.relation} · {c.phone || "No number yet"}</span>
            </div>
            {c.phone ? (
              <>
                <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="neu-btn icon-btn" aria-label={`Call ${c.name}`} style={{ color: "var(--lime)" }}><Icon name="phone" size={17} /></a>
                <a href={`https://wa.me/${c.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="neu-btn icon-btn" aria-label={`WhatsApp ${c.name}`} style={{ color: "var(--lime)" }}><Icon name="chat" size={17} /></a>
              </>
            ) : (
              <button type="button" className="neu-btn" onClick={() => app.setTab("account")} style={{ height: 34, padding: "0 12px", borderRadius: 999, color: "var(--lime)", fontSize: 12 }}>Add number</button>
            )}
          </Tilt>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Account */

function AccountTab() {
  const app = useApp();
  const router = useRouter();
  const [draft, setDraft] = useState(app.profile);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(app.profile), [app.profile]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(app.profile);
  const setC = (i: number, patch: Partial<EmergencyContact>) => setDraft((d) => ({ ...d, contacts: d.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const save = () => {
    const initials = draft.name.split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase();
    app.setProfile({ ...draft, initials, contacts: draft.contacts.filter((c) => c.name.trim()) });
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  };

  const field = (label: string, key: "name" | "bloodGroup" | "allergies" | "conditions", placeholder?: string) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{label}</span>
      <input className="field" value={draft[key]} placeholder={placeholder} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </label>
  );

  return (
    <div>
      <PageTitle eyebrow="Account · Medical ID" title={app.profile.name} />
      <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="neu" style={{ borderRadius: 24, padding: 14, display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
          {[
            { href: "/settings", icon: "card" as const, label: "Settings & connectors" },
            { href: "/notifications", icon: "bell" as const, label: `Notifications${app.unread ? ` · ${app.unread}` : ""}` },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="neu-btn" style={{ borderRadius: 16, padding: 12, display: "flex", alignItems: "center", gap: 10, color: "var(--text)", fontSize: 12.5, fontWeight: 500 }}>
              <Icon name={l.icon} size={18} color="var(--lime)" /> {l.label}
            </Link>
          ))}
        </div>

        <section className="neu" style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 className="mono" style={{ margin: 0, fontSize: 9.5, fontWeight: 500, color: "var(--muted)" }}>Medical ID · shown to the hospital after a crash</h2>
          {field("Full name", "name")}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Age</span>
              <input className="field" inputMode="numeric" value={draft.age || ""} onChange={(e) => setDraft({ ...draft, age: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Blood group</span>
              <select className="field" value={draft.bloodGroup} onChange={(e) => setDraft({ ...draft, bloodGroup: e.target.value })}>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"].map((b) => <option key={b}>{b}</option>)}
              </select>
            </label>
          </div>
          {field("Allergies", "allergies", "None reported")}
          {field("Medical conditions", "conditions", "None reported")}
        </section>

        <section className="neu" style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 className="mono" style={{ margin: 0, fontSize: 9.5, fontWeight: 500, color: "var(--muted)" }}>Emergency contacts</h2>
          {draft.contacts.map((c, i) => (
            <div key={i} className="neu-in" style={{ borderRadius: 18, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)", gap: 8 }}>
                <input className="field" aria-label="Contact name" placeholder="Name" value={c.name} onChange={(e) => setC(i, { name: e.target.value })} />
                <input className="field" aria-label="Relation" placeholder="Relation" value={c.relation} onChange={(e) => setC(i, { relation: e.target.value })} />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="field" aria-label="Phone number" type="tel" placeholder="+91 98765 43210" value={c.phone} onChange={(e) => setC(i, { phone: e.target.value })} />
                <button type="button" className="neu-btn icon-btn" aria-label={`Remove ${c.name || "contact"}`} onClick={() => setDraft((d) => ({ ...d, contacts: d.contacts.filter((_, j) => j !== i) }))} style={{ flexShrink: 0, width: 46, height: 46, color: "var(--red-soft)" }}>×</button>
              </div>
            </div>
          ))}
          <button type="button" className="neu-btn" onClick={() => setDraft((d) => ({ ...d, contacts: [...d.contacts, { name: "", relation: "", phone: "" }] }))} style={{ height: 44, borderRadius: 999, color: "var(--lime)", fontSize: 13, fontWeight: 500 }}>+ Add contact</button>
        </section>

        <button type="button" disabled={!dirty} className="btn btn-lime" style={{ height: 52 }} onClick={save}>{saved ? "Saved ✓" : dirty ? "Save changes" : "All changes saved"}</button>
        <button type="button" className="btn btn-ghost" style={{ height: 46, fontSize: 13 }} onClick={() => router.push("/hospital")}>Open the hospital console (demo)</button>
      </div>
    </div>
  );
}

