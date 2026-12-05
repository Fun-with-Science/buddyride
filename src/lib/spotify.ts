"use client";

/**
 * Spotify connector (Authorization Code + PKCE, no server secret needed).
 * Needs NEXT_PUBLIC_SPOTIFY_CLIENT_ID and the redirect URI http://127.0.0.1:3100/callback
 * registered in the Spotify developer dashboard. Spotify only accepts loopback IPs,
 * so the app moves to 127.0.0.1 before connecting.
 * Starting and controlling playback needs Spotify Premium.
 */
export const SPOTIFY_CLIENT_ID = process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID ?? "";
// Spotify only accepts https addresses, or http://127.0.0.1 on a laptop (not "localhost").
const redirect = () => {
  if (typeof window === "undefined") return "";
  const o = window.location.origin.replace("//localhost", "//127.0.0.1");
  return o.startsWith("https://localhost") || o.startsWith("capacitor://") ? "https://buddyride-rho.vercel.app/callback" : `${o}/callback`;
};
const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing streaming user-read-email user-read-private";
const KEY = "accidiox.spotify";

type Tokens = { access: string; refresh: string; expiresAt: number };

export function spotifyConfigured() {
  return Boolean(SPOTIFY_CLIENT_ID);
}

function load(): Tokens | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}
function save(t: Tokens | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t));
  else localStorage.removeItem(KEY);
}
export function spotifyConnected() {
  return typeof window !== "undefined" && !!load();
}
export function spotifyDisconnect() {
  save(null);
}

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function spotifyConnect() {
  if (!SPOTIFY_CLIENT_ID) throw new Error("Add NEXT_PUBLIC_SPOTIFY_CLIENT_ID to .env.local first");
  if (location.hostname !== "127.0.0.1") {
    location.href = `http://127.0.0.1:${location.port || 3100}/settings?connect=spotify`;
    return;
  }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)).buffer);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  sessionStorage.setItem("accidiox.spotify.verifier", verifier);
  const q = new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID, response_type: "code", redirect_uri: redirect(), code_challenge_method: "S256", code_challenge: challenge, scope: SCOPES });
  location.href = `https://accounts.spotify.com/authorize?${q}`;
}

async function tokenRequest(params: Record<string, string>) {
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID, ...params }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || "Spotify sign-in failed");
  return j as { access_token: string; refresh_token?: string; expires_in: number };
}

export async function spotifyFinishLogin(code: string) {
  const verifier = sessionStorage.getItem("accidiox.spotify.verifier") || "";
  const j = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirect(), code_verifier: verifier });
  save({ access: j.access_token, refresh: j.refresh_token || "", expiresAt: Date.now() + j.expires_in * 1000 - 60_000 });
}

export async function spotifyToken(): Promise<string | null> {
  const t = load();
  if (!t) return null;
  if (Date.now() < t.expiresAt) return t.access;
  try {
    const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh });
    save({ access: j.access_token, refresh: j.refresh_token || t.refresh, expiresAt: Date.now() + j.expires_in * 1000 - 60_000 });
    return j.access_token;
  } catch {
    save(null);
    return null;
  }
}

async function api(path: string, init?: RequestInit) {
  const token = await spotifyToken();
  if (!token) throw new Error("Spotify is not connected");
  const r = await fetch(`https://api.spotify.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers || {}) } });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const reason = j?.error?.reason;
    if (reason === "PREMIUM_REQUIRED") throw new Error("Spotify Premium is needed to control playback");
    if (reason === "NO_ACTIVE_DEVICE") throw new Error("Open Spotify on a device first");
    throw new Error(j?.error?.message || `Spotify error ${r.status}`);
  }
  return j;
}

export type SpotifyNow = { title: string; artist: string; art?: string; playing: boolean; progressMs: number; durationMs: number } | null;

export async function spotifyNowPlaying(): Promise<SpotifyNow> {
  const j = await api("/me/player");
  if (!j?.item) return null;
  return {
    title: j.item.name,
    artist: (j.item.artists ?? []).map((a: { name: string }) => a.name).join(", "),
    art: j.item.album?.images?.[j.item.album.images.length - 1]?.url ?? j.item.album?.images?.[0]?.url,
    playing: !!j.is_playing,
    progressMs: j.progress_ms ?? 0,
    durationMs: j.item.duration_ms ?? 0,
  };
}

export async function spotifyPlaySearch(query: string, deviceId?: string) {
  const s = await api(`/search?type=track&limit=1&q=${encodeURIComponent(query)}`);
  const track = s?.tracks?.items?.[0];
  if (!track) throw new Error(`Nothing on Spotify for “${query}”`);
  await api(`/me/player/play${deviceId ? `?device_id=${deviceId}` : ""}`, { method: "PUT", body: JSON.stringify({ uris: [track.uri] }) });
  return { title: track.name as string, artist: (track.artists ?? []).map((a: { name: string }) => a.name).join(", ") };
}

export async function spotifyCommand(cmd: "pause" | "resume" | "next" | "previous") {
  if (cmd === "pause") return api("/me/player/pause", { method: "PUT" });
  if (cmd === "resume") return api("/me/player/play", { method: "PUT" });
  if (cmd === "next") return api("/me/player/next", { method: "POST" });
  return api("/me/player/previous", { method: "POST" });
}
