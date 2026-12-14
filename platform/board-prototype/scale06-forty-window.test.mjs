// Offline only. Original UTC labels/subjects not needed. Groups below are a
// synthetic clock replay with 10+30 roles, NOT an observation of that profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import {planFortyWindow,createFortyWindow,fortyDrawBudget} from './scale06-forty-window.mjs';

// Job 49087624521/150996686076 (6850f18): sent, ready, JWT lower expiry,
// milliseconds since first step. Only the FIRST 40 sessions were measured.
const first=[
  [108042,108461,707042],  [120314,120360,719314],  [132582,132628,732582],  [144850,144895,744850],
  [157120,157165,756120],  [169389,169433,768389],  [181659,181702,781659],  [193931,193974,793931],
  [206199,206241,805199],  [218468,218510,817468],  [230737,230779,830737],  [243006,243047,843006],
  [255274,255319,854274],  [267544,267586,867544],  [279815,279859,879815],  [292081,292124,892081],
  [304350,304404,903350],  [316619,316660,916619],  [328888,328930,928888],  [341154,341195,940154],
  [353423,353438,952423],  [365693,365698,965693],  [377963,377970,977963],  [390234,390248,989234],
  [402504,402508,1001504],  [414774,414779,1014774],  [427045,427049,1027045],  [439313,439318,1038313],
  [451583,451587,1051583],  [463854,463858,1063854],  [476125,476129,1076125],  [488395,488399,1087395],
  [500662,500666,1100662],  [512931,512935,1112931],  [525201,525204,1124201],  [537470,537474,1136470],
  [549739,549743,1149739],  [562008,562012,1162008],  [574277,574281,1173277],  [586547,586551,1185547]
];
const start=586662;
function profileData(profile='pairs'){
  const count=profile==='pairs'?20:10,n=40/count-1;
  const trace=first.map(([sent,ready,jwtUntilLower],slot)=>({
    sent,ready,jwtUntilLower,slot,status:200,serverMatched:true,role:slot<count?'teacher':'student'}));
  const rooms=Array.from({length:count},(_,i)=>({
    workspace:'w'+i,lesson:'l'+i,teacherSlot:i,teacher:'a'+i,
    groupClassId:n===3?'g'+i:null,individualClassId:n===1?'p'+i:null,
    students:Array.from({length:n},(_,j)=>({slot:count+n*i+j,subject:'a'+(count+n*i+j)}))
  }));
  return {profile,trace,rooms,start};
}
function simulation(data=profileData()){
  const source=new AbortController(),plan=planFortyWindow(data);
  let t=data.start,alarm=null,accepted=0;
  const arm=(fn,delay)=>{alarm={fn,due:t+delay};return ()=>{alarm=null;};};
  const go=to=>{t=to;if(alarm&&t>=alarm.due)alarm.fn();};
  const w=createFortyWindow({...data,now:()=>t,signal:source.signal,arm});
  const connected=()=>data.trace.map(({slot})=>{
    const room=slot<plan.rooms?slot:Math.floor((slot-plan.rooms)/plan.pupils);
    return {slot,subject:'a'+slot,room,workspace:'w'+room,lesson:'l'+room,browser:room<plan.browserRooms,online:true,
      role:'editor',permitUntilLower:t+90000};
  });
  const reply=(a,changes={})=>{
    w.accept({...a,subject:'a'+a.slot,workspace:connected()[a.slot].workspace,
      ready:t,status:200,jwtUntilLower:a.sent+599000,...changes});
    accepted++;
  };
  function until(to,latest=false){
    for(let n=w.nextIssue();n;n=w.nextIssue()){
      const when=latest?n.latestSend:n.notBefore,ready=latest?n.latestReady:when+100;
      if(ready>to)break;
      go(when);const a=w.dispatch();go(ready);reply(a);
    }
    go(to);
  }
  const recovered=()=>data.rooms.map((_,room)=>({room,rejoined:true,writeWhileAway:true,exactReplay:true}));
  return {source,plan,w,connected,go,reply,until,recovered,count:()=>accepted,
    drained:()=>w.closed({liveSockets:0,liveContexts:0,serverMatched:40+accepted})};
}
const drawn={rounds:8,allWrote:true,mixed:true,visibleBeforeRelease:true};

