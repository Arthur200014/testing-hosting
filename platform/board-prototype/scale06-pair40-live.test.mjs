// No Docker, HTTP, actors, external port, or real credential. In-memory control
// for the actual enrollment, shared issuer, monotonic phase and cleanup wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {spawn} from 'node:child_process';
import {randomUUID as guid} from 'node:crypto';
import {runPairs} from './scale06-pair40-live.mjs';
import {observePairJoin,validatePairPermit,pairWireMeter} from './scale06-pair40-clients.mjs';
import {collectPairLedger,checkJob,checkLiveJob,checkContainers,checkLiveContainers,checkPairHostDrain} from './scale06-pair40-owned.mjs';

const compact=s=>s.replaceAll('-','');
const project='tas-pair40-123-0123456789abcdef',api='a'.repeat(64),db='b'.repeat(64);
function containers(){
  const env=['ASPNETCORE_ENVIRONMENT=IntegrationTests','StudentSessions__RateLimitPermitLimit=5',
    'StudentSessions__RateLimitWindowSeconds=60','Jwt__LifetimeMinutes=10',
    'Database__ConnectionString=Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+'a'.repeat(48),
    'BoardPrototype__Enabled=true','BoardSignalR__Enabled=true','BoardPrototype__PermitLifetimeSeconds=120',
    'BoardPrototype__SigningKey='+'Z'.repeat(43)+'=','BoardPrototype__SceneRootKey='+'Y'.repeat(43)+'=',
    'Cors__AllowedOrigins__1=http://127.0.0.1:8768'];
  return ['api','db'].map((service,i)=>({
    Id:i?db:api,RestartCount:0,State:{Running:true,StartedAt:'2026-01-01T00:00:00Z'},
    Config:{Labels:{'com.docker.compose.project':project,'com.docker.compose.service':service},
      Env:i?['POSTGRES_DB=platform_tests','POSTGRES_USER=platform_tests']:env},
    NetworkSettings:{Networks:{[project+'_default']:{Aliases:i?['test-db']:[]}},
      Ports:{[i?'5432/tcp':'8080/tcp']:[{HostIp:'127.0.0.1',HostPort:i?'15439':'18081'}]}},
    Mounts:i?[{Type:'volume',Name:project+'_postgres-data',Destination:'/var/lib/postgresql/data'}]:[]
  }));
}
test('setup-only and live push + stack identities are disjoint',()=>{
  const source='f'.repeat(40),repo='Arthur200014/testing-hosting',ref='refs/heads/ci/scale06-pair40-live-'+source;
  const e={GITHUB_ACTIONS:'true',CI:'true',GITHUB_REPOSITORY:repo,GITHUB_RUN_ATTEMPT:'1',
    GITHUB_EVENT_NAME:'push',GITHUB_RUN_ID:'200',GITHUB_SHA:'e'.repeat(40),GITHUB_REF:ref,
    GITHUB_WORKFLOW_REF:repo+'/.github/workflows/scale06-pair40-live.yml@'+ref,
    RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',
    TAS_PAIR40_LIVE:'1',TAS_PAIR40_JOB_STARTED_MS:'1800000000000'};
  const event={before:source,after:e.GITHUB_SHA,ref,created:false,deleted:false,forced:false,
    repository:{full_name:repo,private:false,fork:false}};
  checkLiveJob(e,event,source);
  assert.throws(()=>checkJob(e,event,source));
  for(const p of [{TAS_SPARE:'1'},{GITHUB_RUN_ATTEMPT:'2'},{DOCKER_HOST:'elsewhere'},
    {GITHUB_REF:'refs/heads/main'},{TAS_PAIR40_LIVE:'0'},{RUNNER_ENVIRONMENT:'self-hosted'}])
    assert.throws(()=>checkLiveJob({...e,...p},event,source));
  for(const p of [{created:true},{deleted:true},{forced:true},{before:e.GITHUB_SHA}])
    assert.throws(()=>checkLiveJob(e,{...event,...p},source));
  assert.throws(()=>checkContainers(containers(),project,api,db));
  assert.equal(checkLiveContainers(containers(),project,api,db).permitLifetimeSeconds,120);
  for(const change of [
    ([a])=>a.Config.Env.push('BoardSignalR__AdmissionTest=true'),
    ([a])=>a.Config.Env.push('Jwt__LifetimeMinutes=15'),
    ([a])=>a.Config.Env.push('StudentSessions__RateLimitPermitLimit=100'),
    ([a])=>a.Config.Env[7]='BoardPrototype__PermitLifetimeSeconds=180',
    ([a])=>a.NetworkSettings.Ports['8080/tcp'][0].HostIp='0.0.0.0',
    ([,p])=>p.NetworkSettings.Ports['5432/tcp'][0].HostPort='15438',
    ([,p])=>p.NetworkSettings.Ports['5432/tcp'][0].HostIp='0.0.0.0',
    ([,p])=>p.NetworkSettings.Networks[project+'_default'].Aliases=[],
    ([a])=>a.RestartCount++,
    ([a])=>a.Config.Labels['com.docker.compose.project']='other',
    ([,p])=>p.Mounts[0].Name='other'
  ]){
    const c=containers();change(c);assert.throws(()=>checkLiveContainers(c,project,api,db));
  }
});
test('a passive permit response is not a successful joined socket; scopes, expiry, editor and ACK required',()=>{
  const r={workspace:guid(),lesson:guid()};
  const v={workspace:compact(r.workspace),board:'lesson-'+compact(r.lesson),role:'editor',
    token:'test',sceneKey:Buffer.alloc(32).toString('base64'),keyVersion:1,expiresAt:121};
  validatePairPermit(v,r,1000);
  for(const p of [{workspace:'other'},{role:'viewer'},{board:'other'},{expiresAt:1},{expiresAt:122},
    {route:{}},{keyVersion:2},{sceneKey:''}])assert.throws(()=>validatePairPermit({...v,...p},r,1000));
  for(const target of ['Join','JoinPreview'])for(const mismatch of [true,false]){
    let bad=false;const ws=new EventEmitter(),read=observePairJoin(ws,r,()=>{bad=true;});
    const frame=(dir,obj)=>ws.emit(dir,{payload:JSON.stringify(obj)+'\u001e'});
    frame('framesent',{target,type:1,invocationId:'1'});
    assert.equal(read(),null);
    frame('framereceived',{type:3,invocationId:'1',result:{protocolVersion:1,previewVersion:1,role:v.role,
      workspace:v.workspace,board:mismatch?'other':v.board}});
    assert.equal(read(),mismatch?null:target);assert.equal(bad,mismatch);
    ws.emit('close');assert.equal(read(),null);
  }
});

