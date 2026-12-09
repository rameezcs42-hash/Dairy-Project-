// Driver onboarding: registration and verification are two different things.
//
// The rule the user asked for, in their words: "sirf phone OTP verify hone se
// driver ko bookings accept karne ki permission nahi milni chahiye." So these
// tests start by proving that a registered-but-unverified driver cannot touch a
// ride, and only then walk the document path to eligibility.
//
// Order of the gate, from the outside in:
//   unregistered -> docs_pending -> verified | docs_rejected
// and separately: a verified driver can still be suspended, and a verified
// driver can still have an expired licence. Both block new rides.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SqliteStore, installRace } from "../server/lib/store.mjs";
import * as engine from "../server/lib/engine.js";

installRace(engine.Race);
const dir = mkdtempSync(join(tmpdir(), "sawari-kyc-" + process.pid + "-"));
let store, dbCount = 0;

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const eq = (got, want, m) => ok(got === want, m + " (got " + JSON.stringify(got) + ", want " + JSON.stringify(want) + ")");
const throws = async (fn, re, msg) => {
  try { await fn(); ok(false, msg + " (threw nothing)"); }
  catch (e) { ok(re.test(e.message), msg + " → " + e.message); }
};

const k = (n) => ("kyc-" + n + "-xxxxxxxxxxxxx").slice(0, 30);
const NOW = Date.UTC(2026, 2, 15, 9, 0, 0);
const PASSENGER = { id: "p1", admin: false };
const DRIVER = { id: "d1", admin: false };
const OPERATOR = { id: "op", admin: true };

// A 1x1 PNG, which is exactly the shape a real upload has after normalisation.
const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const ALL_DOCS = { cnicFront: IMG, cnicBack: IMG, licenceFront: IMG, vehicleDoc: IMG };

async function fresh() {
  store = new SqliteStore(join(dir, "k" + (++dbCount) + ".db"));
  await store.commit([], [
    engine.profileEntry("p1", { name: "Sana Ahmed", phone: "03001111111", driverState: "unregistered", accountStatus: "active" }, NOW),
    engine.profileEntry("d1", { name: "Ali Raza", phone: "03002222222", driverState: "unregistered", accountStatus: "active" }, NOW),
    engine.walletEntry("d1", { ...engine.emptyWallet(), balance: 90000000 }, NOW),
    engine.item("config", engine.SLOT, { rate: 800, payment: "", dayRate: 50000, qr: "" }, { t: NOW }),
  ]);
}

// A passenger request a driver could bid on.
async function openTrip(tag = "a", at = NOW) {
  const book = await engine.change(store, PASSENGER, "book",
    { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", mode: "now", fare: "2500" },
    k("book" + tag), at);
  return book.id;
}

// Fully onboards d1 and returns the trip id used to prove it works.
async function verifyD1(tag = "v") {
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("apply" + tag), NOW);
  await engine.change(store, DRIVER, "driverDocuments", ALL_DOCS, k("docs" + tag), NOW);
  const q = (await engine.dashboard(store, OPERATOR, NOW, {})).applications.map((a) => a.id);
  await engine.change(store, OPERATOR, "driverReview", { id: "d1", yes: true }, k("rev" + tag), NOW);
  return q;
}

console.log("\n=== The states are what they say ===");
{
  eq(engine.driverStateOf({ driverState: "unregistered" }), "unregistered", "unregistered");
  eq(engine.driverStateOf({ driverState: "docs_pending" }), "docs_pending", "docs_pending");
  eq(engine.driverStateOf({ driverState: "verified" }), "verified", "verified");
  eq(engine.driverStateOf({ driverState: "docs_rejected" }), "docs_rejected", "docs_rejected");
  eq(engine.driverStateOf({}), "unregistered", "a missing state is unregistered, not a crash");
  eq(engine.driverStateOf({ driverState: "approved" }), "verified", "old 'approved' rows still count as verified");
  eq(engine.driverStateOf({ driverState: "pending" }), "docs_pending", "old 'pending' rows land in docs_pending");
  eq(engine.driverStateOf({ driverState: "rejected" }), "docs_rejected", "old 'rejected' rows land in docs_rejected");
}

