"use client";

import { useEffect, useState } from "react";
import { HospitalConsole } from "@/components/hospital/Console";
import { api } from "@/lib/api";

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
