/**
 * "Hey Ridey" during a ride (Android app). While a ride is on, the crash guard's foreground
 * service keeps the phone's speech recognizer listening, even with the screen off or another
 * app in front, and sends every phrase it hears here. Start it with
 * `crashGuard.start({ ..., voice: true, language: "en-IN" })`.
 *
 * Pause it while the app speaks (so it doesn't hear itself) or opens the microphone itself,
 * then resume. On the website and on iOS every helper here is a safe no-op.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

type Heard = { text: string; final: boolean };
type RideVoicePlugin = {
  pauseVoice(): Promise<void>;
  resumeVoice(): Promise<void>;
  isVoiceActive(): Promise<{ active: boolean }>;
  addListener(ev: "heard", cb: (d: Heard) => void): Promise<PluginListenerHandle>;
};

/** The native ride voice loop exists only in the Android app. */
export const hasRideVoice = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

let plugin: RideVoicePlugin | null = null;
/** Same native plugin as `crashGuard` in native.ts ("CrashGuard"); reuse its proxy if it exists. */
function crashGuard(): RideVoicePlugin {
  if (!plugin) {
    const existing = (Capacitor as unknown as { Plugins?: Record<string, unknown> }).Plugins?.CrashGuard;
    plugin = (existing as RideVoicePlugin | undefined) ?? registerPlugin<RideVoicePlugin>("CrashGuard");
  }
  return plugin;
}

const noop = { remove() {} };

/** Every phrase the ride's voice loop hears (partial and final). Call `remove()` to stop. */
export async function onRideHeard(cb: (text: string, final: boolean) => void): Promise<{ remove(): void }> {
  if (!hasRideVoice()) return noop;
  try {
    const handle = await crashGuard().addListener("heard", (d) => cb(d.text ?? "", !!d.final));
    return { remove: () => void handle.remove() };
  } catch {
    return noop;
  }
}

/** Releases the microphone (resolves once it is free). Crash detection keeps running. */
export async function pauseRideVoice(): Promise<void> {
  if (!hasRideVoice()) return;
  await crashGuard().pauseVoice().catch(() => {});
}

/** Starts listening for "Hey Ridey" again after `pauseRideVoice`. */
export async function resumeRideVoice(): Promise<void> {
  if (!hasRideVoice()) return;
  await crashGuard().resumeVoice().catch(() => {});
}

/** True while the ride's voice loop is listening (a ride is on, voice allowed, not paused). */
export async function isRideVoiceActive(): Promise<boolean> {
  if (!hasRideVoice()) return false;
  try {
    return (await crashGuard().isVoiceActive()).active === true;
  } catch {
    return false;
  }
}
