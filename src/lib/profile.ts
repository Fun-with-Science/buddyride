import type { RiderProfile } from "./types";

/** Before sign-in and onboarding fill it in, the rider is blank: no made-up data. */
export const EMPTY_RIDER: RiderProfile = {
  id: "",
  name: "",
  initials: "",
  age: 0,
  bloodGroup: "Unknown",
  allergies: "",
  conditions: "",
  contacts: [],
};

/** Where the map starts before the phone shares its location: all of India. */
export const INDIA_CENTER = { lat: 22.5, lng: 80.5 };

/** The demo hospital console's own name (it is opened on a hospital's computer). */
export const HOSPITAL_NAME = "Emergency desk";

/** Same rule as the Accidiox firmware: lean past 85° and stay there for 10 s. */
export const CRASH_TILT_DEG = 85;
export const RECOVERY_TILT_DEG = 55;
export const CRASH_HOLD_MS = 10_000;
export const SOS_COUNTDOWN_S = 15;
export const CLAIM_WINDOW_S = 60;
/** If no staff member accepts within this many seconds, the AI autopilot dispatches an ambulance (when a bed is free). */
export const AUTO_DISPATCH_S = 30;
