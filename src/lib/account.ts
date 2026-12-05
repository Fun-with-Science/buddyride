import { supabase } from "./supabase";
import { isVoice } from "./voices";
import type { EmergencyContact, RiderProfile } from "./types";

/** What a rider keeps in their account (Supabase tables profiles + contacts). */
export type Account = {
  profile: RiderProfile;
  callMe: string;
  phone: string;
  companionName: string;
  voice: string;
  onboarded: boolean;
};

export type RideRow = { id: string; started_at: string; ended_at: string | null; duration_s: number | null; distance_m: number | null; start_place: string | null; end_place: string | null; incidents: number };

const initials = (name: string) => name.trim().split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase();

export async function loadAccount(userId: string, email: string): Promise<Account> {
  const db = supabase();
  const [p, c] = await Promise.all([
    db.from("profiles").select("*").eq("id", userId).maybeSingle(),
    db.from("contacts").select("name, relation, phone, position").eq("user_id", userId).order("position"),
  ]);
  if (p.error) throw p.error;
  const row = p.data ?? { name: "", call_me: "", phone: "", age: null, blood_group: null, allergies: "", conditions: "", companion_name: "Ridey", voice: "krishna", onboarded: false };
  const name = row.name || email.split("@")[0];
  return {
    profile: {
      id: userId,
      name,
      initials: initials(name),
      age: row.age ?? 0,
      bloodGroup: row.blood_group ?? "Unknown",
      allergies: row.allergies ?? "",
      conditions: row.conditions ?? "",
      contacts: (c.data ?? []).map(({ name, relation, phone }) => ({ name, relation, phone })),
    },
    callMe: row.call_me || name.split(" ")[0],
    phone: row.phone ?? "",
    companionName: row.companion_name || "Ridey",
    voice: isVoice(row.voice ?? "") ? row.voice : "krishna",
    onboarded: !!row.onboarded,
  };
}

export async function saveProfile(userId: string, a: Partial<Omit<Account, "profile">> & { profile?: Partial<RiderProfile> }) {
  const p = a.profile ?? {};
  const patch: Record<string, unknown> = { id: userId };
  if (p.name !== undefined) patch.name = p.name.slice(0, 80);
  if (p.age !== undefined) patch.age = p.age > 0 ? Math.round(p.age) : null;
  if (p.bloodGroup !== undefined) patch.blood_group = p.bloodGroup || "Unknown";
  if (p.allergies !== undefined) patch.allergies = p.allergies.slice(0, 200);
  if (p.conditions !== undefined) patch.conditions = p.conditions.slice(0, 200);
  if (a.callMe !== undefined) patch.call_me = a.callMe.slice(0, 40);
  if (a.phone !== undefined) patch.phone = a.phone.slice(0, 20);
  if (a.companionName !== undefined) patch.companion_name = a.companionName.slice(0, 24) || "Ridey";
  if (a.voice !== undefined) patch.voice = a.voice;
  if (a.onboarded !== undefined) patch.onboarded = a.onboarded;
  const { error } = await supabase().from("profiles").upsert(patch);
  if (error) throw error;
}

/** Replaces the rider's emergency contacts with this list (keeps their order). */
export async function saveContacts(userId: string, contacts: EmergencyContact[]) {
  const db = supabase();
  const clean = contacts
    .map((c) => ({ name: c.name.trim().slice(0, 80), relation: c.relation.trim().slice(0, 40), phone: c.phone.replace(/[^\d+ ]/g, "").slice(0, 20) }))
    .filter((c) => c.name);
  const del = await db.from("contacts").delete().eq("user_id", userId);
  if (del.error) throw del.error;
  if (!clean.length) return;
  const ins = await db.from("contacts").insert(clean.map((c, i) => ({ ...c, user_id: userId, position: i })));
  if (ins.error) throw ins.error;
}

export async function addRide(userId: string, r: { startedAt: number; endedAt: number; distanceM: number; startPlace: string; endPlace: string; incidents: number }) {
  const { error } = await supabase().from("rides").insert({
    user_id: userId,
    started_at: new Date(r.startedAt).toISOString(),
    ended_at: new Date(r.endedAt).toISOString(),
    duration_s: Math.max(0, Math.round((r.endedAt - r.startedAt) / 1000)),
    distance_m: Math.max(0, Math.round(r.distanceM)),
    start_place: r.startPlace.slice(0, 120) || null,
    end_place: r.endPlace.slice(0, 120) || null,
    incidents: r.incidents,
  });
  if (error) throw error;
}

export async function listRides(userId: string): Promise<RideRow[]> {
  const { data, error } = await supabase().from("rides").select("id, started_at, ended_at, duration_s, distance_m, start_place, end_place, incidents").eq("user_id", userId).order("started_at", { ascending: false }).limit(50);
  if (error) throw error;
  return data ?? [];
}
