import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";
import { searchPlaces } from "@/lib/server/places";

export const dynamic = "force-dynamic";

/** Suggestions while typing in the Map tab's pickup and destination boxes. */
export async function GET(req: Request) {
  const blocked = limit(req, "places", 60);
  if (blocked) return blocked;
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") ?? "").trim().slice(0, 80);
  const lat = Number(u.searchParams.get("lat")) || 12.8862;
  const lng = Number(u.searchParams.get("lng")) || 74.8417;
  if (q.length < 2) return NextResponse.json({ places: [] });
  try {
    return NextResponse.json({ places: await searchPlaces(q, { lat, lng }) });
  } catch (e) {
    return NextResponse.json({ places: [], error: `Search didn't respond (${e instanceof Error ? e.message : "error"})` }, { status: 502 });
  }
}
