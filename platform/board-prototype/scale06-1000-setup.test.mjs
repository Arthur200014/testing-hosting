import test from 'node:test';
import assert from 'node:assert/strict';
import {createStudentLane,prepareScale1000} from './scale06-1000-setup.mjs';
import {createFailureEvidence} from './scale06-failure-evidence.mjs';
import {createScale06Session,prepareScale06Room,settleAll} from './scale06-session.mjs';

function fixture(){
  const rooms=Array.from({length:250},(_,index)=>({index,workspace:index<125?0:1,
    kind:index%125?'protocol':'browser',members:Array.from({length:4},(_,i)=>
      index%125||i?{role:'student',id:String(index*4+i)}:{role:'teacher',subject:'teacher'+index})}));
  return {rooms,participants:rooms.flatMap(r=>r.members)};
}

// Deterministic scheduler only: no HTTP, actual secrets, deployment or load.
// Advance both clocks after the current turn (including all async continuations).
async function simulate(work){
  let at=0,tasks=[],done=false,result,error;
  const wait=ms=>ms<=0?Promise.resolve():new Promise(resolve=>tasks.push({when:at+ms,resolve}));
  work({stamp:()=>at,utc:()=>1798000000000+at,wait}).then(v=>{done=true;result=v;},e=>{done=true;error=e;});
  while(!done){
    await new Promise(resolve=>setImmediate(resolve));
    if(done)break;
    assert.ok(tasks.length,'no pending timers');
    at=Math.min(...tasks.map(t=>t.when));
    const due=tasks.filter(t=>t.when===at);tasks=tasks.filter(t=>t.when!==at);
    for(const t of due)t.resolve();
  }
  if(error)throw error;
  return result;
}

