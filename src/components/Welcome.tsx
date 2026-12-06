"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useApp, type OnboardingData } from "./AppProvider";
import { Orb } from "./Depth";
import { Icon } from "./Icon";
import { supabase } from "@/lib/supabase";
import { requestMotionPermission } from "@/hooks/usePhoneMode";
import { isNative, messenger } from "@/lib/native";
import type { EmergencyContact } from "@/lib/types";
import { DEFAULT_VOICE, playPreview, stopPreview, VOICES } from "@/lib/voices";

const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"];
const ease = [0.2, 0.8, 0.2, 1] as const;

function Wordmark() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
      <Orb size={74} state="idle" />
      <div className="boot-name" style={{ fontSize: 26 }}>Buddy<em style={{ fontSize: 30 }}>Ride</em></div>
    </div>
  );
}

function Field(p: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; autoComplete?: string; inputMode?: "numeric" | "tel" | "email" | "text" }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>{p.label}</span>
      <input className="field" type={p.type ?? "text"} value={p.value} placeholder={p.placeholder} autoComplete={p.autoComplete} inputMode={p.inputMode} onChange={(e) => p.onChange(e.target.value)} />
    </label>
  );
}

/* ------------------------------------------------------------------ sign in / register */

export function AuthScreen() {
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const em = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return setMsg({ text: "Enter a valid email address", bad: true });
    if (password.length < 8) return setMsg({ text: "Use at least 8 characters for the password", bad: true });
    if (mode === "signup" && name.trim().length < 2) return setMsg({ text: "Tell us your name", bad: true });
    setBusy(true);
    try {
      const db = supabase();
      if (mode === "signup") {
        const { data, error } = await db.auth.signUp({ email: em, password, options: { data: { name: name.trim() } } });
        if (error) throw error;
        if (!data.session) setMsg({ text: "Account created. Check your email to confirm, then sign in.", bad: false });
      } else {
        const { error } = await db.auth.signInWithPassword({ email: em, password });
        if (error) throw error;
      }
    } catch (err) {
      const t = err instanceof Error ? err.message : "Something went wrong";
      setMsg({ text: /invalid login/i.test(t) ? "Wrong email or password" : /already registered/i.test(t) ? "This email already has an account. Sign in instead." : t, bad: true });
    }
    setBusy(false);
  };

  const forgot = async () => {
    const em = email.trim().toLowerCase();
    if (!em) return setMsg({ text: "Type your email first, then tap “Forgot password”", bad: true });
    const { error } = await supabase().auth.resetPasswordForEmail(em, { redirectTo: "https://buddyride-rho.vercel.app" });
    setMsg(error ? { text: error.message, bad: true } : { text: "We emailed you a link to reset your password", bad: false });
  };

  return (
    <div className="screen" style={{ display: "flex", flexDirection: "column", padding: "36px 22px 40vh", gap: 26 }}>
      {/* margin:auto centres the form when there is room, and still lets it scroll from the top when the keyboard or a browser popup takes space (justify-content:center would cut the top off). The 40vh of bottom space lets the password field scroll above those popups. */}
      <div style={{ margin: "auto 0", display: "flex", flexDirection: "column", gap: 26 }}>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
        <Wordmark />
        <p style={{ margin: "12px auto 0", maxWidth: 270, textAlign: "center", fontSize: 13.5, lineHeight: 1.5, color: "var(--muted)" }}>
          Your riding companion. Crash alerts for your family, voice navigation and music, hands-free.
        </p>
      </motion.div>

      <motion.form onSubmit={submit} className="glass" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease, delay: 0.08 }}
        style={{ borderRadius: 28, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        <div role="tablist" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", padding: 4, borderRadius: 14, background: "var(--fill)", position: "relative" }}>
          {(["signup", "signin"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setMsg(null); }}
              style={{ position: "relative", height: 36, border: 0, background: "none", cursor: "pointer", font: "600 13px var(--font-ui)", color: mode === m ? "var(--text)" : "var(--dim)", zIndex: 1 }}>
              {mode === m && <motion.span layoutId="auth-pill" transition={{ type: "spring", stiffness: 500, damping: 38 }} style={{ position: "absolute", inset: 0, borderRadius: 10, background: "#fff", boxShadow: "0 2px 8px rgba(31,41,75,.12)", zIndex: -1 }} />}
              {m === "signup" ? "Create account" : "Sign in"}
            </button>
          ))}
        </div>

        <AnimatePresence initial={false}>
          {mode === "signup" && (
            <motion.div key="name" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
              <Field label="Your name" value={name} onChange={setName} autoComplete="name" placeholder="Full name" />
            </motion.div>
          )}
        </AnimatePresence>
        <Field label="Email" value={email} onChange={setEmail} type="email" inputMode="email" autoComplete="username" placeholder="you@example.com" />
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Password</span>
          <span style={{ position: "relative", display: "flex" }}>
            {/* key={mode}: a fresh input per tab, so the browser's password manager offers "suggest a strong password" only when creating an account. onFocus lifts the field to the top so the browser's own popup never covers it. */}
            <input key={mode} id="auth-password" name="password" className="field" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} placeholder="At least 8 characters" style={{ paddingRight: 64, scrollMarginTop: 120 }}
              onFocus={(e) => { const el = e.currentTarget; window.setTimeout(() => el.scrollIntoView({ block: "start", behavior: "smooth" }), 280); }} />
            <button type="button" onClick={() => setShow((v) => !v)} style={{ position: "absolute", right: 6, top: 6, height: 34, padding: "0 10px", border: 0, borderRadius: 10, background: "none", color: "var(--accent)", font: "600 12px var(--font-ui)", cursor: "pointer" }}>{show ? "Hide" : "Show"}</button>
          </span>
        </label>

        {msg && <span style={{ fontSize: 12.5, lineHeight: 1.4, color: msg.bad ? "var(--red-soft)" : "#1f8a4c" }}>{msg.text}</span>}

        <button type="submit" disabled={busy} className="btn btn-accent" style={{ height: 52, marginTop: 4 }}>
          {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
        </button>
        {mode === "signin" && (
          <button type="button" onClick={forgot} style={{ border: 0, background: "none", color: "var(--accent)", font: "500 12.5px var(--font-ui)", cursor: "pointer", padding: 4 }}>Forgot password?</button>
        )}
      </motion.form>
      <p style={{ margin: 0, textAlign: "center", fontSize: 11, color: "var(--dim)", lineHeight: 1.5 }}>
        Your medical details and contacts are private to your account and shared only in an emergency.
      </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ onboarding */

const STEPS = ["About you", "Family to alert", "Your companion", "Permissions"];

export function Onboarding() {
  const app = useApp();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [d, setD] = useState<OnboardingData>(() => ({
    name: app.profile.name,
    callMe: app.profile.name.split(" ")[0] ?? "",
    phone: "",
    age: 0,
    bloodGroup: "Unknown",
    allergies: "",
    conditions: "",
    contacts: [{ name: "", relation: "", phone: "" }],
    companionName: "Ridey",
    voice: DEFAULT_VOICE,
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [perm, setPerm] = useState({ location: false, mic: false, motion: false, sms: false });

  const set = (p: Partial<OnboardingData>) => setD((x) => ({ ...x, ...p }));
  const setC = (i: number, p: Partial<EmergencyContact>) => setD((x) => ({ ...x, contacts: x.contacts.map((c, j) => (j === i ? { ...c, ...p } : c)) }));

  const valid = [
    d.name.trim().length >= 2,
    d.contacts.some((c) => c.name.trim() && c.phone.replace(/\D/g, "").length >= 10),
    !!d.voice,
    true,
  ];

  const go = (n: number) => { stopPreview(); setPlaying(null); setErr(null); setDir(n > step ? 1 : -1); setStep(n); };
  const next = () => {
    if (!valid[step]) {
      setErr(step === 0 ? "Add your name" : step === 1 ? "Add at least one person with a 10-digit phone number" : "Pick a voice");
      return;
    }
    go(step + 1);
  };

  const demo = (voice: string) => {
    const who = d.callMe.trim() || d.name.split(" ")[0] || "there";
    playPreview(voice, `Hey ${who}, I'm ${d.companionName || "Ridey"}. I'll ride along with you and keep you safe.`, setPlaying);
  };

  const allowLocation = () => navigator.geolocation?.getCurrentPosition(() => setPerm((p) => ({ ...p, location: true })), () => setPerm((p) => ({ ...p, location: false })), { enableHighAccuracy: true, timeout: 15000 });
  const allowMic = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      setPerm((p) => ({ ...p, mic: true }));
    } catch { setPerm((p) => ({ ...p, mic: false })); }
  };
  const allowMotion = async () => {
    const ok = await requestMotionPermission();
    setPerm((p) => ({ ...p, motion: ok }));
  };

  const allowSms = async () => {
    const r = await messenger.prepare();
    setPerm((p) => ({ ...p, sms: r.sms && r.phone }));
  };

  const finish = async () => {
    setBusy(true);
    setErr(null);
    try {
      await app.completeOnboarding({ ...d, contacts: d.contacts.filter((c) => c.name.trim()) });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save. Check your connection.");
    }
    setBusy(false);
  };

  return (
    <div className="screen" style={{ display: "flex", flexDirection: "column", padding: "26px 20px 28px", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {step > 0 ? (
          <button type="button" onClick={() => go(step - 1)} className="glass press icon-btn" aria-label="Back"><Icon name="chevronLeft" size={20} /></button>
        ) : <Orb size={42} state="idle" />}
        <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
          <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Step {step + 1} of {STEPS.length}</span>
          <div style={{ display: "flex", gap: 5 }}>
            {STEPS.map((_, i) => (
              <motion.span key={i} animate={{ background: i <= step ? "var(--accent)" : "rgba(60,60,67,.14)" }} style={{ flex: 1, height: 4, borderRadius: 4 }} />
            ))}
          </div>
        </div>
      </div>

      <AnimatePresence mode="popLayout" custom={dir} initial={false}>
        <motion.div key={step} custom={dir}
          initial={{ opacity: 0, x: dir * 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -40 }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <h1 className="hero-title" style={{ fontSize: 26 }}>
            {step === 0 && <>Nice to meet you,<span className="serif">{d.name.split(" ")[0] || "rider"}</span></>}
            {step === 1 && <>Who should we call<span className="serif">if you fall?</span></>}
            {step === 2 && <>Pick a voice for<span className="serif">{d.companionName || "Ridey"}</span></>}
            {step === 3 && <>Last thing,<span className="serif">a few permissions</span></>}
          </h1>

          {step === 0 && (
            <div className="glass" style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
              <Field label="Full name" value={d.name} onChange={(v) => set({ name: v })} autoComplete="name" />
              <Field label={`What should ${d.companionName || "Ridey"} call you?`} value={d.callMe} onChange={(v) => set({ callMe: v })} placeholder="e.g. your first name" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Field label="Your phone" value={d.phone} onChange={(v) => set({ phone: v })} type="tel" inputMode="tel" autoComplete="tel" placeholder="+91" />
                <Field label="Age" value={d.age ? String(d.age) : ""} onChange={(v) => set({ age: Number(v.replace(/\D/g, "").slice(0, 3)) || 0 })} inputMode="numeric" />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)" }}>Blood group (for the hospital)</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {BLOOD.map((b) => (
                    <button key={b} type="button" onClick={() => set({ bloodGroup: b })} aria-pressed={d.bloodGroup === b}
                      style={{ height: 32, padding: "0 12px", borderRadius: 999, border: 0, cursor: "pointer", font: "600 12px var(--font-ui)", background: d.bloodGroup === b ? "var(--accent)" : "var(--fill)", color: d.bloodGroup === b ? "#fff" : "var(--text)" }}>{b}</button>
                  ))}
                </div>
              </div>
              <Field label="Allergies (optional)" value={d.allergies} onChange={(v) => set({ allergies: v })} placeholder="e.g. penicillin" />
              <Field label="Medical conditions (optional)" value={d.conditions} onChange={(v) => set({ conditions: v })} placeholder="e.g. asthma" />
            </div>
          )}

          {step === 1 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>After a crash, they get your live location on WhatsApp. Add at least one person.</p>
              {d.contacts.map((c, i) => (
                <div key={i} className="glass" style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 10 }}>
                    <Field label="Name" value={c.name} onChange={(v) => setC(i, { name: v })} />
                    <Field label="Relation" value={c.relation} onChange={(v) => setC(i, { relation: v })} placeholder="Mother" />
                  </div>
                  <Field label="Phone" value={c.phone} onChange={(v) => setC(i, { phone: v })} type="tel" inputMode="tel" placeholder="+91 98765 43210" />
                  {d.contacts.length > 1 && (
                    <button type="button" onClick={() => setD((x) => ({ ...x, contacts: x.contacts.filter((_, j) => j !== i) }))} style={{ alignSelf: "flex-end", border: 0, background: "none", color: "var(--red-soft)", font: "500 12px var(--font-ui)", cursor: "pointer" }}>Remove</button>
                  )}
                </div>
              ))}
              {d.contacts.length < 5 && (
                <button type="button" className="btn btn-ghost" style={{ height: 46, fontSize: 13 }} onClick={() => setD((x) => ({ ...x, contacts: [...x.contacts, { name: "", relation: "", phone: "" }] }))}>+ Add another person</button>
              )}
            </div>
          )}

          {step === 2 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="glass" style={{ borderRadius: 22, padding: 14 }}>
                <Field label="Companion's name (you'll say “Hey …”)" value={d.companionName} onChange={(v) => set({ companionName: v.slice(0, 16) })} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {VOICES.map((v) => {
                  const on = d.voice === v.id;
                  return (
                    <motion.button key={v.id} type="button" whileTap={{ scale: 0.97 }} onClick={() => { set({ voice: v.id }); demo(v.id); }} aria-pressed={on} className="glass"
                      style={{ borderRadius: 20, padding: 12, display: "flex", alignItems: "center", gap: 10, cursor: "pointer", textAlign: "left", color: "var(--text)", outline: on ? "2px solid var(--accent)" : "none" }}>
                      <span style={{ width: 36, height: 36, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: on ? "var(--accent)" : "var(--fill)", color: on ? "#fff" : "var(--accent)" }}>
                        {playing === v.id ? <span className="eq" style={{ height: 12 }}><span style={{ background: "currentColor" }} /><span style={{ background: "currentColor" }} /><span style={{ background: "currentColor" }} /></span>
                          : <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" /></svg>}
                      </span>
                      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <b style={{ fontSize: 13.5 }}>{v.label}</b>
                        <small style={{ fontSize: 11, color: "var(--dim)" }}>{v.note}</small>
                      </span>
                    </motion.button>
                  );
                })}
              </div>
              <p style={{ margin: 0, fontSize: 11.5, color: "var(--dim)" }}>Tap a voice to hear it. You can change it later in Settings.</p>
            </div>
          )}

          {step === 3 && (
            <div className="glass" style={{ borderRadius: 24, padding: 8, display: "flex", flexDirection: "column" }}>
              {[
                { k: "location" as const, t: "Location", s: "Navigation, and telling your family where you are", f: allowLocation },
                { k: "mic" as const, t: "Microphone", s: `So you can say “Hey ${d.companionName || "Ridey"}” while riding`, f: allowMic },
                { k: "motion" as const, t: "Motion sensors", s: "To notice if your bike falls over", f: allowMotion },
                ...(isNative() ? [{ k: "sms" as const, t: "SMS & calls", s: "So a crash alert texts your family instantly, and you can say “call Mom”", f: allowSms }] : []),
              ].map((r, i) => (
                <div key={r.k} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 10px", borderTop: i ? "1px solid rgba(60,60,67,.1)" : undefined }}>
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
                    <b style={{ fontSize: 14 }}>{r.t}</b>
                    <small style={{ fontSize: 11.5, color: "var(--dim)", lineHeight: 1.35 }}>{r.s}</small>
                  </span>
                  <button type="button" onClick={r.f} disabled={perm[r.k]} className={perm[r.k] ? "btn btn-ghost" : "btn btn-accent"} style={{ height: 36, padding: "0 14px", fontSize: 12.5 }}>
                    {perm[r.k] ? "Allowed" : "Allow"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
        {err && <span style={{ fontSize: 12.5, color: "var(--red-soft)" }}>{err}</span>}
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn btn-accent" style={{ height: 54 }} onClick={next}>Continue</button>
        ) : (
          <button type="button" className="btn btn-accent" style={{ height: 54 }} disabled={busy} onClick={finish}>{busy ? "Saving…" : "Start riding"}</button>
        )}
        <button type="button" onClick={() => app.signOut()} style={{ border: 0, background: "none", color: "var(--dim)", font: "500 12px var(--font-ui)", cursor: "pointer", padding: 4 }}>
          Signed in as {app.auth.email} · Sign out
        </button>
      </div>
    </div>
  );
}