test('only the uncovered prefix is renewed; no independent quota at handoff',()=>{
  const data=profileData(),p=planFortyWindow(data);
  assert.equal(p.renewals.length,23);assert.equal(p.reserveMs,1000);
  assert.equal(p.renewals[0].latestSend,599797);assert.equal(p.renewals.at(-1).latestReady,892297);
  assert.equal(Math.min(...p.renewals.map(t=>first[t.slot][2]-t.latestReady-80000)),5666);
  assert.equal(p.finishBy,901662);assert.equal(p.exitBy,916662);assert.equal(p.cleanupReservedMs,150000);
  assert.ok(first[22][2]<=p.finishBy+80000&&first[23][2]>p.finishBy+80000);
  assert.equal(p.load,'NOT_RUN');
  // A different actual start may require 24, never blindly use 23.
  assert.equal(planFortyWindow({...data,start:599999}).renewals.length,24);
  assert.equal(planFortyWindow({...data,start:600000}).drawBudgetMs,239999);
  assert.throws(()=>planFortyWindow({...data,start:640000}),/JOB_BUDGET/);
  const boundary=data.trace[23].jwtUntilLower-315000-80000;
  assert.equal(planFortyWindow({...data,start:boundary-1}).renewals.length,23);
  assert.equal(planFortyWindow({...data,start:boundary}).renewals.length,24);
  data.trace[23].jwtUntilLower=p.finishBy+80000;
  assert.throws(()=>planFortyWindow(data),/NO_BOUNDED_HANDOFF/);
});

for(const mode of ['pairs','groups'])test(mode+': slowest reserved path, 40 connected, 240s, recovery and drain',()=>{
  const s=simulation(profileData(mode)),{plan,w}=s;
  s.until(plan.joinBy,true);
  const c=s.connected();
  assert.equal(c.filter(x=>x.browser).length,8);
  assert.equal(plan.rooms,mode==='pairs'?20:10);
  w.startDrawing(c);
  s.until(plan.joinBy+240000,true);w.startRecovery(drawn);
  s.until(plan.finishBy,true);assert.equal(s.count(),23);
  w.startExit(s.recovered());s.go(plan.exitBy);
  assert.deepEqual(s.drained(),{scheduler:'DRAINED',renewals:23,load:'NOT_RUN',fixtureCleanup:'UNVERIFIED'});
  assert.throws(()=>w.dispatch(),/CLOSED/);
});

test('early end after 180s avoids unnecessary future turns',()=>{
  const s=simulation();
  s.w.startDrawing(s.connected());
  s.until(start+180000);s.w.startRecovery(drawn);
  s.until(start+183000);s.w.startExit(s.recovered());
  assert.equal(s.w.nextIssue(),null);
  const {renewals}=s.drained();assert.ok(renewals>0&&renewals<23);
});
test('refuse before any board when the initial trace, handoff or roster is unsafe',()=>{
  for(const change of [
    d=>d.trace.pop(),d=>d.trace[25].slot=24,d=>d.trace[9].role='student',
    d=>d.trace[0].serverMatched=false,d=>d.trace[2].status=429,
    d=>d.trace[0].ready+=1000,d=>d.trace[0].jwtUntilLower=start+80000,
    d=>d.trace[0].jwtUntilLower=630000,d=>d.trace[20].sent-=50,
    d=>d.trace[22].jwtUntilLower=d.trace[21].jwtUntilLower,
    d=>d.rooms[0].groupClassId='not-a-pair',d=>d.rooms[1].teacher=d.rooms[0].teacher,
    d=>d.rooms[0].students[0].slot=22,d=>d.rooms[1].workspace=d.rooms[0].workspace]){
    const data=profileData();change(data);assert.throws(()=>simulation(data));
  }
  const g=profileData('groups');g.rooms[0].students.pop();assert.throws(()=>simulation(g),/LESSON_SHAPE/);
});

