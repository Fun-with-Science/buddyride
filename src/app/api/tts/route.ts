import { limit } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

/**
 * Voices, through Hey Koala. The default set is Cartesia Sonic 3, which sounds like a real
 * person talking (breaths, natural pacing, Indian accents). The older Sarvam voices still
 * work for riders who picked them before.
 */
type Voice = { provider: "cartesia" | "sarvam"; model: string; voice: string; language: string };
const CARTESIA: Record<string, string> = {
  aarav: "ac7ee4fa-25db-420d-bfff-f590d740aeb2", // calm Indian male
  kabir: "7f423809-0011-4658-ba48-a411f5e516ba", // deep Indian male
  dev: "e00d0e4c-a5c8-443f-a8a3-473eb9a62355", // friendly, upbeat male
  ananya: "3b554273-4299-48b9-9aaf-eefd438e3941", // warm Indian female
  meera: "95d51f79-c397-46f9-b49a-23763d3eaa2d", // casual Hinglish female
  tara: "ff1bb1a9-c582-4570-9670-5f46169d0fc8", // clear, friendly Indian female
};
const SARVAM = new Set(["shubh", "aditya", "ritu", "priya", "kavya", "rahul", "neha", "rohan", "simran", "ishita", "tanya", "varun"]);

function pick(id: string): Voice {
  if (CARTESIA[id]) return { provider: "cartesia", model: "sonic-3", voice: CARTESIA[id], language: "en" };
  if (SARVAM.has(id)) return { provider: "sarvam", model: "bulbul:v3", voice: id, language: "en-IN" };
  return { provider: "cartesia", model: "sonic-3", voice: CARTESIA.aarav, language: "en" };
}

/** GET ?voice=&text= lets an <audio> element start playing while the voice is still arriving. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  return speak(req, u.searchParams.get("text") ?? "", u.searchParams.get("voice") ?? "");
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { text?: string; voice?: string };
  return speak(req, String(body.text ?? ""), String(body.voice ?? ""));
}

async function speak(req: Request, raw: string, voiceId: string) {
  const blocked = limit(req, "tts", 30);
  if (blocked) return blocked;
  const key = process.env.HEYKOALA_API_KEY;
  if (!key) return Response.json({ error: "HEYKOALA_API_KEY is missing" }, { status: 503 });
  const text = raw.trim().slice(0, 600);
  if (!text) return Response.json({ error: "No text" }, { status: 400 });
  const v = pick(voiceId);

  const call = (x: Voice) =>
    fetch("https://worker.heykoala.ai/tts", {
      method: "POST",
      headers: { "X-API-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ ...x, text }),
    }).catch(() => null);

  let r = await call(v);
  // If the natural voice service hiccups, answer with the backup voice instead of silence.
  if ((!r || !r.ok) && v.provider === "cartesia") r = await call({ provider: "sarvam", model: "bulbul:v3", voice: "shubh", language: "en-IN" });
  if (!r || !r.ok) return Response.json({ error: `Voice service failed${r ? ` (${r.status})` : ""}` }, { status: 502 });
  return new Response(r.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}
