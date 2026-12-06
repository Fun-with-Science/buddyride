import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/server/admin";
import { limit } from "@/lib/server/ratelimit";
import { HOSPITAL_NAME } from "@/lib/profile";
import { applyAction, getHospital, listIncidents, setHospital } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const client = new Anthropic({ baseURL: "https://openrouter.ai/api", apiKey: null, authToken: process.env.OPENROUTER_API_KEY ?? "", timeout: 25_000, maxRetries: 1 });
const MODEL = process.env.COMPANION_MODEL || "anthropic/claude-haiku-5.5";

const ward = { type: "string", enum: ["er", "icu"] } as const;
const TOOLS: Anthropic.Tool[] = [
  { name: "set_free_beds", description: "Set how many beds are free right now in a ward (staff say a patient left or a bed was taken).", input_schema: { type: "object", properties: { ward, free: { type: "number" } }, required: ["ward", "free"], additionalProperties: false } },
  { name: "set_total_beds", description: "Set the total bed capacity of a ward.", input_schema: { type: "object", properties: { ward, total: { type: "number" } }, required: ["ward", "total"], additionalProperties: false } },
  { name: "dispatch_ambulance", description: "Accept an open emergency alert and send the ambulance. This also reserves a bed (ICU for serious cases, otherwise ER).", input_schema: { type: "object", properties: { incident_id: { type: "string" } }, required: ["incident_id"], additionalProperties: false } },
  { name: "pass_alert", description: "Pass an open alert to the next hospital.", input_schema: { type: "object", properties: { incident_id: { type: "string" } }, required: ["incident_id"], additionalProperties: false } },
  { name: "mark_arrived", description: "Mark that the patient has reached the hospital.", input_schema: { type: "object", properties: { incident_id: { type: "string" } }, required: ["incident_id"], additionalProperties: false } },
  { name: "set_autopilot", description: "Turn the AI autopilot on or off. On: if no staff member accepts an alert within 30 seconds and a bed is free, the ambulance is dispatched automatically.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"], additionalProperties: false } },
];

async function snapshot() {
  const list = await listIncidents();
  const h = await getHospital();
  const now = Date.now();
  const rows = list.slice(0, 30).map((i) => {
    const mins = Math.max(0, Math.round((now - new Date(i.createdAt).getTime()) / 60000));
    return `- id ${i.id}: ${i.rider.name}, age ${i.rider.age || "?"}, blood ${i.rider.bloodGroup}, ${i.severity} severity, status ${i.status}${i.bed ? `, ${i.bed.toUpperCase()} bed reserved` : ""}${i.auto ? ", dispatched by autopilot" : ""}, near ${i.place}, ${mins} min ago`;
  });
  return `Beds now: ER ${h.er.free} free of ${h.er.total}; ICU ${h.icu.free} free of ${h.icu.total}. Autopilot is ${h.auto ? "ON" : "OFF"}.
Open alerts (status sos): ${list.filter((i) => i.status === "sos").length}. Ambulances on the way: ${list.filter((i) => i.status === "enroute").length}. Patients arrived: ${list.filter((i) => i.status === "arrived").length}. Cancelled by rider: ${list.filter((i) => i.status === "cancelled").length}.
Alerts:\n${rows.join("\n") || "- none yet"}`;
}

async function run(name: string, input: Record<string, unknown>): Promise<string> {
  const id = typeof input.incident_id === "string" ? input.incident_id : "";
  const w = input.ward === "icu" ? "icu" : "er";
  switch (name) {
    case "set_free_beds": {
      const h = await setHospital({ [w]: { free: Number(input.free) } } as never);
      return `${w.toUpperCase()} now has ${h[w].free} free of ${h[w].total}.`;
    }
    case "set_total_beds": {
      const h = await setHospital({ [w]: { total: Number(input.total) } } as never);
      return `${w.toUpperCase()} capacity is ${h[w].total}, ${h[w].free} free.`;
    }
    case "dispatch_ambulance": {
      const r = await applyAction(id, { action: "accept", hospital: HOSPITAL_NAME, etaMin: 8 });
      return "error" in r ? `Could not dispatch: ${r.error}` : `Ambulance dispatched for ${r.rider.name}${r.bed ? `, ${r.bed.toUpperCase()} bed reserved` : ", but no bed was free"}.`;
    }
    case "pass_alert": {
      const r = await applyAction(id, { action: "pass", hospital: HOSPITAL_NAME });
      return "error" in r ? `Could not pass: ${r.error}` : `Passed ${r.rider.name}'s alert to the next hospital.`;
    }
    case "mark_arrived": {
      const r = await applyAction(id, { action: "arrive" });
      return "error" in r ? `Could not close: ${r.error}` : `${r.rider.name} marked as arrived.`;
    }
    case "set_autopilot": {
      const h = await setHospital({ auto: !!input.on });
      return `Autopilot is ${h.auto ? "on" : "off"}.`;
    }
  }
  return "Unknown action";
}

export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "Sign in as hospital staff" }, { status: 401 });
  const blocked = limit(req, "admin-ai", 20);
  if (blocked) return blocked;
  if (!process.env.OPENROUTER_API_KEY) return NextResponse.json({ error: "The AI key is missing" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { messages?: { role?: string; content?: string }[] } | null;
  const messages: Anthropic.MessageParam[] = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 800) }));
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length) return NextResponse.json({ error: "Ask something" }, { status: 400 });

  const system = `You are the operations assistant of the hospital's emergency desk, inside the BuddyRide emergency console. Staff talk to you by typing or by voice, usually while busy, so be brief: one to three short sentences, plain words, no markdown, no lists.
You know the live data below; answer questions about beds, alerts and patients straight from it, with exact numbers. When staff ask you to do something (dispatch an ambulance, change beds, pass an alert, turn autopilot on or off) call the tool, then say what you did. If several alerts are open and the request is unclear, ask which one by name. Never invent data. For medical questions give general first-aid style guidance only and say a doctor decides.
When asked to dispatch with "the latest" or "the new" alert, use the newest alert with status sos.

LIVE DATA
${await snapshot()}`;

  let reply = "";
  let changed = false;
  try {
    for (let n = 0; n < 4; n++) {
      const res = await client.messages.create({ model: MODEL, max_tokens: 500, output_config: { effort: "low" }, system, tools: TOOLS, messages });
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join(" ").trim();
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || !uses.length) { reply = text; break; }
      messages.push({ role: "assistant", content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const u of uses) {
        changed = true;
        results.push({ type: "tool_result", tool_use_id: u.id, content: await run(u.name, (u.input ?? {}) as Record<string, unknown>) });
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    console.error("assistant error", e);
    return NextResponse.json({ reply: "I lost the connection for a moment. Ask me again.", changed });
  }
  return NextResponse.json({ reply: reply || "Done.", changed });
}
