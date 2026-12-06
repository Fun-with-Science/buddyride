"use client";

import { useCallback, useRef } from "react";
import { api } from "@/lib/api";

/** Speaks lines one after another: Hey Koala voice first, the browser's own voice if that fails. */
export function useAnnouncer(enabled: boolean) {
  const queue = useRef<string[]>([]);
  const busy = useRef(false);
  const on = useRef(enabled);
  on.current = enabled;

  const pump = useCallback(() => {
    if (busy.current) return;
    const text = queue.current.shift();
    if (!text) return;
    busy.current = true;
    const done = () => { busy.current = false; pump(); };
    const fallback = () => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "en-IN";
        u.onend = done;
        u.onerror = done;
        window.speechSynthesis.speak(u);
      } catch { done(); }
    };
    try {
      const a = new Audio(api(`/api/tts?voice=rahul&text=${encodeURIComponent(text.slice(0, 500))}`));
      a.onended = done;
      a.onerror = fallback;
      a.play().catch(fallback);
    } catch { fallback(); }
  }, []);

  return useCallback((text: string) => {
    if (!on.current || !text) return;
    queue.current.push(text);
    pump();
  }, [pump]);
}
