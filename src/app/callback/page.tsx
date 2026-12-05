"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { spotifyFinishLogin } from "@/lib/spotify";
import { Orb } from "@/components/Depth";

export default function SpotifyCallback() {
  return (
    <Suspense fallback={null}>
      <Finish />
    </Suspense>
  );
}

function Finish() {
  const params = useSearchParams();
  const router = useRouter();
  const [msg, setMsg] = useState("Connecting Spotify…");

  useEffect(() => {
    const code = params.get("code");
    const err = params.get("error");
    if (err || !code) {
      setMsg(err === "access_denied" ? "You cancelled the Spotify connection." : "Spotify didn't send a sign-in code.");
      return;
    }
    spotifyFinishLogin(code)
      .then(() => router.replace("/settings"))
      .catch((e) => setMsg(e.message));
  }, [params, router]);

  return (
    <div className="phone-wrap">
      <div className="phone" style={{ alignItems: "center", justifyContent: "center", gap: 18, padding: 32, textAlign: "center" }}>
        <Orb size={90} state="thinking" />
        <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>{msg}</p>
        <a href="/settings" className="btn btn-ghost" style={{ height: 44 }}>Back to Settings</a>
      </div>
    </div>
  );
}
