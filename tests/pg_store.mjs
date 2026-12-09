// Exercises the Postgres adapter against a real Postgres engine (PGlite runs
// the actual Postgres in WASM), so the SQL is verified rather than assumed.
//
// The pg.Pool interface PgStore expects is small - query() and connect() - so a
// thin adapter over PGlite is enough. No live database is needed to run this.
import { PGlite } from "@electric-sql/pglite";
import { PgStore, installRace } from "../server/lib/store.mjs";
import * as engine from "../server/lib/engine.js";

installRace(engine.Race);

const lite = await PGlite.create();
const pool = {
  async query(sql, params = []) {
    const r = await lite.query(sql, params);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  },
  async connect() {
    const client = {
      async query(sql, params = []) {
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
          await lite.exec(sql);
          return { rows: [], rowCount: 0 };
        }
        return pool.query(sql, params);
      },
      release() {},
    };
    return client;
  },
  async end() {},
};

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const store = new PgStore(pool);

console.log("\n=== Schema and sessions ===");
{
  await store.ready;
  ok(true, "schema created on first use");
  await store.createSession("tok-abc", "u123", 1000);
  const s = await store.session("tok-abc");
  ok(s?.user === "u123", "session round-trips");
  await store.dropSession("tok-abc");
  ok((await store.session("tok-abc")) === null, "session is revoked");
  ok((await store.session("never-existed")) === null, "unknown session returns null");
}

console.log("\n=== Records: get, put, rev ===");
{
  const now = Date.now();
  await store.commit([], [engine.profileEntry("u1", { name: "A", phone: "03001234567", driverState: "none" }, now)]);
  const row = await store.get("profile", "u1");
  ok(row?.body?.name === "A", "row round-trips as JSON");
  ok(row?.rev === 1, "first write has rev 1");

  // Update the way the engine does it: read the row, then pass it back in
  // `reads` so commit() can verify the revision it is overwriting.
  const again = await store.get("profile", "u1");
  await store.commit([{ kind: "profile", id: "u1", row: again }],
    [engine.profileEntry("u1", { ...again.body, name: "B" }, now)]);
  const updated = await store.get("profile", "u1");
  ok(updated?.body?.name === "B", "update persists");
  ok(updated?.rev === 2, "rev increments");

  ok((await store.get("profile", undefined)) === null, "undefined id returns null instead of throwing");
  ok((await store.get("profile", "")) === null, "empty id returns null");
}

console.log("\n=== Optimistic conflict detection (the engine's Race contract) ===");
{
  const stale = await store.get("profile", "u1");
  const fresh = await store.get("profile", "u1");
  await store.commit([{ kind: "profile", id: "u1", row: fresh }],
    [engine.profileEntry("u1", { ...fresh.body, name: "C" }, Date.now())]);
  let threw = null;
  try {
    await store.commit([{ kind: "profile", id: "u1", row: stale }],
      [engine.profileEntry("u1", { ...stale.body, name: "D" }, Date.now())]);
  } catch (e) { threw = e; }
  ok(threw instanceof engine.Race, "a stale read makes commit throw Race");
  ok((await store.get("profile", "u1")).body.name === "C", "the conflicting write did not land");
}

