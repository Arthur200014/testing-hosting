// Deterministic adapter, synthetic HTTP receipts. No Docker or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {checkJob,checkContainers} from './scale06-pair40-owned.mjs';
import {collectFirstForty} from './scale06-pair40-setup.mjs';
import {createPair40Meter} from './scale06-pair40-preflight.mjs';

const project='tas-pair40-fake',api='a'.repeat(64),db='b'.repeat(64);
function containers(){
  return ['api','db'].map((service,i)=>({
    Id:i?db:api,RestartCount:0,State:{Running:true,StartedAt:'2026-01-01T00:00:00Z'},
    Config:{
      Labels:{'com.docker.compose.project':project,'com.docker.compose.service':service},
      Env:['ASPNETCORE_ENVIRONMENT=IntegrationTests','StudentSessions__RateLimitPermitLimit=5',
        'StudentSessions__RateLimitWindowSeconds=60','Jwt__LifetimeMinutes=10']
    },
    NetworkSettings:{Networks:{[project+'_default']:{}},
      Ports:i?{'5432/tcp':null}:{'8080/tcp':[{HostIp:'127.0.0.1',HostPort:'18081'}]}},
    Mounts:i?[{Type:'volume',Name:project+'_postgres-data',Destination:'/var/lib/postgresql/data'}]:[]
  }));
}
test('only an exact first push on the dedicated hosted nonfork source enters setup',()=>{
  const source='f'.repeat(40),repo='Arthur200014/testing-hosting',ref='refs/heads/ci/scale06-pair40-setup-'+source;
  const e={GITHUB_ACTIONS:'true',CI:'true',GITHUB_REPOSITORY:repo,GITHUB_RUN_ATTEMPT:'1',
    GITHUB_EVENT_NAME:'push',GITHUB_RUN_ID:'200',GITHUB_SHA:'e'.repeat(40),GITHUB_REF:ref,
    GITHUB_WORKFLOW_REF:repo+'/.github/workflows/scale06-pair40-setup.yml@'+ref,
    RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',
    TAS_PAIR40_SETUP_ONLY:'1',TAS_PAIR40_JOB_STARTED_MS:'1800000000000'};
  const event={before:source,after:e.GITHUB_SHA,ref,repository:{full_name:repo,private:false,fork:false}};
  checkJob(e,event,source);
  for(const p of [{TAS_SPARE:'1'},{GITHUB_RUN_ATTEMPT:'2'},{DOCKER_HOST:'tcp://example.invalid'},
    {GITHUB_REF:'refs/heads/main'},{TAS_PAIR40_SETUP_ONLY:'0'},{RUNNER_ENVIRONMENT:'self-hosted'}])
    assert.throws(()=>checkJob({...e,...p},event,source));
  for(const x of [{private:true},{fork:true}])
    assert.throws(()=>checkJob(e,{...event,repository:{...event.repository,...x}},source));
  assert.throws(()=>checkJob(e,{...event,before:e.GITHUB_SHA},source));
});
test('listener, DB, owner volume, restart count, 10min lifetime and ordinary quota are mandatory',()=>{
  const check=c=>checkContainers(c,project,api,db);
  assert.equal(check(containers()).boardDisabled,true);
  for(const change of [
    ([a])=>a.Config.Env.push('BoardSignalR__Enabled=true'),
    ([a])=>a.Config.Env.push('Jwt__LifetimeMinutes=15'),
    ([a])=>a.Config.Env.push('StudentSessions__RateLimitPermitLimit=100'),
    ([a])=>a.NetworkSettings.Ports['8080/tcp'][0].HostIp='0.0.0.0',
    ([a])=>a.RestartCount++,
    ([a])=>a.Config.Labels['com.docker.compose.project']='other',
    ([,p])=>p.Mounts[0].Name='other',
    ([,p])=>p.NetworkSettings.Ports['5432/tcp']=[{HostPort:'5432'}]
  ]){
    const c=containers();change(c);assert.throws(()=>check(c));
  }
});

