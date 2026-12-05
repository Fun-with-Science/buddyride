import { randomUUID } from "node:crypto";
import { buildTraumaSummary } from "./summary";
import type { Incident, IncidentAction, RiderProfile, VoiceCheck } from "./types";

/**
 * Incident store.
 * - On a laptop: kept in memory, shared by every API route, reset on restart.
 * - Hosted (Vercel): each request may run on a fresh server, so incidents are saved in
 *   Redis (Upstash, added from Vercel → Storage). Its REST URL and token arrive as env vars.
 */
type Store = { incidents: Map<string, Incident> };
const g = globalThis as unknown as { __accidioxStore?: Store };

function minutesAgo(min: number) {
  return new Date(Date.now() - min * 60_000).toISOString();
}

function seed(): Map<string, Incident> {
  const m = new Map<string, Incident>();
  const base = {
    contact: { name: "Family", relation: "Contact", phone: "" },
    lat: 12.87,
    lng: 74.85,
    tiltDeg: 88,
    heldSeconds: 10,
    passedBy: [],
    summary: "",
    prepare: [],
    severity: "medium" as const,
  };
  const priya: Incident = {
    ...base,
    id: "sample-priya",
    sample: true,
    rider: { name: "Priya Nayak", initials: "PN", age: 31, bloodGroup: "O+", allergies: "Penicillin", conditions: "None reported" },
    place: "Kadri, Mangaluru",
    distanceKm: 3.4,
    voiceCheck: "help",
    createdAt: minutesAgo(18),
    status: "enroute",
    hospital: { name: "District Hospital", etaMin: 9, acceptedAt: minutesAgo(17) },
    timeline: [{ at: minutesAgo(18), label: "SOS sent" }, { at: minutesAgo(17), label: "Accepted by District Hospital" }],
  };
  const arjun: Incident = {
    ...base,
    id: "sample-arjun",
    sample: true,
    rider: { name: "Arjun Kamath", initials: "AK", age: 27, bloodGroup: "A+", allergies: "None reported", conditions: "None reported" },
    place: "Lalbagh, Mangaluru",
    distanceKm: 1.2,
    voiceCheck: "safe",
    createdAt: minutesAgo(62),
    status: "cancelled",
    timeline: [{ at: minutesAgo(62), label: "Crash detected" }, { at: minutesAgo(62), label: "Cancelled by rider · “I’m safe”" }],
  };
  for (const i of [priya, arjun]) m.set(i.id, { ...i, ...buildTraumaSummary(i) });
  return m;
}

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "accidiox:incidents";

async function redis(cmd: (string | number)[]) {
  const r = await fetch(REDIS_URL!, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Redis answered ${r.status}`);
  return ((await r.json()) as { result: unknown }).result;
}

async function load(): Promise<Map<string, Incident>> {
  if (!REDIS_URL || !REDIS_TOKEN) {
    if (!g.__accidioxStore) g.__accidioxStore = { incidents: seed() };
    return g.__accidioxStore.incidents;
  }
  const raw = (await redis(["GET", KEY])) as string | null;
  if (!raw) return seed();
  return new Map((JSON.parse(raw) as Incident[]).map((i) => [i.id, i]));
}

async function save(m: Map<string, Incident>) {
  if (!REDIS_URL || !REDIS_TOKEN) return;
  // Keep the newest 100 and let the whole list expire after 7 days of quiet.
  const list = [...m.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
  await redis(["SET", KEY, JSON.stringify(list), "EX", 7 * 24 * 3600]);
}

export async function listIncidents(): Promise<Incident[]> {
  return [...(await load()).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getIncident(id: string): Promise<Incident | undefined> {
  return (await load()).get(id);
}

export interface NewIncidentInput {
  rider: RiderProfile;
  lat: number;
  lng: number;
  place: string;
  tiltDeg: number;
  heldSeconds: number;
  voiceCheck: VoiceCheck;
}

export async function createIncident(input: NewIncidentInput): Promise<Incident> {
  const now = new Date().toISOString();
  const { contacts, id: _riderId, ...rider } = input.rider;
  void _riderId;
  const draft = {
    rider: { name: rider.name, initials: rider.initials, age: rider.age, bloodGroup: rider.bloodGroup, allergies: rider.allergies, conditions: rider.conditions },
    tiltDeg: input.tiltDeg,
    heldSeconds: input.heldSeconds,
    voiceCheck: input.voiceCheck,
  };
  const incident: Incident = {
    id: randomUUID().slice(0, 8),
    ...draft,
    ...buildTraumaSummary(draft),
    contact: contacts[0],
    lat: input.lat,
    lng: input.lng,
    place: input.place,
    distanceKm: 2.1,
    createdAt: now,
    status: "sos",
    passedBy: [],
    timeline: [{ at: now, label: input.voiceCheck === "help" ? "SOS sent · rider asked for help" : "SOS sent · no reply to voice check" }],
  };
  const m = await load();
  m.set(incident.id, incident);
  await save(m);
  return incident;
}

export async function applyAction(id: string, a: IncidentAction): Promise<Incident | { error: string }> {
  const m = await load();
  const i = m.get(id);
  if (!i) return { error: "Incident not found" };
  const now = new Date().toISOString();

  switch (a.action) {
    case "accept":
      if (i.status !== "sos") return { error: "This alert has already been handled" };
      i.status = "enroute";
      i.hospital = { name: a.hospital, etaMin: a.etaMin, acceptedAt: now };
      i.timeline.push({ at: now, label: `Accepted by ${a.hospital}` });
      break;
    case "pass":
      if (!i.passedBy.includes(a.hospital)) i.passedBy.push(a.hospital);
      i.timeline.push({ at: now, label: `Passed on by ${a.hospital}` });
      break;
    case "arrive":
      if (i.status !== "enroute") return { error: "No ambulance is on the way for this alert" };
      i.status = "arrived";
      i.arrivedAt = now;
      i.timeline.push({ at: now, label: "Reached hospital" });
      break;
    case "cancel":
      if (i.status !== "sos") return { error: "Help is already on the way; call the hospital to cancel" };
      i.status = "cancelled";
      i.timeline.push({ at: now, label: "Cancelled by rider" });
      break;
  }
  await save(m);
  return i;
}
