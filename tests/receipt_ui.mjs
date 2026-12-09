// The receipt screen in the real start.html. The engine tests prove the numbers
// are frozen; this proves a passenger can actually find, read and share them.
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
    w.print = () => { w.__printed = true; };
    w.scrollTo = () => {};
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

const NOW = Date.UTC(2026, 2, 15, 9, 0, 0);
const RECEIPT = {
  trip: "QDY8YQU92RMJK7686E",
  passenger: "p1", driver: "d1",
  passengerName: "Sana Ahmed", passengerPhone: "03001111111",
  driverName: "Ali Raza", driverPhone: "03002222222",
  car: "Corolla", plate: "ABC-123",
  from: "Karachi", to: "Thatta",
  pickup: "Numaish Chowrangi", drop: "Makli bus stand",
  fare: 240000, fee: 19200, rate: 800, net: 220800, completedAt: NOW,
};

console.log("=== The receipt screen renders the frozen numbers ===");
w.eval(`state.me={...state.me,id:"p1",driverState:"none"}; state.settings={rate:800,dayRate:50000};
  state.receipt=${JSON.stringify(RECEIPT)}; screen="receipt"; render();`);
{
  const t = txt(), h = htmlNow();
  ok(/Raseed/.test(t), "the screen is titled Raseed");
  ok(/QDY8YQU9/.test(t), "the ride number is shown");
  ok(/Karachi → Thatta/.test(t), "the route is shown");
  ok(/Rs 2,400/.test(t), "the fare appears");
  ok(/Rs 192/.test(t), "the fee appears");
  ok(/Rs 2,208/.test(t), "the net appears");
  ok(/Ali Raza/.test(t) && /Corolla/.test(t) && /ABC-123/.test(t), "driver, car and plate are named");
  ok(/Sana Ahmed/.test(t), "the passenger is named");
  ok(/Numaish Chowrangi/.test(t) && /Makli bus stand/.test(t), "pickup and drop are there");
  ok(/8%/.test(t), "the rate is spelled out");
  ok(/ride mukammal hote waqt bani thi/.test(h), "it says the numbers are frozen");
  ok(/Raseed share karein/.test(t) && /Print \/ PDF/.test(t), "share and print are offered");
}

console.log("=== A fee change on another screen does not touch it ===");
{
  // The live settings rate goes up, exactly as if the operator raised commission.
  w.eval(`state.settings={rate:1500,dayRate:50000}; render();`);
  const t = txt();
  ok(/Rs 192/.test(t), "the receipt still shows the original fee");
  ok(!/Rs 360/.test(t), "and not the newly computed one");
  ok(/8%/.test(t), "the original rate is still quoted");
  ok(!/15%/.test(t), "not the new one");
}

console.log("=== Share text reads on a phone ===");
{
  const text = w.eval(`receiptText(${JSON.stringify(RECEIPT)})`);
  ok(typeof text === "string", "receiptText returns a string");
  ok(text.includes("Sawari Sindh"), "it is branded");
  ok(text.includes("Karachi → Thatta"), "it has the route");
  ok(text.includes("Rs 2,400"), "the fare");
  ok(text.includes("Rs 192"), "the fee");
  ok(text.includes("Rs 2,208"), "the net");
  ok(text.includes("Ali Raza"), "the driver");
  ok(text.includes("ABC-123"), "the plate");
  ok(text.split("\n").length <= 10, "it is short enough to paste into a chat");
  ok(!/undefined|null|NaN/.test(text), "no broken values leak into it");
}

console.log("=== Share button uses the platform share sheet ===");
{
  let shared = null;
  w.navigator.share = async (data) => { shared = data; };
  w.eval(`screen="receipt"; render();`);
  const btn = [...d.querySelectorAll('[data-action="shareReceipt"]')][0];
  ok(!!btn, "the share button is clickable");
  btn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await sleep(120);
  ok(!!shared, "navigator.share was called");
  ok(shared && /Sawari Sindh/.test(shared.text), "with the receipt text");
  ok(shared && /Rs 2,208/.test(shared.text), "including the net");
}

console.log("=== Print calls the browser's print ===");
{
  const btn = [...d.querySelectorAll('[data-action="printReceipt"]')][0];
  btn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await sleep(80);
  ok(w.__printed === true, "window.print() was called");
}

console.log("=== An unloaded receipt says so instead of rendering blanks ===");
{
  w.eval(`state.receipt=null; screen="receipt"; render();`);
  const t = txt();
  ok(/load ho rahi hai|dobara koshish/.test(t), "it asks the user to try again");
  ok(!/Rs NaN|undefined/.test(t), "and shows no broken numbers");
}

console.log("=== A completed ride offers the receipt button ===");
{
  w.eval(`state.me={...state.me,id:"p1",driverState:"none"}; state.receipt=null;
    state.my=[{id:"t1",from:"Karachi",to:"Thatta",when:${NOW - 3600000},status:"completed",
      fare:240000,fee:19200,rate:8,pin:"1234",passenger:"p1",driver:"d1",receipt:true,rating:{stars:5,comment:""}}];
    state.assigned=[]; state.open=[]; detailId="t1"; screen="detail"; render();`);
  const t = txt();
  ok(/Raseed dekhein/.test(t), "the ride screen has the button");
}

console.log("=== The driver sees it too ===");
{
  w.eval(`state.me={...state.me,id:"d1",driverState:"approved"};
    state.my=[]; state.assigned=[{id:"t1",from:"Karachi",to:"Thatta",when:${NOW - 3600000},status:"completed",
      fare:240000,fee:19200,rate:8,passenger:"p1",driver:"d1",receipt:true}];
    state.open=[]; detailId="t1"; screen="detail"; render();`);
  ok(/Raseed dekhein/.test(txt()), "the driver can open the receipt for their own ride");
}

console.log("=== An open ride does not offer one ===");
{
  w.eval(`state.my=[{id:"t2",from:"Karachi",to:"Thatta",when:${NOW + 3600000},status:"open",
      offer:200000,rate:8,passenger:"p1",driver:"",expires:${NOW + 7200000}}];
    state.assigned=[]; state.open=[]; detailId="t2"; screen="detail"; render();`);
  ok(!/Raseed dekhein/.test(txt()), "no receipt button before the ride is done");
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
