export type IncidentStatus = "sos" | "enroute" | "arrived" | "cancelled";

export type VoiceCheck = "no_response" | "safe" | "help" | "unavailable";

export interface TimelineEvent {
  at: string;
  label: string;
}

export interface EmergencyContact {
  name: string;
  relation: string;
  phone: string;
}

export interface RiderProfile {
  id: string;
  name: string;
  initials: string;
  age: number;
  bloodGroup: string;
  allergies: string;
  conditions: string;
  contacts: EmergencyContact[];
}

export type BedKind = "er" | "icu";
export interface Ward { total: number; free: number }
/** Beds the hospital has right now, and whether the AI autopilot may dispatch on its own. */
export interface HospitalState { er: Ward; icu: Ward; auto: boolean }

export interface Incident {
  id: string;
  /** Sample rows seeded for the demo hospital list. */
  sample?: boolean;
  rider: Pick<RiderProfile, "name" | "initials" | "age" | "bloodGroup" | "allergies" | "conditions">;
  contact: EmergencyContact;
  lat: number;
  lng: number;
  place: string;
  distanceKm: number;
  tiltDeg: number;
  heldSeconds: number;
  voiceCheck: VoiceCheck;
  createdAt: string;
  status: IncidentStatus;
  hospital?: { name: string; etaMin: number; acceptedAt: string };
  /** The bed kept for this patient when the ambulance was dispatched. */
  bed?: BedKind;
  /** True when the AI autopilot dispatched it because no staff member answered in time. */
  auto?: boolean;
  arrivedAt?: string;
  passedBy: string[];
  summary: string;
  prepare: string[];
  severity: "high" | "medium";
  timeline: TimelineEvent[];
}

export type IncidentAction =
  | { action: "accept"; hospital: string; etaMin: number }
  | { action: "pass"; hospital: string }
  | { action: "arrive" }
  | { action: "cancel" };
