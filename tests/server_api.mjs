// End-to-end tests for the backend, against a real HTTP server and a real
// SQLite file. Nothing is mocked: these are the calls the APK makes.
import { spawn } from "node:child_process";
import { rmSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const port = 3457;
const base = `http://127.0.0.1:${port}`;
// Fresh database per run: the suite registers fixed phone numbers, so a
// leftover file from a previous run would make every registration a 409.
const dataDir = join(root, "server", "data");
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });

const env = { ...process.env, PORT: String(port), OPERATOR_PHONE: "03001112222" };
const proc = spawn(process.execPath, [join(root, "server", "index.mjs")], { env, stdio: "pipe" });
let log = "";
proc.stdout.on("data", (d) => (log += d));
proc.stderr.on("data", (d) => (log += d));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function up(timeout = 8000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) return; } catch {}
    await wait(120);
  }
  throw new Error("server did not start:\n" + log);
}
await up();

let pass = 0, fail = 0;
const ok = (cond, msg) => { cond ? (pass++, console.log("  ✅ " + msg)) : (fail++, console.log("  ❌ " + msg)); };

async function call(path, { token, body, method } = {}) {
  const res = await fetch(base + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json, headers: res.headers };
}
const key = (n) => ("test-" + n + "-" + "x".repeat(12)).slice(0, 30);

console.log("\n=== Registration and sign-in ===");
{
  const r = await call("/api/auth/register", { body: { name: "Sana Musafir", phone: "03001234567", pin: "4821", role: "passenger" } });
  ok(r.status === 200 && typeof r.body.token === "string", "registers a passenger and returns a session token");
  ok(r.body.me?.phone === "03001234567", "profile comes back normalised");

  const dup = await call("/api/auth/register", { body: { name: "Someone Else", phone: "03001234567", pin: "9812", role: "passenger" } });
  ok(dup.status === 409, "a second registration on the same number is rejected");

  const bad = await call("/api/auth/register", { body: { name: "X", phone: "03001", pin: "4821" } });
  ok(bad.status === 400, "rejects a malformed phone number");

  const digits = await call("/api/auth/register", { body: { name: "Test User", phone: "03007654321", pin: "12", role: "passenger" } });
  ok(digits.status === 400, "rejects a PIN that is not four digits");

  const weak = await call("/api/auth/register", { body: { name: "Test User", phone: "03007654322", pin: "1234", role: "passenger" } });
  ok(weak.status === 400 && /aasan/.test(weak.body.error), "rejects an obviously weak PIN");

  const wrong = await call("/api/auth/login", { body: { phone: "03001234567", pin: "9999" } });
  ok(wrong.status === 401, "wrong PIN is rejected");

  const right = await call("/api/auth/login", { body: { phone: "03001234567", pin: "4821" } });
  ok(right.status === 200 && right.body.token, "correct PIN signs in");

  const noAuth = await call("/api/state");
  ok(noAuth.status === 401, "state without a token is rejected");

  const badToken = await call("/api/state", { token: "not-a-real-token" });
  ok(badToken.status === 401, "state with an invented token is rejected");
}

console.log("\n=== Login throttling ===");
{
  await call("/api/auth/register", { body: { name: "Throttle Test", phone: "03005550000", pin: "7412", role: "passenger" } });
  for (let i = 0; i < 5; i++) await call("/api/auth/login", { body: { phone: "03005550000", pin: "0001" } });
  const r = await call("/api/auth/login", { body: { phone: "03005550000", pin: "7412" } });
  ok(r.status === 429, "locks out after five wrong PINs, even with the right one");
}

console.log("\n=== Roles and admin gate ===");
const state = await call("/api/auth/register", { body: { name: "Operator", phone: "03001112222", pin: "9156", role: "passenger" } });
const opToken = state.body.token;
ok(state.body.admin === true, "operator phone from the environment becomes admin regardless of requested role");

