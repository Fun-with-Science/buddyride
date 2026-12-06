import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/server/admin";
import { limit } from "@/lib/server/ratelimit";
import { applyAction, getIncident } from "@/lib/store";
import type { IncidentAction } from "@/lib/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  // The tracking link is the family's key: it works for anyone who has the long random id, but guessing is throttled.
  const blocked = limit(req, "incident-read", 90);
  if (blocked) return blocked;
  const { id } = await params;
  if (!/^[0-9a-f]{8,32}$/.test(id)) return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  const incident = await getIncident(id);
  if (!incident) return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  return NextResponse.json({ incident });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const blocked = limit(req, "incident-write", 40);
  if (blocked) return blocked;
  const { id } = await params;
  if (!/^[0-9a-f]{8,32}$/.test(id)) return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Partial<IncidentAction> & Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") {
    return NextResponse.json({ error: "Send an action: accept, pass, arrive or cancel" }, { status: 400 });
  }

  // Only the rider's own "I'm safe" (cancel) is open. Accepting, passing and closing a case are hospital staff actions.
  if (body.action !== "cancel" && !isAdmin(req)) {
    return NextResponse.json({ error: "Sign in as hospital staff to do this" }, { status: 401 });
  }

  let action: IncidentAction;
  switch (body.action) {
    case "accept":
      action = {
        action: "accept",
        hospital: String(body.hospital || "City Trauma Centre").slice(0, 80),
        etaMin: typeof body.etaMin === "number" ? body.etaMin : 8,
      };
      break;
    case "pass":
      action = { action: "pass", hospital: String(body.hospital || "City Trauma Centre").slice(0, 80) };
      break;
    case "arrive":
    case "cancel":
      action = { action: body.action };
      break;
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const result = await applyAction(id, action);
  if ("error" in result) return NextResponse.json(result, { status: 409 });
  return NextResponse.json({ incident: result });
}
