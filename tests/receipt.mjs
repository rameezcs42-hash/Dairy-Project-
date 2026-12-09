// Receipts. A receipt is the one place in this app whose numbers must never
// move: a passenger shows it to justify a fare, a driver keeps it as proof of
// what the platform took. So these tests care less about the layout and more
// about the promise - change the fee afterwards and the receipt must not budge.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SqliteStore, installRace } from "../server/lib/store.mjs";
import * as engine from "../server/lib/engine.js";

installRace(engine.Race);
const dir = mkdtempSync(join(tmpdir(), "sawari-receipt-" + process.pid + "-"));
let store, dbCount = 0;

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const eq = (got, want, m) => ok(got === want, m + " (got " + JSON.stringify(got) + ", want " + JSON.stringify(want) + ")");
const throws = async (fn, re, msg) => {
  try { await fn(); ok(false, msg); }
  catch (e) { ok(re.test(e.message), msg + " (" + e.message + ")"); }
};

const k = (n) => ("rcpt-" + n + "-xxxxxxxxxxxxx").slice(0, 30);
const NOW = Date.UTC(2026, 2, 15, 9, 0, 0);
const PASSENGER = { id: "p1", admin: false };
const DRIVER = { id: "d1", admin: false };

async function fresh() {
  store = new SqliteStore(join(dir, "r" + (++dbCount) + ".db"));
  await store.commit([], [
    engine.profileEntry("p1", { name: "Sana Ahmed", phone: "03001111111", driverState: "none", payMode: "commission", planUntil: 0 }, NOW),
    engine.profileEntry("d1", { name: "Ali Raza", phone: "03002222222", driverState: "approved", car: "Corolla", plate: "ABC-123", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, NOW),
    engine.walletEntry("d1", { ...engine.emptyWallet(), balance: 90000000 }, NOW),
    engine.item("config", engine.SLOT, { rate: 800, payment: "", dayRate: 50000, qr: "" }, { t: NOW }),
  ]);
}

// Runs a ride to completion and returns its id.
async function ride(tag, fare) {
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", mode: "now", fare: String(fare) },
    k("b" + tag), NOW);
  await engine.change(store, DRIVER, "offer", { trip: book.id, fare: String(fare), duration: 180 }, k("o" + tag), NOW);
  await engine.change(store, PASSENGER, "select", { trip: book.id, driver: "d1" }, k("s" + tag), NOW);
  const st = await engine.dashboard(store, PASSENGER, NOW, {});
  const pin = st.my.find((t) => t.id === book.id).pin;
  await engine.change(store, DRIVER, "start", { trip: book.id, pin }, k("t" + tag), NOW);
  await engine.change(store, DRIVER, "finish", { trip: book.id }, k("f" + tag), NOW);
  return book.id;
}

console.log("\n=== A receipt exists the moment the ride completes ===");
await fresh();
const r1 = await ride("A", 2400);
{
  const r = await engine.receiptFor(store, PASSENGER, r1);
  ok(!!r, "the ride has a receipt straight away");
  eq(r.trip, r1, "it is tied to the ride");
  eq(r.from, "Karachi", "it records where the ride started");
  eq(r.to, "Thatta", "and where it ended");
  eq(r.pickup, "Numaish Chowrangi", "the exact pickup is kept");
  eq(r.drop, "Makli bus stand", "and the exact drop");
  eq(r.fare, 240000, "the fare is in paisa, as everywhere else");
}

console.log("\n=== The arithmetic on the receipt adds up ===");
{
  const r = await engine.receiptFor(store, PASSENGER, r1);
  // 8% of Rs 2,400 = Rs 192.
  eq(r.rate, 800, "the rate is stored on the receipt, not looked up later");
  eq(r.fee, 19200, "the fee is 8% of the fare");
  eq(r.net, 240000 - 19200, "net is fare minus fee");
  ok(r.net === r.fare - r.fee, "and it agrees with itself");
}

console.log("\n=== It names both people and the car ===");
{
  const r = await engine.receiptFor(store, PASSENGER, r1);
  eq(r.driverName, "Ali Raza", "the driver's name");
  eq(r.driverPhone, "03002222222", "and phone");
  eq(r.car, "Corolla", "the car");
  eq(r.plate, "ABC-123", "and its plate");
  eq(r.passengerName, "Sana Ahmed", "the passenger's name");
  eq(r.passengerPhone, "03001111111", "and phone");
}

console.log("\n=== It carries the completion time ===");
{
  const r = await engine.receiptFor(store, PASSENGER, r1);
  eq(r.completedAt, NOW, "the completion timestamp is frozen in");
}

