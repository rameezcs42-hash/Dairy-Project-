#!/usr/bin/env node
// Sawari Sindh backend.
//
// Serves the app's six endpoints against the same engine the APK runs on-device,
// so a booking validated in the app is validated identically here. No third-party
// sign-in: accounts are phone number + 4-digit PIN.
//
// Endpoints
//   POST /api/register        {name, phone, pin, role}      -> {token, ...state}
//   POST /api/login           {phone, pin}                  -> {token, ...state}
//   POST /api/logout                                        -> {ok}
//   GET  /api/state?from&to                                 -> dashboard state
//   POST /api/change          {type, input, key}            -> engine result
//   GET  /api/offers?trip=ID                                -> driver offers
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import * as push from "./lib/push.mjs";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { SqliteStore, PgStore, installRace } from "./lib/store.mjs";
import * as engine from "./lib/engine.js";
import {
  AuthError, hashPin, verifyPin, normalisePhone, userIdFor, newSessionToken,
  checkPin, throttled, noteFailure, clearFailures,
} from "./lib/auth.mjs";

installRace(engine.Race);

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DB_FILE = process.env.DB_FILE || join(here, "data", "sawari.db");
const APK_DIR = process.env.APK_DIR || join(here, "public");

// DATABASE_URL wins over DB_FILE. A PaaS gives every Free web service an
// ephemeral disk, so a SQLite file there is wiped on deploy, restart and idle
// spin-down - Postgres is the only durable choice.
const store = process.env.DATABASE_URL
  ? await (async () => {
      const { default: pg } = await import("pg");
      const pool = new pg.Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL)
          ? undefined : { rejectUnauthorized: false },
      });
      return new PgStore(pool);
    })()
  : new SqliteStore(DB_FILE);
const isPg = store instanceof PgStore;

// The APK loads start.html from file://, which has a null origin. Tokens travel
// in an Authorization header rather than a cookie, so a wildcard origin cannot
// be abused to ride on a logged-in session.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...CORS,
  });
  res.end(payload);
}

function readBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new AuthError("Request bohat bari hai.", 413)); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { reject(new AuthError("Request samajh nahin aayi.", 400)); }
    });
    req.on("error", reject);
  });
}

