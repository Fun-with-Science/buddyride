"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Icon } from "@/components/Icon";
import { usePoll } from "@/hooks/useDevice";
import { api } from "@/lib/api";
import { AUTO_DISPATCH_S, HOSPITAL_NAME, INDIA_CENTER } from "@/lib/profile";
import type { BedKind, HospitalState, Incident } from "@/lib/types";
import { Assistant } from "./Assistant";
import { useAnnouncer } from "./useAnnouncer";

const LiveMap = dynamic(() => import("@/components/LiveMap"), { ssr: false, loading: () => <div style={{ height: "100%", background: "#e9edf2" }} /> });

const DEFAULT_H: HospitalState = { er: { total: 6, free: 4 }, icu: { total: 3, free: 1 }, auto: true };
const ago = (iso: string, now: number) => {
  const m = Math.floor((now - new Date(iso).getTime()) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
const first = (s: string) => s.split(",")[0];

export function HospitalConsole({ onSignOut }: { onSignOut: () => void }) {
  const { data, error, refresh } = usePoll<{ incidents: Incident[]; hospital?: HospitalState }>("/api/incidents", 2500);
  const incidents = useMemo(() => data?.incidents ?? [], [data]);
  const hospital = data?.hospital ?? DEFAULT_H;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"active" | "history">("active");
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean[]>>({});
  const [voiceOn, setVoiceOn] = useState(true);
  const say = useAnnouncer(voiceOn);
  const known = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Session ran out (12 h) or was cleared: back to the password screen.
  useEffect(() => { if (error && /sign in/i.test(error)) onSignOut(); }, [error, onSignOut]);

  // Announce emergencies out loud, and when the AI autopilot acts.
  useEffect(() => {
    if (!data) return;
    const prev = known.current;
    if (prev) {
      for (const i of incidents) {
        const was = prev.get(i.id);
        if (!was && i.status === "sos") {
          chime();
          const age = i.rider.age ? `, age ${i.rider.age}` : "";
          say(`Emergency alert. ${i.rider.name}${age}, blood group ${i.rider.bloodGroup}. Location: ${first(i.place)}. ${i.severity} severity.${hospital.auto ? ` If nobody responds, the AI will dispatch an ambulance in ${AUTO_DISPATCH_S} seconds.` : ""}`);
          setView("active");
          setSelectedId(i.id);
        } else if (was === "sos" && i.status === "enroute" && i.auto) {
          const w = i.bed === "icu" ? "ICU" : "ER";
          say(`The AI autopilot has dispatched an ambulance for ${i.rider.name}.${i.bed ? ` ${w} bed reserved. ${hospital[i.bed as BedKind].free} ${w} ${hospital[i.bed as BedKind].free === 1 ? "bed" : "beds"} left.` : " No bed was free, please prepare space."}`);
        } else if (was === "sos" && i.status === "cancelled") {
          say(`${i.rider.name} says they are safe. The alert was cancelled.`);
        }
      }
    } else if (!selectedId) {
      const open = incidents.find((i) => i.status === "sos") ?? incidents[0];
      setSelectedId(open?.id ?? null);
    }
    known.current = new Map(incidents.map((i) => [i.id, i.status]));
  }, [data, incidents, hospital, say, selectedId]);

  const active = incidents.filter((i) => i.status === "sos" || i.status === "enroute");
  const closed = incidents.filter((i) => i.status === "arrived" || i.status === "cancelled");
  const list = view === "active" ? active : closed;
  const open = incidents.filter((i) => i.status === "sos");
  const sel = incidents.find((i) => i.id === selectedId) ?? null;
  const selChecks = (sel && checks[sel.id]) || [false, false, false];

  const act = async (body: Record<string, unknown>) => {
    if (!sel) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(api(`/api/incidents/${sel.id}`), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) setMsg(j.error);
    } catch { setMsg("No connection. Try again."); }
    setBusy(false);
    refresh();
  };

  const patchBeds = useCallback(async (body: Record<string, unknown>) => {
    await fetch(api("/api/admin/hospital"), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
    refresh();
  }, [refresh]);

  const nextVoice = () => { setVoiceOn((v) => !v); try { window.speechSynthesis.cancel(); } catch { /* none */ } };

  return (
    <div className="hc">
      {/* ------------------------------------------------ top bar */}
      <header className="glass solid" style={{ borderRadius: 24, padding: "10px 14px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <span aria-hidden style={{ width: 42, height: 42, borderRadius: 14, background: "linear-gradient(180deg,#3d9bff,#0066e0)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 8px 18px -8px rgba(0,122,255,.7)" }}><Icon name="plusCross" size={22} stroke={2.2} /></span>
        <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: "-.02em" }}>{HOSPITAL_NAME}</h1>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Emergency console</span>
        </div>
        <span className="chip chip-accent" style={{ marginLeft: 4 }}><span className="blink" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--green)" }} />Receiving alerts</span>
        <span style={{ flex: 1 }} />

        <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px 6px 14px", borderRadius: 999, background: "var(--fill)", cursor: "pointer" }}>
          <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.1 }}>AI autopilot</span>
            <span style={{ fontSize: 10.5, color: "var(--muted)", lineHeight: 1.1 }}>{hospital.auto ? `Dispatches after ${AUTO_DISPATCH_S}s if no one answers` : "Off: staff dispatch by hand"}</span>
          </span>
          <button type="button" role="switch" aria-checked={hospital.auto} aria-label="AI autopilot" className="hc-switch" onClick={() => patchBeds({ auto: !hospital.auto })} />
        </label>
        <button type="button" onClick={nextVoice} aria-pressed={voiceOn} className="btn btn-ghost" style={{ height: 44, padding: "0 16px", fontSize: 13 }}>
          <Icon name="bell" size={17} stroke={2} color={voiceOn ? "var(--accent)" : "var(--dim)"} />{voiceOn ? "Voice on" : "Voice off"}
        </button>
        <button type="button" onClick={onSignOut} className="btn btn-ghost" style={{ height: 44, padding: "0 16px", fontSize: 13 }}>Sign out</button>
      </header>

      {/* ------------------------------------------------ beds and counts */}
      <section className="hc-stats" aria-label="Capacity">
        <BedCard label="ER beds" icon="bed" color="var(--accent)" ward={hospital.er} onChange={(w) => patchBeds({ er: w })} />
        <BedCard label="ICU beds" icon="pulse" color="var(--orange)" ward={hospital.icu} onChange={(w) => patchBeds({ icu: w })} />
        <Count label="Open alerts" value={open.length} sub={open.length ? "Waiting for a decision" : "All clear"} icon="siren" color={open.length ? "var(--red)" : "var(--green)"} />
        <Count label="Ambulances on the way" value={incidents.filter((i) => i.status === "enroute").length} sub={`${incidents.filter((i) => i.status === "arrived").length} patients arrived`} icon="ambulance" color="var(--accent)" />
      </section>

      <div className="hc-grid">
        {/* ------------------------------------------------ alerts + details */}
        <div className="hc-col">
          <section className="glass solid hc-card" aria-label="Alerts" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Alerts</h2>
              <div className="hc-seg" role="group" aria-label="Show">
                <button type="button" aria-pressed={view === "active"} onClick={() => setView("active")}>Active · {active.length}</button>
                <button type="button" aria-pressed={view === "history"} onClick={() => setView("history")}>History · {closed.length}</button>
              </div>
            </div>
            {list.length === 0 && <p style={{ margin: "6px 2px", fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>{view === "active" ? "No alerts right now. A new crash appears here within 3 seconds, with a voice announcement." : "No finished alerts yet."}</p>}
            {list.map((i) => <AlertRow key={i.id} i={i} now={now} on={i.id === selectedId} auto={hospital.auto} onSelect={() => setSelectedId(i.id)} />)}
          </section>

          {sel && (
            <section className="glass solid hc-card" aria-label="Alert details" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="chip chip-accent"><Icon name="sparkle" size={12} stroke={2} />AI trauma summary</span>
                <span className="chip" style={{ background: sel.severity === "high" ? "rgba(255,59,48,.12)" : "rgba(255,149,0,.14)", color: sel.severity === "high" ? "var(--red-soft)" : "#b25f00" }}>Severity {sel.severity}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <span style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-.02em" }}>{sel.rider.name}</span>
                <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{first(sel.place)} · {ago(sel.createdAt, now)}{sel.createdAt && ` · ${clock(sel.createdAt)}`}</span>
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--text)" }}>{sel.summary}</p>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
                <Fact k="Blood group" v={sel.rider.bloodGroup} big />
                <Fact k="Age" v={sel.rider.age ? String(sel.rider.age) : "Not shared"} big />
                <Fact k="Allergies" v={sel.rider.allergies} />
                <Fact k="Voice check" v={sel.voiceCheck === "no_response" ? "No response" : sel.voiceCheck === "help" ? "Asked for help" : sel.voiceCheck === "safe" ? "Said safe" : "Not available"} alert={sel.voiceCheck !== "safe"} />
              </div>

              {sel.bed && <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 14, background: "rgba(52,199,89,.12)", color: "#157a38", fontSize: 13, fontWeight: 600 }}><Icon name="bed" size={18} stroke={2} />{sel.bed === "icu" ? "ICU" : "ER"} bed reserved{sel.auto ? " by the AI autopilot" : ""}</div>}

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>Prepare before arrival · {selChecks.filter(Boolean).length}/{sel.prepare.length}</span>
                {sel.prepare.map((item, n) => {
                  const on = !!selChecks[n];
                  return (
                    <button key={item} type="button" aria-pressed={on} onClick={() => setChecks((c) => { const next = [...selChecks]; next[n] = !on; return { ...c, [sel.id]: next }; })}
                      style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 14, border: `1px solid ${on ? "rgba(0,122,255,.35)" : "rgba(60,60,67,.12)"}`, background: on ? "rgba(0,122,255,.08)" : "rgba(255,255,255,.7)", color: "var(--text)", font: "500 13px var(--font-ui)", textAlign: "left", cursor: "pointer" }}>
                      <span style={{ width: 22, height: 22, borderRadius: 8, border: `1.5px solid ${on ? "var(--accent)" : "rgba(60,60,67,.3)"}`, background: on ? "var(--accent)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {on && <Icon name="check" size={13} stroke={3.2} color="#fff" />}
                      </span>
                      {item}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>What happened</span>
                <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                  {sel.timeline.map((t, n) => (
                    <li key={n} style={{ display: "flex", gap: 10, fontSize: 12.5, lineHeight: 1.4 }}>
                      <span className="tnum" style={{ color: "var(--dim)", width: 38, flexShrink: 0 }}>{clock(t.at)}</span>
                      <span>{t.label}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {msg && <span style={{ fontSize: 12.5, color: "var(--red-soft)" }}>{msg}</span>}

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {sel.status === "sos" && (
                  <>
                    <button type="button" disabled={busy} className="btn btn-accent" style={{ height: 52 }} onClick={() => act({ action: "accept", hospital: HOSPITAL_NAME, etaMin: 8 })}>
                      <Icon name="ambulance" size={19} stroke={2} color="#fff" />Accept and send ambulance
                    </button>
                    <button type="button" disabled={busy || sel.passedBy.includes(HOSPITAL_NAME)} className="btn btn-ghost" style={{ height: 46, fontSize: 13.5 }} onClick={() => act({ action: "pass", hospital: HOSPITAL_NAME })}>
                      {sel.passedBy.includes(HOSPITAL_NAME) ? "Passed to the next hospital" : "Pass to next hospital"}
                    </button>
                  </>
                )}
                {sel.status === "enroute" && sel.hospital?.name === HOSPITAL_NAME && (
                  <button type="button" disabled={busy} className="btn btn-ghost" style={{ height: 52, boxShadow: "0 0 0 1px rgba(0,122,255,.45)" }} onClick={() => act({ action: "arrive" })}>
                    <Icon name="check" size={18} stroke={2.2} color="var(--accent)" />Mark patient arrived
                  </button>
                )}
                {sel.status === "enroute" && sel.hospital?.name !== HOSPITAL_NAME && <Note text={`Handled by ${sel.hospital?.name}`} />}
                {sel.status === "arrived" && <Note text="Patient arrived · case closed" />}
                {sel.status === "cancelled" && <Note text="Rider is safe · no action needed" />}
              </div>
            </section>
          )}
        </div>

        {/* ------------------------------------------------ map */}
        <div className="glass hc-map" style={{ padding: 0 }}>
          <div style={{ position: "absolute", inset: 0 }}>
            <LiveMap here={sel ? { lat: sel.lat, lng: sel.lng } : INDIA_CENTER} route={null} height="100%" zoom={sel ? 15 : 5} marker={sel ? "crash" : "me"} />
          </div>
          <div className="glass" style={{ position: "absolute", left: 14, top: 14, zIndex: 500, borderRadius: 16, padding: "9px 14px", display: "flex", flexDirection: "column", gap: 2, maxWidth: "70%" }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{sel ? `${sel.rider.name.split(" ")[0]} · ${first(sel.place)}` : "No alert selected"}</span>
            <span style={{ fontSize: 11.5, color: sel?.hospital ? "var(--accent)" : "var(--muted)" }}>{sel ? (sel.hospital ? `Ambulance ETA ${sel.hospital.etaMin} min` : sel.status === "cancelled" ? "Rider is safe" : "Waiting for a hospital") : "Pick an alert to see where it happened"}</span>
          </div>
        </div>

        {/* ------------------------------------------------ assistant */}
        <div className="hc-col" style={{ overflow: "visible" }}>
          <Assistant say={say} voiceOn={voiceOn} onChanged={refresh} />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function BedCard({ label, icon, color, ward, onChange }: { label: string; icon: "bed" | "pulse"; color: string; ward: { total: number; free: number }; onChange: (w: { total: number; free: number }) => void }) {
  const full = ward.free === 0;
  return (
    <div className="glass solid hc-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 36, height: 36, borderRadius: 12, background: `color-mix(in srgb, ${color} 14%, white)`, color, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name={icon} size={19} stroke={2} /></span>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span>
        {full && <span className="chip chip-red" style={{ marginLeft: "auto" }}>Full</span>}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span className="tnum" style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-.04em", lineHeight: 1, color: full ? "var(--red-soft)" : "var(--text)" }}>{ward.free}</span>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>free of {ward.total}</span>
      </div>
      <div style={{ display: "flex", gap: 4 }} aria-hidden>
        {Array.from({ length: Math.min(ward.total, 24) }, (_, n) => <span key={n} style={{ flex: 1, maxWidth: 22, height: 8, borderRadius: 4, background: n < ward.free ? color : "rgba(60,60,67,.14)" }} />)}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Stepper label="Free" onMinus={() => onChange({ total: ward.total, free: Math.max(0, ward.free - 1) })} onPlus={() => onChange({ total: ward.total, free: Math.min(ward.total, ward.free + 1) })} />
        <Stepper label="Capacity" onMinus={() => onChange({ total: Math.max(0, ward.total - 1), free: Math.min(ward.free, Math.max(0, ward.total - 1)) })} onPlus={() => onChange({ total: ward.total + 1, free: ward.free })} />
      </div>
    </div>
  );
}

function Stepper({ label, onMinus, onPlus }: { label: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>{label}</span>
      <button type="button" className="hc-step" aria-label={`${label} minus one`} onClick={onMinus}>−</button>
      <button type="button" className="hc-step" aria-label={`${label} plus one`} onClick={onPlus}>+</button>
    </span>
  );
}

function Count({ label, value, sub, icon, color }: { label: string; value: number; sub: string; icon: "siren" | "ambulance"; color: string }) {
  return (
    <div className="glass solid hc-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 36, height: 36, borderRadius: 12, background: `color-mix(in srgb, ${color} 14%, white)`, color, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name={icon} size={19} stroke={2} /></span>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span>
      </div>
      <span className="tnum" style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-.04em", lineHeight: 1, color }}>{value}</span>
      <span style={{ fontSize: 13, color: "var(--muted)" }}>{sub}</span>
    </div>
  );
}

function AlertRow({ i, now, on, auto, onSelect }: { i: Incident; now: number; on: boolean; auto: boolean; onSelect: () => void }) {
  const open = i.status === "sos";
  const left = Math.max(0, AUTO_DISPATCH_S - Math.floor((now - new Date(i.createdAt).getTime()) / 1000));
  const status =
    i.status === "sos" ? (auto ? (left ? `Autopilot in 0:${String(left).padStart(2, "0")}` : "Autopilot is dispatching…") : "Waiting for staff")
      : i.status === "enroute" ? `${i.auto ? "AI" : "Staff"} sent ambulance${i.bed ? ` · ${i.bed === "icu" ? "ICU" : "ER"} bed` : ""}`
        : i.status === "arrived" ? "Arrived at hospital"
          : "Rider is safe";
  return (
    <button type="button" onClick={onSelect} aria-pressed={on} className={`hc-row${on ? " on" : ""}${open ? " open" : ""}`}>
      <span style={{ width: 38, height: 38, borderRadius: "50%", background: open ? "var(--red)" : "var(--fill)", color: open ? "#fff" : "var(--muted)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 600, flexShrink: 0 }}>{i.rider.initials}</span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{i.rider.name}</span>
        <span style={{ fontSize: 12, color: open ? "var(--red-soft)" : "var(--muted)", fontWeight: open ? 600 : 400, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{status}</span>
      </span>
      <span className="tnum" style={{ fontSize: 11.5, color: "var(--dim)", flexShrink: 0 }}>{ago(i.createdAt, now)}</span>
    </button>
  );
}

function Fact({ k, v, big, alert }: { k: string; v: string; big?: boolean; alert?: boolean }) {
  return (
    <div style={{ borderRadius: 16, padding: 12, background: alert ? "rgba(255,59,48,.08)" : "var(--fill)", display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <span style={{ fontSize: 11.5, fontWeight: 500, color: alert ? "var(--red-soft)" : "var(--muted)" }}>{k}</span>
      <span style={{ fontSize: big ? 22 : 13.5, fontWeight: 600, lineHeight: 1.2, letterSpacing: big ? "-.02em" : 0, color: alert ? "var(--red-soft)" : "var(--text)", overflowWrap: "anywhere" }}>{v}</span>
    </div>
  );
}

function Note({ text }: { text: string }) {
  return (
    <div style={{ height: 48, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 13.5, fontWeight: 500, color: "var(--muted)", background: "var(--fill)" }}>
      <Icon name="check" size={16} stroke={2.2} color="var(--accent)" /> {text}
    </div>
  );
}

function chime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.18, 0.36].forEach((t, n) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = [784, 988, 784][n];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.32);
    });
  } catch { /* audio blocked until the page is clicked */ }
}