const p = await call("/api/auth/login", { body: { phone: "03001234567", pin: "4821" } });
const pt = p.body.token;
const d = await call("/api/auth/register", { body: { name: "Ali Driver", phone: "03009998888", pin: "7304", role: "driver" } });
const dt = d.body.token;
ok(d.body.me?.role === "driver", "a driver can self-register with the driver role");

const notAdmin = await call("/api/change", { token: pt, body: { type: "settings", input: { percent: "50" }, key: key("settings") } });
ok(notAdmin.status === 403, "a passenger cannot change platform settings");

console.log("\n=== Driver application and approval ===");
{
  const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const apply = await call("/api/change", { token: dt, body: { type: "driverApply",
    input: { car: "Toyota Corolla", plate: "abc-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    key: key("apply") } });
  ok(apply.status === 200, "driver submits a vehicle application");

  // Registering the vehicle does not open the gate: the documents do.
  const driverState = await call("/api/state", { token: dt });
  ok(driverState.body.me.driverState === "unregistered", "a registered vehicle alone leaves the driver unregistered");

  const docs = await call("/api/change", { token: dt, body: { type: "driverDocuments",
    input: { cnicFront: IMG, cnicBack: IMG, licenceFront: IMG, vehicleDoc: IMG }, key: key("docs") } });
  ok(docs.status === 200 && docs.body.complete === true, "all four documents are accepted");

  const pending = await call("/api/state", { token: dt });
  ok(pending.body.me.driverState === "docs_pending", "application is pending, driver still cannot take rides");

  // 403 (not 404) is the point: approval is checked before the trip is looked
  // up, so an unapproved driver learns nothing about which trip ids exist.
  const blocked = await call("/api/change", { token: dt, body: { type: "offer", input: { trip: "nonexistent", fare: "100" }, key: key("offer") } });
  ok(blocked.status === 403, "an unapproved driver cannot send offers");

  const apps = await call("/api/state", { token: opToken });
  ok(Array.isArray(apps.body.applications) && apps.body.applications.length === 1, "operator sees the pending application");
  const driverId = apps.body.applications[0].id;

  const approved = await call("/api/change", { token: opToken, body: { type: "driverReview", input: { id: driverId, yes: true }, key: key("review") } });
  ok(approved.status === 200, "operator approves the driver");

  const after = await call("/api/state", { token: dt });
  ok(after.body.me.driverState === "verified", "driver is verified");
  ok(after.body.me.plate === "ABC-123", "number plate is upper-cased on the way in");
}

console.log("\n=== Idempotency ===");
{
  const k = key("idem");
  const first = await call("/api/change", { token: dt, body: { type: "topup", input: { amount: "500", reference: "JC998877", plan: "wallet" }, key: k } });
  const second = await call("/api/change", { token: dt, body: { type: "topup", input: { amount: "500", reference: "JC998877", plan: "wallet" }, key: k } });
  ok(first.status === 200 && second.status === 200, "replaying a request key is accepted, not applied twice");
  const pending = await call("/api/state", { token: opToken });
  const count = (pending.body.pending || []).filter((t) => t.reference === "JC998877").length;
  ok(count === 1, "the replay did not create a second top-up");

  const missing = await call("/api/change", { token: dt, body: { type: "topup", input: { amount: "100", reference: "JC1", plan: "wallet" }, key: "short" } });
  ok(missing.status === 400, "a too-short request key is rejected");
}

console.log("\n=== Full booking lifecycle ===");
let tripId = "";
{
  const set = await call("/api/change", { token: opToken, body: { type: "settings", input: { percent: "8", payment: "JazzCash 03001112222", dayRate: "300", qr: "" }, key: key("set") } });
  ok(set.status === 200, "operator sets commission to 8 percent");

  const book = await call("/api/change", { token: pt, body: { type: "book", input: { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", mode: "now", fare: "2500" }, key: key("book") } });
  ok(book.status === 200 && book.body.id, "passenger creates a booking");
  tripId = book.body.id;

  const sameCity = await call("/api/change", { token: pt, body: { type: "book", input: { from: "Karachi", to: "Karachi", pickup: "Numaish", drop: "Bus stand", mode: "now", fare: "100" }, key: key("bad") } });
  ok(sameCity.status === 400, "rejects a trip that starts and ends in the same city");

  const open = await call("/api/state?from=Karachi&to=Thatta", { token: dt });
  ok((open.body.open || []).some((t) => t.id === tripId), "driver sees the open request in the matching corridor");
  const otherCorridor = await call("/api/state?from=Karachi&to=Hyderabad", { token: dt });
  ok(!(otherCorridor.body.open || []).some((t) => t.id === tripId), "the same request is not shown on a different corridor");

  const noMoney = await call("/api/change", { token: dt, body: { type: "offer", input: { trip: tripId, fare: "2400", duration: 180 }, key: key("offer0") } });
  ok(noMoney.status === 409, "an offer is blocked while the wallet cannot cover the fee");

  const tups = await call("/api/state", { token: opToken });
  const topupId = (tups.body.pending || []).find((t) => t.reference === "JC998877")?.id;
  await call("/api/change", { token: opToken, body: { type: "topupReview", input: { id: topupId, yes: true }, key: key("tupr") } });

  const wallet = await call("/api/state", { token: dt });
  ok(wallet.body.wallet.balance === 50000, "approved top-up lands in the driver wallet");

  const offer = await call("/api/change", { token: dt, body: { type: "offer", input: { trip: tripId, fare: "2400", duration: 180 }, key: key("offer1") } });
  ok(offer.status === 200, "driver sends an offer once funded");

  const offers = await call(`/api/offers?trip=${tripId}`, { token: pt });
  ok(offers.body.length === 1 && offers.body[0].fare === 240000, "passenger sees the offer");

  const leak = await call(`/api/offers?trip=${tripId}`, { token: dt });
  ok(leak.status === 403, "a driver cannot read another passenger's offer list");

  const select = await call("/api/change", { token: pt, body: { type: "select", input: { trip: tripId, driver: "u3009998888" }, key: key("select") } });
  ok(select.status === 200, "passenger selects the driver");

  const mine = await call("/api/state", { token: pt });
  const trip = (mine.body.my || []).find((t) => t.id === tripId);
  ok(trip?.status === "booked", "the trip is booked");
  ok(/^\d{4}$/.test(String(trip?.pin)), "passenger gets a 4-digit pickup PIN");
  ok(trip?.fee === 19200, "commission is 8 percent of Rs 2400 = Rs 192");
  ok(trip?.counterparty?.name === "Ali Driver", "passenger can see who is coming");

  const wrongPin = await call("/api/change", { token: dt, body: { type: "start", input: { trip: tripId, pin: "0000" }, key: key("start0") } });
  ok(wrongPin.body.notice === "Pickup PIN ghalat hai.", "a wrong pickup PIN is refused by notice");

  const start = await call("/api/change", { token: dt, body: { type: "start", input: { trip: tripId, pin: trip.pin }, key: key("start1") } });
  ok(start.status === 200, "correct PIN starts the ride");

  const finish = await call("/api/change", { token: dt, body: { type: "finish", input: { trip: tripId }, key: key("finish") } });
  ok(finish.status === 200, "driver finishes the ride");

  const done = await call("/api/state", { token: dt });
  ok(done.body.wallet.balance === 50000 - 19200, "the platform fee is deducted on completion");
  ok((done.body.ledger || []).some((l) => l.label === "Platform fee"), "a ledger entry records the fee");

  const stats = await call("/api/state", { token: opToken });
  ok(stats.body.stats.revenue === 19200 && stats.body.stats.completed === 1, "operator sees revenue and completed count");
}

console.log("\n=== Privacy: what each side can see ===");
{
  const book = await call("/api/change", { token: pt, body: { type: "book", input: { from: "Thatta", to: "Hyderabad", pickup: "Thatta bus stand", drop: "Latifabad", mode: "now", fare: "1800" }, key: key("book2") } });
  ok(book.status === 200 && book.body.id, "a second booking is created for the privacy checks");
  const other = await call("/api/auth/register", { body: { name: "Second Driver", phone: "03007776666", pin: "5629", role: "driver" } });
  const ot = other.body.token;
  // Registering as a driver is not the same as applying: the application is a
  // separate step, and only pending applications reach the operator.
  const IMG2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  await call("/api/change", { token: ot, body: { type: "driverApply",
    input: { car: "Suzuki Alto", plate: "XYZ-789", cnic: "4210199999991", licenceNo: "LHR-99-8888", licenceExpiry: "31-12-2031" },
    key: key("apply2") } });
  await call("/api/change", { token: ot, body: { type: "driverDocuments",
    input: { cnicFront: IMG2, cnicBack: IMG2, licenceFront: IMG2, vehicleDoc: IMG2 }, key: key("docs2") } });
  const apps = await call("/api/state", { token: opToken });
  const secondId = (apps.body.applications || []).find((a) => a.phone === "03007776666")?.id;
  ok(!!secondId, "the second application reaches the operator");
  const ok2 = await call("/api/change", { token: opToken, body: { type: "driverReview", input: { id: secondId, yes: true }, key: key("rev2") } });
  ok(ok2.status === 200, "the second driver is approved");

  const seen = await call("/api/state?from=Thatta&to=Hyderabad", { token: ot });
  const row = (seen.body.open || []).find((t) => t.id === book.body.id);
  ok(!!row, "another driver can see the open request");
  ok(row && !row.pickup, "the exact pickup is hidden from drivers who have not been selected");
  ok(row && !row.passengerContact, "the passenger's phone is hidden from unselected drivers");
}

console.log("\n=== Account deletion ===");
{
  const victim = await call("/api/auth/register", { body: { name: "Delete Me", phone: "03003334444", pin: "6284", role: "passenger" } });
  const token = victim.body.token;
  const wrong = await call("/api/account/delete", { token, body: { confirm: "yes" } });
  ok(wrong.status === 400, "deletion needs an explicit confirmation word");

  const done = await call("/api/account/delete", { token, body: { confirm: "DELETE" } });
  ok(done.status === 200, "account deletes");

  const after = await call("/api/state", { token });
  ok(after.status === 401, "the session dies with the account");

  const relogin = await call("/api/auth/login", { body: { phone: "03003334444", pin: "6284" } });
  ok(relogin.status === 401, "the deleted account can no longer sign in");

  const operator = await call("/api/account/delete", { token: opToken, body: { confirm: "DELETE" } });
  ok(operator.status === 403, "the operator account cannot be deleted from the app");
}

console.log("\n=== Static files ===");
{
  const page = await fetch(base + "/");
  const html = await page.text();
  ok(page.ok && /Sawari Sindh/.test(html), "landing page is served at the root");
  // Read the version instead of pinning it: a hard-coded "1.7" turned a
  // routine version bump into a red test.
  const gradle = readFileSync(new URL("../app/build.gradle", import.meta.url), "utf8");
  const ver = gradle.match(/versionName '([^']+)'/)[1];
  ok(html.includes(`Sawari-Sindh-${ver}.apk`), `the landing page links to the current APK (${ver})`);

  const privacy = await fetch(base + "/privacy.html");
  ok(privacy.ok && /Privacy Policy/.test(await privacy.text()), "privacy policy is served");

  const traversal = await fetch(base + "/../server/index.mjs");
  ok(!traversal.ok || !/SqliteStore/.test(await traversal.text()), "path traversal does not expose server source");

  const missing = await fetch(base + "/does-not-exist");
  ok(missing.status === 404, "unknown paths return 404");
}

console.log("\n=== CORS for the file:// WebView ===");
{
  const pre = await fetch(base + "/api/state", { method: "OPTIONS" });
  ok(pre.headers.get("access-control-allow-origin") === "*", "preflight is answered for a null-origin page");
  ok(/Authorization/.test(pre.headers.get("access-control-allow-headers") || ""), "the Authorization header is allowed");
}

proc.kill("SIGTERM");
await wait(300);
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
if (fail) { console.log(log.slice(-2000)); process.exit(1); }
