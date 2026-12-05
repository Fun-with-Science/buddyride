import { limit } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

const VOICES = new Set(["shubh", "aditya", "ritu", "priya", "kavya", "rahul", "neha", "rohan", "simran", "dev", "ishita", "kabir", "tanya", "varun"]);

/** Speaks text with Hey Koala (Sarvam bulbul v3, Indian English). Returns MP3. */
export async function POST(req: Request) {
  const blocked = limit(req, "tts", 20);
  if (blocked) return blocked;
  const key = process.env.HEYKOALA_API_KEY;
  if (!key) return Response.json({ error: "HEYKOALA_API_KEY is missing" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { text?: string; voice?: string };
  const text = String(body.text ?? "").trim().slice(0, 600);
  if (!text) return Response.json({ error: "No text" }, { status: 400 });
  const voice = VOICES.has(String(body.voice)) ? String(body.voice) : "shubh";

  const r = await fetch("https://worker.heykoala.ai/tts", {
    method: "POST",
    headers: { "X-API-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "sarvam", model: "bulbul:v3", voice, text, language: "en-IN" }),
  }).catch(() => null);

  if (!r || !r.ok) return Response.json({ error: `Voice service failed${r ? ` (${r.status})` : ""}` }, { status: 502 });
  return new Response(r.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}
