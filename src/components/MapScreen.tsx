"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { useApp } from "./AppProvider";
import { Icon } from "./Icon";
import { api } from "@/lib/api";
import type { LatLng, NavRoute } from "@/lib/companion-types";

const LiveMap = dynamic(() => import("./LiveMap"), { ssr: false, loading: () => <div style={{ height: "100%", background: "#e9edf2" }} /> });

type Place = { name: string; address: string; lat: number; lng: number; distanceM: number };
type Field = "pickup" | "dest";

// Searches around wherever the rider is.
const QUICK: [string, string][] = [["Petrol pump", "fuel"], ["Hospital", "hospital"], ["Bike mechanic", "mechanic"], ["Police", "police"], ["ATM", "atm"], ["Pharmacy", "pharmacy"], ["Café", "cafe"]];
const fmtKm = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m / 10) * 10} m`);
const fmtMin = (s: number) => {
  const m = Math.max(1, Math.round(s / 60));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const arrival = (s: number) => new Date(Date.now() + s * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
const spring = { type: "spring" as const, stiffness: 380, damping: 34 };

/** Arrow for a turn instruction, drawn in the banner while navigating. */
function TurnArrow({ text, size = 26 }: { text: string; size?: number }) {
  const t = text.toLowerCase();
  const d = t.includes("u-turn") ? "M8 20V9a4 4 0 0 1 8 0v7M13 13l3 3 3-3"
    : t.includes("left") ? "M17 20V12a3 3 0 0 0-3-3H6M10 5L6 9l4 4"
    : t.includes("right") ? "M7 20V12a3 3 0 0 1 3-3h8M14 5l4 4-4 4"
    : t.includes("arrived") ? "M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"
    : t.includes("roundabout") ? "M12 21v-5M12 16a4 4 0 1 0-4-4M8 12H4M8 8 4 12l4 4"
    : "M12 20V5M6 11l6-6 6 6";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  );
}

/**
 * Map tab, laid out like the map apps people already know: where you are (blue dot),
 * a pickup and a destination box with suggestions as you type, a route preview with
 * time, distance and arrival, then turn-by-turn navigation.
 */
export function MapScreen({ onSheet }: { onSheet?: (sheet: "preview" | "nav" | null) => void }) {
  const app = useApp();
  const [pickup, setPickup] = useState<Place | null>(null); // null = your location
  const [dest, setDest] = useState<Place | null>(null);
  const [field, setField] = useState<Field | null>(null);
  const [text, setText] = useState({ pickup: "", dest: "" });
  const [hits, setHits] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [preview, setPreview] = useState<NavRoute | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [recenter, setRecenter] = useState(0);
  const [showSteps, setShowSteps] = useState(false);
  const destInput = useRef<HTMLInputElement>(null);
  const [chip, setChip] = useState<string | null>(null);

  const nav = app.nav;
  const start: LatLng = pickup ?? app.here;

  // Suggestions while typing (debounced, nearest first).
  const q = field ? text[field] : "";
  useEffect(() => {
    if (chip && q === chip) return; // showing a category's nearby results
    if (!field || q.trim().length < 2) { setHits([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(api(`/api/places?q=${encodeURIComponent(q.trim())}&lat=${app.here.lat}&lng=${app.here.lng}`), { signal: ctrl.signal });
        const j = (await r.json()) as { places?: Place[] };
        setHits(j.places ?? []);
      } catch { /* typing again cancels the last search */ }
      setSearching(false);
    }, 320);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, field, chip, app.here.lat, app.here.lng]);

  const plan = async (to: Place | string, from: LatLng) => {
    setBusy(true);
    setErr(null);
    try {
      const qs = typeof to === "string"
        ? `to=${encodeURIComponent(to)}`
        : `toLat=${to.lat}&toLng=${to.lng}&toName=${encodeURIComponent(to.name)}&toAddress=${encodeURIComponent(to.address)}`;
      const r = await fetch(api(`/api/navigate?${qs}&lat=${from.lat}&lng=${from.lng}`));
      const j = (await r.json()) as { route?: NavRoute; error?: string };
      if (!r.ok || !j.route) throw new Error(j.error || "No route found");
      setPreview(j.route);
      if (typeof to === "string") setText((t) => ({ ...t, dest: j.route!.destination }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No route found");
    }
    setBusy(false);
  };

  const pick = (p: Place) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (field === "pickup") {
      setPickup(p);
      setText((t) => ({ ...t, pickup: p.name }));
      setField(null);
      if (dest) plan(dest, p);
      else setTimeout(() => destInput.current?.focus(), 50);
    } else {
      setDest(p);
      setText((t) => ({ ...t, dest: p.name }));
      setField(null);
      plan(p, start);
    }
    setHits([]);
  };

  // A category chip lists the nearest real places of that kind around the rider, closest first.
  const quick = async (label: string, kind: string) => {
    setDest(null);
    setPreview(null);
    setErr(null);
    setChip(label);
    setField("dest");
    setText((t) => ({ ...t, dest: label }));
    setHits([]);
    setSearching(true);
    try {
      const r = await fetch(api(`/api/nearby?kind=${kind}&lat=${app.here.lat}&lng=${app.here.lng}`));
      const j = (await r.json()) as { places?: Place[]; error?: string };
      setHits(j.places ?? []);
      if (!j.places?.length) setErr(j.error || `No ${label.toLowerCase()} found nearby`);
    } catch {
      setErr("Search didn't respond. Try again.");
    }
    setSearching(false);
  };

  const clear = () => {
    setPreview(null);
    setDest(null);
    setPickup(null);
    setText({ pickup: "", dest: "" });
    setErr(null);
    setShowSteps(false);
  };

  const startNav = () => {
    if (!preview) return;
    app.setNav(preview);
    setPreview(null);
    setShowSteps(false);
  };

  const step = nav ? nav.steps[Math.min(app.navStep + 1, nav.steps.length - 1)] : null;
  const left = nav ? nav.steps.slice(app.navStep).reduce((s, x) => s + x.distanceM, 0) : 0;
  const leftS = nav ? (nav.durationS * left) / Math.max(1, nav.distanceM) : 0;
  const shown = nav ?? preview;
  const sheet = nav ? "nav" : preview ? "preview" : null;
  useEffect(() => { onSheet?.(sheet); }, [sheet, onSheet]);

  return (
    <div style={{ position: "relative", height: "100%" }}>
      <LiveMap here={app.here} route={shown} pickup={pickup} height="100%" zoom={app.hereKnown ? 15 : 4.5} recenter={recenter} inset={{ top: nav ? 150 : 190, bottom: nav ? 200 : 300 }} />

      {/* top: search card, or the next-turn banner while navigating */}
      <div style={{ position: "absolute", left: 12, right: 12, top: 12, zIndex: 6, display: "flex", flexDirection: "column", gap: 8 }}>
        <AnimatePresence mode="popLayout" initial={false}>
          {nav && step ? (
            <motion.div key="banner" initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }} transition={spring}
              style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px", borderRadius: 22, color: "#fff", background: "linear-gradient(180deg,#1f8a4c,#136c3a)", boxShadow: "0 16px 34px -14px rgba(19,108,58,.6)" }}>
              <span style={{ display: "flex", flexShrink: 0 }}><TurnArrow text={step.text} size={34} /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                <span className="tnum" style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-.02em", lineHeight: 1 }}>{fmtKm(nav.steps[app.navStep]?.distanceM ?? 0)}</span>
                <span style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.25 }}>{step.text}</span>
              </span>
            </motion.div>
          ) : (
            <motion.div key="search" initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }} transition={spring} className="glass solid" style={{ borderRadius: 22, padding: "6px 6px 6px 14px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "14px 1fr auto", alignItems: "center", columnGap: 12 }}>
                {/* pickup */}
                <span style={{ width: 12, height: 12, borderRadius: "50%", border: "3px solid var(--accent)", background: "#fff", justifySelf: "center" }} />
                <input
                  aria-label="Pickup point"
                  value={field === "pickup" ? text.pickup : pickup?.name ?? ""}
                  placeholder="Your location"
                  onFocus={() => { setField("pickup"); setText((t) => ({ ...t, pickup: "" })); }}
                  onChange={(e) => setText((t) => ({ ...t, pickup: e.target.value }))}
                  className="map-in"
                  style={{ height: 40, border: 0, outline: "none", background: "none", color: "var(--text)", font: "500 14.5px var(--font-ui)", minWidth: 0, borderBottom: "1px solid rgba(60,60,67,.12)" }}
                />
                {pickup ? (
                  <button type="button" aria-label="Use my location" onClick={() => { setPickup(null); if (dest) plan(dest, app.here); }} className="icon-btn" style={{ width: 34, height: 34, border: 0, background: "none" }}>
                    <Icon name="navigate" size={16} color="var(--accent)" />
                  </button>
                ) : <span />}
                {/* destination */}
                <span style={{ display: "flex", justifySelf: "center", color: "#ff3b30" }}><Icon name="pin" size={15} stroke={2.4} /></span>
                <input
                  ref={destInput}
                  aria-label="Where to?"
                  value={field === "dest" ? text.dest : preview?.destination ?? dest?.name ?? text.dest}
                  placeholder="Where to?"
                  onFocus={() => { setField("dest"); setText((t) => ({ ...t, dest: preview?.destination ?? t.dest })); }}
                  onChange={(e) => setText((t) => ({ ...t, dest: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === "Enter" && text.dest.trim()) { e.currentTarget.blur(); setField(null); plan(hits[0] ?? text.dest.trim(), start); } }}
                  style={{ height: 40, border: 0, outline: "none", background: "none", color: "var(--text)", font: "600 14.5px var(--font-ui)", minWidth: 0 }}
                />
                {preview || field ? (
                  <button type="button" aria-label="Clear" onClick={() => { setField(null); clear(); }} className="icon-btn" style={{ width: 34, height: 34, border: 0, background: "rgba(118,118,128,.12)" }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                ) : <span />}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* suggestions */}
        <AnimatePresence>
          {field && !nav && (
            <motion.div key="hits" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="glass solid" style={{ borderRadius: 20, padding: 6, maxHeight: 330, overflowY: "auto" }}>
              {field === "pickup" && (
                <button type="button" className="hit" onClick={() => { setPickup(null); setText((t) => ({ ...t, pickup: "" })); setField(null); if (dest) plan(dest, app.here); }}>
                  <span className="hit-ic" style={{ background: "rgba(0,122,255,.12)", color: "var(--accent)" }}><Icon name="navigate" size={15} /></span>
                  <span className="hit-t"><b>Your location</b><small>{app.hereKnown ? "Using GPS" : "Finding you…"}</small></span>
                </button>
              )}
              {hits.map((h) => (
                <button key={`${h.lat},${h.lng}`} type="button" className="hit" onClick={() => pick(h)}>
                  <span className="hit-ic"><Icon name="pin" size={15} /></span>
                  <span className="hit-t"><b>{h.name}</b><small>{h.address || "—"}</small></span>
                  <span className="mono tnum" style={{ fontSize: 9, color: "var(--dim)", flexShrink: 0 }}>{fmtKm(h.distanceM)}</span>
                </button>
              ))}
              {!hits.length && (
                <div style={{ padding: "10px 12px", fontSize: 12.5, color: "var(--dim)" }}>
                  {searching ? "Searching nearby…" : q.trim().length < 2 ? "Type a place, area or landmark" : "No matches nearby"}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {!field && !preview && !nav && (
          <div className="no-bar" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
            {QUICK.map(([d, kind]) => (
              <button key={d} type="button" className="glass press" onClick={() => quick(d, kind)} style={{ flexShrink: 0, height: 34, padding: "0 13px", borderRadius: 999, color: "var(--text)", fontSize: 12, fontWeight: 500, cursor: "pointer" }}>{d}</button>
            ))}
          </div>
        )}
        {busy && <span className="glass" style={{ alignSelf: "flex-start", padding: "7px 13px", borderRadius: 999, fontSize: 12, color: "var(--muted)" }}>Finding the best route…</span>}
        {err && <span className="glass" style={{ alignSelf: "flex-start", padding: "7px 13px", borderRadius: 999, fontSize: 12, color: "var(--red-soft)" }}>{err}</span>}
      </div>

      {/* locate me */}
      <button type="button" aria-label="Show my location" onClick={() => setRecenter((n) => n + 1)} className="glass press icon-btn"
        style={{ position: "absolute", bottom: nav ? 204 : preview ? 324 : 104, left: 14, right: "auto", zIndex: 6, width: 46, height: 46, transition: "bottom .35s var(--ease-out)" }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="var(--accent)" aria-hidden="true"><path d="M21 3 3 10.5l7.5 3L13.5 21z" /></svg>
      </button>

      {/* route preview sheet */}
      <AnimatePresence>
        {preview && !nav && (
          <motion.div key="preview" initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} transition={spring} className="glass solid"
            style={{ position: "absolute", left: 10, right: 10, bottom: 116, zIndex: 6, borderRadius: 26, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
              <span className="tnum" style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-.03em", color: "#1f8a4c" }}>{fmtMin(preview.durationS)}</span>
              <span className="tnum" style={{ fontSize: 14, color: "var(--muted)" }}>({fmtKm(preview.distanceM)})</span>
              <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--muted)" }}>Arrive {arrival(preview.durationS)}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: -6 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{preview.destination}</span>
              <span style={{ fontSize: 12, color: "var(--dim)" }}>From {pickup ? pickup.name : "your location"}{preview.address ? ` · ${preview.address}` : ""}</span>
            </div>
            <AnimatePresence initial={false}>
              {showSteps && (
                <motion.ol initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="no-bar"
                  style={{ margin: 0, padding: 0, listStyle: "none", maxHeight: 180, overflowY: "auto", display: "flex", flexDirection: "column" }}>
                  {preview.steps.map((s, i) => (
                    <li key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 2px", borderTop: i ? "1px solid rgba(60,60,67,.1)" : undefined }}>
                      <span style={{ display: "flex", color: "var(--muted)" }}><TurnArrow text={s.text} size={18} /></span>
                      <span style={{ flex: 1, fontSize: 13 }}>{s.text}</span>
                      <span className="mono tnum" style={{ fontSize: 9, color: "var(--dim)" }}>{s.distanceM ? fmtKm(s.distanceM) : ""}</span>
                    </li>
                  ))}
                </motion.ol>
              )}
            </AnimatePresence>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
              <button type="button" className="btn btn-accent" style={{ height: 48 }} onClick={startNav}>
                <Icon name="navigate" size={17} stroke={2.2} /> Start
              </button>
              <button type="button" className="btn btn-ghost" style={{ height: 48, fontSize: 13 }} onClick={() => setShowSteps((v) => !v)}>
                {showSteps ? "Hide steps" : "Steps"}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* navigating: time left, distance, arrival, end */}
      <AnimatePresence>
        {nav && (
          <motion.div key="navbar" initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} transition={spring} className="glass solid"
            style={{ position: "absolute", left: 10, right: 10, bottom: 116, zIndex: 6, borderRadius: 26, padding: "14px 14px 14px 18px", display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
              <span className="tnum" style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-.03em", color: "#1f8a4c" }}>{fmtMin(leftS)}</span>
              <span className="tnum" style={{ fontSize: 12.5, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{fmtKm(left)} · {arrival(leftS)} · {nav.destination}</span>
            </div>
            <button type="button" className="btn btn-ghost" aria-label="Next step" style={{ height: 44, width: 44, padding: 0 }} onClick={app.nextStep}>
              <Icon name="chevronRight" size={18} />
            </button>
            <button type="button" className="btn btn-red" style={{ height: 44, padding: "0 20px", fontSize: 13.5 }} onClick={() => { app.setNav(null); clear(); }}>Exit</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
