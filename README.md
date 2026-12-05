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

## Hosting and the Android app

The keys for Claude (OpenRouter) and Hey Koala stay on the server. The browser and the
Android app only ever call our own `/api/*` routes, which add the keys server-side.

**Hosted on Vercel.** The keys are set as Vercel environment variables (`OPENROUTER_API_KEY`,
`COMPANION_MODEL`, `HEYKOALA_API_KEY`), never in the code. Crash incidents are kept in Redis
when `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set (Vercel → Storage → Upstash Redis);
without them they live in memory, which is fine on a laptop but not on Vercel.

**Android APK** (`android/`, built with Capacitor). The APK is a shell that opens the hosted
site, so nothing secret is packed inside it. What the shell adds:

- Voice input through Android's speech service (WebViews have no speech recognition).
- WhatsApp, YouTube Music, Google Maps and phone links open in their own apps.
- HTTPS only, system certificates only, no app-data backup, release build minified and signed.
- An offline screen (`native-shell/index.html`) when the server can't be reached.

Build it (needs JDK 21 and the Android SDK; this laptop has them in `%USERPROFILE%\AndroidBuild`):

```powershell
$env:APP_URL = "https://<your-deployment>.vercel.app"; npx.cmd cap sync android
```
```powershell
cd android; .\gradlew.bat assembleRelease
```

The APK lands in `android/app/build/outputs/apk/release/`. The signing key is
`%USERPROFILE%\AndroidBuild\accidiox-release.jks` with its passwords in `keystore.properties`
next to it. Back both up: an update must be signed with the same key.

**Security in the server:** a per-device rate limit on the paid routes (companion, voice,
music, navigation, incidents), input length limits, a Content Security Policy, no framing,
and a Permissions-Policy that allows only location, microphone and motion sensors.