function simulated(options={}){
  let t=1000,cleaned=0;
  const epoch=Date.UTC(2026,0,1),controller=new AbortController(),ledger=[],calls=[];
  let rooms=[];
  const owner={
    start:async()=>{t+=options.startMs??50000;},
    bootstrap:async seeds=>{
      t+=30000;
      rooms=seeds.map(seed=>({...seed,program:randomUUID(),workspace:randomUUID(),teacher:randomUUID(),
        pupil:randomUUID(),member:randomUUID(),cls:randomUUID(),lesson:randomUUID(),invite:randomUUID()}));
      if(options.duplicate)rooms[1].teacher=rooms[0].teacher;
      return rooms;
    },
    inspect:async()=>{
      t+=25;
      return checkContainers(containers(),project,api,db);
    },
    ledger:async()=>options.omit?ledger.slice(1):ledger,
    cleanup:async()=>{cleaned++;t+=3000;if(options.leak==='exception')throw Error('private-canary');return !options.leak;}
  };
  async function send(url,q){
    assert.equal(q.redirect,'error');
    assert.ok(url.startsWith('http://127.0.0.1:18081/api/v1/'));
    const path=url.split('/api/v1/')[1],body=q.body?JSON.parse(q.body):null;
    const token=q.headers.Authorization;
    const slot=path.endsWith('-sessions')?rooms.findIndex(r=>r.slug===body.workspace):rooms.findIndex(r=>token==='Bearer tok-'+r.teacher);
    const r=rooms[slot];
    const login=path.endsWith('-sessions'),teacher=path==='teacher-sessions';
    calls.push({path,slot,t,method:q.method});
    const stamp=epoch+t,requestId=randomUUID().replaceAll('-','');
    t+=options.slow&&calls.length===1?3500:100;
    let payload;
    if(login){
      assert.ok(!token);
      if(teacher){assert.equal(body.email,r.email);assert.equal(body.password,r.password);}
      else assert.equal(body.code,r.invite);
      const common={expiresAt:new Date(stamp+600000).toISOString(),tokenType:'Bearer',accessToken:'tok-'+r.teacher};
      payload=teacher?{...common,teacherId:r.teacher,workspaceId:r.workspace,workspaceRole:'owner',workspace:r.slug,restrictedPilot:false}:
        {...common,student:{id:r.pupil,workspaceId:r.workspace}};
      const time=options.noTime?'':new Date(epoch+t).toISOString()+' ';
      ledger.push(time+'  TAS HTTP '+requestId+' POST /api/v1/'+path+' 200 4.1ms completed');
    }else if(path==='teacher/students'){
      assert.equal(body.programId,r.program);
      payload={membershipId:r.member,studentId:r.pupil,programId:r.program,inviteCode:r.invite};
    }else if(path==='teacher/classes'){
      assert.equal(body.studentMembershipId,r.member);
      payload={kind:'individual',studentMembershipId:r.member,programId:r.program,id:r.cls,isArchived:false};
    }else if(path==='teacher/lessons'&&q.method==='POST'){
      assert.equal(body.individualClassId,r.cls);
      assert.equal(body.participants.length,1);assert.equal(body.participants[0].membershipId,r.member);
      payload={lessonId:r.lesson,participantCount:1};
    }else{
      assert.equal(q.method,'GET');assert.equal(path,'teacher/lessons');
      payload=[{id:r.lesson,individualClassId:r.cls,groupClassId:options.group?r.cls:null,
        participants:[{membershipId:r.member,studentId:options.wrongStudent?randomUUID():r.pupil,programId:r.program}]}];
    }
    const status=options.limit?429:login||q.method==='GET'?200:201;
    const response=Response.json(payload,{status,headers:{date:new Date(stamp).toUTCString(),'X-Request-Id':requestId}});
    Object.defineProperty(response,'url',{value:url});
    return response;
  }
  const run=()=>collectFirstForty({owner,send,jobStartedUtcMs:epoch,signal:controller.signal,now:()=>t,
    sleep:async ms=>{t+=ms;if(options.cancel)controller.abort();}});
  return {run,calls,cleaned:()=>cleaned,rooms:()=>rooms};
}
test('20 pairs, exact 40 first sessions, 20 persisted rosters; even clean receipts never admit load',async()=>{
  const s=simulated(),v=await s.run(),r=v.receipt;
  assert.equal(v.status,'SIMULATION');assert.equal(s.calls.length,120);assert.equal(s.cleaned(),1);
  assert.equal(r.matched,40);assert.equal(r.observedServer,40);assert.equal(r.attempts,40);
  assert.equal(v.cleanup,'VERIFIED_EMPTY');assert.equal(r.confirmedPairs,20);
  assert.equal(s.calls.filter(x=>x.method==='GET').length,20);assert.equal(r.sixRequestMinGapLowerMs,61275);
  assert.equal(r.trace[39].sent-r.trace[0].sent,39*12275);
  assert.equal(v.minAtIssueMs,599000-39*12275-100);
  assert.equal(r.minJwtRemainingLowerMs,v.minAtIssueMs-25);
  assert.ok(r.trace.every((e,i)=>e.slot===i&&e.serverRequestMs===4.1&&e.serverLoggedUtcMs===v.jobStartedUtcMs+e.ready));
  assert.equal(v.launch,false);assert.equal(v.rotation,'NOT_RUN');assert.equal(v.loadProfile,'NOT_RUN');
  assert.equal(v.draw,'NOT_RUN');assert.equal(r.minReplacementSlackMs,null);
  for(const row of s.rooms())for(const item of Object.values(row))assert.ok(!JSON.stringify(v).includes(item));
});
test('a slow first response causes pacing to wait beyond the six-request boundary, never catch up',async()=>{
  const v=await simulated({slow:true}).run(),r=v.receipt;
  assert.equal(v.status,'SIMULATION');assert.equal(r.trace[5].sent-r.trace[0].ready,60026);
});
test('ordinary 429, grouped lesson, reused owners, aborted or overbudget start: terminal, one cleanup',async()=>{
  for(const [options,n] of [[{limit:true},1],[{group:true},5],[{wrongStudent:true},5],[{duplicate:true},0],
    [{startMs:550000},0],[{cancel:true},5]]){
    const s=simulated(options),v=await s.run();
    assert.equal(v.status,'BLOCKED');assert.equal(s.calls.length,n);assert.equal(s.cleaned(),1);
    assert.equal(v.launch,false);
  }
});
test('missing server timing, lost receipt, or unverified cleanup cannot return success',async()=>{
  for(const options of [{noTime:true},{omit:true},{leak:true},{leak:'exception'}]){
    const s=simulated(options),v=await s.run();
    assert.equal(v.status,'BLOCKED');assert.equal(s.cleaned(),1);assert.equal(s.calls.length,120);
    assert.ok(!JSON.stringify(v).includes('private-canary'));
  }
});
test('setup-only rejects a board fixture even with the ordinary board TTL',async()=>{
  const instance=randomUUID(),inspect=()=>({...checkContainers(containers(),project,api,db),
    instance,endpoint:'http://127.0.0.1:18081',phase:'ordinary-setup',slug:'tas-calendar-pair-00',
    email:'calendar-pair-00@example.invalid',workspace:randomUUID(),program:randomUUID(),permitLifetimeSeconds:120});
  const m=createPair40Meter({instance,inspect,setupOnly:true});let requests=0;
  await assert.rejects(m.observe(0,'teacher-sessions',()=>requests++),/FIXTURE_OR_BUDGET_UNVERIFIED/);
  assert.equal(requests,0);
});