async function simulate(fault=''){
  let t=1000,cleaned=0,siteClosed=0,joined=0,drawn=0,issued=0,read=0;
  let rows,heads;
  const epoch=Date.UTC(2026,0,1),controller=new AbortController(),ledger=[],pace=[];
  const now=()=>t,wall=()=>epoch+t;
  const waiting=[];let tick;
  const pump=()=>{
    tick=null;
    const event=waiting.sort((a,b)=>a.due-b.due).shift();
    if(event&&!event.signal.aborted){t=Math.max(t,event.due);event.resolve();}
    if(waiting.length)tick=setImmediate(pump);
  };
  const sleep=(ms,signal)=>new Promise((resolve,reject)=>{
    signal.throwIfAborted();waiting.push({resolve,signal,due:now()+ms});
    signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
    tick??=setImmediate(pump);
  });
  const owner={
    start:async()=>{t+=fault==='boot'?131250:fault==='after-inspect'?131240:
      fault==='seed143008'?100721:77000;},
    bootstrap:async seeds=>{
      t+=fault==='seed143008'?41287:30000;
      rows=seeds.map(seed=>({...seed,program:guid(),workspace:guid(),teacher:guid(),ownerMember:guid(),
        pupil:guid(),member:guid(),cls:guid(),lesson:guid(),invite:guid()}));
      return rows;
    },
    inspect:async()=>{t+=10;return checkLiveContainers(containers(),project,api,db);},
    ledger:async()=>{
      read++;
      if(read>1&&fault==='ledger-size')
        throw Object.assign(Error('do-not-print'),{code:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'});
      if(fault.startsWith('replay-')){
        const lines=ledger.slice();
        if(read>1){
          if(fault==='replay-duplicate')lines.push(lines[0]);
          if(fault==='replay-429')lines.push(lines[0].replace(' 200 ',' 429 '));
          if(fault==='replay-abort')lines.push(lines[0].replace('completed','aborted'));
          if(fault==='replay-malformed')lines.push(lines[0].replace(' POST ',' BAD '));
          if(fault==='replay-missing')lines.pop();
          if(fault==='replay-changed')lines[0]=lines[0].replace('100.0ms','100.1ms');
        }
        return replay(lines,read>1&&fault==='replay-large');
      }
      if(fault==='missing-initial')return ledger.slice(1);
      if(fault==='missing-final'&&read>1)return ledger.slice(0,-1);
      if(fault==='duplicate'&&read>1)return [...ledger,ledger[0]];
      if(fault==='changed'&&read>1)return ledger.slice(1);
      return [...ledger];
    },
    journal:async bind=>{if(fault==='journal')throw Error('do-not-print');await bind();t+=800;},
    drain:async(step,probe)=>{
      step('inspect');
      if(fault==='bad-owner')throw Error('UNVERIFIED_OWNERSHIP');
      step('tcp');
      await checkPairHostDrain(async()=>{
        if(fault==='read-tcp')throw Object.assign(Error('do-not-print'),{code:1});
        return fault==='missing-listener'?'':listen+(fault==='busy'?active:'');
      },async ms=>{t+=ms;},probe);
      step('journal-query');
      if(fault==='sql-exit')throw Object.assign(Error('do-not-print'),{code:2});
      step('writer-fence');
      if(fault==='writer-fence')throw Error('HOST_WRITER_FENCE');
      return rows.map((r,i)=>{
        const n=String(heads[i]);
        const writers=fault==='db-writer'?'other':[r.teacher,r.pupil].map(compact).sort().join(',');
        return [compact(r.workspace),'lesson-'+compact(r.lesson),n,n,writers,'1',fault==='db-head'?'0':n];
      });
    },
    cleanup:async()=>{cleaned++;t+=600;if(fault==='clean')throw Error('do-not-print');return true;}
  };
  const site={prepare:async()=>({}),bind:async()=>{},close:async()=>{siteClosed++;if(fault==='site')throw Error('do-not-print');}};
  async function send(url,q){
    assert.equal(q.headers.Connection,'close');
    assert.equal(q.redirect,'error');assert.ok(url.startsWith('http://127.0.0.1:18081/api/v1/'));
    q.signal.throwIfAborted();
    const path=url.split('/api/v1/')[1],body=q.body?JSON.parse(q.body):null;
    const bearer=q.headers.Authorization,login=path.endsWith('-sessions'),teacher=path==='teacher-sessions';
    const index=login?rows.findIndex(r=>r.slug===body.workspace):rows.findIndex(r=>bearer==='Bearer '+r.access);
    const r=rows[index],date=new Date(wall()).toUTCString();
    const requestId=compact(guid());let payload,status=200;
    if(login){
      assert.ok(!bearer&&!body.persistent);
      if(teacher){assert.equal(body.email,r.email);assert.equal(body.password,r.password);}
      else assert.equal(body.code,r.invite);
      pace.push(t);issued++;t+=fault==='lag'&&issued===41?4000:100;
      if(fault==='429'&&issued===41)status=429;
      const expiresAt=new Date(wall()+600000).toISOString();
      const claims={role:teacher?'teacher':'student',workspace_role:teacher?'owner':undefined,
        sub:teacher?r.teacher:r.pupil,membership_id:teacher?r.ownerMember:r.member,
        workspace_id:r.workspace,exp:Math.floor(Date.parse(expiresAt)/1000)};
      if(fault==='renew-subject'&&issued===41)claims.sub=guid();
      if(fault==='ttl'&&issued===1)claims.exp++;
      if(fault==='role'&&issued===1)claims.workspace_role='teacher';
      const accessToken='not-a-real-jwt.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.do-not-print';
      if(teacher)r.access=accessToken;
      payload={tokenType:'Bearer',expiresAt,accessToken,workspace:r.slug,workspaceRole:'owner',restrictedPilot:false,
        teacherId:r.teacher,workspaceId:r.workspace,student:{id:r.pupil,workspaceId:r.workspace}};
      ledger.push(new Date(wall()).toISOString()+' TAS HTTP '+requestId+' POST /api/v1/'+path+' '+status+' 100.0ms completed');
    }else if(path==='teacher/students'){
      status=201;payload={programId:r.program,studentId:r.pupil,membershipId:r.member,inviteCode:r.invite};
    }else if(path==='teacher/classes'){
      status=201;payload={id:r.cls,kind:'individual',isArchived:false,programId:r.program,studentMembershipId:r.member};
    }else if(path==='teacher/lessons'&&q.method==='POST'){
      status=201;payload={lessonId:r.lesson,participantCount:1};
    }else{
      payload=[{id:r.lesson,individualClassId:r.cls,groupClassId:null,
        participants:[{studentId:fault==='roster'?guid():r.pupil,programId:r.program,membershipId:r.member}]}];
    }
    const result={url,redirected:false,status,headers:new Map([['x-request-id',requestId],['date',date]]),
      json:async()=>payload,clone:()=>result};
    return result;
  }
  function makeClients({tokenFor}){
    return {
      connect:async()=>{
        joined++;t+=3000;
        return Array.from({length:40},(_,i)=>{
          const room=i%20,r=rows[room],a=tokenFor(i,80000);
          return {slot:i,room,workspace:r.workspace,lesson:r.lesson,role:'editor',subject:a.subject,browser:room<4,
            online:!(fault==='offline'&&i===1),permitUntilLower:t+110000};
        });
      },
      round:async n=>{
        drawn++;
        for(let i=0;i<40;i++)tokenFor(i,80000);
        t+=1000;
        if(fault==='abort'&&n===2)controller.abort();
        return {allWrote:n>=4,mixed:true,visibleBeforeRelease:fault!=='ink'};
      },
      recover:async()=>{t+=2500;return rows.map((r,i)=>({room:i,rejoined:true,writeWhileAway:true,exactReplay:fault!=='rejoin'}));},
      drain:async()=>{
        heads=rows.map((_,i)=>1+(i<4?drawn:i%2?Math.ceil(drawn/2):Math.floor(drawn/2)));
        return {liveSockets:fault==='socket'?1:0,liveContexts:0,heads};
      },
      metrics:()=>({rounds:drawn})
    };
  }
  const result=await runPairs({owner,site,now,controller,send,sleep,wall,makeClients});
  assert.equal(cleaned,1);assert.ok(siteClosed>=1);
  assert.doesNotMatch(JSON.stringify(result),/do-not-print|not-a-real-jwt|@example.invalid/);
  return {result,pace,issued,joined,drawn};
}
test('40 initial logins plus only the replacements used, 180s genuine schedule, recovery & teardown (simulation)',async()=>{
  const {result,pace,issued,joined,drawn}=await simulate();
  assert.equal(result.hostStep,'verified');
  assert.deepEqual(result.tcp,{probes:1,listening:1,established:0});
  assert.equal(result.status,'SIMULATION',JSON.stringify(result));assert.equal(result.cleanup,'VERIFIED_EMPTY');
  assert.equal(joined,1);assert.equal(drawn,19);assert.ok(issued>40&&issued<64);
  assert.equal(result.ordinary.matched,issued);assert.equal(result.ordinary.renewals,issued-40);
  assert.ok(result.marks.recovery-result.marks.draw>=180000);
  for(let i=5;i<pace.length;i++)assert.ok(pace[i]-pace[i-5]>60000);
});
for(const fault of ['boot','missing-initial','role','ttl','roster','journal','offline','lag','429','renew-subject',
  'ink','rejoin','abort','socket','changed','missing-final','duplicate','db-head','db-writer','site','clean']){
  test('fail closed + clean: '+fault,async()=>{
    const {result,joined,drawn,issued}=await simulate(fault);
    assert.equal(result.status,'BLOCKED',JSON.stringify(result));
    if(['boot','missing-initial','role','ttl','roster','journal'].includes(fault))assert.equal(joined,0);
    if(fault==='offline')assert.equal(drawn,0);
    if(['429','renew-subject','lag'].includes(fault))assert.equal(issued,41);
    if(['site','clean'].includes(fault))assert.equal(result.cleanup,'UNVERIFIED');
  });
}

test('split transport event counts, byte lengths and overlapping lifetimes; no raw payloads or double closes',()=>{
  const meter=pairWireMeter();
  const a=meter.track('browser'),b=meter.track('browser'),p=meter.track('protocol');
  p.open();p.open();a.sent('я');a.received('ok');b.sent('do-not-print');
  const first=meter.snapshot();
  assert.equal(first.browser.live,2);assert.equal(first.protocol.live,1);
  a.closed();a.retired();b.retired();b.closed();b.received('not-observed');
  p.received(Buffer.alloc(8));p.sent(new Uint8Array(4));p.closed();p.closed();
  const {browser,protocol}=meter.snapshot();
  assert.deepEqual(browser,{opened:2,closed:1,retired:1,live:0,peak:2,sentFrames:2,receivedFrames:1,sentBytes:14,receivedBytes:2});
  assert.deepEqual(protocol,{opened:1,closed:1,retired:0,live:0,peak:1,sentFrames:1,receivedFrames:1,sentBytes:4,receivedBytes:8});
  assert.equal(first.browser.live,2);assert.doesNotMatch(JSON.stringify(browser),/do-not-print/);
  assert.throws(()=>meter.track('unexpected'));
});

const listen='0: 00000000:1F90 00000000:0000 0A\n';
const active='1: 00000000000000000000000001000000:1F90 00000000:0000 01\n';
test('the 24th TCP probe is the last: release can pass, no listener or a live socket cannot',async()=>{
  for(const stuck of [false,true]){
    let probes=0,waited=0,last;
    const run=checkPairHostDrain(async()=>listen+(++probes<24||stuck?active:''),
      async ms=>{assert.equal(ms,250);waited+=ms;},p=>{last=p;});
    if(stuck)await assert.rejects(run,/HOST_STILL_CONNECTED/);
    else await run;
    assert.equal(waited,5750);
    assert.deepEqual(last,{probes:24,listening:1,established:Number(stuck)});
  }
});
for(const [fault,step,reason] of [
  ['bad-owner','inspect','UNVERIFIED_OWNERSHIP'],['read-tcp','tcp','HOST_COMMAND'],
  ['missing-listener','tcp','HOST_NO_LISTENER'],['busy','tcp','HOST_STILL_CONNECTED'],
  ['sql-exit','journal-query','HOST_COMMAND'],['writer-fence','writer-fence','HOST_WRITER_FENCE'],
  ['db-head','journal-match','DB_READBACK'],['ledger-size','ledger-read','HOST_BUFFER'],
  ['missing-final','ledger-match','LEDGER'],['socket','guard-close','DRAIN']
]){
  test('save bounded host failure evidence without weakening the gate: '+fault,async()=>{
    const {result}=await simulate(fault);
    assert.equal(result.stage,'host-drain');
    assert.equal(result.hostStep,step);assert.equal(result.reason,reason);
    assert.equal(result.status,'BLOCKED');assert.equal(result.cleanup,'VERIFIED_EMPTY');
    assert.ok(result.marks.recovery-result.marks.draw>=180000&&result.rounds>=8);
    if(fault==='busy')assert.deepEqual(result.tcp,{probes:24,listening:1,established:1});
  });
}

// Pass fixture receipts through a genuine child pipe for the large replay.
// The input is generated test data only. No shell, Docker or external client.
async function replay(lines,large=false){
  if(large){
    const c=spawn(process.execPath,['--input-type=module','-e',[
      "import {once} from 'node:events';",
      "const s=[];for await(const b of process.stdin)s.push(b);",
      "const lines=JSON.parse(Buffer.concat(s));",
      "process.stdout.write(lines.slice(0,40).join('\\n')+'\\n');",
      "for(const out of [process.stdout,process.stderr]){",
      " const row='x'.repeat(4095)+'\\n';",
      " for(let i=0;i<4097;i++)if(!out.write(row))await once(out,'drain');",
      "}",
      "process.stdout.write(lines.slice(40).join('\\n')+'\\n');"
    ].join('\n')],{shell:false,stdio:['pipe','pipe','pipe']});
    const result=collectPairLedger(c,new AbortController().signal);
    c.stdin.end(JSON.stringify(lines));return result;
  }
  return streamCase([Buffer.from(lines.join('\n')+'\n')]);
}
function streamCase(chunks,{stderr=[],code=0,stop=null,abort=false,broken=false}={}){
  const child=new EventEmitter(),ctrl=new AbortController();
  child.stdout=Readable.from(chunks);child.stderr=Readable.from(stderr);
  child.exitCode=null;child.kill=()=>{child.killed=true;};
  const result=collectPairLedger(child,ctrl.signal);
  if(abort)ctrl.abort();
  if(broken)child.stdout.destroy(Error('test-no-raw-data'));
  setImmediate(()=>{child.exitCode=code;child.emit('close',code,stop);});
  return result;
}
const sample='2026-01-01T12:00:00.123456789Z  TAS HTTP '+'f'.repeat(32)+
  ' POST /api/v1/teacher-sessions 200 3.2ms completed';
test('every one-byte split of markers, CRLF and UTF8 preserves candidates verbatim',async()=>{
  const noisy='Шум до маркера 🖍\n',bad='TAS HTTP invalid /other-sessions';
  const lines=[sample+'\r',bad,sample.replace(' 200 ',' 429 '),sample];
  const tape=Buffer.from(noisy+lines.join('\n')+'\n'+noisy);
  const bytes=Array.from(tape,x=>Buffer.from([x]));
  assert.deepEqual(await streamCase(bytes),lines);
});
test('bounded diagnostic pipe: all errors abort without returning a prefix or raw bytes',async()=>{
  const ok=Buffer.from(sample+'\n'),noise=Buffer.from('test-no-raw-data\n');
  assert.deepEqual(await streamCase([Buffer.from('x'.repeat(1024*1024)+'\n'),ok],{stderr:[noise]}),[sample]);
  assert.equal((await streamCase([Buffer.from((sample+'\n').repeat(80))])).length,80);
  for(const [suffix,opts,code] of [
    [[Buffer.from('x'.repeat(1024*1024+1)+'\n')],{},'BOUND'],
    [[Buffer.from('x'.repeat(2048)+sample+'\n')],{},'BOUND'],
    [[Buffer.from((sample+'\n').repeat(80))],{},'BOUND'],
    [[Buffer.from([0xc3,0x28,10])],{},'ENCODING'],
    [[Buffer.from([0xc3]),Buffer.from([0x28,10])],{},'ENCODING'],
    [[Buffer.from(sample)],{},'TRUNCATED'],
    [[],{stderr:[ok]},'STDERR'],[[],{stderr:[Buffer.from('tail')]},'TRUNCATED'],
    [[],{code:1},'COMMAND'],[[],{stop:'SIGTERM',code:null},'COMMAND'],
    [[],{broken:true},'STREAM'],[[],{abort:true},'STREAM']
  ]){
    await assert.rejects(streamCase([noise,ok,...suffix],opts),e=>e.message==='LEDGER_'+code);
  }
});
test('large native pipes: 16 MiB+ noise in each stream, then the final receipt still matches',async()=>{
  const {result,issued}=await simulate('replay-large');
  assert.equal(result.status,'SIMULATION');
  assert.equal(result.hostStep,'verified');
  assert.ok(issued>40);assert.equal(result.ordinary.matched,issued);
});
for(const [fault,reason] of [
  ['replay-duplicate','UNEXPECTED_SERVER_LOGIN'],['replay-abort','SERVER_TIMES'],
  ['replay-429','UNEXPECTED_SERVER_LOGIN'],['replay-malformed','UNEXPECTED_SERVER_LOGIN'],
  ['replay-missing','LEDGER'],['replay-changed','TRACE_CHANGED']
]){
  test('original independent server meter still rejects '+fault,async()=>{
    const {result}=await simulate(fault);
    assert.equal(result.status,'BLOCKED');assert.equal(result.hostStep,'ledger-match');
    assert.equal(result.reason,reason);assert.equal(result.cleanup,'VERIFIED_EMPTY');
  });
}

test('late measured seed clock can still run the real cadence (simulated responses only)',async()=>{
  const {result,pace,issued,joined,drawn}=await simulate('seed143008');
  assert.equal(result.status,'SIMULATION');assert.equal(result.marks.seeded,143008);
  assert.ok(result.marks.admitted>=620758&&result.marks.admitted<622000);
  assert.equal(result.drawBudgetMs,929999-result.marks.admitted-90000);
  assert.equal(joined,1);assert.equal(drawn,19);assert.ok(issued>40);
  assert.equal(result.ordinary.matched,issued);
  assert.ok(result.marks.recovery-result.marks.draw>=180000);
  for(let i=5;i<pace.length;i++)assert.ok(pace[i]-pace[i-5]>60000);
});
test('162250ms before or after ownership inspection admits zero logins and no drawing',async()=>{
  for(const fault of ['boot','after-inspect']){
    const {result,issued,joined,drawn}=await simulate(fault);
    assert.equal(result.status,'BLOCKED');assert.equal(result.reason,'START_TOO_LATE');
    assert.equal(issued+joined+drawn,0);assert.equal(result.cleanup,'VERIFIED_EMPTY');
  }
});
