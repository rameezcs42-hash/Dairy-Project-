// GENERATED FILE - do not edit.
// Source: app/src/main/assets/start.html (engine block)
// Regenerate: npm run sync-engine
//
// This is the same code the Android app runs in practice mode, so a booking
// validated on a phone is validated identically here.

const CITIES = ["Karachi","Thatta","Makli","Hyderabad"];
// The original pilot stored Makli under this spelling. Keep older bookings readable.
const LEGACY_MAKLI = "Matli";
function cityName(value) { return value===LEGACY_MAKLI?"Makli":value; }
function tripCities(r) { return {...r,from:cityName(r.from),to:cityName(r.to)}; }
const RUPEE = 100;
const HOUR = 3600000;
const DAY = 86400000;
const DEFAULT_SETTINGS = { rate:800, payment:"", dayRate:50000, qr:"", groupLink:"" };
// Settings written by older versions may miss the newer keys.
function settingsOf(s){return {...DEFAULT_SETTINGS,...(s||{})};}
const SLOT = "settings";
class PilotError extends Error {
  constructor(message, status=400) { super(message); this.status=status; }
}
class Race extends Error {}
function requireThat(ok, message, status) { if (!ok) throw new PilotError(message,status); }
function label(value, min, max, title) {
  const v=typeof value==="string"?value.trim():"";
  requireThat(v.length>=min && v.length<=max, title+" theek se likhein."); return v;
}
function money(input) {
  const text=String(input??"").trim();
  requireThat(/^\d{1,6}(\.\d{1,2})?$/.test(text) && Number(text)>0,"Raqam rupay mein likhein.");
  return Math.round(Number(text)*RUPEE);
}
function moneyFee(fare,rate) { return Math.floor((fare*rate+5000)/10000); }
// QR codes are accepted as raw base64/data URLs. Reject javascript:/http(s)
// payloads so a pasted string can never execute markup in the WebView.
function normaliseQr(raw){
  const v=String(raw??"").trim();
  if(!v)return "";
  requireThat(v.length<=20000,"QR image bohat bari hai (20,000 characters se kam).");
  if(/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(v))return v;
  requireThat(/^[A-Za-z0-9+/=\s]+$/.test(v),"QR sirf base64 image ya data URL ho sakta hai.");
  return v;
}
function phoneNumber(raw) {
  const v=String(raw??"").replace(/[\s()-]/g,"").replace(/^\+92/,"0").replace(/^923/,"03");
  requireThat(/^03\d{9}$/.test(v),"Mobile number 03 se shuru hona chahiye aur 11 digits ka ho."); return v;
}
function randomText(length) {
  const chars="23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from(crypto.getRandomValues(new Uint8Array(length)),n=>chars[n%32]).join("");
}
function newID() { return randomText(18); }
function newPin() { return String(crypto.getRandomValues(new Uint32Array(1))[0]%10000).padStart(4,"0"); }
function item(kind,id,body,idx={}) { return {kind,id,p:"",q:"",s:"",t:0,...idx,body}; }
function key(kind,id) { return kind+"|"+id; }
function snip(name) { return name.split(/\s/)[0]; }
class WorkUnit {
  constructor(repo){this.repo=repo;this.reads=new Map();this.writes=new Map();}
  async get(kind,id) {
    const k=key(kind,id);
    if(this.writes.has(k))return this.writes.get(k);
    if(!this.reads.has(k))this.reads.set(k,{kind,id,row:await this.repo.get(kind,id)});
    return this.reads.get(k).row;
  }
  async put(row) {
    await this.get(row.kind,row.id);
    this.writes.set(key(row.kind,row.id),row);
  }
  async commit(){await this.repo.commit([...this.reads.values()], [...this.writes.values()]);}
}
async function transaction(repo, action) {
  for(let attempt=0;attempt<4;attempt++) {
    const unit=new WorkUnit(repo);
    try {const answer=await action(unit); await unit.commit(); return answer;}
    catch(e){if(!(e instanceof Race))throw e;}
  }
  throw new PilotError("Is booking mein abhi tabdeeli hui hai. Refresh karke dobara dekhein.",409);
}
function value(row, message="Record nahin mila.") {requireThat(row,message,404);return row.body;}
function walletEntry(id,w,t) {return item("wallet",id,w,{p:id,t});}
function profileEntry(id,u,t) {
  // The `s` column is what the admin lists query by. A suspended account is still
  // verified on paper, so it gets its own slot: the documents are fine, the
  // account is on hold.
  const slot=isSuspended(u)?"suspended":driverStateOf(u);
  return item("profile",id,u,{s:slot,t});
}
function tripEntry(r) {return item("trip",r.id,tripCities(r),{p:r.passenger,q:r.driver||"",s:r.status,t:r.when});}
function emptyWallet(){return {balance:0,held:0,slots:{},active:""};}
function payModeOf(p){return p&&p.payMode==="day"?"day":"commission";}
function planActive(p,now){return payModeOf(p)==="day"&&(p&&p.planUntil||0)>now;}
function planLeft(p,now){return planActive(p,now)?p.planUntil-now:0;}
// Commission drivers pay per ride. Per-day drivers pay nothing extra while their
// 24 hour plan is live; null means the plan lapsed and quoting must be blocked.
function feeFor(p,fare,rate,now){
  if(payModeOf(p)==="day"){
    requireThat(planActive(p,now),"Per-day plan khatam hai. Wallet mein naya plan khareedein.",402);
    return 0;
  }
  return moneyFee(fare,rate);
}
// Driver onboarding has four states, and they are deliberately not the same
// thing as "this person is allowed to take bookings right now".
//
//   unregistered   - no application yet
//   docs_pending   - documents submitted, waiting for the operator
//   verified       - approved and eligible
//   docs_rejected  - documents refused, re-upload required
//
// Suspension is a SEPARATE flag (accountStatus), because a suspended driver is
// still a verified driver: the documents are fine, the account is on hold.
const DRIVER_STATES=["unregistered","docs_pending","verified","docs_rejected"];
function driverStateOf(u){
  const s=u&&u.driverState;
  if(s==="verified"||s==="approved")return "verified";       // old rows keep working
  if(s==="docs_pending"||s==="pending")return "docs_pending";
  if(s==="docs_rejected"||s==="rejected")return "docs_rejected";
  return "unregistered";
}
function isSuspended(u){return !!u&&u.accountStatus==="suspended";}
// Verified AND not suspended. This is the only thing that opens the door: being
// registered, or even having a verified phone number, never does.
function dateOnly(ms){
  if(!ms)return "—";
  return new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Karachi",day:"2-digit",month:"short",year:"numeric"}).format(new Date(ms));
}
function digitsOnly(raw,len,message){
  const v=String(raw??"").replace(/\D/g,"");
  requireThat(v.length===len,message,422);
  return v;
}
// A licence expiry is a calendar date. Stored as the very end of that day in
// Karachi time, so a licence that says "31-12-2026" works through the whole day.
function readExpiry(raw,now=Date.now()){
  requireThat(raw,"Driving licence ki expiry date likhein.",422);
  const text=String(raw).trim();
  let t=Number(text);
  if(!Number.isFinite(t)||t<=0){
    const m=/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/.exec(text);
    requireThat(m,"Expiry date DD-MM-YYYY likhein.",422);
    t=Date.UTC(Number(m[3]),Number(m[2])-1,Number(m[1]),23,59,59,999)-5*HOUR;
  }
  requireThat(t>now,"Licence ki expiry date guzar chuki hai. Naya licence upload karein.",422);
  return t;
}
// One document image, fetched only when the operator opens it. Four photos per
// driver in the list would make the review page unusable on a phone.
async function driverDoc(repo,actor,id,kind){
  // A passenger booking a ride may see the driver's face and the car, because
  // that is the whole point of the mini profile. Identity documents stay
  // operator-only: CNIC and licence are not a stranger's business.
  const publicKinds=["driverPhoto","vehiclePhoto"];
  const link=await repo.list("trip",{},500);
  const actorId=actor&&actor.id;
  const connected=link.some(r=>r.body.driver===String(id)&&(r.body.passenger===actorId||r.body.driver===actorId));
  requireThat(actor&&(actor.admin||(publicKinds.includes(kind)&&connected)),"Sirf operator yeh kaam kar sakta hai.",403);
  requireThat(["cnicFront","cnicBack","licenceFront","vehicleDoc","driverPhoto","vehiclePhoto"].includes(kind),"Document qism ghalat hai.",422);
  const usr=value(await repo.get("profile",String(id||"")),"Driver nahin mila.");
  const doc=usr.docs&&usr.docs[kind];
  requireThat(doc&&doc.data,"Yeh document upload nahin hua.",404);
  return {kind,name:doc.name||kind,at:doc.at||0,data:doc.data};
}
// What a passenger sees before choosing an offer: the face, the car, and the
// rating. Deliberately small - it is a card in a list, not a profile page.
// No phone number, no CNIC, no licence: those come after the ride is confirmed.
async function driverPublic(repo,actor,id){
  const usr=value(await repo.get("profile",String(id||"")),"Driver nahin mila.");
  requireThat(driverStateOf(usr)==="verified","Yeh driver verified nahin hai.",403);
  return {id:String(id),
    name:usr.name||"",car:usr.car||"",plate:usr.plate||"",
    rating:usr.rating||0,ratingCount:usr.ratingCount||0,
    rides:usr.completedRides||0,
    photo:(usr.docs&&usr.docs.driverPhoto&&usr.docs.driverPhoto.data)?true:false,
    carPhoto:(usr.docs&&usr.docs.vehiclePhoto&&usr.docs.vehiclePhoto.data)?true:false};
}
function checkDriver(u){
  requireThat(u,"Pehle apna profile banayein.",403);
  requireThat(driverStateOf(u)==="verified","Driver verification zaroori hai. Documents operator se manzoor karwayein.",403);
  requireThat(!isSuspended(u),"Aap ka account suspend hai. Operator se rabta karein.",403);
}
// The licence has to be valid on the day of the ride, not just when it was
// approved: a driver whose licence lapsed must not take new bookings.
function licenceValid(licence,now){
  if(!licence||!licence.expiry)return false;
  return Number(licence.expiry)>now;
}
function requireLicence(u,now){
  requireThat(u&&u.licence&&u.licence.expiry,"Driving licence ki expiry date darj nahin hai.",403);
  requireThat(licenceValid(u.licence,now),"Driving licence ki muddat khatam ho chuki hai. Naya licence upload karein.",403);
}
function checkAdmin(actor){requireThat(actor.admin,"Sirf operator yeh kaam kar sakta hai.",403);}
function openNow(trip,now){return trip.status==="open" && trip.expires>now;}
// The same "an open request whose window closed is expired" rule the UI uses,
// against a caller-supplied clock. The operator's booking list is built on the
// server, so it needs this inside the engine block.
function statusOfAdmin(t,now){return t.status==="open" && t.expires<=now ? "expired" : t.status;}
function requireOpen(trip,now){requireThat(openNow(trip,now),"Yeh request ab available nahin hai.",409);}
// A confirmed counterparty, as bare data. photo/carPhoto are flags so the card
// knows whether to offer the picture at all; the bytes are fetched separately.
function contact(u) {
  const docs=u.docs||{};
  return {name:u.name,phone:u.phone,car:u.car||"",plate:u.plate||"",
    rating:u.rating||0,ratingCount:u.ratingCount||0,
    photo:!!(docs.driverPhoto&&docs.driverPhoto.data),
    carPhoto:!!(docs.vehiclePhoto&&docs.vehiclePhoto.data)};
}
// Read-only report for GET /api/earnings. Nothing is written, so it runs
// outside a WorkUnit: the trips are already committed and the numbers are
// computed from them.
async function earningsReport(repo,actor,now=Date.now()){
  const me=(await repo.get("profile",actor.id))?.body;
  requireThat(me,"Pehle apna profile banayein.",403);
  requireThat(me.driverState==="approved","Kamai ka hisaab driver approval ke baad khulta hai.",403);
  const trips=await repo.list("trip",{q:actor.id},400);
  return earnings(me,trips.map(r=>r.body),now);
}
// A receipt is a snapshot, not a view. The four other screens read live rows, so
// a later fee change would silently rewrite history there. This one copies the
// numbers at the moment the ride is completed and never touches them again.
// `seq` comes from config so two rides in the same millisecond cannot collide.
function receiptBody(trip,now){
  return {trip:trip.id,passenger:trip.passenger,driver:trip.driver,
    passengerName:trip.passengerContact?.name||"",passengerPhone:trip.passengerContact?.phone||"",
    driverName:trip.driverContact?.name||"",driverPhone:trip.driverContact?.phone||"",
    car:trip.driverContact?.car||"",plate:trip.driverContact?.plate||"",
    from:cityName(trip.from),to:cityName(trip.to),pickup:trip.pickup||"",drop:trip.drop||"",
    fare:trip.fare||0,fee:trip.fee||0,rate:trip.rate||0,
    net:(trip.fare||0)-(trip.fee||0),completedAt:trip.finished||now};
}
function receiptEntry(trip,now){
  // Numbering is per trip, so the same ride always yields the same receipt.
  const body=receiptBody(trip,now);
  return item("receipt",trip.id,body,{p:trip.passenger,q:trip.driver||"",t:body.completedAt});
}
// Read-only: the receipt row is written once at completion and only read after.
async function receiptFor(repo,actor,id){
  const row=await repo.get("receipt",String(id||""));
  requireThat(row,"Is ride ki raseed abhi nahin bani.",404);
  const r=row.body;
  requireThat(r.passenger===actor.id||r.driver===actor.id||actor.admin,"Yeh raseed aapki nahin hai.",403);
  return r;
}

