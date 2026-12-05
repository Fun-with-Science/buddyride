"use client";

import Link from "next/link";
import { RiderShell } from "@/components/RiderShell";
import { useApp } from "@/components/AppProvider";
import { Icon } from "@/components/Icon";
import { NotificationList } from "@/components/Notifications";

export default function NotificationsPage() {
  const app = useApp();
  return (
    <RiderShell orbBottom={24}>
      <div className="screen" style={{ paddingBottom: 100 }}>
        <div style={{ padding: "58px 16px 14px", display: "flex", alignItems: "center", gap: 12 }}>
          <Link href="/" className="neu-btn icon-btn" aria-label="Back"><Icon name="chevronLeft" size={20} /></Link>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
            <span className="mono" style={{ fontSize: 9, color: "var(--dim)" }}>{app.unread ? `${app.unread} unread` : "All caught up"}</span>
            <h1 style={{ margin: 0, fontSize: 25, fontWeight: 600, letterSpacing: "-.035em" }}>Notifications</h1>
          </div>
          {app.unread > 0 && <button type="button" className="neu-btn" onClick={app.markAllRead} style={{ height: 34, padding: "0 12px", borderRadius: 999, color: "var(--accent)", fontSize: 12 }}>Mark all read</button>}
        </div>
        <div style={{ padding: "0 16px" }}>
          <NotificationList />
        </div>
      </div>
    </RiderShell>
  );
}