console.log("\n=== Registration is not verification ===");
await fresh();
{
  const trip = await openTrip();
  // The driver has a phone number and a PIN, i.e. a working account.
  await throws(() => engine.change(store, DRIVER, "offer", { trip, fare: "2400", duration: 180 }, k("o0"), NOW),
    /verification zaroori/i, "an unregistered driver cannot quote");
  // Registering the car alone must not change that.
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a0"), NOW);
  const st = await engine.dashboard(store, DRIVER, NOW, {});
  eq(engine.driverStateOf(st.me), "unregistered", "registering the vehicle leaves them unregistered");
  await throws(() => engine.change(store, DRIVER, "offer", { trip, fare: "2400", duration: 180 }, k("o1"), NOW),
    /verification zaroori/i, "and they still cannot quote");
}

console.log("\n=== A partial upload does not open the gate ===");
await fresh();
{
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a1"), NOW);
  const r = await engine.change(store, DRIVER, "driverDocuments",
    { cnicFront: IMG, cnicBack: IMG }, k("d1"), NOW);
  eq(r.complete, false, "two of four documents is not complete");
  eq(r.submitted, 2, "but the two are stored");
  const st = await engine.dashboard(store, DRIVER, NOW, {});
  eq(engine.driverStateOf(st.me), "unregistered", "so the state stays unregistered");
}

console.log("\n=== All four documents put the driver in the review queue ===");
await fresh();
{
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a2"), NOW);
  const r = await engine.change(store, DRIVER, "driverDocuments", ALL_DOCS, k("d2"), NOW);
  eq(r.complete, true, "all four present");
  eq(r.driverState, "docs_pending", "the driver moves to docs_pending");
  const admin = await engine.dashboard(store, OPERATOR, NOW, {});
  const me = admin.applications.find((a) => a.id === "d1");
  ok(!!me, "the operator sees them in the queue");
  ok(me && me.cnic === "4210123456789", "with the CNIC");
  ok(me && me.licence && me.licence.expiry, "and the licence expiry");
  ok(me && Array.isArray(me.hasDocs) && me.hasDocs.length === 4, "and knows all four files arrived");
  ok(me && !me.cnicFront, "but the images are not dragged into the list");
  const pendingTrip = await openTrip("b");
  await throws(() => engine.change(store, DRIVER, "offer", { trip: pendingTrip, fare: "2400", duration: 180 }, k("o2"), NOW),
    /verification zaroori/i, "docs_pending is still not allowed to quote");
}

console.log("\n=== The operator approves, and only then can the driver work ===");
await fresh();
{
  const trip = await openTrip();
  await verifyD1();
  const st = await engine.dashboard(store, DRIVER, NOW, {});
  eq(engine.driverStateOf(st.me), "verified", "now verified");
  ok(st.me.verifiedAt === NOW, "with the approval time recorded");
  const q = await engine.change(store, DRIVER, "offer", { trip, fare: "2400", duration: 180 }, k("o3"), NOW);
  ok(true, "and the quote goes through");
  const admin = await engine.dashboard(store, OPERATOR, NOW, {});
  ok(admin.driverRoster.some((d) => d.id === "d1"), "the driver appears in the verified roster");
}

