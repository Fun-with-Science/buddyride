/**
 * Where the server routes live. On the website they share the page's origin, so the
 * base is empty. The Android/iOS app ships its own screens and sets
 * NEXT_PUBLIC_API_BASE to the hosted site, which keeps the API keys on the server.
 */
export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/$/, "");

export const api = (path: string) => (path.startsWith("/") ? `${API_BASE}${path}` : path);

/** The address to give people outside the app, e.g. a family tracking link. */
export const publicUrl = (path: string) =>
  `${API_BASE || (typeof window !== "undefined" ? window.location.origin : "")}${path}`;