// Filters the booking list. Kept pure so the screen and the tests agree, and so
// "completed" can mean the resolved status (an open request past its expiry is
// shown as expired, not open).
function filterTrips(rows,{status="all",route="",when="all"}={},now=Date.now()){
  const size=rows.length, out=rows.filter(r=>{
    const st=r.status==="open"&&r.expires<=now?"expired":r.status;
    if(status!=="all"&&st!==status)return false;
    // A driver types "hyderabad", not "Hyderabad", and the arrow is hard to
    // reproduce from a phone keyboard, so the search ignores case and slashes.
    if(route){const norm=v=>String(v||"").toLowerCase().replace(/→|->|-/g," ").replace(/\s+/g," ").trim();
      const label=norm((r.from||"")+" "+ (r.to||""));
      if(!norm(route).split(" ").every(word=>label.includes(word)))return false;}
    if(when==="future"&&!(r.when>now))return false;
    if(when==="past"&&!(r.when<=now))return false;
    return true;
  }).sort((a,b)=>b.when-a.when);
  return {rows:out,total:size,shown:out.length};
}

// Turns a driver's trips into the numbers on the earnings screen. Kept pure so
// the engine change, the UI preview and the tests all read the same numbers.
// Only completed rides count: an open request or a cancelled booking earned
// nothing, and counting it would inflate the day total.
function earnings(me,trips,now=Date.now()){
  // Karachi is UTC+5, so "aaj" must be computed in PKT or a ride finished at
  // 01:00 local would be filed under yesterday.
  const PKT=5*HOUR;
  const keys=(t)=>{
    const d=new Date(t+PKT);
    const y=d.getUTCFullYear(),m=d.getUTCMonth()+1,day=d.getUTCDate();
    return {day:y*10000+m*100+day,month:y*100+m};
  };
  const nowKey=keys(now);
  const empty=()=>({rides:0,fares:0,fees:0});
  const bucket={today:empty(),week:empty(),month:empty(),all:empty()};
  const done=trips.filter(t=>t.status==="completed");
  for(const t of done){
    const fare=t.fare||0,fee=t.fee||0;
    const at=t.finished||t.when||0;
    const k=keys(at);
    const add=(b)=>{bucket[b].rides++;bucket[b].fares+=fare;bucket[b].fees+=fee;};
    add("all");
    if(k.month===nowKey.month)add("month");
    // "Pichlay 7 din" is a rolling window, which is what a driver means by it.
    if(at>=now-7*DAY)add("week");
    if(k.day===nowKey.day)add("today");
  }
  for(const k of Object.keys(bucket)){
    // Net is what actually reached the driver's pocket; the fee is the only
    // deduction, so net = fares - fees. The average is per completed ride.
    bucket[k].net=bucket[k].fares-bucket[k].fees;
    bucket[k].avg=bucket[k].rides?Math.round(bucket[k].net/bucket[k].rides):0;
  }
  return {
    driver:{name:me?.name||"",car:me?.car||"",plate:me?.plate||""},
    bucket,plan:{payMode:me?.payMode||"commission"},completed:done.length
  };
}

