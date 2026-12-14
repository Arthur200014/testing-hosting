// Offline synthetic HTTP receipts only. No listener, database, users or external requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPair40Meter} from './scale06-pair40-preflight.mjs';

function fixture(){
  const origin='http://127.0.0.1:18081',instance=randomUUID(),epoch=Date.UTC(2026,0,1);
  const owners=Array.from({length:20},(_,i)=>{
    const tag=String(i).padStart(2,'0');
    return {instance,endpoint:origin,ownedListener:true,routingDisabled:true,routedApisStopped:true,
      environment:'IntegrationTests',phase:'ordinary-setup',slug:'tas-calendar-pair-'+tag,
      email:'calendar-pair-'+tag+'@example.invalid',workspace:randomUUID(),program:randomUUID(),
      loginLimit:5,loginWindowSeconds:60,jwtLifetimeSeconds:600,permitLifetimeSeconds:120};
  });
  const identities=owners.map(()=>({teacher:randomUUID(),pupil:randomUUID(),membership:randomUUID(),
    classId:randomUUID(),lesson:randomUUID()}));
  let time=0,sends=0;
  const meter=createPair40Meter({instance,inspect:i=>owners[i],now:()=>time});
  async function response(i,name,{patch={},status,missingDate=false,skipServer=false,late=100,foreign=false}={}){
    const member=identities[i],owner=owners[i],student=name==='student-sessions',login=name.endsWith('-sessions');
    const route=name==='lesson-readback'?'teacher/lessons':name;
    const rid=randomUUID().replaceAll('-','');
    return meter.observe(i,name,async()=>{
      sends++;
      const offset=epoch+time;
      const date=new Date(offset).toUTCString();
      const session={tokenType:'Bearer',expiresAt:new Date(offset+600000).toISOString()};
      const values={
        'teacher-sessions':{...session,teacherId:member.teacher,workspaceId:owner.workspace,workspaceRole:'owner',restrictedPilot:false},
        'teacher/students':{studentId:member.pupil,membershipId:member.membership,programId:owner.program},
        'teacher/classes':{id:member.classId,kind:'individual',isArchived:false,programId:owner.program,studentMembershipId:member.membership},
        'teacher/lessons':{lessonId:member.lesson,participantCount:1},
        'lesson-readback':{id:member.lesson,individualClassId:member.classId,groupClassId:null,participants:[{membershipId:member.membership}]},
        'student-sessions':{...session,student:{id:member.pupil,workspaceId:owner.workspace}}
      };
      const body={...values[name],...patch};
      const headers={'x-request-id':rid};
      if(!missingDate)headers.date=date;
      const r=Response.json(name==='lesson-readback'?[body]:body,{status:status??(login||name==='lesson-readback'?200:201),headers});
      Object.defineProperty(r,'url',{value:(foreign?'https://example.invalid':origin)+'/api/v1/'+route});
      if(login){
        time+=late;
        if(!skipServer&&r.status===200)meter.serverLine('TAS HTTP '+rid+' POST /api/v1/'+
          (student?'student':'teacher')+'-sessions 200 4.1ms completed');
      }
      return r;
    });
  }
  async function step(n,options={}){
    const i=n%20;
    time=n*12250+(options.shift??0);
    const path=n%40<20?'teacher-sessions':'student-sessions';
    await response(i,path,options);
    if(n<20)for(const name of ['teacher/students','teacher/classes','teacher/lessons','lesson-readback'])
      await response(i,name,options[name]);
  }
  async function run(n){for(let i=0;i<n;i++)await step(i);}
  return {owners,identities,meter,step,run,response,sends:()=>sends,advance:t=>{time+=t;}};
}
test('40 synthetic receipts: individual lesson readback, combined budget, single issue insufficient',async()=>{
  const f=fixture();await f.run(40);
  const v=f.meter.snapshot();
  assert.equal(v.clock,'test');assert.equal(v.confirmedPairs,20);assert.equal(v.uniqueSessions,40);
  assert.equal(v.matched,40);assert.equal(v.sixRequestMinGapLowerMs,61150);
  assert.equal(v.minJwtRemainingLowerMs,121150);
  assert.equal(v.launch,false);assert.equal(v.loadProfile,'NOT_RUN');
  assert.ok(v.missing.includes('CURRENT_SESSIONS_UNPROVEN_THROUGH_DRAW'));
  assert.ok(v.missing.includes('FULL_ROTATION_NOT_OBSERVED'));
  assert.equal(v.trace.length,40);assert.ok(!JSON.stringify(v).includes(f.identities[0].pupil));
  assert.ok(v.trace.every(x=>x.status===200&&x.serverMatched));
  f.advance(62000);assert.equal(f.meter.snapshot().minJwtRemainingLowerMs,59150);
});
test('Even a complete measured cycle cannot authorize a load test',async()=>{
  const f=fixture();await f.run(80);
  const v=f.meter.snapshot();
  assert.equal(v.matched,80);assert.equal(v.minReplacementSlackMs,28900);
  assert.ok(!v.missing.includes('FULL_ROTATION_NOT_OBSERVED'));
  assert.ok(v.missing.includes('LIVE_PERMITS_AT_BARRIERS'));
  assert.ok(v.missing.includes('ROTATION_THROUGH_RECOVERY'));
  assert.ok(v.missing.includes('BOUNDED_JOIN_WRITE_REJOIN_AND_CLEANUP'));
  assert.equal(v.launch,false);
});
test('A 60s bound crossing teacher/student slots stops BEFORE issuing another call',async()=>{
  const f=fixture();await f.run(20);const n=f.sends();
  await assert.rejects(f.step(20,{shift:-1150}),/ORDINARY_WINDOW_EXHAUSTED/);
  assert.equal(f.sends(),n);await assert.rejects(f.step(20),/ORDINARY_WINDOW_EXHAUSTED/);
  assert.equal(f.sends(),n);
});
test('Reject a quota override, unowned instance or short 12s permit before transport',async()=>{
  for(const patch of [{loginLimit:100},{ownedListener:'yes'},{instance:randomUUID()},
    {permitLifetimeSeconds:12},{jwtLifetimeSeconds:900},{routingDisabled:false}]){
    const f=fixture();Object.assign(f.owners[0],patch);
    await assert.rejects(f.step(0),/FIXTURE_OR_BUDGET_UNVERIFIED/);assert.equal(f.sends(),0);
  }
});
test('Group membership or a mismatched persisted pupil cannot count as a pair',async()=>{
  for(const patch of [{groupClassId:randomUUID()},{individualClassId:null},
    {participants:[{membershipId:randomUUID()}]},{participants:[]}]){
    const f=fixture();
    await assert.rejects(f.step(0,{'lesson-readback':{patch}}),/LESSON_ROSTER_MISMATCH/);
    assert.equal(f.meter.snapshot().confirmedPairs,0);
  }
});
test('Reject reused class, workspace, pupil or teacher identity across workspaces',async()=>{
  for(const key of ['classId','pupil','teacher','membership','lesson','workspace']){
    const f=fixture();await f.step(0);const list=key==='workspace'?f.owners:f.identities;
    list[1][key]=list[0][key];await assert.rejects(f.step(1),/MISSING_OR_DUPLICATE_ID/);
  }
});
test('A 429, redirected origin or missing HTTP Date is terminal, no retry',async()=>{
  for(const [options,reason] of [[{status:429},/ORDINARY_RATE_LIMIT/],[{foreign:true},/UNBOUND_RESPONSE/],
    [{missingDate:true},/JWT_WINDOW_UNVERIFIED/]]){
    const f=fixture();await assert.rejects(f.step(0,options),reason);await assert.rejects(f.step(0),reason);
    assert.equal(f.sends(),1);assert.equal(f.meter.snapshot().launch,false);
  }
});
test('Lost independent server receipt cannot count as a verified login window',async()=>{
  const f=fixture();await f.run(39);await f.step(39,{skipServer:true});
  const v=f.meter.snapshot();assert.equal(v.matched,39);assert.ok(v.missing.includes('SERVER_LEDGER_INCOMPLETE'));
  assert.equal(v.trace[39].serverMatched,false);
});
test('An extra server-side login or duplicate receipt cannot be silently ignored',async()=>{
  const f=fixture();await f.run(40);
  const line='TAS HTTP '+randomUUID().replaceAll('-','')+' POST /api/v1/student-sessions 200 3.2ms completed';
  f.meter.serverLine(line);
  assert.ok(f.meter.snapshot().missing.includes('SERVER_LEDGER_INCOMPLETE'));
  assert.throws(()=>f.meter.serverLine(line),/UNEXPECTED_SERVER_LOGIN/);
});
test('Outside-order write or overlapping request fails before the second callback',async()=>{
  const f=fixture();await assert.rejects(f.response(0,'teacher/classes'),/UNEXPECTED_ROSTER_STEP/);assert.equal(f.sends(),0);
  const g=fixture();const results=await Promise.allSettled([g.step(0),g.step(0)]);
  assert.equal(g.sends(),0);assert.ok(results.every(x=>x.status==='rejected'));
  assert.ok(g.meter.snapshot().missing.includes('OVERLAPPING_PREPARATION'));
});
test('First update must complete before real expiry minus existing 65+15s headroom',async()=>{
  const f=fixture();await f.run(40);
  await assert.rejects(f.step(40,{late:29000}),/JWT_REPLACEMENT_LATE/);
  assert.equal(f.meter.snapshot().minReplacementSlackMs,0);
});
test('Different subject on rotation is terminal; no sensitive exception payloads',async()=>{
  const f=fixture();await f.run(40);
  await assert.rejects(f.step(40,{patch:{teacherId:randomUUID()}}),/SESSION_SUBJECT_MISMATCH/);
  const g=fixture();
  await assert.rejects(g.meter.observe(0,'teacher-sessions',async()=>{throw Error('private-canary');}),/ORDINARY_REQUEST_FAILED/);
  assert.ok(!JSON.stringify(g.meter.snapshot()).includes('private-canary'));
});
