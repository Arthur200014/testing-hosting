// Timetable for ONE fresh 40-person synthetic fixture, not a stand or an
// authorization to run one. No network, credentials, permit or role changes.
// The owner supplies a job-relative monotonic ms clock (including bootstrap).
// All identities share the ordinary 5/60 window. No retry or implicit login.
import {BURST_LEASE_MS,PERMIT_HEADROOM_MS,SESSION_WAIT_MS} from './scale06-session.mjs';

const STEP=12250, WINDOW=60000, TTL=600000;
const HEADROOM=BURST_LEASE_MS+PERMIT_HEADROOM_MS;
const JOIN=30000, DRAW=240000, RETURN=45000, DRAIN=15000;
const SOFT_STOP=930000, JOB=1080000;
const ms=x=>Number.isSafeInteger(x)&&x>=0;
const check=(x,code)=>{if(!x)throw Error(code);};
// HTTP times are NOT forecast from the server timestamps. The last response
// is an upper bound on admission; the next send is a lower bound. Keep the
// constraint across enrollment -> renewal, not a new bucket at the barrier.
function due(events){
  const last=events.at(-1);
  return Math.max(last.sent+STEP,last.ready,
    events.length>=5?events.at(-5).ready+WINDOW+1:0);
}
// The last round starts no earlier than 180s. Keep at least another 20s
// for completing it; never take time from join, recovery, drain or teardown.
// 929999ms is the last admissible work tick, not an extended deadline.
export function fortyDrawBudget(start){
  if(!ms(start))return 0;
  const draw=Math.min(DRAW,SOFT_STOP-1-start-JOIN-RETURN-DRAIN);
  return draw>=200000?draw:0;
}
function profileShape(profile){
  check(profile==='pairs'||profile==='groups','PROFILE');
  const rooms=profile==='pairs'?20:10;
  return {rooms,pupils:40/rooms-1,browserRooms:8*rooms/40};
}
function project(history,start,count,end,lag){
  const events=[...history],renewals=[];
  for(let i=0;i<count;i++){
    const sent=Math.max(start,due(events))+lag,ready=sent+lag;
    // Keep the entire old credential valid through handoff, including the
    // existing 65+15s protocol headroom. New validity is checked on receipt.
    if(ready+HEADROOM>=history[i].jwtUntilLower||ready>end)return null;
    renewals.push({slot:i,role:history[i].role,latestSend:sent,latestReady:ready});
    events.push({sent,ready});
  }
  return renewals;
}
export function planFortyWindow({profile,trace,start}){
  const shape=profileShape(profile);
  const drawBudgetMs=fortyDrawBudget(start);
  check(drawBudgetMs>0,'JOB_BUDGET');
  check(Array.isArray(trace)&&trace.length===40,'FIRST_FORTY');
  const events=[];
  for(const [i,t] of trace.entries()){
    check(t?.slot===i&&t.role===(i<shape.rooms?'teacher':'student')&&t.status===200&&
      t.serverMatched===true&&ms(t.sent)&&ms(t.ready)&&t.sent<=t.ready&&t.ready<=start&&
      ms(t.jwtUntilLower)&&t.jwtUntilLower<=t.sent+TTL&&t.jwtUntilLower>start+HEADROOM,
      'FIRST_RECEIPT');
    check(!i||t.sent>=due(events),'FIRST_PACING');
    check(!i||t.jwtUntilLower>events.at(-1).jwtUntilLower,'EXPIRY_ORDER');
    events.push(t);
  }
  const joinBy=start+JOIN,finishBy=joinBy+drawBudgetMs+RETURN,exitBy=finishBy+DRAIN;
  const count=events.filter(t=>t.jwtUntilLower<=finishBy+HEADROOM).length;
  // Derive a common reservation in whole seconds (same granularity as exp).
  // This is a conservative job envelope, NOT a new SLA or a service timeout.
  // Simulate each dispatch lag and reply together, including all 5 predecessors.
  let slots=null,reserve=0;
  for(let lag=SESSION_WAIT_MS;lag>=1000;lag-=1000){
    slots=project(events,start,count,finishBy,lag);
    if(slots){reserve=lag;break;}
  }
  check(slots&&events.every(t=>t.ready-t.sent<=reserve),'NO_BOUNDED_HANDOFF');
  return {profile,...shape,start,drawBudgetMs,joinBy,finishBy,exitBy,cleanupReservedMs:JOB-SOFT_STOP,
    reserveMs:reserve,renewals:slots,load:'NOT_RUN'};
}

