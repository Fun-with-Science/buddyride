/**
 * "Hey Ridey" detection that forgives how phones mishear a made-up name. Speech recognizers
 * write it as "ready", "riddhi", "rudy", "hayride", "hey ride e"... so instead of exact words we
 * compare how the word sounds (Soundex), and accept the companion's custom name the same way.
 */

function soundex(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return "";
  const codes: Record<string, string> = { b: "1", f: "1", p: "1", v: "1", c: "2", g: "2", j: "2", k: "2", q: "2", s: "2", x: "2", z: "2", d: "3", t: "3", l: "4", m: "5", n: "5", r: "6" };
  let out = w[0].toUpperCase();
  let last = codes[w[0]] ?? "";
  for (const ch of w.slice(1)) {
    const c = codes[ch] ?? "";
    if (c && c !== last) out += c;
    if (ch !== "h" && ch !== "w") last = c;
  }
  return (out + "000").slice(0, 4);
}

const GREETINGS = new Set(["hey", "hi", "hai", "hay", "he", "ok", "okay", "o", "yo", "hello", "ay", "eh"]);
// Glued forms recognizers produce for "hey ridey".
const GLUED = /^(hey|hay|hi|he|a)(ridey|ridy|riddy|ride|ready|rudy|rydee|rider)$/;

/** Returns the command after the wake phrase ("" if just the name), or null if it isn't one. */
export function matchWake(text: string, companionName = "Ridey"): string | null {
  const words = text.toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
  const name = companionName.toLowerCase().replace(/[^a-z]/g, "") || "ridey";
  const nameCodes = new Set([soundex(name), soundex("ridey"), soundex("rider")]); // R300, R360
  const isName = (w: string) => w === name || nameCodes.has(soundex(w)) || w.replace(/[^a-z]/g, "") === "buddyride";
  const rest = (i: number) => words.slice(i).join(" ").replace(/^(and|please|can you|could you)\s+/, "").trim();

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (GLUED.test(w)) return rest(i + 1);
    if (!GREETINGS.has(w)) continue;
    const a = words[i + 1];
    const b = words[i + 2];
    if (!a) return null;
    // "hey buddy ride …"
    if ((a === "buddy" || a === "body") && b && (b === "ride" || isName(b))) return rest(i + 3);
    if (a === "buddy" || a === "buddyride") return rest(i + 2);
    // "hey ride e …" (the name split in two)
    if (a === "ride" && b && /^(e|ee|y|i|he|me)$/.test(b)) return rest(i + 3);
    if (isName(a)) return rest(i + 2);
  }
  // The greeting got lost but the name opens the sentence: "ridey take me home".
  const first = words[0] ?? "";
  if (["ridey", "ridy", "riddy", "rydee", "buddyride", name].includes(first)) return rest(1);
  return null;
}
