// Guards the things that make this a commercial app rather than a demo:
// no third-party sign-in, matching origins, deletion path, privacy page,
// and secrets kept out of the build.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const page = read("app/src/main/assets/start.html");
const gradle = read("app/build.gradle");
const server = read("server/index.mjs");
const landing = read("server/public/index.html");
const privacy = read("server/public/privacy.html");

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };

console.log("\n=== No third-party sign-in ===");
{
  const forbidden = [
    ["chatgpt", /chatgpt/i],
    ["signin-with", /signin-with/i],
    ["pair code", /pair\/make|pair\/redeem|paircode/i],
    ["OAuth redirect", /oauth|openid/i],
  ];
  for (const [label, re] of forbidden) {
    ok(!re.test(page), `start.html has no ${label} left`);
  }
  ok(!/chatgpt/i.test(read("app/src/main/java/pk/raahi/sindh/RideClient.java")), "RideClient has no ChatGPT hand-off");
  ok(!/pair\//.test(server), "server exposes no pair endpoints");
}

console.log("\n=== Origin consistency ===");
{
  const pageOrigin = page.match(/const LIVE_ORIGIN = "([^"]+)"/)?.[1];
  ok(/^https:\/\//.test(pageOrigin || ""), "LIVE_ORIGIN is an https origin: " + pageOrigin);
  ok(!/chatgpt/.test(pageOrigin || ""), "LIVE_ORIGIN is not a third-party host");
  ok(gradle.includes("buildConfigField 'String', 'API_ORIGIN'"), "the origin is a build-time constant, not hard-coded per file");
  ok(/pageOrigin != origin/.test(gradle), "the build fails if the page and Java origins disagree");

  const versionName = gradle.match(/versionName '([^']+)'/)?.[1];
  const apkVersion = page.match(/const APK_VERSION = "([^"]+)"/)?.[1];
  ok(versionName === apkVersion, `APK filename version matches versionName (${versionName})`);
  ok(landing.includes(`Sawari-Sindh-${versionName}.apk`), "the landing page links to that exact APK");
  ok(Number(gradle.match(/versionCode (\d+)/)?.[1]) > 4, "versionCode was bumped for this release");
}

console.log("\n=== Accounts are self-contained ===");
{
  ok(/auth\/register/.test(page) && /auth\/login/.test(page), "the app registers and signs in by itself");
  ok(/type="password"/.test(page), "the PIN field is masked");
  ok(/inputmode="numeric"/.test(page), "the PIN uses a numeric keypad");
  ok(/pin!==d\.pin2/.test(page), "registration confirms the PIN by typing it twice");
  ok(/scryptSync/.test(read("server/lib/auth.mjs")), "PINs are stored as scrypt hashes");
  ok(!/pin:\s*body\.pin\b/.test(server), "the raw PIN is never written to the database");
  ok(/throttled/.test(server) && /noteFailure/.test(server), "repeated wrong PINs are throttled");
}

console.log("\n=== Data the app does not collect ===");
{
  ok(!/getCurrentPosition|watchPosition|ACCESS_FINE_LOCATION/.test(page), "no location API in the page");
  ok(!/ACCESS_FINE_LOCATION|ACCESS_COARSE_LOCATION/.test(read("app/src/main/AndroidManifest.xml")), "no location permission in the manifest");
  ok(!/getUserMedia|MediaRecorder/.test(page), "no camera or microphone access");
  ok(!/READ_CONTACTS|READ_SMS/.test(read("app/src/main/AndroidManifest.xml")), "no contacts or SMS permission");
  const permissions = read("app/src/main/AndroidManifest.xml").match(/uses-permission/g) || [];
  ok(permissions.length === 1, `exactly one permission declared (${permissions.length})`);
}

console.log("\n=== Account deletion ===");
{
  ok(/account\/delete/.test(server), "the server has a deletion endpoint");
  ok(/account\/delete/.test(page), "the app has a deletion entry point");
  ok(/confirm.*DELETE|"DELETE"/.test(server), "deletion requires an explicit confirmation");
  ok(/deleteSheet|Pakka delete/.test(page), "deletion asks before wiping");
  ok(/dropUserSessions|dropUserSessions/.test(server), "deletion revokes existing sessions");
  ok(/deletedAt/.test(server), "the profile is tombstoned rather than left intact");
  ok(/"deleted"/.test(server), "trips keep a deleted marker instead of the person's details");
}

console.log("\n=== Privacy policy ===");
{
  ok(existsSync(join(root, "server/public/privacy.html")), "a privacy policy page exists");
  ok(/delet/i.test(privacy), "the policy explains how to delete an account");
  ok(/nahin leta|nahin|not collected/i.test(privacy), "the policy lists what is not collected");
  ok(/18|saal/.test(privacy), "the policy states an age limit");
  ok(/WhatsApp|mailto/.test(privacy), "the policy gives a contact route");
}

