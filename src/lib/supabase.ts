import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Browser/app client. Uses only the publishable key: every table is locked down with
 * row-level security, so a signed-in rider can read and change only their own rows.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export const supabaseReady = !!(url && key);

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "buddyride.auth" },
    });
  }
  return client;
}

/** The rider's sign-in token, sent to our server routes so they know who is asking. */
export async function bearer(): Promise<Record<string, string>> {
  if (!supabaseReady) return {};
  const { data } = await supabase().auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}
