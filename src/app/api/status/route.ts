import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Which server-side services have their keys. Never returns the keys. */
export function GET() {
  return NextResponse.json({
    ai: Boolean(process.env.OPENROUTER_API_KEY),
    aiModel: process.env.COMPANION_MODEL || "anthropic/claude-haiku-5.5",
    voice: Boolean(process.env.HEYKOALA_API_KEY),
  });
}