// Run 49039898262: setup 845165, 500 negative checks 29958, build + sample
// 15935 ms. The two provisioning gaps split the residual evenly. Fixed model
// inputs in ms: 61/auth or permit, 232/open, 80/replay, 2400/control room,
// 3300/active work. NOT actual request timings or a capacity result.
const scenario=(old,{extraJoin=0,work=3300,control=2400}={})=>simulate(async({stamp,utc,wait})=>{
  const {rooms,participants}=fixture(),students=participants.filter(p=>p.role==='student');
  let section='setup',denied=0,opening=0,opened=0,posting=0,last=-Infinity,first=null;
  const lane=createStudentLane({stamp,wait,phase:()=>section});
  const phase=async(name,fn)=>{section=name;await fn();};
  async function login(p,signal){
    await lane.enqueue(async()=>{
      assert.equal(++posting,1);assert.ok(stamp()-last>=800);last=stamp();
      await wait(61);p.subject=p.id;p.at=stamp();first??=p.at;
      p.exp=Math.floor((utc()+900000)/1000)*1000;posting--;
    },signal);
  }
  async function token(p,minimum){
    if(!(p.exp>utc()+minimum))await login(p);
    return {token:'opaque',subject:p.subject,expiresAt:p.exp};
  }
  for(const p of students)p.session=createScale06Session({
    now:utc,acquireIdentity:m=>token(p,m),
    issuePermit:async a=>{await wait(61);return {token:'permit',keyVersion:1,sceneKey:'key',
      board:'board',workspace:'workspace',role:'editor',expiresAt:Math.floor(Math.min(a.expiresAt,utc()+120000)/1000)};},
    openTransport:async()=>{await wait(232);const l={connected:true,close(){},async request(){await wait(80);}};
      return {links:{durable:l,reader:l,writer:l}};}
  });
  async function checkRoom(r){
    assert.equal(opened,0);assert.equal(r.index,denied/2);
    const p=r.members.find(p=>p.role==='student');assert.equal(p.subject,p.id);
    for(const duration of [60,r.index<42?59:60]){await token(p,30000);await wait(duration);denied++;}
  }
  // Account for browser calls to the very same identity provider. Scene
  // deadlines (not a browser emulation): a 120s grant, limited by parent JWT,
  // renews up to 15s early; read the parent with the unchanged 30s minimum.
  let stop=false,late=0;
  async function browserReads(p){
    while(!stop){
      const expiry=Math.floor(Math.min(p.exp,utc()+120000)/1000)*1000;
      const lead=Math.min(15000,Math.max(1000,(expiry-utc())/3));
      await wait(Math.ceil(expiry-utc()-lead));
      if(stop)return;
      await token(p,30000);
      if(utc()>=expiry)late++;
    }
  }
  async function joinRoom(r){
    assert.equal(denied,500);assert.equal(++opening,1);assert.equal(r.index,opened);
    assert.ok(r.members.every(p=>p.subject));
    if(r.kind==='protocol'){
      await settleAll(r.members.map(p=>p.session.connect()));
      await settleAll(r.members.map(p=>p.session.request('replay',{})));await wait(extraJoin);
    }else{
      for(const p of r.members.slice(1)){await token(p,30000);void browserReads(p);}
      await wait(control);
    }
    opening--;opened++;
  }
  if(old){
    // Equivalent to the original 800 ms loginTail for these exact integer ticks.
    for(const side of [0,1]){
      for(const p of students.slice(side*499,(side+1)*499))await login(p);
      await wait(24121+side);
    }
    assert.equal(stamp(),845165);
    for(const r of rooms)await checkRoom(r);
    assert.equal(stamp(),875123);
    await wait(13295);for(const r of rooms)await joinRoom(r);
  }else{
    await wait(48243+13295); // provisioning and build complete before the first pupil
    await prepareScale1000({rooms,participants,phase,login,checkRoom,denied:()=>denied,joinRoom,verifyJoined:()=>assert.equal(opened,250)});
  }
  assert.equal(opened,250);assert.equal(new Set(participants.map(p=>p.subject)).size,1000);
  assert.equal(posting,0);assert.equal(opening,0);
  await wait(2640);section='draw';
  const start=stamp(),windows=[];
  let rounds=0;
  while(stamp()-start<180000||rounds<8){
    if(stamp()-start>=240000)break;
    const began=stamp();rounds++;
    if(rounds===1||rounds===8)windows.push({round:rounds,firstReceiptAgeMs:stamp()-first,
      oldestReceiptAgeMs:stamp()-Math.min(...students.map(p=>p.at)),minRemainingMs:Math.min(...students.map(p=>p.exp))-utc()});
    // Real session and 65s lease paths. Constant work replaces browser rendering
    // and ink payloads; those checks belong to the unchanged real runner.
    await settleAll(rooms.map(async r=>{
      if(r.kind==='browser'){await wait(3200);return;}
      const sessions=r.members.map(p=>p.session);
      if(r.index%2===rounds%2){await prepareScale06Room(sessions);await wait(work);}
      else await settleAll(sessions.map(s=>s.request('preview:wait',{})));
      await settleAll(sessions.map(s=>s.request('replay',{})));
    }));
    if(rounds%3===0)await wait(2640);
    await wait(Math.max(0,10000-(stamp()-began)));
  }
  stop=true;await lane.close();lane.verify();return {late,rounds,elapsed:stamp()-start,windows,draw:lane.snapshot().draw};
});

test('same admission budget, same headrooms: isolate setup-induced identity queues',async t=>{
  const before=await scenario(true),after=await scenario(false);
  t.diagnostic(JSON.stringify({before,after}));
  assert.ok(before.rounds<8&&before.elapsed>240000);
  assert.ok(after.rounds>=8&&after.elapsed>=180000&&after.elapsed<=240000);
  assert.ok(after.draw.maxQueueMs<before.draw.maxQueueMs&&after.draw.peakWaiting<before.draw.peakWaiting);
  assert.equal(after.draw.maxRequestMs,before.draw.maxRequestMs);
  assert.ok(after.draw.succeeded>0); // demand renewals still happen in draw
  assert.equal(after.late,0);
  assert.ok(after.windows[0].minRemainingMs>80000);
  assert.ok(after.windows[1].firstReceiptAgeMs>820000&&after.windows[1].oldestReceiptAgeMs<after.windows[1].firstReceiptAgeMs);
  // A stale candidate at round entry is NOT an admitted lease. The real
  // prepareScale06Room and issue flow above still applies its 65s / 80s checks.
  assert.ok(after.windows[1].minRemainingMs<80000);
  const adverse=await scenario(false,{extraJoin:480,work:8000,control:12000});
  t.diagnostic(JSON.stringify({adverse}));
  assert.ok(adverse.elapsed>240000&&adverse.late>0); // no extrapolated PASS from the model
});

