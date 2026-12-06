import "server-only";
import { randomUUID } from "node:crypto";
import { buildTraumaSummary } from "./summary";
import type { Incident, IncidentAction, RiderProfile, VoiceCheck } from "./types";

/**
 * Crash incidents (real alerts only, no samples).
 * - Supabase table public.incidents when SUPABASE_SECRET_KEY is set (server only; riders
 *   can't read it, row-level security has no policies for them).
 * - Otherwise Redis (Upstash) when its REST URL and token are set.
 * - Otherwise memory, which is fine on a laptop and resets on restart.
 */
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SECRET_KEY;
const useSupabase = !!(SB_URL && SB_KEY);

async function sb(path: string, init?: RequestInit) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SB_KEY!, "Content-Type": "application/json", ...(init?.headers || {}) },
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Database answered ${r.status}`);
  // Writes answer "201 Created" with an empty body.
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

type Store = { incidents: Map<string, Incident> };
const g = globalThis as unknown as { __buddyrideStore?: Store };

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "buddyride:incidents";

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
    if (!g.__buddyrideStore) g.__buddyrideStore = { incidents: new Map() };
    return g.__buddyrideStore.incidents;
  }
  const raw = (await redis(["GET", KEY])) as string | null;
  if (!raw) return new Map();
  return new Map((JSON.parse(raw) as Incident[]).map((i) => [i.id, i]));
}

async function saveAll(m: Map<string, Incident>) {
  if (!REDIS_URL || !REDIS_TOKEN) return;
  const list = [...m.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
  await redis(["SET", KEY, JSON.stringify(list), "EX", 7 * 24 * 3600]);
}

async function put(i: Incident, userId?: string) {
  if (useSupabase) {
    const row: Record<string, unknown> = { id: i.id, status: i.status, data: i };
    if (userId) row.user_id = userId;
    await sb("incidents?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
    return;
  }
  const m = await load();
  m.set(i.id, i);
  await saveAll(m);
}

export async function listIncidents(): Promise<Incident[]> {
  if (useSupabase) {
    const rows = (await sb("incidents?select=data&order=created_at.desc&limit=100")) as { data: Incident }[];
    return rows.map((r) => r.data);
  }
  return [...(await load()).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getIncident(id: string): Promise<Incident | undefined> {
  if (useSupabase) {
    const rows = (await sb(`incidents?select=data&id=eq.${encodeURIComponent(id)}&limit=1`)) as { data: Incident }[];
    return rows[0]?.data;
  }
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
    // 20 random hex characters: the tracking link is unguessable (old 8-character links keep working).
    id: randomUUID().replace(/-/g, "").slice(0, 20),
    ...draft,
    ...buildTraumaSummary(draft),
    contact: contacts[0] ?? { name: "No family contact added", relation: "", phone: "" },
    lat: input.lat,
    lng: input.lng,
    place: input.place,
    distanceKm: 0,
    createdAt: now,
    status: "sos",
    passedBy: [],
    timeline: [{ at: now, label: input.voiceCheck === "help" ? "SOS sent · rider asked for help" : "SOS sent · no reply to voice check" }],
  };
  await put(incident, /^[0-9a-f-]{36}$/.test(input.rider.id) ? input.rider.id : undefined);
  return incident;
}

export async function applyAction(id: string, a: IncidentAction): Promise<Incident | { error: string }> {
  const i = await getIncident(id);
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
  await put(i);
  return i;
}
