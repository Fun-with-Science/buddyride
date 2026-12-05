import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";
import { placeName } from "@/lib/server/places";

export const dynamic = "force-dynamic";

/** Turns the phone's GPS position into a place name for the header. */
export async function GET(req: Request) {
  const blocked = limit(req, "where", 20);
  if (blocked) return blocked;
  const u = new URL(req.url);
  const lat = Number(u.searchParams.get("lat"));
  const lng = Number(u.searchParams.get("lng"));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ error: "Send lat and lng" }, { status: 400 });
  }
  try {
    return NextResponse.json(await placeName({ lat, lng }));
  } catch (e) {
    return NextResponse.json({ error: `Place lookup failed (${e instanceof Error ? e.message : "error"})` }, { status: 502 });
  }
}
