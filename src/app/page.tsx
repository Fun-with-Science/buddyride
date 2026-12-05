"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { TabBar } from "@/components/TabBar";
import { SlideToStart } from "@/components/SlideToStart";
import { Icon, PersonGlyph } from "@/components/Icon";
import { RiderShell } from "@/components/RiderShell";
import { HoloCard, Orb, Parallax, ShineText, Tilt } from "@/components/Depth";
import { useApp } from "@/components/AppProvider";
import { useIslandMode } from "@/components/DynamicIsland";
import { requestMotionPermission, usePhoneMode } from "@/hooks/usePhoneMode";
import { useBattery } from "@/hooks/useDevice";
import { CRASH_HOLD_MS } from "@/lib/profile";
import type { EmergencyContact } from "@/lib/types";
import { api } from "@/lib/api";
import { hasNativeCrashGuard } from "@/lib/native";
import { MapScreen } from "@/components/MapScreen";
import BikeHero from "@/components/BikeHero";

const LiveMap = dynamic(() => import("@/components/LiveMap"), { ssr: false, loading: () => <div style={{ height: "100%", background: "#e9edf2" }} /> });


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
  const [mapSheet, setMapSheet] = useState<"preview" | "nav" | null>(null);
  // Which way the tab change goes along the bar (+1 right, -1 left).
  const tabIndex = TAB_ORDER.indexOf(app.tab);
  const [prevTab, setPrevTab] = useState(tabIndex);
  const [dir, setDir] = useState(0);
  if (prevTab !== tabIndex) {
    setDir(tabIndex > prevTab ? 1 : -1);
    setPrevTab(tabIndex);
  }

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
    <RiderShell orbBottom={app.tab !== "map" ? 98 : mapSheet === "preview" ? 324 : mapSheet === "nav" ? 204 : 98}>
      <div className="screen" style={{ paddingBottom: app.tab === "map" ? 0 : 112 }}>
        {/* Tabs slide in the direction you move along the bar and cross-fade, with no wait between them. */}
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div
            key={app.tab}
            custom={dir}
            variants={TAB_MOTION}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: "spring", stiffness: 420, damping: 40, mass: 0.8, opacity: { duration: 0.18 } }}
            style={{ willChange: "transform, opacity", ...(app.tab === "map" ? { height: "100%" } : {}) }}
          >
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
            {app.tab === "map" && <MapScreen onSheet={setMapSheet} />}
            {app.tab === "family" && <FamilyTab />}
            {app.tab === "account" && <AccountTab />}
          </motion.div>
        </AnimatePresence>
      </div>
      <TabBar active={app.tab} onChange={app.setTab} />
    </RiderShell>
  );
}

