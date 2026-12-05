"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Orb } from "./Depth";

/**
 * Launch screen: the Siri-coloured orb and the BuddyRide wordmark while the app wakes up,
 * then it lifts away. Shown once per launch, not on every page change.
 */
export function Boot() {
  const [phase, setPhase] = useState<"in" | "out" | "gone">("in");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const leave = () => {
      sessionStorage.setItem("buddyride.booted", "1");
      setPhase("out");
      t = setTimeout(() => setPhase("gone"), 520);
    };
    if (sessionStorage.getItem("buddyride.booted")) {
      t = setTimeout(() => setPhase("gone"), 0);
      return () => clearTimeout(t);
    }
    const started = performance.now();
    const ready = () => { t = setTimeout(leave, Math.max(0, 1300 - (performance.now() - started))); };
    if (document.readyState === "complete") ready();
    else window.addEventListener("load", ready, { once: true });
    return () => { clearTimeout(t); window.removeEventListener("load", ready); };
  }, []);

  if (phase === "gone") return null;
  return (
    <div className={`boot${phase === "out" ? " out" : ""}`} aria-label="BuddyRide is starting" role="status">
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
        <Orb size={86} state="thinking" />
      </motion.div>
      <motion.div className="boot-name" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.18, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}>
        Buddy<em>Ride</em>
      </motion.div>
      <motion.div className="boot-bar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }}>
        <span />
      </motion.div>
    </div>
  );
}
