import { after, NextResponse } from "next/server";
import { isAdmin } from "@/lib/server/admin";
import { contactsOf, verifyUser } from "@/lib/server/auth";
import { notifyFamily } from "@/lib/server/notify";
import { limit } from "@/lib/server/ratelimit";
import { AUTO_DISPATCH_S } from "@/lib/profile";
import { createIncident, getHospital, getIncident, listIncidents } from "@/lib/store";
import type { RiderProfile, VoiceCheck } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The full list holds every rider's name, blood group and GPS position: hospital staff only. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "Sign in as hospital staff to see alerts" }, { status: 401 });
  // Beds are read after the list, because listing can trigger the autopilot, which uses a bed.
  const incidents = await listIncidents();
  const hospital = await getHospital();
  return NextResponse.json({ incidents, hospital });
}

function sanitizeRider(r: unknown): RiderProfile {
  const o = (r && typeof r === "object" ? r : {}) as Partial<RiderProfile>;
  const t = (v: unknown, d: string, max = 60) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : d);
  const contacts = Array.isArray(o.contacts)
    ? o.contacts.slice(0, 5).map((c) => ({ name: t(c?.name, "Contact"), relation: t(c?.relation, "", 30), phone: t(c?.phone, "", 20) }))
    : [];
  const name = t(o.name, "Rider");
  return {
    id: t(o.id, "", 64),
    name,
    initials: name.split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase(),
    age: typeof o.age === "number" && o.age > 0 && o.age < 120 ? Math.round(o.age) : 0,
    bloodGroup: t(o.bloodGroup, "Unknown", 8),
    allergies: t(o.allergies, "Not shared", 120),
    conditions: t(o.conditions, "Not shared", 120),
    contacts,
  };
}

const VOICE: VoiceCheck[] = ["no_response", "safe", "help", "unavailable"];

export async function POST(req: Request) {
  // A real rider sends one alert; this stops a script from flooding the hospital screen.
  const blocked = limit(req, "incident-create", 6);
  if (blocked) return blocked;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  // A crash alert without a real position is useless to a hospital; the app always sends one.
  if (typeof body.lat !== "number" || typeof body.lng !== "number") {
    return NextResponse.json({ error: "No location: turn on location so help can find you" }, { status: 400 });
  }
  const voiceCheck = VOICE.includes(body.voiceCheck as VoiceCheck) ? (body.voiceCheck as VoiceCheck) : "no_response";

  // A signed-in rider is checked with Supabase; their id and saved contacts come from the database, not from the request.
  const uid = await verifyUser(req);
  const rider = { ...sanitizeRider(body.rider), id: uid ?? "" };

  const incident = await createIncident({
    rider,
    lat: num(body.lat, 0),
    lng: num(body.lng, 0),
    place: typeof body.place === "string" && body.place ? body.place.slice(0, 120) : "Location shared by GPS",
    tiltDeg: num(body.tiltDeg, 88),
    heldSeconds: num(body.heldSeconds, 10),
    voiceCheck,
  });

  // After the response: alert the family automatically, then let the autopilot step in if no staff member answers.
  after(async () => {
    if (uid) {
      const contacts = await contactsOf(uid);
      await notifyFamily({ id: incident.id, name: incident.rider.name, place: incident.place, lat: incident.lat, lng: incident.lng, origin: new URL(req.url).origin, contacts });
    }
    await new Promise((r) => setTimeout(r, (AUTO_DISPATCH_S + 2) * 1000));
    await getIncident(incident.id);
  });
  return NextResponse.json({ incident }, { status: 201 });
}