test('last five cross the phase boundary: enforce the response bound, not only the cadence',()=>{
  // Artificially allow the prior five sends but stretch slot 35 just enough
  // to make the rolling rule stricter than the simple step.
  const data=profileData();
  data.trace[35].ready=data.trace[35].sent+1500;
  assert.throws(()=>simulation(data),/NO_BOUNDED_HANDOFF/);
  const s=simulation(),t=s.w.nextIssue().notBefore;
  assert.equal(t,598797);
  s.go(t-1);assert.throws(()=>s.w.dispatch(),/EARLY_OR_EXTRA/);assert.ok(s.w.signal.aborted);
});
test('rolling constraint uses the actual late receipt, not the earliest forecast',()=>{
  const s=simulation();
  for(let i=0;i<5;i++){
    const n=s.w.nextIssue();s.go(n.notBefore);
    const a=s.w.dispatch();s.go(a.sent+(i===0?1800:1));s.reply(a);
    if(i===1)s.w.startDrawing(s.connected());
  }
  assert.equal(s.w.nextIssue().notBefore,598797+1800+60001);
});
test('dispatch and response endpoints inclusive; 1ms late trips the independent watchdog',()=>{
  for(const send of [true,false]){
    const s=simulation(),n=s.w.nextIssue();
    s.go(n.latestSend);
    if(!send)s.w.dispatch();
    s.go((send?n.latestSend:n.latestReady)+1);
    assert.ok(s.w.signal.aborted);
    assert.throws(()=>s.w.startDrawing(s.connected()),/DEADLINE/);
  }
});
test('late, overlapping, unsuccessful or mismatched exchange is terminal, no retry',()=>{
  for(const bad of [{status:429},{role:'student'},{subject:'other'},{workspace:'w1'},{slot:1},{sent:0},{ready:0},
    {jwtUntilLower:601000},{jwtUntilLower:1300000}]){
    const s=simulation();s.go(s.w.nextIssue().notBefore);const a=s.w.dispatch();
    s.go(a.sent+50);assert.throws(()=>s.reply(a,bad),/HANDOFF_FAILED/);
    assert.throws(()=>s.w.dispatch(),/HANDOFF_FAILED/);
  }
  const s=simulation();s.go(s.w.nextIssue().notBefore);s.w.dispatch();
  assert.throws(()=>s.w.dispatch(),/EARLY_OR_EXTRA/);
});
test('no drawing before the full participant, subject, route and native lease barrier',()=>{
  for(const change of [c=>c.pop(),c=>c[0].subject='other',c=>c[1].room=4,c=>c[0].role='viewer',
    c=>c[1].online=false,c=>c[1].lesson='l2',c=>c[2].browser=false,c=>c[1].permitUntilLower=start+64999]){
    const s=simulation(),c=s.connected();change(c);assert.throws(()=>s.w.startDrawing(c),/JOIN_BARRIER/);
    assert.ok(s.w.signal.aborted);
  }
});
test('aborts or owner failure stop further work; a reversing clock cannot resume',()=>{
  for(const op of [s=>s.source.abort(),s=>s.w.fail(),s=>s.go(start-1)]){
    const s=simulation();op(s);assert.throws(()=>s.w.nextIssue());assert.ok(s.w.signal.aborted);
  }
});
test('all stage ceilings are hard even if the driver stalls',()=>{
  for(let i=0;i<4;i++){
    const s=simulation();s.until(start+30000);
    if(i>=1){s.w.startDrawing(s.connected());s.until(start+270000);}
    if(i>=2){s.w.startRecovery(drawn);s.until(start+315000);}
    if(i>=3){s.w.startExit(s.recovered());s.go(start+330000);}
    assert.ok(!s.w.signal.aborted);
    s.go(start+[30000,270000,315000,330000][i]+1);
    assert.ok(s.w.signal.aborted);
  }
});
test('no undersized drawing, unrecovered room or unclosed socket',()=>{
  for(const failure of ['duration','rounds','preview','recovery','exit']){
    const s=simulation();s.w.startDrawing(s.connected());
    s.until(start+180000-(failure==='duration'?1:0));
    if(['duration','rounds','preview'].includes(failure)){
      assert.throws(()=>s.w.startRecovery({...drawn,rounds:failure==='rounds'?7:8,
        visibleBeforeRelease:failure!=='preview'}),/DRAW_BARRIER/);continue;
    }
    s.w.startRecovery(drawn);
    const recovered=s.recovered();
    if(failure==='recovery'){recovered[0].exactReplay=false;assert.throws(()=>s.w.startExit(recovered),/RECOVERY_BARRIER/);continue;}
    s.w.startExit(recovered);
    assert.throws(()=>s.w.closed({liveSockets:1,liveContexts:0,serverMatched:40+s.count()}),/DRAIN/);
  }
});

