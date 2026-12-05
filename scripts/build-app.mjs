// Builds the screens for the Android/iOS app and copies them into the native projects.
//   npm run build:app                      -> talks to https://buddyride-rho.vercel.app
//   API_BASE=http://localhost:3100 npm run build:app   -> talks to a local dev server
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

const apiBase = process.env.API_BASE || "https://buddyride-rho.vercel.app";
const env = { ...process.env, BUILD_TARGET: "app", NEXT_PUBLIC_API_BASE: apiBase };
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", env, shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

rmSync("out", { recursive: true, force: true });
console.log(`Building app screens (API: ${apiBase})`);
run("npx", ["next", "build"]);
if (!process.argv.includes("--no-sync")) run("npx", ["cap", "sync"]);
