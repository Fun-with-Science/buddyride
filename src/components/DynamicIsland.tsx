"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useApp, type NowPlaying } from "./AppProvider";
import { Orb } from "./Depth";

type Mode = "companion" | "nav" | "music" | "ride" | null;

/** What the island is about right now, skipping anything the rider closed with ×. */
function pickMode(app: ReturnType<typeof useApp>, hidden: Set<string>): { mode: Mode; key: string } {
  const { companion, nav, nowPlaying, riding } = app;
  if (!companion.open && companion.state !== "idle") return { mode: "companion", key: "companion" };
  if (nav && !hidden.has(`nav:${nav.destination}`)) return { mode: "nav", key: `nav:${nav.destination}` };
  if (nowPlaying && !hidden.has(`music:${nowPlaying.id}`)) return { mode: "music", key: `music:${nowPlaying.id}` };
  if (riding && !hidden.has("ride")) return { mode: "ride", key: "ride" };
  return { mode: null, key: "" };
}

// Shared so the header knows when to hide its location pill.
let hiddenKeys = new Set<string>();
const listeners = new Set<() => void>();
function setHidden(next: Set<string>) {
  hiddenKeys = next;
  listeners.forEach((l) => l());
}
function useHidden() {
  const [h, setH] = useState(hiddenKeys);
  useEffect(() => {
    const l = () => setH(hiddenKeys);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return h;
}

export function useIslandMode(): Mode {
  const app = useApp();
  return pickMode(app, useHidden()).mode;
}

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

function fmtDist(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
}
function fmtTime(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** iPhone-style island: now playing, next turn, the companion talking, or the ride timer. */
export function DynamicIsland() {
  const app = useApp();
  const hidden = useHidden();
  const { mode, key } = pickMode(app, hidden);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // A different activity starts small.
  useEffect(() => setOpen(false), [key]);

  // Forget a closed activity once it ends, so the same route or song shows again next time.
  const navKey = app.nav ? `nav:${app.nav.destination}` : "";
  const musicKey = app.nowPlaying ? `music:${app.nowPlaying.id}` : "";
  const rideKey = app.riding ? "ride" : "";
  useEffect(() => {
    const live = new Set([navKey, musicKey, rideKey]);
    const kept = [...hidden].filter((k) => live.has(k));
    if (kept.length !== hidden.size) setHidden(new Set(kept));
  }, [hidden, navKey, musicKey, rideKey]);

  // Tap anywhere outside the island to shrink it.
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!mode) return null;

  const canExpand = mode === "music" || mode === "nav";
  const expanded = open && canExpand;
  const w = expanded ? 350 : mode === "ride" ? 132 : mode === "music" ? 250 : 230;
  const h = expanded ? (mode === "music" ? 168 : 140) : 36;

  const close = () => {
    setOpen(false);
    // The built-in player stops; Spotify and navigation keep going, the island just lets go.
    if (mode === "music" && app.nowPlaying?.source === "player") app.media("stop");
    else setHidden(new Set(hidden).add(key));
  };

  return (
    <div className="island-wrap">
      <motion.div
        ref={ref}
        className="island"
        initial={{ opacity: 0, y: -10, scale: 0.9 }}
        animate={{ opacity: 1, y: 0, scale: 1, width: w, height: h, borderRadius: expanded ? 32 : 20 }}
        transition={spring}
        onClick={() => canExpand && setOpen((o) => !o)}
        role={canExpand ? "button" : undefined}
        aria-expanded={canExpand ? expanded : undefined}
        aria-label={mode === "music" ? "Now playing" : mode === "nav" ? "Next turn" : undefined}
        style={{ maxWidth: "calc(100% - 24px)", cursor: canExpand ? "pointer" : "default" }}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={`${mode}-${expanded}`} initial={{ opacity: 0, filter: "blur(4px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, filter: "blur(4px)" }} transition={{ duration: 0.16 }} style={{ height: "100%" }}>
            {mode === "companion" && <CompanionPill />}
            {mode === "ride" && <RidePill />}
            {mode === "nav" && (expanded ? <NavExpanded onClose={close} /> : <NavPill />)}
            {mode === "music" && app.nowPlaying && (expanded ? <MusicExpanded np={app.nowPlaying} onClose={close} /> : <MusicPill np={app.nowPlaying} />)}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div style={{ height: 36, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "0 6px 0 8px" }}>{children}</div>;
}

function CloseBtn({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" aria-label="Close" onClick={(e) => { e.stopPropagation(); onClose(); }} style={{ ...ctlBtn, width: 28, height: 28, borderRadius: "50%", background: "rgba(255,255,255,.1)", color: "#6e6e73", flexShrink: 0 }}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  );
}

function CompanionPill() {
  const { companion } = useApp();
  const label = companion.state === "listening" ? "Listening…" : companion.state === "thinking" ? "Thinking…" : "Speaking";
  return (
    <Row>
      <Orb size={22} state={companion.state} />
      <span style={{ fontSize: 12, fontWeight: 600, flex: 1 }}>{label}</span>
      <span className={`eq${companion.state === "speaking" ? "" : " paused"}`} style={{ marginRight: 6 }}><span /><span /><span /><span /></span>
    </Row>
  );
}

function RidePill() {
  const { rideStart } = useApp();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = rideStart ? Math.max(0, Math.floor((nowMs - rideStart) / 1000)) : 0;
  return (
    <Row>
      <span className="blink" style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--red)", marginLeft: 4 }} />
      <span className="tnum mono" style={{ fontSize: 11, color: "var(--accent)", marginRight: 6 }}>{String(Math.floor(s / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}</span>
    </Row>
  );
}

function turnIcon(text: string) {
  if (/u-turn/i.test(text)) return "M9 20V9a4 4 0 0 1 8 0v4M14 10l3 3 3-3";
  if (/left/i.test(text)) return "M15 18l-6-6 6-6";
  if (/right/i.test(text)) return "M9 6l6 6-6 6";
  if (/arrived/i.test(text)) return "M5 12.5l4.5 4.5L19 7.5";
  return "M12 19V5M6 11l6-6 6 6";
}

function NavPill() {
  const { nav, navStep } = useApp();
  if (!nav) return null;
  const step = nav.steps[Math.min(navStep + 1, nav.steps.length - 1)];
  return (
    <Row>
      <span style={{ width: 24, height: 24, borderRadius: 8, background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={turnIcon(step.text)} /></svg>
      </span>
      <span style={{ fontSize: 11.5, fontWeight: 600, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{step.text}</span>
      <span className="tnum mono" style={{ fontSize: 10, color: "var(--accent)", marginRight: 6 }}>{fmtDist(nav.steps[navStep]?.distanceM ?? 0)}</span>
    </Row>
  );
}

function NavExpanded({ onClose }: { onClose: () => void }) {
  const { nav, navStep, setNav, nextStep } = useApp();
  if (!nav) return null;
  const step = nav.steps[Math.min(navStep + 1, nav.steps.length - 1)];
  const left = nav.steps.slice(navStep).reduce((s, x) => s + x.distanceM, 0);
  const mins = Math.max(1, Math.round((nav.durationS * left) / Math.max(1, nav.distanceM) / 60));
  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <span style={{ width: 44, height: 44, borderRadius: 14, background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={turnIcon(step.text)} /></svg>
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 }}>
          <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.2 }}>{step.text}</span>
          <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>To {nav.destination} · {fmtDist(left)} · {mins} min</span>
        </div>
        <CloseBtn onClose={onClose} />
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: "auto" }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="btn btn-ghost" style={{ height: 36, flex: 1, fontSize: 12 }} onClick={nextStep}>Next step</button>
        <button type="button" className="btn btn-red" style={{ height: 36, flex: 1, fontSize: 12 }} onClick={() => setNav(null)}>End route</button>
      </div>
    </div>
  );
}

function Art({ np, size }: { np: NonNullable<NowPlaying>; size: number }) {
  return np.art ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={np.art} alt="" width={size} height={size} style={{ borderRadius: size > 30 ? 12 : 7, objectFit: "cover", flexShrink: 0 }} />
  ) : (
    <span style={{ width: size, height: size, borderRadius: size > 30 ? 12 : 7, flexShrink: 0, background: np.source === "spotify" ? "linear-gradient(135deg,#1ed760,#0b6b30)" : "linear-gradient(135deg,#007aff,#6f8a17)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M9 18V6l11-2v12" stroke="#fff" strokeWidth="2" fill="none" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>
    </span>
  );
}

const PLAY = "M7 5v14l12-7z";
const PAUSE = "M6 5h4v14H6zM14 5h4v14h-4z";

function MusicPill({ np }: { np: NonNullable<NowPlaying> }) {
  const { media } = useApp();
  return (
    <Row>
      <Art np={np} size={24} />
      <span className={`eq${np.playing ? "" : " paused"}`}><span /><span /><span /><span /></span>
      <span style={{ fontSize: 11.5, fontWeight: 600, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{np.title}</span>
      <button type="button" aria-label={np.playing ? "Pause" : "Play"} onClick={(e) => { e.stopPropagation(); media(np.playing ? "pause" : "resume"); }} style={{ ...ctlBtn, width: 28, height: 28, borderRadius: "50%", background: "rgba(255,255,255,.12)" }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={np.playing ? PAUSE : PLAY} /></svg>
      </button>
    </Row>
  );
}

function MusicExpanded({ np, onClose }: { np: NonNullable<NowPlaying>; onClose: () => void }) {
  const { media, seek, mediaError } = useApp();
  const pct = np.durationMs ? Math.min(100, (np.progressMs / np.durationMs) * 100) : 0;
  const ctl = (e: React.MouseEvent, c: "pause" | "resume" | "next" | "previous") => {
    e.stopPropagation();
    media(c);
  };
  return (
    <div style={{ padding: "14px 14px 12px", display: "flex", flexDirection: "column", gap: 9, height: "100%" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Art np={np} size={46} />
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 }}>
          <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{np.title}</span>
          <span style={{ fontSize: 11.5, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{np.artist}</span>
        </div>
        <CloseBtn onClose={onClose} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="mono tnum" style={{ fontSize: 9, color: "var(--dim)", width: 26 }}>{fmtTime(np.progressMs)}</span>
        <div
          role="slider"
          aria-label="Song position"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          tabIndex={0}
          onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width); }}
          style={{ flex: 1, height: 14, display: "flex", alignItems: "center", cursor: "pointer" }}
        >
          <div style={{ width: "100%", height: 4, borderRadius: 4, background: "rgba(255,255,255,.14)", overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: 4, background: "var(--accent)", transition: "width .25s linear" }} />
          </div>
        </div>
        <span className="mono tnum" style={{ fontSize: 9, color: "var(--dim)", width: 26, textAlign: "right" }}>{fmtTime(np.durationMs)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "center", gap: 26, alignItems: "center", position: "relative" }}>
        <button type="button" aria-label="Previous" onClick={(e) => ctl(e, "previous")} style={ctlBtn}><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg></button>
        <button type="button" aria-label={np.playing ? "Pause" : "Play"} onClick={(e) => ctl(e, np.playing ? "pause" : "resume")} style={{ ...ctlBtn, width: 42, height: 42, borderRadius: "50%", background: "var(--text)", color: "#ffffff" }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={np.playing ? PAUSE : PLAY} /></svg>
        </button>
        <button type="button" aria-label="Next" onClick={(e) => ctl(e, "next")} style={ctlBtn}><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg></button>
        <a href={np.full} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="mono" style={{ position: "absolute", right: 0, fontSize: 8.5, color: "var(--dim)", textDecoration: "none" }}>
          {np.preview ? "Full song ↗" : "Spotify ↗"}
        </a>
      </div>
      {mediaError && <span style={{ fontSize: 10.5, color: "var(--red-soft)", textAlign: "center" }}>{mediaError}</span>}
    </div>
  );
}

const ctlBtn: React.CSSProperties = { width: 34, height: 34, border: 0, background: "none", color: "var(--text)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 };
