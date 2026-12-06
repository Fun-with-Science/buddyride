import "server-only";
import { randomUUID } from "node:crypto";
import { buildTraumaSummary } from "./summary";
import { AUTO_DISPATCH_S, HOSPITAL_NAME } from "./profile";
import type { BedKind, HospitalState, Incident, IncidentAction, RiderProfile, VoiceCheck } from "./types";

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

export const supabaseOn = useSupabase;
export async function sb(path: string, init?: RequestInit) {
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

type Store = { incidents: Map<string, Incident>; hospital?: HospitalState };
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
  let list: Incident[];
  if (useSupabase) {
    const rows = (await sb(`incidents?select=data&id=neq.${HOSP_ID}&order=created_at.desc&limit=100`)) as { data: Incident }[];
    list = rows.map((r) => r.data);
  } else {
    list = [...(await load()).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return Promise.all(list.map(autopilot));
}

async function readIncident(id: string): Promise<Incident | undefined> {
  if (useSupabase) {
    const rows = (await sb(`incidents?select=data&id=eq.${encodeURIComponent(id)}&limit=1`)) as { data: Incident }[];
    return rows[0]?.data;
  }
  return (await load()).get(id);
}

export async function getIncident(id: string): Promise<Incident | undefined> {
  const i = await readIncident(id);
  return i ? autopilot(i) : undefined;
}

/* ------------------------------------------------------------------ beds and autopilot */

// Hospital settings live in one reserved row of the incidents table (id "_hospital"), so no extra table is needed.
const HOSP_ID = "_hospital";
const DEFAULT_HOSPITAL: HospitalState = { er: { total: 6, free: 4 }, icu: { total: 3, free: 1 }, auto: true };
const int = (v: unknown, d: number, max = 500) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : d);

export function cleanHospital(h: Partial<HospitalState> | undefined, base: HospitalState = DEFAULT_HOSPITAL): HospitalState {
  const ward = (w: Partial<{ total: number; free: number }> | undefined, b: { total: number; free: number }) => {
    const total = int(w?.total, b.total);
    return { total, free: Math.min(total, int(w?.free, b.free)) };
  };
  return { er: ward(h?.er, base.er), icu: ward(h?.icu, base.icu), auto: typeof h?.auto === "boolean" ? h.auto : base.auto };
}

export async function getHospital(): Promise<HospitalState> {
  if (useSupabase) {
    const rows = (await sb(`incidents?select=data&id=eq.${HOSP_ID}&limit=1`)) as { data: Partial<HospitalState> }[];
    return cleanHospital(rows[0]?.data);
  }
  return cleanHospital(g.__buddyrideStore?.hospital);
}

export async function setHospital(patch: Partial<HospitalState>): Promise<HospitalState> {
  const cur = await getHospital();
  const next = cleanHospital({ er: { ...cur.er, ...patch.er }, icu: { ...cur.icu, ...patch.icu }, auto: patch.auto ?? cur.auto });
  if (useSupabase) {
    await sb("incidents?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ id: HOSP_ID, status: "config", data: next }) });
  } else {
    await load();
    g.__buddyrideStore!.hospital = next;
  }
  return next;
}

/** ICU for serious cases, ER otherwise; the other ward if the first is full. null = no bed at all. */
export function pickBed(i: Pick<Incident, "severity">, h: HospitalState): BedKind | null {
  const order: BedKind[] = i.severity === "high" ? ["icu", "er"] : ["er", "icu"];
  return order.find((k) => h[k].free > 0) ?? null;
}

/** Move an alert from "sos" to "enroute" exactly once, even if two requests race. */
async function claim(id: string, next: Incident): Promise<boolean> {
  if (useSupabase) {
    const rows = (await sb(`incidents?id=eq.${encodeURIComponent(id)}&status=eq.sos`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: next.status, data: next }),
    })) as unknown[] | null;
    return Array.isArray(rows) && rows.length > 0;
  }
  const cur = await readIncident(id);
  if (!cur || cur.status !== "sos") return false;
  await put(next);
  return true;
}

async function dispatch(i: Incident, h: HospitalState, by: { hospital: string; etaMin: number; auto: boolean }): Promise<Incident | null> {
  const now = new Date().toISOString();
  const kind = pickBed(i, h);
  const bedNote = kind ? ` · ${kind === "icu" ? "ICU" : "ER"} bed reserved` : " · no bed free, prepare space";
  const next: Incident = {
    ...i,
    status: "enroute",
    hospital: { name: by.hospital, etaMin: by.etaMin, acceptedAt: now },
    ...(kind ? { bed: kind } : {}),
    ...(by.auto ? { auto: true } : {}),
    timeline: [...i.timeline, { at: now, label: `${by.auto ? "AI autopilot dispatched an ambulance" : `Accepted by ${by.hospital}`}${bedNote}` }],
  };
  if (!(await claim(i.id, next))) return null;
  if (kind) await setHospital({ [kind]: { ...h[kind], free: h[kind].free - 1 } });
  return next;
}

const inflight = new Map<string, Promise<Incident>>();

/** If nobody accepted an alert within AUTO_DISPATCH_S, the autopilot sends the ambulance when a bed is free. */
async function autopilot(i: Incident): Promise<Incident> {
  if (i.status !== "sos" || Date.now() - new Date(i.createdAt).getTime() < AUTO_DISPATCH_S * 1000) return i;
  const running = inflight.get(i.id);
  if (running) return running;
  const job = (async () => {
    try {
      const h = await getHospital();
      if (!h.auto) return i;
      if (!pickBed(i, h)) {
        if (!i.timeline.some((t) => t.label.startsWith("Autopilot: no bed"))) {
          i.timeline.push({ at: new Date().toISOString(), label: "Autopilot: no bed free, hospital staff needed" });
          await put(i);
        }
        return i;
      }
      return (await dispatch(i, h, { hospital: HOSPITAL_NAME, etaMin: 8, auto: true })) ?? (await readIncident(i.id)) ?? i;
    } catch {
      return i;
    } finally {
      inflight.delete(i.id);
    }
  })();
  inflight.set(i.id, job);
  return job;
}

/** Add a line to an alert's timeline (used for "family alerted" messages). */
export async function addTimeline(id: string, label: string) {
  const i = await readIncident(id);
  if (!i) return;
  i.timeline.push({ at: new Date().toISOString(), label });
  await put(i);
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
    case "accept": {
      if (i.status !== "sos") return { error: "This alert has already been handled" };
      const done = await dispatch(i, await getHospital(), { hospital: a.hospital, etaMin: a.etaMin, auto: false });
      return done ?? { error: "This alert has already been handled" };
    }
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
