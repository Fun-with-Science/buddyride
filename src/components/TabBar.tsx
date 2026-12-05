"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon, type IconName } from "./Icon";

export type TabKey = "home" | "rides" | "map" | "family" | "account";

const TABS: { key: TabKey; label: string; icon: IconName }[] = [
  { key: "home", label: "Home", icon: "home" },
  { key: "rides", label: "Rides", icon: "rides" },
  { key: "map", label: "Map", icon: "map" },
  { key: "family", label: "Family", icon: "family" },
  { key: "account", label: "Account", icon: "account" },
];

const spring = { type: "spring", stiffness: 360, damping: 30, mass: 0.9 } as const;

/**
 * Notched bottom bar. The tapped tab rises into the blue circle and the notch
 * slides underneath it.
 */
export function TabBar({ active, onChange }: { active: TabKey; onChange: (k: TabKey) => void }) {
  const ref = useRef<HTMLElement>(null);
  const [w, setW] = useState(366);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.offsetWidth));
    ro.observe(el);
    setW(el.offsetWidth);
    return () => ro.disconnect();
  }, []);

  const idx = Math.max(0, TABS.findIndex((t) => t.key === active));
  const colW = w / TABS.length;
  const cx = colW * idx + colW / 2;
  const activeIcon = TABS[idx].icon;

  return (
    <nav className="tabbar" ref={ref} aria-label="Main">
      <svg className="tabbar-bg" width={w} height={66} viewBox={`0 0 ${w} 66`} aria-hidden="true">
        <defs>
          <mask id="tabbar-notch" maskUnits="userSpaceOnUse" x={-2} y={-2} width={w + 4} height={70}>
            <rect x={-2} y={-2} width={w + 4} height={70} fill="#fff" />
            <motion.circle cy={0} r={35} fill="#000" initial={false} animate={{ cx }} transition={spring} />
          </mask>
        </defs>
        <rect x={0.5} y={0.5} width={w - 1} height={65} rx={24} fill="rgba(255,255,255,.9)" stroke="rgba(60,60,67,.08)" mask="url(#tabbar-notch)" />
      </svg>

      <motion.span className="tab-bubble" initial={false} animate={{ x: cx - 27 }} transition={spring}>
        <AnimatePresence initial={false}>
          <motion.span
            key={activeIcon}
            className="tab-bubble-icon"
            initial={{ y: 16, scale: 0.4, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1, transition: { ...spring, delay: 0.12 } }}
            exit={{ y: -8, scale: 0.4, opacity: 0, transition: { duration: 0.15 } }}
          >
            <Icon name={activeIcon} size={22} stroke={2.1} />
          </motion.span>
        </AnimatePresence>
      </motion.span>

      <div className="tabbar-tabs">
        {TABS.map((t) => {
          const on = t.key === active;
          return (
            <button
              key={t.key}
              type="button"
              className={`tab${on ? " on" : ""}`}
              onClick={() => onChange(t.key)}
              aria-current={on ? "page" : undefined}
            >
              <motion.span
                className="tab-ic"
                initial={false}
                animate={on ? { y: -30, scale: 0.5, opacity: 0 } : { y: 0, scale: 1, opacity: 1 }}
                transition={spring}
              >
                <Icon name={t.icon} size={20} />
              </motion.span>
              <motion.span initial={false} animate={{ y: on ? 7 : 0 }} transition={spring}>
                {t.label}
              </motion.span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
