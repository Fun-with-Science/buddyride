import "server-only";
import { e164 } from "./twilio";

/**
 * WhatsApp through Meta's official Cloud API (the same setup as the original Accidiox):
 * the approved "crash_alert" template goes to each contact with no tap on anyone's phone.
 *
 * Server variables:
 *   META_WA_PHONE_NUMBER_ID   WhatsApp > API Setup > Phone number ID
 *   META_WA_ACCESS_TOKEN      a permanent System User token (a temporary one stops after ~24 h)
 *   META_WA_TEMPLATE          optional, default "crash_alert"
 *   META_WA_LANG              optional, default "en_US"
 * Template slots, in order: {{1}} place, {{2}} Google Maps link, {{3}} time and date,
 * {{4}} nearest hospital, {{5}} nearest police station.
 */
const PHONE_ID = process.env.META_WA_PHONE_NUMBER_ID ?? "";
const TOKEN = process.env.META_WA_ACCESS_TOKEN ?? "";
const TEMPLATE = process.env.META_WA_TEMPLATE || "crash_alert";
const LANG = process.env.META_WA_LANG || "en_US";

export const metaReady = !!(PHONE_ID && TOKEN);
export type WaResult = { ok: boolean; reason?: string };

async function graph(payload: Record<string, unknown>): Promise<WaResult> {
  if (!metaReady) return { ok: false, reason: "not-configured" };
  try {
    const r = await fetch(`https://graph.facebook.com/v20.0/${PHONE_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      cache: "no-store",
    });
    if (r.ok) return { ok: true };
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string; code?: number } };
    return { ok: false, reason: `Meta ${j.error?.code ?? r.status}: ${(j.error?.message ?? "failed").slice(0, 90)}` };
  } catch {
    return { ok: false, reason: "WhatsApp could not be reached" };
  }
}

const digits = (phone: string) => e164(phone)?.slice(1) ?? null;
const one = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 200) || "Not available";

/** The approved crash-alert template (works with or without a prior chat). */
export async function sendCrashTemplate(phone: string, slots: [string, string, string, string, string]): Promise<WaResult> {
  const to = digits(phone);
  if (!to) return { ok: false, reason: "bad number" };
  return graph({
    to,
    type: "template",
    template: { name: TEMPLATE, language: { code: LANG }, components: [{ type: "body", parameters: slots.map((t) => ({ type: "text", text: one(t) })) }] },
  });
}

/** Free-form text. WhatsApp only allows this within 24 hours after the contact last messaged us. */
export async function sendWhatsAppText(phone: string, body: string): Promise<WaResult> {
  const to = digits(phone);
  if (!to) return { ok: false, reason: "bad number" };
  return graph({ to, type: "text", text: { body: body.slice(0, 1000) } });
}
