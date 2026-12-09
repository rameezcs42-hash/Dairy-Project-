// Rating UI: runs the REAL app HTML in jsdom and asserts what a passenger and a
// driver actually see. The engine tests (tests/rating.mjs) prove the rules; this
// file proves the screen is wired to them - stars that can be tapped, a form that
// is hidden after rating, and the trust signal on the offers list.
import fs from "fs";
import { JSDOM } from "jsdom";
const file = new URL("../app/src/main/assets/start.html", import.meta.url).pathname;
const html = fs.readFileSync(file,"utf8");
const dom = new JSDOM(html,{url:"file:///android_asset/start.html",runScripts:"dangerously",pretendToBeVisual:true,
  beforeParse(w){
    const store=(i)=>{const m=new Map(Object.entries(i||{}));return{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}}};
    Object.defineProperty(w,"localStorage",{value:store(),configurable:true});
    Object.defineProperty(w,"sessionStorage",{value:store(),configurable:true});
    w.indexedDB={open(){throw new DOMException("denied","SecurityError")}};
  }});
const w=dom.window,d=w.document;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
await sleep(900);
[...d.querySelectorAll("button")].find(b=>/practice/i.test(b.textContent)).click();
await sleep(900);
let pass=0,fail=0;
const ok=(c,m)=>{ if(c){pass++;console.log("  ✅ "+m);} else {fail++;console.log("  ❌ "+m);} };

// Build a completed trip in the app's own state and render the real detail screen.
const setup = (rating) => `
  state.me = {...state.me, id:"p1", driverState:"none"};
  state.assigned = []; state.open = []; state.my = [{id:"t1",from:"Karachi",to:"Thatta",when:Date.now()-3600000,
    status:"completed",fare:480000,rate:4,fee:19200,pin:"1234",passenger:"p1",driver:"d1",
    rating:${rating?JSON.stringify(rating):"null"}}];
  detailId="t1"; screen="detail"; render();
`;

console.log("=== Detail screen: completed trip, not yet rated ===");
w.eval(setup(null));
let h = d.getElementById("main").innerHTML;
ok(/Driver ko rate karein/.test(h), "rating form is shown");
ok(/class="stars pick"/.test(h), "5 tappable stars render");
ok(/data-star="1"/.test(h) && /data-star="5"/.test(h), "stars run 1..5");
ok(/name="stars"/.test(h), "hidden stars field exists");
ok(/name="comment"/.test(h), "optional comment field exists");
ok(/maxlength="200"/.test(h), "comment capped at 200 chars");
ok(/class="stars pick"/.test(h) && /class="rateBox"/.test(h), "rateBox wrapper present");

console.log("=== Detail screen: already rated ===");
w.eval(setup({stars:5,comment:"Gaari saaf thi"}));
h = d.getElementById("main").innerHTML;
ok(!/Driver ko rate karein/.test(h), "form is hidden after rating");
ok(/Aap ki rating/.test(h), "shows 'Aap ki rating'");
ok(/class="stars/.test(h), "shows the stars given");
ok(/Aap ne driver ko 5 star diye/.test(h), "states the value in words");
ok(/Gaari saaf thi/.test(h), "shows the comment back");

console.log("=== Detail screen: ride NOT completed ===");
w.eval(`state.my=[{id:"t1",from:"Karachi",to:"Thatta",when:Date.now()+600000,status:"open",fare:400000,
  rate:4,fee:16000,passenger:"p1",driver:null,expires:Date.now()+999999}];detailId="t1";screen="detail";render();`);
h = d.getElementById("main").innerHTML;
ok(!/Driver ko rate karein/.test(h), "no rating form before completion");

console.log("=== Offers list: trust signal ===");
w.eval(`state.my=[{id:"t1",from:"Karachi",to:"Thatta",when:Date.now()+600000,status:"open",fare:400000,
  rate:4,fee:16000,passenger:"p1",driver:null,expires:Date.now()+999999}];
  offerList=[{driver:"d1",name:"Ali",car:"Corolla",plate:"ABC-1",fare:480000,duration:180,rating:4.5,ratingCount:8},
             {driver:"d2",name:"Bilal",car:"Mehran",plate:"XYZ-2",fare:460000,duration:200,rating:0,ratingCount:0}];
  detailId="t1";screen="detail";render();`);
h = d.getElementById("main").innerHTML;
ok(/4\.5/.test(h), "driver average 4.5 shown in offers");
ok(/8 ratings/.test(h), "rating count shown (not just one star)");
ok(/Abhi koi rating nahin/.test(h), "new driver says no ratings yet");

console.log("=== Driver tab: own rating + recent reviews ===");
w.eval(`state.me={...state.me,id:"d1",driverState:"approved"};
  state.wallet={balance:0,held:0}; state.plan={mode:"commission",active:false,left:0};
  state.rating={average:4.7,count:12};
  state.reviews=[{stars:5,comment:"Waqt par pohnche",from:"Karachi",to:"Thatta",time:Date.now()},
                 {stars:4,comment:"",from:"Makli",to:"Hyderabad",time:Date.now()-86400000}];
  state.open=[]; fixRoute=["",""]; screen="driver"; render();`);
h = d.getElementById("main").innerHTML;
ok(/4\.7/.test(h), "average 4.7 on driver tab");
ok(/12 ratings/.test(h), "count 12 on driver tab");
ok(/Waqt par pohnche/.test(h), "recent review text shown");
ok(/class="review"/.test(h), "review cards styled");


console.log("=== Tapping a star actually selects it ===");
w.eval(`state.me={...state.me,id:"p1",driverState:"none"};state.assigned=[];state.open=[];
  state.my=[{id:"t1",from:"Karachi",to:"Thatta",when:Date.now()-3600000,status:"completed",
    fare:480000,rate:4,fee:19200,pin:"1234",passenger:"p1",driver:"d1"}];
  detailId="t1";screen="detail";render();`);
const star3 = d.querySelector('[data-star="3"]');
ok(!!star3, "a star button is in the DOM");
star3.dispatchEvent(new w.MouseEvent("click",{bubbles:true}));
await sleep(60);
const hidden = d.querySelector('input[name="stars"]');
ok(hidden && hidden.value === "3", "tapping star 3 sets the value to 3 (got "+(hidden&&hidden.value)+")");
const on = d.querySelectorAll('.stars.pick button.on');
ok(on.length === 3, "exactly 3 stars are lit (got "+on.length+")");
const star5 = d.querySelector('[data-star="5"]');
star5.dispatchEvent(new w.MouseEvent("click",{bubbles:true}));
await sleep(60);
ok(d.querySelector('input[name="stars"]').value === "5", "tapping star 5 raises the value to 5");
ok(d.querySelectorAll('.stars.pick button.on').length === 5, "all 5 stars are lit");

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