console.log("\n=== Rejection demands a reason and asks for re-upload ===");
await fresh();
{
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a4"), NOW);
  await engine.change(store, DRIVER, "driverDocuments", ALL_DOCS, k("d4"), NOW);
  await throws(() => engine.change(store, OPERATOR, "driverReview", { id: "d1", yes: false }, k("r4a"), NOW),
    /wajah/i, "rejecting without a reason is refused");
  await engine.change(store, OPERATOR, "driverReview",
    { id: "d1", yes: false, note: "CNIC ki tasveer dhundli hai" }, k("r4b"), NOW);
  const st = await engine.dashboard(store, DRIVER, NOW, {});
  eq(engine.driverStateOf(st.me), "docs_rejected", "the driver is docs_rejected");
  ok(st.me.reviewNote.includes("dhundli"), "and can read why");
  // Re-upload is allowed from a rejection, and puts them back in the queue.
  const again = await engine.change(store, DRIVER, "driverDocuments", { cnicFront: IMG }, k("d4b"), NOW);
  eq(again.complete, true, "re-uploading one file completes again");
  const st2 = await engine.dashboard(store, DRIVER, NOW, {});
  eq(engine.driverStateOf(st2.me), "docs_pending", "and they are back in the queue");
}

console.log("\n=== A verified driver cannot silently swap their documents ===");
await fresh();
{
  await verifyD1("x");
  await throws(() => engine.change(store, DRIVER, "driverDocuments", ALL_DOCS, k("swap"), NOW),
    /verified/i, "a verified driver cannot re-submit documents");
  await throws(() => engine.change(store, DRIVER, "driverApply",
    { car: "Mehran", plate: "XYZ-9", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("reapply"), NOW), /verified/i, "and cannot re-register a different car");
}

console.log("\n=== Suspension is not a document verdict ===");
await fresh();
{
  const trip = await openTrip();
  await verifyD1("s");
  // Verify the driver can work first.
  await engine.change(store, DRIVER, "offer", { trip, fare: "2400", duration: 180 }, k("o5"), NOW);
  await engine.change(store, OPERATOR, "driverSuspend", { id: "d1", suspend: true, note: "Passenger ki shikayat" }, k("sup1"), NOW);
  const st = await engine.dashboard(store, DRIVER, NOW, {});
  eq(engine.driverStateOf(st.me), "verified", "their documents are still verified");
  eq(st.me.accountStatus, "suspended", "but the account is suspended");
  ok(st.me.suspendNote.includes("shikayat"), "with the reason kept");
  const trip2 = await openTrip("t2");
  await throws(() => engine.change(store, DRIVER, "offer", { trip: trip2, fare: "2400", duration: 180 }, k("o6"), NOW),
    /suspend/i, "a suspended driver cannot quote");
  await throws(() => engine.change(store, DRIVER, "topup", { amount: 500, reference: "REF-9" }, k("tp6"), NOW),
    /suspend/i, "nor top up a wallet");
  const admin = await engine.dashboard(store, OPERATOR, NOW, {});
  ok(admin.suspended.some((d) => d.id === "d1"), "the operator sees them under suspended");
  ok(!admin.driverRoster.some((d) => d.id === "d1"), "and not in the active roster");
  // Lifting it restores everything without re-approving documents.
  await engine.change(store, OPERATOR, "driverSuspend", { id: "d1", suspend: false, note: "Maafi" }, k("sup2"), NOW);
  const back = await engine.dashboard(store, DRIVER, NOW, {});
  eq(back.me.accountStatus, "active", "the account is active again");
  eq(engine.driverStateOf(back.me), "verified", "still verified, no re-review needed");
  const q = await engine.change(store, DRIVER, "offer", { trip: trip2, fare: "2400", duration: 180 }, k("o7"), NOW);
  ok(true, "and quoting works again");
}

console.log("\n=== Suspension needs a reason ===");
await fresh();
{
  await verifyD1("z");
  await throws(() => engine.change(store, OPERATOR, "driverSuspend", { id: "d1", suspend: true }, k("sup3"), NOW),
    /wajah/i, "suspending without a reason is refused");
}

console.log("\n=== An expired licence blocks new bookings, automatically ===");
await fresh();
{
  // Approved with a licence that expires soon.
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "20-03-2026" },
    k("a8"), NOW);
  await engine.change(store, DRIVER, "driverDocuments", ALL_DOCS, k("d8"), NOW);
  await engine.change(store, OPERATOR, "driverReview", { id: "d1", yes: true }, k("r8"), NOW);

  // On the day before expiry the driver works normally.
  const before = Date.UTC(2026, 2, 19, 9, 0, 0);
  const t1 = await openTrip("e1", before);
  await engine.change(store, DRIVER, "offer", { trip: t1, fare: "2400", duration: 180 }, k("o8"), before);
  ok(true, "quoting works while the licence is valid");

  // The day after, the same driver is blocked without anyone touching the account.
  const after = Date.UTC(2026, 2, 25, 9, 0, 0);
  const st = await engine.dashboard(store, DRIVER, after, {});
  eq(engine.driverStateOf(st.me), "verified", "the account is untouched");
  ok(!engine.licenceValid(st.me.licence, after), "but the licence has lapsed");
  const t2 = await openTrip("e2", after);
  await throws(() => engine.change(store, DRIVER, "offer", { trip: t2, fare: "2400", duration: 180 }, k("o9"), after),
    /muddat khatam/i, "so quoting is refused");
}

