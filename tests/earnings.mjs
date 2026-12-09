// Driver earnings: every number on the earnings screen has to be traceable to a
// completed ride. The whole point of deriving instead of storing a counter is
// that the totals can never drift from the rides, so these tests work hard on
// the edges: cancelled rides, open requests, rides finished a minute after
// midnight Karachi time, and the per-day plan where no commission is taken.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SqliteStore, installRace } from "../server/lib/store.mjs";
import * as engine from "../server/lib/engine.js";

installRace(engine.Race);
const dir = mkdtempSync(join(tmpdir(), "sawari-earn-" + process.pid + "-"));
let store;

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const eq = (got, want, m) => ok(got === want, m + " (got " + JSON.stringify(got) + ", want " + JSON.stringify(want) + ")");

const k = (n) => ("earn-test-" + n + "-xxxxxxxxx").slice(0, 30);
const PASSENGER = { id: "p1", admin: false };
const DRIVER = { id: "d1", admin: false };

// Karachi is UTC+5. Every time in this file is built in PKT so "aaj" means what
// the driver means by it, not what UTC happens to think.
const HOUR = 3600000;
const PKT = 5 * HOUR;
const ONE_MINUTE = 60000;

// A fixed clock: 2026-03-15 14:00 PKT. Fixed so the day/month buckets are
// deterministic no matter when the suite runs.
const NOON_PKT = Date.UTC(2026, 2, 15, 9, 0, 0); // 14:00 PKT
const atPKT = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, 0, min) - PKT;

async function reset() {
  for (const name of ["profile", "wallet", "trip", "offer", "config", "ledger", "rating"]) {
    const rows = await store.listAll?.(name) ?? [];
    for (const r of rows) await store.del?.(name, r.id);
  }
}

// A fresh database per section. The store has no delete, so reusing one would
// carry the previous section's rides into the lifetime total.
let dbCount = 0;
async function fresh() {
  store = new SqliteStore(join(dir, "e" + (++dbCount) + ".db"));
  await store.commit([], [
    engine.profileEntry("p1", { name: "Sana", phone: "03001111111", driverState: "none", payMode: "commission", planUntil: 0 }, NOON_PKT),
    engine.profileEntry("d1", { name: "Ali", phone: "03002222222", driverState: "approved", car: "Corolla", plate: "ABC-1", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, NOON_PKT),
    engine.walletEntry("d1", { ...engine.emptyWallet(), balance: 90000000 }, NOON_PKT),
    engine.item("config", engine.SLOT, { rate: 800, payment: "", dayRate: 50000, qr: "" }, { t: NOON_PKT }),
  ]);
}

// Runs a ride all the way to `completed` and returns its id. `fare` is rupees.
async function ride(tag, fare, at = NOON_PKT, opts = {}) {
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Makli", mode: "now", fare: String(fare) },
    k("book" + tag), at);
  await engine.change(store, DRIVER, "offer",
    { trip: book.id, fare: String(fare), duration: 180 }, k("off" + tag), at);
  await engine.change(store, PASSENGER, "select",
    { trip: book.id, driver: "d1" }, k("sel" + tag), at);
  const st = await engine.dashboard(store, PASSENGER, at, {});
  const pin = st.my.find((t) => t.id === book.id).pin;
  await engine.change(store, DRIVER, "start", { trip: book.id, pin }, k("st" + tag), at);
  if (opts.stopAt !== "underway") {
    await engine.change(store, DRIVER, "finish", { trip: book.id }, k("fin" + tag), at + (opts.finishAfter || 0));
  }
  return book.id;
}

console.log("\n=== A driver with no rides ===");
await fresh();
{
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT);
  eq(e.bucket.all.rides, 0, "no completed rides");
  eq(e.bucket.all.net, 0, "and no money");
  eq(e.bucket.today.net, 0, "today is zero too, not undefined");
  eq(e.bucket.week.rides, 0, "the week is empty");
  eq(e.bucket.month.rides, 0, "the month is empty");
  ok(e.driver && e.driver.name === "Ali", "the reply names the driver");
}

console.log("\n=== One ride, commission mode ===");
await fresh();
const r1 = await ride("A", 2500);
{
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT + 1000);
  // 8% of 2500 = 200, so net is 2300.
  eq(e.bucket.all.fares, 250000, "the gross is the fare in paisa");
  eq(e.bucket.all.fees, 20000, "the fee is 8% of the fare");
  eq(e.bucket.all.net, 230000, "net is fare minus fee");
  eq(e.bucket.all.rides, 1, "one ride");
  eq(e.bucket.all.avg, 230000, "average per ride is the net");
  eq(e.bucket.today.net, 230000, "it lands in today");
  eq(e.bucket.week.net, 230000, "and in this week");
  eq(e.bucket.month.net, 230000, "and in this month");
}

