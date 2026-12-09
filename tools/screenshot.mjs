// Renders the real app screens to standalone HTML files (CSS inlined) so they
// can be previewed without a device. No browser needed - jsdom executes the page.
import fs from "fs";
import { JSDOM } from "jsdom";

const read = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const html = read("app/src/main/assets/start.html");
const outDir = new URL("../preview/", import.meta.url).pathname;
fs.mkdirSync(outDir, { recursive: true });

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
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = el => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const pick = r => { const e = w.document.getElementById("persona"); if (!e) return;
  e.value = r; e.dispatchEvent(new w.Event("change", { bubbles: true })); };
const nav = id => { const b = [...w.document.querySelectorAll(`button[data-go="${id}"]`)].pop(); if (b) click(b); };

function snapshot(name) {
  // Rebuild a standalone document from the live DOM state.
  const doc = w.document;
  const css = doc.querySelector("style").textContent;
  const header = doc.querySelector("header").outerHTML;
  const main = doc.getElementById("main").outerHTML;
  const navEl = doc.getElementById("nav").outerHTML;
  const notice = doc.getElementById("notice").outerHTML;
  const out = `<!doctype html><html lang="ur-Latn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sawari Sindh — ${name}</title><style>${css}</style></head>
<body>${header}${main}${navEl}${notice}</body></html>`;
  fs.writeFileSync(outDir + name + ".html", out);
  console.log("  " + name + ".html  (" + Math.round(out.length / 1024) + " KB)");
}

await wait(800);
snapshot("01-sign-in");

click([...w.document.querySelectorAll("button")].find(b => b.dataset.auth === "register"));
await wait(300);
snapshot("02-create-account");

click([...w.document.querySelectorAll("button")].find(b => b.dataset.auth === "login"));
await wait(300);
click([...w.document.querySelectorAll("button")].find(b => b.dataset.action === "practice"));
await wait(800);
snapshot("03-booking-form");

pick("driver"); await wait(1000);
snapshot("04-driver-requests");

nav("wallet"); await wait(1000);
snapshot("05-wallet-plan-qr");

pick("operator"); await wait(1000);
snapshot("06-operator-panel");

console.log("\nDone. Open the HTML files in preview/ in any browser.");
process.exit(0);