function bearer(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

// Every authenticated call resolves to an engine actor: {id, admin}. The admin
// flag comes from the profile, never from the client.
async function actorFor(req) {
  const token = bearer(req);
  if (!token) throw new AuthError("Pehle sign in karein.", 401);
  const session = await store.session(token);
  if (!session) throw new AuthError("Session khatam ho gaya. Dobara sign in karein.", 401);
  const profile = await store.get("profile", session.user);
  return {
    id: session.user,
    admin: profile?.body?.role === "operator",
    token,
  };
}

async function register(req, res) {
  const body = await readBody(req);
  const name = String(body.name ?? "").trim();
  if (name.length < 2 || name.length > 55) throw new AuthError("Apna naam likhein.", 400);
  const phone = normalisePhone(body.phone);
  if (!phone) throw new AuthError("Mobile number 03 se shuru, 11 digit ka hona chahiye.", 400);
  checkPin(body.pin);

  const id = userIdFor(phone);
  if (await store.get("profile", id)) {
    throw new AuthError("Yeh number pehle se registered hai. Sign in karein.", 409);
  }
  const role = body.role === "driver" ? "driver" : "passenger";
  const operatorPhone = process.env.OPERATOR_PHONE;
  // The operator account is granted by phone number from the environment, not
  // by anything the client sends.
  const isOperator = operatorPhone && normalisePhone(operatorPhone) === phone;
  const now = Date.now();
  const profile = {
    name, phone, role: isOperator ? "operator" : role,
    driverState: "none", car: "", plate: "",
    payMode: "commission", planUntil: 0,
    pin: hashPin(body.pin), createdAt: now,
  };
  const token = newSessionToken();
  await store.commit([], [
    engine.profileEntry(id, profile, now),
    engine.walletEntry(id, engine.emptyWallet(), now),
    { kind: "session", id: token, p: id, body: { created: now }, t: now },
  ]);
  await store.createSession(token, id, now);
  json(res, 200, { token, ...(await stateFor({ id, admin: isOperator }, {})) });
}

async function login(req, res) {
  const body = await readBody(req);
  const phone = normalisePhone(body.phone);
  if (!phone) throw new AuthError("Mobile number theek likhein.", 400);
  if (throttled(phone)) {
    throw new AuthError("Bohat zyada koshishein. 15 minute baad try karein.", 429);
  }
  const id = userIdFor(phone);
  const profile = (await store.get("profile", id))?.body;
  if (!profile || !verifyPin(String(body.pin ?? ""), profile.pin)) {
    noteFailure(phone);
    throw new AuthError("Number ya PIN ghalat hai.", 401);
  }
  clearFailures(phone);
  const token = newSessionToken();
  await store.createSession(token, id, Date.now());
  json(res, 200, { token, ...(await stateFor({ id, admin: profile.role === "operator" }, {})) });
}

async function logout(req, res) {
  await store.dropSession(bearer(req));
  json(res, 200, { ok: true });
}

// Play Store requires an in-app deletion path, and so does basic decency. We
// clear the profile, wallet, sessions and contact details, but keep the trip
// rows themselves without the personal fields: they are the financial record of
// rides other people took, and a driver's completed-ride count must not drop
// because a passenger left.
async function deleteAccount(req, res) {
  const actor = await actorFor(req);
  if (actor.admin) throw new AuthError("Operator account app se delete nahin ho sakta.", 403);
  const body = await readBody(req);
  if (String(body.confirm ?? "") !== "DELETE") {
    throw new AuthError("Tasdeeq ke liye DELETE likhein.", 400);
  }
  const id = actor.id;
  const now = Date.now();

  const scrub = (trip) => ({
    ...trip,
    passenger: trip.passenger === id ? "deleted" : trip.passenger,
    passengerContact: trip.passenger === id ? null : trip.passengerContact,
    pickup: trip.passenger === id ? "—" : trip.pickup,
    drop: trip.passenger === id ? "—" : trip.drop,
  });

  const mine = await store.list("trip", { p: id }, 1000);
  const theirs = await store.list("trip", { q: id }, 1000);
  const profileRow = await store.get("profile", id);
  const walletRow = await store.get("wallet", id);

  // The commit contract requires the rows this mutation read, so a concurrent
  // write to the same record is detected instead of silently overwritten. Pass
  // every row we are about to change, plus the ones we only read.
  const reads = [];
  const addRead = (row) => { if (row) reads.push({ kind: row.kind, id: row.id, row }); };
  addRead(profileRow);
  addRead(walletRow);
  for (const row of mine) addRead(row);
  for (const row of theirs) if (!mine.some((m) => m.id === row.id)) addRead(row);

  const writes = [
    engine.profileEntry(id, {
      name: "Deleted user", phone: "", role: "passenger",
      driverState: "deleted", car: "", plate: "",
      payMode: "commission", planUntil: 0, deletedAt: now,
    }, now),
  ];
  for (const row of mine) writes.push(engine.tripEntry(scrub(row.body)));
  // Trips where this user was the driver keep their history but drop the contact.
  for (const row of theirs) {
    if (mine.some((m) => m.id === row.id)) continue;
    writes.push(engine.tripEntry({
      ...row.body,
      driverContact: row.body.driver === id ? null : row.body.driverContact,
    }));
  }
  writes.push(engine.walletEntry(id, engine.emptyWallet(), now));
  await store.commit(reads, writes);
  await store.dropUserSessions(id);
  json(res, 200, { ok: true });
}

// Every verified driver on this corridor gets a push. The booking result only
// carries ids and cities, so the trip is re-read to get the fare and passenger
// count the notification line shows.
// Send one payload to a set of user ids. Everything about push lives here so
// the five call sites below cannot drift apart: the dead-subscription cleanup
// in particular was easy to forget in a second copy.
async function pushToUsers(ids, payload) {
  if (!push.enabled || !ids.length) return;
  const subs = [];
  for (const id of ids) {
    const list = await store.list("pushsub", { p: id, s: "on" }, 10);
    for (const row of list) if (row.body && row.body.endpoint) subs.push({ row, sub: row.body });
  }
  if (!subs.length) return;
  const result = await push.send(subs.map(s => s.sub), payload);
  // Drop subscriptions the push service reported as dead, so a driver who
  // reinstalled the app does not keep a silent failed send in every fan-out.
  if (result.gone.length) {
    // 404/410 means that browser threw the subscription away (app reinstalled,
    // permission revoked). Flip it off so the next booking does not try again.
    for (const entry of subs) {
      if (!result.gone.includes(entry.sub.endpoint)) continue;
      await store.commit([{ kind: "pushsub", id: entry.row.id, row: entry.row }], [push.offRow(entry.row.p, entry.sub.endpoint)]);
    }
  }
}

async function notifyDrivers(booking) {
  if (!push.enabled) return;
  const trip = (await store.get("trip", booking.id))?.body;
  if (!trip) return;
  const profiles = await store.list("profile", { s: "verified" }, 500);
  const rows = [];
  for (const r of profiles) {
    if (r.id === trip.passenger) continue;
    // Same corridor filter as the dashboard: a Lahore driver should not be
    // pinged about a Karachi booking, and every push counts against the daily
    // budget the browser gives the app.
    const cities = [engine.cityName(trip.from), engine.cityName(trip.to)];
    const mine = [engine.cityName(r.body.cityFrom || ""), engine.cityName(r.body.cityTo || "")];
    if (mine[0] || mine[1]) {
      if (!cities.includes(mine[0]) && !cities.includes(mine[1])) continue;
    }
    rows.push(r.id);
  }
  await pushToUsers(rows, push.bookingPayload(trip));
}

// The other side of the ride. Each of these reads the trip *after* the change
// committed, so the numbers in the text are the ones the engine just wrote -
// not the ones the client hoped for.
async function notifyParties(type, result, actor, input) {
  if (!push.enabled) return;
  // The engine returns {} for all of these on purpose - it hands back the
  // minimum a screen needs, and the screen already knows which trip it asked
  // about. So the trip id comes from the request, not the response.
  const id = String((input && (input.trip || input.id)) || (result && result.trip) || "");
  if (!id) return;
  const trip = (await store.get("trip", id))?.body;
  if (!trip) return;
  const passengerId = trip.passenger;
  const driverId = trip.driver;

  if (type === "offer") {
    // A new bid. The passenger is the one waiting to hear it, and the offer
    // carries the driver's name so the locked screen means something.
    //
    // The fare is the *bid*, not the trip's asking price, and the engine
    // returns {} rather than echoing it back. money() parses rupees into
    // paisa, which is the unit every payload here expects.
    const driver = (await store.get("profile", actor.id))?.body;
    let fare = trip.fare;
    try { fare = engine.money(input && input.fare); } catch { /* keep the asked fare */ }
    if (passengerId && passengerId !== actor.id) {
      await pushToUsers([passengerId], push.offerPayload({ ...trip, fare }, driver));
    }
    return;
  }
  if (type === "select") {
    // The driver won the job. Pickup matters more than the fare here: it is
    // what they need in order to leave.
    if (driverId) await pushToUsers([driverId], push.acceptedPayload(trip));
    return;
  }
  if (type === "start") {
    if (passengerId) await pushToUsers([passengerId], push.startedPayload(trip, false));
    return;
  }
  if (type === "finish") {
    if (passengerId) await pushToUsers([passengerId], push.finishedPayload(trip, false));
    if (driverId && driverId !== passengerId) await pushToUsers([driverId], push.finishedPayload(trip, true));
    return;
  }
  if (type === "cancel") {
    // Tell the one who did not do it. Cancelling your own booking should not
    // buzz your own phone.
    const other = actor.id === passengerId ? driverId : passengerId;
    if (other) await pushToUsers([other], push.cancelledPayload(trip, actor.id === passengerId));
  }
}

// Role checks that must happen before any lookup. The engine repeats them with
// the same rules - this is defence in depth, not a replacement.
async function preAuthorise(actor, type, input) {
  const profile = (await store.get("profile", actor.id))?.body;
  if (!profile) throw new AuthError("Pehle apna profile banayein.", 403);
  const adminOnly = ["settings", "driverReview", "topupReview"];
  if (adminOnly.includes(type) && !actor.admin) {
    throw new AuthError("Sirf operator yeh kaam kar sakta hai.", 403);
  }
  // Resolve through the engine's own helper so this file cannot drift from the
  // engine again: the old copy of this check still compared against "approved"
  // after the engine had moved to "verified", which locked verified drivers out
  // of every driver action at the HTTP layer while the engine kept letting them
  // through in practice mode.
  const state = engine.driverStateOf(profile);
  // Registering a vehicle is open to anyone not already verified or waiting.
  if (type === "driverApply" && !["unregistered", "docs_rejected"].includes(state)) {
    throw new AuthError("Driver application pehle se maujood hai.", 409);
  }
  // Everything else driver-side needs a verified driver. start/finish are also
  // checked by the engine against the trip's assigned driver.
  // `rate` is a passenger action, so it is not in this list - the engine checks
  // that the rater owns the trip.
  const needsApproval = ["topup", "payMode", "offer", "start", "finish", "licenceRenew"];
  if (needsApproval.includes(type)) {
    if (state !== "verified") throw new AuthError("Driver verification zaroori hai.", 403);
    if (engine.isSuspended(profile)) throw new AuthError("Aap ka account suspend hai. Operator se rabta karein.", 403);
  }
  // Uploading documents is how a driver *becomes* verified, so it only needs a
  // profile - the engine decides when all four have arrived.
  return;
}

async function stateFor(actor, route) {
  return engine.dashboard(store, actor, Date.now(), route);
}

async function routes(req, res, url) {
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }

  if (url.pathname === "/api/auth/register" && req.method === "POST") return register(req, res);
  if (url.pathname === "/api/auth/login" && req.method === "POST") return login(req, res);
  if (url.pathname === "/api/logout" && req.method === "POST") return logout(req, res);
  if (url.pathname === "/api/account/delete" && req.method === "POST") return deleteAccount(req, res);

  if (url.pathname === "/api/state" && req.method === "GET") {
    const actor = await actorFor(req);
    const route = {
      from: url.searchParams.get("from") || "",
      to: url.searchParams.get("to") || "",
    };
    return json(res, 200, await stateFor(actor, route));
  }

  if (url.pathname === "/api/change" && req.method === "POST") {
    const actor = await actorFor(req);
    const body = await readBody(req);
    const type = String(body.type ?? "");
    // The app sends {type, input, key}: input is the mutation payload and key is
    // a client-generated idempotency id. The engine wants them as (data, requestId).
    const key = String(body.key ?? "");
    if (!/^[a-zA-Z0-9-]{12,70}$/.test(key)) {
      return json(res, 400, { error: "Request key missing ya ghalat hai." });
    }
    // Authorise before the engine looks anything up. The engine reports "Booking
    // nahin mili" (404) for an unknown trip id, which would otherwise tell an
    // unapproved driver whether a given id exists.
    await preAuthorise(actor, type, body.input ?? {});
    // Anything privileged (settings, approvals) is still admin-gated in the engine.
    const result = await engine.change(store, actor, type, body.input ?? {}, key);
    // Notifications run after the response path is decided and swallow their
    // own errors: a failed notification must never turn a confirmed booking
    // into an error. A new booking fans out to every driver on the corridor;
    // the other four events go to the one party who is waiting to hear them.
    if (type === "book" && result && result.id) notifyDrivers(result).catch(() => {});
    if (["offer", "select", "start", "finish", "cancel"].includes(type)) {
      notifyParties(type, result, actor, body.input ?? {}).catch(() => {});
    }
    return json(res, 200, result);
  }

  if (url.pathname.startsWith("/api/driver-doc/") && req.method === "GET") {
    const actor = await actorFor(req);
    const [, , , id, kind] = url.pathname.split("/");
    return json(res, 200, await engine.driverDoc(store, actor, decodeURIComponent(id || ""), decodeURIComponent(kind || "")));
  }

  // The mini profile a passenger sees while choosing an offer: name, car,
  // plate, rating and whether a photo exists. No phone, no CNIC.
  if (url.pathname.startsWith("/api/driver-public/") && req.method === "GET") {
    const actor = await actorFor(req);
    const id = decodeURIComponent(url.pathname.slice("/api/driver-public/".length));
    return json(res, 200, await engine.driverPublic(store, actor, id));
  }

  if (url.pathname.startsWith("/api/receipt/") && req.method === "GET") {
    const actor = await actorFor(req);
    const id = decodeURIComponent(url.pathname.slice("/api/receipt/".length));
    return json(res, 200, await engine.receiptFor(store, actor, id));
  }

  if (url.pathname === "/api/earnings" && req.method === "GET") {
    const actor = await actorFor(req);
    return json(res, 200, await engine.earningsReport(store, actor));
  }

  if (url.pathname === "/api/offers" && req.method === "GET") {
    const actor = await actorFor(req);
    const trip = url.searchParams.get("trip") || "";
    return json(res, 200, await engine.offersFor(store, actor, trip));
  }

  if (url.pathname === "/api/push/key" && req.method === "GET") {
    return json(res, 200, { key: push.publicKey(), enabled: push.enabled });
  }

  if (url.pathname === "/api/push/subscribe" && req.method === "POST") {
    const actor = await actorFor(req);
    const body = await readBody(req);
    if (!push.validSubscription(body.subscription)) {
      return json(res, 400, { error: "Subscription ghalat hai." });
    }
    const row = push.subscriptionRow(actor.id, body.subscription);
    const existing = await store.get("pushsub", row.id);
    // store.commit() wants reads as {kind, id, row}. Handing it the bare row
    // made read.row undefined, so the revision check saw "no row" and threw
    // Race on every re-subscribe.
    await store.commit(existing ? [{ kind: "pushsub", id: row.id, row: existing }] : [], [row]);
    return json(res, 200, { subscribed: true });
  }

  if (url.pathname === "/api/push/unsubscribe" && req.method === "POST") {
    const actor = await actorFor(req);
    const body = await readBody(req);
    const endpoint = body && body.endpoint;
    if (!endpoint) return json(res, 400, { error: "Endpoint chahiye." });
    const id = push.subscriptionId(actor.id, endpoint);
    const existing = await store.get("pushsub", id);
    if (existing) {
      await store.commit([{ kind: "pushsub", id, row: existing }], [push.offRow(actor.id, endpoint)]);
    }
    return json(res, 200, { subscribed: false });
  }

  if (url.pathname === "/api/health") {
    return json(res, 200, { ok: true, cities: engine.CITIES, push: push.enabled });
  }

  // The app itself ships inside the APK. Serving the same file from /app lets a
  // desktop browser open it - practice mode only needs IndexedDB, so the whole
  // prototype runs without an install or even this server's API.
  if (req.method === "GET" && (url.pathname === "/app" || url.pathname === "/app/")) {
    try {
      const raw = await readFile(join(here, "..", "app", "src", "main", "assets", "start.html"), "utf8");
      // The APK points at the public host. In a browser preview that host is
      // unreachable, so point it at whoever served this page - the API lives on
      // the same origin here. The edited file on disk is untouched: this is a
      // per-request substitution, and the APK build still gets the real origin.
      const data = Buffer.from(raw.replace(
        'const LIVE_ORIGIN = "https://api.sawarisindh.pk";',
        'const LIVE_ORIGIN = "";'), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": data.length });
      return res.end(data);
    } catch { /* fall through to the 404 from static serving */ }
  }

  // Static files: the landing page and the APK live here, so one host serves
  // everything an invited user needs.
  if (req.method === "GET" && !url.pathname.startsWith("/api/")) return serveStatic(req, res, url);
  json(res, 404, { error: "Route nahin mila." });
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".apk": "application/vnd.android.package-archive",
  ".png": "image/png", ".jpg": "image/jpeg", ".css": "text/css", ".js": "text/javascript",
  ".txt": "text/plain; charset=utf-8", ".json": "application/json",
};

async function serveStatic(req, res, url) {
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = join(APK_DIR, rel === "/" ? "index.html" : rel);
  if (!file.startsWith(APK_DIR)) { json(res, 403, { error: "Forbidden" }); return; }
  try {
    const info = await stat(file);
    if (info.isDirectory()) file = join(file, "index.html");
  } catch { json(res, 404, { error: "File nahin mili." }); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] || "application/octet-stream",
      "Content-Length": data.length,
    });
    res.end(data);
  } catch { json(res, 404, { error: "File nahin mili." }); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  try {
    await routes(req, res, url);
  } catch (error) {
    const status = error?.status || 500;
    if (status >= 500) console.error(error);
    json(res, status, { error: error?.message || "Server error." });
  }
});

// A test harness can swap the push transport for one that records instead of
// delivering. Guarded by the variable name so nothing in production can ever
// reach it: the module is only imported when PUSH_TEST_TRANSPORT is set, and
// production has no reason to set it.
if (process.env.PUSH_TEST_TRANSPORT) {
  const mod = await import(process.env.PUSH_TEST_TRANSPORT);
  push.useTransport(mod.default);
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Sawari Sindh API on http://0.0.0.0:${PORT}`);
  console.log(`database: ${DB_FILE}`);
  if (process.env.PUSH_TEST_TRANSPORT) console.log("push transport: test recorder");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    Promise.resolve(store.close()).finally(() => server.close(() => process.exit(0)));
  });
}

export { server, store };
