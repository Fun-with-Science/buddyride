import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";
import { planRoute, routeTo } from "@/lib/server/places";

export const dynamic = "force-dynamic";

/**
 * Road route for the Map tab. Either a place name (`to`, looked up near the start), or an
 * exact place picked from the suggestions (`toLat`, `toLng`, `toName`). The start is the
 * rider's position or a pickup point (`lat`, `lng`).
 */
export async function GET(req: Request) {
  const blocked = limit(req, "navigate", 20);
  if (blocked) return blocked;
  const u = new URL(req.url);
  const num = (k: string) => {
    const v = Number(u.searchParams.get(k));
    return Number.isFinite(v) && v !== 0 ? v : null;
  };
  const from = { lat: num("lat") ?? 12.8862, lng: num("lng") ?? 74.8417 };
  const to = (u.searchParams.get("to") ?? "").trim().slice(0, 120);
  const toLat = num("toLat");
  const toLng = num("toLng");
  try {
    if (toLat != null && toLng != null) {
      const name = (u.searchParams.get("toName") ?? "Destination").slice(0, 80);
      const address = (u.searchParams.get("toAddress") ?? "").slice(0, 160);
      const route = await routeTo({ name, address, lat: toLat, lng: toLng }, from);
      if (!route) return NextResponse.json({ error: "No road route to that place" }, { status: 404 });
      return NextResponse.json({ route });
    }
    if (!to) return NextResponse.json({ error: "Type where you want to go" }, { status: 400 });
    const route = await planRoute(to, from);
    if (!route) return NextResponse.json({ error: `Couldn't find “${to}” nearby` }, { status: 404 });
    return NextResponse.json({ route });
  } catch (e) {
    return NextResponse.json({ error: `The map service didn't respond (${e instanceof Error ? e.message : "error"})` }, { status: 502 });
  }
}
