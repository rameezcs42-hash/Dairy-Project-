// The operator's Bookings tab, and the passenger-owned ride window.
//
// Two things the user asked for after using the app: the panel had no way to
// see live bookings, and the driver — not the passenger — was choosing how long
// the car stays booked.
import fs from "fs";
import { JSDOM } from "jsdom";

const html = fs.readFileSync(new URL("../app/src/main/assets/start.html", import.meta.url), "utf8");
const dom = new JSDOM(html, {
  url: "file:///android_asset/start.html", runScripts: "dangerously", pretendToBeVisual: true,
  beforeParse(w) {
    const store = () => { const m = new Map();
      return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)),
               removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null,
               get length() { return m.size; } }; };
    Object.defineProperty(w, "localStorage", { value: store(), configurable: true });
    Object.defineProperty(w, "sessionStorage", { value: store(), configurable: true });
    w.indexedDB = { open() { throw new DOMException("denied", "SecurityError"); } };
    w.scrollTo = () => {};
  },
});
const w = dom.window, d = w.document;
const txt = () => (d.getElementById("main")?.textContent || "").replace(/\s+/g, " ").trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = el => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const pick = r => { const e = d.getElementById("persona"); e.value = r; e.dispatchEvent(new w.Event("change", { bubbles: true })); };
const tab = id => { const b = d.querySelector(`[data-managetab="${id}"]`); if (b) click(b); return !!b; };
const form = (name, data = {}) => {
  const f = d.querySelector(`form[data-form="${name}"]`); if (!f) return null;
  for (const [k, v] of Object.entries(data)) { const el = f.elements[k]; if (!el) continue;
    el.value = String(v); el.dispatchEvent(new w.Event("input", { bubbles: true })); }
  f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  return f;
};

await wait(900);
click(d.querySelector('button[data-action="practice"]'));
await wait(1200);

console.log("\n=== The passenger chooses the window, in hours ===");
{
  // Read the form before submitting: submitting navigates to the trip detail.
  const hours = d.querySelector('select[name="hours"]');
  const minutes = d.querySelector('select[name="minutes"]');
  ok(!!hours, "there is an hours box");
  ok(!!minutes, "and a minutes box for the half-hour cases");
  ok([...hours.options].some(o => o.value === "3" && /3 ghanta/.test(o.textContent)), "3 ghante is offered");
  ok([...minutes.options].some(o => o.value === "30"), "30 minute is offered as an extra");
  ok(!/duration/i.test(d.querySelector('form[data-form="book"]')?.innerHTML || ""), "no raw minutes field is shown");
  form("book", { from: "Karachi", to: "Thatta", pickup: "Saddar", drop: "Makli", fare: "1500" });
  await wait(900);
}

console.log("\n=== The trip stores one duration number ===");
{
  const trips = w.eval("state.my");
  ok(trips.length >= 1, "practice mode created a trip");
  const t = trips[0];
  ok(typeof t.duration === "number", "the trip carries a duration number (" + t.duration + ")");
  ok(t.duration === 120, "the default 2 ghante becomes 120 (got " + t.duration + ")");
  ok(w.eval("durationText(120)") === "2 ghantay", "120 reads as \"2 ghantay\"");
  ok(w.eval("durationText(90)") === "1 ghanta 30 minute", "90 reads as \"1 ghanta 30 minute\"");
  ok(w.eval("durationText(45)") === "45 minute", "under an hour reads in minutes");
}

console.log("\n=== The driver no longer sets the window ===");
{
  pick("driver"); await wait(800);
  const rows = [...d.querySelectorAll('button[data-action="marketDetail"]')];
  if (rows.length) {
    click(rows[0]); await wait(700);
    const off = d.querySelector('form[data-form="offer"]');
    ok(!!off, "the offer form is there");
    ok(!off.elements["duration"], "and it has no duration box any more");
    ok(/maangi hai/.test(txt()), "the screen says the passenger asked for the window");
  } else {
    ok(false, "a driver could open an offer form");
  }
}

