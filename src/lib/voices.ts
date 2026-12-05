import { api } from "./api";

/** The companion's voices (Cartesia Sonic 3.6 via Hey Koala, natural human speech). */
export const VOICES = [
  { id: "krishna", label: "Krishna", note: "Friendly male" },
  { id: "rahul", label: "Rahul", note: "Calm male" },
  { id: "sagar", label: "Sagar", note: "Energetic male" },
  { id: "riya", label: "Riya", note: "Playful female" },
  { id: "meera", label: "Meera", note: "Warm female" },
  { id: "sanvi", label: "Sanvi", note: "Clear female" },
]
export const DEFAULT_VOICE = "krishna";
export const isVoice = (id: string) => VOICES.some((v) => v.id === id);

/*
 * One preview at a time. Tapping another voice cancels the one still loading or playing,
 * so two voices never talk over each other. Samples already heard play instantly.
 */
let token = 0;
let ctrl: AbortController | null = null;
let current: HTMLAudioElement | null = null;
const cache = new Map<string, string>();

export function stopPreview() {
  token++;
  ctrl?.abort();
  ctrl = null;
  if (current) { current.pause(); current = null; }
}

export async function playPreview(voice: string, text: string, onState: (playing: string | null) => void) {
  stopPreview();
  const mine = ++token;
  const c = new AbortController();
  ctrl = c;
  onState(voice);
  try {
    const key = `${voice}|${text}`;
    let url = cache.get(key);
    if (!url) {
      const r = await fetch(api("/api/tts"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice, text }), signal: c.signal });
      if (!r.ok) throw new Error("tts");
      url = URL.createObjectURL(await r.blob());
      cache.set(key, url);
    }
    if (mine !== token) return; // another voice was tapped meanwhile
    const a = new Audio(url);
    current = a;
    a.onended = () => { if (mine === token) { current = null; onState(null); } };
    await a.play();
  } catch {
    if (mine === token) onState(null);
  }
}
