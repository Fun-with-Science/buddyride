"use client";

import { useEffect, useId, useRef, type JSX } from "react";
import {
  animate,
  motion,
  useAnimationFrame,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";

/**
 * Side view of a rider on a sport bike, drawn as a soft "product render" for the light theme.
 * Parked: foot down on the ground, sitting up, breathing. Riding: foot on the peg, tucked in,
 * wheels turning with the speed. Everything moves through motion values, never React state.
 */

type Pt = { x: number; y: number };
type BikeHeroProps = { riding: boolean; speedKmh?: number; width?: number; className?: string };

// ---- Geometry (viewBox 0 0 320 220, bike faces right) ----
const VB_W = 320;
const VB_H = 220;
const GROUND = 196;
const TYRE_R = 37;
const CIRC = 2 * Math.PI * TYRE_R;
const REAR: Pt = { x: 80, y: 159 };
const FRONT: Pt = { x: 242, y: 159 };
const GRIP: Pt = { x: 203, y: 85 };
const FAR_GRIP: Pt = { x: 208, y: 82 };
const PEG: Pt = { x: 132, y: 146 };
const LEAN_O: Pt = { x: 161, y: GROUND };
const SHADOW_O: Pt = { x: 162, y: GROUND + 1 };
const DASH_PERIOD = 52;

const TORSO = 54;
const THIGH = 52;
const SHIN = 50;
const UPPER = 38;
const FORE = 36;
const DEG = Math.PI / 180;

// Boot outline in its own frame: ankle at 0,0, toe pointing +x, sole at y = 12.
const BOOT: Pt[] = [
  { x: -6.5, y: -11 },
  { x: 5, y: -11 },
  { x: 6, y: -1 },
  { x: 12, y: 3 },
  { x: 17, y: 7.2 },
  { x: 17, y: 11.6 },
  { x: 6, y: 12.4 },
  { x: -6, y: 12.2 },
  { x: -8, y: 8 },
  { x: -7.6, y: -1 },
];
const BALL: Pt = { x: 10, y: 12 }; // where the peg sits under the sole
const RIDE_BOOT = 18;

// Torso outline as (along spine, toward back) pairs; spine runs hip -> shoulder.
const TORSO_PTS: [number, number][] = [
  [-7, 11],
  [10, 15],
  [32, 16.5],
  [49, 10],
  [57, 1],
  [53, -10],
  [40, -14],
  [20, -11],
  [2, -12],
  [-9, -2],
];

// ---- Small vector helpers ----
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
const rot = (p: Pt, deg: number): Pt => {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

function ik(a: Pt, c: Pt, l1: number, l2: number, bend: 1 | -1): Pt {
  const dx = c.x - a.x;
  const dy = c.y - a.y;
  const raw = Math.hypot(dx, dy) || 1;
  const ux = dx / raw;
  const uy = dy / raw;
  const d = clamp(raw, Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.01);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  return { x: a.x + ux * along - uy * h * bend, y: a.y + uy * along + ux * h * bend };
}

/** Rounded, tapered limb from a (radius ra) to b (radius rb). */
function capsule(a: Pt, b: Pt, ra: number, rb: number): string {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = -(b.y - a.y) / len;
  const ny = (b.x - a.x) / len;
  return (
    `M${n1(a.x + nx * ra)} ${n1(a.y + ny * ra)}` +
    `L${n1(b.x + nx * rb)} ${n1(b.y + ny * rb)}` +
    `A${n1(rb)} ${n1(rb)} 0 0 0 ${n1(b.x - nx * rb)} ${n1(b.y - ny * rb)}` +
    `L${n1(a.x - nx * ra)} ${n1(a.y - ny * ra)}` +
    `A${n1(ra)} ${n1(ra)} 0 0 0 ${n1(a.x + nx * ra)} ${n1(a.y + ny * ra)}Z`
  );
}

/** Thin line along the lit (upper) side of a limb, for a soft specular edge. */
function sheen(a: Pt, b: Pt, r: number): string {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let nx = -(b.y - a.y) / len;
  let ny = (b.x - a.x) / len;
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  const o = r * 0.5;
  const p = { x: lerp(a.x, b.x, 0.18) + nx * o, y: lerp(a.y, b.y, 0.18) + ny * o };
  const q = { x: lerp(a.x, b.x, 0.82) + nx * o, y: lerp(a.y, b.y, 0.82) + ny * o };
  return `M${n1(p.x)} ${n1(p.y)}L${n1(q.x)} ${n1(q.y)}`;
}

/** Smooth closed Catmull-Rom outline through the points. */
function smooth(pts: Pt[]): string {
  const n = pts.length;
  let d = `M${n1(pts[0].x)} ${n1(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    d +=
      `C${n1(p1.x + (p2.x - p0.x) / 6)} ${n1(p1.y + (p2.y - p0.y) / 6)} ` +
      `${n1(p2.x - (p3.x - p1.x) / 6)} ${n1(p2.y - (p3.y - p1.y) / 6)} ${n1(p2.x)} ${n1(p2.y)}`;
  }
  return `${d}Z`;
}

const circle = (c: Pt, r: number) =>
  `M${n1(c.x - r)} ${n1(c.y)}A${r} ${r} 0 1 0 ${n1(c.x + r)} ${n1(c.y)}A${r} ${r} 0 1 0 ${n1(c.x - r)} ${n1(c.y)}Z`;

const ring = (r1: number, r2: number) => `${circle({ x: 0, y: 0 }, r2)}${circle({ x: 0, y: 0 }, r1)}`;

function bootPath(ankle: Pt, deg: number): string {
  return smooth(BOOT.map((p) => {
    const q = rot(p, deg);
    return { x: q.x + ankle.x, y: q.y + ankle.y };
  }));
}

function solePath(ankle: Pt, deg: number): string {
  const a = rot({ x: -6, y: 10.8 }, deg);
  const b = rot({ x: 15.5, y: 10.6 }, deg);
  return `M${n1(a.x + ankle.x)} ${n1(a.y + ankle.y)}L${n1(b.x + ankle.x)} ${n1(b.y + ankle.y)}`;
}

const RIDE_ANKLE: Pt = (() => {
  const b = rot(BALL, RIDE_BOOT);
  return { x: PEG.x - b.x, y: PEG.y - b.y };
})();
const FAR_ANKLE: Pt = { x: RIDE_ANKLE.x + 3, y: RIDE_ANKLE.y - 2 };
const IDLE_ANKLE: Pt = { x: 148, y: GROUND - 12 };

type Pose = {
  hip: Pt;
  sh: Pt;
  u: Pt;
  n: Pt;
  head: Pt;
  headRot: number;
  ankle: Pt;
  bootRot: number;
  knee: Pt;
  elbow: Pt;
  farHip: Pt;
  farSh: Pt;
  farKnee: Pt;
  farElbow: Pt;
};

/** Rider pose for t in [0, 1]: 0 = parked with the foot down, 1 = tucked in and riding. */
function pose(raw: number): Pose {
  const t = clamp(raw, 0, 1);
  const ft = clamp(t * 1.45, 0, 1); // the foot leads when setting off and lands last when stopping
  const bt = clamp((t - 0.12) / 0.88, 0, 1);
  const hip = { x: lerp(126, 122, bt), y: lerp(88, 87, bt) };
  const a = lerp(24, 54, bt) * DEG;
  const u = { x: Math.sin(a), y: -Math.cos(a) };
  const n = { x: -Math.cos(a), y: -Math.sin(a) };
  const sh = { x: hip.x + u.x * TORSO, y: hip.y + u.y * TORSO };
  const head = { x: sh.x + lerp(5, 16, bt), y: sh.y + lerp(-17.5, -9, bt) };
  const lift = Math.sin(Math.PI * ft);
  const ankle = {
    x: lerp(IDLE_ANKLE.x, RIDE_ANKLE.x, ft) - lift * 5,
    y: lerp(IDLE_ANKLE.y, RIDE_ANKLE.y, ft) - lift * 3,
  };
  const farHip = { x: hip.x + 3, y: hip.y - 1 };
  const farSh = { x: sh.x + 4, y: sh.y - 2 };
  return {
    hip,
    sh,
    u,
    n,
    head,
    headRot: lerp(0, 12, bt),
    ankle,
    bootRot: lerp(0, RIDE_BOOT, ft),
    knee: ik(hip, ankle, THIGH, SHIN, -1),
    elbow: ik(sh, GRIP, UPPER, FORE, 1),
    farHip,
    farSh,
    farKnee: ik(farHip, FAR_ANKLE, THIGH, SHIN, -1),
    farElbow: ik(farSh, FAR_GRIP, UPPER, FORE, 1),
  };
}

function torsoPath(q: Pose): string {
  return smooth(
    TORSO_PTS.map(([a, b]) => ({ x: q.hip.x + q.u.x * a + q.n.x * b, y: q.hip.y + q.u.y * a + q.n.y * b })),
  );
}

function neckPath(q: Pose): string {
  return capsule(
    { x: q.sh.x + q.u.x * 2, y: q.sh.y + q.u.y * 2 },
    { x: q.head.x - 3, y: q.head.y + 7 },
    6,
    5.5,
  );
}

/** Wheel spin period in seconds: 0.6 s at a crawl, down to 0.15 s at 80 km/h and above. */
const spinPeriod = (kmh: number) => 0.6 - 0.45 * clamp(kmh / 80, 0, 1);

/** CSS transform on an SVG element that behaves like the SVG transform attribute (origin 0,0). */
const svgT = (transform: MotionValue<string>) =>
  ({ transform, transformBox: "view-box", originX: 0, originY: 0 }) as const;

const SPOKE_ANGLES = [0, 72, 144, 216, 288];
const spokesPath = SPOKE_ANGLES.map((a) => {
  const p1 = rot({ x: 6.5, y: -2.2 }, a);
  const p2 = rot({ x: 25.2, y: -1.4 }, a);
  const p3 = rot({ x: 25.2, y: 1.4 }, a);
  const p4 = rot({ x: 6.5, y: 2.2 }, a);
  return `M${n1(p1.x)} ${n1(p1.y)}L${n1(p2.x)} ${n1(p2.y)}L${n1(p3.x)} ${n1(p3.y)}L${n1(p4.x)} ${n1(p4.y)}Z`;
}).join("");
const boltsPath = (r: number, size: number) =>
  SPOKE_ANGLES.map((a) => circle(rot({ x: r, y: 0 }, a + 36), size)).join("");

const STREAKS: [number, number, number][] = [
  [18, 62, 44],
  [100, 84, 34],
  [176, 52, 48],
  [250, 72, 38],
  [40, 120, 56],
  [146, 106, 30],
  [8, 96, 26],
  [286, 118, 34],
];

function Wheel({
  c,
  front,
  ids,
  spin,
  blur,
  spokeOpacity,
}: {
  c: Pt;
  front: boolean;
  ids: Record<string, string>;
  spin: MotionValue<string>;
  blur: MotionValue<number>;
  spokeOpacity: MotionValue<number>;
}) {
  return (
    <g transform={`translate(${c.x} ${c.y})`}>
      <path d={ring(27, TYRE_R)} fill={`url(#${ids.tyre})`} fillRule="evenodd" />
      <path d="M-31.5 12.5A34 34 0 0 1 -12.5 -31.5" fill="none" stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={2} strokeLinecap="round" />
      <path d={ring(24.6, 27.2)} fill={`url(#${ids.rim})`} fillRule="evenodd" />
      <motion.g style={svgT(spin)}>
        <motion.path d={spokesPath} fill="#2B2C31" style={{ opacity: spokeOpacity }} />
        {front ? (
          <>
            <path d={ring(12, 18.6)} fill={`url(#${ids.disc})`} fillRule="evenodd" stroke="#8C929C" strokeWidth={0.6} />
            <path d={boltsPath(15.3, 1.1)} fill="#7B818B" />
            <path d={boltsPath(9.5, 1.5)} fill="#5E636C" />
          </>
        ) : (
          <>
            <circle r={13.5} fill="#3A3B40" stroke="#26272B" strokeWidth={1} />
            <path d={boltsPath(8.6, 2.6)} fill="#1E1F23" />
          </>
        )}
      </motion.g>
      <motion.path d={ring(7, 24.6)} fill="#8E8E93" fillRule="evenodd" style={{ opacity: blur }} />
      <circle r={4.6} fill={`url(#${ids.rim})`} />
      <circle r={1.9} fill="#3A3B40" />
    </g>
  );
}

export default function BikeHero({ riding, speedKmh = 0, width = 168, className }: BikeHeroProps): JSX.Element {
  const reduce = useReducedMotion() ?? false;
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (name: string) => `bh${raw}-${name}`;
  const ids = {
    body: id("body"),
    tank: id("tank"),
    tail: id("tail"),
    graphite: id("graphite"),
    alu: id("alu"),
    tyre: id("tyre"),
    rim: id("rim"),
    disc: id("disc"),
    ti: id("ti"),
    jacket: id("jacket"),
    pants: id("pants"),
    farGear: id("fargear"),
    shell: id("shell"),
    visor: id("visor"),
    screen: id("screen"),
    beam: id("beam"),
    shadow: id("shadow"),
    red: id("red"),
    redGlow: id("redglow"),
    streak: id("streak"),
    fade: id("fade"),
    mask: id("mask"),
    fairClip: id("fairclip"),
  };

  // ---- Motion values ----
  const p = useSpring(riding ? 1 : 0, { stiffness: 110, damping: 20, mass: 1 });
  const dist = useMotionValue(0); // distance rolled, in viewBox units
  const spinSpeed = useMotionValue(0); // wheel speed, degrees per second
  const bounce = useMotionValue(0);
  const breath = useMotionValue(0);
  const turn = useMotionValue(0);

  const ridingRef = useRef(riding);
  const speedRef = useRef(speedKmh);
  const reduceRef = useRef(reduce);
  const velRef = useRef(0);
  useEffect(() => {
    ridingRef.current = riding;
    speedRef.current = speedKmh;
    reduceRef.current = reduce;
  }, [riding, speedKmh, reduce]);

  useEffect(() => {
    const target = riding ? 1 : 0;
    if (reduce) p.jump(target);
    else p.set(target);
  }, [riding, reduce, p]);

  // Idle life: breathing and the odd glance, only while parked.
  useEffect(() => {
    if (reduce) {
      breath.jump(0);
      turn.jump(0);
      return;
    }
    if (riding) {
      const a = animate(breath, 0, { duration: 0.4 });
      const b = animate(turn, 0, { duration: 0.4 });
      return () => {
        a.stop();
        b.stop();
      };
    }
    const a = animate(breath, [0, 1, 0], { duration: 3.5, ease: "easeInOut", repeat: Infinity });
    const b = animate(turn, [0, 0, 1, 1, 0, 0], {
      duration: 6.2,
      times: [0, 0.55, 0.64, 0.82, 0.91, 1],
      ease: "easeInOut",
      repeat: Infinity,
    });
    return () => {
      a.stop();
      b.stop();
    };
  }, [riding, reduce, breath, turn]);

  // Wheel spin, road travel and suspension, driven per frame without touching React state.
  useAnimationFrame((time, delta) => {
    if (reduceRef.current) {
      if (velRef.current !== 0) {
        velRef.current = 0;
        spinSpeed.set(0);
        bounce.set(0);
      }
      return;
    }
    const dt = Math.min(delta, 50) / 1000;
    const target = ridingRef.current ? 360 / spinPeriod(speedRef.current) : 0;
    let vel = velRef.current + (target - velRef.current) * Math.min(1, dt * 4);
    if (target === 0 && vel < 4) vel = 0;
    if (vel !== velRef.current) {
      velRef.current = vel;
      spinSpeed.set(vel);
    }
    if (vel > 0) dist.set(dist.get() + (vel / 360) * CIRC * dt);
    const amp = p.get();
    if (amp > 0.01) {
      const s = time / 1000;
      bounce.set(amp * (Math.sin(s * 2 * Math.PI * 1.7) * 0.8 + Math.sin(s * 2 * Math.PI * 2.9 + 1.3) * 0.45));
    } else if (bounce.get() !== 0) {
      bounce.set(0);
    }
  });

  // ---- Derived transforms and paths ----
  const wheelSpin = useTransform(dist, (d) => `rotate(${((d / TYRE_R / DEG) % 360).toFixed(2)}deg)`);
  const blur = useTransform(spinSpeed, [700, 2400], [0, 0.42], { clamp: true });
  const spokeOpacity = useTransform(spinSpeed, [700, 2400], [1, 0.45], { clamp: true });
  const dashT = useTransform(dist, (d) => `translate(${(-(d % DASH_PERIOD)).toFixed(2)}px, 0px)`);
  const streakT = useTransform(dist, (d) => `translate(${(-((d * 0.9) % VB_W)).toFixed(2)}px, 0px)`);
  const motionOpacity = useTransform(p, [0.15, 1], [0, 1], { clamp: true });
  const beamOpacity = useTransform(p, [0.3, 1], [0, 1], { clamp: true });
  const footShadowOpacity = useTransform(p, [0, 0.35], [1, 0], { clamp: true });
  const shadowT = useTransform(p, (v) => {
    const t = clamp(v, 0, 1);
    return `translate(${n1(SHADOW_O.x - 4 * t)}px, ${SHADOW_O.y}px) scale(${(1 + 0.08 * t).toFixed(3)}, ${(1 - 0.08 * t).toFixed(3)}) translate(${-SHADOW_O.x}px, ${-SHADOW_O.y}px)`;
  });
  const leanT = useTransform(p, (v) => {
    const a = -1.2 * (1 - clamp(v, 0, 1));
    return `translate(${LEAN_O.x}px, ${LEAN_O.y}px) rotate(${a.toFixed(3)}deg) translate(${-LEAN_O.x}px, ${-LEAN_O.y}px)`;
  });
  const bounceT = useTransform(bounce, (b) => `translate(0px, ${b.toFixed(2)}px)`);
  const torsoT = useTransform([p, breath], ([pv, bv]: number[]) => {
    const w = 1 - clamp(pv, 0, 1);
    return `translate(0px, ${(-bv * w).toFixed(2)}px)`;
  });
  const helmetT = useTransform([p, breath, turn], ([pv, bv, tv]: number[]) => {
    const q = pose(pv);
    const w = 1 - clamp(pv, 0, 1);
    const glance = tv * w;
    return (
      `translate(${n1(q.head.x)}px, ${(q.head.y - bv * w * 1.2).toFixed(2)}px) ` +
      `rotate(${(q.headRot + glance * 4).toFixed(2)}deg) scale(${(1 - glance * 0.06).toFixed(3)}, 1)`
    );
  });

  const torsoD = useTransform(p, (v) => torsoPath(pose(v)));
  const neckD = useTransform(p, (v) => neckPath(pose(v)));
  const backSheenD = useTransform(p, (v) => {
    const q = pose(v);
    const at = (a: number, b: number) => `${n1(q.hip.x + q.u.x * a + q.n.x * b)} ${n1(q.hip.y + q.u.y * a + q.n.y * b)}`;
    return `M${at(8, 12)}Q${at(30, 14.6)} ${at(48, 8.5)}`;
  });
  const shoulderD = useTransform(p, (v) => {
    const q = pose(v);
    return circle({ x: q.sh.x + q.n.x * 1.5 - q.u.x * 3, y: q.sh.y + q.n.y * 1.5 - q.u.y * 3 }, 6.5);
  });

  const thighD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.hip, q.knee, 10.5, 7.6);
  });
  const shinD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.knee, q.ankle, 7.4, 5.8);
  });
  const kneeD = useTransform(p, (v) => circle(pose(v).knee, 3.4));
  const bootD = useTransform(p, (v) => {
    const q = pose(v);
    return bootPath(q.ankle, q.bootRot);
  });
  const soleD = useTransform(p, (v) => {
    const q = pose(v);
    return solePath(q.ankle, q.bootRot);
  });
  const upperD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.sh, q.elbow, 7, 6);
  });
  const foreD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.elbow, GRIP, 6, 5);
  });
  const nearSheenD = useTransform(p, (v) => {
    const q = pose(v);
    return sheen(q.hip, q.knee, 10.5) + sheen(q.knee, q.ankle, 7.4) + sheen(q.sh, q.elbow, 7) + sheen(q.elbow, GRIP, 6);
  });

  const farThighD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.farHip, q.farKnee, 10, 7.2);
  });
  const farShinD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.farKnee, FAR_ANKLE, 7, 5.6);
  });
  const farUpperD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.farSh, q.farElbow, 6.6, 5.6);
  });
  const farForeD = useTransform(p, (v) => {
    const q = pose(v);
    return capsule(q.farElbow, FAR_GRIP, 5.6, 4.8);
  });
  const farBootD = bootPath(FAR_ANKLE, RIDE_BOOT);

  const height = Math.round((width * VB_H) / VB_W);
  const fairing =
    "M268 107C265 113 256 118 244 119.5L228 119.5A42 42 0 0 0 202 172L188 177C172 181 152 179 142 171" +
    "C146 158 152 142 164 130C176 120 192 110 208 98C216 92 226 86 236 84C252 86 263 95 268 107Z";

  return (
    <svg
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      width={width}
      height={height}
      className={className}
      role="img"
      aria-label={riding ? "Rider on a motorcycle, riding" : "Rider on a parked motorcycle, foot down"}
      style={{ display: "block", overflow: "visible" }}
    >
      <defs>
        <linearGradient id={ids.body} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.38" stopColor="#EEF0F3" />
          <stop offset="0.72" stopColor="#D2D6DD" />
          <stop offset="1" stopColor="#A9AFBB" />
        </linearGradient>
        <linearGradient id={ids.tank} x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.55" stopColor="#E9ECF0" />
          <stop offset="1" stopColor="#BCC2CC" />
        </linearGradient>
        <linearGradient id={ids.tail} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.5" stopColor="#E4E7EC" />
          <stop offset="1" stopColor="#B4BAC5" />
        </linearGradient>
        <linearGradient id={ids.graphite} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#55585F" />
          <stop offset="1" stopColor="#24262A" />
        </linearGradient>
        <linearGradient id={ids.alu} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E3E6EA" />
          <stop offset="0.5" stopColor="#B7BCC4" />
          <stop offset="1" stopColor="#80868F" />
        </linearGradient>
        <radialGradient id={ids.tyre} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.72" stopColor="#4A4B50" />
          <stop offset="0.8" stopColor="#2C2D30" />
          <stop offset="1" stopColor="#161618" />
        </radialGradient>
        <linearGradient id={ids.rim} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F2F3F5" />
          <stop offset="0.55" stopColor="#B9BEC6" />
          <stop offset="1" stopColor="#7E848E" />
        </linearGradient>
        <linearGradient id={ids.disc} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ECEEF1" />
          <stop offset="1" stopColor="#A3A9B3" />
        </linearGradient>
        <linearGradient id={ids.ti} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F1F2F4" />
          <stop offset="0.5" stopColor="#C3C8CF" />
          <stop offset="1" stopColor="#8A909A" />
        </linearGradient>
        <linearGradient id={ids.jacket} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5C5E66" />
          <stop offset="0.45" stopColor="#36373D" />
          <stop offset="1" stopColor="#1C1D21" />
        </linearGradient>
        <linearGradient id={ids.pants} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4A4C53" />
          <stop offset="1" stopColor="#202125" />
        </linearGradient>
        <linearGradient id={ids.farGear} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2E2F34" />
          <stop offset="1" stopColor="#151518" />
        </linearGradient>
        <linearGradient id={ids.shell} x1="0.1" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#6A6D76" />
          <stop offset="0.5" stopColor="#3A3C42" />
          <stop offset="1" stopColor="#1C1D21" />
        </linearGradient>
        <linearGradient id={ids.visor} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#4A5466" />
          <stop offset="0.5" stopColor="#1C2028" />
          <stop offset="1" stopColor="#0B0B0F" />
        </linearGradient>
        <linearGradient id={ids.screen} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#4A5566" stopOpacity="0.7" />
          <stop offset="1" stopColor="#B4BECC" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id={ids.beam} gradientUnits="userSpaceOnUse" x1="262" y1="0" x2="326" y2="0">
          <stop offset="0" stopColor="#6FB1FF" stopOpacity="0.55" />
          <stop offset="0.4" stopColor="#A6CEFF" stopOpacity="0.28" />
          <stop offset="1" stopColor="#D6E8FF" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={ids.shadow} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#0B0B0F" stopOpacity="0.3" />
          <stop offset="0.6" stopColor="#0B0B0F" stopOpacity="0.12" />
          <stop offset="1" stopColor="#0B0B0F" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ids.red} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FF7A70" />
          <stop offset="1" stopColor="#E0281F" />
        </linearGradient>
        <radialGradient id={ids.redGlow} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FF3B30" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FF3B30" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ids.streak} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#A7AEBA" stopOpacity="0" />
          <stop offset="0.35" stopColor="#A7AEBA" stopOpacity="0.75" />
          <stop offset="1" stopColor="#A7AEBA" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.fade} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={VB_W} y2="0">
          <stop offset="0" stopColor="#000" />
          <stop offset="0.16" stopColor="#FFF" />
          <stop offset="0.84" stopColor="#FFF" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <mask id={ids.mask} maskUnits="userSpaceOnUse" x="0" y="0" width={VB_W} height={VB_H}>
          <rect width={VB_W} height={VB_H} fill={`url(#${ids.fade})`} />
        </mask>
        <clipPath id={ids.fairClip}>
          <path d={fairing} />
        </clipPath>
      </defs>

      {/* Ground: shadow, line, and the road that slides past while riding */}
      <motion.g style={svgT(shadowT)}>
        <ellipse cx={SHADOW_O.x} cy={SHADOW_O.y} rx={124} ry={7} fill={`url(#${ids.shadow})`} />
        <ellipse cx={REAR.x} cy={GROUND + 0.5} rx={26} ry={3} fill={`url(#${ids.shadow})`} />
        <ellipse cx={FRONT.x} cy={GROUND + 0.5} rx={26} ry={3} fill={`url(#${ids.shadow})`} />
      </motion.g>
      <motion.ellipse
        cx={IDLE_ANKLE.x + 5}
        cy={GROUND + 0.5}
        rx={14}
        ry={2.4}
        fill={`url(#${ids.shadow})`}
        style={{ opacity: footShadowOpacity }}
      />
      <g mask={`url(#${ids.mask})`}>
        <rect x={0} y={GROUND - 0.5} width={VB_W} height={1} fill="#0B0B0F" fillOpacity={0.1} />
        <motion.g style={{ opacity: motionOpacity }}>
          <motion.g style={svgT(dashT)}>
            {Array.from({ length: Math.ceil(VB_W / DASH_PERIOD) + 2 }, (_, i) => (
              <rect key={i} x={i * DASH_PERIOD} y={205} width={20} height={2.4} rx={1.2} fill="#8E8E93" fillOpacity={0.45} />
            ))}
          </motion.g>
          <motion.g style={svgT(streakT)}>
            {[0, VB_W].flatMap((off) =>
              STREAKS.map(([x, y, w]) => (
                <rect key={`${off}-${x}-${y}`} x={x + off} y={y} width={w} height={2} rx={1} fill={`url(#${ids.streak})`} />
              )),
            )}
          </motion.g>
        </motion.g>
      </g>

      {/* Bike and rider, leaning a touch onto the planted foot when parked */}
      <motion.g style={svgT(leanT)}>
        <Wheel c={REAR} front={false} ids={ids} spin={wheelSpin} blur={blur} spokeOpacity={spokeOpacity} />
        <Wheel c={FRONT} front ids={ids} spin={wheelSpin} blur={blur} spokeOpacity={spokeOpacity} />

        <motion.g style={svgT(bounceT)}>
          {/* Headlight beam */}
          <motion.path d="M262 103L330 84L330 138L262 109Z" fill={`url(#${ids.beam})`} style={{ opacity: beamOpacity }} />

          {/* Far-side limbs, mostly hidden behind the bike */}
          <path d={farBootD} fill="#151518" />
          <motion.path d={farShinD} fill={`url(#${ids.farGear})`} />
          <motion.path d={farThighD} fill={`url(#${ids.farGear})`} />
          <motion.path d={farUpperD} fill={`url(#${ids.farGear})`} />
          <motion.path d={farForeD} fill={`url(#${ids.farGear})`} />
          <circle cx={FAR_GRIP.x} cy={FAR_GRIP.y} r={4.8} fill="#151518" />

          {/* Chain, exhaust header, engine and frame */}
          <path d="M80 145.5L146 141M80 172.5L146 151" stroke="#3A3B40" strokeWidth={2.2} strokeLinecap="round" />
          <path
            d="M200 150C201 166 196 178 182 182C166 186 150 182 140 172C132 164 128 156 124 150"
            fill="none"
            stroke="#5A5D64"
            strokeWidth={5}
            strokeLinecap="round"
          />
          <path d="M108 100L152 98L206 104L196 150L170 170L140 168L124 150L112 124Z" fill={`url(#${ids.graphite})`} />
          <circle cx={146} cy={146} r={5.5} fill="#2B2C31" />
          <path d="M137 120L156 111L159 126L151 151L135 151Z" fill={`url(#${ids.alu})`} />
          <circle cx={147} cy={138} r={8} fill="#5E626B" />
          <path d="M141.5 134A8 8 0 0 1 152 132.5" fill="none" stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={1.4} strokeLinecap="round" />

          {/* Swingarm */}
          <path d={capsule({ x: 143, y: 146 }, REAR, 6.2, 4.6)} fill={`url(#${ids.alu})`} stroke="#6B717A" strokeWidth={0.6} />
          <circle cx={143} cy={146} r={3.4} fill="#D9DCE1" stroke="#7E848E" strokeWidth={0.8} />
          <circle cx={REAR.x} cy={REAR.y} r={3.6} fill="#D9DCE1" stroke="#7E848E" strokeWidth={0.8} />

          {/* Exhaust canister */}
          <path d={capsule({ x: 131, y: 153 }, { x: 98, y: 138.5 }, 5.2, 6.4)} fill={`url(#${ids.ti})`} stroke="#7E848E" strokeWidth={0.6} />
          <ellipse cx={96.5} cy={137.8} rx={3.2} ry={5.6} transform="rotate(-24 96.5 137.8)" fill="#2B2C31" />
          <ellipse cx={96.2} cy={137.7} rx={1.6} ry={3} transform="rotate(-24 96.2 137.7)" fill="#0B0B0F" />

          {/* Front end: fender, caliper, fork */}
          <path
            d="M215.5 125.1A43 43 0 0 1 275.9 132.5L271.9 133.9A39 39 0 0 0 219.6 127.1Z"
            fill={`url(#${ids.body})`}
            stroke="#0B0B0F"
            strokeOpacity={0.12}
            strokeWidth={0.8}
          />
          <rect x={224.6} y={144} width={7} height={14} rx={3} transform="rotate(30 228.1 151)" fill={`url(#${ids.red})`} />
          <path d="M218 98L229.5 127" stroke={`url(#${ids.alu})`} strokeWidth={6.5} strokeLinecap="round" />
          <path d="M228 123L242 159" stroke="#34353A" strokeWidth={8.5} strokeLinecap="round" />
          <path d="M226.6 124.5L238.6 155" stroke="#FFFFFF" strokeOpacity={0.18} strokeWidth={1.6} strokeLinecap="round" />
          <circle cx={FRONT.x} cy={FRONT.y} r={3.8} fill="#D9DCE1" stroke="#7E848E" strokeWidth={0.8} />

          {/* Tail section, tail light, seat */}
          <path
            d="M150 98L114 96C96 93 79 87 63 81C61 82 60 84 61 86C75 97 94 108 116 116C128 118 140 114 150 110Z"
            fill={`url(#${ids.tail})`}
            stroke="#0B0B0F"
            strokeOpacity={0.1}
            strokeWidth={0.8}
          />
          <circle cx={64} cy={85} r={11} fill={`url(#${ids.redGlow})`} />
          <path d="M60.6 82.2L69 85L68 89L62 87Z" fill={`url(#${ids.red})`} />
          <path d="M152 96C140 92 122 91.5 106 93.5C103.5 95 103.5 98.5 106 99.6C122 101 140 101.6 152 102Z" fill="#2A2B30" />
          <path d="M108 94.4C122 92.8 138 93 150 96" fill="none" stroke="#FFFFFF" strokeOpacity={0.2} strokeWidth={1.2} strokeLinecap="round" />

          {/* Fairing */}
          <path d={fairing} fill={`url(#${ids.body})`} stroke="#0B0B0F" strokeOpacity={0.12} strokeWidth={0.8} />
          <g clipPath={`url(#${ids.fairClip})`}>
            <path d="M128 164L214 146L214 200L128 200Z" fill={`url(#${ids.graphite})`} />
            <path d="M128 164L214 146" stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={1} />
          </g>
          <path d="M224 122C216 124 208 128 202 134L205 135.6C211 130.6 218 127.6 225.6 125.4Z" fill="#2A2B30" fillOpacity={0.85} />
          <path d="M240 90C250 92 258 98 262 104" fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" />
          <path
            d="M257 112C238 115 216 117 198 125C184 131 170 139 160 149"
            fill="none"
            stroke="#007AFF"
            strokeWidth={3}
            strokeLinecap="round"
          />

          {/* Headlight */}
          <path
            d="M245 99.5C252 100.5 259 102.5 265.5 106C265 107.8 263.5 108.6 261.5 108.2C256 106.6 250.5 105 245.5 104C244.3 102.5 244.3 100.8 245 99.5Z"
            fill="#16171A"
          />
          <motion.path
            d="M248 102C253.5 102.7 258.5 104.2 262.5 106.2"
            fill="none"
            stroke="#9FCBFF"
            strokeWidth={4}
            strokeLinecap="round"
            style={{ opacity: beamOpacity }}
          />
          <path d="M248 102C253.5 102.7 258.5 104.2 262.5 106.2" fill="none" stroke="#FFFFFF" strokeWidth={1.4} strokeLinecap="round" />

          {/* Windscreen and mirror */}
          <path
            d="M238 86C230 76 220 68 210 63C207.5 62 206 64 206.5 66.5C208 74 209 82 209 90Z"
            fill={`url(#${ids.screen})`}
            stroke="#0B0B0F"
            strokeOpacity={0.14}
            strokeWidth={0.8}
          />
          <path d="M235.5 83.5C228 75 219 68.4 210.6 63.8" fill="none" stroke="#FFFFFF" strokeOpacity={0.75} strokeWidth={1.2} strokeLinecap="round" />

          {/* Tank */}
          <path
            d="M212 92C205 82 188 77 170 80C159 82 152 88 150 96L151 106C168 110 190 108 207 101Z"
            fill={`url(#${ids.tank})`}
            stroke="#0B0B0F"
            strokeOpacity={0.12}
            strokeWidth={0.8}
          />
          <path d="M152 100C168 104 188 103 205 97L207 101C190 108 168 110 151 106Z" fill="#8E95A1" fillOpacity={0.35} />
          <path d="M163 84C176 80 192 80.5 204 87" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" />

          {/* Clip-on and near footpeg */}
          <path d="M215 90L203 85" stroke="#2A2B30" strokeWidth={3.4} strokeLinecap="round" />
          <path d="M140 137L132 146" stroke="#9AA0AA" strokeWidth={3} strokeLinecap="round" />
          <circle cx={PEG.x} cy={PEG.y} r={2.8} fill="#6E6E73" />

          {/* Rider: torso (breathes while parked) */}
          <motion.g style={svgT(torsoT)}>
            <motion.path d={neckD} fill="#26272B" />
            <motion.path d={torsoD} fill={`url(#${ids.jacket})`} />
            <motion.path d={shoulderD} fill="#6C6F77" fillOpacity={0.55} />
            <motion.path d={backSheenD} fill="none" stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={2} strokeLinecap="round" />
          </motion.g>

          {/* Near leg */}
          <motion.path d={thighD} fill={`url(#${ids.pants})`} />
          <motion.path d={shinD} fill={`url(#${ids.pants})`} />
          <motion.path d={kneeD} fill="#8E939C" />
          <motion.path d={bootD} fill="#18191C" />
          <motion.path d={soleD} stroke="#8E8E93" strokeWidth={1.8} strokeLinecap="round" fill="none" />

          {/* Near arm and glove */}
          <motion.path d={upperD} fill={`url(#${ids.jacket})`} />
          <motion.path d={foreD} fill={`url(#${ids.jacket})`} />
          <motion.path d={nearSheenD} fill="none" stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={1.6} strokeLinecap="round" />
          <circle cx={GRIP.x} cy={GRIP.y} r={5.2} fill="#18191C" />
          <path d="M200 81.6A5 5 0 0 1 207 83" fill="none" stroke="#8E939C" strokeWidth={1.6} strokeLinecap="round" />

          {/* Helmet */}
          <motion.g style={svgT(helmetT)}>
            <path
              d="M-15.5 2C-16.5 -10 -6.5 -17 4 -16.2C12 -15.5 17.5 -8 17.5 0C17.5 6 16.2 10.5 13 13.4L4 15.4C-4 16.4 -12.5 13 -15.5 2Z"
              fill={`url(#${ids.shell})`}
            />
            <path d="M0.5 -10.2C9 -10.8 15.8 -6 17.6 1.4C16.2 5 10 6.6 2.6 5.6C-1 2 -1.4 -6 0.5 -10.2Z" fill={`url(#${ids.visor})`} />
            <path d="M3.4 -8.2C8.6 -8.6 13 -5.8 15.2 -2.2" fill="none" stroke="#FFFFFF" strokeOpacity={0.8} strokeWidth={1.4} strokeLinecap="round" />
            <path d="M-13.8 0.5C-12 -8 -5 -13.4 3 -13.6" fill="none" stroke="#007AFF" strokeWidth={1.8} strokeLinecap="round" />
            <ellipse cx={-5} cy={-11} rx={6} ry={2.4} transform="rotate(-22 -5 -11)" fill="#FFFFFF" fillOpacity={0.42} />
            <path d="M5 10.5L12 9" stroke="#8E939C" strokeWidth={1.4} strokeLinecap="round" />
          </motion.g>
        </motion.g>
      </motion.g>
    </svg>
  );
}