function cleanTrip(r,viewer) {
  const own=r.passenger===viewer, assigned=r.driver===viewer;
  const result={id:r.id,from:cityName(r.from),to:cityName(r.to),when:r.when,instant:r.instant,expires:r.expires,offer:r.offer,rate:r.rate,status:r.status};
  // driver is the id of whoever took the ride. The passenger's card needs it to
  // ask for that driver's photo; the driver's own view already knows.
  if(own||assigned)Object.assign(result,{pickup:r.pickup,drop:r.drop,fare:r.fare,fee:r.fee,duration:r.duration,
    driver:r.driver||"",counterparty:own?r.driverContact:r.passengerContact});
  if(own&&r.status==="booked")result.pin=r.pin;
  // A passenger who already rated this trip should see their stars, not a form.
  if(own&&r.status==="completed")result.rating=r.rating||null;
  // Both sides of a completed ride can open its receipt.
  if((own||assigned)&&r.status==="completed")result.receipt=true;
  return result;
}
async function change(repo,actor,type,data,requestId,now=Date.now()) {
  requireThat(/^[a-zA-Z0-9-]{12,70}$/.test(requestId),"Request ID missing.");
  return transaction(repo,async u=>{
    const rid=actor.id+"."+requestId;
    const done=await u.get("command",rid);
    if(done){
      requireThat(done.body.type===type,"Request ID pehle use ho chuki hai.",409);
      // A claim from a request that is still running has no result yet.
      requireThat(done.body.state!=="claimed","Yeh request abhi chal rahi hai. Dobara koshish karein.",409);
      return done.body.result;
    }
    // Claim the request id *before* doing the work. Two taps that arrive
    // together both read an empty command slot above; whichever commits first
    // wins the claim, and the loser is retried into the branch above instead of
    // running the mutation twice. Without this a double-tap on "book" created
    // two trips.
    await u.put(item("command",rid,{type,state:"claimed",result:null},{p:actor.id,t:now}));
    const result=await mutate(u,actor,type,data,now);
    await u.put(item("command",rid,{type,state:"done",result},{p:actor.id,t:now}));
    return result;
  });
}
async function mutate(u,actor,type,d,now) {
  const aid=actor.id, profile=(await u.get("profile",aid))?.body;
  if(type==="profile") {
    const name=label(d.name,2,55,"Naam"),phone=phoneNumber(d.phone);
    const base=profile||{driverState:"none",car:"",plate:"",payMode:"commission",planUntil:0};
    const updated={...base,name,phone};
    await u.put(profileEntry(aid,updated,now));return {};
  }
  // The operator account is granted by phone number, not by signing up, so it
  // may legitimately have no profile row. Every other action still needs one.
  requireThat(profile||actor.admin,"Pehle apna profile banayein.",403);
  const settings=settingsOf((await u.get("config",SLOT))?.body);
  if(type==="driverApply"){
    // Registering is not applying. This only records the vehicle and the
    // licence; it never grants eligibility, and it must never be able to skip
    // the document review.
    const st=driverStateOf(profile);
    requireThat(st!=="verified","Aap pehle se verified hain.",409);
    const car=label(d.car,2,55,"Gaari ka model"),plate=label(d.plate,3,20,"Number plate").toUpperCase();
    const cnic=digitsOnly(d.cnic,13,"CNIC 13 hindaon ka hona chahiye.");
    const licenceNo=label(d.licenceNo,4,24,"Licence number");
    const expiry=readExpiry(d.licenceExpiry,now);
    await u.put(profileEntry(aid,{...profile,car,plate,cnic,licenceNo,
      licence:{no:licenceNo,expiry},driverState:st==="docs_pending"?"docs_pending":"unregistered"},now));
    return {driverState:st==="docs_pending"?"docs_pending":"unregistered"};
  }
  if(type==="driverDocuments"){
    // One change carries the three pictures. Each is validated the same way the
    // QR image is, so a driver cannot store junk that the operator then has to
    // guess at.
    const st=driverStateOf(profile);
    requireThat(st!=="verified","Verified account ke documents dobara submit nahin hote. Support se rabta karein.",409);
    const docs={...profile.docs};
    // driverPhoto and vehiclePhoto are the two pictures a passenger actually
    // looks at: whose face is coming, and which car. They ride along with the
    // documents so there is one upload path and one review queue.
    const kinds=[["cnicFront","CNIC ka aage ka hissa"],["cnicBack","CNIC ka peeche ka hissa"],
      ["licenceFront","Licence ki tasveer"],["vehicleDoc","Gaari ki registration"],
      ["driverPhoto","Driver ki photo"],["vehiclePhoto","Gaari ki tasveer"]];
    let added=0;
    for(const [key,name] of kinds){
      if(d[key]===undefined)continue;
      docs[key]={data:normaliseQr(d[key]),name,at:now};
      added++;
    }
    requireThat(added>0,"Kam az kam ek document bhejein.",422);
    const submitted=Object.keys(docs).length;
    // The state only moves to docs_pending when all four are actually present;
    // a partial upload stays unregistered so the driver keeps seeing what is
    // missing instead of waiting for a review that cannot happen.
    // The four identity documents are what verification is made of. The face
    // and the car are strongly wanted but not a legal requirement: a driver
    // without a phone camera that works should still be able to earn. The
    // operator sees the gap on the card and can ask for it by phone.
    const required=["cnicFront","cnicBack","licenceFront","vehicleDoc"];
    const complete=required.every(k=>docs[k]&&docs[k].data);
    await u.put(profileEntry(aid,{...profile,docs,driverState:complete?"docs_pending":st,submittedDocs:submitted},now));
    return {submitted,complete,driverState:complete?"docs_pending":st};
  }
  if(type==="licenceRenew"){
    requireThat(driverStateOf(profile)==="verified","Pehle driver verification mukammal karein.",403);
    requireThat(!isSuspended(profile),"Account suspend hai. Operator se rabta karein.",403);
    const licenceNo=label(d.licenceNo,4,24,"Licence number");
    const expiry=readExpiry(d.licenceExpiry,now);
    const docs={...profile.docs};
    if(d.licenceFront!==undefined)docs.licenceFront={data:normaliseQr(d.licenceFront),name:"Driving licence",at:now};
    // The account stays verified: only the date and the picture change.
    await u.put(profileEntry(aid,{...profile,licenceNo,licence:{no:licenceNo,expiry},docs,
      licenceRenewedAt:now},now));
    return {expiry};
  }
  if(type==="driverReview"){
    checkAdmin(actor);requireThat(d.yes===true||d.yes===false,"Faisla select karein.");
    const usr=value(await u.get("profile",d.id));
    requireThat(driverStateOf(usr)==="docs_pending","Yeh application review ke liye tayyar nahin.",409);
    if(d.yes){
      // Approval needs a usable licence. Approving an expired one would let the
      // driver straight through a gate that exists to stop exactly that.
      requireLicence(usr,now);
      await u.put(profileEntry(d.id,{...usr,driverState:"verified",verifiedAt:now,
        reviewNote:String(d.note??"").slice(0,200)},now));
    }else{
      // Rejection must say why, or the driver cannot fix it.
      const note=label(d.note,3,200,"Wajah likhein taake driver theek kar sake.");
      await u.put(profileEntry(d.id,{...usr,driverState:"docs_rejected",reviewNote:note,
        rejectedAt:now},now));
    }
    return {};
  }
  if(type==="driverSuspend"){
    // Suspension is not a document verdict. The documents stay approved; the
    // account is simply not allowed to take rides until it is lifted.
    checkAdmin(actor);
    const usr=value(await u.get("profile",d.id));
    const suspend=d.suspend===true;
    const note=String(d.note??"").trim().slice(0,200);
    requireThat(!suspend||note.length>=3,"Suspension ki wajah likhein.",422);
    await u.put(profileEntry(d.id,{...usr,accountStatus:suspend?"suspended":"active",
      suspendNote:note,suspendedAt:suspend?now:0},now));
    return {};
  }
  if(type==="settings"){
    checkAdmin(actor);const rate=Math.round(Number(d.percent)*100);
    requireThat(String(d.percent).trim()!==""&&Number.isFinite(rate)&&rate>=0&&rate<=10000,"Fee 0 se 100 percent tak honi chahiye.");
    const payment=label(d.payment||"",0,260,"Top-up ki hidayaat");
    // Per-day rate is optional so older settings forms keep working.
    const dayRate=d.dayRate===undefined?settings.dayRate:money(d.dayRate);
    const qr=normaliseQr(d.qr===undefined?settings.qr:d.qr);
    // The group link is optional and must never be able to hurt anything: only
    // an https URL is stored, so a javascript: string pasted into the box is
    // dropped instead of becoming a link someone taps.
    const grouplink=d.groupLink===undefined?settings.groupLink:String(d.groupLink||"").trim();
    const groupLink=/^https:\/\/[^\s]{6,200}$/.test(grouplink)?grouplink:(d.groupLink===undefined?settings.groupLink||"":"" );
    await u.put(item("config",SLOT,{rate,payment,dayRate,qr,groupLink}));return {};
  }
  if(type==="topup"){
    checkDriver(profile);const amt=money(d.amount);
    const ref=label(d.reference,4,64,"Payment reference").toUpperCase().replace(/\s+/g," ");
    const id=aid+"."+ref;
    const prior=await u.get("topup",id);
    requireThat(!prior||prior.s==="rejected","Yeh reference pehle submit ho chuka hai.",409);
    // plan:"day" buys 24 hours of commission-free access at the admin's rate.
    const plan=d.plan==="day"?"day":"wallet";
    if(plan==="day"){
      requireThat(amt===settingsOf(settings).dayRate,"Per-day plan ki raqam Rs "+(settingsOf(settings).dayRate/100)+" honi chahiye.",400);
    }
    await u.put(item("topup",id,{driver:aid,name:profile.name,amount:amt,reference:ref,plan,status:"pending"},
      {p:aid,s:"pending",t:now}));return {};
  }
  if(type==="topupReview"){
    checkAdmin(actor);requireThat(d.yes===true||d.yes===false,"Faisla select karein.");
    const row=await u.get("topup",d.id), t=value(row);
    requireThat(t.status==="pending","Yeh payment review ho chuki hai.",409);
    if(d.yes){
      requireThat(!await u.get("paidref",t.reference),"Is reference ka credit pehle ho chuka hai.",409);
      const w=(await u.get("wallet",t.driver))?.body||emptyWallet();
      const driverProfile=(await u.get("profile",t.driver))?.body||{};
      if(t.plan==="day"){
        // Extending an unexpired plan stacks from its current expiry.
        const until=Math.max(now,driverProfile.planUntil||0)+DAY;
        await u.put(profileEntry(t.driver,{...driverProfile,payMode:"day",planUntil:until},now));
        await u.put(item("ledger","plan."+d.id,{amount:0,label:"Per-day plan",detail:t.reference+" · "+DAY/3600000+"h"},{p:t.driver,t:now}));
      }else{
        await u.put(walletEntry(t.driver,{...w,balance:w.balance+t.amount},now));
        await u.put(item("ledger","credit."+d.id,{amount:t.amount,label:"Top-up",detail:t.reference},{p:t.driver,t:now}));
      }
      await u.put(item("paidref",t.reference,{topup:d.id},{t:now}));
    }
    const status=d.yes?"approved":"rejected";
    await u.put({...row,s:status,body:{...t,status}});return {};
  }
  if(type==="payMode"){
    checkDriver(profile);
    const mode=d.mode==="day"?"day":"commission";
    requireThat(mode!=="day"||payModeOf(profile)==="day","Pehle per-day plan khareedein.",400);
    await u.put(profileEntry(aid,{...profile,payMode:mode},now));return {};
  }
  if(type==="book"){
    const from=cityName(d.from),to=cityName(d.to);
    requireThat(CITIES.includes(from)&&CITIES.includes(to)&&from!==to,"Do alag shehar select karein.");
    const instant=d.mode==="now";requireThat(instant||d.mode==="later","Booking ka waqt select karein.");
    const when=instant?now:Number(d.when);
    requireThat(Number.isSafeInteger(when)&&(instant||when>now)&&when<8640000000000000,"Aage ki tareekh aur waqt select karein.");
    const id=newID();
    // The passenger says how long they need the car. The driver used to give
    // this estimate at offer time, which meant the person holding the trip had
    // no say in it; the wallet hold is sized from this number, so it has to be
    // the passenger's, and it has to exist before any offer arrives.
    const duration=Number(d.duration??120);
    requireThat(Number.isSafeInteger(duration)&&duration>=30&&duration<=1440,"Safar ka andaza 30 minute se 24 ghante ke darmiyan likhein.");
    const trip={id,passenger:aid,passengerContact:contact(profile),driver:"",driverContact:null,from,to,
      pickup:label(d.pickup,2,120,"Pickup jagah"),drop:label(d.drop,2,120,"Drop jagah"),instant,when,
      duration,expires:instant?now+2*HOUR:when+15*60000,offer:money(d.fare),rate:settings.rate,status:"open",fare:null,fee:null};
    await u.put(tripEntry(trip));return {id};
  }
  const row=await u.get("trip",String(d.trip||"")),trip=tripCities(value(row,"Booking nahin mili."));
  if(type==="offer"){
    checkDriver(profile);requireLicence(profile,now);requireOpen(trip,now);
    requireThat(trip.passenger!==aid,"Apni booking par offer nahin bhej sakte.");
    const fare=money(d.fare),fee=feeFor(profile,fare,trip.rate,now);
    // The window comes from the trip (the passenger's estimate). An offer is a
    // price for that window, not a rival claim on the driver's afternoon.
    const duration=Number(trip.duration||180);
    const w=(await u.get("wallet",aid))?.body||emptyWallet();
    requireThat(fee===0||w.balance-w.held>=fee,"Wallet mein platform fee ke liye balance kam hai.",409);
    const id=trip.id+"."+aid;
    await u.put(item("offer",id,{driver:aid,name:profile.name,car:profile.car,plate:profile.plate,fare,duration,
      rating:profile.rating||0,ratingCount:profile.ratingCount||0},{p:trip.id,q:aid,t:now}));
    return {};
  }
  if(type==="select"){
    requireThat(trip.passenger===aid,"Yeh aapki booking nahin hai.",403);requireOpen(trip,now);
    const offer=value(await u.get("offer",trip.id+"."+d.driver),"Offer nahin mila.");
    const driver=value(await u.get("profile",offer.driver));checkDriver(driver);requireLicence(driver,now);
    const w=(await u.get("wallet",offer.driver))?.body||emptyWallet();
    const fee=feeFor(driver,offer.fare,trip.rate,now);
    requireThat(fee===0||w.balance-w.held>=fee,"Driver ka available balance kam hai. Doosra offer select karein.",409);
    const start=trip.instant?Math.max(now,trip.when):trip.when, end=start+Number(trip.duration||180)*60000;
    const overlaps=Object.values(w.slots).some(slot=>{
      const a=typeof slot==="number"?slot:slot.start, b=typeof slot==="number"?slot+180*60000:slot.end;
      return start<b && a<end;
    });
    requireThat(!overlaps&&(!trip.instant||!w.active),"Driver is waqt doosri ride par booked hai.",409);
    await u.put(walletEntry(offer.driver,{...w,held:w.held+fee,slots:{...w.slots,[trip.id]:{start,end}}},now));
    await u.put(tripEntry({...trip,driver:offer.driver,driverContact:contact(driver),fare:offer.fare,fee,duration:Number(trip.duration||180),status:"booked",pin:newPin(),attempts:0}));
    return {};
  }
  const passenger=trip.passenger===aid,driver=trip.driver===aid;
  requireThat(passenger||driver,"Yeh aapki booking nahin hai.",403);
  if(type==="cancel"){
    requireThat(["open","booked"].includes(trip.status),"Is marhalay par cancel nahin ho sakti.",409);
    if(trip.driver){
      const w=value(await u.get("wallet",trip.driver));
      const slots={...w.slots};delete slots[trip.id];
      await u.put(walletEntry(trip.driver,{...w,held:Math.max(0,w.held-trip.fee),slots},now));
    }
    await u.put(tripEntry({...trip,status:"cancelled",pin:null}));return {};
  }
  if(type==="rate"){
    // Only the passenger rates, and only after the ride is done. The driver id
    // comes from the trip, never from the request body: otherwise a passenger
    // could rate any driver they had never travelled with.
    requireThat(passenger,"Sirf musafir driver ko rating de sakta hai.",403);
    requireThat(trip.status==="completed","Rating ride mukammal hone ke baad di jati hai.",409);
    requireThat(trip.driver,"Is booking par koi driver nahin tha.",409);
    // Reject 3.4 rather than rounding it: a star count is a whole number, and
    // silently rounding would record a rating nobody chose.
    const raw=Number(d.stars);
    requireThat(Number.isSafeInteger(raw)&&raw>=1&&raw<=5,"1 se 5 star tak rating dein.");
    const stars=raw;
    const comment=typeof d.comment==="string"?d.comment.trim().slice(0,200):"";
    const previous=(await u.get("rating",trip.id))?.body;
    requireThat(!previous,"Is ride ki rating pehle di ja chuki hai.",409);
    // The rating row also carries the trip, so the detail screen can show "you
    // rated this" instead of the form again.
    // One immutable rating per trip, plus a running total on the driver so the
    // passenger list can show an average without reading every rating.
    const driverProfile=(await u.get("profile",trip.driver))?.body;
    requireThat(driverProfile,"Driver profile nahin mili.",404);
    const total=(driverProfile.ratingCount||0), sum=(driverProfile.ratingSum||0);
    await u.put(item("rating",trip.id,
      {trip:trip.id,driver:trip.driver,passenger:contact(profile),stars,comment,from:trip.from,to:trip.to},
      {p:trip.passenger,q:trip.driver,t:now}));
    await u.put(profileEntry(trip.driver,{
      ...driverProfile,
      ratingCount:total+1,
      ratingSum:sum+stars,
      // Keep the raw average rounded to one decimal so rounding never drifts.
      rating:Math.round(((sum+stars)/(total+1))*10)/10,
    },now));
    // Stamp the trip so a re-read shows the passenger what they gave.
    await u.put(tripEntry({...trip,rating:{stars,comment}}));
    return {stars};
  }
  requireThat(driver,"Yeh action assigned driver ka hai.",403);
  const w=value(await u.get("wallet",aid));
  if(type==="start"){
    requireThat(trip.status==="booked","Ride booked honi chahiye.",409);
    // The licence is checked again at pickup: a driver whose licence expired
    // between quoting and starting must not begin the journey.
    requireLicence(profile,now);
    requireThat(!w.active,"Pehle apni current ride complete karein.",409);
    requireThat(now>=trip.when-30*60000,"Pickup se 30 minute pehle ride shuru kar sakte hain.",409);
    requireThat(!trip.lockedUntil||now>=trip.lockedUntil,"PIN ke liye paanch minute baad dobara koshish karein.",429);
    if(String(d.pin)!==trip.pin){
      const attempts=(trip.attempts||0)+1;
      await u.put(tripEntry({...trip,attempts:attempts%5,lockedUntil:attempts%5===0?now+300000:0}));
      return {notice:"Pickup PIN ghalat hai."};
    }
    await u.put(walletEntry(aid,{...w,active:trip.id},now));
    await u.put(tripEntry({...trip,status:"underway",pin:null}));return {};
  }
  if(type==="finish"){
    requireThat(trip.status==="underway"&&w.active===trip.id,"Ride pehle shuru honi chahiye.",409);
    const slots={...w.slots};delete slots[trip.id];
    if(trip.fee>0){
      await u.put(walletEntry(aid,{...w,balance:w.balance-trip.fee,held:w.held-trip.fee,slots,active:""},now));
      await u.put(item("ledger","fee."+trip.id,{amount:-trip.fee,label:"Platform fee",detail:trip.from+" → "+trip.to},{p:aid,s:"fee",t:now}));
    }else{
      await u.put(walletEntry(aid,{...w,slots,active:""},now));
    }
    const stats=(await u.get("config","income"))?.body||{revenue:0,completed:0};
    await u.put(item("config","income",{revenue:stats.revenue+(trip.fee||0),completed:stats.completed+1}));
    const done={...trip,status:"completed",finished:now};
    await u.put(tripEntry(done));
    // The receipt is written here, once, inside the same transaction: a failure
    // after this point rolls the whole ride back rather than leaving a ride that
    // completed with no receipt.
    await u.put(receiptEntry(done,now));
    return {receipt:{id:trip.id,net:(trip.fare||0)-(trip.fee||0)}};
  }
  throw new PilotError("Action samajh nahin aaya.");
}
async function dashboard(repo,actor,now=Date.now(),route={}){
  const aid=actor.id;
  const [pr,setting]=await Promise.all([repo.get("profile",aid),repo.get("config",SLOT)]);
  const me=pr?.body??null;
  const settings=settingsOf(setting?.body);
  const state={me,admin:actor.admin,settings,now};
  // The operator may have no profile of their own (the account is granted by
  // phone number, not by signing up), so "no profile" must not mean "stop here":
  // the review queues are exactly what an operator opens the app for.
  if(!me&&!actor.admin)return state;
  const driver=driverStateOf(me)==="verified";
  const [my,assigned,open,wl,ledger,topups,pending,applications,stats,driverOffers]=await Promise.all([
    repo.list("trip",{p:aid},120),driver?repo.list("trip",{q:aid},120):[],
    driver?repo.list("trip",{s:"open",excludeOwner:aid,activeAt:now,from:cityName(route.from),to:cityName(route.to)},160,true):[],
    driver?repo.get("wallet",aid):null,driver?repo.list("ledger",{p:aid},80):[],
    driver?repo.list("topup",{p:aid},60):[],
    actor.admin?repo.list("topup",{s:"pending"},100):[],actor.admin?repo.list("profile",{s:"docs_pending"},100):[],
    actor.admin?repo.get("config","income"):null,driver?repo.list("offer",{q:aid},160):[]]);
  // How many drivers have bid on each of my open trips. The detail screen
  // loads the offers themselves; the count is what lets the passenger's phone
  // notice a new bid without keeping that screen open. One grouped read.
  const myOffers=await repo.list("offer",{},500);
  const bidCount=new Map();
  for(const o of myOffers) if(my.some(r=>r.id===o.p)) bidCount.set(o.p,(bidCount.get(o.p)||0)+1);
  // Each role sees exact locations and contact details only for its own matched trips.
  state.my=my.map(r=>({...cleanTrip(r.body,aid),offers:bidCount.get(r.id)||0}));
  state.assigned=assigned.map(r=>cleanTrip(r.body,aid));
  const ownQuotes=new Map(driverOffers.map(o=>[o.p,o.body.fare]));
  state.open=open.filter(r=>r.p!==aid&&openNow(r.body,now)).map(r=>({...cleanTrip(r.body,aid),myQuote:ownQuotes.get(r.id)||null}));
  state.wallet=wl?.body||emptyWallet();
  state.ledger=ledger.map(r=>({...r.body,time:r.t,detail:r.s==="fee"?r.body.detail.split(" → ").map(cityName).join(" → "):r.body.detail}));
  state.topups=topups.map(r=>({...r.body,time:r.t}));
  state.pending=pending.map(r=>({...r.body,id:r.id}));
  // The review queue carries the documents, but the images are large: the list
  // is sent without them and each file is fetched only when the operator opens
  // it, so one page load does not drag four photos per driver over the network.
  const strip=({cnicFront,cnicBack,licenceFront,vehicleDoc,...rest})=>rest;
  state.applications=applications.map(r=>({...strip(r.body.docs||{}),id:r.id,
    driverState:driverStateOf(r.body),name:r.body.name||"",phone:r.body.phone||"",
    car:r.body.car,plate:r.body.plate,
    cnic:r.body.cnic||"",licence:r.body.licence||null,verifiedAt:r.body.verifiedAt||0,
    reviewNote:r.body.reviewNote||"",accountStatus:r.body.accountStatus||"active",
    hasDocs:Object.keys(r.body.docs||{})}));
  if(actor.admin){
    const [verifiedRows,suspendedRows,rejectedRows]=await Promise.all([
      repo.list("profile",{s:"verified"},200),repo.list("profile",{s:"suspended"},200),
      repo.list("profile",{s:"docs_rejected"},200)]);
    // Every wallet in one read, then joined on the driver id. Asking per driver
    // would be N round trips for a list the operator opens on every shift.
    const wallets=new Map((await repo.list("wallet",{},400)).map(w=>[w.id,w.body]));
    const brief=(r)=>{
      const w=wallets.get(r.id);
      return {id:r.id,name:r.body.name,phone:r.body.phone,car:r.body.car||"",
      plate:r.body.plate||"",licence:r.body.licence||null,verifiedAt:r.body.verifiedAt||0,
      suspendNote:r.body.suspendNote||"",reviewNote:r.body.reviewNote||"",
      // The operator settles cash disputes, so the driver's own money has to be
      // on the same card as the driver. available is what is not already held
      // against a live ride.
      balance:w?w.balance:0,held:w?w.held:0,available:w?w.balance-w.held:0,
      photo:!!(r.body.docs&&r.body.docs.driverPhoto&&r.body.docs.driverPhoto.data),
      carPhoto:!!(r.body.docs&&r.body.docs.vehiclePhoto&&r.body.docs.vehiclePhoto.data)};
    };
    state.driverRoster=verifiedRows.map(brief);
    state.suspended=suspendedRows.map(brief);
    state.rejected=rejectedRows.map(brief);
    // Every booking on the platform, newest first. The operator is the only
    // party who has to answer "who is where" when a ride goes wrong, and this
    // was the one screen the panel never had.
    const trips=await repo.list("trip",{},300);
    const people=new Map();
    for(const r of trips){
      for(const id of [r.body.passenger,r.body.driver]) if(id&&!people.has(id)) people.set(id,null);
    }
    for(const id of people.keys()) people.set(id,(await repo.get("profile",id))?.body||null);
    const who=(id)=>{const p=people.get(id);return p?{id,name:p.name||"",phone:p.phone||""}:{id,name:"",phone:""};};
    state.bookings=trips.map(r=>{
      const t=r.body;
      return {id:r.id,from:t.from,to:t.to,status:statusOfAdmin(t,now),when:t.when,instant:!!t.instant,
        duration:Number(t.duration||180),passengers:Number(t.passengers||1),fare:t.fare,offer:t.offer,
        fee:t.fee,rate:t.rate,pickup:t.pickup||"",drop:t.drop||"",created:r.t,
        passenger:who(t.passenger),driver:t.driver?who(t.driver):null,
        endedAt:t.status==="completed"||t.status==="cancelled"?r.t:0};
    });
    state.bookingCounts=state.bookings.reduce((acc,b)=>{acc[b.status]=(acc[b.status]||0)+1;return acc;},
      {"open":0,booked:0,underway:0,completed:0,cancelled:0});
  }
  state.stats=stats?.body||{revenue:0,completed:0};
  // Resolved payment plan: the UI never computes expiry itself.
  state.plan={mode:payModeOf(me),until:(me&&me.planUntil)||0,left:planLeft(me,now),active:planActive(me,now),dayRate:settings.dayRate};
  // Ratings a driver has received, newest first, for the trust card on their tab.
  state.rating={average:(me&&me.rating)||0,count:(me&&me.ratingCount)||0};
  if(driver){
    const reviews=await repo.list("rating",{q:aid},30);
    state.reviews=reviews.map(r=>({stars:r.body.stars,comment:r.body.comment,from:r.body.from,to:r.body.to,time:r.t}));
    // Earnings come with the dashboard so the screen opens instantly instead of
    // showing a spinner after the driver taps it.
    state.earnings=earnings(me,assigned.map(r=>r.body),now);
  }
  return state;
}
async function offersFor(repo,actor,id){
  const trip=value(await repo.get("trip",id));
  // The passenger owns the choice, but the operator has to be able to answer
  // "who bid on this and why did it go to that driver" - that is the whole
  // point of an operator account.
  requireThat(trip.passenger===actor.id||actor.admin,"Yeh aapki booking nahin hai.",403);
  const offers=await repo.list("offer",{p:id},100);
  // The rating on an offer is a snapshot from when it was sent. A driver rated
  // after that would still look unrated, so read the live profile instead: the
  // passenger judging this offer needs today's number, not a stale one.
  const rows=[];
  for(const r of offers){
    const live=(await repo.get("profile",r.body.driver))?.body||{};
    // photo and carPhoto are booleans, not images: the offer list is rendered
    // many times over, and pulling five photos per card would make the
    // passenger wait. The picture is fetched once, when the card is drawn.
    rows.push({...r.body,rating:live.rating||0,ratingCount:live.ratingCount||0,
      name:live.name||"",car:live.car||"",plate:live.plate||"",
      photo:!!(live.docs&&live.docs.driverPhoto&&live.docs.driverPhoto.data),
      carPhoto:!!(live.docs&&live.docs.vehiclePhoto&&live.docs.vehiclePhoto.data)});
  }
  return rows.sort((a,b)=>a.fare-b.fare);
}

export {
  CITIES, SLOT, HOUR, DAY, RUPEE, DEFAULT_SETTINGS, LEGACY_MAKLI, PilotError, Race, settingsOf, cityName, tripCities, requireThat, label, money, moneyFee, phoneNumber, normaliseQr, item, profileEntry, walletEntry, tripEntry, emptyWallet, payModeOf, planActive, planLeft, feeFor, openNow, cleanTrip, dashboard, change, offersFor, earnings, earningsReport, receiptBody, receiptEntry, receiptFor, driverStateOf, isSuspended, licenceValid, requireLicence, driverDoc, driverPublic, digitsOnly, readExpiry
};
