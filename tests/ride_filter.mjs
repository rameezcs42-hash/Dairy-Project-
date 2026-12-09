// The booking list filter. The tricky part is not the filtering itself but what
// counts as what: an open request whose expiry has passed must be findable under
// "Cancel/Expired", not under "Khuli", or a passenger would keep tapping a
// booking that is already dead.
import fs from "fs";
import { JSDOM } from "jsdom";
const file = new URL("../app/src/main/assets/start.html", import.meta.url).pathname;
const html = fs.readFileSync(file, "utf8");
const dom = new JSDOM(html, { url: "file:///android_asset/start.html", runScripts: "dangerously", pretendToBeVisual: true,
  beforeParse(w) {
    const store = (i) => { const m = new Map(Object.entries(i || {})); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
    Object.defineProperty(w, "localStorage", { value: store(), configurable: true });
    Object.defineProperty(w, "sessionStorage", { value: store(), configurable: true });
    w.indexedDB = { open() { throw new DOMException("denied", "SecurityError"); } };
  } });
const w = dom.window, d = w.document;
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(900);
[...d.querySelectorAll("button")].find(b => /practice/i.test(b.textContent)).click();
await sleep(900);

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const txt = () => (d.getElementById("main").textContent || "").replace(/\s+/g, " ").trim();
const htmlNow = () => d.getElementById("main").innerHTML;

// ---------- the pure function ----------
console.log("=== The pure filter ===");
{
  const now = Date.now();
  const rows = [
    { id: "a", from: "Karachi", to: "Thatta", status: "completed", when: now - 86400000 },
    { id: "b", from: "Karachi", to: "Hyderabad", status: "open", when: now + 3600000, expires: now + 7200000 },
    { id: "c", from: "Makli", to: "Thatta", status: "open", when: now - 3600000, expires: now - 1800000 },
    { id: "d", from: "Karachi", to: "Thatta", status: "cancelled", when: now - 172800000 },
    { id: "e", from: "Thatta", to: "Hyderabad", status: "booked", when: now + 7200000, expires: now + 9000000 },
  ];
  // w.eval reaches the page's own lexical scope.
  const F = w.eval("filterTrips");
  ok(typeof F === "function", "filterTrips is reachable from the page");

  let r = F(rows, {}, now);
  ok(r.shown === 5 && r.total === 5, "no filter shows everything");
  ok(r.rows[0].when >= r.rows[1].when, "newest first");

  r = F(rows, { status: "completed" }, now);
  ok(r.shown === 1 && r.rows[0].id === "a", "status=completed picks the finished ride");

  r = F(rows, { status: "open" }, now);
  ok(r.shown === 1 && r.rows[0].id === "b", "an expired open request is not 'open' any more");

  r = F(rows, { status: "expired" }, now);
  ok(r.shown === 1 && r.rows[0].id === "c", "the expired request is filed under expired");

  r = F(rows, { route: "Karachi → Thatta" }, now);
  ok(r.shown === 2, "route matches both directions that share the label");
  ok(r.rows.every(x => (x.from + " → " + x.to).includes("Karachi → Thatta")), "and only those");

  r = F(rows, { route: "hyderabad" }, now);
  ok(r.shown === 2, "route search is case-insensitive");

  r = F(rows, { when: "future" }, now);
  ok(r.shown === 2 && r.rows.every(x => x.when > now), "future only");

  r = F(rows, { when: "past" }, now);
  ok(r.shown === 3 && r.rows.every(x => x.when <= now), "past only");

  r = F(rows, { status: "completed", route: "Makli" }, now);
  ok(r.shown === 0, "filters combine (AND)");

  r = F([], {}, now);
  ok(r.shown === 0 && r.total === 0, "an empty list is not a crash");
}

// ---------- the screen ----------
console.log("=== The screen shows the controls ===");
const now = Date.now();
w.eval(`state.now=${now};
 state.my=[
  {id:"t1",from:"Karachi",to:"Thatta",when:${now - 3600000},status:"completed",fare:48000,fee:19200,rate:4,passenger:"p1",driver:"d1",rating:{stars:5,comment:""}},
  {id:"t2",from:"Karachi",to:"Hyderabad",when:${now + 3600000},status:"open",offer:40000,rate:4,passenger:"p1",driver:"",expires:${now + 7200000}},
  {id:"t3",from:"Makli",to:"Thatta",when:${now - 7200000},status:"cancelled",fare:null,fee:null,rate:4,passenger:"p1",driver:""}
 ]; state.assigned=[]; tripFilter={status:"all",route:"",when:"all"}; screen="trips"; render();`);
{
  const h = htmlNow();
  ok(/Sab/.test(txt()) && /Khuli/.test(txt()) && /Mukammal/.test(txt()), "status chips are there");
  ok(/Aane wali/.test(txt()) && /Guzri/.test(txt()), "the time chips are there");
  ok(/Route se dhoondein/.test(h), "the search box is there");
  ok(/3 bookings|Karachi/.test(txt()), "all three bookings are listed");
}

console.log("=== Tapping a chip filters the list ===");
{
  const chip = [...d.querySelectorAll('[data-filter="status"]')].find(b => b.textContent === "Mukammal");
  ok(!!chip, "the Mukammal chip is clickable");
  chip.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await sleep(60);
  const t = txt();
  ok(/1 of 3 bookings/.test(t), "the count reads '1 of 3'");
  ok(/Karachi → Thatta/.test(t), "the completed ride is the one shown");
  ok(!/Makli/.test(t), "the cancelled one is hidden");
  ok(/Filter hataayein/.test(t), "a clear button appears once filtered");
}

console.log("=== Clearing puts them back ===");
{
  const clear = [...d.querySelectorAll('[data-filter="clear"]')][0];
  clear.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await sleep(60);
  ok(/Makli/.test(txt()), "the cancelled ride is back");
  ok(!/Filter hataayein/.test(txt()), "the clear button is gone");
}

console.log("=== A filter with no matches explains itself ===");
{
  w.eval(`tripFilter={status:"underway",route:"",when:"all"};render();`);
  const t = txt();
  ok(/In filters par koi booking nahin/.test(t), "an empty result is explained, not blank");
  ok(/Sab bookings dekhein/.test(t), "and offers a way back");
}

console.log("=== Searching by route ===");
{
  w.eval(`tripFilter={status:"all",route:"",when:"all"};render();`);
  const input = d.querySelector('input[name="tripSearch"]');
  ok(!!input, "the search field renders");
  input.value = "Hyderabad";
  input.dispatchEvent(new w.Event("input", { bubbles: true }));
  await sleep(60);
  const t = txt();
  ok(/1 of 3 bookings/.test(t), "typing a city filters live");
  ok(/Hyderabad/.test(t), "the matching ride stays");
  ok(!/Makli/.test(t), "the others go");
}

console.log("=== A brand new user sees the empty state, not dead filters ===");
{
  w.eval(`state.my=[];state.assigned=[];tripFilter={status:"all",route:"",when:"all"};screen="trips";render();`);
  const t = txt();
  ok(/Abhi koi booking nahin hai/.test(t), "the empty message is shown");
  ok(!/Route se dhoondein/.test(htmlNow()), "and there are no filters to fiddle with");
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
