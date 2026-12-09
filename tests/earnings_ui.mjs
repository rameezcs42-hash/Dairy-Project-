// The earnings screen, driven through the real start.html in jsdom. The engine
// tests prove the arithmetic; this proves a driver actually sees it.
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
const htmlNow = () => d.getElementById("main").innerHTML;
const txt = () => (d.getElementById("main").textContent || "").replace(/\s+/g, " ").trim();

const b = (today, week, month, all) => ({ today, week, month, all });

// A driver with nothing done yet.
console.log("=== A new driver opens Kamai ===");
w.eval(`state.me={...state.me,id:"d1",driverState:"approved"};
  state.wallet={balance:0,held:0,slots:{},active:""}; state.plan={mode:"commission",active:false,left:0};
  state.settings=state.settings||{rate:800,dayRate:50000};
  state.earnings={driver:{name:"Ali",car:"Corolla",plate:"ABC-1"},plan:{payMode:"commission"},completed:0,
    bucket:{today:{rides:0,fares:0,fees:0,net:0,avg:0},week:{rides:0,fares:0,fees:0,net:0,avg:0},
            month:{rides:0,fares:0,fees:0,net:0,avg:0},all:{rides:0,fares:0,fees:0,net:0,avg:0}}};
  screen="earnings"; render();`);
{
  const h = htmlNow();
  ok(/Kamai/.test(txt()), "the screen is titled Kamai");
  ok(/Rs 0/.test(txt()), "zero shows as Rs 0, not blank");
  ok(/koi mukammal ride nahin/.test(txt()), "a new driver is told why it is empty");
  ok(/Aaj|Is hafte|Is maheene/.test(h), "the three periods are present");
}

// A driver with real rides.
console.log("=== A driver with rides ===");
w.eval(`state.earnings={driver:{name:"Ali",car:"Corolla",plate:"ABC-1"},plan:{payMode:"commission"},completed:4,
  bucket:{ today:{rides:2,fares:500000,fees:40000,net:460000,avg:230000},
           week:{rides:4,fares:1000000,fees:80000,net:920000,avg:230000},
           month:{rides:4,fares:1000000,fees:80000,net:920000,avg:230000},
           all:{rides:4,fares:1000000,fees:80000,net:920000,avg:230000} }};
  screen="earnings"; render();`);
{
  const h = htmlNow(), t = txt();
  ok(/Rs 9,200/.test(t), "lifetime net is on the page (Rs 9,200)");
  ok(/Rs 4,600/.test(t), "today's net is there");
  ok(/4 rides/.test(t), "the ride count is shown");
  ok(/platform fee Rs 800/.test(t), "the fee is stated in plain words");
  ok(/Kiraya Rs 10,000/.test(t), "the gross fare is shown so the split is checkable");
  ok(/Per ride Rs 2,300/.test(t), "the per-ride average appears");
  ok(/8%/.test(t), "the commission rate is explained");
  ok(/class="earn"/.test(h), "the day/week/month cards render");
  ok(!/koi mukammal ride nahin/.test(t), "the empty state is gone");
}

// The per-day plan must not claim a commission was taken.
console.log("=== Per-day plan ===");
w.eval(`state.earnings={driver:{name:"Ali",car:"Corolla",plate:"ABC-1"},plan:{payMode:"day"},completed:1,
  bucket:{ today:{rides:1,fares:250000,fees:0,net:250000,avg:250000},
           week:{rides:1,fares:250000,fees:0,net:250000,avg:250000},
           month:{rides:1,fares:250000,fees:0,net:250000,avg:250000},
           all:{rides:1,fares:250000,fees:0,net:250000,avg:250000} }};
  screen="earnings"; render();`);
{
  const t = txt();
  ok(/koi commission nahin kati/.test(t), "the day plan says no commission was charged");
  ok(!/8%/.test(t), "and does not quote the commission rate");
  ok(/Rs 2,500/.test(t), "the driver keeps the whole fare");
}

// The link from the driver tab.
console.log("=== The driver tab links to it ===");
w.eval(`state.earnings={driver:{name:"Ali"},plan:{payMode:"commission"},
  bucket:{today:{rides:1,fares:250000,fees:20000,net:230000,avg:230000},
          week:{rides:1,fares:250000,fees:20000,net:230000,avg:230000},
          month:{rides:1,fares:250000,fees:20000,net:230000,avg:230000},
          all:{rides:1,fares:250000,fees:20000,net:230000,avg:230000}}};
  state.open=[];fixRoute=["",""];state.rating={average:0,count:0};state.reviews=[];
  screen="driver"; render();`);
{
  const h = htmlNow();
  ok(/Poora hisaab dekhein/.test(h), "the driver tab has the earnings button");
  ok(/Kamai/.test(h), "with today/week figures inline");
  ok(/Rs 2,300/.test(txt()), "today's net appears on the tab too");
}

// Tapping it actually navigates.
console.log("=== The button opens the screen ===");
{
  const btn = [...d.querySelectorAll('[data-go="earnings"]')].find(x => /Poora hisaab/.test(x.textContent));
  ok(!!btn, "the button is clickable");
  btn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await sleep(80);
  ok(/Kamai/.test(txt()) && /Din, hafta, maheena/.test(txt()), "it opens the Kamai screen");
}

// A passenger has no earnings at all.
console.log("=== A passenger is not offered Kamai ===");
w.eval(`state.me={...state.me,driverState:"none"}; state.earnings=undefined; screen="home"; render();`);
{
  ok(!/Poora hisaab dekhein/.test(htmlNow()), "no earnings link on a passenger screen");
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
