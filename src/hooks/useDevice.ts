"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type BatteryManager = { level: number; charging: boolean; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };

/** Phone battery in percent, or null where the browser does not share it. */
export function useBattery() {
  const [level, setLevel] = useState<number | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
    if (!nav.getBattery) return;
    let b: BatteryManager | undefined;
    // Some desktop browsers and embedded views report 0 when they have no battery data.
    const update = () => b && setLevel(b.level > 0 ? Math.round(b.level * 100) : null);
    nav.getBattery().then((bm) => {
      b = bm;
      update();
      bm.addEventListener("levelchange", update);
    }).catch(() => {});
    return () => b?.removeEventListener("levelchange", update);
  }, []);
  return level;
}

export type GeoState = { lat: number; lng: number; accuracy: number; speedKmh: number | null } | null;

/** Live GPS while `active` is true. */
export function useGeolocation(active: boolean) {
  const [pos, setPos] = useState<GeoState>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!active || !("geolocation" in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setError(null);
        setPos({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: Math.round(p.coords.accuracy),
          speedKmh: p.coords.speed == null ? null : Math.round(p.coords.speed * 3.6),
        });
      },
      (e) => setError(e.code === e.PERMISSION_DENIED ? "Location blocked" : "No GPS fix"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);
  return { pos, error };
}

/** One location reading, or null after `timeoutMs`. */
export function getLocationOnce(timeoutMs = 4000): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    const t = setTimeout(() => resolve(null), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(t);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10000 },
    );
  });
}

/** Re-fetches JSON every `ms` while mounted. */
export function usePoll<T>(url: string | null, ms = 2500) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(api(url), { cache: "no-store" });
        const j = await r.json();
        if (stop) return;
        if (!r.ok) setError(j.error || "Could not load");
        else {
          setError(null);
          setData(j);
        }
      } catch {
        if (!stop) setError("No connection. Retrying…");
      }
    };
    load();
    const id = setInterval(load, ms);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [url, ms, tick]);
  return { data, error, refresh: () => setTick((t) => t + 1) };
}