console.log("\n=== An expired licence cannot be approved in the first place ===");
await fresh();
{
  await throws(() => engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "01-01-2020" },
    k("a10"), NOW), /guzar chuki/i, "an expired expiry date is refused at registration");
}

console.log("\n=== The CNIC is checked, not just stored ===");
await fresh();
{
  await throws(() => engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "123", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a11"), NOW), /13/i, "a short CNIC is refused");
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "42101-2345678-9", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a12"), NOW);
  const st = await engine.dashboard(store, DRIVER, NOW, {});
  eq(st.me.cnic, "4210123456789", "dashes are stripped, the digits are kept");
}

console.log("\n=== Only the operator reviews ===");
await fresh();
{
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a13"), NOW);
  await engine.change(store, DRIVER, "driverDocuments", ALL_DOCS, k("d13"), NOW);
  await throws(() => engine.change(store, DRIVER, "driverReview", { id: "d1", yes: true }, k("self"), NOW),
    /operator/i, "a driver cannot approve themselves");
  await throws(() => engine.change(store, PASSENGER, "driverReview", { id: "d1", yes: true }, k("p13"), NOW),
    /operator/i, "and neither can a passenger");
  await throws(() => engine.change(store, DRIVER, "driverSuspend", { id: "d1", suspend: true, note: "x y z" }, k("s13"), NOW),
    /operator/i, "a driver cannot suspend anyone");
}

console.log("\n=== The approval gate refuses a queue that is not ready ===");
await fresh();
{
  await engine.change(store, DRIVER, "driverApply",
    { car: "Corolla", plate: "ABC-123", cnic: "4210123456789", licenceNo: "LHR-99-1234", licenceExpiry: "31-12-2030" },
    k("a14"), NOW);
  // Still unregistered: documents missing entirely.
  await throws(() => engine.change(store, OPERATOR, "driverReview", { id: "d1", yes: true }, k("r14"), NOW),
    /review ke liye tayyar nahin/i, "an empty application cannot be approved");
}

console.log("\n=== Documents are fetched one at a time, operator only ===");
await fresh();
{
  await verifyD1("doc");
  const d = await engine.driverDoc(store, OPERATOR, "d1", "cnicFront");
  ok(d && d.data === IMG, "the operator can open the CNIC image");
  ok(d.name && d.name.length > 0, "with a human name");
  await throws(() => engine.driverDoc(store, DRIVER, "d1", "cnicFront"),
    /operator/i, "a driver cannot read the document endpoint");
  await throws(() => engine.driverDoc(store, OPERATOR, "d1", "passport"),
    /qism ghalat/i, "an unknown document kind is refused");
  await throws(() => engine.driverDoc(store, OPERATOR, "nobody", "cnicFront"),
    /nahin mila/i, "an unknown driver is a 404");
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
rmSync(dir, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
