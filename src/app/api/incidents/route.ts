import { NextResponse } from "next/server";
import { limit } from "@/lib/server/ratelimit";
import { RIDER, FALLBACK_LOCATION } from "@/lib/profile";
import { createIncident, listIncidents } from "@/lib/store";
import type { RiderProfile, VoiceCheck } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ incidents: await listIncidents() });
}

function sanitizeRider(r: unknown): RiderProfile {
  if (!r || typeof r !== "object") return RIDER;
  const o = r as Partial<RiderProfile>;
  const t = (v: unknown, d: string, max = 60) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : d);
  const contacts = Array.isArray(o.contacts)
    ? o.contacts.slice(0, 5).map((c) => ({ name: t(c?.name, "Contact"), relation: t(c?.relation, "Contact", 30), phone: t(c?.phone, "", 20) }))
    : RIDER.contacts;
  const name = t(o.name, RIDER.name);
  return {
    id: RIDER.id,
    name,
    initials: name.split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase(),
    age: typeof o.age === "number" && o.age > 0 && o.age < 120 ? Math.round(o.age) : RIDER.age,
    bloodGroup: t(o.bloodGroup, RIDER.bloodGroup, 8),
    allergies: t(o.allergies, "None reported", 120),
    conditions: t(o.conditions, "None reported", 120),
    contacts: contacts.length ? contacts : RIDER.contacts,
  };
}

const VOICE: VoiceCheck[] = ["no_response", "safe", "help", "unavailable"];

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const voiceCheck = VOICE.includes(body.voiceCheck as VoiceCheck) ? (body.voiceCheck as VoiceCheck) : "no_response";

  const incident = await createIncident({
    rider: sanitizeRider(body.rider),
    lat: num(body.lat, FALLBACK_LOCATION.lat),
    lng: num(body.lng, FALLBACK_LOCATION.lng),
    place: typeof body.place === "string" && body.place ? body.place.slice(0, 120) : FALLBACK_LOCATION.place,
    tiltDeg: num(body.tiltDeg, 88),
    heldSeconds: num(body.heldSeconds, 10),
    voiceCheck,
  });
  return NextResponse.json({ incident }, { status: 201 });
}