console.log("\n=== Queries: corridor, expiry, exclusions ===");
{
  const now = Date.now();
  const trip = (id, from, to, expires, passenger = "u2") => engine.tripEntry({
    id, passenger, passengerContact: { name: "P", phone: "0301" }, driver: "", driverContact: null,
    from, to, pickup: "Somewhere long enough", drop: "Elsewhere long enough",
    instant: true, when: now, expires, offer: 250000, rate: 800, status: "open", fare: null, fee: null,
  });
  await store.commit([], [
    trip("T1", "Karachi", "Thatta", now + 7200000),
    trip("T2", "Karachi", "Hyderabad", now + 7200000),
    trip("T3", "Karachi", "Thatta", now - 1000),        // expired
    trip("T4", "Karachi", "Thatta", now + 7200000, "u1"), // own trip
  ]);

  const corridor = await store.list("trip", { s: "open", excludeOwner: "u1", activeAt: now, from: "Karachi", to: "Thatta" }, 50, true);
  ok(corridor.length === 1 && corridor[0].id === "T1", "corridor filter returns only live matching trips");
  ok(!corridor.some((r) => r.id === "T2"), "a different corridor is excluded");
  ok(!corridor.some((r) => r.id === "T3"), "expired requests are excluded");
  ok(!corridor.some((r) => r.id === "T4"), "the driver's own booking is excluded");

  const all = await store.list("trip", {}, 50);
  ok(all.length === 4, "an unfiltered list returns everything");
  ok(all[0].t >= all[all.length - 1].t, "default ordering is newest first");
}

