// The in-app half of notifications.
//
// The server sends a push for each event, but a phone whose notification
// permission was never granted gets nothing. So the page derives the same
// events from the diff between two dashboard reads and shows them in a strip.
// These cases pin down what that strip may say - and, just as importantly, the
// five things it must stay silent about.
import fs from 'fs';
import { fileURLToPath } from 'node:url';
const html=fs.readFileSync(new URL('../app/src/main/assets/start.html', import.meta.url).pathname,'utf8');
const all=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');
const js=all.slice(0,all.indexOf('class DeviceRecords'));
// minimal stubs for the few globals noticed() touches
const prelude=`
let pendingNotice=null;
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rs=p=>"Rs "+Math.round(Number(p||0)/100);
`;
const block=all.slice(all.indexOf('function noticed('),all.indexOf('async function reload('));
new Function(prelude+block+';globalThis.__n=noticed;globalThis.__p=()=>pendingNotice;globalThis.__c=()=>pendingNotice=null;')();

let pass=0,fail=0;
const ok=(c,m)=>{c?(pass++,console.log('  ✅ '+m)):(fail++,console.log('  ❌ '+m));};
const run=(before,after)=>{ __c(); __n(before,after); return __p()||[]; };
const me={id:'p1'};

console.log('=== 1. offer arrives on an open booking ===');
let r=run({me,my:[{id:'t1',status:'open',offers:0,from:'Karachi',to:'Thatta'}]},
          {me,my:[{id:'t1',status:'open',offers:1,from:'Karachi',to:'Thatta'}]});
ok(r.length===1,'one line');
ok(/Naya offer/.test(r[0].text),'says a new offer arrived: '+r[0].text);

console.log('\n=== 2. two offers at once ===');
r=run({me,my:[{id:'t1',status:'open',offers:1}]},{me,my:[{id:'t1',status:'open',offers:3}]});
ok(/2 naye offer/.test(r[0].text),'counts both: '+r[0].text);

console.log('\n=== 3. driver chosen ===');
r=run({me,my:[{id:'t1',status:'open',offers:2,from:'K',to:'T'}]},
      {me,my:[{id:'t1',status:'booked',offers:2,from:'K',to:'T',pickup:'Numaish',counterparty:{name:'Bilal'}}]});
ok(r.length===1,'one line');
ok(/Bilal/.test(r[0].text),'names the driver: '+r[0].text);
ok(/Numaish/.test(r[0].text),'names the pickup: '+r[0].text);

console.log('\n=== 4. ride starts ===');
r=run({me,my:[{id:'t1',status:'booked',from:'K',to:'T'}]},{me,my:[{id:'t1',status:'underway',from:'K',to:'T'}]});
ok(/shuru/.test(r[0].text),'says started: '+r[0].text);

console.log('\n=== 5. ride finishes ===');
r=run({me,my:[{id:'t1',status:'underway',fare:150000}]},{me,my:[{id:'t1',status:'completed',fare:150000}]});
ok(/mukammal/.test(r[0].text),'says finished: '+r[0].text);
ok(/1500/.test(r[0].text),'carries the fare: '+r[0].text);

console.log('\n=== 6. cancelled ===');
r=run({me,my:[{id:'t1',status:'booked',from:'K',to:'T'}]},{me,my:[{id:'t1',status:'cancelled',from:'K',to:'T'}]});
ok(/cancel/.test(r[0].text),'says cancelled: '+r[0].text);

console.log('\n=== 7. a brand new booking is not news to its owner ===');
r=run({me,my:[]},{me,my:[{id:'t9',status:'open',offers:0,from:'K',to:'T'}]});
ok(r.length===0,'no line for it');

console.log('\n=== 8. a driver learns their offer won ===');
r=run({me,assigned:[]},{me,assigned:[{id:'t5',status:'booked',from:'K',to:'T'}]});
ok(r.length===1,'one line');
ok(/qabool/.test(r[0].text),'says accepted: '+r[0].text);

console.log('\n=== 9. nothing changed, nothing shown ===');
r=run({me,my:[{id:'t1',status:'open',offers:1}]},{me,my:[{id:'t1',status:'open',offers:1}]});
ok(r.length===0,'silent');

console.log('\n=== 10. at most three lines ===');
r=run({me,my:[{id:'a',status:'booked'},{id:'b',status:'booked'},{id:'c',status:'booked'},{id:'d',status:'booked'}]},
      {me,my:[{id:'a',status:'underway'},{id:'b',status:'underway'},{id:'c',status:'underway'},{id:'d',status:'underway'}]});
ok(r.length<=3,'capped at three (got '+r.length+')');

console.log('\n=== 11. no state at all is safe ===');
ok(run(null,null).length===0,'null before');
ok(run({me},null).length===0,'null after');
ok(run({me:null},{me:null}).length===0,'no user');

console.log('\n=== RESULT ===');
console.log(pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
