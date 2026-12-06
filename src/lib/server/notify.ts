import "server-only";
import { addTimeline } from "@/lib/store";
import type { SavedContact } from "./auth";
import { nearby } from "./places";
import { placeCall, sendSms, twilioReady } from "./twilio";
import { metaReady, sendCrashTemplate } from "./whatsapp";

/**
 * After a crash alert, with no tap on anyone's phone:
 *  - WhatsApp (Meta's approved "crash_alert" template) to every saved contact,
 *  - SMS to every contact and a phone call to the first one (Twilio).
 * The result is written to the alert's timeline so the hospital and the family can see it.
 */
export async function notifyFamily(opts: { id: string; name: string; place: string; lat: number; lng: number; origin: string; contacts: SavedContact[] }) {
  if (!opts.contacts.length) return;
  if (!metaReady && !twilioReady) {
    await addTimeline(opts.id, "Automatic family alert is not set up; the rider's phone sends the SMS");
    return;
  }
  const map = `https://maps.google.com/?q=${opts.lat.toFixed(5)},${opts.lng.toFixed(5)}`;
  const track = `${opts.origin}/track?id=${opts.id}`;
  const text = `BuddyRide SOS: ${opts.name} may have crashed near ${opts.place}. Location: ${map} Live tracking: ${track} Please call them now.`;
  const spoken = `Emergency alert from BuddyRide. ${opts.name} may have crashed near ${opts.place}. Please check your messages for the location, and call them now.`;

  // The WhatsApp template also names the closest hospital and police station.
  const at = { lat: opts.lat, lng: opts.lng };
  const [hospital, police] = metaReady
    ? await Promise.all([nearby("hospital", at, 1).catch(() => []), nearby("police", at, 1).catch(() => [])])
    : [[], []];
  const when = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false, day: "2-digit", month: "short", year: "numeric" });
  const slots: [string, string, string, string, string] = [`${opts.name}, ${opts.place}`, map, `${when} IST`, hospital[0]?.name ?? "Not found nearby", police[0]?.name ?? "Not found nearby"];

  const tasks: Promise<{ kind: string; ok: boolean; reason?: string }>[] = [];
  opts.contacts.forEach((c, n) => {
    tasks.push(sendCrashTemplate(c.phone, slots).then((r) => ({ kind: "WhatsApp", ...r })));
    tasks.push(sendSms(c.phone, text).then((r) => ({ kind: "SMS", ...r })));
    if (n === 0) tasks.push(placeCall(c.phone, spoken).then((r) => ({ kind: "call", ...r })));
  });
  const done = await Promise.all(tasks);
  const count = (k: string) => done.filter((d) => d.kind === k && d.ok).length;
  const failed = done.filter((d) => !d.ok && d.reason !== "not-configured" && !/TWILIO_FROM/.test(d.reason ?? ""));
  const parts = [count("WhatsApp") && `${count("WhatsApp")} WhatsApp`, count("SMS") && `${count("SMS")} SMS`, count("call") && "1 call"].filter(Boolean);
  await addTimeline(opts.id, parts.length ? `Family alerted automatically: ${parts.join(", ")}` : `Family alert could not be sent${failed[0]?.reason ? ` (${failed[0].reason})` : ""}`);
}
