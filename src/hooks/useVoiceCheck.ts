"use client";

import { useEffect, useRef, useState } from "react";

export type VoiceState = "idle" | "listening" | "unavailable" | "blocked";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};

const SAFE = /\b(i'?m safe|i am safe|safe|i'?m ok(ay)?|i am ok(ay)?|i'?m fine|i am fine)\b/i;
const HELP = /\b(help|hurt|ambulance|bachao)\b/i;

/**
 * Listens for "I'm safe" or "help" during the countdown.
 * Uses the browser's speech recognition for now; the Hey Koala voice call
 * replaces it once the API key arrives, with the same callbacks.
 */
export function useVoiceCheck(active: boolean, onSafe: () => void, onHelp: () => void) {
  const [state, setState] = useState<VoiceState>("idle");
  const [heard, setHeard] = useState("");
  const cb = useRef({ onSafe, onHelp });
  cb.current = { onSafe, onHelp };

  useEffect(() => {
    if (!active) {
      setState("idle");
      return;
    }
    const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!Ctor) {
      setState("unavailable");
      return;
    }
    let stopped = false;
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript + " ";
      text = text.trim();
      setHeard(text);
      if (SAFE.test(text)) {
        stopped = true;
        rec.abort();
        cb.current.onSafe();
      } else if (HELP.test(text)) {
        stopped = true;
        rec.abort();
        cb.current.onHelp();
      }
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        stopped = true;
        setState("blocked");
      }
    };
    rec.onend = () => {
      if (!stopped) {
        try {
          rec.start();
        } catch {
          /* already restarting */
        }
      }
    };
    try {
      rec.start();
      setState("listening");
    } catch {
      setState("unavailable");
    }
    return () => {
      stopped = true;
      rec.abort();
    };
  }, [active]);

  return { state, heard };
}
