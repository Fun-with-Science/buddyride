# Accidiox v2

Crash detection and emergency response for two-wheeler riders. This version runs entirely in software: the rider's phone, mounted on the handlebar, replaces the Accidiox hardware (**Phone Mode**).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3100.

| Screen | URL | Who uses it |
|---|---|---|
| Rider app | `/` | The rider, on their phone |
| Crash countdown | `/crash` | Opens by itself after a crash |
| Family tracking | `/track/<id>` | The link sent to family |
| Hospital console | `/hospital` | Hospital emergency desk, on a laptop |

## Try the whole flow on one laptop

1. Open `/` and drag **Slide to start ride** to the right. A plain tap does nothing, so a ride can't start by accident.
2. Tap **Test crash alert** under the slider. On a phone, holding the phone on its side for 10 seconds does the same thing.
3. Let the 15-second countdown run out, or tap **Send help now**.
4. Open `/hospital` in a second tab. The alert appears within 3 seconds. Tap **Accept & dispatch ambulance**.
5. Back on the crash screen, open the family tracking page. It shows the hospital, the ETA and the moving ambulance.

## How crash detection works

`src/hooks/usePhoneMode.ts` reads the phone's motion sensor. It uses the same rule as the firmware: past **85°** for **10 s** counts as a crash, and dropping back under **55°** resets the timer. Motion sensors need HTTPS on a real phone; `localhost` works on the laptop.

## What is real and what is a stand-in

| Part | Now | Next |
|---|---|---|
| Tilt detection, GPS, battery | Real phone sensors | — |
| Voice check ("I'm safe") | Browser speech recognition (Chrome) | Hey Koala Voice API |
| Trauma summary | Rule-based (`src/lib/summary.ts`) | AWS Bedrock, same output shape |
| Data | In memory; resets when the server restarts (`src/lib/store.ts`) | PostgreSQL + Prisma, same functions |
| Map | One drawn city map (`public/map/city.jpg`) | Live map with real streets |
| WhatsApp to family | Shown on screen only | WhatsApp Cloud API |
| Rider profile | Fixed in `src/lib/profile.ts` | Sign-up and profile in the database |

## Project layout

```
src/app/            screens and API routes (/api/incidents)
src/components/     TabBar, SlideToStart, CityMap, Icon
src/hooks/          Phone Mode, voice check, GPS, battery, polling
src/lib/            types, rider profile, incident store, summary
```

## Hosting, iPhone and the Android app

The keys for Claude (OpenRouter) and Hey Koala stay on the server. The website and the
apps only ever call our own `/api/*` routes, which add the keys server-side.

**Hosted on Vercel** (https://buddyride-rho.vercel.app, deploys on every push to `main`).
The keys are Vercel environment variables (`OPENROUTER_API_KEY`, `COMPANION_MODEL`,
`HEYKOALA_API_KEY`), never in the code. Crash incidents are kept in Redis when
`KV_REST_API_URL` and `KV_REST_API_TOKEN` are set (Vercel → Storage → Upstash Redis);
without them they live in memory, which is fine on a laptop but not on Vercel.

**iPhone (web app).** Open the site in Safari → Share → Add to Home Screen. It installs as
"BuddyRide" with its own icon, opens full screen, and keeps clear of the notch, Dynamic
Island and home bar (iPhone 13 to 17). Motion and microphone work after the first tap.

**One codebase, two builds** (`next.config.ts`):

- `npm run build`: the website, with the API routes. This is what Vercel runs.
- `npm run build:app`: only the screens, exported to `out/` and copied into the Android
  and iOS projects. Route files are left out, so no server code or keys go into an app.
  The screens call the hosted API (`API_BASE`, default the Vercel address), which allows
  the apps' origins through `src/proxy.ts`.

**Android app** (`android/`, Capacitor). The screens are inside the APK, so it opens
instantly and works without a connection (Rider, music and SOS need one). On top of the
website it adds:

- Crash detection that keeps running with the screen off or another app open: a foreground
  service (`CrashGuardService.java`) watches the motion sensor during a ride, with a
  "Ride in progress" notification, and raises a loud alarm notification after a fall.
- Voice input through Android's speech service.
- WhatsApp, YouTube Music, Google Maps and phone links open in their own apps.
- HTTPS only, system certificates only, no app-data backup, release build minified and signed.

Build it (needs JDK 21 and the Android SDK; this laptop has them in `%USERPROFILE%AndroidBuild`):

```powershell
npm run build:app
```
```powershell
cd android; .gradlew.bat assembleRelease
```

The APK lands in `android/app/build/outputs/apk/release/`. The signing key is
`%USERPROFILE%AndroidBuildaccidiox-release.jks` with its passwords in `keystore.properties`
next to it. Back both up: an update must be signed with the same key.

**iOS app** (`ios/`, Capacitor). The project is ready: name, icon, launch screen, portrait
only, and the permission messages for microphone, speech, location and motion. Building it
needs a Mac with Xcode and an Apple Developer account: run `npm run build:app`, then
`npx cap open ios`, pick your team under Signing, and Archive → upload to TestFlight.
On iOS, crash detection runs while the app is open (no background service yet).

**Security in the server:** a per-device rate limit on the paid routes (companion, voice,
music, navigation, incidents), input length limits, a Content Security Policy, no framing,
and a Permissions-Policy that allows only location, microphone and motion sensors.
