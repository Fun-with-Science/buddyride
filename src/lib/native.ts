/**
 * Bits that only matter inside the Android/iOS app (Capacitor). On the website every
 * helper here is a no-op, so the same screens work in both places.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { SpeechRecognition } from "@capacitor-community/speech-recognition";

export const isNative = () => Capacitor.isNativePlatform();
export const platform = () => Capacitor.getPlatform(); // "android" | "ios" | "web"

/**
 * Phones' web views ignore new windows. In the app, links that would open a new tab
 * navigate instead; the app hands any outside address (WhatsApp, YouTube Music,
 * Google Maps, the phone dialer) to the matching phone app.
 */
export function installNativeLinks() {
  if (!isNative()) return;
  window.open = ((url?: string | URL) => {
    if (url) window.location.href = String(url);
    return null;
  }) as typeof window.open;
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[target=_blank]") as HTMLAnchorElement | null;
    if (!a?.href) return;
    e.preventDefault();
    window.location.href = a.href;
  }, true);
}

/* ---------------- crash detection that keeps running in the background ---------------- */

type CrashInfo = { tiltDeg: number; heldSeconds: number };
type CrashGuardPlugin = {
  start(o: { tiltDeg: number; recoveryDeg: number; holdMs: number; rider: string; voice?: boolean; language?: string }): Promise<unknown>;
  stop(): Promise<void>;
  addListener(ev: "crash", cb: (d: CrashInfo) => void): Promise<PluginListenerHandle>;
};
const CrashGuard = registerPlugin<CrashGuardPlugin>("CrashGuard");

/** Android only: a foreground service watches the motion sensor even with the screen off. */
export const hasNativeCrashGuard = () => isNative() && platform() === "android";

export const crashGuard = {
  start: (o: { tiltDeg: number; recoveryDeg: number; holdMs: number; rider: string; voice?: boolean; language?: string }) =>
    hasNativeCrashGuard() ? CrashGuard.start(o).catch(() => {}) : Promise.resolve(),
  stop: () => (hasNativeCrashGuard() ? CrashGuard.stop().catch(() => {}) : Promise.resolve()),
  onCrash: (cb: (d: CrashInfo) => void) => (hasNativeCrashGuard() ? CrashGuard.addListener("crash", cb) : null),
};

/* ---------------- speech recognition through the phone's own speech service ---------------- */

/** Same shape as the browser's SpeechRecognition, backed by Android/iOS speech services. */
export type Rec = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};

export function nativeRecognizer(): Rec | null {
  if (!isNative()) return null;
  const P = SpeechRecognition;
  const result = (text: string, isFinal: boolean) => [Object.assign([{ transcript: text }], { isFinal })];
  const rec: Rec = {
    lang: "en-IN", continuous: false, interimResults: true,
    onresult: null, onerror: null, onend: null,
    start() {
      (async () => {
        try {
          const perm = await P.requestPermissions();
          if (perm.speechRecognition !== "granted") {
            rec.onerror?.({ error: "not-allowed" });
            rec.onend?.();
            return;
          }
          let last = "";
          let ended = false;
          const partial = await P.addListener("partialResults", (d) => {
            last = d.matches?.[0] ?? last;
            rec.onresult?.({ resultIndex: 0, results: result(last, false) });
          });
          const state = await P.addListener("listeningState", (d) => {
            if (d.status !== "stopped" || ended) return;
            ended = true;
            partial.remove();
            state.remove();
            if (last) rec.onresult?.({ resultIndex: 0, results: result(last, true) });
            rec.onend?.();
          });
          await P.start({ language: rec.lang, maxResults: 1, partialResults: true, popup: false });
        } catch {
          rec.onerror?.({ error: "aborted" });
          rec.onend?.();
        }
      })();
    },
    stop() { P.stop().catch(() => {}); },
    abort() { P.stop().catch(() => {}); },
  };
  return rec;
}

/* ---------------- "Hey Ridey" wake word (Android app) ---------------- */

type WakeWordPlugin = {
  start(o: { language: string }): Promise<void>;
  stop(): Promise<void>;
  addListener(ev: "heard", cb: (d: { text: string; final: boolean }) => void): Promise<PluginListenerHandle>;
};
const WakeWord = registerPlugin<WakeWordPlugin>("WakeWord");

/** Android: a native loop keeps listening (beeps muted) while the app is open. */
export const hasNativeWakeWord = () => isNative() && platform() === "android";

export async function startNativeWake(language: string, onHeard: (text: string, final: boolean) => void) {
  const handle = await WakeWord.addListener("heard", (d) => onHeard(d.text, d.final));
  try {
    await WakeWord.start({ language });
  } catch (e) {
    handle.remove();
    throw e;
  }
  return async () => {
    handle.remove();
    await WakeWord.stop().catch(() => {});
  };
}

/* ---------------- SMS and calls straight from the app (Android) ---------------- */

type MessengerPlugin = {
  sendSms(o: { to: string[]; text: string }): Promise<{ sent: number; failed: string[] }>;
  call(o: { number: string }): Promise<void>;
  prepare(): Promise<{ sms: boolean; phone: boolean }>;
};
const Messenger = registerPlugin<MessengerPlugin>("Messenger");
const isAndroid = () => isNative() && platform() === "android";

export const messenger = {
  /** Android app: sends quietly from the phone. Elsewhere: opens the phone's Messages app filled in. */
  async sms(to: string[], text: string): Promise<{ sent: number; direct: boolean }> {
    const nums = to.map((n) => n.replace(/[^\d+]/g, "")).filter((n) => n.length >= 6);
    if (!nums.length) return { sent: 0, direct: false };
    if (isAndroid()) {
      const r = await Messenger.sendSms({ to: nums, text });
      return { sent: r.sent, direct: true };
    }
    window.location.href = `sms:${nums.join(",")}?&body=${encodeURIComponent(text)}`;
    return { sent: nums.length, direct: false };
  },
  /** Android app: calls straight away. Elsewhere: opens the dialer. */
  async call(number: string) {
    const n = number.replace(/[^\d+]/g, "");
    if (isAndroid()) return Messenger.call({ number: n });
    window.location.href = `tel:${n}`;
  },
  prepare: () => (isAndroid() ? Messenger.prepare().catch(() => ({ sms: false, phone: false })) : Promise.resolve({ sms: false, phone: false })),
};