// Shift the measured enrollment intervals, not a claim that the late host
// actually issued sessions. The late job stopped at its 143008ms seed mark.
function shifted(admitted,profile='pairs',spread=0){
  const data=profileData(profile);
  data.start=admitted;
  for(const [i,t] of data.trace.entries()){
    const delta=admitted-start-(39-i)*spread;
    for(const k of ['sent','ready','jwtUntilLower'])t[k]+=delta;
  }
  return data;
}
for(const mode of ['pairs','groups'])test(mode+': keep every phase and full recovery at shifted start times',()=>{
  for(const [admitted,budget,turns] of [[590922,240000,23],[600000,239999,23],
    [620758,219241,21],[621628,218371,21],[622000,217999,21],[639999,200000,20]]){
    const data=shifted(admitted,mode),s=simulation(data),{plan,w}=s;
    assert.equal(w.admittedAt,admitted);assert.equal(w.drawBudgetMs,budget);
    assert.equal(plan.joinBy,admitted+30000);
    assert.equal(plan.finishBy,admitted+30000+budget+45000);
    assert.equal(plan.exitBy,plan.finishBy+15000);assert.ok(plan.exitBy<930000);
    assert.equal(plan.cleanupReservedMs,150000);
    assert.equal(plan.renewals.length,turns);
    assert.ok(plan.renewals.every(r=>r.latestReady+80000<data.trace[r.slot].jwtUntilLower));
    assert.ok(data.trace.slice(turns).every(t=>t.jwtUntilLower>plan.finishBy+80000));
    s.until(plan.joinBy,true);
    const at=w.startDrawing(s.connected());assert.equal(at,plan.joinBy);
    assert.equal(w.beginRound(1),at);
    s.until(at+budget,true);
    assert.equal(w.startRecovery(drawn),at+budget);
    s.until(plan.finishBy,true);assert.equal(w.startExit(s.recovered()),plan.finishBy);
    s.go(plan.exitBy);assert.equal(s.drained().renewals,turns);
  }
});
test('latest permissible tick, rolling jitter and absolute renewal deadlines are independent gates',()=>{
  assert.equal(fortyDrawBudget(639999),200000);
  for(const t of [640000,640001,930000,-1,NaN,620000.1])assert.equal(fortyDrawBudget(t),0);
  assert.throws(()=>simulation(shifted(640000)),/JOB_BUDGET/);
  for(const spread of [0,5,20,50]){
    const d=shifted(621628,'pairs',spread),p=planFortyWindow(d);
    assert.equal(p.drawBudgetMs,218371);
    assert.ok(p.renewals.every(r=>r.latestReady+80000<d.trace[r.slot].jwtUntilLower));
  }
  // Old timestamps are not made fresh by a relaxed phase cap.
  assert.throws(()=>simulation({...profileData(),start:621628}),/NO_BOUNDED_HANDOFF/);
  for(const send of [true,false]){
    const s=simulation(shifted(621628)),n=s.w.nextIssue();
    s.go(n.latestSend);
    if(!send)s.w.dispatch();
    s.go((send?n.latestSend:n.latestReady)+1);
    assert.ok(s.w.signal.aborted);assert.throws(()=>s.w.startDrawing(s.connected()),/DEADLINE/);
  }
  // An early send can still use existing slack in the absolute deadline.
  const s=simulation(shifted(621628)),n=s.w.nextIssue();
  s.go(n.notBefore);const a=s.w.dispatch();s.go(a.sent+1800);s.reply(a);
  assert.equal(s.count(),1);
});
test('the 180s floor, last real round and short draw ceiling are hard gates',()=>{
  for(const fail of ['early','late','stall','new-round','too-many']){
    const s=simulation(shifted(639999));
    s.w.startDrawing(s.connected());
    if(fail==='early'){
      s.until(639999+179999);assert.throws(()=>s.w.startRecovery(drawn),/DRAW_BARRIER/);
    }else if(fail==='too-many'){
      assert.throws(()=>s.w.beginRound(26),/DRAW_BARRIER/);
    }else{
      s.until(639999+200000);
      if(fail==='new-round')assert.throws(()=>s.w.beginRound(19),/DRAW_BARRIER/);
      else{
        s.go(639999+200001);
        assert.throws(()=>fail==='late'?s.w.startRecovery(drawn):s.w.beginRound(19),/DEADLINE/);
      }
    }
    assert.ok(s.w.signal.aborted);
  }
});