console.log("\n=== Store-facing basics ===");
{
  ok(/Sawari-Sindh-[\d.]+\.apk/.test(landing), "the landing page offers the APK");
  ok(/Play Protect|Install anyway|unknown/i.test(landing), "the landing page warns about the sideload prompt");
  ok(/route|Karachi/.test(landing), "the landing page explains the product");
  ok(/rel="icon"/.test(landing), "the landing page has an icon");
  ok(/prefers-reduced-motion/.test(landing), "the landing page respects reduced motion");
  ok(/theme-color/.test(landing), "the landing page sets a theme color");
}

console.log("\n=== Secrets and build hygiene ===");
{
  const ignore = read(".gitignore");
  ok(/keystore\.properties/.test(ignore), "keystore.properties is git-ignored");
  ok(/\*\.jks/.test(ignore), "keystores are git-ignored");
  ok(/server\/data\//.test(ignore), "the database directory is git-ignored");
  ok(/server\/public\/\*\.apk/.test(ignore), "built APKs are not committed");
  ok(!/password\s*=\s*["'][^"']+["']/i.test(gradle), "no password in build.gradle");
  ok(/process\.env\.OPERATOR_PHONE/.test(server), "the operator account is granted by environment, not by client input");
  ok(/minifyEnabled true/.test(gradle), "release builds are minified");
  ok(/WEBVIEW_DEBUG.*'false'/.test(gradle.replace(/\s+/g, " ")), "release builds disable WebView inspection");
}

console.log("\n=== Backend operational basics ===");
{
  const srv = read("server/index.mjs");
  ok(/0\.0\.0\.0/.test(srv), "the server binds all interfaces so a host can route to it");
  ok(/process\.env\.PORT/.test(srv), "the port is configurable for a PaaS");
  ok(/\/api\/health/.test(srv), "there is a health endpoint for uptime checks");
  ok(/journal_mode = WAL/.test(read("server/lib/store.mjs")), "SQLite runs in WAL mode for concurrent readers");
  ok(/BEGIN IMMEDIATE/.test(read("server/lib/store.mjs")), "writes take an immediate transaction");
  ok(/Access-Control-Allow-Origin/.test(srv), "CORS is set for the file:// WebView");
  ok(/path traversal|startsWith\(APK_DIR\)/.test(srv), "static file serving is confined to its directory");
}

console.log("\n=== HTTPS is not optional ===");
{
  // The app sets usesCleartextTraffic="false", so an http:// origin cannot work
  // at all. These assertions protect that invariant from a careless edit.
  const manifest = read("app/src/main/AndroidManifest.xml");
  ok(/usesCleartextTraffic="false"/.test(manifest), "cleartext traffic stays disabled");
  ok(!/usesCleartextTraffic="true"/.test(manifest), "nothing re-enabled cleartext");

  const origin = page.match(/const LIVE_ORIGIN = "([^"]+)"/)?.[1] || "";
  ok(origin.startsWith("https://"), "the app origin is https");
  ok(!/http:\/\//.test(origin), "no plain-http fallback exists");

  // A domain is optional, but HTTPS is not - the deploy path must offer a way
  // to get a certificate without owning one.
  ok(/PUBLIC_IP=/.test(server) || /PUBLIC_IP=/.test(read("server/deploy.sh")), "deploy can discover the public IP");
  ok(/shortlived/.test(read("server/deploy.sh")), "an IP-only host can still get a Let's Encrypt certificate");
  ok(/DUCKDNS_NAME/.test(read("server/deploy.sh")), "a free subdomain option is wired in");

  // Shipping the placeholder domain would ship a dead app.
  ok(/placeholder/.test(gradle), "the build recognises the placeholder origin");
  ok(/Release build blocked/.test(gradle), "a release build refuses the placeholder origin");
}

console.log("\n=== Server and app cannot drift ===");
{
  const match = page.match(/const LIVE_ORIGIN = "([^"]+)"/);
  ok(!!match, "the page declares LIVE_ORIGIN");
  ok(/pageOrigin != origin/.test(gradle), "a mismatch between page and build fails the build");
  ok(/DOMAIN_OPTIONS/.test(read("app/build.gradle")), "the failure message points at the guide");
}

console.log("\n=== The server runs the app's own engine ===");
{
  // A stale lib/engine.js means the phone and the server disagree about money.
  const src = read("app/src/main/assets/start.html").split("\n");
  const from = src.findIndex((l) => l.startsWith("const CITIES = ["));
  const to = src.findIndex((l) => l.startsWith("// IndexedDB can be unavailable on file://"));
  const live = src.slice(from, to).join("\n").replace(/\s+$/, "");
  const generated = read("server/lib/engine.js");
  ok(generated.includes(live.slice(0, 400)), "lib/engine.js matches the page's engine block");
  ok(/GENERATED FILE/.test(generated), "lib/engine.js is marked generated, not hand-edited");
  ok(generated.split("\n").length > 250, "the generated engine carries the whole block, not a stub");
  for (const fn of ["dashboard", "change", "offersFor", "feeFor", "moneyFee"]) {
    ok(new RegExp(`(function|const) ${fn}\\b`).test(generated), `engine exports ${fn}`);
  }
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
