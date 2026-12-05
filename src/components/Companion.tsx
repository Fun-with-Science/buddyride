"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useApp } from "./AppProvider";
import { Orb } from "./Depth";
import { Icon } from "./Icon";

const SUGGESTIONS = [
  "Find a petrol pump near me",
  "Play Kesariya on Spotify",
  "Will it rain on my ride?",
  "Take me to the nearest hospital",
  "Call Mom",
  "Tell Mom I'll be home in 20 minutes",
  "I'm feeling dizzy",
];

/** Floating 3D orb that opens the companion. */
export function CompanionButton({ bottom = 98 }: { bottom?: number }) {
  const { openCompanion, companion, prefs } = useApp();
  // A short hint when the wake word starts listening, then just the orb.
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!companion.wakeListening) return;
    const on = setTimeout(() => setHint(true), 0);
    const off = setTimeout(() => setHint(false), 4500);
    return () => { clearTimeout(on); clearTimeout(off); setHint(false); };
  }, [companion.wakeListening]);
  // Hands-free talk shows as a small bubble by the orb (the chat stays closed), like Siri.
  const last = [...companion.messages].reverse().find((m) => m.role === "assistant");
  const [showReply, setShowReply] = useState(false);
  useEffect(() => {
    if (companion.state !== "speaking") return;
    const on = setTimeout(() => setShowReply(true), 0);
    return () => { clearTimeout(on); setTimeout(() => setShowReply(false), 2500); };
  }, [companion.state]);
  const bubble = companion.hot
    ? companion.interim || "Listening…"
    : companion.state === "listening" && companion.interim ? companion.interim
    : companion.state === "thinking" ? "…"
    : (companion.state === "speaking" || showReply) && last ? last.text
    : hint ? `Say “Hey ${prefs.companionName}”` : "";
  if (companion.open) return null;
  return (
    <motion.button
      type="button"
      aria-label="Talk to your riding companion"
      onClick={() => openCompanion(true)}
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: companion.hot ? 1.12 : 1, opacity: 1 }}
      whileTap={{ scale: 0.88 }}
      transition={{ type: "spring", stiffness: 420, damping: 22 }}
      style={{ position: "absolute", right: 18, bottom, zIndex: 25, width: 58, height: 58, border: 0, padding: 0, background: "none", cursor: "pointer", borderRadius: "50%" }}
    >
      <Orb size={58} state={companion.hot ? "listening" : companion.state === "idle" ? "idle" : companion.state} />
      <AnimatePresence>
        {bubble && (
          <motion.span key="bubble" initial={{ opacity: 0, x: 10, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 10 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }} className="glass solid" aria-live="polite"
            style={{ position: "absolute", right: 68, bottom: 8, width: "max-content", maxWidth: 236, textAlign: "left", fontSize: 13, lineHeight: 1.35, fontWeight: 500, color: "var(--text)", padding: "9px 13px", borderRadius: 18, borderBottomRightRadius: 6 }}>
            {bubble}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/** Full-screen companion: talk, see what it heard, and what it did. */
export function CompanionSheet() {
  const app = useApp();
  const { companion, prefs } = app;
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const visible = companion.messages.filter((m) => !m.event || m.role === "assistant");

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [companion.messages.length, companion.interim]);

  const status =
    companion.state === "listening" ? "Listening…" :
    companion.state === "thinking" ? "Thinking…" :
    companion.state === "speaking" ? "Speaking · tap the orb to stop" :
    "Tap the orb and talk";

  const send = () => {
    if (!text.trim()) return;
    app.ask(text);
    setText("");
  };

  return (
    <AnimatePresence>
      {companion.open && (
        <motion.section
          key="companion"
          aria-label={`${prefs.companionName}, your riding companion`}
          initial={{ opacity: 0, y: 40, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 40, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 300, damping: 32 }}
          style={{ position: "absolute", inset: 0, zIndex: 50, display: "flex", flexDirection: "column", background: "radial-gradient(120% 70% at 50% 0%, rgba(0, 122, 255, .14), rgba(246, 247, 251, .97) 55%), #eef1f7", backdropFilter: "blur(20px)" }}
        >
          <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "56px 16px 0" }}>
            <button type="button" className="neu-btn icon-btn" aria-label="Close" onClick={app.closeCompanion}><Icon name="chevronLeft" size={20} /></button>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{prefs.companionName}</span>
              <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Your riding companion</span>
            </div>
            <a href="/settings" className="neu-btn icon-btn" aria-label="Companion settings">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
            </a>
          </header>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "18px 0 8px" }}>
            <motion.button
              type="button"
              aria-label={companion.state === "listening" ? "Stop listening" : companion.state === "speaking" ? "Stop speaking" : "Start listening"}
              whileTap={{ scale: 0.92 }}
              onClick={() => (companion.state === "idle" ? app.listen() : app.stopVoice())}
              style={{ border: 0, background: "none", padding: 0, cursor: "pointer", borderRadius: "50%" }}
            >
              <Orb size={132} state={companion.state} />
            </motion.button>
            <motion.span key={status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="mono" style={{ fontSize: 9.5, color: companion.state === "idle" ? "var(--dim)" : "var(--accent)" }}>
              {status}
            </motion.span>
          </div>

          <div ref={listRef} className="screen" style={{ padding: "6px 16px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
            {visible.length === 0 && (
              <p style={{ margin: "6px 4px", fontSize: 13.5, lineHeight: 1.5, color: "var(--muted)", textAlign: "center" }}>
                Hi {prefs.callMe}. Ask me to navigate, play music, call family, check the weather or find a petrol pump.
              </p>
            )}
            {visible.map((m) => (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className={m.role === "assistant" ? "neu" : undefined}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "84%",
                  padding: "10px 14px",
                  borderRadius: m.role === "user" ? "18px 18px 6px 18px" : "18px 18px 18px 6px",
                  background: m.role === "user" ? "linear-gradient(180deg,#4da3ff,#0a6cff)" : undefined,
                  color: m.role === "user" ? "#ffffff" : m.error ? "var(--red-soft)" : "var(--text)",
                  fontSize: 13.5,
                  lineHeight: 1.45,
                  fontWeight: m.role === "user" ? 500 : 400,
                }}
              >
                {m.text}
              </motion.div>
            ))}
            {companion.interim && (
              <div style={{ alignSelf: "flex-end", maxWidth: "84%", padding: "10px 14px", borderRadius: "18px 18px 6px 18px", background: "rgba(0, 122, 255, .15)", color: "var(--accent)", fontSize: 13.5 }}>{companion.interim}…</div>
            )}
            {companion.state === "thinking" && (
              <div className="neu" style={{ alignSelf: "flex-start", padding: "12px 16px", borderRadius: "18px 18px 18px 6px", display: "flex", gap: 5 }}>
                {[0, 1, 2].map((i) => (
                  <motion.span key={i} animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--accent)" }} />
                ))}
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "4px 16px 10px", scrollbarWidth: "none" }}>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="neu-btn" onClick={() => app.ask(s)} style={{ flexShrink: 0, height: 34, padding: "0 13px", borderRadius: 999, color: "var(--text)", fontSize: 12, fontWeight: 500 }}>
                {s}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: "flex", gap: 10, padding: "4px 16px 22px", alignItems: "center" }}>
            <label htmlFor="companion-input" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Message {prefs.companionName}</label>
            <input id="companion-input" className="field" placeholder={`Message ${prefs.companionName}…`} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" style={{ height: 50, borderRadius: 999, paddingLeft: 18 }} />
            {text.trim() ? (
              <button type="submit" className="btn btn-accent" aria-label="Send" style={{ width: 50, height: 50, padding: 0, flexShrink: 0 }}><Icon name="arrowRight" size={20} stroke={2.2} /></button>
            ) : (
              <button type="button" className="neu-btn" aria-label="Speak" onClick={() => app.listen()} style={{ width: 50, height: 50, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: companion.state === "listening" ? "var(--accent)" : "var(--text)" }}>
                <Icon name="mic" size={20} stroke={1.9} />
              </button>
            )}
          </form>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
