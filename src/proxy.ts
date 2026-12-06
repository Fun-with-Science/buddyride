import { NextResponse, type NextRequest } from "next/server";

/**
 * The Android and iOS apps carry their own screens and call these API routes from
 * https://localhost (Android) or capacitor://localhost (iOS). Browsers block those
 * cross-origin calls unless the API says the app's origin is allowed.
 */
const APP_ORIGINS = new Set(["https://localhost", "capacitor://localhost", "http://localhost"]);
const devOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "600",
  Vary: "Origin",
});

export function proxy(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  const allowed = APP_ORIGINS.has(origin) || (process.env.NODE_ENV !== "production" && devOrigin.test(origin));
  if (req.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers: allowed ? corsHeaders(origin) : {} });
  }
  const res = NextResponse.next();
  if (allowed) for (const [k, v] of Object.entries(corsHeaders(origin))) res.headers.set(k, v);
  return res;
}

export const config = { matcher: "/api/:path*" };
