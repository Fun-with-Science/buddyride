"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { motion, motionValue, useMotionTemplate, useMotionValue, useSpring, useTransform, type MotionValue } from "motion/react";
import type { CompanionState } from "./AppProvider";

/* ---------------------------------------------------------------- device tilt
 * One shared source of "how is the phone held", from -1 to 1 on each axis.
 * Phones: the gyroscope (deviceorientation), re-centred slowly so any holding angle
 * becomes the new rest. Laptops: the mouse position over the window.
 */
const tiltX = motionValue(0);
const tiltY = motionValue(0);
let tiltStarted = false;
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
export const isTouch = () => typeof window !== "undefined" && window.matchMedia("(hover: none)").matches;

function startTilt() {
  if (tiltStarted || typeof window === "undefined") return;
  tiltStarted = true;
  if (isTouch()) {
    let base: { b: number; g: number } | null = null;
    const onTurn = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      if (!base) base = { b: e.beta, g: e.gamma };
      base.b += (e.beta - base.b) * 0.015;
      base.g += (e.gamma - base.g) * 0.015;
      tiltX.set(clamp1((e.gamma - base.g) / 18));
      tiltY.set(clamp1((e.beta - base.b) / 18));
    };
    window.addEventListener("deviceorientation", onTurn);
    // iPhone asks permission once, on a tap.
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (D && typeof D.requestPermission === "function") {
      const ask = () => { D.requestPermission!().catch(() => {}); window.removeEventListener("click", ask); };
      window.addEventListener("click", ask);
    }
  } else {
    window.addEventListener("pointermove", (e) => {
      tiltX.set(clamp1((e.clientX / window.innerWidth - 0.5) * 2));
      tiltY.set(clamp1((e.clientY / window.innerHeight - 0.5) * 2));
    });
  }
}

/** Smoothed phone tilt (or mouse position), each from -1 to 1. */
export function useDeviceTilt(): { x: MotionValue<number>; y: MotionValue<number> } {
  useEffect(startTilt, []);
  const x = useSpring(tiltX, { stiffness: 90, damping: 18, mass: 0.6 });
  const y = useSpring(tiltY, { stiffness: 90, damping: 18, mass: 0.6 });
  return { x, y };
}

/** Moves its children a few pixels with the phone's tilt: a window into a deeper layer. */
export function Parallax({ depth, children, style }: { depth: number; children: ReactNode; style?: CSSProperties }) {
  const t = useDeviceTilt();
  const x = useTransform(t.x, (v) => v * depth);
  const y = useTransform(t.y, (v) => v * depth);
  return <motion.div style={{ ...style, x, y }}>{children}</motion.div>;
}

/** Text with a band of light that slides across it as the phone tilts. */
export function ShineText({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const t = useDeviceTilt();
  const pos = useTransform(t.x, [-1, 1], [0, 100]);
  const bg = useMotionTemplate`linear-gradient(105deg, #1b2a6b 0%, #0a64e0 ${useTransform(pos, (p) => p - 26)}%, #7a5cff ${useTransform(pos, (p) => p - 8)}%, #ff5fa2 ${pos}%, #7a5cff ${useTransform(pos, (p) => p + 8)}%, #0a64e0 ${useTransform(pos, (p) => p + 26)}%, #1b2a6b 100%)`;
  return (
    <motion.span className={className} style={{ ...style, backgroundImage: bg, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
      {children}
    </motion.span>
  );
}

/** A card that leans with the phone and carries a moving glare, like glass under a lamp. */
export function HoloCard({ children, className = "", wrapClassName, style }: { children: ReactNode; className?: string; wrapClassName?: string; style?: CSSProperties }) {
  const t = useDeviceTilt();
  const rotateY = useTransform(t.x, (v) => v * 5);
  const rotateX = useTransform(t.y, (v) => -v * 5);
  const gx = useTransform(t.x, [-1, 1], [10, 90]);
  const gy = useTransform(t.y, [-1, 1], [0, 100]);
  const glare = useMotionTemplate`radial-gradient(120% 80% at ${gx}% ${gy}%, rgba(255,255,255,.55), rgba(255,255,255,0) 55%)`;
  const edge = useMotionTemplate`radial-gradient(60% 60% at ${gx}% ${gy}%, rgba(0, 122, 255, .55), rgba(0, 122, 255, 0) 70%)`;
  return (
    <div className={wrapClassName} style={{ perspective: 900 }}>
      <motion.section className={`holo ${className}`} style={{ ...style, rotateX, rotateY, transformStyle: "preserve-3d" }}>
        <motion.span className="holo-edge" style={{ background: edge }} aria-hidden="true" />
        {children}
        <motion.span className="holo-glare" style={{ background: glare }} aria-hidden="true" />
      </motion.section>
    </div>
  );
}

/** Card that tilts toward the finger or pointer, with a moving light sheen. On phones it follows the gyroscope. */
export function Tilt({ children, className = "", style, max = 7 }: { children: ReactNode; className?: string; style?: CSSProperties; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const rx = useSpring(useMotionValue(0), { stiffness: 220, damping: 18 });
  const ry = useSpring(useMotionValue(0), { stiffness: 220, damping: 18 });
  const gx = useMotionValue(50);
  const gy = useMotionValue(50);
  const sheen = useMotionTemplate`radial-gradient(circle at ${gx}% ${gy}%, rgba(255,255,255,.22), rgba(255,255,255,0) 55%)`;
  const dev = useDeviceTilt();

  useEffect(() => {
    if (!isTouch()) return;
    const a = dev.x.on("change", (v) => { ry.set(v * max); gx.set(50 + v * 45); });
    const b = dev.y.on("change", (v) => { rx.set(-v * max); gy.set(50 + v * 45); });
    return () => { a(); b(); };
  }, [dev.x, dev.y, max, rx, ry, gx, gy]);

  const move = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    ry.set((px - 0.5) * max * 2);
    rx.set(-(py - 0.5) * max * 2);
    gx.set(px * 100);
    gy.set(py * 100);
  };
  const leave = () => {
    if (isTouch()) return;
    rx.set(0);
    ry.set(0);
  };

  return (
    <div style={{ perspective: 700 }}>
      <motion.div ref={ref} className={`tilt ${className}`} style={{ ...style, rotateX: rx, rotateY: ry }} onPointerMove={move} onPointerLeave={leave} onPointerUp={leave}>
        {children}
        <motion.span className="tilt-sheen" style={{ background: sheen }} />
      </motion.div>
    </div>
  );
}

/** iOS-style on/off switch. */
export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)}>
      <span className="track" style={{ background: on ? "#34c759" : "rgba(120,120,128,.16)" }} />
      <motion.span className="knob3d" initial={false} animate={{ left: on ? 22 : 2 }} transition={{ type: "spring", stiffness: 600, damping: 32 }} />
    </button>
  );
}

/** Glossy 3D sphere that reacts to the companion's state. */
export function Orb({ size, state = "idle" }: { size: number; state?: CompanionState }) {
  return (
    <span className={`orb ${state}`} style={{ width: size, height: size, display: "block" }} aria-hidden="true">
      <span className="orb-glow" style={{ opacity: state === "idle" ? 0.6 : 1 }} />
      {state === "listening" && (
        <>
          <span className="orb-ring" />
          <span className="orb-ring" style={{ animationDelay: ".5s" }} />
          <span className="orb-ring" style={{ animationDelay: "1s" }} />
        </>
      )}
      <span className="orb-ball">
        <span className="orb-swirl" />
        <span className="orb-spec" />
      </span>
    </span>
  );
}
