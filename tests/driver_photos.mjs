// Driver photo + car photo + the mini profile a passenger sees before choosing
// an offer, and the wallet the operator sees next to each driver.
//
// Two halves: the engine half drives real changes through change() and asserts
// what comes back; the UI half reads start.html because the card is markup, not
// arithmetic and the rules it obeys are which fields it may show.
import fs from 'fs';

// ---- extract the engine exactly the way engine_test.mjs does ----
const html = fs.readFileSync(new URL('../app/src/main/assets/start.html', import.meta.url).pathname, 'utf8');
const all = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
const js = all.slice(0, all.indexOf('class DeviceRecords'));
const practiceBlock = 'const PRACTICE_USERS={passenger:"demo-passenger",driver:"demo-driver",operator:"demo-operator"};\n'
  + all.slice(all.indexOf('async function initPractice'), all.indexOf('const main=document.getElementById'));

globalThis.localStorage = { _d: {}, getItem(k){return this._d[k] ?? null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
globalThis.sessionStorage = globalThis.localStorage;

new Function(js + '\n' + practiceBlock + `
;globalThis.__api={change,dashboard,initPractice,offersFor,driverDoc,driverPublic,PRACTICE_USERS,PilotError};`)();
const E = globalThis.__api;

class MemRepo {
  constructor(){ this.m=new Map(); }
  static k(kind,id){ return kind+'|'+id; }
  async get(kind,id){ const r=this.m.get(MemRepo.k(kind,id)); return r?structuredClone(r):null; }
  async list(kind,where={},limit=100,asc=false){
    const all=[...this.m.values()].map(r=>structuredClone(r));
    return all.filter(r=>r.kind===kind
      && (!where.activeAt || r.body?.expires > where.activeAt)
      && ['from','to'].every(k=>!where[k] || r.body?.[k]===where[k] || (r.body?.[k]==='Matli' && where[k]==='Makli'))
      && ['p','q','s'].every(k=>where[k]===undefined || r[k]===where[k])
      && (where.after===undefined || r.t>=where.after))
      .sort((a,b)=>(asc?1:-1)*(a.t-b.t)||a.id.localeCompare(b.id)).slice(0,limit);
  }
  async commit(reads,writes){
    for(const v of reads){ const cur=this.m.get(MemRepo.k(v.kind,v.id));
      if((cur?.rev||0)!==(v.row?.rev||0)) throw new Error('Race'); }
    for(const r of writes){ const old=this.m.get(MemRepo.k(r.kind,r.id));
      this.m.set(MemRepo.k(r.kind,r.id),{...structuredClone(r),rev:(old?.rev||0)+1}); }
  }
}

let pass=0, fail=0;
const ok=(c,m)=>{ if(c){pass++;console.log('  ✅ '+m);} else {fail++;console.log('  ❌ '+m);} };
const rid=()=>Math.random().toString(36).slice(2).padEnd(20,'x').slice(0,20);
const P=E.PRACTICE_USERS;
const passenger={id:P.passenger,admin:false};
const driver={id:P.driver,admin:false};
const operator={id:P.operator,admin:true};

const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
const NOW=Date.UTC(2026,11,8,10,0,0);

(async()=>{
  const repo=new MemRepo();
  await E.initPractice(repo);

  console.log('\n=== 1. a driver can upload a face and a car picture ===');
  // fresh unregistered driver so the verified one is not disturbed
  const rid2={id:'p-new-1',admin:false};
  const seed=(id,name,phone)=>repo.commit([],[{kind:'profile',id,p:id,q:'',s:'unregistered',t:NOW,
    body:{name,phone,role:'driver',driverState:'unregistered'}}]);
  await seed('p-new-1','Photo Driver','03009990001');
  const res=await E.change(repo,rid2,'driverDocuments',
    {cnicFront:PNG,cnicBack:PNG,licenceFront:PNG,vehicleDoc:PNG,driverPhoto:PNG,vehiclePhoto:PNG},rid(),NOW);
  ok(res.complete===true,'all six pictures accepted and the set is complete');
  ok(res.driverState==='docs_pending','the driver moves to review');
  const prof=(await repo.get('profile','p-new-1')).body;
  ok(!!prof.docs.driverPhoto,'driverPhoto stored');
  ok(!!prof.docs.vehiclePhoto,'vehiclePhoto stored');
  ok(prof.docs.driverPhoto.name==='Driver ki photo','photo carries a readable name');

  console.log('\n=== 2. the four identity documents still decide verification ===');
  // a driver with only the face and the car is NOT ready for review
  await seed('p-new-2','Half Driver','03009990002');
  const half=await E.change(repo,{id:'p-new-2',admin:false},'driverDocuments',
    {driverPhoto:PNG,vehiclePhoto:PNG},rid(),NOW);
  ok(half.complete===false,'face and car alone do not complete the set');
  ok(half.driverState==='unregistered','the driver stays unregistered');
  const p2=(await repo.get('profile','p-new-2')).body;
  ok(!!p2.docs.driverPhoto,'the picture is still saved for later');

  console.log('\n=== 3. operator can open any picture ===');
  const doc=await E.driverDoc(repo,operator,'p-new-1','driverPhoto');
  ok(doc.data===PNG,'operator reads the face');
  const carDoc=await E.driverDoc(repo,operator,'p-new-1','vehiclePhoto');
  ok(carDoc.data===PNG,'operator reads the car');
  const cnic=await E.driverDoc(repo,operator,'p-new-1','cnicFront');
  ok(!!cnic.data,'operator reads identity documents too');

  console.log('\n=== 4. a passenger sees the face and the car, never the CNIC ===');
  // put the new driver on a trip with the demo passenger
  await repo.commit([],[{kind:'trip',id:'t-photo',t:NOW,body:{
    id:'t-photo',passenger:P.passenger,passengerContact:{name:'Sana',phone:'0300'},
    driver:'p-new-1',driverContact:{name:'Photo Driver',phone:'03009990001',car:'Alto',plate:'P-1'},
    from:'Karachi',to:'Thatta',when:NOW,status:'booked',fare:290000,fee:0,rate:800,duration:120,expires:NOW+3600000}}]);
  const face=await E.driverDoc(repo,passenger,'p-new-1','driverPhoto');
  ok(face.data===PNG,'passenger on the same trip sees the driver face');
  const car=await E.driverDoc(repo,passenger,'p-new-1','vehiclePhoto');
  ok(car.data===PNG,'passenger sees the car');
  let blocked=false;
  try{ await E.driverDoc(repo,passenger,'p-new-1','cnicFront'); }
  catch(e){ blocked=/Sirf operator/.test(e.message); }
  ok(blocked,'passenger is refused the CNIC');
  let stranger=false;
  try{ await E.driverDoc(repo,{id:'p-stranger',admin:false},'p-new-1','driverPhoto'); }
  catch(e){ stranger=/Sirf operator/.test(e.message); }
  ok(stranger,'a passenger with no shared trip is refused too');

  console.log('\n=== 5. the mini profile carries no private field ===');
  // verified drivers only
  const pub=await E.driverPublic(repo,passenger,P.driver);
  ok(typeof pub.name==='string'&&pub.name.length>0,'name present');
  ok(typeof pub.car==='string','car present');
  ok(typeof pub.plate==='string','plate present');
  ok(typeof pub.rating==='number','rating present');
  ok(pub.phone===undefined,'no phone number');
  ok(pub.cnic===undefined,'no CNIC');
  ok(pub.licenceNo===undefined,'no licence number');
  ok(pub.licence===undefined,'no licence dates');
  ok(!JSON.stringify(pub).includes('data:image'),'no image bytes in the profile');

  console.log('\n=== 6. offers carry what the card needs ===');
  const offers=await E.offersFor(repo, {id:P.passenger,admin:false}, 't-photo');
  ok(Array.isArray(offers),'offersFor answered');

  console.log('\n=== 7. the operator card joins a wallet to each driver ===');
  const src=html;
  ok(/repo\.list\("wallet",\{\},400\)/.test(src),'wallets are read in one batch, not per driver');
  ok(/balance:w\?w\.balance:0/.test(src),'balance rides on the roster row');
  ok(/available:w\?w\.balance-w\.held:0/.test(src),'available is balance minus held');
  ok(/Wallet balance/.test(src)&&/Hold mein/.test(src)&&/Available/.test(src),'all three numbers render');
  ok(/data-kind="driverPhoto"/.test(src),'operator card opens the face');
  ok(/data-kind="vehiclePhoto"/.test(src),'operator card opens the car');

  console.log('\n=== 8. the passenger card and the offer card ===');
  ok(/function driverCard/.test(src),'driverCard exists');
  ok(/driverCard\(r\.counterparty/.test(src),'the booking detail uses it');
  ok(/driver:r\.driver\|\|""/.test(src),'the trip exposes the driver id for the photo');
  ok(/photo:!!\(docs\.driverPhoto/.test(src),'contact() carries the face flag');
  ok(/photo:!!\(live\.docs&&live\.docs\.driverPhoto/.test(src),'the offer row carries the face flag');
  ok(/carPhoto:!!\(live\.docs&&live\.docs\.vehiclePhoto/.test(src),'the offer row carries the car flag');

  console.log('\n=== 9. viewDoc has a handler at last ===');
  ok(/if\(act==="viewDoc"\)/.test(src),'viewDoc handled');
  ok(/if\(act==="closeDoc"\)/.test(src),'closeDoc handled');
  ok(/docView= practice/.test(src),'practice reads the local record');
  ok(/api\("driver-doc\//.test(src),'live reads the driver-doc endpoint');
  ok(/const viewer=docView\?docViewer/.test(src),'render reads the module global');
  ok(!/state\.docView/.test(src),'no stale state.docView read left');

  console.log('\n=== 10. the upload form offers the two pictures ===');
  ok(/name="driverPhoto"/.test(src),'face input present');
  ok(/name="vehiclePhoto"/.test(src),'car input present');
  ok(/driverDocuments:\[[^\]]*"driverPhoto"[^\]]*"vehiclePhoto"\]/.test(src),'both are in the file whitelist');
  ok(/\["driverPhoto","Apni photo"\]/.test(src)&&/\["vehiclePhoto","Gaari ki tasveer"\]/.test(src),'status list shows both');

  console.log('\n=== RESULT ===');
  console.log(pass+' passed, '+fail+' failed');
  if(fail)process.exit(1);
})().catch(e=>{console.error('FATAL',e.message);process.exit(1);});
