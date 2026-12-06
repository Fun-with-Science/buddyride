"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";

type Msg = { role: "user" | "assistant"; content: string };
type Recog = { lang: string; interimResults: boolean; onresult: ((e: { results: { 0: { 0: { transcript: string } } } }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start(): void; stop(): void };

const QUICK = ["How many beds are free?", "Any open emergencies?", "Dispatch an ambulance for the newest alert"];

/** Chat with the console's AI: it sees every bed and alert, answers by text or voice, and can act on them. */
export function Assistant({ say, voiceOn, onChanged }: { say: (t: string) => void; voiceOn: boolean; onChanged: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "assistant", content: "I can see all beds and alerts live. Ask me how many beds are left, or tell me to dispatch an ambulance." }]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const rec = useRef<Recog | null>(null);
  const msgsRef = useRef(msgs);
  msgsRef.current = msgs;

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  const send = async (raw: string) => {
    const q = raw.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgsRef.current, { role: "user", content: q }];
    setMsgs(next);
    setText("");
    setBusy(true);
    let reply = "I could not reach the assistant. Try again.";
    try {
      const r = await fetch(api("/api/admin/assistant"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next.slice(1) }) });
      const j = (await r.json()) as { reply?: string; error?: string; changed?: boolean };
      reply = j.reply ?? j.error ?? reply;
      if (j.changed) onChanged();
    } catch { /* keep the fallback line */ }
    setMsgs((m) => [...m, { role: "assistant", content: reply }]);
    setBusy(false);
    if (voiceOn) say(reply);
  };

  const mic = () => {
    if (listening) { rec.current?.stop(); return; }
    const W = window as unknown as { SpeechRecognition?: new () => Recog; webkitSpeechRecognition?: new () => Recog };
    const R = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!R) { setMsgs((m) => [...m, { role: "assistant", content: "This browser can't listen. Use Chrome, or type your question." }]); return; }
    const r = new R();
    r.lang = "en-IN";
    r.interimResults = false;
    r.onresult = (e) => send(e.results[0][0].transcript);
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  return (
    <section className="glass solid hc-card hc-chat" aria-label="AI assistant" style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 36, height: 36, borderRadius: 12, background: "linear-gradient(180deg,#3d9bff,#0066e0)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="sparkle" size={18} stroke={2} /></span>
        <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, letterSpacing: "-.01em" }}>AI assistant</h2>
          <span style={{ fontSize: 11.5, color: "var(--muted)" }}>Knows every bed and alert, live</span>
        </div>
      </header>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "4px 2px", scrollbarWidth: "none" }} aria-live="polite">
        {msgs.map((m, n) => <div key={n} className={`hc-bubble ${m.role === "user" ? "me" : "ai"}`}>{m.content}</div>)}
        {busy && <div className="hc-bubble ai" style={{ color: "var(--dim)" }}>Thinking…</div>}
        <div ref={end} />
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={busy} onClick={() => send(q)} style={{ border: "1px solid rgba(0,122,255,.2)", background: "rgba(0,122,255,.07)", color: "var(--accent)", borderRadius: 999, padding: "6px 11px", font: "600 11.5px var(--font-ui)", cursor: "pointer" }}>{q}</button>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(text); }} style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button type="button" onClick={mic} aria-label={listening ? "Stop listening" : "Speak to the assistant"} aria-pressed={listening} className="icon-btn" style={{ border: 0, flexShrink: 0, background: listening ? "var(--red)" : "var(--fill)", color: listening ? "#fff" : "var(--text)" }}>
          <Icon name="mic" size={19} stroke={2} />
        </button>
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask or give an order…" aria-label="Message the assistant" style={{ borderRadius: 999, height: 42 }} />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="icon-btn btn-accent" style={{ border: 0, flexShrink: 0, opacity: busy || !text.trim() ? 0.45 : 1 }}>
          <Icon name="arrowRight" size={19} stroke={2.2} color="#fff" />
        </button>
      </form>
    </section>
  );
}
