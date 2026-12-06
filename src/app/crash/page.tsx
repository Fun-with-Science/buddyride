"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { useVoiceCheck } from "@/hooks/useVoiceCheck";
import { getLocationOnce } from "@/hooks/useDevice";
import { SOS_COUNTDOWN_S } from "@/lib/profile";
import { useApp } from "@/components/AppProvider";
import type { Incident, VoiceCheck } from "@/lib/types";
import { api, publicUrl } from "@/lib/api";
import { messenger } from "@/lib/native";
import { bearer } from "@/lib/supabase";

type Phase = "counting" | "sending" | "sent" | "safe";

export default function CrashPage() {
  return (
    <Suspense fallback={<div className="phone-wrap"><div className="phone" /></div>}>
      <CrashScreen />
    </Suspense>
  );
}

function CrashScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const voiceSos = params.get("voice") === "1";
  const tiltDeg = voiceSos ? 0 : Number(params.get("tilt")) || 88;
  const heldSeconds = voiceSos ? 0 : Number(params.get("held")) || 10;
  const isTest = params.get("test") === "1";
  const isVoice = params.get("voice") === "1";
  const reason = params.get("reason") ?? "";
  const TOTAL = isVoice ? 5 : SOS_COUNTDOWN_S;
  const app = useApp();
  const RIDER = app.profile;
  const firstContact = RIDER.contacts[0];
  const contactFirst = firstContact ? firstContact.name.split(" ")[0] : "Your family";

  const [left, setLeft] = useState(TOTAL);
  const [phase, setPhase] = useState<Phase>("counting");
  const [incident, setIncident] = useState<Incident | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [stamp] = useState(() => new Date().toLocaleTimeString("en-IN", { hour12: false }));
  const sentOnce = useRef(false);

  const send = useCallback(
    async (voiceCheck: VoiceCheck) => {
      if (sentOnce.current) return;
      sentOnce.current = true;
      setPhase("sending");
      setError(null);
      // Best fix in 4 s; otherwise the last position the app already has.
      const loc = (await getLocationOnce(4000)) ?? (app.hereKnown ? app.here : null);
      try {
        const r = await fetch(api("/api/incidents"), {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await bearer()) },
          body: JSON.stringify({
            lat: loc?.lat,
            lng: loc?.lng,
            place: app.place || undefined,
            tiltDeg,
            heldSeconds,
            voiceCheck,
            rider: RIDER,
          }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Server refused the alert");
        setIncident(j.incident);
        setPhase("sent");
        // Text every emergency contact straight from the phone (works on a weak signal too).
        const phones = RIDER.contacts.map((c) => c.phone).filter(Boolean);
        if (phones.length && loc) {
          const msg = `BuddyRide SOS: ${RIDER.name || "A rider"} may have crashed${app.place ? ` near ${app.place}` : ""}. Location: https://maps.google.com/?q=${loc.lat.toFixed(5)},${loc.lng.toFixed(5)} Live tracking: ${publicUrl(`/track?id=${j.incident.id}`)}`;
          messenger.sms(phones, msg)
            .then((s) => { if (s.direct) app.notify({ kind: "alert", title: `SOS texted to ${s.sent} contact${s.sent === 1 ? "" : "s"}`, body: msg }); })
            .catch(() => {});
        }
        app.notify({ kind: "alert", title: "SOS sent", body: `Family and nearby hospitals were alerted. Tracking link: /track?id=${j.incident.id}`, href: `/track?id=${j.incident.id}` });
        navigator.vibrate?.([80, 60, 80]);
      } catch (e) {
        sentOnce.current = false;
        setPhase("counting");
        setLeft(0);
        setError(`${e instanceof Error ? e.message : "Could not send"}. Tap “Send help now” to try again.`);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tiltDeg, heldSeconds, RIDER],
  );

  const voice = useVoiceCheck(
    phase === "counting" && left > 0 && !isVoice,
    () => setPhase("safe"),
    () => send("help"),
  );

  useEffect(() => {
    if (phase !== "counting" || error) return;
    if (left <= 0) {
      send(isVoice ? "help" : voice.state === "listening" ? "no_response" : "unavailable");
      return;
    }
    const id = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(id);
  }, [left, phase, error, send, voice.state, isVoice]);

  useEffect(() => {
    navigator.vibrate?.([200, 100, 200]);
  }, []);

  const cancelSent = async () => {
    if (!incident) return;
    const r = await fetch(api(`/api/incidents/${incident.id}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
    const j = await r.json();
    if (!r.ok) setError(j.error);
    else setPhase("safe");
  };

  const trackUrl = incident ? `/track?id=${incident.id}` : "";
  const copyLink = async () => {
    if (!incident) return;
    await navigator.clipboard?.writeText(publicUrl(trackUrl)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const safe = phase === "safe";
  const sent = phase === "sent" || phase === "sending";
  const R = 104;
  const C = 2 * Math.PI * R;
  const offset = safe || sent ? 0 : C * (1 - left / TOTAL);

  const title = safe ? "Glad you’re okay" : sent ? "Help is on the way" : isVoice ? `Sending help in ${left}` : `Are you okay, ${RIDER.name.split(" ")[0]}?`;
  const sub = safe
    ? "Alert cancelled. Nobody was notified."
    : phase === "sending"
      ? "Sending your location to family and nearby hospitals…"
      : sent
        ? `${contactFirst} has your live location. Hospitals nearby are reviewing your alert.`
        : isVoice ? `You told ${app.prefs.companionName}: “${reason || "I need help"}”. Tap “I’m safe” if you’re okay.` : `Your bike has been on its side for ${heldSeconds} seconds.`;

  return (
    <div className="phone-wrap">
      <div className="phone">
        <motion.div
          className="halo"
          animate={{ background: safe ? "radial-gradient(circle, rgba(0, 122, 255, .3) 0%, rgba(0, 122, 255, .08) 45%, rgba(238, 241, 247, 0) 70%)" : "radial-gradient(circle, rgba(255, 59, 48, .5) 0%, rgba(255, 59, 48, .14) 45%, rgba(238, 241, 247, 0) 70%)" }}
          style={{ position: "absolute", left: "50%", marginLeft: -210, top: 20, width: 420, height: 420, borderRadius: "50%" }}
        />
        <div className="screen" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, padding: "22px 20px 24px" }}>
          <div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", position: "relative" }}>
            <motion.span className="chip" animate={{ background: safe ? "#007aff" : "#ff3b30", color: safe ? "#ffffff" : "#ffffff" }} style={{ height: 28, padding: "0 11px" }}>
              <span className="blink" style={{ width: 7, height: 7, borderRadius: "50%", background: "currentColor" }} />
              {safe ? "Marked safe" : sent ? "SOS sent" : "Crash detected"}
            </motion.span>
            <span className="mono" style={{ fontSize: 9.5, color: isTest ? "var(--red-soft)" : "#6e6e73" }}>{isTest ? "Test alert" : `${stamp} IST`}</span>
          </div>

          <div style={{ position: "relative", width: 236, height: 236, display: "flex", alignItems: "center", justifyContent: "center", marginTop: 6 }}>
            <svg width="236" height="236" viewBox="0 0 264 264" aria-hidden="true" style={{ position: "absolute", inset: 0, transform: "rotate(-90deg)" }}>
              <circle cx="132" cy="132" r="124" fill="none" stroke="rgba(255,255,255,.16)" strokeWidth="6" strokeDasharray="1.4 11.58" />
              <circle cx="132" cy="132" r={R} fill="rgba(238, 241, 247, .6)" stroke="rgba(255,255,255,.07)" strokeWidth="10" />
              <motion.circle cx="132" cy="132" r={R} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} initial={false} animate={{ strokeDashoffset: offset, stroke: safe ? "#007aff" : "#ff3b30" }} transition={{ duration: 1, ease: "linear" }} />
            </svg>
            <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <AnimatePresence mode="popLayout" initial={false}>
                {safe ? (
                  <motion.span key="safe" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                    <Icon name="check" size={72} stroke={2} color="var(--accent)" />
                  </motion.span>
                ) : sent ? (
                  <motion.span key="sent" initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                    <Icon name="siren" size={64} stroke={1.6} color="var(--red-soft)" />
                  </motion.span>
                ) : (
                  <motion.span key={left} className="tnum" initial={{ scale: 1.12, opacity: 0.5 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.4 }} style={{ fontSize: 84, fontWeight: 300, lineHeight: 0.9, letterSpacing: "-.06em" }}>
                    {left}
                  </motion.span>
                )}
              </AnimatePresence>
              <span className="mono" style={{ fontSize: 9.5, color: "#6e6e73" }}>
                {safe ? "cancelled" : phase === "sending" ? "sending…" : sent ? "alert sent" : "seconds to SOS"}
              </span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center", position: "relative" }}>
            <h1 style={{ margin: 0, fontSize: 25, fontWeight: 600, letterSpacing: "-.035em", lineHeight: 1.05 }}>{title}</h1>
            <span style={{ fontSize: 13.5, lineHeight: 1.5, color: "#6e6e73", maxWidth: 300 }}>{sub}</span>
            {error && <span style={{ fontSize: 12.5, color: "var(--red-soft)", maxWidth: 300 }}>{error}</span>}
          </div>

          {phase === "counting" && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} style={{ width: "100%", borderRadius: 24, padding: "14px 16px", background: "linear-gradient(180deg, rgba(255,255,255,.08), rgba(255,255,255,.03))", border: "1px solid rgba(60, 60, 67, .12)", backdropFilter: "blur(22px)", display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(0, 122, 255, .14)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Icon name="mic" size={20} stroke={1.9} color="var(--accent)" />
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
                <span className="mono" style={{ fontSize: 9, color: voice.state === "listening" ? "var(--accent)" : "var(--dim)" }}>
                  {voice.state === "listening" ? "Voice check · listening" : voice.state === "blocked" ? "Microphone blocked" : "Voice check unavailable"}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {voice.heard ? `“${voice.heard}”` : voice.state === "listening" ? "Say “I’m safe” to cancel" : "Use the buttons below"}
                </span>
              </div>
              <div className={`wave${voice.state === "listening" ? "" : " off"}`} style={{ display: "flex", alignItems: "center", gap: 3, height: 30 }} aria-hidden="true">
                {Array.from({ length: 9 }, (_, i) => <span key={i} />)}
              </div>
            </motion.div>
          )}

          {!safe && (
            <div className="mono" style={{ width: "100%", display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap", fontSize: 9, color: "#6e6e73", position: "relative" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 30, padding: "0 11px", borderRadius: 999, background: "#ffffff", border: "1px solid rgba(60, 60, 67, .12)" }}>
                <Icon name="chat" size={13} stroke={2} /> WhatsApp → {firstContact ? `${contactFirst}${firstContact.relation ? ` (${firstContact.relation})` : ""}` : "add a family contact"}
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 30, padding: "0 11px", borderRadius: 999, background: "#ffffff", border: "1px solid rgba(60, 60, 67, .12)" }}>
                <Icon name="hospital" size={13} stroke={2} /> Nearest hospitals
              </span>
            </div>
          )}

          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12, marginTop: "auto", position: "relative" }}>
            {phase === "counting" && (
              <>
                <button type="button" className="btn btn-white btn-knob" style={{ height: 58 }} onClick={() => setPhase("safe")}>
                  <span className="knob" style={{ width: 48, height: 48 }}><Icon name="check" size={22} stroke={2.4} color="var(--accent)" /></span>
                  <span className="label" style={{ fontSize: 14.5 }}>I’m safe · cancel alert</span>
                </button>
                <button type="button" className="btn btn-red" style={{ height: 52 }} onClick={() => send("help")}>
                  <Icon name="siren" size={19} stroke={2} /> Send help now
                </button>
              </>
            )}
            {phase === "sent" && incident && (
              <>
                <Link href={trackUrl} className="btn btn-accent btn-knob" style={{ height: 56 }}>
                  <span className="knob"><Icon name="navigate" size={18} stroke={2} color="var(--accent)" /></span>
                  <span className="label">Open family tracking page</span>
                </Link>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10 }}>
                  <button type="button" className="btn btn-ghost" style={{ height: 50, fontSize: 13.5 }} onClick={copyLink}>
                    <Icon name="link" size={16} color="var(--accent)" /> {copied ? "Copied" : "Copy link"}
                  </button>
                  <button type="button" className="btn btn-ghost" style={{ height: 50, fontSize: 13.5 }} onClick={cancelSent}>
                    I’m safe now
                  </button>
                </div>
              </>
            )}
            {safe && (
              <button type="button" className="btn btn-accent" style={{ height: 58, fontSize: 14.5 }} onClick={() => router.push("/")}>
                Back to my ride <Icon name="arrowRight" size={19} stroke={2.2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
