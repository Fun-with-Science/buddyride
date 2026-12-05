import "server-only";
import { NextResponse } from "next/server";

/**
 * Small per-device limit for the routes that spend money (Claude, Hey Koala) or call
 * free public services. It keeps one leaked app link from draining the hackathon budget.
 * In memory, so it resets when the server restarts; a hosted version would use Redis.
 */
const hits = new Map<string, number[]>();

function clientId(req: Request) {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}

/** Returns a 429 response when the caller has made more than `perMinute` calls in the last minute. */
export function limit(req: Request, bucket: string, perMinute: number): NextResponse | null {
  const key = `${bucket}:${clientId(req)}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) {
    return NextResponse.json({ error: "Too many requests. Wait a minute and try again." }, { status: 429, headers: { "Retry-After": "60" } });
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return null;
}