test('late/early timers, failures and cancellation cannot compress slots or retry',async()=>{
  let at=0,early=true,posts=0;
  const lane=createStudentLane({stamp:()=>at,phase:()=>'test',wait:async ms=>{at+=ms+(early?-1:15);early=false;}});
  const dispatch=async()=>{posts++;await Promise.resolve();at+=52;};
  await lane.enqueue(dispatch);
  await lane.enqueue(async()=>{assert.equal(at,815);posts++;await Promise.resolve();at+=1350;});
  const c=new AbortController();c.abort();
  await assert.rejects(lane.enqueue(dispatch,c.signal),{name:'AbortError'});
  await assert.rejects(lane.enqueue(async()=>{posts++;throw Error('rejected');}),/rejected/);
  await assert.rejects(lane.enqueue(dispatch),/rejected/);
  await lane.close();assert.throws(()=>lane.verify(),/failure/);
  assert.equal(posts,3);
  assert.deepEqual(lane.snapshot().test,{queued:5,peakWaiting:1,dispatched:3,succeeded:2,failed:1,cancelled:2,maxQueueMs:763,maxRequestMs:1350});
});

test('stop on missing denial, duplicate, early or final failure; always drain opening',async()=>{
  for(const fault of ['denied','duplicate','login','opening','last','contexts']){
    const {rooms,participants}=fixture();let opened=0,denied=0,pending=0,admitted=0;
    const login=async(p,signal)=>{
      signal?.throwIfAborted();admitted++;
      if(fault==='login'&&admitted===760)throw Error('login');
      p.subject=fault==='duplicate'&&admitted===2?'1':p.id;
    };
    const checkRoom=async()=>{denied+=2;};
    const joinRoom=async r=>{
      pending++;try{
        await Promise.resolve();
        if(fault==='opening'&&r.index===0||fault==='last'&&r.index===249)throw Error(fault);
        opened++;
      }finally{pending--;}
    };
    await assert.rejects(prepareScale1000({rooms,participants,login,checkRoom,denied:()=>denied-(fault==='denied'?1:0),
      joinRoom,verifyJoined:()=>{if(fault==='contexts')throw Error('contexts');},phase:(_,fn)=>fn()}),fault==='denied'?/499 !== 500/:new RegExp(fault));
    assert.equal(pending,0);
    if(['denied','duplicate','opening'].includes(fault))assert.equal(opened,0);
    if(fault==='opening')assert.ok(admitted<998);
    if(fault==='last')assert.equal(opened,249);
  }
});

test('new setup failure stages remain identifiable without leaking arbitrary labels',()=>{
  const evidence=createFailureEvidence();
  const labels=['create 250 distinct four-person rooms and both rosters','authenticate remaining pupils except final seat in each room'];
  for(const phase of [...labels,'untrusted'])evidence.recordHttp({context:{phase},source:'protocol-http',route:'student-sessions',stage:'response-status',status:429,kind:'unexpected-status'});
  assert.deepEqual(evidence.snapshot().http.records.map(x=>x.phase),[...labels,'unknown']);
});

test('closing drains a posted call and cancels queued work without dispatch',async()=>{
  let release,posts=0;
  const lane=createStudentLane({stamp:()=>1,phase:()=>'exit',wait:async()=>assert.fail()});
  const first=lane.enqueue(()=>new Promise(resolve=>{posts++;release=resolve;}));
  await Promise.resolve();
  const next=lane.enqueue(()=>posts++);
  const closing=lane.close();release();
  await Promise.all([first,assert.rejects(next,/closed/),closing]);
  assert.equal(posts,1);assert.throws(()=>lane.verify());
});
