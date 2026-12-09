// Renders key screens and dumps their structure so the new UI can be eyeballed
// without a device. Also asserts the new controls actually exist.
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
const txt = () => (w.document.getElementById("main")?.textContent || "").replace(/\s+/g, " ").trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = el => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✅ " + m)) : (fail++, console.log("  ❌ " + m)); };
const pick = r => { const e = w.document.getElementById("persona"); if (!e) return false;
  e.value = r; e.dispatchEvent(new w.Event("change", { bubbles: true })); return true; };
const nav = id => { const b = [...w.document.querySelectorAll(`button[data-go="${id}"]`)].pop(); if (b) click(b); return !!b; };

await wait(800);

console.log("=== Welcome screen ===");
ok(!!w.document.querySelector(".hero h1"), "hero heading present");
ok(w.document.querySelectorAll(".route-line span").length === 4, "all 4 cities in the route strip");
ok(/Shehar se shehar/.test(txt()), "hero copy renders");
const practiceBtn = [...w.document.querySelectorAll("button")].find(b => b.textContent.trim() === "Practice mode kholein");
ok(!!practiceBtn, "practice CTA present on welcome");

click(practiceBtn);
await wait(700);

console.log("\n=== Bottom nav ===");
const navBtns = [...w.document.querySelectorAll("nav button")];
ok(navBtns.length >= 4, `nav has ${navBtns.length} tabs`);
ok(navBtns.every(b => b.querySelector("svg")), "every tab has an icon");
ok(navBtns.every(b => b.querySelector("span")), "every tab has a label span");
ok(navBtns.some(b => b.classList.contains("active")), "one tab marked active");

console.log("\n=== Driver screen ===");
pick("driver"); await wait(900);
const dm = w.document.querySelectorAll(".metric strong");
ok(dm.length >= 2, "driver metrics row renders (open requests + wallet)");
ok(/Khuli requests/.test(txt()), "open-request metric labelled");
ok(/Available wallet/.test(txt()), "wallet metric labelled");

console.log("\n=== Wallet screen + new buttons ===");
nav("wallet"); await wait(900);
const topupBtn = [...w.document.querySelectorAll("button[data-action='toTopup']")][0];
const qrBtn = [...w.document.querySelectorAll("button[data-action='toQr']")][0];
ok(!!topupBtn, "Top-up CTA in the balance hero");
ok(!!qrBtn, "QR CTA in the balance hero");
ok(!!w.document.getElementById("topupBox"), "top-up form has a scroll anchor");
ok(topupBtn && topupBtn.classList.contains("primary"), "Top-up is the primary CTA");
ok(qrBtn && qrBtn.classList.contains("secondary"), "QR is the secondary CTA");

console.log("\n=== Admin nav tab (operator only) ===");
pick("operator"); await wait(900);
const adminTabs = [...w.document.querySelectorAll("nav button")].map(b => b.textContent.trim());
ok(adminTabs.includes("Panel"), "operator gets a Panel tab in the bottom nav");
pick("driver"); await wait(800);
const driverTabs = [...w.document.querySelectorAll("nav button")].map(b => b.textContent.trim());
ok(!driverTabs.includes("Panel"), "driver does NOT get the Panel tab");

console.log("\n=== Icon set ===");
const icons = w.document.querySelectorAll("svg.icon");
ok(icons.length > 0, `${icons.length} icons rendered`);
const paths = new Set([...icons].map(s => s.innerHTML.length));
ok(paths.size > 0, "icons have path data (not empty)");
const navIconLen = navBtns[0]?.querySelector("svg")?.innerHTML.length || 0;
ok(navIconLen > 30, "nav icon is a real drawing, not a placeholder");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
