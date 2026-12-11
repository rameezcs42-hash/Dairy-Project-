// Driver ratings: the trust signal a passenger uses to choose between offers.
// These run the real engine against SQLite, exactly as the app does in practice
// mode and the server does over the network.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SqliteStore, installRace } from "../server/lib/store.mjs";
import * as engine from "../server/lib/engine.js";

installRace(engine.Race);
const dir = mkdtempSync(join(tmpdir(), "sawari-rate-" + process.pid + "-"));
const store = new SqliteStore(join(dir, "t.db"));

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const throws = async (fn, re, msg) => {
  try { await fn(); ok(false, msg); }
  catch (e) { ok(re.test(e.message), msg + " (" + e.message + ")"); }
};

const k = (n) => ("rate-test-" + n + "-xxxxxxxx").slice(0, 30);
const NOW = Date.now();

async function seed() {
  await store.commit([], [
    engine.profileEntry("p1", { name: "Sana", phone: "03001111111", driverState: "none", payMode: "commission", planUntil: 0 }, NOW),
    engine.profileEntry("d1", { name: "Ali", phone: "03002222222", driverState: "approved", car: "Corolla", plate: "ABC-1", licence: { no: "LHR-99-0001", expiry: 4102444800000 }, payMode: "commission", planUntil: 0 }, NOW),
    engine.walletEntry("d1", { ...engine.emptyWallet(), balance: 500000 }, NOW),
    engine.item("config", engine.SLOT, { rate: 800, payment: "", dayRate: 50000, qr: "" }),
  ]);
}

// Drive one trip to completion so there is something to rate.
async function completedTrip(tag) {
  const book = await engine.change(store, { id: "p1", admin: false }, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", mode: "now", fare: "2500" },
    k("book" + tag), NOW);
  await engine.change(store, { id: "d1", admin: false }, "offer",
    { trip: book.id, fare: "2400", duration: 180 }, k("offer" + tag), NOW);
  await engine.change(store, { id: "p1", admin: false }, "select",
    { trip: book.id, driver: "d1" }, k("sel" + tag), NOW);
  const st = await engine.dashboard(store, { id: "p1", admin: false }, NOW, {});
  const pin = st.my.find((t) => t.id === book.id).pin;
  await engine.change(store, { id: "d1", admin: false }, "start",
    { trip: book.id, pin }, k("start" + tag), NOW);
  await engine.change(store, { id: "d1", admin: false }, "finish",
    { trip: book.id }, k("fin" + tag), NOW);
  return book.id;
}

console.log("\n=== Before any rating ===");
await seed();
{
  const st = await engine.dashboard(store, { id: "d1", admin: false }, NOW, {});
  ok(st.rating && st.rating.count === 0, "a new driver has no rating count");
  ok(Array.isArray(st.reviews) && st.reviews.length === 0, "no reviews yet");
}

const tripA = await completedTrip("A");
console.log("\n=== Only the passenger, only after completion ===");
{
  await throws(() => engine.change(store, { id: "d1", admin: false }, "rate",
    { trip: tripA, stars: 5 }, k("drv"), NOW), /musafir/i, "a driver cannot rate");

  await throws(() => engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripA, stars: 0 }, k("z0"), NOW), /1 se 5/, "zero stars is rejected");
  await throws(() => engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripA, stars: 6 }, k("z6"), NOW), /1 se 5/, "six stars is rejected");
  await throws(() => engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripA, stars: 3.4 }, k("z3"), NOW), /1 se 5/, "a fraction is not a star count");
  await throws(() => engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripA, stars: "abc" }, k("zab"), NOW), /1 se 5/, "text is rejected");
}

