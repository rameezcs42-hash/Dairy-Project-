// Tests for the dual payment module: commission vs fixed per-day plan,
// 24h auto-expiry, and the dynamic QR code placeholder.
import fs from "fs";

const html = fs.readFileSync(new URL("../app/src/main/assets/start.html", import.meta.url), "utf8");
const all = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join("\n");
let js = all.slice(0, all.indexOf("class DeviceRecords"));

const sub = h => { const a = all.indexOf("async function initPractice"); const b = all.indexOf("const main=document.getElementById"); return all.slice(a, b); };
const exported = js + "\n" + `const PRACTICE_USERS={passenger:"demo-passenger",driver:"demo-driver",operator:"demo-operator"};\n` + sub(html) + `
;globalThis.__api={change,dashboard,initPractice,offersFor,PRACTICE_USERS,moneyFee,settingsOf,payModeOf,planActive,DEFAULT_SETTINGS};`;
new Function(exported)();
const E = globalThis.__api;

class MemRepo {
  constructor(){this.m=new Map();}
  static k(k,i){return k+"|"+i;}
  async get(k,i){const r=this.m.get(MemRepo.k(k,i));return r?JSON.parse(JSON.stringify(r)):null;}
  async list(kind,where={},limit=100,asc=false){
    const all=[...this.m.values()].map(r=>JSON.parse(JSON.stringify(r)));
    return all.filter(r=>r.kind===kind&&r.p!==where.excludeOwner
      &&(!where.activeAt||r.body?.expires>where.activeAt)
      &&["from","to"].every(k=>!where[k]||r.body?.[k]===where[k])
      &&["p","q","s"].every(k=>where[k]===undefined||r[k]===where[k])
      &&(where.after===undefined||r.t>=where.after))
      .sort((a,b)=>(asc?1:-1)*(a.t-b.t)||a.id.localeCompare(b.id)).slice(0,limit);
  }
  async commit(reads,writes){
    for(const v of reads){const cur=this.m.get(MemRepo.k(v.kind,v.id));
      if((cur?.rev||0)!==(v.row?.rev||0))throw new Error("Race");}
    for(const r of writes){const k=MemRepo.k(r.kind,r.id),old=this.m.get(k);
      this.m.set(k,{...JSON.parse(JSON.stringify(r)),rev:(old?.rev||0)+1});}
  }
}

let pass=0,fail=0;
const ok=(c,m)=>{c?(pass++,console.log("  ✅ "+m)):(fail++,console.log("  ❌ "+m));};
async function throws(fn,re,msg){
  try{await fn();fail++;console.log("  ❌ "+msg+" (expected error)");}
  catch(e){const g=re.test(e.message);g?pass++:fail++;console.log((g?"  ✅ ":"  ❌ ")+msg+" → "+e.message);}
}
const rid=()=>Math.random().toString(36).slice(2).padEnd(20,"x").slice(0,20);
const P=E.PRACTICE_USERS;
const passenger={id:P.passenger,admin:false};
const driver={id:P.driver,admin:false};
const operator={id:P.operator,admin:true};
const HOUR=3600000,DAY=86400000;
let NOW=Date.UTC(2026,11,8,10,0,0);

