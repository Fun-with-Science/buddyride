"use client";

import { useEffect, useRef, useState } from "react";
import { CRASH_HOLD_MS, CRASH_TILT_DEG, RECOVERY_TILT_DEG } from "@/lib/profile";

export type SensorState = "off" | "waiting" | "live" | "unavailable";

/**
 * Phone Mode: the phone on the handlebar stands in for the Accidiox hardware.
 * Tilt is the angle between gravity and the phone's long axis, so an upright
 * phone reads about 0° and a bike lying on its side reads about 90°.
 * Same rule as the firmware: past 85° for 10 s is a crash; back under 55° resets it.
 */
export function usePhoneMode(active: boolean, onCrash: (info: { tiltDeg: number; heldSeconds: number }) => void) {
  const [tilt, setTilt] = useState<number | null>(null);
  const [sensor, setSensor] = useState<SensorState>("off");
  const [heldMs, setHeldMs] = useState(0);
  const tiltRef = useRef<number | null>(null);
  const crashRef = useRef(onCrash);
  crashRef.current = onCrash;

  useEffect(() => {
    if (!active) {
      setSensor("off");
      setHeldMs(0);
      return;
    }
    setSensor("waiting");
    tiltRef.current = null;
    let overSince: number | null = null;
    let fired = false;

    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      const g = Math.hypot(a.x, a.y, a.z);
      if (g < 1) return;
      const t = (Math.acos(Math.min(1, Math.abs(a.y) / g)) * 180) / Math.PI;
      tiltRef.current = t;
      setTilt(Math.round(t));
      setSensor("live");
    };
    window.addEventListener("devicemotion", onMotion);

    const tick = setInterval(() => {
      const t = tiltRef.current;
      if (t == null || fired) return;
      const now = Date.now();
      if (t >= CRASH_TILT_DEG) {
        overSince ??= now;
        const held = now - overSince;
        setHeldMs(held);
        if (held >= CRASH_HOLD_MS) {
          fired = true;
          crashRef.current({ tiltDeg: Math.round(t), heldSeconds: Math.round(held / 1000) });
        }
      } else if (RECOVERY_TILT_DEG > t) {
        overSince = null;
        setHeldMs(0);
      }
    }, 200);

    const noData = setTimeout(() => {
      if (tiltRef.current == null) setSensor("unavailable");
    }, 2500);

    return () => {
      window.removeEventListener("devicemotion", onMotion);
      clearInterval(tick);
      clearTimeout(noData);
    };
  }, [active]);

  return { tilt, sensor, heldMs };
}

/** iPhone asks before sharing motion data; call this from a user gesture. */
export async function requestMotionPermission(): Promise<boolean> {
  const D = (typeof window !== "undefined" ? window.DeviceMotionEvent : undefined) as
    | (typeof DeviceMotionEvent & { requestPermission?: () => Promise<"granted" | "denied"> })
    | undefined;
  if (D && typeof D.requestPermission === "function") {
    try {
      return (await D.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }
  return true;
}
