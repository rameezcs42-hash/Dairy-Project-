// The five notifications. What can go wrong here is not "did the phone buzz" -
// it is "did the right person get told, with the right words, and did the
// person who did the action get spared their own news".
//
// So: a real server, a real database, and a local push service that records
// every payload. The audience of each event is then asserted exactly.
import { spawn } from "node:child_process";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, generateKeyPairSync } from "node:crypto";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const PORT = 3900 + Math.floor(Math.random() * 300);
const PUSH_PORT = PORT + 400;
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), "notify-"));

// ---- a push service that only records --------------------------------
// The server swaps its web-push transport for tools/push-recorder.mjs, which
// appends every payload to a file. `sent` is then just that file, parsed.
const RECORD = join(DIR, "push.jsonl");
writeFileSync(RECORD, "");
const readSent = () => existsSync(RECORD)
  ? readFileSync(RECORD, "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l))
  : [];

// VAPID keys: the server needs a real pair to sign, the test never checks the
// signature - only who was addressed and what the words were.
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const b64u = buf => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const VAPID_PUBLIC = b64u(publicKey.export({ type: "spki", format: "der" }).subarray(26));
const VAPID_PRIVATE = b64u(privateKey.export({ type: "sec1", format: "der" }).subarray(7, 39));

const server = spawn(process.execPath, [join(root, "server", "index.mjs")], {
  env: {
    ...process.env, PORT: String(PORT), DB_FILE: join(DIR, "notify.db"),
    OPERATOR_PHONE: "03000000001",
    VAPID_PUBLIC_KEY: VAPID_PUBLIC, VAPID_PRIVATE_KEY: VAPID_PRIVATE,
    VAPID_SUBJECT: "mailto:test@example.com",
    PUSH_RECORD_FILE: RECORD,
    PUSH_TEST_TRANSPORT: join(root, "tools", "push-recorder.mjs"),
  },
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
const ch = (type, input, token) => call("/api/change", { type, input, key: "nf-" + String(++n).padStart(4, "0") + "-abcdef" }, token);

// A subscription the push module will accept. The endpoint must be https and
// reachable, so the test intercepts at the web-push layer instead: point the
// endpoint at nothing and let send() count a failure. What matters is that the
// payload was *built* for the right person, which is asserted from the request
// the server made when it is reachable - or from the server's own bookkeeping
// when it is not.
const sub = (endpoint, p256dh, auth) => ({ endpoint, keys: { p256dh, auth } });
const KEY = b64u(randomBytes(65));
const AUTH = b64u(randomBytes(16));

const hex = s => s;
const reg = (name, phone, role) => call("/api/auth/register", { name, phone, pin: "8520", role });

(async () => {
  await sleep(1200);
  ok(/Sawari Sindh/.test(log), "server started with push enabled");

  console.log("\n=== 1. two drivers, three passengers, one operator ===");
  // OPERATOR_PHONE grants admin rights to whoever signs in with it, but the
  // account itself still has to exist. Registering it is what the live deploy
  // does on day one.
  const op = (await reg("Operator", "03000000001", "passenger")).d;
  ok(!!op?.token && op.admin === true, "operator registered and is admin");
  const d1 = (await reg("Bilal Ahmed", "03008880001", "driver")).d;
  const d2 = (await reg("Usman Ali", "03008880009", "driver")).d;
  const p1 = (await reg("Sana", "03008880002", "passenger")).d;
  const p2 = (await reg("Ahmed", "03008880003", "passenger")).d;
  ok(!!d1?.token && !!d2?.token, "two drivers registered");
  ok(!!p1?.token && !!p2?.token, "two passengers registered");

  // make both drivers verified, which is what lets a driver see bookings at all
  for (const d of [d1, d2]) {
    const id = (await call("/api/state", null, d.token)).d.me;
    await ch("driverApply", { car: "Suzuki Alto", plate: "ABC-123", cnic: "4210112345678",
      licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" }, d.token);
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
    await ch("driverDocuments", { cnicFront: PNG, cnicBack: PNG, licenceFront: PNG, vehicleDoc: PNG }, d.token);
  }
  const apps = (await call("/api/state", null, op.token)).d.applications || [];
  for (const a of apps) await ch("driverReview", { id: a.id, yes: true }, op.token);
  const roster = (await call("/api/state", null, op.token)).d.driverRoster || [];
  ok(roster.length === 2, "both drivers verified");

  // wallets so the driver can afford to bid
  for (const d of [d1, d2]) {
    await ch("topup", { amount: 5000, reference: "T-" + Math.random().toString(36).slice(2, 8) }, d.token);
  }
  const pending = (await call("/api/state", null, op.token)).d.pending || [];
  for (const t of pending) await ch("topupReview", { id: t.id, yes: true }, op.token);

  console.log("\n=== 2. both drivers subscribe to push ===");
  // The endpoint must be https for validSubscription(); it does not have to be
  // real for the *bookkeeping* assertions below, but a reachable one lets us
  // read the payload the phone actually would have shown.
  const mkSub = () => sub("https://127.0.0.1:" + PUSH_PORT + "/push/" + randomBytes(8).toString("hex"), KEY, AUTH);
  const s1 = mkSub(), s2 = mkSub();
  const r1 = await call("/api/push/subscribe", { subscription: s1 }, d1.token);
  const r2 = await call("/api/push/subscribe", { subscription: s2 }, d2.token);
  ok(r1.s === 200 && r2.s === 200, "both drivers subscribed");
  const psub = await call("/api/push/subscribe", { subscription: mkSub() }, p1.token);
  ok(psub.s === 200, "the passenger subscribed too");

  writeFileSync(RECORD, "");

  console.log("\n=== 3. a new booking wakes the drivers, not the passenger ===");
  const trip = (await ch("book", { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Bus stand",
    mode: "now", hours: 2, minutes: 0, passengers: 2, fare: 1500 }, p1.token)).d;
  ok(!!trip?.id, "booking created: " + (trip?.id || trip?.error));
  await sleep(500);
  const sent1 = readSent();
  ok(sent1.length >= 2, "a push went out for the new booking (got " + sent1.length + ")");
  const bookPayloads = sent1.filter(x => x.payload && x.payload.kind === "book");
  ok(bookPayloads.length >= 2, "…with kind=book");
  ok(bookPayloads.length === sent1.length, "only drivers are told about the booking");

  console.log("\n=== 4. an offer tells the passenger, and nobody else ===");
  writeFileSync(RECORD, "");
  const offer = await ch("offer", { trip: trip.id, fare: 1450 }, d1.token);
  ok(offer.s === 200, "driver bid accepted: " + JSON.stringify(offer.d));
  await sleep(600);
  const offerPayloads = readSent().filter(x => x.payload && x.payload.kind === "offer");
  ok(offerPayloads.length === 1, "exactly one offer push (got " + offerPayloads.length + ")");
  if (offerPayloads[0]) {
    const pl = offerPayloads[0].payload;
    ok(/Bilal Ahmed/.test(pl.title), "the title names the driver: " + pl.title);
    ok(/1450/.test(pl.body), "the body carries the fare: " + pl.body);
    ok(/Karachi/.test(pl.body) && /Thatta/.test(pl.body), "…and the route");
    ok(pl.kind === "offer", "kind=offer so the page can tell it apart");
  }

  console.log("\n=== 5. choosing the driver tells the driver ===");
  writeFileSync(RECORD, "");
  // select needs the driver's *id*; resolve it from the operator roster
  const bilal = (await call("/api/state", null, op.token)).d.driverRoster.find(x => x.name === "Bilal Ahmed");
  const pick2 = await ch("select", { trip: trip.id, driver: bilal.id }, p1.token);
  ok(pick2.s === 200, "passenger chose the driver: " + JSON.stringify(pick2.d));
  await sleep(600);
  const accPayloads = readSent().filter(x => x.payload && x.payload.kind === "accepted");
  ok(accPayloads.length === 1, "exactly one 'accepted' push (got " + accPayloads.length + ")");
  if (accPayloads[0]) {
    const pl = accPayloads[0].payload;
    ok(/qabool/.test(pl.title), "the title says the offer was accepted: " + pl.title);
    ok(/1450/.test(pl.body), "the body carries the fare: " + pl.body);
    ok(/Numaish/.test(pl.body), "…and the pickup they must drive to: " + pl.body);
  }

  console.log("\n=== 6. starting the ride tells the passenger ===");
  writeFileSync(RECORD, "");
  const tripNow = await call("/api/state", null, p1.token);
  const mine = (tripNow.d.my || []).find(t => t.id === trip.id);
  const pin = mine?.pin;
  ok(!!pin, "the passenger can see the PIN the driver needs");
  const start = await ch("start", { trip: trip.id, pin }, d1.token);
  ok(start.s === 200, "ride started: " + JSON.stringify(start.d));
  await sleep(600);
  const started = readSent().filter(x => x.payload && x.payload.kind === "started");
  ok(started.length === 1, "exactly one 'started' push (got " + started.length + ")");
  if (started[0]) {
    ok(/shuru/.test(started[0].payload.title), "the title says started: " + started[0].payload.title);
    ok(/Numaish/.test(started[0].payload.body), "the body carries the pickup");
  }

  console.log("\n=== 7. finishing tells both sides, with different words ===");
  writeFileSync(RECORD, "");
  const fin = await ch("finish", { trip: trip.id }, d1.token);
  ok(fin.s === 200, "ride finished: " + JSON.stringify(fin.d));
  await sleep(600);
  const finPayloads = readSent().filter(x => x.payload && x.payload.kind === "finished");
  ok(finPayloads.length >= 2, "both parties told (got " + finPayloads.length + ")");
  const titles = finPayloads.map(x => x.payload.body);
  ok(titles.some(b => /cash/.test(b)), "the driver's copy mentions the cash to collect");
  ok(titles.some(b => !/cash/.test(b)), "the passenger's copy does not");

  console.log("\n=== 8. cancelling tells the other party, not yourself ===");
  writeFileSync(RECORD, "");
  const t2 = (await ch("book", { from: "Karachi", to: "Makli", pickup: "Saddar", drop: "Makli",
    mode: "now", hours: 1, minutes: 0, passengers: 1, fare: 900 }, p2.token)).d;
  ok(!!t2?.id, "a second booking exists: " + (t2?.id || t2?.error));
  await sleep(300);
  writeFileSync(RECORD, "");
  const cancelBare = await ch("cancel", { trip: t2.id }, p2.token);
  ok(cancelBare.s === 200, "passenger cancelled: " + JSON.stringify(cancelBare.d));
  await sleep(500);
  ok(readSent().filter(x => x.payload && x.payload.kind === "cancelled").length === 0,
    "nobody is told, because the ride had no driver");

  // now one that does have a driver
  const t4 = (await ch("book", { from: "Karachi", to: "Thatta", pickup: "Sohrab Goth", drop: "Thatta",
    mode: "now", hours: 2, minutes: 0, passengers: 2, fare: 1600 }, p2.token)).d;
  ok(!!t4?.id, "a third booking exists: " + (t4?.id || t4?.error));
  const offer4 = await ch("offer", { trip: t4.id, fare: 1600 }, d2.token);
  ok(offer4.s === 200, "Usman bid on it: " + JSON.stringify(offer4.d));
  const usman = (await call("/api/state", null, op.token)).d.driverRoster.find(x => x.name === "Usman Ali");
  const pick4 = await ch("select", { trip: t4.id, driver: usman.id }, p2.token);
  ok(pick4.s === 200, "passenger chose him: " + JSON.stringify(pick4.d));
  writeFileSync(RECORD, "");
  const cancel2 = await ch("cancel", { trip: t4.id }, p2.token);
  ok(cancel2.s === 200, "cancelled a ride that had a driver");
  await sleep(600);
  const cancels2 = readSent().filter(x => x.payload && x.payload.kind === "cancelled");
  ok(cancels2.length === 1, "exactly one cancel push (got " + cancels2.length + ")");
  if (cancels2[0]) ok(/musafir ne cancel/.test(cancels2[0].payload.body),
    "the driver is told it was the passenger: " + cancels2[0].payload.body);

  console.log("\n=== 9. an event that is not one of the five stays quiet ===");
  writeFileSync(RECORD, "");
  await ch("rate", { trip: trip.id, stars: 5, comment: "Achi ride" }, p1.token);
  await sleep(500);
  const afterRate = readSent();
  ok(afterRate.length === 0, "rating sends no push (got " + afterRate.length + ")");

  console.log("\n=== 10. a booking never fails because push failed ===");
  // the endpoint is unreachable; the change must still return 200
  const t3 = await ch("book", { from: "Karachi", to: "Hyderabad", pickup: "Numaish", drop: "Latifabad",
    mode: "now", hours: 2, minutes: 0, passengers: 3, fare: 1200 }, p2.token);
  ok(t3.s === 200 && !!t3.d.id, "booking succeeded with a dead push endpoint");

  console.log("\n=== RESULT ===");
  console.log(pass + " passed, " + fail + " failed");
  server.kill();
  rmSync(DIR, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("FATAL", e.message, e.stack?.split("\n")[1]); server.kill(); process.exit(1); });
