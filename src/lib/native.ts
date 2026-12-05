/**
 * Bits that only matter inside the Android app (Capacitor shell). The shell loads the
 * hosted site and injects `window.Capacitor`; on the web these helpers do nothing special.
 */

type Listener = { remove: () => Promise<void> };
type SpeechPlugin = {
  requestPermissions: () => Promise<{ speechRecognition?: string }>;
  start: (o: { language: string; maxResults: number; partialResults: boolean; popup: boolean }) => Promise<unknown>;
  stop: () => Promise<void>;
  addListener: (ev: string, cb: (d: { matches?: string[]; status?: string }) => void) => Promise<Listener>;
};
type Cap = { isNativePlatform?: () => boolean; Plugins?: { SpeechRecognition?: SpeechPlugin } };

const cap = (): Cap | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: Cap }).Capacitor);
export const isNative = () => !!cap()?.isNativePlatform?.();

/**
 * Android WebViews ignore new windows. In the app, links that would open a new tab
 * navigate instead; the shell hands any outside address (WhatsApp, YouTube Music,
 * Google Maps, the phone dialer) to the matching Android app.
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

/** Same shape as the browser's SpeechRecognition, backed by Android's speech service. */
export type Rec = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};

export function nativeRecognizer(): Rec | null {
  const P = cap()?.Plugins?.SpeechRecognition;
  if (!isNative() || !P) return null;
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
