import "server-only";

/**
 * Twilio: automatic WhatsApp messages, SMS and phone calls, sent from the server so the
 * rider's phone needs no extra taps. Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
 * TWILIO_FROM (a Twilio phone number, for SMS and calls). WhatsApp uses
 * TWILIO_WHATSAPP_FROM, which defaults to Twilio's shared sandbox number.
 * Without the keys every function returns { ok: false, reason: "not-configured" }.
 */
const SID = process.env.TWILIO_ACCOUNT_SID ?? "";
const TOKEN = process.env.TWILIO_AUTH_TOKEN ?? "";
const FROM = process.env.TWILIO_FROM ?? "";
const WA_FROM = process.env.TWILIO_WHATSAPP_FROM || "whatsapp:+14155238886";
const COUNTRY = process.env.DEFAULT_COUNTRY_CODE || "+91";

export const twilioReady = !!(SID && TOKEN);
export type Sent = { ok: boolean; reason?: string };

/** "98765 43210" -> "+919876543210". Returns null if it can't be a phone number. */
export function e164(raw: string): string | null {
  const t = raw.trim();
  const digits = t.replace(/\D/g, "");
  if (t.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `${COUNTRY}${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `${COUNTRY}${digits.slice(1)}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return null;
}

async function post(path: "Messages" | "Calls", params: Record<string, string>): Promise<Sent> {
  if (!twilioReady) return { ok: false, reason: "not-configured" };
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/${path}.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
      cache: "no-store",
    });
    if (r.ok) return { ok: true };
    const j = (await r.json().catch(() => ({}))) as { code?: number; message?: string };
    return { ok: false, reason: `Twilio ${j.code ?? r.status}: ${(j.message ?? "failed").slice(0, 90)}` };
  } catch {
    return { ok: false, reason: "Twilio could not be reached" };
  }
}

export async function sendWhatsApp(to: string, body: string): Promise<Sent> {
  const n = e164(to);
  if (!n) return { ok: false, reason: "bad number" };
  return post("Messages", { To: `whatsapp:${n}`, From: WA_FROM, Body: body.slice(0, 1500) });
}

export async function sendSms(to: string, body: string): Promise<Sent> {
  const n = e164(to);
  if (!n || !FROM) return { ok: false, reason: n ? "no TWILIO_FROM number" : "bad number" };
  return post("Messages", { To: n, From: FROM, Body: body.slice(0, 600) });
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

/** Rings the number and reads the message twice. */
export async function placeCall(to: string, say: string): Promise<Sent> {
  const n = e164(to);
  if (!n || !FROM) return { ok: false, reason: n ? "no TWILIO_FROM number" : "bad number" };
  const line = xml(say.slice(0, 400));
  const twiml = `<Response><Pause length="1"/><Say voice="Polly.Aditi" language="en-IN">${line}</Say><Pause length="1"/><Say voice="Polly.Aditi" language="en-IN">I repeat. ${line}</Say></Response>`;
  return post("Calls", { To: n, From: FROM, Twiml: twiml });
}