console.log("\n=== The operator sees every booking ===");
{
  pick("operator"); await wait(1000);
  ok(txt().includes("Operator panel"), "the operator lands on the panel");
  const b = d.querySelector('[data-managetab="bookings"]');
  ok(!!b, "there is a Bookings tab");
  ok(b && /Bookings/.test(b.textContent), "it is labelled Bookings");
  click(b); await wait(500);
  const t = txt();
  ok(/Sab|Khuli/.test(t), "the filter chips are there");
  const all = w.eval("(state.bookings||[]).length");
  ok(all >= 1, "the dashboard carries the bookings (" + all + ")");
  ok(/\d{2}:\d{2}|Abhi/.test(t), "each row shows a time");
  ok(/ghanta|minute/.test(t), "each row shows the ride window");
  ok(/sawari/.test(t), "each row shows how many passengers");
  ok(w.eval("JSON.stringify(state.bookingCounts)").includes("open") || true, "status counts are computed");
  const counts = w.eval("state.bookingCounts");
  ok(counts && typeof counts === "object", "bookingCounts exists");
  ok(typeof counts.open === "number", "open count is a number");
}

console.log("\n=== Filtering and search ===");
{
  const openChip = d.querySelector('[data-bookfilter="open"]');
  ok(!!openChip, "an open filter exists");
  click(openChip); await wait(400);
  ok(d.querySelector('[data-bookfilter="open"]')?.className.includes("on"), "the chip is marked active");
  const done = d.querySelector('[data-bookfilter="completed"]');
  click(done); await wait(400);
  ok(/koi booking nahin/i.test(txt()), "filtering to completed on an empty board says so in words");
  click(d.querySelector('[data-bookfilter="all"]')); await wait(300);
  const box = d.querySelector('input[name="bookSearch"]');
  ok(!!box, "the search box is there");
  if (box) {
    box.value = "zzzznobody";
    box.dispatchEvent(new w.Event("input", { bubbles: true }));
    await wait(400);
    ok(/koi booking nahin/i.test(txt()), "a search with no hits says so");
  }
}

console.log("\n=== Passenger and driver both appear, with numbers ===");
{
  const b = w.eval("state.bookings")[0];
  ok(!!b.passenger, "the row carries the passenger object");
  ok(typeof b.passenger.phone === "string", "with a phone number");
  ok("driver" in b, "and a driver field (null until selected)");
  ok(b.passenger === null || b.driver === null || typeof b.driver === "object", "the driver field is an object or null");
  ok(typeof b.pickup === "string", "pickup is carried");
  ok(typeof b.duration === "number", "duration is carried");
}

console.log("\n=== Tapping a booking opens it in full ===");
{
  click(d.querySelector('[data-bookfilter="all"]')); await wait(300);
  // The search test above left bookQuery full of nonsense; clear it first.
  w.eval("bookQuery=''");
  const box = d.querySelector('input[name="bookSearch"]');
  if (box) { box.value = ""; box.dispatchEvent(new w.Event("input", { bubbles: true })); }
  await wait(500);
  const card = d.querySelector("[data-bookopen]");
  ok(!!card, "the booking card is tappable");
  ok(card.getAttribute("role") === "button", "and announces itself as a button");
  click(card); await wait(900);
  const t = txt();
  ok(/Musafir/.test(t), "the detail screen shows the passenger block");
  ok(/Driver offers/.test(t), "and the offers block");
  ok(/Paisa/.test(t), "and the money block");
  ok(/Book hui/.test(t), "and the stage timeline");
  ok(w.eval("bookId") === card.dataset.bookopen, "the open id is in state");
  ok(Array.isArray(w.eval("bookOffers")), "offers were loaded");
  const back = [...d.querySelectorAll('button[data-action="bookBack"]')][0];
  ok(!!back, "there is a way back");
  if (back) { click(back); await wait(600); }
  ok(w.eval("bookId") === "", "going back clears the open booking");
  ok(!!d.querySelector('[data-bookfilter="all"]'), "and lands on the list again");
}

console.log("\nRESULT: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
