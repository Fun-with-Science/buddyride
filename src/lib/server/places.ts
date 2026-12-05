import "server-only";
import type { LatLng, NavRoute, RouteStep } from "../companion-types";

/**
 * Free, keyless map services:
 *  - Nominatim (OpenStreetMap) to find a place by name
 *  - OSRM public server for the road route and turn-by-turn steps
 *  - Open-Meteo for weather
 *  - Overpass (OpenStreetMap) for nearby petrol pumps, hospitals and so on
 * These public servers are fine for a demo; a production app needs its own or a paid plan.
 */
const UA = "Accidiox/0.2 (ForgeX 2026 prototype)";

async function getJson<T>(url: string, init?: RequestInit, timeoutMs = 9000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { "User-Agent": UA, "Accept-Language": "en", ...(init?.headers || {}) } });
    if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

export function distanceM(a: LatLng, b: LatLng) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export async function geocode(query: string, near: LatLng) {
  const d = 0.5;
  const viewbox = [near.lng - d, near.lat + d, near.lng + d, near.lat - d].join(",");
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&viewbox=${viewbox}&q=${encodeURIComponent(query)}`;
  const res = await getJson<{ lat: string; lon: string; name?: string; display_name: string }[]>(url);
  if (!res.length) return null;
  const hit = res[0];
  return {
    lat: Number(hit.lat),
    lng: Number(hit.lon),
    name: hit.name || hit.display_name.split(",")[0],
    address: hit.display_name.split(",").slice(0, 3).join(",").trim(),
  };
}

type OsrmStep = {
  distance: number;
  name: string;
  maneuver: { type: string; modifier?: string; exit?: number; location: [number, number] };
};

function stepText(s: OsrmStep): string {
  const road = s.name ? s.name : "the road";
  const m = s.maneuver;
  const mod = m.modifier ?? "";
  if (mod === "uturn" && m.type !== "arrive" && m.type !== "depart") return `Make a U-turn on ${road}`;
  switch (m.type) {
    case "depart":
      return `Start on ${road}`;
    case "arrive":
      return "You have arrived";
    case "roundabout":
    case "rotary":
      return `At the roundabout, take exit ${m.exit ?? 1}${s.name ? ` onto ${road}` : ""}`;
    case "continue":
    case "new name":
      return `Continue ${mod && mod !== "straight" ? mod : "straight"} on ${road}`;
    case "merge":
      return `Merge ${mod} onto ${road}`;
    case "fork":
      return `Keep ${mod.includes("left") ? "left" : "right"} at the fork onto ${road}`;
    case "end of road":
      return `At the end of the road, turn ${mod} onto ${road}`;
    default:
      return mod === "uturn" ? `Make a U-turn on ${road}` : `Turn ${mod || "ahead"} onto ${road}`;
  }
}

export type PlaceHit = { name: string; address: string; lat: number; lng: number; distanceM: number };

/**
 * Search-as-you-type for the Map tab. Photon (komoot, OpenStreetMap data) is built for
 * autocomplete; Nominatim's rules don't allow it. Results near the rider come first.
 */
export async function searchPlaces(query: string, near: LatLng): Promise<PlaceHit[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${near.lat}&lon=${near.lng}&limit=8&lang=en`;
  type F = { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> };
  const res = await getJson<{ features: F[] }>(url, undefined, 6000);
  const seen = new Set<string>();
  const hits: PlaceHit[] = [];
  for (const f of res.features) {
    const p = f.properties;
    const [lng, lat] = f.geometry.coordinates;
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || p.city || "";
    if (!name) continue;
    const address = [p.street && p.name ? p.street : undefined, p.district, p.city || p.county, p.state].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
    const key = `${name}|${address}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ name, address, lat, lng, distanceM: Math.round(distanceM(near, { lat, lng })) });
  }
  return hits.slice(0, 6);
}

export async function planRoute(destination: string, from: LatLng): Promise<NavRoute | null> {
  const place = await geocode(destination, from);
  if (!place) return null;
  return routeTo(place, from);
}

/** Road route from `from` to a place already picked on the map or from the suggestions. */
export async function routeTo(place: { name: string; address: string; lat: number; lng: number }, from: LatLng): Promise<NavRoute | null> {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${place.lng},${place.lat}?overview=full&geometries=geojson&steps=true`;
  const r = await getJson<{
    code: string;
    routes: { distance: number; duration: number; geometry: { coordinates: [number, number][] }; legs: { steps: OsrmStep[] }[] }[];
  }>(url);
  if (r.code !== "Ok" || !r.routes.length) return null;
  const best = r.routes[0];
  const steps: RouteStep[] = best.legs[0].steps.map((s) => ({
    text: stepText(s),
    distanceM: Math.round(s.distance),
    lat: s.maneuver.location[1],
    lng: s.maneuver.location[0],
  }));
  return {
    destination: place.name,
    address: place.address,
    to: { lat: place.lat, lng: place.lng },
    from,
    distanceM: Math.round(best.distance),
    // OSRM times are for cars; a scooter in city traffic is about the same.
    durationS: Math.round(best.duration),
    coords: best.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    steps,
  };
}

const WMO: Record<number, string> = {
  0: "clear sky", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
  80: "rain showers", 81: "heavy showers", 82: "violent showers", 95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail",
};

export async function weather(at: LatLng) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lng}&current=temperature_2m,weather_code,wind_speed_10m,precipitation&hourly=precipitation_probability&forecast_hours=3&timezone=auto`;
  const w = await getJson<{
    current: { temperature_2m: number; weather_code: number; wind_speed_10m: number; precipitation: number };
    hourly: { precipitation_probability: number[] };
  }>(url);
  const rainChance = Math.max(...(w.hourly.precipitation_probability ?? [0]));
  return {
    summary: WMO[w.current.weather_code] ?? "unknown conditions",
    temperatureC: Math.round(w.current.temperature_2m),
    windKmh: Math.round(w.current.wind_speed_10m),
    rainingNow: w.current.precipitation > 0,
    rainChanceNext3h: rainChance,
  };
}

// Category search through Nominatim, limited to a box of about 4 km around the rider.
// Nominatim reads these as categories ("fuel" finds every amenity=fuel, whatever its name).
const KINDS: Record<string, string> = {
  fuel: "fuel",
  hospital: "hospital",
  mechanic: "motorcycle repair",
  cafe: "cafe",
  atm: "atm",
  police: "police",
  pharmacy: "pharmacy",
  restaurant: "restaurant",
  toilet: "toilets",
  parking: "parking",
};
export const NEARBY_KINDS = Object.keys(KINDS);

export type Nearby = { name: string; address: string; lat: number; lng: number; distanceM: number };

/** The closest places of one kind, searching a wider box until something turns up (about 4, 10, then 25 km). */
export async function nearby(kind: string, at: LatLng, max = 5): Promise<Nearby[]> {
  const phrase = KINDS[kind];
  if (!phrase) return [];
  for (const d of [0.04, 0.1, 0.25]) {
    const viewbox = [at.lng - d, at.lat + d, at.lng + d, at.lat - d].join(",");
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=40&bounded=1&viewbox=${viewbox}&q=${encodeURIComponent(phrase)}`;
    const res = await getJson<{ lat: string; lon: string; name?: string; display_name: string }[]>(url);
    if (!res.length) continue;
    return res
      .map((p) => {
        const lat = Number(p.lat);
        const lng = Number(p.lon);
        const parts = p.display_name.split(",").map((x) => x.trim());
        const name = p.name || (kind === "fuel" ? "Petrol pump" : phrase[0].toUpperCase() + phrase.slice(1));
        const address = parts.filter((x) => x !== name).slice(0, 3).join(", ");
        return { name, address, lat, lng, distanceM: Math.round(distanceM(at, { lat, lng })) };
      })
      .sort((x, y) => x.distanceM - y.distanceM)
      .slice(0, max);
  }
  return [];
}

/** Short name of where the rider is ("Zoo Road, Guwahati"), for the header and ride history. */
export async function placeName(at: LatLng): Promise<{ short: string; area: string; city: string; state: string }> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${at.lat}&lon=${at.lng}`;
  const r = await getJson<{ address?: Record<string, string>; display_name?: string }>(url, undefined, 7000);
  const a = r.address ?? {};
  const area = a.neighbourhood || a.suburb || a.road || a.quarter || a.village || a.hamlet || "";
  const city = a.city || a.town || a.city_district || a.municipality || a.county || a.state_district || "";
  const state = a.state || "";
  const short = [area, city].filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join(", ") || city || state || (r.display_name ?? "").split(",").slice(0, 2).join(",");
  return { short, area, city, state };
}
