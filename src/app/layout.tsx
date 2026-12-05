import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { AppProvider } from "@/components/AppProvider";
import { Boot } from "@/components/Boot";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const display = Instrument_Serif({ variable: "--font-display", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "BuddyRide",
  description: "Crash detection and emergency response for two-wheeler riders",
  applicationName: "BuddyRide",
  // iPhone: Add to Home Screen opens full screen with its own icon and name.
  appleWebApp: { capable: true, title: "BuddyRide", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  themeColor: "#eef1f7",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Inside the Android/iOS app there is no server to send security headers, so the
// screens carry their own content policy: they may only talk to the hosted API.
const appCsp =
  process.env.BUILD_TARGET === "app"
    ? [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.mzstatic.com https://i.scdn.co",
        `media-src 'self' blob: data: ${process.env.NEXT_PUBLIC_API_BASE ?? ""} https://*.apple.com https://*.mzstatic.com`,
        `connect-src 'self' ${process.env.NEXT_PUBLIC_API_BASE ?? ""} ${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""} https://api.spotify.com https://accounts.spotify.com`,
        "font-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join("; ")
    : null;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${display.variable}`}>
      {appCsp && (
        <head>
          <meta httpEquiv="Content-Security-Policy" content={appCsp} />
        </head>
      )}
      <body>
        <AppProvider>{children}</AppProvider>
        <Boot />
      </body>
    </html>
  );
}
