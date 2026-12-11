// Live HTTP smoke for the rating feature: boots the real server, signs up a
// passenger + driver + operator, runs one complete ride through the public API,
// then rates it. This is the only test that exercises the HTTP layer for ratings
// (tests/rating.mjs covers the engine directly, tests/rating_ui.mjs the screen).
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const DIR=mkdtempSync(join(tmpdir(),"smoke-"+process.pid+"-"));
const DB_FILE=join(DIR,"sawari.db");
const PORT=Number(process.env.SMOKE_PORT||3488), BASE=`http://127.0.0.1:${PORT}`;
const srv=spawn(process.execPath,["server/index.mjs"],{env:{...process.env,PORT:String(PORT),DB_FILE,OPERATOR_PHONE:"03000000001"},stdio:["ignore","pipe","pipe"]});
let log="";srv.stdout.on("data",d=>log+=d);srv.stderr.on("data",d=>log+=d);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let up=false;for(let i=0;i<60;i++){try{if((await fetch(BASE+"/api/health")).ok){up=true;break}}catch{}await sleep(250)}
if(!up){console.log("NO SERVER\n"+log.slice(0,800));process.exit(1)}
const call=async(p,b,t)=>{const r=await fetch(BASE+p,{method:b?"POST":"GET",headers:{"content-type":"application/json",...(t?{authorization:"Bearer "+t}:{})},body:b?JSON.stringify(b):undefined});return {s:r.status,d:await r.json().catch(()=>null)}};
const reg=async(phone,name,role)=>{const r=await call("/api/auth/register",{phone,name,pin:"8520",role});if(r.s!==200)throw new Error("register "+phone+" -> "+r.s+" "+JSON.stringify(r.d));return r.d.token};
let n=0;
const ch=async([c],t)=>{const {type,...input}=c;return call("/api/change",{type,input,key:"smoke-"+String(++n).padStart(4,"0")+"-abcdef"},t)};
let pass=0,fail=0;const ok=(c,m)=>{c?(pass++,console.log("  ✅ "+m)):(fail++,console.log("  ❌ "+m))};
try{
const opt=await reg("03000000001","Operator","passenger");
const pt=await reg("03009000001","Passenger","passenger");
const dt=await reg("03009000002","Driver One","driver");
console.log("=== live server: driver onboarding ===");
const IMG="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const reg1=await ch([{type:"driverApply",car:"Corolla",plate:"AAA-111",cnic:"4210123456789",
  licenceNo:"LHR-99-1234",licenceExpiry:"31-12-2030"}],dt);
ok(reg1.s===200,"driver registered car details ("+reg1.s+(reg1.s!==200?" "+JSON.stringify(reg1.d):"")+")");
const docs1=await ch([{type:"driverDocuments",cnicFront:IMG,cnicBack:IMG,licenceFront:IMG,vehicleDoc:IMG}],dt);
ok(docs1.s===200&&docs1.d?.complete===true,"driver uploaded CNIC, licence and vehicle documents ("+docs1.s+")");
const pend=(await call("/api/state",null,opt)).d?.applications||[];
ok(pend.length>=1,"operator sees the application");
ok((await ch([{type:"driverReview",id:pend[0].id,yes:true}],opt)).s===200,"operator approved");
const ds=(await call("/api/state",null,dt)).d;
const did="u"+("03009000002".replace(/^0/,""));
console.log("   driver id:",did);
ok(ds.me.driverState==="verified","driver is verified");
// top up the driver wallet
const tpr=await ch([{type:"topup",amount:500000,reference:"REF-1001"}],dt);
console.log("   topup ->",tpr.s,JSON.stringify(tpr.d).slice(0,160));
ok(tpr.s===200,"driver asked for a top-up");
const tp=((await call("/api/state",null,opt)).d?.pending||[])[0];
ok(!!tp,"operator sees the top-up");
ok((await ch([{type:"topupReview",id:tp.id,yes:true}],opt)).s===200,"operator approved the top-up");
const ps=(await call("/api/state",null,pt)).d;