console.log("\n=== A real rating ===");
{
  await engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripA, stars: 4, comment: "Waqt par aaye, gaari saaf thi" }, k("good"), NOW);

  const driver = await store.get("profile", "d1");
  ok(driver.body.ratingCount === 1, "the driver's count is 1");
  ok(driver.body.rating === 4, "the average is exactly the rating given");

  const st = await engine.dashboard(store, { id: "d1", admin: false }, NOW, {});
  ok(st.rating.average === 4 && st.rating.count === 1, "the driver tab shows it");
  ok(st.reviews.length === 1 && st.reviews[0].stars === 4, "the review appears in the driver's list");
  ok(st.reviews[0].comment.includes("Waqt par"), "the comment is kept");
  ok(st.reviews[0].from === "Karachi", "the review carries the corridor");

  const mine = await engine.dashboard(store, { id: "p1", admin: false }, NOW, {});
  const trip = mine.my.find((t) => t.id === tripA);
  ok(trip.rating && trip.rating.stars === 4, "the passenger sees their own rating on the trip");
}

console.log("\n=== Cannot rate twice ===");
{
  await throws(() => engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripA, stars: 1 }, k("twice"), NOW), /pehle di ja chuki/i, "a second rating on the same trip is refused");

  const driver = await store.get("profile", "d1");
  ok(driver.body.ratingCount === 1, "the count did not move");
  ok(driver.body.rating === 4, "the average did not move");
}

console.log("\n=== The average over several rides ===");
{
  const tripB = await completedTrip("B");
  await engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripB, stars: 5 }, k("b5"), NOW);
  let driver = await store.get("profile", "d1");
  ok(driver.body.ratingCount === 2, "count is 2");
  ok(driver.body.rating === 4.5, `average is 4.5 (got ${driver.body.rating})`);

  const tripC = await completedTrip("C");
  await engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripC, stars: 5 }, k("c5"), NOW);
  driver = await store.get("profile", "d1");
  ok(driver.body.ratingCount === 3, "count is 3");
  ok(driver.body.rating === 4.7, `average rounds to one decimal: 4.7 (got ${driver.body.rating})`);

  const tripD = await completedTrip("D");
  await engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripD, stars: 1, comment: "" }, k("d1s"), NOW);
  driver = await store.get("profile", "d1");
  ok(driver.body.ratingCount === 4, "count is 4");
  ok(driver.body.rating === 3.8, `average is 3.8 (got ${driver.body.rating})`);
  ok((await store.get("rating", tripD))?.body.comment === "", "an empty comment is allowed");
}

console.log("\n=== Offers carry the rating ===");
{
  const book = await engine.change(store, { id: "p1", admin: false }, "book",
    { from: "Thatta", to: "Hyderabad", pickup: "Thatta bus stand", drop: "Latifabad", mode: "now", fare: "1800" },
    k("newbook"), NOW);
  await engine.change(store, { id: "d1", admin: false }, "offer",
    { trip: book.id, fare: "1700", duration: 120 }, k("newoffer"), NOW);
  const offers = await engine.offersFor(store, { id: "p1", admin: false }, book.id);
  ok(offers.length === 1, "the offer exists");
  ok(offers[0].rating === 3.8, "the offer carries the driver's average");
  ok(offers[0].ratingCount === 4, "the offer carries the count, so one 5-star is not misleading");
}

console.log("\n=== Rating does not touch money or the ride ===");
{
  const before = (await store.get("wallet", "d1"))?.body;
  const trip = (await store.get("trip", tripA)).body;
  ok(trip.status === "completed", "the trip stays completed");
  ok(trip.fee === 19200, "the fee is untouched");
  ok(before.balance === 500000 - 19200 * 4, `the wallet moved only by the four fees (got ${before.balance})`);
}

console.log("\n=== Text is bounded ===");
{
  const tripE = await completedTrip("E");
  await engine.change(store, { id: "p1", admin: false }, "rate",
    { trip: tripE, stars: 5, comment: "x".repeat(5000) }, k("long"), NOW);
  const row = (await store.get("rating", tripE)).body;
  ok(row.comment.length <= 200, `a very long comment is truncated to 200 chars (got ${row.comment.length})`);
}

store.close();
rmSync(dir, { recursive: true, force: true });
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
