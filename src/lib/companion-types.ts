/** Shapes shared by the companion API route and the app. */

export type LatLng = { lat: number; lng: number };

export interface RouteStep {
  text: string;
  distanceM: number;
  lat: number;
  lng: number;
}

export interface NavRoute {
  destination: string;
  address: string;
  to: LatLng;
  from: LatLng;
  distanceM: number;
  durationS: number;
  /** [lat, lng] pairs for the polyline */
  coords: [number, number][];
  steps: RouteStep[];
}

export type CompanionAction =
  | { type: "navigate"; route: NavRoute }
  | { type: "stop_navigation" }
  | { type: "play_music"; query: string; app: "spotify" | "youtube" | "player" }
  | { type: "media"; command: "pause" | "resume" | "next" | "previous" | "stop" }
  | { type: "call"; name: string; phone: string }
  | { type: "whatsapp"; name: string; phone: string; text: string }
  | { type: "sms"; name: string; phone: string; text: string }
  | { type: "sos"; reason: string }
  | { type: "open"; screen: "settings" | "notifications" | "family" | "account" | "map" | "rides" | "home" };

export interface CompanionContext {
  riding: boolean;
  rideMinutes: number;
  location: LatLng | null;
  place: string;
  callMe: string;
  companionName: string;
  contacts: { name: string; relation: string; phone: string }[];
  connectors: { spotify: boolean; youtube: boolean; whatsapp: boolean; phone: boolean; weather: boolean };
  nowPlaying: string | null;
  navigatingTo: string | null;
  localTime: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface CompanionReply {
  reply: string;
  actions: CompanionAction[];
}
