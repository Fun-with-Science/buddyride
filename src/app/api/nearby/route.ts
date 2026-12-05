import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";
import { nearby, NEARBY_KINDS } from "@/lib/server/places";

export const dynamic = "force-dynamic";

/** Closest places of one kind (petrol pump, hospital…) around the rider, nearest first. */
export async function GET(req: Request) {
  const blocked = limit(req, "nearby", 30);
  if (blocked) return blocked;
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind") ?? "";
  const lat = Number(u.searchParams.get("lat"));
  const lng = Number(u.searchParams.get("lng"));
  if (!NEARBY_KINDS.includes(kind)) return NextResponse.json({ error: `kind must be one of ${NEARBY_KINDS.join(", ")}` }, { status: 400 });
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return NextResponse.json({ error: "Send the rider's lat and lng" }, { status: 400 });
  try {
    return NextResponse.json({ places: await nearby(kind, { lat, lng }, 6) });
  } catch (e) {
    return NextResponse.json({ places: [], error: `Search didn't respond (${e instanceof Error ? e.message : "error"})` }, { status: 502 });
  }
}
