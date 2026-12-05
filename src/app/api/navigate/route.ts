import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";
import { planRoute } from "@/lib/server/places";

export const dynamic = "force-dynamic";

/** Route search for the Map tab's "Where to?" box. */
export async function GET(req: Request) {
  const blocked = limit(req, "navigate", 20);
  if (blocked) return blocked;
  const u = new URL(req.url);
  const to = (u.searchParams.get("to") ?? "").trim().slice(0, 120);
  const lat = Number(u.searchParams.get("lat")) || 12.8862;
  const lng = Number(u.searchParams.get("lng")) || 74.8417;
  if (!to) return NextResponse.json({ error: "Type where you want to go" }, { status: 400 });
  try {
    const route = await planRoute(to, { lat, lng });
    if (!route) return NextResponse.json({ error: `Couldn't find “${to}” nearby` }, { status: 404 });
    return NextResponse.json({ route });
  } catch (e) {
    return NextResponse.json({ error: `The map service didn't respond (${e instanceof Error ? e.message : "error"})` }, { status: 502 });
  }
}
