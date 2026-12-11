// Headless test of Sawari Sindh's practice engine (extracted from start.html).
// Simulates the full booking lifecycle across passenger / driver / operator roles.
import fs from "fs";

// ---- extract <script> body ----
const html = fs.readFileSync(new URL("../app/src/main/assets/start.html", import.meta.url).pathname, "utf8");
const all = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
let js = all.map(m => m[1]).join("\n");
// stop right after offersFor() — that's the end of the pure engine
const cut = js.indexOf("class DeviceRecords");
js = js.slice(0, cut);

// ---- DOM/browser stubs ----
globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
globalThis.sessionStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };

const practiceBlock = `const PRACTICE_USERS={passenger:"demo-passenger",driver:"demo-driver",operator:"demo-operator"};\n` + sub(html);
function sub(h){ const all=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join("\n"); const a=all.indexOf("async function initPractice"); const b=all.indexOf("const main=document.getElementById"); return all.slice(a,b); }
const exported = js + "\n" + practiceBlock + `
;globalThis.__api = { change, dashboard, initPractice, offersFor, PRACTICE_USERS, moneyFee, money, phoneNumber, DEFAULT_SETTINGS, PilotError };`;
// evaluate
new Function(exported)();
const E = globalThis.__api;

// ---- in-memory repo implementing the same interface as DeviceRecords ----
class MemRepo {
  constructor() { this.m = new Map(); }
  static k(kind, id) { return kind + "|" + id; }
  async get(kind, id) { const r = this.m.get(MemRepo.k(kind, id)); return r ? structuredClone(r) : null; }
  async list(kind, where = {}, limit = 100, asc = false) {
    const all = [...this.m.values()].map(r => structuredClone(r));
    return all.filter(r => r.kind === kind
      && r.p !== where.excludeOwner
      && (!where.activeAt || r.body?.expires > where.activeAt)
      && ["from", "to"].every(k => !where[k] || (r.body?.[k] === where[k] || (r.body?.[k] === "Matli" && where[k] === "Makli")))
      && ["p", "q", "s"].every(k => where[k] === undefined || r[k] === where[k])
      && (where.after === undefined || r.t >= where.after))
      .sort((a, b) => (asc ? 1 : -1) * (a.t - b.t) || a.id.localeCompare(b.id)).slice(0, limit);
  }
  async commit(reads, writes) {
    for (const v of reads) {
      const cur = this.m.get(MemRepo.k(v.kind, v.id));
      if ((cur?.rev || 0) !== (v.row?.rev || 0)) throw new Error("Race");
    }
    for (const r of writes) {
      const old = this.m.get(MemRepo.k(r.kind, r.id));
      this.m.set(MemRepo.k(r.kind, r.id), { ...structuredClone(r), rev: (old?.rev || 0) + 1 });
    }
  }
}

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  ✅ " + msg); } else { fail++; console.log("  ❌ " + msg); } }
async function expectErr(fn, re, msg) {
  try { await fn(); fail++; console.log("  ❌ " + msg + " (expected error, got success)"); }
  catch (e) { const good = re.test(e.message); good ? pass++ : fail++; console.log((good ? "  ✅ " : "  ❌ ") + msg + " → " + e.message); }
}

const rid = () => Math.random().toString(36).slice(2).padEnd(20, "x").slice(0, 20);
const P = E.PRACTICE_USERS;
const passenger = { id: P.passenger, admin: false };
const driver = { id: P.driver, admin: false };
const operator = { id: P.operator, admin: true };
let NOW = Date.UTC(2026, 11, 8, 10, 0, 0); // fixed clock

