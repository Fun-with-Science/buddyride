"use client";

import type { ReactNode } from "react";
import { DynamicIsland } from "./DynamicIsland";
import { CompanionButton, CompanionSheet } from "./Companion";
import { NotificationsSheet } from "./Notifications";

/** Phone frame shared by the rider screens: island on top, companion orb, companion sheet. */
export function RiderShell({ children, orbBottom = 98 }: { children: ReactNode; orbBottom?: number }) {
  return (
    <div className="phone-wrap">
      <div className="phone">
        {children}
        <CompanionButton bottom={orbBottom} />
        <NotificationsSheet />
        <CompanionSheet />
        <DynamicIsland />
      </div>
    </div>
  );
}
