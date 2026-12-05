import type { MetadataRoute } from "next";

// Lets phones install the site as an app (Add to Home Screen on iPhone, Install on Android).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "BuddyRide",
    short_name: "BuddyRide",
    description: "Your riding companion: crash detection, voice navigation and music for two-wheeler riders.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#eef1f7",
    theme_color: "#eef1f7",
    categories: ["navigation", "travel", "health"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