console.log("\n=== A later fee change does NOT rewrite the receipt ===");
{
  // The operator raises the commission after the fact. Every live screen moves;
  // the receipt must not.
  const cfg = await store.get("config", engine.SLOT);
  await store.commit([{ kind: "config", id: engine.SLOT, row: cfg }],
    [engine.item("config", engine.SLOT, { rate: 1500, payment: "", dayRate: 50000, qr: "" }, { t: NOW + 1000 })]);
  const r = await engine.receiptFor(store, PASSENGER, r1);
  eq(r.fee, 19200, "the fee on the receipt is still the original 192");
  eq(r.rate, 800, "and the rate is still 8%");
  eq(r.net, 220800, "so net is unchanged");
}

console.log("\n=== Both sides can read it, nobody else can ===");
{
  const asDriver = await engine.receiptFor(store, DRIVER, r1);
  eq(asDriver.trip, r1, "the driver can open their own ride's receipt");

  await store.commit([], [engine.profileEntry("p2", { name: "Bilal Khan", phone: "03003333333", driverState: "none", payMode: "commission", planUntil: 0 }, NOW)]);
  await throws(() => engine.receiptFor(store, { id: "p2", admin: false }, r1), /aapki nahin hai/i, "a stranger cannot read it");

  const asAdmin = await engine.receiptFor(store, { id: "p9", admin: true }, r1);
  eq(asAdmin.trip, r1, "the operator can, for support");
}

console.log("\n=== There is no receipt before completion ===");
await fresh();
{
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Hyderabad", pickup: "Saddar", drop: "Latifabad", mode: "now", fare: "1500" },
    k("open"), NOW);
  await throws(() => engine.receiptFor(store, PASSENGER, book.id), /abhi nahin bani/i, "an open request has no receipt");
  await throws(() => engine.receiptFor(store, PASSENGER, "NOPE"), /abhi nahin bani/i, "a made-up id has none either");
}

console.log("\n=== A ride that is only underway has no receipt yet ===");
await fresh();
{
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Makli", mode: "now", fare: "2000" }, k("u1"), NOW);
  await engine.change(store, DRIVER, "offer", { trip: book.id, fare: "2000", duration: 180 }, k("u2"), NOW);
  await engine.change(store, PASSENGER, "select", { trip: book.id, driver: "d1" }, k("u3"), NOW);
  const st = await engine.dashboard(store, PASSENGER, NOW, {});
  const pin = st.my.find((t) => t.id === book.id).pin;
  await engine.change(store, DRIVER, "start", { trip: book.id, pin }, k("u4"), NOW);
  await throws(() => engine.receiptFor(store, PASSENGER, book.id), /abhi nahin bani/i, "an underway ride has no receipt");
}

console.log("\n=== Finishing twice cannot make two receipts ===");
await fresh();
{
  const id = await ride("B", 1000);
  const before = await engine.receiptFor(store, PASSENGER, id);
  await throws(() => engine.change(store, DRIVER, "finish", { trip: id }, k("again"), NOW + 5000), /pehle shuru honi chahiye/i, "a completed ride cannot be finished again");
  const after = await engine.receiptFor(store, PASSENGER, id);
  eq(after.fare, before.fare, "and the receipt is untouched");
  eq(after.fee, before.fee, "including the fee");
  eq(after.completedAt, before.completedAt, "including the timestamp");
}

console.log("\n=== The ride carries a receipt flag for the screen ===");
await fresh();
{
  const id = await ride("C", 1800);
  const ps = await engine.dashboard(store, PASSENGER, NOW, {});
  const trip = ps.my.find((t) => t.id === id);
  ok(trip.receipt === true, "the passenger sees that a receipt is available");
  const ds = await engine.dashboard(store, DRIVER, NOW, {});
  const dTrip = ds.assigned.find((t) => t.id === id);
  ok(dTrip.receipt === true, "and so does the driver");
  const other = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Saddar", drop: "Latifabad", mode: "now", fare: "900" }, k("d1"), NOW);
  const ps2 = await engine.dashboard(store, PASSENGER, NOW, {});
  const open = ps2.my.find((t) => t.id === other.id);
  ok(!open.receipt, "an open request has no receipt flag");
}

console.log("\n=== The pure builder is honest about a sparse trip ===");
{
  const r = engine.receiptBody({ id: "T1", passenger: "p1", driver: "d1", from: "Karachi", to: "Thatta", fare: 100000, fee: 8000, rate: 800 }, NOW);
  eq(r.net, 92000, "net still computes");
  eq(r.driverName, "", "a missing contact becomes empty text, not 'undefined'");
  eq(r.plate, "");
  eq(r.completedAt, NOW, "and a missing finish time falls back to now");
  const bare = engine.receiptBody({ id: "T2" }, NOW);
  eq(bare.fare, 0, "no fare is zero, not NaN");
  eq(bare.net, 0, "and net follows");
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
rmSync(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
