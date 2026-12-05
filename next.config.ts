import type { NextConfig } from "next";

const prod = process.env.NODE_ENV === "production";

/**
 * Two builds from one codebase:
 * - website (default): pages plus the server routes in src/app/api, hosted on Vercel.
 * - app (BUILD_TARGET=app): only the screens, exported as static files into the Android
 *   and iOS apps. Route files (*.ts) are left out, so no server code or keys go in the app;
 *   the screens call the hosted API at NEXT_PUBLIC_API_BASE instead.
 */
const app = process.env.BUILD_TARGET === "app";

// Only the outside services the pages really load from. API keys never reach the browser:
// Claude and Hey Koala are called from the server routes in src/app/api.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${prod ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.mzstatic.com https://i.scdn.co",
  "media-src 'self' blob: data: https://*.apple.com https://*.mzstatic.com",
  `connect-src 'self' ${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""} https://api.spotify.com https://accounts.spotify.com`,
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const website: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          ...(prod ? [{ key: "Content-Security-Policy", value: csp }] : []),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(self), microphone=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), camera=(), payment=(), usb=()" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

const appBuild: NextConfig = {
  devIndicators: false,
  output: "export",
  distDir: "out",
  trailingSlash: true,
  pageExtensions: ["tsx"],
  images: { unoptimized: true },
};

export default app ? appBuild : website;
