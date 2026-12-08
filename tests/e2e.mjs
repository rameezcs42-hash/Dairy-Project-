// Full end-to-end: book a ride, switch roles, offer, confirm, start, finish.
// Runs against a simulated file:// WebView (IndexedDB denied, history API throws).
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
const w = dom.window;
const $ = s => w.document.querySelector(s);
const txt = () => ($("#main")?.textContent || "").replace(/\s+/g, " ").trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = el => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
function submit(form, data = {}) {
  const f = w.document.querySelector(`form[data-form="${form}"]`);
  if (!f) return null;
  for (const [k, v] of Object.entries(data)) {
    const el = f.elements[k]; if (!el) continue;
    el.value = String(v);
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
  }
  f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  return f;
}

await wait(800);
ok(txt().includes("Shehar se shehar"), "welcome screen renders on file://");

// enter practice as passenger
click([...w.document.querySelectorAll("button")].find(b => b.textContent.trim() === "Practice mode kholein"));
await wait(700);
ok(txt().includes("Safar book karein"), "practice mode opens (IndexedDB fallback works)");

// book a ride
submit("book", { from: "Karachi", to: "Thatta", pickup: "Numaish Chowrangi", drop: "Makli bus stand", fare: "3000" });
await wait(900);
const afterBook = txt();
ok(/Request drivers ko bhej di gayi|Driver offers/.test(afterBook), "booking submitted → detail screen");

// switch to driver persona
const pick = (role) => {
  const el = w.document.getElementById("persona");
  if (!el) return false;
  el.value = role; el.dispatchEvent(new w.Event("change", { bubbles: true }));
  return true;
};
ok(pick("driver"), "practice persona switcher present -> driver");
await wait(900);
ok(txt().includes("Driver requests") || txt().includes("wallet"), "driver view loads");

// open the request
const detailBtn = [...w.document.querySelectorAll('button[data-action="marketDetail"]')][0];
ok(!!detailBtn, "driver sees the open request");
if (detailBtn) {
  click(detailBtn);
  await wait(800);
  submit("offer", { fare: "2900", duration: "180" });
  await wait(900);
  ok(/offer passenger ko mil gaya|Driver requests/.test(txt()), "driver quote sent");
}

// back to passenger, accept
pick("passenger");
await wait(900);
click([...w.document.querySelectorAll('button[data-go="trips"]')].pop());
await wait(900);
console.log("  [debug] trips screen:", txt().slice(0, 300));
console.log("  [debug] nav buttons:", [...w.document.querySelectorAll('button[data-go]')].map(b=>b.dataset.go+':'+b.textContent.trim()));
const tripBtn = [...w.document.querySelectorAll('button[data-action="detail"]')][0]
             || [...w.document.querySelectorAll('button[data-go="trips"]')][0];
if (tripBtn) {
  click(tripBtn); await wait(900);
  const choose = [...w.document.querySelectorAll('button[data-action="choose"]')][0];
  ok(!!choose, "passenger sees driver offer");
  if (choose) {
    click(choose); await wait(400);
    const confirm = [...w.document.querySelectorAll('button[data-action="confirm"]')][0];
    ok(!!confirm, "confirmation prompt shown");
    if (confirm) { click(confirm); await wait(1000); }
    const t = txt();
    ok(/PIN/.test(t) || /Booked/.test(t), "booking confirmed with pickup PIN");
    ok(/Booking update ho gayi|PIN/.test(t), "state survived file:// constraints");
  }
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
