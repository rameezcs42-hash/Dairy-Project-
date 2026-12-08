// Simulates the app inside a file:// WebView:
//  - history.pushState throws (origin null)
//  - IndexedDB is denied (common in WebView file:// contexts)
import fs from "fs";
import { JSDOM } from "jsdom";

const file = process.argv[2] || new URL("../app/src/main/assets/start.html", import.meta.url).pathname;
const html = fs.readFileSync(file, "utf8");

const dom = new JSDOM(html, {
  url: "file:///android_asset/start.html",
  runScripts: "dangerously",
  pretendToBeVisual: true,
  beforeParse(w) {
    const store = (init) => { const m = new Map(Object.entries(init || {}));
      return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)),
               removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null,
               get length() { return m.size; } }; };
    Object.defineProperty(w, "localStorage", { value: store(), configurable: true });
    Object.defineProperty(w, "sessionStorage", { value: store(), configurable: true });
    // IndexedDB denied -> SecurityError like real WebView
    w.indexedDB = { open() { throw new DOMException("access to the Indexed Database API is denied in this context", "SecurityError"); } };
    w.__logs = [];
    w.console.log = (...a) => w.__logs.push(a.join(" "));
  },
});

const w = dom.window;
await new Promise(r => setTimeout(r, 900));
const main = w.document.getElementById("main");
const text = (main?.textContent || "").replace(/\s+/g, " ").trim();

console.log("=== " + file + " ===");
console.log("main text:", text.slice(0, 220));
console.log("error banner?:", text.includes("Connection dobara karein") || text.includes("error"));
const stuck = text.includes("khul rahi hai");
console.log("STUCK ON LOADING SCREEN:", stuck);

if (!stuck) {
  // try entering practice mode (as the app's own button does)
  const btn = [...w.document.querySelectorAll("button")].find(b => /practice/i.test(b.textContent));
  console.log("practice button found:", !!btn);
  if (btn) {
    btn.click();
    await new Promise(r => setTimeout(r, 700));
    const t2 = (w.document.getElementById("main").textContent || "").replace(/\s+/g, " ").trim();
    console.log("after practice click:", t2.slice(0, 200));
    console.log("PRACTICE MODE OK:", t2.includes("Safar book karein") || t2.includes("Apna profile banayein"));
  }
}

process.exit(0);
