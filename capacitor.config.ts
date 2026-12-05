import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The Android app is a secure shell around the hosted site. The API keys live only on
 * the server (Vercel environment variables); nothing secret is packed into the APK.
 * APP_URL is the https address of the deployment, set when building.
 */
const url = process.env.APP_URL || "https://accidiox.vercel.app";
const host = new URL(url).host;

const config: CapacitorConfig = {
  appId: "com.titans.accidiox",
  appName: "BuddyRide",
  webDir: "native-shell",
  server: {
    url,
    // Shown when the phone is offline or the server can't be reached.
    errorPath: "index.html",
    androidScheme: "https",
    cleartext: false,
    // Only our own site opens inside the app; WhatsApp, Maps and the rest go to their own apps.
    allowNavigation: [host],
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: "#090a08",
  },
};

export default config;
