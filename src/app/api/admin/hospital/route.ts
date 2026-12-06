import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/server/admin";
import { limit } from "@/lib/server/ratelimit";
import { setHospital } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Hospital staff set the free and total beds, and switch the AI autopilot on or off. */
export async function PATCH(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "Sign in as hospital staff" }, { status: 401 });
  const blocked = limit(req, "admin-beds", 60);
  if (blocked) return blocked;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return NextResponse.json({ error: "Send the new bed numbers" }, { status: 400 });
  const ward = (w: unknown) => (w && typeof w === "object" ? { total: (w as Record<string, unknown>).total, free: (w as Record<string, unknown>).free } : undefined);
  const hospital = await setHospital({
    er: ward(b.er) as never,
    icu: ward(b.icu) as never,
    auto: typeof b.auto === "boolean" ? b.auto : undefined,
  });
  return NextResponse.json({ hospital });
}
