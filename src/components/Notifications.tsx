"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useApp, type Notice } from "./AppProvider";
import { Icon, type IconName } from "./Icon";
import { Orb } from "./Depth";

const KIND: Record<Notice["kind"], { icon: IconName; bg: string; color: string }> = {
  alert: { icon: "siren", bg: "rgba(255, 59, 48, .15)", color: "#ff3b30" },
  companion: { icon: "mic", bg: "rgba(0, 122, 255, .12)", color: "var(--accent)" },
  system: { icon: "shield", bg: "rgba(120,170,255,.13)", color: "#9cc0ff" },
  ride: { icon: "bike", bg: "rgba(0, 122, 255, .12)", color: "var(--accent)" },
};

function when(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** The list itself, shared by the bell's sheet and the /notifications page. */
export function NotificationList({ onPick }: { onPick?: () => void }) {
  const app = useApp();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {app.notices.length === 0 && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "40px 20px", textAlign: "center" }}>
          <Orb size={64} />
          <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)" }}>Nothing here yet. Ride alerts and check-ins from {app.prefs.companionName} appear here.</p>
        </div>
      )}
      <AnimatePresence initial={false}>
        {app.notices.map((n, i) => {
          const k = KIND[n.kind];
          const body = (
            <>
              <span style={{ width: 38, height: 38, borderRadius: 12, background: k.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Icon name={k.icon} size={18} color={k.color} />
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>{n.title}</span>
                  <span className="mono" style={{ fontSize: 8.5, color: "var(--dim)", flexShrink: 0, paddingTop: 3 }}>{when(n.at)}</span>
                </div>
                <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--muted)" }}>{n.body}</span>
              </div>
              {!n.read && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--accent)", flexShrink: 0, alignSelf: "center", boxShadow: "0 0 10px rgba(0, 122, 255, .8)" }} />}
            </>
          );
          const style: React.CSSProperties = { borderRadius: 20, padding: "12px 14px", display: "flex", gap: 12, alignItems: "flex-start", color: "var(--text)", opacity: n.read ? 0.72 : 1, textDecoration: "none" };
          return (
            <motion.div key={n.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ delay: Math.min(i, 8) * 0.03 }}>
              {n.href ? <Link href={n.href} className="neu" style={style} onClick={onPick}>{body}</Link> : <div className="neu" style={style}>{body}</div>}
            </motion.div>
          );
        })}
      </AnimatePresence>
      {app.notices.length > 0 && <button type="button" className="neu-btn" onClick={app.clearNotices} style={{ height: 42, borderRadius: 999, color: "var(--dim)", fontSize: 12.5, marginTop: 6 }}>Clear all</button>}
    </div>
  );
}

/** Opens instantly from the bell, drops down over the current screen. */
export function NotificationsSheet() {
  const app = useApp();
  const open = app.noticesOpen;
  const close = () => app.setNoticesOpen(false);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && app.setNoticesOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, app]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div key="notices" style={{ position: "absolute", inset: 0, zIndex: 45 }} initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
          <motion.div
            onClick={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            style={{ position: "absolute", inset: 0, background: "rgba(238, 241, 247, .55)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" }}
          />
          <motion.section
            role="dialog"
            aria-label="Notifications"
            initial={{ y: "-104%" }}
            animate={{ y: 0 }}
            exit={{ y: "-104%" }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.5, bottom: 0.05 }}
            onDragEnd={(_, i) => { if (i.offset.y < -60 || i.velocity.y < -400) close(); }}
            style={{ position: "absolute", left: 0, right: 0, top: 0, maxHeight: "82%", display: "flex", flexDirection: "column", borderRadius: "0 0 30px 30px", background: "linear-gradient(180deg,#ffffff,#10120d)", boxShadow: "0 24px 60px rgba(0,0,0,.6), inset 0 -1px 0 rgba(255,255,255,.06)" }}
          >
            <div style={{ padding: "54px 16px 12px", display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>{app.unread ? `${app.unread} unread` : "All caught up"}</span>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-.03em" }}>Notifications</h2>
              </div>
              {app.unread > 0 && <button type="button" className="neu-btn" onClick={app.markAllRead} style={{ height: 34, padding: "0 12px", borderRadius: 999, color: "var(--accent)", fontSize: 12 }}>Mark all read</button>}
              <button type="button" className="neu-btn icon-btn" aria-label="Close notifications" onClick={close}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <div className="no-bar" style={{ overflowY: "auto", padding: "2px 16px 10px" }} onPointerDown={(e) => e.stopPropagation()}>
              <NotificationList onPick={close} />
            </div>
            <div style={{ display: "flex", justifyContent: "center", padding: "6px 0 10px", cursor: "grab" }} aria-hidden="true">
              <span style={{ width: 40, height: 4, borderRadius: 4, background: "rgba(255,255,255,.18)" }} />
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