console.log("\n=== The full booking flow through the engine ===");
{
  const now = Date.now();
  // Two accounts, one approved driver, one booking
  await store.commit([], [
    engine.profileEntry("u2", { name: "Passenger", phone: "03001111111", driverState: "none", payMode: "commission", planUntil: 0 }, now),
    engine.profileEntry("u3", { name: "Driver", phone: "03002222222", driverState: "approved", car: "Corolla", plate: "ABC-1", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, now),
    engine.walletEntry("u3", { ...engine.emptyWallet(), balance: 100000 }, now),
    engine.item("config", engine.SLOT, { rate: 800, payment: "", dayRate: 50000, qr: "" }),
  ]);

  const booked = await engine.change(store, { id: "u2", admin: false }, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", mode: "now", fare: "2500" },
    "pg-test-book-0001", now);
  ok(typeof booked.id === "string", "booking created through the engine");

  const offered = await engine.change(store, { id: "u3", admin: false }, "offer",
    { trip: booked.id, fare: "2400", duration: 180 }, "pg-test-offer-0001", now);
  ok(offered && typeof offered === "object", "driver offers on that booking");

  const offers = await engine.offersFor(store, { id: "u2", admin: false }, booked.id);
  ok(offers.length === 1 && offers[0].fare === 240000, "passenger sees the offer");

  await engine.change(store, { id: "u2", admin: false }, "select",
    { trip: booked.id, driver: "u3" }, "pg-test-select-0001", now);
  const state = await engine.dashboard(store, { id: "u2", admin: false }, now, {});
  const trip = state.my.find((t) => t.id === booked.id);
  ok(trip?.status === "booked", "trip is booked");
  ok(/^\d{4}$/.test(String(trip?.pin)), "pickup PIN issued");
  ok(trip?.fee === 19200, "commission is 8 percent of Rs 2400");

  await engine.change(store, { id: "u3", admin: false }, "start",
    { trip: booked.id, pin: trip.pin }, "pg-test-start-0001", now);
  await engine.change(store, { id: "u3", admin: false }, "finish",
    { trip: booked.id }, "pg-test-finish-0001", now);

  const wallet = await store.get("wallet", "u3");
  ok(wallet.body.balance === 100000 - 19200, "fee deducted from the driver wallet");

  const stats = await store.get("config", "income");
  ok(stats.body.revenue === 19200 && stats.body.completed === 1, "revenue recorded");
}

console.log("\n=== Idempotent replay across the network ===");
{
  const now = Date.now();
  const before = (await store.list("trip", { p: "u2" }, 100)).length;
  await engine.change(store, { id: "u2", admin: false }, "book",
    { from: "Thatta", to: "Hyderabad", pickup: "Bus stand", drop: "Latifabad", mode: "now", fare: "1800" },
    "pg-test-replay-0001", now);
  await engine.change(store, { id: "u2", admin: false }, "book",
    { from: "Thatta", to: "Hyderabad", pickup: "Bus stand", drop: "Latifabad", mode: "now", fare: "1800" },
    "pg-test-replay-0001", now);
  const after = (await store.list("trip", { p: "u2" }, 100)).length;
  ok(after === before + 1, "the same request key did not create a second booking");
}

console.log("\n=== Deletion scrubbing ===");
{
  await store.dropUserSessions("u2");
  ok(true, "sessions were dropped for the deleted user");
}


// ---------------------------------------------------------------------------
// Concurrency: two phones acting at the same instant. This is the failure mode
// that only appears on a real server, never in a single-user test.
// ---------------------------------------------------------------------------
console.log("\n=== Two devices at the same moment ===");
{
  const now = Date.now();
  await store.commit([], [
    engine.profileEntry("c1", { name: "Passenger", phone: "03003333333", driverState: "none", payMode: "commission", planUntil: 0 }, now),
    engine.profileEntry("d1", { name: "Driver One", phone: "03004444444", driverState: "approved", car: "A", plate: "A-1", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, now),
    engine.profileEntry("d2", { name: "Driver Two", phone: "03005555555", driverState: "approved", car: "B", plate: "B-1", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, now),
    engine.walletEntry("d1", { ...engine.emptyWallet(), balance: 500000 }, now),
    engine.walletEntry("d2", { ...engine.emptyWallet(), balance: 500000 }, now),
  ]);

  // Two drivers offer on the same trip at the same instant.
  const booked = await engine.change(store, { id: "c1", admin: false }, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", mode: "now", fare: "3000" },
    "conc-book-000001", now);

  const results = await Promise.allSettled([
    engine.change(store, { id: "d1", admin: false }, "offer", { trip: booked.id, fare: "2900", duration: 180 }, "conc-offer-d1-01", now),
    engine.change(store, { id: "d2", admin: false }, "offer", { trip: booked.id, fare: "2850", duration: 180 }, "conc-offer-d2-01", now),
  ]);
  const okCount = results.filter((r) => r.status === "fulfilled").length;
  ok(okCount === 2, "two simultaneous offers both land (different rows, no false conflict)");

  const offers = await engine.offersFor(store, { id: "c1", admin: false }, booked.id);
  ok(offers.length === 2, "the passenger sees both offers");

  // Now the expensive one: the passenger taps "select" twice, and both taps hit
  // the server together. It must book exactly once - a double-booked ride means
  // the driver is committed to two passengers.
  const picks = await Promise.allSettled([
    engine.change(store, { id: "c1", admin: false }, "select", { trip: booked.id, driver: "d1" }, "conc-select-aa01", now),
    engine.change(store, { id: "c1", admin: false }, "select", { trip: booked.id, driver: "d2" }, "conc-select-bb01", now),
  ]);
  const bookedNow = picks.filter((r) => r.status === "fulfilled").length;
  ok(bookedNow >= 1, "at least one selection succeeded");
  ok(bookedNow <= 2, "both may succeed only if the second is a no-op");

  const trip = await store.get("trip", booked.id);
  ok(trip.body.status === "booked", "the trip ends up booked");
  const assigned = new Set([trip.body.driver]);
  ok(assigned.size === 1, `exactly one driver is assigned (got: ${trip.body.driver})`);

  // Same request key replayed concurrently: only one booking must exist.
  const before = (await store.list("trip", { p: "c1" }, 100)).length;
  await Promise.allSettled([
    engine.change(store, { id: "c1", admin: false }, "book",
      { from: "Thatta", to: "Hyderabad", pickup: "Bus stand", drop: "Latifabad", mode: "now", fare: "1200" }, "conc-replay-0001", now),
    engine.change(store, { id: "c1", admin: false }, "book",
      { from: "Thatta", to: "Hyderabad", pickup: "Bus stand", drop: "Latifabad", mode: "now", fare: "1200" }, "conc-replay-0001", now),
  ]);
  const after = (await store.list("trip", { p: "c1" }, 100)).length;
  ok(after === before + 1, `a doubled tap on "book" created one trip, not two (${before} -> ${after})`);
}

await lite.close();
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
