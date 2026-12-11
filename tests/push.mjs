// Notification plumbing, tested without a push service.
//
// The parts that break in production are not "did FCM deliver": they are "does
// a booking still succeed when the push module is off", "is a bad subscription
// rejected", and "does the fan-out pick the right drivers". Those all run here
// against a real server and a real database.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const PORT = 3500 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), "push-"));
const DB_FILE = join(DIR, "push.db");

const server = spawn(process.execPath, [join(root, "server", "index.mjs")], {
  env: { ...process.env, PORT: String(PORT), DB_FILE, OPERATOR_PHONE: "03000000001", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", d => { log += d; });
server.stderr.on("data", d => { log += d; });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };

const call = async (path, body, token) => {
  const r = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { s: r.status, d: await r.json().catch(() => null) };
};
let n = 0;
const ch = (type, input, token) => call("/api/change", { type, input, key: "push-" + String(++n).padStart(4, "0") + "-abcdef" }, token);

const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/" + "x".repeat(30),
  keys: { p256dh: "B".repeat(65), auth: "C".repeat(22) },
};

let up = false;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE + "/api/health")).ok) { up = true; break; } } catch {}
  await sleep(250);
}
if (!up) { console.log("NO SERVER\n" + log.slice(0, 600)); process.exit(1); }

const reg = async (phone, name, role) => {
  const r = await call("/api/auth/register", { phone, name, pin: "8520", role });
  if (r.s !== 200) throw new Error("register " + phone + " -> " + r.s + " " + JSON.stringify(r.d));
  return r.d.token;
};

try {
  console.log("\n=== The key endpoint reports honestly ===");
  {
    const k = await call("/api/push/key");
    ok(k.s === 200, "the key endpoint answers");
    ok(k.d.enabled === false, "with no VAPID keys it says notifications are off");
    ok(k.d.key === "", "and hands out no key, so the app cannot subscribe to nothing");
    const health = await call("/api/health");
    ok(health.d.push === false, "health carries the same flag");
  }

  console.log("\n=== Subscribing ===");
  const pt = await reg("03009000101", "Passenger", "passenger");
  const dt = await reg("03009000102", "Driver One", "driver");
  const dt2 = await reg("03009000103", "Driver Two", "driver");
  const opt = await reg("03000000001", "Operator", "passenger");
  {
    const bad = await call("/api/push/subscribe", { subscription: { endpoint: "http://plain", keys: {} } }, dt);
    ok(bad.s === 400, "a plain-http or keyless subscription is refused");
    const noToken = await call("/api/push/subscribe", { subscription: SUB });
    ok(noToken.s === 401, "subscribing needs a session");
    const good = await call("/api/push/subscribe", { subscription: SUB }, dt);
    ok(good.s === 200 && good.d.subscribed === true, "a well-formed subscription is stored");
    const again = await call("/api/push/subscribe", { subscription: SUB }, dt);
    ok(again.s === 200, "subscribing twice is accepted (not a 409)");
  }

  console.log("\n=== A booking still works with notifications off ===");
  {
    // This is the whole point of the no-op send(): the VAPID keys are empty in
    // this run, so `notifyDrivers` runs and immediately returns. The booking
    // must not care.
    const b = await ch("book", { from: "Karachi", to: "Thatta", pickup: "Saddar", drop: "Makli", mode: "now", fare: "1500" }, pt);
    ok(b.s === 200 && !!b.d.id, "the booking is created while push is disabled");
    await sleep(300);
    ok(!/UnhandledPromiseRejection/.test(log), "the fire-and-forget notify did not crash the server");
    const health = await call("/api/health");
    ok(health.s === 200, "the server is still alive afterwards");
  }

  console.log("\n=== Unsubscribing ===");
  {
    const un = await call("/api/push/unsubscribe", { endpoint: SUB.endpoint }, dt);
    ok(un.s === 200 && un.d.subscribed === false, "unsubscribe is accepted");
    const un2 = await call("/api/push/unsubscribe", { endpoint: "https://never.seen/x" }, dt);
    ok(un2.s === 200, "unsubscribing an endpoint that was never stored is harmless");
  }

  console.log("\n=== The payload a driver would see ===");
  {
    const { bookingPayload, validSubscription, subscriptionId } = await import(join(root, "server", "lib", "push.mjs"));
    const p = bookingPayload({ from: "Karachi", to: "Thatta", fare: 150000, passengers: 3, id: "t9" });
    ok(p.title === "Karachi → Thatta", "the title is just the route");
    ok(/Rs 1500/.test(p.body), "the body carries the fare in rupees, not paisa");
    ok(/3 sawari/.test(p.body), "the body carries the seat count");
    ok(p.trip === "t9" && p.url === "/app", "it points at the trip and the app");
    ok(validSubscription(SUB) === true, "a real subscription shape passes");
    ok(validSubscription({ endpoint: "https://x.y", keys: { p256dh: "short", auth: "also-short" } }) === false, "short keys are refused");
    ok(subscriptionId(SUB.endpoint).length <= 120, "the row id fits the 120-char slot");
  }

  console.log("\n=== Verified-but-offline drivers are the audience ===");
  {
    // Registering is not verifying: an unverified driver must not be in the
    // fan-out set, or every walk-by account gets pinged.
    const apps = await call("/api/state", null, opt);
    ok(Array.isArray(apps.d.applications), "the operator still gets the document queue");
    ok(!(apps.d.driverRoster || []).some(r => r.phone === "03009000102"), "an unverified driver is not in the notified roster yet");

    await ch("driverApply", { car: "Corolla", plate: "AAA-111", cnic: "4210123456789", licenceNo: "LHR-99-1", licenceExpiry: "31-12-2030" }, dt);
    await ch("driverDocuments", { cnicFront: IMG, cnicBack: IMG, licenceFront: IMG, vehicleDoc: IMG }, dt);
    const queue = await call("/api/state", null, opt);
    const id = (queue.d.applications || []).find(a => a.phone === "03009000102")?.id;
    ok(!!id, "after documents it reaches the operator queue");
    await ch("driverReview", { id, yes: true }, opt);
    const after = await call("/api/state", null, opt);
    ok((after.d.driverRoster || []).some(r => r.phone === "03009000102"), "once verified the driver joins the roster that gets pushes");
    ok(!(after.d.driverRoster || []).some(r => r.phone === "03009000103"), "the still-unverified driver does not");
  }
} finally {
  server.kill("SIGKILL");
  rmSync(DIR, { recursive: true, force: true });
}

console.log("\nRESULT: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
