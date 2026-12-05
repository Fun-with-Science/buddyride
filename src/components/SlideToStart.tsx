"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { Icon } from "./Icon";

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;
const KNOB = 48;
const PAD = 5;

/**
 * Drag the knob across to start a ride, drag it back to end it.
 * A plain tap does nothing, so a ride never starts by accident.
 * Enter or Space on the focused knob toggles it for keyboard users.
 */
export function SlideToStart({
  active,
  onChange,
  activeLabel,
}: {
  active: boolean;
  onChange: (next: boolean) => void;
  activeLabel: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [max, setMax] = useState(300);
  const x = useMotionValue(0);

  useLayoutEffect(() => {
    const measure = () => track.current && setMax(track.current.offsetWidth - KNOB - PAD * 2);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    const c = animate(x, active ? max : 0, spring);
    return () => c.stop();
  }, [active, max, x]);

  const idleOpacity = useTransform(x, [0, max * 0.55], [1, 0]);
  const activeOpacity = useTransform(x, [max * 0.45, max], [0, 1]);
  const trailWidth = useTransform(x, (v) => v + KNOB + PAD);

  const settle = () => {
    const v = x.get();
    if (!active && v > max * 0.8) {
      navigator.vibrate?.(25);
      onChange(true);
    } else if (active && max * 0.2 > v) {
      navigator.vibrate?.(25);
      onChange(false);
    } else {
      animate(x, active ? max : 0, spring);
    }
  };

  return (
    <div ref={track} className={`slide${active ? " on" : ""}`}>
      <motion.span className="slide-trail" style={{ width: trailWidth }} />
      <motion.span className="slide-text" style={{ opacity: idleOpacity, paddingLeft: 40 }}>
        Slide to start ride
        <svg className="chev" width="26" height="12" viewBox="0 0 30 14" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 2l5 5-5 5" /><path d="M12 2l5 5-5 5" /><path d="M21 2l5 5-5 5" />
        </svg>
      </motion.span>
      <motion.span className="slide-text tnum" style={{ opacity: activeOpacity, color: "var(--text)", paddingRight: 44 }}>
        <span className="live" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--accent)" }} />
        {activeLabel}
      </motion.span>
      <motion.button
        type="button"
        className="slide-knob"
        drag="x"
        dragConstraints={{ left: 0, right: max }}
        dragElastic={0.04}
        dragMomentum={false}
        style={{ x }}
        onDragEnd={settle}
        aria-pressed={active}
        aria-label={active ? "Ride is on. Slide back, or press Enter, to end the ride" : "Slide to start ride, or press Enter"}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onChange(!active);
          }
        }}
      >
        {active ? (
          <span style={{ width: 13, height: 13, borderRadius: 3, background: "#ffffff" }} />
        ) : (
          <Icon name="arrowRight" size={20} stroke={2.2} color="var(--accent)" />
        )}
      </motion.button>
    </div>
  );
}