console.log("=== live server: a full ride ===");
const book=await ch([{type:"book",from:"Karachi",to:"Thatta",mode:"now",fare:480,pickup:"Saddar",drop:"Makli"}],pt);
console.log("   book ->",book.s,JSON.stringify(book.d).slice(0,160));
ok(book.s===200,"passenger booked");
const tripId=book.d?.id;
console.log("   trip id:",tripId);
const off=await ch([{type:"offer",trip:tripId,fare:48000,duration:180}],dt);
console.log("   offer ->",off.s,JSON.stringify(off.d).slice(0,160));
ok(off.s===200,"driver sent an offer");
const offs0=(await call("/api/offers?trip="+encodeURIComponent(tripId),null,pt)).d;
console.log("   offers list ->",JSON.stringify(offs0).slice(0,300));
const sel=await ch([{type:"select",trip:tripId,driver:did}],pt);
console.log("   select ->",sel.s,JSON.stringify(sel.d).slice(0,200));
ok(sel.s===200,"passenger chose the driver");
const pstate=(await call("/api/state",null,pt)).d;
const tr=pstate?.my?.find(t=>t.id===tripId);
console.log("   my trip ->",JSON.stringify(tr).slice(0,200));
console.log("   pin:",tr?.pin);
const st=await ch([{type:"start",trip:tripId,pin:tr?.pin}],dt);
console.log("   start ->",st.s,JSON.stringify(st.d).slice(0,160));
ok(st.s===200&&!st.d?.notice,"driver started with the PIN");
console.log("=== live server: rating before completion ===");
const early=await ch([{type:"rate",trip:tripId,stars:5}],pt);
ok(early.s===409,"rating refused while the ride is underway ("+early.s+")");
const fn=await ch([{type:"finish",trip:tripId}],dt);
console.log("   finish ->",fn.s,JSON.stringify(fn.d).slice(0,160));
ok(fn.s===200,"driver completed the ride");
console.log("=== live server: rating after completion ===");
const rt=await ch([{type:"rate",trip:tripId,stars:5,comment:"Gaari saaf thi"}],pt);
console.log("   rate ->",rt.s,JSON.stringify(rt.d).slice(0,160));
ok(rt.s===200,"passenger rated 5 stars");
const dup=await ch([{type:"rate",trip:tripId,stars:1}],pt);
ok(dup.s===409,"second rating refused ("+dup.s+")");
ok((await ch([{type:"rate",trip:tripId,stars:1}],dt)).s===403,"driver cannot rate themselves (403)");
const bad=await ch([{type:"rate",trip:"NOPE-NOT-A-TRIP",stars:9}],pt);
ok(bad.s>=400,"a bad star value / unknown trip is refused ("+bad.s+")");
console.log("=== live server: what each side sees ===");
const dd2=(await call("/api/state",null,dt)).d;
ok(dd2.rating?.average===5,"driver dashboard shows 5.0 (got "+JSON.stringify(dd2.rating)+")");
ok(dd2.rating?.count===1,"and a count of 1");
ok((dd2.reviews||[]).length===1,"and the review is listed");
const ptrip=(await call("/api/state",null,pt)).d?.my?.find(t=>t.id===tripId);
ok(ptrip?.rating?.stars===5,"passenger's own trip shows the rating");
const offs=(await call("/api/offers?trip="+encodeURIComponent(tripId),null,pt)).d;
const first=Array.isArray(offs)?offs[0]:(offs?.offers||[])[0];
ok(first?.rating===5,"offers carry the driver average ("+JSON.stringify(first&&{r:first.rating,c:first.ratingCount})+")");
}catch(e){fail++;console.log("  ❌ crash: "+e.message)}
console.log(`\nLIVE RESULT: ${pass} passed, ${fail} failed`);
srv.kill("SIGKILL");
process.exit(fail?1:0);
