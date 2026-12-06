import "server-only";
import { sb, supabaseOn } from "@/lib/store";

/**
 * Who is calling? The app sends the rider's Supabase sign-in token. We ask Supabase if it is
 * real, so nobody can claim to be someone else. Returns the rider's id, or null.
 */
export async function verifyUser(req: Request): Promise<string | null> {
  const token = /^Bearer (.{20,})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !key) return null;
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!r.ok) return null;
    const u = (await r.json()) as { id?: unknown };
    return typeof u.id === "string" && /^[0-9a-f-]{36}$/.test(u.id) ? u.id : null;
  } catch {
    return null;
  }
}

export interface SavedContact { name: string; relation: string; phone: string }

/** The rider's emergency contacts, read from the database (never trusted from the request). */
export async function contactsOf(userId: string): Promise<SavedContact[]> {
  if (!supabaseOn) return [];
  try {
    const rows = (await sb(`contacts?select=name,relation,phone&user_id=eq.${userId}&order=position.asc&limit=5`)) as SavedContact[];
    return rows.filter((c) => c.phone);
  } catch {
    return [];
  }
}
