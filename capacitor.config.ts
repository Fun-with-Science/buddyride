import type { CapacitorConfig } from "@capacitor/cli";

/**
 * BuddyRide for Android and iOS. The screens are packed inside the app (built with
 * `npm run build:app` into ./out), so it opens instantly and keeps its UI offline.
 * Rider's AI, voice, music search and SOS go to the hosted API; the API keys live only
 * on the server (Vercel environment variables), never in the app.
 */
const config: CapacitorConfig = {
  appId: "com.titans.accidiox",
  appName: "BuddyRide",
  webDir: "out",
  server: {
    androidScheme: "https",
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: "#eef1f7",
  },
  ios: {
    backgroundColor: "#eef1f7",
    contentInset: "never",
    // Keeps the page from rubber-banding; the app scrolls its own panels.
    scrollEnabled: false,
  },
  plugins: {
    // Light app: dark status-bar icons, so the clock and battery stay visible.
    SystemBars: { style: "LIGHT" },
    SplashScreen: { launchShowDuration: 250, backgroundColor: "#eef1f7", showSpinner: false },
  },
};

export default config;