const TAB_ORDER = ["home", "rides", "map", "family", "account"];
const TAB_MOTION = {
  enter: (d: number) => ({ opacity: 0, x: d * 28, scale: 0.985 }),
  center: { opacity: 1, x: 0, scale: 1 },
  exit: (d: number) => ({ opacity: 0, x: d * -28, scale: 0.985 }),
};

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
        style={{ position: "relative", width: 42, height: 42, borderRadius: "50%", padding: 2, border: 0, cursor: "pointer", background: "conic-gradient(from 200deg, #007aff, rgba(0, 122, 255, .15), #007aff)" }}
      >
        <span style={{ display: "flex", width: "100%", height: "100%", borderRadius: "50%", background: "linear-gradient(180deg,#eef2f8,#d9dfea)", alignItems: "flex-end", justifyContent: "center", overflow: "hidden" }}>
          <span style={{ marginBottom: -4, display: "flex" }}><PersonGlyph size={30} color="#6e6e73" /></span>
        </span>
        <span style={{ position: "absolute", right: 0, bottom: 0, width: 11, height: 11, borderRadius: "50%", background: "var(--accent)", border: "2.5px solid #ffffff" }} />
      </button>
      {!island && (
        <span className="glass" style={{ display: "inline-flex", alignItems: "center", gap: 7, height: 42, padding: "0 14px 0 11px", borderRadius: 999, fontSize: 13, fontWeight: 500 }}>
          <Icon name="pin" size={16} stroke={1.9} color="var(--accent)" />
          <span style={{ maxWidth: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{app.place || (app.hereKnown ? "Finding place…" : app.geoError ?? "Locating…")}</span>
        </span>
      )}
      <button type="button" onClick={() => app.setNoticesOpen(true)} className="glass press icon-btn" aria-label={`Notifications, ${app.unread} unread`} aria-haspopup="dialog" style={{ position: "relative", cursor: "pointer", color: "var(--text)" }}>
        <Icon name="bell" size={18} />
        {app.unread > 0 && (
          <span className="tnum" style={{ position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 999, background: "var(--red)", color: "#fff", fontSize: 9.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 0 2px #ffffff" }}>{app.unread}</span>
        )}
      </button>
    </header>
  );
}

function Dot() {
  return <span style={{ width: 3, height: 3, borderRadius: "50%", background: "#c7c7cc" }} />;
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
  const warning = p.heldMs > 0;
  const sensorText = !app.riding ? "Ready" : p.sensor === "live" ? "Live" : p.sensor === "unavailable" ? "None" : "…";
  const lastReply = [...app.companion.messages].reverse().find((m) => m.role === "assistant");

  return (
    <div>
      <div style={{ position: "relative" }}>
        <div style={{ height: 330, overflow: "hidden", position: "relative" }}>
        <Parallax depth={-14} style={{ position: "absolute", inset: -16 }}>
        <LiveMap here={app.here} route={null} height={362} interactive={false} zoom={app.hereKnown ? 16.25 : 4.5} />
        </Parallax>
        </div>
        <Header />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(238, 241, 247, .65) 0%, rgba(238, 241, 247, 0) 30%, rgba(238, 241, 247, 0) 55%, #eef1f7 100%)", pointerEvents: "none" }} />
      </div>

      <div style={{ position: "relative", marginTop: -78, padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <HoloCard className="glass" wrapClassName="rise" style={{ borderRadius: 26, padding: 16, display: "flex", flexDirection: "column", gap: 11 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 9, minWidth: 0 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="chip chip-accent" style={{ alignSelf: "flex-start" }}>
                  <Icon name="shield" size={12} stroke={2} />
                  <span className={app.riding ? "live" : undefined}>{app.riding ? "Ride live" : "Armed"}</span>
                </span>
                <span className="mono tnum" style={{ fontSize: 9, color: "var(--dim)", display: "inline-flex", alignItems: "center", gap: 4 }} aria-label={p.battery == null ? "Battery level not shared by this browser" : `Phone battery ${pct} percent`}>
                  <svg width="18" height="10" viewBox="0 0 18 10" aria-hidden="true"><rect x="0.5" y="0.5" width="15" height="9" rx="2.5" fill="none" stroke="currentColor" /><rect x="16.3" y="3" width="1.4" height="4" rx=".7" fill="currentColor" /><rect x="2" y="2" width={Math.max(1, (12 * pct) / 100)} height="6" rx="1.4" fill={pct <= 20 ? "var(--red)" : "var(--green)"} /></svg>
                  {p.battery == null ? "—" : `${pct}%`}
                </span>
              </span>
              <h1 className="hero-title tnum">
                {app.riding ? "On ride," : "Ready to ride,"}
                <ShineText className="serif">{app.riding ? p.clock : app.profile.name.split(" ")[0]}</ShineText>
              </h1>
            </div>
            {/* rider on the bike: foot down while parked, tucked in and rolling on a ride */}
            <div style={{ flexShrink: 0, margin: "2px -10px -14px -24px", pointerEvents: "none" }}>
              <BikeHero riding={app.riding} speedKmh={app.speedKmh ?? 0} width={168} />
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

          <div className="mono" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid rgba(60, 60, 67, .12)", fontSize: 9, color: "var(--dim)" }}>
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
            <span className="mono" style={{ fontSize: 8.5, color: "var(--accent)" }}>{app.prefs.companionName} · your companion</span>
            <span style={{ fontSize: 12.5, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {lastReply ? lastReply.text : `“Hey ${app.prefs.companionName}, find a petrol pump near me”`}
            </span>
          </span>
          <Icon name="mic" size={18} color="var(--accent)" />
        </button>

        <div className="rise" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, animationDelay: ".08s" }}>
          <Tile label="Tilt" value={app.riding && p.tilt != null ? `${p.tilt}°` : "—"} tint="rgba(0, 122, 255, .12)">
            <Icon name="bike" size={19} color="var(--accent)" className="lean" />
          </Tile>
          <Tile label="Blood" value={app.profile.bloodGroup} tint="rgba(255, 59, 48, .13)">
            <Icon name="drop" size={17} color="#ff3b30" />
          </Tile>
          <Tile label="Family" value={String(app.profile.contacts.length)}>
            <span style={{ display: "flex" }}>
              {app.profile.contacts.slice(0, 2).map((c, i) => <Avatar key={c.name + i} name={c.name} i={i} overlap={i > 0} />)}
            </span>
          </Tile>
        </div>

        {app.nav && (
          <button type="button" onClick={() => app.setTab("map")} className="hair" style={{ borderRadius: 18, padding: "10px 12px", display: "flex", alignItems: "center", gap: 11, color: "var(--text)", cursor: "pointer", textAlign: "left" }}>
            <span style={{ width: 30, height: 30, borderRadius: 10, background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon name="navigate" size={15} stroke={2.2} color="#ffffff" /></span>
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
  const rides = app.rides;
  const totalKm = rides.reduce((t, r) => t + (r.distance_m ?? 0), 0) / 1000;
  const incidents = rides.reduce((t, r) => t + r.incidents, 0);
  const dur = (s: number | null) => { const m = Math.max(1, Math.round((s ?? 0) / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
  return (
    <div>
      <PageTitle eyebrow="Your history" title="Rides" />
      <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="neu" style={{ borderRadius: 24, padding: 16, display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
          {[["Rides", String(rides.length)], ["Distance", `${totalKm.toFixed(totalKm >= 10 ? 0 : 1)} km`], ["Incidents", String(incidents)]].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{k}</span>
              <span className="tnum" style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-.02em" }}>{v}</span>
            </div>
          ))}
        </div>
        {rides.length === 0 && <p style={{ margin: 4, fontSize: 13, color: "var(--muted)" }}>No rides yet. Slide to start a ride on Home; it is saved here when you finish.</p>}
        {rides.map((r, i) => (
          <motion.div key={r.id} className="neu" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }} style={{ borderRadius: 18, padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 36, height: 36, borderRadius: 12, background: "rgba(0, 122, 255, .1)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Icon name="bike" size={18} color="var(--accent)" />
            </span>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
              <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {r.start_place && r.end_place && r.start_place !== r.end_place ? `${r.start_place.split(",")[0]} → ${r.end_place.split(",")[0]}` : r.start_place || r.end_place || "Ride"}
              </span>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>
                {new Date(r.started_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {dur(r.duration_s)} · {((r.distance_m ?? 0) / 1000).toFixed(1)} km{r.incidents ? ` · ${r.incidents} alert` : ""}
              </span>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Map */

/* ------------------------------------------------------------------ Family */

function FamilyTab() {
  const app = useApp();
  return (
    <div>
      <PageTitle eyebrow="Emergency contacts" title="Family" action={<button type="button" className="neu-btn" onClick={() => app.setTab("account")} style={{ height: 34, padding: "0 14px", borderRadius: 999, color: "var(--text)", fontSize: 12 }}>Edit</button>} />
      <div style={{ padding: "0 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="glass" style={{ borderRadius: 22, padding: 14, display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ width: 36, height: 36, borderRadius: 12, background: "rgba(0, 122, 255, .12)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Icon name="chat" size={17} color="var(--accent)" />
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
                <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="neu-btn icon-btn" aria-label={`Call ${c.name}`} style={{ color: "var(--accent)" }}><Icon name="phone" size={17} /></a>
                <a href={`https://wa.me/${c.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="neu-btn icon-btn" aria-label={`WhatsApp ${c.name}`} style={{ color: "var(--accent)" }}><Icon name="chat" size={17} /></a>
              </>
            ) : (
              <button type="button" className="neu-btn" onClick={() => app.setTab("account")} style={{ height: 34, padding: "0 12px", borderRadius: 999, color: "var(--accent)", fontSize: 12 }}>Add number</button>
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
              <Icon name={l.icon} size={18} color="var(--accent)" /> {l.label}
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
          <button type="button" className="neu-btn" onClick={() => setDraft((d) => ({ ...d, contacts: [...d.contacts, { name: "", relation: "", phone: "" }] }))} style={{ height: 44, borderRadius: 999, color: "var(--accent)", fontSize: 13, fontWeight: 500 }}>+ Add contact</button>
        </section>

        <button type="button" disabled={!dirty} className="btn btn-accent" style={{ height: 52 }} onClick={save}>{saved ? "Saved ✓" : dirty ? "Save changes" : "All changes saved"}</button>
        <button type="button" className="btn btn-ghost" style={{ height: 46, fontSize: 13 }} onClick={() => router.push("/hospital")}>Open the hospital console (demo)</button>
        <button type="button" className="btn btn-ghost" style={{ height: 46, fontSize: 13, color: "var(--red-soft)" }} onClick={() => app.signOut()}>
          Sign out{app.auth.email ? ` · ${app.auth.email}` : ""}
        </button>
      </div>
    </div>
  );
}