// Standalone scheduler, no access tokens. "now" must share the receipt epoch.
// Call only after all roster/identity readbacks; await the external signal for
// cancellation. Owner must clean up in finally even if this guard aborts.
// Arm returns a cancellation function, injectable for deterministic testing.
function timer(fn,delay){const id=setTimeout(fn,delay);return ()=>clearTimeout(id);}
export function createFortyWindow({profile,trace,rooms,now,signal,arm=timer}){
  const start=now(),plan=planFortyWindow({profile,trace,start});
  check(!signal.aborted&&Array.isArray(rooms)&&rooms.length===plan.rooms,'ROSTER');
  const ids=new Set(),actors=[],roomOf=[],workspaces=[],lessons=[];
  const unique=id=>{
    check(typeof id==='string'&&id.length>0&&!ids.has(id),'REUSED_ID');
    ids.add(id);return id;
  };
  // Each room is an independently read-back lesson. One participating owner
  // per workspace. Do not count a student-only room or a group subset as a pair.
  for(const [i,r] of rooms.entries()){
    workspaces.push(unique(r.workspace));lessons.push(unique(r.lesson));
    check(r.teacherSlot===i&&r.students?.length===plan.pupils&&
      (profile==='pairs'?r.groupClassId===null:r.individualClassId===null),'LESSON_SHAPE');
    unique(profile==='pairs'?r.individualClassId:r.groupClassId);
    actors[i]=unique(r.teacher);roomOf[i]=i;
    for(const p of r.students){
      check(Number.isInteger(p.slot)&&p.slot>=plan.rooms&&p.slot<40&&actors[p.slot]===undefined,'PUPIL_SLOT');
      actors[p.slot]=unique(p.subject);roomOf[p.slot]=i;
    }
  }
  const events=trace.map(t=>({...t})),expiry=events.map(t=>t.jwtUntilLower);
  const controller=new AbortController();
  let time=start,phase='join',deadline=plan.joinBy,cursor=0,pending=null,cancel=()=>{};
  let drawAt=null,reason=null;
  const external=()=>stop('ABORTED');
  function stop(code){
    if(reason||phase==='closed')return;
    reason=code;cancel();signal.removeEventListener('abort',external);
    controller.abort(Error(code));
  }
  function require(x,code){
    if(!x)stop(code);
    if(reason||phase==='closed')throw Error(reason??'CLOSED');
  }
  function next(){return phase==='exit'?null:plan.renewals[cursor];}
  function lastTime(){
    return Math.min(deadline,pending?.deadline??next()?.latestSend??Infinity);
  }
  function tick(){
    const t=now();
    require(ms(t)&&t>=time,'CLOCK');
    time=t;
    require(time<=lastTime(),'DEADLINE');
    require(phase==='exit'||expiry.every(x=>x>time+HEADROOM),'EXPIRED');
    return t;
  }
  function watch(){
    cancel();
    const t=tick();
    cancel=arm(()=>{if(!reason&&phase!=='closed')try{watch();}catch{stop('WATCHDOG');}},lastTime()-t+1);
  }
  function dispatch(){
    const at=tick(),slot=next();
    require(slot&&!pending&&at>=due(events),'EARLY_OR_EXTRA');
    pending={...slot,sent:at,deadline:Math.min(slot.latestReady,at+SESSION_WAIT_MS)};
    watch();
    return {slot:slot.slot,role:slot.role,sent:at,deadline:pending.deadline};
  }
  function accept(receipt){
    const t=tick(),i=cursor;
    require(pending&&receipt?.slot===i&&receipt.role===pending.role&&receipt.subject===actors[i]&&
      receipt.workspace===workspaces[roomOf[i]]&&
      receipt.status===200&&ms(receipt.sent)&&receipt.sent>=pending.sent&&
      receipt.sent<=pending.latestSend&&ms(receipt.ready)&&
      receipt.ready>=receipt.sent&&receipt.ready<=t&&ms(receipt.jwtUntilLower)&&
      receipt.jwtUntilLower<=receipt.sent+TTL&&receipt.jwtUntilLower>plan.finishBy+HEADROOM,
      'HANDOFF_FAILED');
    // Include completion of local validation in both the quota and old expiry.
    events.push({sent:receipt.sent,ready:t});expiry[i]=receipt.jwtUntilLower;
    cursor++;pending=null;watch();
  }
  function startDrawing(connected){
    drawAt=tick();
    require(phase==='join'&&Array.isArray(connected)&&connected.length===40,'JOIN_BARRIER');
    for(let i=0;i<40;i++){
      const c=connected[i];
      require(c?.slot===i&&c.subject===actors[i]&&c.room===roomOf[i]&&c.online===true&&
        c.workspace===workspaces[roomOf[i]]&&c.lesson===lessons[roomOf[i]]&&
        c.role==='editor'&&c.browser===(roomOf[i]<plan.browserRooms)&&
        ms(c.permitUntilLower)&&Math.min(c.permitUntilLower,expiry[i])-drawAt>=BURST_LEASE_MS&&
        c.permitUntilLower<=drawAt+120000,'JOIN_BARRIER');
    }
    // A prior dispatch has an independent deadline even while the phase runs.
    phase='draw';deadline=drawAt+plan.drawBudgetMs;watch();
    return drawAt;
  }
  function beginRound(index){
    const t=tick();
    require(phase==='draw'&&t<deadline&&Number.isInteger(index)&&index>0&&index<=25,'DRAW_BARRIER');
    return t;
  }
  function startRecovery({rounds,allWrote,mixed,visibleBeforeRelease}={}){
    const t=tick();
    require(phase==='draw'&&t-drawAt>=180000&&Number.isInteger(rounds)&&rounds>=8&&
      allWrote===true&&mixed===true&&visibleBeforeRelease===true,'DRAW_BARRIER');
    phase='recovery';deadline=t+RETURN;watch();return t;
  }
  function startExit(recovered){
    const t=tick();
    require(phase==='recovery'&&!pending&&Array.isArray(recovered)&&recovered.length===plan.rooms&&
      Array.from({length:plan.rooms},(_,i)=>recovered[i]).every((r,i)=>
        r?.room===i&&r.rejoined===true&&r.writeWhileAway===true&&r.exactReplay===true),'RECOVERY_BARRIER');
    // Early completion can leave unused future reservations. No unnecessary
    // renewal after the last operation requiring an identity.
    phase='exit';deadline=t+DRAIN;watch();return t;
  }
  function closed({liveSockets,liveContexts,serverMatched}={}){
    tick();
    require(phase==='exit'&&liveSockets===0&&liveContexts===0&&serverMatched===events.length,'DRAIN');
    cancel();signal.removeEventListener('abort',external);phase='closed';
    return {scheduler:'DRAINED',renewals:cursor,load:'NOT_RUN',fixtureCleanup:'UNVERIFIED'};
  }
  function nextIssue(){
    const t=tick(),slot=next();
    if(!slot||pending)return null;
    return {...slot,notBefore:Math.max(t,due(events))};
  }
  signal.addEventListener('abort',external,{once:true});watch();
  return Object.freeze({signal:controller.signal,admittedAt:start,drawBudgetMs:plan.drawBudgetMs,
    nextIssue,dispatch,accept,startDrawing,beginRound,
    startRecovery,startExit,closed,fail:()=>stop('OWNER_FAILED')});
}
