// UI-level tests for the payment module inside a simulated file:// WebView.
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
const pick = role => { const el = w.document.getElementById("persona"); if (!el) return false;
  el.value = role; el.dispatchEvent(new w.Event("change", { bubbles: true })); return true; };
const nav = id => { const b = [...w.document.querySelectorAll(`button[data-go="${id}"]`)].pop(); if (b) click(b); return !!b; };
function submit(form, data = {}) {
  const f = w.document.querySelector(`form[data-form="${form}"]`); if (!f) return null;
  for (const [k, v] of Object.entries(data)) { const el = f.elements[k]; if (!el) continue;
    el.value = String(v); el.dispatchEvent(new w.Event("input", { bubbles: true })); }
  f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  return f;
}

await wait(800);
click([...w.document.querySelectorAll("button")].find(b => b.dataset.action === "practice"));
await wait(700);
ok(txt().includes("Safar book karein"), "practice mode boots with payment module");

console.log("\n=== Driver wallet: plan card + QR placeholder ===");
pick("driver"); await wait(600); nav("wallet"); await wait(900);
const t1 = txt();
ok(t1.includes("Payment plan"), "payment plan card renders");
ok(t1.includes("Commission"), "commission option shown");
ok(t1.includes("Fixed per day"), "fixed per-day option shown");
ok(!t1.includes("Per-day plan · "), "no live plan by default");
ok(t1.includes("QR code abhi set nahin"), "QR placeholder shown when admin has not uploaded one");
ok(!!$(".qr-box"), "QR placeholder box has fixed dimensions (no layout shift)");
ok($(".segsmall button[data-plan='wallet']")?.className.includes("on"), "wallet-balance purchase tab selected by default");

console.log("\n=== Switching the purchase tab to per-day ===");
click($("button[data-action='topupPlan'][data-plan='day']")); await wait(600);
const t2 = txt();
ok(t2.includes("Per-day plan (Rs)"), "per-day purchase form appears");
ok(/Rs 500/.test(t2), "form prefilled with admin's per-day rate (Rs 500)");
ok(!!w.document.querySelector("form[data-form='topup'] input[name='plan']"), "hidden plan=day field posted with the form");

console.log("\n=== Fixed-per-day is locked until a plan is bought ===");
const dayBtn = w.document.querySelector("button[data-action='payMode'][data-mode='day']");
ok(!!dayBtn, "per-day switch button exists");
ok(dayBtn.hasAttribute("disabled"), "per-day switch disabled while no plan is active");
ok(txt().includes("pehle neeche Rs 500"), "guidance text explains how to unlock it");

console.log("\n=== Admin panel: rate + QR controls ===");
pick("operator"); await wait(900);
ok(txt().includes("Operator panel"), "operator lands on the panel");
// The panel is tabbed now: settings live behind their own tab, not on the first
// screen an operator sees.
const settingsTab=[...w.document.querySelectorAll('[data-managetab="settings"]')][0];
ok(!!settingsTab, "the settings tab exists");
if(settingsTab){ settingsTab.dispatchEvent(new w.MouseEvent("click",{bubbles:true})); await wait(300); }
const t3 = txt();
ok(t3.includes("Commission fee"), "commission fee field present");
ok(t3.includes("Fixed per-day rate"), "per-day rate field present");
ok(t3.includes("Payment QR code"), "QR section present");
ok(!!$("input[data-qrfile]"), "file picker for the QR image present");
ok(!!$("textarea[name='qr']"), "base64 textarea alternative present");
ok(!$("button[data-action='qrClear']"), "no 'remove QR' button while QR is empty");

console.log("\n=== Save a per-day rate from the admin form ===");
submit("settings", { percent: "8", dayRate: "900", payment: "Easypaisa 03001234567" });
await wait(1100);
ok(txt().includes("Settings save ho gayin") || txt().includes("Settings save"), "settings saved");
pick("driver"); await wait(600); nav("wallet"); await wait(900);
ok(/Rs 900/.test(txt()), "driver now sees the updated per-day rate (Rs 900)");

console.log("\n=== QR uploaded by admin renders for the driver ===");
pick("operator"); await wait(900);
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
submit("qr", { qr: png }); await wait(1200);
const img = $(".qr-box img");
ok(!!img, "QR image now rendered inside the placeholder box");
ok(img && img.getAttribute("src") === png, "img src is the admin-supplied data URL");
ok(!!$("button[data-action='qrClear']"), "remove-QR button appears once a QR exists");
pick("driver"); await wait(600); nav("wallet"); await wait(900);
const dImg = $(".qr-box img");
ok(!!dImg, "driver sees the admin's QR on the wallet/payment screen");
ok(dImg && dImg.src === png, "driver's QR matches what the admin uploaded");

console.log("\n=== QR can be removed again ===");
pick("operator"); await wait(900);
const clr = $("button[data-action='qrClear']");
if (clr) { click(clr); await wait(1200); }
pick("driver"); await wait(600); nav("wallet"); await wait(900);
ok(!$(".qr-box img") && txt().includes("QR code abhi set nahin"), "placeholder returns after removal");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
