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
    backgroundColor: "#090a08",
  },
  ios: {
    backgroundColor: "#090a08",
    contentInset: "never",
    // Keeps the page from rubber-banding; the app scrolls its own panels.
    scrollEnabled: false,
  },
};

export default config;
