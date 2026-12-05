"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { CityMap, HospitalMarker, PersonPin, RouteLine, WORLD } from "@/components/CityMap";
import { Icon } from "@/components/Icon";
import { usePoll } from "@/hooks/useDevice";
import type { Incident } from "@/lib/types";

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "");

export default function TrackView() {
  const id = useSearchParams().get("id") ?? "";
  const { data, error } = usePoll<{ incident: Incident }>(id ? `/api/incidents/${encodeURIComponent(id)}` : null, 2500);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  const i = data?.incident;
  const first = i?.rider.name.split(" ")[0] ?? "Rider";

  if (!i) {
    return (
      <div className="phone-wrap">
        <div className="phone" style={{ alignItems: "center", justifyContent: "center", padding: 32, textAlign: "center", gap: 10 }}>
          <Icon name="pulse" size={28} color="var(--accent)" />
          <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>
            {error ? `${error}. This link may have expired, or the server restarted.` : "Loading the live status…"}
          </p>
          <Link href="/" className="btn btn-ghost" style={{ height: 46, marginTop: 8 }}>Open BuddyRide</Link>
        </div>
      </div>
    );
  }

  const accepted = i.status === "enroute" || i.status === "arrived";
  const arrived = i.status === "arrived";
  const cancelled = i.status === "cancelled";
  const minsSinceAccept = i.hospital ? (now - new Date(i.hospital.acceptedAt).getTime()) / 60000 : 0;
  const eta = i.hospital ? Math.max(1, Math.ceil(i.hospital.etaMin - minsSinceAccept)) : null;
  const progress = i.hospital ? Math.min(0.95, Math.max(0.08, minsSinceAccept / i.hospital.etaMin)) : 0.04;

  const steps = [
    { label: i.voiceCheck === "help" ? "SOS sent · asked for help" : "SOS sent · no reply to voice check", at: fmt(i.createdAt), done: true },
    { label: i.hospital ? `${i.hospital.name} accepted` : "Waiting for a hospital", at: fmt(i.hospital?.acceptedAt), done: accepted },
    { label: "Ambulance on the way", at: "", done: arrived, current: i.status === "enroute" },
    { label: "Reached hospital", at: fmt(i.arrivedAt), done: arrived },
  ];

  return (
    <div className="phone-wrap">
      <div className="phone">
        <div className="screen">
          <div style={{ position: "relative" }}>
            <CityMap
              centerX={695}
              topY={150}
              height={420}
              labels={[{ x: 656, y: 440, text: "Bejai" }, { x: 720, y: 230, text: "Kapikad" }]}
              overlay={
                <>
                  {!cancelled && <RouteLine d={WORLD.route} />}
                  {i.status === "enroute" && (
                    <g>
                      <rect x={-18} y={-18} width={36} height={36} rx={12} fill="#007aff" stroke="#ffffff" strokeWidth={3} />
                      <g transform="translate(-10 -10) scale(0.85)" fill="none" stroke="#ffffff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 16V8a1 1 0 0 1 1-1h10v9" /><path d="M14 10h3.5l3.5 3.5V16h-7" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" />
                      </g>
                      <animateMotion dur="12s" repeatCount="indefinite" path={WORLD.routeBack} />
                    </g>
                  )}
                </>
              }
            >
              {(place) => (
                <>
                  <HospitalMarker style={place(WORLD.hospital.x, WORLD.hospital.y)} />
                  <PersonPin style={place(WORLD.rider.x, WORLD.rider.y)} tone={cancelled ? "lime" : "red"} />
                  <span className="glass" style={{ ...place(WORLD.rider.x + 28, WORLD.rider.y - 40), height: 26, padding: "0 10px", borderRadius: 999, display: "inline-flex", alignItems: "center", fontSize: 11, fontWeight: 600 }}>
                    {first}
                  </span>
                </>
              )}
            </CityMap>
            <div style={{ position: "absolute", inset: "0 0 auto 0", height: 110, background: "linear-gradient(180deg, rgba(238, 241, 247, .7), rgba(238, 241, 247, 0))", pointerEvents: "none" }} />
            <div style={{ position: "absolute", left: 16, right: 16, top: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <Link href="/" className="glass press icon-btn" aria-label="Back to BuddyRide"><Icon name="chevronLeft" size={20} /></Link>
              <span className="glass" style={{ height: 42, padding: "0 15px", borderRadius: 999, display: "inline-flex", alignItems: "center", fontSize: 13, fontWeight: 500 }}>Tracking {first}</span>
              <span className="glass mono" style={{ height: 42, padding: "0 14px", borderRadius: 999, display: "inline-flex", alignItems: "center", gap: 7, fontSize: 9.5, fontWeight: 600, color: cancelled ? "var(--accent)" : "var(--red-soft)" }}>
                <span className="blink" style={{ width: 7, height: 7, borderRadius: "50%", background: cancelled ? "var(--accent)" : "var(--red)" }} />
                {cancelled ? "Safe" : "Live"}
              </span>
            </div>
          </div>

          <motion.section
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
            style={{ position: "relative", marginTop: -34, minHeight: 460, borderRadius: "30px 30px 0 0", background: "#121410", borderTop: "1px solid rgba(60, 60, 67, .12)", boxShadow: "0 -30px 60px rgba(0,0,0,.5)", padding: "12px 18px 24px", display: "flex", flexDirection: "column", gap: 14 }}
          >
            <span style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 4, background: "rgba(255,255,255,.18)" }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="mono" style={{ fontSize: 9, color: cancelled ? "var(--accent)" : "#ff3b30" }}>SOS · {fmt(i.createdAt)} · {i.place}</span>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 600, letterSpacing: "-.035em" }}>{cancelled ? `${first} is safe` : `${first}’s emergency`}</h1>
            </div>

            {cancelled ? (
              <div className="hair" style={{ borderRadius: 22, padding: 14, display: "flex", gap: 12, alignItems: "center" }}>
                <Icon name="check" size={20} stroke={2.2} color="var(--accent)" />
                <span style={{ fontSize: 13, color: "var(--muted)" }}>{first} cancelled the alert. No ambulance was sent.</span>
              </div>
            ) : (
              <div className="hair" style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ width: 42, height: 42, borderRadius: 14, background: "rgba(0, 122, 255, .13)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <Icon name="hospital" size={21} color="var(--accent)" />
                  </span>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 600 }}>{i.hospital?.name ?? "Finding the nearest hospital"}</span>
                    <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{arrived ? "Rahul has reached the hospital" : accepted ? "Accepted · emergency bay ready" : "Alert sent to 3 hospitals nearby"}</span>
                  </div>
                  {eta != null && !arrived && (
                    <div style={{ display: "flex", alignItems: "baseline", gap: 3 }}>
                      <span className="tnum" style={{ fontSize: 27, fontWeight: 600, letterSpacing: "-.04em", color: "var(--accent)", lineHeight: 1 }}>{eta}</span>
                      <span className="mono" style={{ fontSize: 9, color: "var(--muted)" }}>min</span>
                    </div>
                  )}
                </div>
                <div style={{ height: 6, borderRadius: 6, background: "rgba(118, 118, 128, .1)", overflow: "hidden" }}>
                  <motion.div initial={{ width: "4%" }} animate={{ width: `${(arrived ? 1 : progress) * 100}%` }} transition={{ duration: 1.2, ease: [0.6, 0, 0.2, 1] }} style={{ height: 6, borderRadius: 6, background: "linear-gradient(90deg, rgba(0, 122, 255, .35), #007aff)" }} />
                </div>
              </div>
            )}

            {!cancelled && (
              <ol style={{ margin: 0, padding: "0 4px", listStyle: "none", display: "flex", flexDirection: "column" }}>
                {steps.map((s, n) => (
                  <li key={s.label} style={{ display: "flex", gap: 12, alignItems: "stretch", opacity: s.done || s.current ? 1 : 0.45 }}>
                    <span style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 22 }}>
                      {s.done ? (
                        <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <Icon name="check" size={12} stroke={3.4} color="#ffffff" />
                        </span>
                      ) : (
                        <span className={s.current ? "now" : undefined} style={{ width: 22, height: 22, borderRadius: "50%", border: s.current ? "6px solid var(--accent)" : "2px solid var(--dim)", flexShrink: 0 }} />
                      )}
                      {n < steps.length - 1 && <span style={{ width: 2, flex: 1, minHeight: 10, background: s.done ? "rgba(0, 122, 255, .5)" : "rgba(255,255,255,.12)" }} />}
                    </span>
                    <span style={{ fontSize: 12.5, fontWeight: s.current ? 600 : 500, flex: 1, paddingBottom: 11 }}>{s.label}</span>
                    <span className="mono" style={{ fontSize: 9, color: s.current ? "var(--accent)" : "var(--dim)", paddingTop: 4 }}>{s.current ? "Now" : s.at}</span>
                  </li>
                ))}
              </ol>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10, marginTop: "auto" }}>
              <a href="tel:108" className="btn btn-accent btn-knob" style={{ height: 52, fontSize: 14 }}>
                <span className="knob" style={{ width: 42, height: 42 }}><Icon name="phone" size={18} stroke={2} color="var(--accent)" /></span>
                <span className="label" style={{ padding: 0 }}>Call 108</span>
              </a>
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${i.lat},${i.lng}`} target="_blank" rel="noreferrer" className="btn btn-ghost" style={{ height: 52, fontSize: 14 }}>
                <Icon name="navigate" size={17} stroke={2} color="var(--accent)" /> Directions
              </a>
            </div>
          </motion.section>
        </div>
      </div>
    </div>
  );
}
