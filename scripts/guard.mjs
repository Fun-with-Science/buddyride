// BuddyRide guardian: automatic security and health checks.
//   npm run guard                       checks the source, then the live site
//   npm run guard -- --url http://localhost:3100   checks another server
//   npm run guard -- --source           source checks only (no network)
// Exits 1 when something fails. Prints no secret values, ever.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const args = process.argv.slice(2);
const urlArg = args.indexOf("--url");
const BASE = (urlArg >= 0 ? args[urlArg + 1] : "https://buddyride-rho.vercel.app").replace(/\/$/, "");
const sourceOnly = args.includes("--source");
const root = process.cwd();

const results = [];
const check = (area, name, ok, detail = "") => results.push({ area, name, ok, detail });

const walk = (dir, out = []) => {
  for (const f of readdirSync(dir)) {
    if (["node_modules", ".next", "out", ".git", "android", "ios"].includes(f)) continue;
    const p = join(dir, f);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
};
const rel = (p) => relative(root, p).split(sep).join("/");

/* ------------------------------------------------------------ source checks */
const files = walk(join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f));

// 1. Every API route must be rate limited or admin-only (otherwise a script can drain the paid services).
const OPEN_OK = new Set(["src/app/api/status/route.ts"]);
for (const f of files.filter((f) => /api[\\/].*route\.ts$/.test(f))) {
  const r = rel(f);
  const src = readFileSync(f, "utf8");
  const guarded = /limit\(req/.test(src) || /isAdmin\(/.test(src) || OPEN_OK.has(r);
  check("source", `API route is rate limited or admin only: ${r}`, guarded);
}

// 2. Admin-only data must stay admin-only.
const inc = readFileSync(join(root, "src/app/api/incidents/route.ts"), "utf8");
check("source", "GET /api/incidents requires admin", /export async function GET[\s\S]{0,200}isAdmin\(req\)/.test(inc));
for (const [f, re, what] of [
  ["src/app/api/notify/route.ts", /verifyUser\(req\)[\s\S]*contactsOf\(uid\)/, "notify checks the rider and only texts their own saved contacts"],
  ["src/app/api/admin/assistant/route.ts", /isAdmin\(req\)/, "assistant requires admin"],
  ["src/app/api/admin/hospital/route.ts", /isAdmin\(req\)/, "bed editing requires admin"],
]) check("source", what, re.test(readFileSync(join(root, f), "utf8")));
const incId = readFileSync(join(root, "src/app/api/incidents/[id]/route.ts"), "utf8");
check("source", "accept/pass/arrive require admin", /action !== "cancel" && !isAdmin\(req\)/.test(incId));

// 3. No dangerous patterns in the code.
const bad = [
  [/dangerouslySetInnerHTML/, "dangerouslySetInnerHTML (XSS risk)"],
  [/\beval\(|new Function\(/, "eval / new Function"],
  [/process\.env\.(SUPABASE_SECRET_KEY|OPENROUTER_API_KEY|HEYKOALA_API_KEY|ADMIN_PASSWORD)/, "server secret read", (f) => !/src[\\/](app[\\/]api|lib[\\/]server|lib[\\/]store)/.test(f) && !/proxy\.ts$/.test(f)],
  [/NEXT_PUBLIC_[A-Z_]*(SECRET|SERVICE|PASSWORD)/, "secret exposed through a NEXT_PUBLIC_ variable"],
];
for (const [re, label, only] of bad) {
  const hits = files.filter((f) => re.test(readFileSync(f, "utf8")) && (!only || only(f))).map(rel);
  check("source", `no ${label}`, hits.length === 0, hits.join(", "));
}

// 4. Secrets must never be in git.
let tracked = "";
try { tracked = execSync("git ls-files", { encoding: "utf8" }); } catch { /* not a git checkout */ }
if (tracked) {
  const envFiles = tracked.split("\n").filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !/\.example$/.test(f));
  check("secrets", "no .env file is tracked by git", envFiles.length === 0, envFiles.join(", "));
  const patterns = /(sb_secret_[A-Za-z0-9_-]{16,}|sk-or-v1-[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC )?PRIVATE KEY-----|storePassword\s*=\s*\S+)/;
  const leaks = [];
  for (const f of tracked.split("\n").filter(Boolean)) {
    if (/\.(png|jpg|jpeg|webp|mp3|apk|jar|keystore|jks|lock|json)$/.test(f) && !/(package|capacitor)\.json$/.test(f)) continue;
    try { if (patterns.test(readFileSync(join(root, f), "utf8"))) leaks.push(f); } catch { /* unreadable */ }
  }
  check("secrets", "no keys or passwords inside tracked files", leaks.length === 0, leaks.join(", "));
}

// 5. Every table has row-level security.
try {
  const sql = readFileSync(join(root, "supabase/schema.sql"), "utf8");
  const tables = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);
  for (const t of tables) check("database", `row-level security on ${t}`, new RegExp(`alter table public\\.${t} enable row level security`).test(sql));
} catch { /* no schema file */ }

// 6. Dependencies.
try {
  const out = execSync("npm audit --omit=dev --json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const v = JSON.parse(out).metadata?.vulnerabilities ?? {};
  check("dependencies", "no known vulnerable packages", !(v.high || v.critical || v.moderate), JSON.stringify(v));
} catch (e) {
  try {
    const v = JSON.parse(e.stdout).metadata?.vulnerabilities ?? {};
    check("dependencies", "no known vulnerable packages", !(v.high || v.critical || v.moderate), JSON.stringify(v));
  } catch { check("dependencies", "npm audit could run", false, "offline?"); }
}

/* ------------------------------------------------------------ live site checks */
async function live() {
  const get = async (p, init) => { for (let n = 0; ; n++) { try { return await fetch(BASE + p, { redirect: "manual", ...init }); } catch (e) { if (n >= 2) throw e; await new Promise((r) => setTimeout(r, 800)); } } };
  let home;
  try { home = await get("/"); } catch (e) { return check("live", `site reachable at ${BASE}`, false, String(e.message)); }
  check("live", "home page answers", home.status === 200, `HTTP ${home.status}`);
  const prod = BASE.startsWith("https://");
  if (prod) {
    for (const h of ["content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy"]) {
      check("live", `security header ${h}`, !!home.headers.get(h));
    }
  }

  const list = await get("/api/incidents");
  check("live", "alert list is locked without the admin password", list.status === 401, `HTTP ${list.status}`);
  const acc = await get("/api/incidents/aaaaaaaa", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "accept" }) });
  check("live", "accepting an alert is locked without the admin password", acc.status === 401, `HTTP ${acc.status}`);
  const bogus = await get("/api/incidents/..%2f..%2fetc");
  check("live", "odd tracking ids are rejected", bogus.status === 404, `HTTP ${bogus.status}`);
  const wrong = await get("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "definitely-wrong-guard-probe" }) });
  check("live", "wrong admin password is refused", wrong.status === 401 || wrong.status === 429, `HTTP ${wrong.status}`);

  const ai = await get("/api/admin/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) });
  check("live", "AI assistant is locked without the admin password", ai.status === 401, `HTTP ${ai.status}`);
  const beds = await get("/api/admin/hospital", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ icu: { free: 99 } }) });
  check("live", "bed counts are locked without the admin password", beds.status === 401, `HTTP ${beds.status}`);
  const sms = await get("/api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "9999999999", text: "hi", via: "sms" }) });
  check("live", "automatic WhatsApp/SMS needs a signed-in rider", sms.status === 401, `HTTP ${sms.status}`);

  const status = await (await get("/api/status")).text();
  check("live", "status page leaks no key", !/(sk-or|sb_secret|eyJ)/.test(status));
  for (const p of ["/.env", "/.env.local", "/.git/config", "/package.json"]) {
    const r = await get(p);
    check("live", `${p} is not served`, r.status === 404 || r.status === 308 || r.status === 307, `HTTP ${r.status}`);
  }
  const cors = await get("/api/status", { headers: { Origin: "https://evil.example" } });
  check("live", "other websites are not allowed by CORS", !cors.headers.get("access-control-allow-origin"));

  const tts = await get("/api/tts?voice=krishna&text=");
  check("live", "voice route rejects empty text", tts.status === 400, `HTTP ${tts.status}`);
}
if (!sourceOnly) await live();

/* ------------------------------------------------------------ report */
let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? "PASS" : "FAIL"}  [${r.area}] ${r.name}${!r.ok && r.detail ? `  -> ${r.detail}` : ""}`);
}
console.log(`\n${results.length - failed}/${results.length} checks passed${failed ? `, ${failed} FAILED` : ""}`);
process.exit(failed ? 1 : 0);
