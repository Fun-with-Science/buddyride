import { NextResponse } from "next/server";
import { adminConfigured, checkPassword, cookieHeader, isAdmin, makeToken } from "@/lib/server/admin";
import { limit } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

/** Is this browser signed in as admin? */
export function GET(req: Request) {
  return NextResponse.json({ admin: isAdmin(req), configured: adminConfigured() });
}

/** Sign in with the admin password. Limited to a few tries a minute, with a short delay on a wrong one. */
export async function POST(req: Request) {
  const blocked = limit(req, "admin-login", 6);
  if (blocked) return blocked;
  if (!adminConfigured()) return NextResponse.json({ error: "Admin sign-in is not set up on this server" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  if (!checkPassword(body.password)) {
    await new Promise((r) => setTimeout(r, 700));
    return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  }
  const t = makeToken();
  return NextResponse.json({ admin: true }, { headers: { "Set-Cookie": cookieHeader(t.value, t.maxAge) } });
}

/** Sign out. */
export function DELETE() {
  return NextResponse.json({ admin: false }, { headers: { "Set-Cookie": cookieHeader("", 0) } });
}