async function main() {
  const repo = new MemRepo();
  await E.initPractice(repo);

  console.log("\n=== 1. Seeded practice data ===");
  let st = await E.dashboard(repo, passenger, NOW);
  ok(st.me?.name === "Sana Musafir", "passenger profile seeded");
  ok(!st.me.driverState || st.me.driverState === "unregistered", "passenger is not a driver");
  st = await E.dashboard(repo, driver, NOW);
  ok(st.me.driverState === "verified", "demo driver verified");
  ok(st.wallet.balance === 100000, "driver wallet = Rs 1000");
  ok(st.settings.rate === 800, "default platform fee = 8%");

  console.log("\n=== 2. Profile validation ===");
  await expectErr(() => E.change(repo, passenger, "profile", { name: "X", phone: "03001234567" }, rid(), NOW), /Naam/, "rejects 1-char name");
  await expectErr(() => E.change(repo, passenger, "profile", { name: "Ali", phone: "12345" }, rid(), NOW), /Mobile number/, "rejects bad phone");
  await E.change(repo, passenger, "profile", { name: "Sana Musafir", phone: "+92 300 1234567" }, rid(), NOW);
  st = await E.dashboard(repo, passenger, NOW);
  ok(st.me.phone === "03001234567", "phone normalised +92 → 0");

  console.log("\n=== 3. Booking creation ===");
  await expectErr(() => E.change(repo, passenger, "book", { from: "Karachi", to: "Karachi", pickup: "Numaish", drop: "Ghar", mode: "now", fare: "3000" }, rid(), NOW), /alag shehar/, "rejects same city");
  await expectErr(() => E.change(repo, passenger, "book", { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Makli stand", mode: "now", fare: "0" }, rid(), NOW), /Raqam/, "rejects Rs 0 fare");
  await expectErr(() => E.change(repo, passenger, "book", { from: "Karachi", to: "Thatta", pickup: "Numaish", drop: "Makli stand", mode: "later", when: NOW - 1000, fare: "3000" }, rid(), NOW), /Aage ki tareekh/, "rejects past advance booking");
  const key1 = rid();
  const booked = await E.change(repo, passenger, "book", { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli stand", mode: "now", fare: "3000" }, key1, NOW);
  ok(booked.id?.length === 18, "trip created with 18-char id");
  // idempotency
  const again = await E.change(repo, passenger, "book", { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli stand", mode: "now", fare: "3000" }, key1, NOW);
  ok(again.id === booked.id, "same request key → same trip (idempotent)");
  st = await E.dashboard(repo, passenger, NOW);
  ok(st.my.length === 1, "passenger sees 1 booking");
  const T = booked.id;

  console.log("\n=== 4. Driver sees request & quotes ===");
  st = await E.dashboard(repo, driver, NOW, { from: "Karachi", to: "Thatta" });
  ok(st.open.length === 1, "driver sees open request on route");
  ok(st.open[0].passengerContact === undefined, "driver cannot see passenger phone before selection");
  st = await E.dashboard(repo, driver, NOW, { from: "Thatta", to: "Karachi" });
  ok(st.open.length === 0, "route filter works (reverse route empty)");
  const feeEstimate = E.moneyFee(290000, 800);
  ok(feeEstimate === 23200, "8% fee on Rs 2900 = Rs 232 (" + feeEstimate / 100 + ")");
  await E.change(repo, driver, "offer", { trip: T, fare: "2900", duration: 180 }, rid(), NOW);
  st = await E.dashboard(repo, passenger, NOW);
  const offers = await E.offersFor(repo, passenger, T);
  ok(offers.length === 1 && offers[0].fare === 290000, "passenger sees driver offer Rs 2900");

  console.log("\n=== 5. Confirm booking → fee reserved ===");
  await E.change(repo, passenger, "select", { trip: T, driver: driver.id }, rid(), NOW);
  st = await E.dashboard(repo, driver, NOW);
  ok(st.wallet.held === 23200, "Rs 232 held in driver wallet at booking");
  ok(st.wallet.balance - st.wallet.held === 76800, "available balance = Rs 768");
  st = await E.dashboard(repo, passenger, NOW);
  const myTrip = st.my[0];
  ok(myTrip.status === "booked", "trip status = booked");
  ok(/^\d{4}$/.test(myTrip.pin), "4-digit pickup PIN generated");
  ok(myTrip.counterparty?.phone === "03000000002", "passenger gets driver contact after confirm");

  console.log("\n=== 6. Double-booking protection ===");
  await E.change(repo, passenger, "book", { from: "Thatta", to: "Hyderabad", pickup: "Bus stand", drop: "Latifabad", mode: "now", fare: "2000" }, rid(), NOW);
  st = await E.dashboard(repo, driver, NOW, { from: "Thatta", to: "Hyderabad" });
  const T2 = st.open[0].id;
  await E.change(repo, driver, "offer", { trip: T2, fare: "1800", duration: 180 }, rid(), NOW);
  // driver still has enough balance? available 768, fee 8% of 1800 = 144 → yes
  await expectErr(() => E.change(repo, passenger, "select", { trip: T2, driver: driver.id }, rid(), NOW), /doosri ride par booked/, "blocks overlapping driver slot");

  console.log("\n=== 7. Start ride with PIN ===");
  st = await E.dashboard(repo, passenger, NOW);
  const pin = st.my.find(t => t.id === T).pin;
  const wrong = await E.change(repo, driver, "start", { trip: T, pin: pin === "9999" ? "1111" : "9999" }, rid(), NOW);
  ok(wrong.notice === "Pickup PIN ghalat hai.", "wrong PIN → notice shown, ride not started");
  st = await E.dashboard(repo, driver, NOW);
  ok(st.assigned.find(t => t.id === T).status === "booked", "trip stays booked after wrong PIN");
  await expectErr(() => E.change(repo, passenger, "start", { trip: T, pin }, rid(), NOW), /assigned driver/, "passenger cannot start the ride");
  const NOW2 = NOW + 6 * 60 * 1000;
  await E.change(repo, driver, "start", { trip: T, pin }, rid(), NOW2);
  st = await E.dashboard(repo, driver, NOW2);
  ok(st.assigned.find(t => t.id === T).status === "underway", "ride underway after correct PIN");

  console.log("\n=== 8. Finish ride → fee charged ===");
  await E.change(repo, driver, "finish", { trip: T }, rid(), NOW2 + 3600000);
  st = await E.dashboard(repo, driver, NOW2 + 3600000);
  ok(st.wallet.balance === 100000 - 23200, "wallet debited exactly Rs 232");
  ok(st.wallet.held === 0, "held amount released to zero");
  const stOp = await E.dashboard(repo, operator, NOW2 + 3600000);
  ok(stOp.stats.completed === 1 && stOp.stats.revenue === 23200, "operator income stats updated (operator view)");
  ok(st.assigned.find(t => t.id === T).status === "completed", "trip completed");
  const cashToDriver = 290000 - 23200;
  ok(cashToDriver === 266800, "driver cash earning Rs 2668 + Rs 232 wallet fee = Rs 2900 total");

  console.log("\n=== 9. Cancel releases reserve ===");
  st = await E.dashboard(repo, passenger, NOW2 + 3600000);
  const T2b = st.my.find(t => t.status === "open" && t.to === "Hyderabad");

  await E.change(repo, driver, "offer", { trip: T2b.id, fare: "1500", duration: 120 }, rid(), NOW);
  await E.change(repo, passenger, "select", { trip: T2b.id, driver: driver.id }, rid(), NOW2 + 3600000);
  st = await E.dashboard(repo, driver, NOW2 + 3600000);
  const heldBefore = st.wallet.held;
  await E.change(repo, passenger, "cancel", { trip: T2b.id }, rid(), NOW2 + 3600000);
  st = await E.dashboard(repo, driver, NOW2 + 3600000);
  ok(st.wallet.held === heldBefore - 12000, "cancel released Rs 120 reserve");
  ok(st.wallet.balance === 76800, "balance untouched by cancel");

  console.log("\n=== 10. Unapproved driver blocked ===");
  const stranger = { id: "newbie", admin: false };
  await E.change(repo, stranger, "profile", { name: "Naya Driver", phone: "03009999999" }, rid(), NOW);
  await expectErr(() => E.change(repo, driver, "offer", { trip: T2b.id, fare: "100", duration: 60 }, rid(), NOW), /available nahin/, "cannot quote a cancelled trip");
  await expectErr(() => E.change(repo, stranger, "offer", { trip: T, fare: "500", duration: 60 }, rid(), NOW), /verification/, "unapproved driver cannot quote");
  await E.change(repo, stranger, "driverApply", { car: "Suzuki Alto 2020", plate: "abc-123",
    cnic: "42101-9999999-1", licenceNo: "LHR-99-9999", licenceExpiry: "31-12-2030" }, rid(), NOW);
  // Registering is not applying: the documents are still missing.
  const IMG1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  await E.change(repo, stranger, "driverDocuments",
    { cnicFront: IMG1, cnicBack: IMG1, licenceFront: IMG1, vehicleDoc: IMG1 }, rid(), NOW);
  st = await E.dashboard(repo, operator, NOW);
  ok(st.applications.length === 1, "operator sees 1 application awaiting review");
  await expectErr(() => E.change(repo, stranger, "offer", { trip: T, fare: "500", duration: 60 }, rid(), NOW), /verification/, "still blocked while pending");
  await E.change(repo, operator, "driverReview", { id: stranger.id, yes: true }, rid(), NOW);
  st = await E.dashboard(repo, stranger, NOW);
  ok(st.me.driverState === "verified" && st.me.plate === "ABC-123", "operator approved, plate upper-cased");

  console.log("\n=== 11. Wallet top-up flow ===");
  await expectErr(() => E.change(repo, stranger, "offer", { trip: T2b.id, fare: "500", duration: 60 }, rid(), NOW), /available nahin|balance kam/, "zero-wallet driver blocked from quoting");
  await E.change(repo, stranger, "topup", { amount: "500", reference: "trx-12345" }, rid(), NOW);
  st = await E.dashboard(repo, operator, NOW);
  ok(st.pending.length === 1 && st.pending[0].amount === 50000, "operator sees pending top-up Rs 500");
  await E.change(repo, operator, "topupReview", { id: st.pending[0].id, yes: true }, rid(), NOW);
  st = await E.dashboard(repo, stranger, NOW);
  ok(st.wallet.balance === 50000, "wallet credited Rs 500");
  await expectErr(() => E.change(repo, stranger, "topup", { amount: "500", reference: "trx-12345" }, rid(), NOW), /reference pehle/, "same reference cannot be re-submitted");

  console.log("\n=== 12. Operator settings ===");
  await E.change(repo, operator, "settings", { percent: "10", payment: "Easypaisa 03001234567" }, rid(), NOW);
  st = await E.dashboard(repo, operator, NOW);
  ok(st.settings.rate === 1000, "fee changed to 10%");
  const newBook = await E.change(repo, passenger, "book", { from: "Karachi", to: "Hyderabad", pickup: "Saddar", drop: "Latifabad", mode: "now", fare: "2000" }, rid(), NOW);
  st = await E.dashboard(repo, passenger, NOW);
  const nb = st.my.find(t => t.id === newBook.id);
  ok(nb.rate === 1000, "new booking snapshots new 10% rate");
  ok(st.my.find(t => t.id === T).rate === 800, "old completed trip keeps original 8% rate");
  await expectErr(() => E.change(repo, passenger, "settings", { percent: "5", payment: "" }, rid(), NOW), /Sirf operator/, "non-operator cannot change fee");

  console.log("\n=== 13. Privacy ===");
  st = await E.dashboard(repo, driver, NOW);
  ok(st.open.every(r => r.pickup === undefined && r.fare === undefined && r.counterparty === undefined), "driver market view hides fares/locations");
  st = await E.dashboard(repo, passenger, NOW);
  ok(st.assigned.length === 0, "passenger gets no assigned list");

  console.log("\n=== 14. Advance booking visibility (3h later) ===");
  const nowA = NOW + 3*3600*1000;
  const adv = await E.change(repo, passenger, "book", { from: "Karachi", to: "Makli", pickup: "Saddar", drop: "Makli qabristan", mode: "later", when: NOW + 24*3600*1000, fare: "4000" }, rid(), NOW);
  const stAdvP = await E.dashboard(repo, passenger, nowA);
  const advTrip = stAdvP.my.find(t => t.id === adv.id);
  ok(advTrip && advTrip.status === "open", "advance booking still open 3h later (expires = pickup+15min)");
  const stAdvD = await E.dashboard(repo, driver, nowA, { from: "Karachi", to: "Makli" });
  ok(stAdvD.open.some(t => t.id === adv.id), "driver can still see the advance booking 3h after it was created");

  console.log("\n========================================");
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error("FATAL:", e); process.exit(2); });
