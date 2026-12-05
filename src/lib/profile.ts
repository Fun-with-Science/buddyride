import type { RiderProfile } from "./types";

/**
 * The signed-in rider. Onboarding and the database replace this in the next step;
 * until then every screen reads the rider from here.
 */
export const RIDER: RiderProfile = {
  id: "rider-rahul",
  name: "Rahul Sharma",
  initials: "RS",
  age: 24,
  bloodGroup: "B+",
  allergies: "None reported",
  conditions: "None reported",
  contacts: [
    { name: "Sunita Sharma", relation: "Mother", phone: "" },
    { name: "Arjun Kamath", relation: "Friend", phone: "" },
  ],
};

/** Bejai, Mangaluru. Used when the browser gives no location. */
export const FALLBACK_LOCATION = { lat: 12.8862, lng: 74.8417, place: "Bejai–Kapikad Rd, Mangaluru" };

export const HOSPITAL_NAME = "City Trauma Centre";

/** Same rule as the Accidiox firmware: lean past 85° and stay there for 10 s. */
export const CRASH_TILT_DEG = 85;
export const RECOVERY_TILT_DEG = 55;
export const CRASH_HOLD_MS = 10_000;
export const SOS_COUNTDOWN_S = 15;
export const CLAIM_WINDOW_S = 60;
