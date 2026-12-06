import { NextResponse } from "next/server";
import { contactsOf, verifyUser } from "@/lib/server/auth";
import { limit } from "@/lib/server/ratelimit";
import { e164, sendSms, twilioReady } from "@/lib/server/twilio";
import { metaReady, sendWhatsAppText } from "@/lib/server/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Sends a WhatsApp message (Meta Cloud API) or SMS (Twilio) for the signed-in rider, automatically, to one of
 * their OWN saved contacts only. Without that rule this would be a free text-anyone service.
 */
export async function POST(req: Request) {
  const blocked = limit(req, "notify", 10);
  if (blocked) return blocked;
  const uid = await verifyUser(req);
  if (!uid) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { phone?: unknown; text?: unknown; via?: unknown } | null;
  if (b?.via === "sms" ? !twilioReady : !metaReady) return NextResponse.json({ error: "not-configured" }, { status: 503 });
  const phone = typeof b?.phone === "string" ? e164(b.phone) : null;
  const text = typeof b?.text === "string" ? b.text.trim().slice(0, 500) : "";
  if (!phone || !text) return NextResponse.json({ error: "Send a phone number and a message" }, { status: 400 });
  const mine = (await contactsOf(uid)).some((c) => e164(c.phone) === phone);
  if (!mine) return NextResponse.json({ error: "That number is not one of your saved contacts" }, { status: 403 });
  // WhatsApp free text only reaches contacts who messaged our number in the last 24 h; otherwise the app opens WhatsApp itself.
  const r = b?.via === "sms" ? await sendSms(phone, text) : await sendWhatsAppText(phone, text);
  return r.ok ? NextResponse.json({ sent: true }) : NextResponse.json({ error: r.reason ?? "Could not send" }, { status: 502 });
}
