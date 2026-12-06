"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import dynamic from "next/dynamic";
import { Icon, type IconName } from "@/components/Icon";
import { usePoll } from "@/hooks/useDevice";
import { CLAIM_WINDOW_S, HOSPITAL_NAME, INDIA_CENTER } from "@/lib/profile";
import type { Incident } from "@/lib/types";
import { api } from "@/lib/api";

const LiveMap = dynamic(() => import("@/components/LiveMap"), { ssr: false, loading: () => <div style={{ height: "100%", background: "#e9edf2" }} /> });

const ago = (iso: string, now: number) => {
  const m = Math.floor((now - new Date(iso).getTime()) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
};

/** The console shows every rider’s medical details and GPS, so it opens only after the admin password. */
export default function HospitalPage() {
  const [state, setState] = useState<"checking" | "locked" | "open">("checking");
  useEffect(() => {
    fetch(api("/api/admin/session"), { cache: "no-store", credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { admin?: boolean }) => setState(j.admin ? "open" : "locked"))
      .catch(() => setState("locked"));
  }, []);
  if (state === "checking") return <div style={{ minHeight: "100dvh", background: "var(--bg)" }} />;
  if (state === "locked") return <AdminLogin onDone={() => setState("open")} />;
  return <HospitalConsole onSignOut={() => { fetch(api("/api/admin/session"), { method: "DELETE" }).finally(() => setState("locked")); }} />;
}

function AdminLogin({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(api("/api/admin/session"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return onDone();
      setErr(j.error || "Could not sign in");
    } catch {
      setErr("No connection. Try again.");
    }
    setBusy(false);
  };
  return (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <form onSubmit={submit} className="glass solid" style={{ width: "100%", maxWidth: 380, borderRadius: 28, padding: 26, display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Emergency console</h1>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>Hospital staff only. Enter the admin password to see live alerts.</p>
        <input type="text" name="username" autoComplete="username" defaultValue="admin" hidden readOnly />
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Admin password</span>
          <input className="field" type="password" name="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </label>
        {err && <span style={{ fontSize: 12.5, color: "var(--red-soft)" }}>{err}</span>}
        <button type="submit" disabled={busy || pw.length < 1} className="btn btn-accent" style={{ height: 50 }}>{busy ? "Checking…" : "Open console"}</button>
      </form>
    </div>
  );
}

function HospitalConsole({ onSignOut }: { onSignOut: () => void }) {
  const { data, refresh } = usePoll<{ incidents: Incident[] }>("/api/incidents", 2500);
  const incidents = useMemo(() => data?.incidents ?? [], [data]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nav, setNav] = useState<"live" | "map" | "beds" | "history">("live");
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean[]>>({});
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Pick the newest open alert, and chime when a new one arrives.
  useEffect(() => {
    if (!data) return;
    const open = incidents.filter((i) => i.status === "sos" && !i.passedBy.includes(HOSPITAL_NAME));
    if (seen.current) {
      const fresh = open.find((i) => !seen.current!.has(i.id));
      if (fresh) {
        setSelectedId(fresh.id);
        chime();
      }
    } else if (!selectedId) {
      setSelectedId((open[0] ?? incidents[0])?.id ?? null);
    }
    seen.current = new Set(incidents.map((i) => i.id));
  }, [data, incidents, selectedId]);

  const sel = incidents.find((i) => i.id === selectedId) ?? null;
  const claimLeft = sel ? Math.max(0, CLAIM_WINDOW_S - Math.floor((now - new Date(sel.createdAt).getTime()) / 1000)) : 0;
  const selChecks = (sel && checks[sel.id]) || [false, false, false];

  const act = async (body: Record<string, unknown>) => {
    if (!sel) return;
    setBusy(true);
    setMsg(null);
    const r = await fetch(api(`/api/incidents/${sel.id}`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) setMsg(j.error);
    setBusy(false);
    refresh();
  };

  return (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", padding: 16, display: "flex", flexWrap: "wrap", gap: 16 }}>
      <nav className="glass solid solid" aria-label="Console sections" style={{ flex: "1 1 76px", maxWidth: 76, minWidth: 76, borderRadius: 28, padding: "14px 0", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
        <span style={{ width: 48, height: 48, borderRadius: 16, background: "#f5f6f0", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 18 }} aria-label="Accidiox">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /><path d="M12 8.5v7M8.5 12h7" /></svg>
        </span>
        {([["live", "pulse", "Live incidents"], ["map", "map", "Map"], ["beds", "bed", "Beds"], ["history", "clock", "History"]] as [typeof nav, IconName, string][]).map(([k, icon, label]) => (
          <button key={k} type="button" aria-label={label} aria-current={nav === k ? "page" : undefined} onClick={() => setNav(k)} className="press" style={{ position: "relative", width: 48, height: 48, borderRadius: 16, border: 0, background: "transparent", color: nav === k ? "#ffffff" : "var(--dim)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {nav === k && <motion.span layoutId="hosp-nav" transition={{ type: "spring", stiffness: 420, damping: 32 }} style={{ position: "absolute", inset: 0, borderRadius: 16, background: "var(--accent)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.6), 0 8px 18px -8px rgba(0, 122, 255, .7)" }} />}
            <span style={{ position: "relative", display: "flex" }}><Icon name={icon} size={21} stroke={1.9} /></span>
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <span title="Duty doctor" style={{ width: 40, height: 40, borderRadius: "50%", background: "#e9d8ff", color: "#2c1d47", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 600 }}>DR</span>
      </nav>

      <main style={{ flex: "999 1 560px", minWidth: 0, position: "relative", borderRadius: 30, overflow: "hidden", minHeight: "calc(100dvh - 32px)", background: "#e9edf2" }}>
        {/* the selected alert on the real street map */}
        <div style={{ position: "absolute", inset: 0 }}>
          <LiveMap here={sel ? { lat: sel.lat, lng: sel.lng } : INDIA_CENTER} route={null} height="100%" zoom={sel ? 15 : 5} marker={sel ? "crash" : "me"} />
        </div>
        {sel && sel.status !== "cancelled" && (
          <div className="glass solid" style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(18px, -54px)", zIndex: 2, borderRadius: 14, padding: "8px 12px", display: "flex", flexDirection: "column", gap: 2, pointerEvents: "none" }}>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>{sel.rider.name.split(" ")[0]} · {sel.place.split(",")[0]}</span>
            <span className="mono" style={{ fontSize: 9, color: "var(--accent)" }}>{sel.hospital ? `Ambulance ETA ${sel.hospital.etaMin} min` : "Waiting for a hospital"}</span>
          </div>
        )}

        <div style={{ position: "relative", padding: 18, display: "flex", flexDirection: "column", gap: 16, minHeight: "calc(100dvh - 32px)" }}>
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div className="glass solid solid" style={{ borderRadius: 999, height: 44, padding: "0 18px", display: "flex", alignItems: "center", gap: 12 }}>
              <h1 style={{ margin: 0, fontSize: 15, fontWeight: 600, letterSpacing: "-.02em" }}>{HOSPITAL_NAME}</h1>
              <span style={{ width: 1, height: 18, background: "rgba(255,255,255,.14)" }} />
              <span style={{ fontSize: 13, color: "var(--muted)" }}>Emergency console</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Capacity label="ER beds" free={4} total={6} color="var(--accent)" />
              <Capacity label="ICU" free={1} total={3} color="#ff9500" />
              <span className="glass solid mono" style={{ borderRadius: 999, height: 44, padding: "0 14px", display: "inline-flex", alignItems: "center", gap: 8, fontSize: 10, color: "var(--accent)" }}>
                <span className="blink" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--accent)" }} />Receiving alerts
              </span>
              <button type="button" onClick={onSignOut} className="glass solid" style={{ borderRadius: 999, height: 44, padding: "0 16px", border: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 600, color: "var(--muted)" }}>Sign out</button>
            </div>
          </header>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, flex: 1, alignItems: "stretch" }}>
            <section className="glass solid rise" style={{ flex: "1 1 290px", maxWidth: 340, minWidth: 0, borderRadius: 28, padding: 18, display: "flex", flexDirection: "column", gap: 10, alignSelf: "flex-start" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                <h2 className="mono" style={{ margin: 0, fontSize: 10, fontWeight: 500, color: "var(--muted)" }}>Incoming</h2>
                <span className="mono" style={{ fontSize: 9.5, color: "var(--dim)" }}>Today · {incidents.length}</span>
              </div>
              {incidents.length === 0 && <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>No alerts yet. New crashes appear here within 3 seconds.</p>}
              <AnimatePresence initial={false}>
                {incidents.map((i) => (
                  <IncomingRow key={i.id} i={i} now={now} active={i.id === selectedId} onSelect={() => setSelectedId(i.id)} />
                ))}
              </AnimatePresence>
            </section>

            <div style={{ flex: "999 1 120px", minWidth: 0 }} />

            {sel && (
              <motion.section key={sel.id} className="glass solid solid" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }} style={{ flex: "1 1 340px", maxWidth: 410, minWidth: 0, borderRadius: 28, padding: 20, display: "flex", flexDirection: "column", gap: 15 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="chip chip-accent" style={{ height: 28 }}><Icon name="sparkle" size={13} stroke={2} />AI trauma summary</span>
                  <span className="chip" style={{ height: 28, background: sel.severity === "high" ? "rgba(255, 59, 48, .16)" : "rgba(255,181,71,.16)", color: sel.severity === "high" ? "#ff3b30" : "#ffcf87" }}>Severity {sel.severity}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-.01em" }}>{sel.rider.name}</span>
                  <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>{sel.place}{sel.distanceKm ? ` · ${sel.distanceKm} km` : ""} · {ago(sel.createdAt, now)} ago</span>
                </div>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "#e4e5de" }}>{sel.summary}</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 8 }}>
                  <Fact k="Blood" v={sel.rider.bloodGroup} big />
                  <Fact k="Age" v={String(sel.rider.age)} big />
                  <Fact k="Allergies" v={sel.rider.allergies} />
                  <Fact k="Voice" v={sel.voiceCheck === "no_response" ? "No response" : sel.voiceCheck === "help" ? "Asked for help" : sel.voiceCheck === "safe" ? "Said safe" : "Not available"} alert={sel.voiceCheck !== "safe"} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span className="mono" style={{ fontSize: 9.5, color: "var(--muted)" }}>Prepare before arrival · {selChecks.filter(Boolean).length}/{sel.prepare.length}</span>
                  {sel.prepare.map((item, n) => {
                    const on = selChecks[n];
                    return (
                      <button key={item} type="button" aria-pressed={on} onClick={() => setChecks((c) => { const next = [...selChecks]; next[n] = !on; return { ...c, [sel.id]: next }; })}
                        style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", borderRadius: 13, border: `1px solid ${on ? "rgba(0, 122, 255, .25)" : "rgba(255,255,255,.07)"}`, background: on ? "rgba(0, 122, 255, .07)" : "rgba(255,255,255,.03)", fontSize: 12.5, fontWeight: 500, textAlign: "left", cursor: "pointer", transition: "background .3s, border-color .3s" }}>
                        <span style={{ width: 20, height: 20, borderRadius: 7, border: `1.5px solid ${on ? "var(--accent)" : "rgba(255,255,255,.3)"}`, background: on ? "var(--accent)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all .3s" }}>
                          <motion.span initial={false} animate={{ scale: on ? 1 : 0.3, opacity: on ? 1 : 0 }} transition={{ type: "spring", stiffness: 600, damping: 22 }} style={{ display: "flex" }}>
                            <Icon name="check" size={12} stroke={3.4} color="#ffffff" />
                          </motion.span>
                        </span>
                        {item}
                      </button>
                    );
                  })}
                </div>
                <span style={{ fontSize: 11.5, color: "var(--dim)" }}>Generated from the crash data. Clinical judgement decides.</span>
                {msg && <span style={{ fontSize: 12.5, color: "var(--red-soft)" }}>{msg}</span>}

                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: "auto" }}>
                  {sel.status === "sos" && (
                    <>
                      <button type="button" disabled={busy} className="btn btn-accent btn-knob" style={{ height: 54 }} onClick={() => act({ action: "accept", hospital: HOSPITAL_NAME, etaMin: 8 })}>
                        <span className="knob"><Icon name="arrowRight" size={19} stroke={2.2} color="var(--accent)" /></span>
                        <span className="label">Accept &amp; dispatch ambulance</span>
                      </button>
                      <button type="button" disabled={busy || sel.passedBy.includes(HOSPITAL_NAME)} className="btn btn-ghost" style={{ height: 46, fontSize: 13.5, fontWeight: 500 }} onClick={() => act({ action: "pass", hospital: HOSPITAL_NAME })}>
                        {sel.passedBy.includes(HOSPITAL_NAME) ? "Passed to the next hospital" : `Pass to next hospital${claimLeft ? ` · ${claimLeft}s` : ""}`}
                      </button>
                    </>
                  )}
                  {sel.status === "enroute" && sel.hospital?.name === HOSPITAL_NAME && (
                    <button type="button" disabled={busy} className="btn btn-ghost" style={{ height: 54, boxShadow: "0 0 0 1px rgba(0, 122, 255, .45)" }} onClick={() => act({ action: "arrive" })}>
                      <Icon name="check" size={18} stroke={2.2} color="var(--accent)" /> Mark patient arrived
                    </button>
                  )}
                  {sel.status === "enroute" && sel.hospital?.name !== HOSPITAL_NAME && <StatusNote text={`Handled by ${sel.hospital?.name}`} />}
                  {sel.status === "arrived" && <StatusNote text="Patient arrived · case closed" />}
                  {sel.status === "cancelled" && <StatusNote text="Rider cancelled · no action needed" />}
                </div>
              </motion.section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function IncomingRow({ i, now, active, onSelect }: { i: Incident; now: number; active: boolean; onSelect: () => void }) {
  const open = i.status === "sos";
  const left = Math.max(0, CLAIM_WINDOW_S - Math.floor((now - new Date(i.createdAt).getTime()) / 1000));
  const status =
    i.status === "sos" ? (left ? `Claim window · 0:${String(left).padStart(2, "0")} left` : "Window closed · waiting")
      : i.status === "enroute" ? `Claimed by ${i.hospital?.name}`
        : i.status === "arrived" ? "Arrived at hospital"
          : "Cancelled by rider · “I’m safe”";
  return (
    <motion.button
      type="button"
      layout
      initial={{ opacity: 0, y: -10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      onClick={onSelect}
      className={open ? "urgent" : undefined}
      style={{
        textAlign: "left", cursor: "pointer", width: "100%", borderRadius: 20, padding: 13,
        background: open ? "linear-gradient(180deg, rgba(255, 59, 48, .16), rgba(255, 59, 48, .07))" : "rgba(255,255,255,.035)",
        border: `1px solid ${open ? "rgba(255, 59, 48, .5)" : active ? "rgba(0, 122, 255, .4)" : "rgba(255,255,255,.06)"}`,
        display: "flex", flexDirection: "column", gap: 9,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
        <span style={{ width: 36, height: 36, borderRadius: "50%", background: open ? "#ffd9b8" : "#2a2d25", color: open ? "#47280d" : "#6e6e73", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600, flexShrink: 0 }}>{i.rider.initials}</span>
        <div style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{i.rider.name}</span>
          <span style={{ fontSize: 11.5, color: open ? "#6e6e73" : "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{status}</span>
        </div>
        {open ? (
          <span className="mono" style={{ padding: "5px 8px", borderRadius: 999, background: "var(--red)", color: "#fff", fontSize: 9, fontWeight: 600 }}>New</span>
        ) : (
          <span className="mono" style={{ fontSize: 9.5, color: "var(--dim)" }}>{ago(i.createdAt, now)}</span>
        )}
      </div>
      {open && (
        <div style={{ height: 4, borderRadius: 4, background: "rgba(255,255,255,.1)", overflow: "hidden", width: "100%" }}>
          <div style={{ height: 4, borderRadius: 4, background: "var(--red)", width: `${(left / CLAIM_WINDOW_S) * 100}%`, transition: "width 1s linear" }} />
        </div>
      )}
    </motion.button>
  );
}

function Capacity({ label, free, total, color }: { label: string; free: number; total: number; color: string }) {
  return (
    <span className="glass solid solid" style={{ borderRadius: 999, height: 44, padding: "0 14px", display: "inline-flex", alignItems: "center", gap: 10 }}>
      <span className="mono" style={{ fontSize: 9.5, color: "var(--muted)" }}>{label}</span>
      <span style={{ display: "flex", gap: 3 }} aria-hidden="true">
        {Array.from({ length: total }, (_, n) => <span key={n} style={{ width: 5, height: 14, borderRadius: 2, background: n < free ? color : "rgba(255,255,255,.14)" }} />)}
      </span>
      <span style={{ fontSize: 13, fontWeight: 600 }}>{free} free</span>
    </span>
  );
}

function Fact({ k, v, big, alert }: { k: string; v: string; big?: boolean; alert?: boolean }) {
  return (
    <div style={{ borderRadius: 16, padding: 11, background: alert ? "rgba(255, 59, 48, .08)" : "rgba(255,255,255,.045)", border: `1px solid ${alert ? "rgba(255, 59, 48, .2)" : "rgba(255,255,255,.06)"}`, display: "flex", flexDirection: "column", gap: 6 }}>
      <span className="mono" style={{ fontSize: 8.5, color: alert ? "#ff3b30" : "var(--muted)" }}>{k}</span>
      <span style={{ fontSize: big ? 18 : 12.5, fontWeight: 600, lineHeight: 1.15, letterSpacing: big ? "-.02em" : 0, color: alert ? "var(--red-soft)" : "var(--text)" }}>{v}</span>
    </div>
  );
}

function StatusNote({ text }: { text: string }) {
  return (
    <div style={{ height: 50, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 13.5, fontWeight: 500, color: "var(--muted)", background: "rgba(118, 118, 128, .1)", border: "1px solid rgba(60, 60, 67, .12)" }}>
      <Icon name="check" size={16} stroke={2.2} color="var(--accent)" /> {text}
    </div>
  );
}

function chime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.18].forEach((t, n) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = n ? 988 : 784;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.32);
    });
  } catch {
    /* audio blocked until the page is clicked */
  }
}
