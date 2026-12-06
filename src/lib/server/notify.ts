import "server-only";
import { addTimeline } from "@/lib/store";
import type { SavedContact } from "./auth";
import { placeCall, sendSms, sendWhatsApp, twilioReady } from "./twilio";

/**
 * After a crash alert: WhatsApp + SMS to every saved contact, and a phone call to the first one.
 * Runs on the server, with no tap needed on the rider's phone. The result is written to the
 * alert's timeline so the hospital and the family can see what happened.
 */
export async function notifyFamily(opts: { id: string; name: string; place: string; lat: number; lng: number; origin: string; contacts: SavedContact[] }) {
  if (!opts.contacts.length) return;
  if (!twilioReady) {
    await addTimeline(opts.id, "Family alert by phone: Twilio not set up, the rider's phone sends the SMS");
    return;
  }
  const map = `https://maps.google.com/?q=${opts.lat.toFixed(5)},${opts.lng.toFixed(5)}`;
  const track = `${opts.origin}/track?id=${opts.id}`;
  const text = `BuddyRide SOS: ${opts.name} may have crashed near ${opts.place}. Location: ${map} Live tracking: ${track} Please call them now.`;
  const spoken = `Emergency alert from BuddyRide. ${opts.name} may have crashed near ${opts.place}. Please check your messages for the location, and call them now.`;

  const tasks: Promise<{ kind: string; ok: boolean; reason?: string }>[] = [];
  opts.contacts.forEach((c, n) => {
    tasks.push(sendWhatsApp(c.phone, text).then((r) => ({ kind: "WhatsApp", ...r })));
    tasks.push(sendSms(c.phone, text).then((r) => ({ kind: "SMS", ...r })));
    if (n === 0) tasks.push(placeCall(c.phone, spoken).then((r) => ({ kind: "call", ...r })));
  });
  const done = await Promise.all(tasks);
  const count = (k: string) => done.filter((d) => d.kind === k && d.ok).length;
  const failed = done.find((d) => !d.ok);
  const parts = [count("WhatsApp") && `${count("WhatsApp")} WhatsApp`, count("SMS") && `${count("SMS")} SMS`, count("call") && "1 call"].filter(Boolean);
  await addTimeline(opts.id, parts.length ? `Family alerted automatically: ${parts.join(", ")}` : `Family alert could not be sent${failed?.reason ? ` (${failed.reason})` : ""}`);
}
