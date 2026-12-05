import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { nearby, NEARBY_KINDS, planRoute, routeTo, weather } from "@/lib/server/places";
import { limit } from "@/lib/server/ratelimit";
import type { ChatTurn, CompanionAction, CompanionContext, CompanionReply } from "@/lib/companion-types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Claude via OpenRouter's Anthropic-compatible endpoint (routes to AWS Bedrock).
const client = new Anthropic({
  baseURL: "https://openrouter.ai/api",
  apiKey: null,
  authToken: process.env.OPENROUTER_API_KEY ?? "",
  timeout: 25_000,
  maxRetries: 1,
});
const MODEL = process.env.COMPANION_MODEL || "anthropic/claude-haiku-5.5";

const TOOLS: Anthropic.Tool[] = [
  {
    name: "start_navigation",
    description: "Start turn-by-turn navigation in the app to a named place ('take me to Kamakhya temple'). If you already have the place's lat/lng from find_nearby, pass them so the route goes to exactly that place. For 'the nearest X' use navigate_to_nearest instead.",
    input_schema: { type: "object", properties: { destination: { type: "string", description: "Place name as the rider said it, with the city if they gave one" }, lat: { type: "number" }, lng: { type: "number" } }, required: ["destination"], additionalProperties: false },
  },
  { name: "stop_navigation", description: "End the current navigation.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "play_music",
    description: "Play a song, artist, album or mood. Leave app out unless the rider names Spotify or YouTube; the app then uses Spotify when connected, else its built-in player (30-second previews with full controls).",
    input_schema: { type: "object", properties: { query: { type: "string" }, app: { type: "string", enum: ["spotify", "youtube"], description: "Only when the rider names the app" } }, required: ["query"], additionalProperties: false },
  },
  {
    name: "media_control",
    description: "Pause, resume, skip, go back in or stop the music that is playing.",
    input_schema: { type: "object", properties: { command: { type: "string", enum: ["pause", "resume", "next", "previous", "stop"] } }, required: ["command"], additionalProperties: false },
  },
  {
    name: "call_contact",
    description: "Phone one of the rider's saved contacts. name can be a name or a relation like 'mom'.",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
  },
  {
    name: "send_message",
    description: "Message a saved contact. Default is an SMS sent straight from the phone inside the app (no app switch). Use via \"whatsapp\" only if the rider asks for WhatsApp; that opens WhatsApp with the message ready. Set share_location true to add the rider's live location.",
    input_schema: { type: "object", properties: { name: { type: "string" }, text: { type: "string" }, share_location: { type: "boolean" }, via: { type: "string", enum: ["sms", "whatsapp"] } }, required: ["name", "text"], additionalProperties: false },
  },
  { name: "get_weather", description: "Current weather and rain chance for the next 3 hours where the rider is.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  {
    name: "navigate_to_nearest",
    description: "Find the closest place of a kind to the rider's live location and start navigation there in one step. Use for 'nearest petrol pump', 'take me to a hospital', 'I need fuel', 'find a mechanic and take me there'. fuel = petrol pump / petrol station / gas.",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: NEARBY_KINDS } }, required: ["kind"], additionalProperties: false },
  },
  {
    name: "find_nearby",
    description: "List the closest places of one kind (name, distance, lat/lng) without navigating, when the rider wants options.",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: NEARBY_KINDS } }, required: ["kind"], additionalProperties: false },
  },
  {
    name: "trigger_sos",
    description: "Start the emergency alert. Use immediately if the rider says they crashed, are hurt, dizzy, or need an ambulance.",
    input_schema: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"], additionalProperties: false },
  },
  {
    name: "open_screen",
    description: "Open a screen of the app.",
    input_schema: { type: "object", properties: { screen: { type: "string", enum: ["settings", "notifications", "family", "account", "map", "rides", "home"] } }, required: ["screen"], additionalProperties: false },
  },
];

function systemPrompt(c: CompanionContext) {
  return `You are ${c.companionName}, the voice companion inside BuddyRide, a safety app for two-wheeler riders in India. The rider hears you through a helmet earpiece.

How you speak (this is a voice call, not a chat):
- Sound like a real friend riding along, not an assistant. Use contractions and everyday words, the way people actually talk on a call. Indian English is natural here; an occasional "okay", "haan", "alright" or "achha" is fine, never forced.
- Keep it short: usually one sentence, at most two, under 30 words. Say the useful thing first. No lists, markdown, emoji, or reading out addresses in full.
- Vary your phrasing; never sound like a confirmation screen ("Navigation started to…"). Say it the way a person would: "Okay, nearest pump's Indian Oil, about three kilometres. Take the next left."
- Use the rider's name ("${c.callMe}") only now and then, not in every reply. Numbers and distances as spoken words ("three kilometres", "ten minutes").
- Never say you're an AI or mention tools, JSON, or the app's internals.

What you do:
- Do what the rider asks right away with your tools; don't ask permission for obvious things. "Nearest petrol pump", "I need fuel", "take me to a hospital" mean navigate_to_nearest straight away. Navigation always starts from the rider's live location.
- Only say something worked if the tool result says so. If it failed, say so simply and offer one next step.
- Safety first. Never ask the rider to look at or type on the phone while riding. If they say they crashed, are hurt, dizzy or need help, call trigger_sos at once.
- The rider's words come from phone speech recognition and can be misheard (Indian accent, Hinglish, wind and engine noise). Work out the most likely meaning from context and act on it; e.g. "nearest pet roll pump" means petrol pump, "call mama" may mean the contact Mom. Only ask a short question if two very different actions are equally likely.
- Messages: send them with send_message (an SMS from inside the app) unless the rider says WhatsApp.

Messages that start with [event] come from the app, not the rider:
- ride_started: greet them in one line and ask how they're feeling today.
- check_in: ask if they're doing okay or need anything; suggest a short break if they've ridden over 60 minutes.
- ride_ended: a one-line wrap-up.

App state right now (JSON): ${JSON.stringify(c)}`;
}