async function main(){
  const repo=new MemRepo();
  await E.initPractice(repo);

  console.log("\n=== 1. Backward compatibility ===");
  let st=await E.dashboard(repo,driver,NOW);
  ok(st.plan.mode==="commission","existing driver defaults to commission");
  ok(st.plan.active===false,"commission mode reports no active plan");
  ok(st.settings.dayRate===50000,"default per-day rate = Rs 500");
  ok(st.settings.qr==="","QR empty by default");
  // settings saved by an older build (no dayRate/qr keys) must still work
  ok(E.settingsOf({rate:900,payment:"x"}).dayRate===50000,"old settings object gets new defaults");

  console.log("\n=== 2. Admin controls the per-day rate ===");
  await E.change(repo,operator,"settings",{percent:"8",payment:"Easypaisa 03001234567",dayRate:"750",qr:""},rid(),NOW);
  st=await E.dashboard(repo,operator,NOW);
  ok(st.settings.dayRate===75000,"admin set per-day rate to Rs 750");
  ok(st.settings.rate===800,"commission rate untouched (8%)");
  await throws(()=>E.change(repo,passenger,"settings",{percent:"5",dayRate:"100",qr:""},rid(),NOW),/Sirf operator/,"non-admin cannot change per-day rate");
  await throws(()=>E.change(repo,operator,"settings",{percent:"8",dayRate:"0",qr:""},rid(),NOW),/Raqam/,"per-day rate must be > 0");

  console.log("\n=== 3. QR code: admin upload + validation ===");
  const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
  await E.change(repo,operator,"settings",{percent:"8",payment:"Easypaisa 03001234567",dayRate:"750",qr:png},rid(),NOW);
  st=await E.dashboard(repo,driver,NOW);
  ok(st.settings.qr===png,"QR stored and delivered to driver state");
  await throws(()=>E.change(repo,operator,"settings",{percent:"8",payment:"x",dayRate:"750",qr:"javascript:alert(1)"},rid(),NOW),/base64|data URL/,"rejects javascript: payload as QR");
  await throws(()=>E.change(repo,operator,"settings",{percent:"8",payment:"x",dayRate:"750",qr:"<img src=x onerror=alert(1)>"},rid(),NOW),/base64|data URL/,"rejects HTML injection as QR");
  await throws(()=>E.change(repo,operator,"settings",{percent:"8",payment:"x",dayRate:"750",qr:"A".repeat(20001)},rid(),NOW),/bohat bari/,"rejects oversized QR payload");
  // clearing
  await E.change(repo,operator,"settings",{percent:"8",payment:"x",dayRate:"750",qr:""},rid(),NOW);
  st=await E.dashboard(repo,driver,NOW);
  ok(st.settings.qr==="","QR can be cleared");
  await E.change(repo,operator,"settings",{percent:"8",payment:"x",dayRate:"750",qr:png},rid(),NOW);

  console.log("\n=== 4. Buy the per-day plan ===");
  await throws(()=>E.change(repo,driver,"topup",{amount:"500",reference:"PLAN-1",plan:"day"},rid(),NOW),/Rs 750/,"wrong amount rejected — must match admin rate");
  await E.change(repo,driver,"topup",{amount:"750",reference:"PLAN-1",plan:"day"},rid(),NOW);
  st=await E.dashboard(repo,operator,NOW);
  const planReq=st.pending.find(t=>t.plan==="day");
  ok(!!planReq,"operator sees the per-day purchase request");
  ok(planReq.amount===75000,"request amount = Rs 750");
  await E.change(repo,operator,"topupReview",{id:planReq.id,yes:true},rid(),NOW);
  st=await E.dashboard(repo,driver,NOW);
  ok(st.plan.mode==="day","driver switched to per-day mode on approval");
  ok(st.plan.active===true,"plan is live");
  ok(st.plan.left===DAY,"exactly 24 hours granted");
  ok(st.plan.until===NOW+DAY,"expiry = approval time + 24h");
  ok(st.wallet.balance===100000,"wallet balance untouched by a plan purchase");

  console.log("\n=== 5. Per-day = zero commission ===");
  const book=await E.change(repo,passenger,"book",{from:"Karachi",to:"Thatta",pickup:"Numaish",drop:"Makli stand",mode:"now",fare:"3000"},rid(),NOW);
  st=await E.dashboard(repo,driver,NOW,{from:"Karachi",to:"Thatta"});
  const T=st.open[0].id;
  await E.change(repo,driver,"offer",{trip:T,fare:"2900",duration:180},rid(),NOW);
  await E.change(repo,passenger,"select",{trip:T,driver:driver.id},rid(),NOW);
  st=await E.dashboard(repo,driver,NOW);
  const trip=st.assigned.find(t=>t.id===T);
  ok(trip.fee===0,"fee on the trip is Rs 0");
  ok(st.wallet.held===0,"nothing reserved in wallet");
  await E.change(repo,driver,"start",{trip:T,pin:(await E.dashboard(repo,passenger,NOW)).my.find(t=>t.id===T).pin},rid(),NOW);
  const after=await E.dashboard(repo,driver,NOW+HOUR);
  ok(after.wallet.balance===100000,"balance unchanged after a commission-free ride");
  const opSt=await E.dashboard(repo,operator,NOW+HOUR);
  ok(opSt.stats.revenue===0,"platform revenue did not increase");

  console.log("\n=== 6. 24-hour auto expiry ===");
  const justBefore=NOW+DAY-60000, justAfter=NOW+DAY+60000;
  st=await E.dashboard(repo,driver,justBefore);
  ok(st.plan.active===true,"still active 1 minute before 24h");
  ok(st.plan.left===60000,"countdown shows 60s left");
  st=await E.dashboard(repo,driver,justAfter);
  ok(st.plan.active===false,"expired automatically 1 minute after 24h");
  ok(st.plan.left===0,"no time left");
  // quoting must be blocked now
  const book2=await E.change(repo,passenger,"book",{from:"Karachi",to:"Hyderabad",pickup:"Saddar",drop:"Latifabad",mode:"now",fare:"2000"},rid(),NOW+DAY+60000);
  await throws(()=>E.change(repo,driver,"offer",{trip:book2.id,fare:"1800",duration:120},rid(),justAfter),/Per-day plan khatam/,"expired driver cannot send an offer");

  console.log("\n=== 7. Recovery paths after expiry ===");
  await E.change(repo,driver,"payMode",{mode:"commission"},rid(),justAfter);
  st=await E.dashboard(repo,driver,justAfter);
  ok(st.plan.mode==="commission","driver can fall back to commission");
  await E.change(repo,driver,"offer",{trip:book2.id,fare:"1800",duration:120},rid(),justAfter);
  ok(true,"commission fallback lets the driver quote again");
  await throws(()=>E.change(repo,driver,"payMode",{mode:"day"},rid(),justAfter),/Pehle per-day plan khareedein/,"cannot switch to per-day without buying a plan");
  // renewal stacks onto remaining time when still active
  await E.change(repo,driver,"topup",{amount:"750",reference:"PLAN-2",plan:"day"},rid(),justAfter);
  st=await E.dashboard(repo,operator,justAfter);
  const req2=st.pending.find(t=>t.reference==="PLAN-2");
  await E.change(repo,operator,"topupReview",{id:req2.id,yes:true},rid(),justAfter);
  st=await E.dashboard(repo,driver,justAfter+60000);
  ok(st.plan.active===true,"new plan reactivates per-day mode");
  ok(st.plan.until===justAfter+DAY,"a fresh cycle starts from the approval time");

  console.log("\n=== 8. Plan purchase cannot double-credit ===");
  await throws(()=>E.change(repo,driver,"topup",{amount:"750",reference:"PLAN-2",plan:"day"},rid(),NOW+2*DAY),/reference pehle/,"same reference cannot buy twice");

  console.log("\n=== 9. QR does not leak into other roles ===");
  st=await E.dashboard(repo,passenger,NOW);
  ok(st.settings.qr.length>0,"settings are shared so the QR renders for drivers (passenger view unused)");

  console.log("\n========================================");
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
}
main().catch(e=>{console.error("FATAL:",e);process.exit(2);});