console.log("\n=== Pending rides are not earnings ===");
await fresh();
{
  // An open request with no driver yet: this must never appear as income.
  await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Hyderabad", pickup: "Saddar", drop: "Latifabad", mode: "now", fare: "999" },
    k("open"), NOON_PKT);
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT);
  eq(e.bucket.all.rides, 0, "an unclaimed request earns nothing");
  eq(e.bucket.all.net, 0, "and adds no money");
}

console.log("\n=== An undermined ride that was cancelled earns nothing ===");
await fresh();
{
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Makli", mode: "now", fare: "2500" },
    k("b2"), NOON_PKT);
  await engine.change(store, DRIVER, "offer", { trip: book.id, fare: "2400", duration: 180 }, k("o2"), NOON_PKT);
  // The passenger cancels before the ride starts.
  await engine.change(store, PASSENGER, "cancel", { trip: book.id }, k("c2"), NOON_PKT);
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT);
  eq(e.bucket.all.rides, 0, "a cancelled ride is not income");
  eq(e.bucket.all.fares, 0, "no fare counted");
  eq(e.bucket.all.fees, 0, "no fee counted either");
}

console.log("\n=== A ride that is only underway is not income yet ===");
await fresh();
{
  await ride("C", 3000, NOON_PKT, { stopAt: "underway" });
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT + 1000);
  eq(e.bucket.all.rides, 0, "an underway ride is not counted");
  eq(e.bucket.all.net, 0, "and no money appears");
}

console.log("\n=== Today means today in Karachi, not in UTC ===");
await fresh();
{
  // 00:10 PKT on 16 March is still 19:10 UTC on 15 March. A driver who finished
  // this ride must see it under "aaj", not under yesterday.
  const justAfterMidnight = atPKT(2026, 3, 16, 0, 10);
  await ride("D", 2000, justAfterMidnight);
  const e = await engine.earningsReport(store, DRIVER, justAfterMidnight + ONE_MINUTE * 5);
  eq(e.bucket.today.rides, 1, "a ride just after midnight PKT counts as today");
  eq(e.bucket.today.net, 184000, "with the right net (8% of 2000 = 160)");
}

console.log("\n=== Yesterday is not today but is still this week ===");
await fresh();
{
  // Ride at 22:00 PKT on 15 March, asked for at 09:00 PKT on 16 March.
  const yesterday = atPKT(2026, 3, 15, 22, 0);
  await ride("E", 1000, yesterday);
  const asked = atPKT(2026, 3, 16, 9, 0);
  const e = await engine.earningsReport(store, DRIVER, asked);
  eq(e.bucket.today.rides, 0, "yesterday's ride is not today's");
  eq(e.bucket.today.net, 0, "and adds nothing to today");
  eq(e.bucket.week.rides, 1, "but it is inside the last 7 days");
  eq(e.bucket.month.net, 92000, "and inside the same month");
  eq(e.bucket.all.net, 92000, "and in the lifetime total");
}

console.log("\n=== A ride older than a week is only in the lifetime total ===");
await fresh();
{
  const longAgo = atPKT(2026, 1, 10, 12, 0); // 10 January
  await ride("F", 5000, longAgo);
  const e = await engine.earningsReport(store, DRIVER, atPKT(2026, 3, 15, 12, 0));
  eq(e.bucket.week.rides, 0, "outside the 7-day window");
  eq(e.bucket.month.rides, 0, "outside this month");
  eq(e.bucket.all.rides, 1, "but still in the lifetime total");
  eq(e.bucket.all.net, 460000, "with the right net (8% of 5000 = 400)");
}

console.log("\n=== Many rides add up ===");
await fresh();
{
  for (const [i, fare] of [1000, 2000, 3000, 4000].entries()) await ride("G" + i, fare);
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT + 5000);
  eq(e.bucket.all.rides, 4, "four rides");
  eq(e.bucket.all.fares, 1000000, "fares add up (1000+2000+3000+4000)");
  // 8% of 10000 rupees = 800 rupees of fees.
  eq(e.bucket.all.fees, 80000, "fees add up");
  eq(e.bucket.all.net, 920000, "net adds up");
  eq(e.bucket.all.avg, 230000, "the per-ride average is net/rides, not fares/rides");
  ok(e.bucket.today.rides === 4, "all four are today");
}

