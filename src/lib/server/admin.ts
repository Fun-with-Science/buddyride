import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Hospital / admin sign-in. One password (ADMIN_PASSWORD, set on the server only).
 * After a correct password the server hands out a signed, expiring cookie (HttpOnly,
 * Secure, SameSite=Strict), so scripts on the page can never read it. With no
 * ADMIN_PASSWORD set the admin side stays locked: it fails closed, never open.
 */
export const ADMIN_COOKIE = "buddyride_admin";
const TTL_S = 12 * 3600;

const password = () => process.env.ADMIN_PASSWORD ?? "";
export const adminConfigured = () => password().length >= 10;

/** The signing key is derived from the password plus a server secret, so the cookie can't be forged without them. */
const key = () => `${password()}|${process.env.SUPABASE_SECRET_KEY ?? ""}|buddyride-admin-v1`;
const sign = (exp: string) => createHmac("sha256", key()).update(exp).digest("hex");

function same(a: string, b: string) {
  const x = createHmac("sha256", "cmp").update(a).digest();
  const y = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(x, y);
}

export function checkPassword(given: unknown): boolean {
  return adminConfigured() && typeof given === "string" && same(given, password());
}

export function makeToken(): { value: string; maxAge: number } {
  const exp = String(Math.floor(Date.now() / 1000) + TTL_S);
  return { value: `${exp}.${sign(exp)}`, maxAge: TTL_S };
}

function cookieOf(req: Request, name: string): string {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

/** True when the request carries a valid, unexpired admin cookie. */
export function isAdmin(req: Request): boolean {
  if (!adminConfigured()) return false;
  const [exp, sig] = cookieOf(req, ADMIN_COOKIE).split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return same(sig, sign(exp));
}

export function cookieHeader(value: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${ADMIN_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure}`;
}
