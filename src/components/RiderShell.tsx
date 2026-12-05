"use client";

import type { ReactNode } from "react";
import { DynamicIsland } from "./DynamicIsland";
import { CompanionButton, CompanionSheet } from "./Companion";
import { NotificationsSheet } from "./Notifications";
import { useApp } from "./AppProvider";
import { AuthScreen, Onboarding } from "./Welcome";

/**
 * Phone frame shared by the rider screens: island on top, companion orb, companion sheet.
 * Riders sign in (or register) and finish onboarding before they see the app.
 */
export function RiderShell({ children, orbBottom = 98 }: { children: ReactNode; orbBottom?: number }) {
  const { auth } = useApp();
  if (auth.status !== "ready") {
    return (
      <div className="phone-wrap">
        <div className="phone">
          {auth.status === "signedOut" && <AuthScreen />}
          {auth.status === "onboarding" && <Onboarding />}
        </div>
      </div>
    );
  }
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
