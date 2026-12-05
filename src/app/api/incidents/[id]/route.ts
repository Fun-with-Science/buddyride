import { NextResponse } from "next/server";
import { applyAction, getIncident } from "@/lib/store";
import type { IncidentAction } from "@/lib/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const incident = await getIncident(id);
  if (!incident) return NextResponse.json({ error: "Incident not found" }, { status: 404 });
  return NextResponse.json({ incident });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Partial<IncidentAction> & Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") {
    return NextResponse.json({ error: "Send an action: accept, pass, arrive or cancel" }, { status: 400 });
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