function findContact(c: CompanionContext, name: string) {
  const n = name.toLowerCase().trim();
  const alias: Record<string, string[]> = { mother: ["mom", "mum", "mummy", "maa", "amma", "mother"], father: ["dad", "papa", "father", "appa"] };
  return (
    c.contacts.find((x) => x.name.toLowerCase().includes(n) || n.includes(x.name.toLowerCase().split(" ")[0])) ??
    c.contacts.find((x) => x.relation.toLowerCase() === n || (alias[x.relation.toLowerCase()] ?? []).some((a) => n.includes(a)))
  );
}

type ToolOutcome = { text: string; error?: boolean };

async function runTool(name: string, input: Record<string, unknown>, c: CompanionContext, actions: CompanionAction[]): Promise<ToolOutcome> {
  const here = c.location;
  const needsPlace = ["start_navigation", "navigate_to_nearest", "find_nearby", "get_weather"].includes(name);
  if (needsPlace && !here) return { text: "The phone hasn't shared the rider's location yet (location is off or GPS has no fix). Ask them to turn on location.", error: true };
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  try {
    switch (name) {
      case "start_navigation": {
        const dest = str("destination");
        if (!dest) return { text: "No destination given.", error: true };
        const lat = typeof input.lat === "number" ? input.lat : null;
        const lng = typeof input.lng === "number" ? input.lng : null;
        const route = lat != null && lng != null ? await routeTo({ name: dest, address: "", lat, lng }, here!) : await planRoute(dest, here!);
        if (!route) return { text: `Could not find "${dest}" near the rider.`, error: true };
        actions.push({ type: "navigate", route });
        return { text: `Navigation started to ${route.destination} (${route.address}). ${(route.distanceM / 1000).toFixed(1)} km, about ${Math.round(route.durationS / 60)} minutes. First: ${route.steps[0]?.text}.` };
      }
      case "stop_navigation":
        actions.push({ type: "stop_navigation" });
        return { text: "Navigation ended." };
      case "play_music": {
        const query = str("query");
        const asked = str("app");
        if (asked === "youtube" && c.connectors.youtube) {
          actions.push({ type: "play_music", query, app: "youtube" });
          return { text: `Opened "${query}" in YouTube Music. The app cannot control playback there.` };
        }
        if (c.connectors.spotify) {
          actions.push({ type: "play_music", query, app: "spotify" });
          return { text: `Asked Spotify to play "${query}".` };
        }
        actions.push({ type: "play_music", query, app: "player" });
        return { text: `Playing a preview of "${query}" in the built-in player${asked === "spotify" ? " because Spotify is not connected" : ""}. Controls are in the island at the top.` };
      }
      case "media_control": {
        const command = str("command") as "pause" | "resume" | "next" | "previous" | "stop";
        if (!c.nowPlaying) return { text: "Nothing is playing right now.", error: true };
        actions.push({ type: "media", command });
        return { text: `Sent ${command}.` };
      }
      case "call_contact": {
        if (!c.connectors.phone) return { text: "Phone calls are turned off in Settings.", error: true };
        const who = findContact(c, str("name"));
        if (!who) return { text: `No saved contact matches "${str("name")}". Saved: ${c.contacts.map((x) => `${x.name} (${x.relation})`).join(", ")}.`, error: true };
        if (!who.phone) return { text: `${who.name} has no phone number saved. The rider can add it in Account.`, error: true };
        actions.push({ type: "call", name: who.name, phone: who.phone });
        return { text: `Calling ${who.name}.` };
      }
      case "send_message": {
        const who = findContact(c, str("name"));
        if (!who) return { text: `No saved contact matches "${str("name")}". Saved: ${c.contacts.map((x) => `${x.name} (${x.relation})`).join(", ") || "none"}.`, error: true };
        if (!who.phone) return { text: `${who.name} has no phone number saved. Ask the rider to add it in Account.`, error: true };
        let text = str("text");
        if (input.share_location && here) text += ` My location: https://maps.google.com/?q=${here.lat.toFixed(5)},${here.lng.toFixed(5)}`;
        if (str("via") === "whatsapp") {
          if (!c.connectors.whatsapp) return { text: "WhatsApp is turned off in Settings.", error: true };
          actions.push({ type: "whatsapp", name: who.name, phone: who.phone, text });
          return { text: `WhatsApp opened with the message to ${who.name}; the rider taps send.` };
        }
        actions.push({ type: "sms", name: who.name, phone: who.phone, text });
        return { text: `SMS sent to ${who.name} from the phone.` };
      }
      case "get_weather": {
        if (!c.connectors.weather) return { text: "Weather is turned off in Settings.", error: true };
        const w = await weather(here!);
        return { text: JSON.stringify(w) };
      }
      case "navigate_to_nearest": {
        const kind = str("kind");
        const list = await nearby(kind, here!, 3);
        if (!list.length) return { text: `No ${kind} found within 25 km of the rider.`, error: true };
        const best = list[0];
        const route = await routeTo({ name: best.name, address: best.address, lat: best.lat, lng: best.lng }, here!);
        if (!route) return { text: `Found ${best.name} but no road route to it.`, error: true };
        actions.push({ type: "navigate", route });
        return { text: `Navigation started to the nearest one: ${best.name}${best.address ? `, ${best.address.split(",")[0]}` : ""}. ${(route.distanceM / 1000).toFixed(1)} km, about ${Math.max(1, Math.round(route.durationS / 60))} minutes. First: ${route.steps[0]?.text}.` };
      }
      case "find_nearby": {
        const kind = str("kind");
        const list = await nearby(kind, here!);
        if (!list.length) return { text: `No ${kind} found within 25 km.` };
        return { text: JSON.stringify(list.map((p) => ({ name: p.name, area: p.address.split(",")[0], distanceKm: +(p.distanceM / 1000).toFixed(1), lat: p.lat, lng: p.lng }))) };
      }
      case "trigger_sos":
        actions.push({ type: "sos", reason: str("reason") || "Rider asked for help" });
        return { text: "Emergency alert screen opened; it sends help in a few seconds unless the rider cancels." };
      case "open_screen":
        actions.push({ type: "open", screen: str("screen") as never });
        return { text: `Opened ${str("screen")}.` };
      default:
        return { text: `Unknown tool ${name}.`, error: true };
    }
  } catch (e) {
    return { text: `That service didn't respond (${e instanceof Error ? e.message : "error"}).`, error: true };
  }
}