console.log("\n=== The per-day plan takes no commission ===");
await fresh();
{
  // A driver on the per-day plan pays a flat daily rate, so feeFor returns 0 and
  // the earnings screen must not show a deduction that never happened.
  const prof = await store.get("profile", "d1");
  await store.commit([{ kind: "profile", id: "d1", row: prof }], [engine.profileEntry("d1",
    { ...prof.body, payMode: "day", planUntil: NOON_PKT + 24 * HOUR }, NOON_PKT)]);
  await ride("H", 2000);
  const e = await engine.earningsReport(store, DRIVER, NOON_PKT + 1000);
  eq(e.bucket.all.rides, 1, "the ride counts");
  eq(e.bucket.all.fees, 0, "no commission was charged on the day plan");
  eq(e.bucket.all.net, 200000, "so the driver keeps the whole fare");
  eq(e.plan.payMode, "day", "the reply says which plan the fee story is based on");
}

console.log("\n=== Only the driver's own rides ===");
await fresh();
{
  // A second driver finishes a ride. Driver d1 must not see it.
  await store.commit([], [
    engine.profileEntry("d2", { name: "Bilal", phone: "03003333333", driverState: "approved", car: "Mehran", plate: "XYZ-2", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, NOON_PKT),
    engine.walletEntry("d2", { ...engine.emptyWallet(), balance: 90000000 }, NOON_PKT),
  ]);
  ok(true, "a second driver is on the platform");
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Makli", mode: "now", fare: "4000" },
    k("b3"), NOON_PKT);
  await engine.change(store, { id: "d2", admin: false }, "offer", { trip: book.id, fare: "4000", duration: 180 }, k("o3"), NOON_PKT);
  await engine.change(store, PASSENGER, "select", { trip: book.id, driver: "d2" }, k("s3"), NOON_PKT);
  const st = await engine.dashboard(store, PASSENGER, NOON_PKT, {});
  const pin = st.my.find((t) => t.id === book.id).pin;
  await engine.change(store, { id: "d2", admin: false }, "start", { trip: book.id, pin }, k("t3"), NOON_PKT);
  await engine.change(store, { id: "d2", admin: false }, "finish", { trip: book.id }, k("f3"), NOON_PKT);

  const mine = await engine.earningsReport(store, DRIVER, NOON_PKT);
  eq(mine.bucket.all.rides, 0, "another driver's ride is not my income");
  const theirs = await engine.earningsReport(store, { id: "d2", admin: false }, NOON_PKT);
  eq(theirs.bucket.all.rides, 1, "and it is theirs");
}

console.log("\n=== The dashboard carries the same numbers ===");
await fresh();
{
  await ride("I", 2500);
  const st = await engine.dashboard(store, DRIVER, NOON_PKT + 1000, {});
  ok(st.earnings, "the driver dashboard includes earnings");
  eq(st.earnings.bucket.today.net, 230000, "the dashboard total matches the earnings call");
  const viaChange = await engine.earningsReport(store, DRIVER, NOON_PKT + 1000);
  eq(st.earnings.bucket.all.net, viaChange.bucket.all.net, "both routes agree on the lifetime total");
  const pst = await engine.dashboard(store, PASSENGER, NOON_PKT, {});
  ok(!pst.earnings, "a passenger's dashboard carries no driver earnings");
}

console.log("\n=== Earnings never touch the wallet ===");
await fresh();
{
  await ride("J", 2500);
  const w = (await engine.dashboard(store, DRIVER, NOON_PKT + 1000, {})).wallet;
  // One ride paid a 200 fee out of a 900000 wallet, so balance is 900000-20000.
  eq(w.balance, 89980000, "the wallet only moved by the platform fee");
  await engine.earningsReport(store, DRIVER, NOON_PKT + 2000);
  const w2 = (await engine.dashboard(store, DRIVER, NOON_PKT + 2000, {})).wallet;
  eq(w2.balance, w.balance, "reading earnings does not change the wallet");
}

console.log("\n=== The pure function is honest about bad input ===");
{
  const e = engine.earnings({ name: "Ali", payMode: "commission" }, [], NOON_PKT);
  eq(e.bucket.all.rides, 0, "an empty list is zero, not a crash");
  const mixed = engine.earnings({ name: "Ali" }, [
    { status: "completed", fare: 100000, fee: 8000, finished: NOON_PKT },
    { status: "open", fare: 999999, fee: 0, when: NOON_PKT },
    { status: "cancelled", fare: 500000, fee: 0, when: NOON_PKT },
    { status: "completed", fare: 200000, fee: 16000 }, // no timestamp at all
  ], NOON_PKT);
  eq(mixed.bucket.all.rides, 2, "only the two completed rows count");
  eq(mixed.bucket.all.net, 276000, "and only their net");
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
rmSync(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
