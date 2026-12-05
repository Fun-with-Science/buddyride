import type { Incident } from "./types";

/**
 * Trauma summary shown to the hospital.
 * This is the rule-based fallback. The AWS Bedrock call replaces it once credentials
 * arrive; it must return the same shape so the console does not change.
 */
export function buildTraumaSummary(
  i: Pick<Incident, "tiltDeg" | "heldSeconds" | "voiceCheck" | "rider">,
): { summary: string; prepare: string[]; severity: "high" | "medium" } {
  const silent = i.voiceCheck === "no_response" || i.voiceCheck === "unavailable";
  const askedForHelp = i.voiceCheck === "help";
  const severity = silent || askedForHelp ? "high" : "medium";

  if (i.heldSeconds === 0) {
    return {
      summary: "The rider asked the voice companion for help while riding. No fall was detected by the tilt sensor; ask about dizziness, chest pain or a minor collision.",
      prepare: ["Emergency bay on standby", `${i.rider.bloodGroup} blood group noted`, "General assessment on arrival"],
      severity: "medium",
    };
  }
  const opening = `Likely two-wheeler fall. The bike stayed past ${Math.round(i.tiltDeg)}° for ${i.heldSeconds} s`;
  const voice = askedForHelp
    ? "and the rider asked for help during the voice check."
    : silent
      ? "and the rider did not answer the voice check."
      : "and the rider answered the voice check.";
  const advice = silent
    ? "Treat as a possible head or spine injury until assessed."
    : "Assess for limb and soft-tissue injuries.";

  const prepare = [
    "Emergency bay and trauma team",
    `${i.rider.bloodGroup} blood units on standby`,
    silent ? "Head and spine assessment" : "X-ray for limbs and wrists",
  ];

  return { summary: `${opening} ${voice} ${advice}`, prepare, severity };
}