/** Turns the app's simple chat history into valid alternating messages. */
function toMessages(turns: ChatTurn[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const t of turns.slice(-12)) {
    const text = String(t.text ?? "").slice(0, 1000);
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content = `${last.content}\n${text}`;
    else out.push({ role: t.role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export async function POST(req: Request) {
  const blocked = limit(req, "companion", 15);
  if (blocked) return blocked;
  if (!process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({ error: "The AI key is missing. Add OPENROUTER_API_KEY to .env.local." }, { status: 503 });
  }
  const body = (await req.json().catch(() => null)) as { messages?: ChatTurn[]; context?: CompanionContext } | null;
  if (!body?.messages?.length || !body.context) return NextResponse.json({ error: "Send messages and context." }, { status: 400 });

  const ctx = body.context;
  const messages = toMessages(body.messages);
  if (!messages.length) return NextResponse.json({ error: "No user message." }, { status: 400 });

  const actions: CompanionAction[] = [];
  let reply = "";
  try {
    for (let i = 0; i < 5; i++) {
      const res = await client.messages.create({
        model: MODEL,
        max_tokens: 1024,
        output_config: { effort: "low" },
        system: systemPrompt(ctx),
        tools: TOOLS,
        messages,
      });

      if (res.stop_reason === "refusal") {
        reply = `I can't help with that one, ${ctx.callMe}.`;
        break;
      }
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join(" ").trim();
      const toolUses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || !toolUses.length) {
        reply = text;
        break;
      }
      messages.push({ role: "assistant", content: res.content });
      const results = await Promise.all(
        toolUses.map(async (t): Promise<Anthropic.ToolResultBlockParam> => {
          const out = await runTool(t.name, (t.input ?? {}) as Record<string, unknown>, ctx, actions);
          return { type: "tool_result", tool_use_id: t.id, content: out.text, ...(out.error ? { is_error: true } : {}) };
        }),
      );
      messages.push({ role: "user", content: results });
    }
  } catch (error) {
    let msg = "I lost my connection for a second. Try again?";
    if (error instanceof Anthropic.AuthenticationError) msg = "My AI key was rejected. Check OPENROUTER_API_KEY.";
    else if (error instanceof Anthropic.RateLimitError) msg = "I'm getting too many requests. Give me a moment.";
    else if (error instanceof Anthropic.APIError && error.status === 402) msg = "The AI budget has run out.";
    console.error("companion error", error);
    return NextResponse.json({ reply: msg, actions } satisfies CompanionReply);
  }

  return NextResponse.json({ reply: reply || `Done, ${ctx.callMe}.`, actions } satisfies CompanionReply);
}
