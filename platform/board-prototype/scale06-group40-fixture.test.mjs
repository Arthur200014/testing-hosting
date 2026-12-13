// Offline, injected clock and ordinary response doubles. No listener or credentials.
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {EventEmitter,once} from 'node:events';
import {Readable} from 'node:stream';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {randomUUID as guid} from 'node:crypto';
import {collectPairLedger,checkGroupJob,checkLiveJob,checkGroupContainers,checkLiveContainers,createGroupBootstrap} from './scale06-pair40-owned.mjs';
import {enrollGroups} from './scale06-group40-fixture.mjs';
import {planFortyWindow} from './scale06-forty-window.mjs';

function example(fault=''){
  let t=85000,rows;
  const epoch=Date.UTC(2026,0,1),now=()=>t,wall=()=>epoch+t;
  const ledger=[],starts=[],reads=[],control=new AbortController();
  const owner={
    inspect:async()=>({environment:'IntegrationTests',ownedListener:fault!=='unbound',
      loginLimit:fault==='limit'?100:5,loginWindowSeconds:60,jwtLifetimeSeconds:600,
      boardDisabled:false,permitLifetimeSeconds:120,routingDisabled:true,routedApisStopped:true}),
    bootstrap:async seeds=>{
      assert.equal(seeds.length,10);
      rows=seeds.map(({slug,email,password},i)=>{
        assert.equal(slug,'tas-calendar-group-0'+i);
        assert.equal(email,'calendar-group-0'+i+'@example.invalid');
        return {slug,email,password,teacher:guid(),ownerMember:guid(),workspace:guid(),program:guid(),pupils:[]};
      });
      if(fault==='same-teacher')rows[9].teacher=rows[0].teacher;
      return rows;
    },
    ledger:async()=>fault==='missing'?ledger.slice(1):fault==='extra'?[...ledger,ledger[0]]:ledger.slice()
  };
  const send=async(url,q)=>{
    assert.equal(q.headers.Connection,'close');
    assert.equal(q.redirect,'error');assert.ok(url.startsWith('http://127.0.0.1:18081/api/v1/'));
    q.signal.throwIfAborted();
    const path=url.split('/api/v1/')[1],body=q.body&&JSON.parse(q.body),login=path.endsWith('-sessions');
    const r=rows.find(x=>login?x.slug===body.workspace:'Bearer '+x.token===q.headers.Authorization);
    const id=guid().replaceAll('-',''),date=new Date(wall()).toUTCString();
    let v,status=login||!body?200:201;
    t+=25;
    if(login){
      assert.ok(!q.headers.Authorization&&!body.persistent);
      const teacher=path==='teacher-sessions',p=teacher?null:r.pupils.find(x=>x.inviteCode===body.code);
      if(teacher){assert.equal(body.email,r.email);assert.equal(body.password,r.password);}
      starts.push(t);
      const expiresAt=new Date(wall()+600000).toISOString();
      const c={sub:teacher?r.teacher:p.studentId,workspace_id:r.workspace,
        membership_id:teacher?r.ownerMember:p.membershipId,role:teacher?'teacher':'student',
        workspace_role:teacher?'owner':undefined,exp:Math.floor(Date.parse(expiresAt)/1000)};
      if(fault==='member'&&!teacher)c.membership_id=guid();
      if(fault==='expiry')c.exp++;
      if(fault==='throttle')status=429;
      if(fault==='timeout')t+=21000;
      const accessToken='test.'+Buffer.from(JSON.stringify(c)).toString('base64url')+'.fixture';
      if(fault==='malformed')throw Error('DO_NOT_DISCLOSE');
      if(teacher)r.token=accessToken;
      v={accessToken,expiresAt,tokenType:'Bearer',...(teacher?{teacherId:r.teacher,workspaceId:r.workspace,
        workspace:r.slug,workspaceRole:'owner',restrictedPilot:false}:
        {student:{id:p.studentId,workspaceId:r.workspace,programId:'TEST-MATH'}})};
      ledger.push(new Date(wall()).toISOString()+' TAS HTTP '+id+' POST /api/v1/'+path+' '+status+' 25ms completed');
    }else if(path==='teacher/students'){
      assert.equal(r.program,body.programId);
      v={studentId:guid(),membershipId:guid(),programId:r.program,inviteCode:guid()};
      if(fault==='reused-pupil'&&r!==rows[0])v.studentId=rows[0].pupils[0].studentId;
      r.pupils.push(v);
    }else if(path==='teacher/groups'&&body){
      assert.deepEqual(body.memberIds,r.pupils.map(p=>p.membershipId));assert.equal(body.memberIds.length,3);
      v=r.group={id:guid(),kind:'group',isArchived:false,members:body.memberIds.map(membershipId=>({membershipId,isApproved:true}))};
    }else if(path==='teacher/lessons'&&body){
      assert.equal(body.groupClassId,r.group.id);assert.ok(!body.individualClassId);
      assert.deepEqual(body.participants.map(p=>p.membershipId),r.pupils.map(p=>p.membershipId));
      v={lessonId:guid(),participantCount:3};
      r.lesson={id:v.lessonId,individualClassId:null,groupClassId:r.group.id,
        participants:r.pupils.map(({membershipId,studentId,programId})=>({membershipId,studentId,programId}))};
    }else{
      assert.equal(q.method,'GET');reads.push(path);
      if(path==='teacher/groups'){
        const g=structuredClone(r.group);g.members.reverse();
        if(fault==='pending')g.members[1].isApproved=false;
        if(fault==='missing-pupil')g.members.pop();
        if(fault==='not-group')g.kind='individual';
        if(fault==='duplicate-member')g.members[1]=g.members[0];
        if(fault==='foreign'&&r!==rows[0])g.members[1]=rows[0].group.members[1];
        v=[g];
      }else{
        assert.equal(path,'teacher/lessons');
        const l=structuredClone(r.lesson);l.participants.reverse();
        if(fault==='wrong-student')l.participants[0].studentId=l.participants[1].studentId;
        if(fault==='wrong-group')l.groupClassId=guid();
        if(fault==='individual')l.individualClassId=guid();
        v=fault==='extra-lesson'?[l,l]:[l];
      }
    }
    const response=new Response(JSON.stringify(v),{status,headers:{date,'x-request-id':id}});
    return Object.defineProperty(response,'url',{value:fault==='redirect'?url+'/wrong':url});
  };
  const sleep=async ms=>{t+=ms;};
  return {start:()=>enrollGroups({owner,send,now,sleep,signal:control.signal,wall}),
    owner,starts,reads,now,sleep,ledger,signal:control.signal};
}

test('ten independent 1+3 classes: all approved, class and lesson read back, one quota through renewal',async()=>{
  const f=example(),r=await f.start();
  assert.equal(r.rooms.length,10);assert.equal(f.reads.filter(p=>p==='teacher/groups').length,10);
  assert.equal(f.reads.filter(p=>p==='teacher/lessons').length,10);
  assert.equal(new Set(r.rooms.map(x=>x.teacher)).size,10);
  assert.equal(new Set(r.rooms.flatMap(x=>x.students.map(s=>s.subject))).size,30);
  assert.equal(r.trace.length,40);
  for(const [i,t] of r.trace.entries()){
    assert.equal(t.slot,i);assert.equal(t.role,i<10?'teacher':'student');assert.equal(t.serverMatched,true);
    if(i>=5)assert.ok(t.sent-r.trace[i-5].ready>60000);
    const row=r.rooms[i<10?i:Math.floor((i-10)/3)];
    assert.equal(r.tokenFor(i,80000).subject,i<10?row.teacher:row.students[(i-10)%3].subject);
  }
  for(let i=0;i<11;i++){
    await f.sleep(12250);
    let receipt;
    await r.login(i,{guard:{accept:s=>{receipt=s;}},signal:f.signal,latestSend:f.now()+1000});
    assert.equal(receipt.subject,r.tokenFor(i,80000).subject);assert.equal(receipt.slot,i);
  }
  const s=await r.verify();
  assert.equal(s.matched,51);assert.ok(s.minReplacementSlackMs>0);assert.ok(s.sixRequestMinGapLowerMs>60000);
  assert.equal(s.confirmedGroups,10);assert.equal(s.approvedMembers,30);
  assert.doesNotMatch(JSON.stringify([s,r]),/\.fixture|inviteCode|password|accessToken/);
  f.ledger[0]=f.ledger[1];await assert.rejects(r.verify());
});
test('refuse wrong ownership, teacher/pupil reuse, unapproved, duplicate or foreign members and lesson drift',async()=>{
  for(const fault of ['unbound','limit','same-teacher','reused-pupil','pending','duplicate-member',
    'foreign','missing-pupil','not-group','wrong-student','wrong-group','individual','extra-lesson']){
    const f=example(fault);await assert.rejects(f.start(),/^Error: GROUP_/,fault);
    if(['unbound','limit','same-teacher'].includes(fault))assert.equal(f.starts.length,0);
  }
});
test('no retries, missing receipts, identity drift, early or unpaced handoff',async()=>{
  for(const fault of ['redirect','member','expiry','throttle','missing','extra','timeout','malformed']){
    const f=example(fault);await assert.rejects(f.start(),/^Error: GROUP_/,fault);
    if(fault==='throttle')assert.equal(f.starts.length,1);
  }
  const f=example(),r=await f.start();
  await assert.rejects(r.login(0,{signal:f.signal,latestSend:f.now()+5000,guard:{accept(){}}}));
  assert.equal(f.starts.length,40);
});

function exampleStack(project,api,db){
  return ['api','db'].map((service,i)=>({
    Id:i?db:api,RestartCount:0,State:{Running:true,StartedAt:'2026-01-01T00:00:00Z'},
    Config:{Labels:{'com.docker.compose.project':project,'com.docker.compose.service':service},
      Env:i?['POSTGRES_DB=platform_tests','POSTGRES_USER=platform_tests']:
        ['ASPNETCORE_ENVIRONMENT=IntegrationTests','StudentSessions__RateLimitPermitLimit=5',
        'StudentSessions__RateLimitWindowSeconds=60','Jwt__LifetimeMinutes=10',
        'Database__ConnectionString=Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+'a'.repeat(48),
        'BoardPrototype__Enabled=true','BoardSignalR__Enabled=true','BoardPrototype__PermitLifetimeSeconds=120',
        'BoardPrototype__SigningKey='+'Z'.repeat(43)+'=','BoardPrototype__SceneRootKey='+'Y'.repeat(43)+'=',
        'Cors__AllowedOrigins__1=http://127.0.0.1:8768']},
    NetworkSettings:{Networks:{[project+'_default']:{Aliases:i?['test-db']:[]}},
      Ports:{[i?'5432/tcp':'8080/tcp']:[{HostIp:'127.0.0.1',HostPort:i?'15439':'18081'}]}},
    Mounts:i?[{Type:'volume',Name:project+'_postgres-data',Destination:'/var/lib/postgresql/data'}]:[]
  }));
}
test('Group40 has its own push, marker, Compose identity and ordinary live guards',()=>{
  const source='f'.repeat(40),repo='Arthur200014/testing-hosting',ref='refs/heads/ci/scale06-group40-live-'+source;
  const e={GITHUB_ACTIONS:'true',CI:'true',GITHUB_REPOSITORY:repo,GITHUB_RUN_ATTEMPT:'1',
    GITHUB_EVENT_NAME:'push',GITHUB_RUN_ID:'200',GITHUB_SHA:'e'.repeat(40),GITHUB_REF:ref,
    GITHUB_WORKFLOW_REF:repo+'/.github/workflows/scale06-group40-live.yml@'+ref,
    RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',
    TAS_GROUP40_LIVE:'1',TAS_GROUP40_JOB_STARTED_MS:'1800000000000'};
  const event={before:source,after:e.GITHUB_SHA,ref,created:false,deleted:false,forced:false,
    repository:{full_name:repo,private:false,fork:false}};
  checkGroupJob(e,event,source);
  assert.throws(()=>checkLiveJob(e,event,source));
  for(const p of [{TAS_PAIR40_LIVE:'1'},{GITHUB_RUN_ATTEMPT:'2'},{DOCKER_CONTEXT:'x'},
    {GITHUB_REF:ref.replace('group40','pair40')},{GITHUB_WORKFLOW_REF:e.GITHUB_WORKFLOW_REF.replace('group40','pair40')},
    {TAS_GROUP40_LIVE:'0'},{RUNNER_ENVIRONMENT:'self-hosted'}])
    assert.throws(()=>checkGroupJob({...e,...p},event,source));
  for(const p of [{created:true},{deleted:true},{forced:true},{before:e.GITHUB_SHA}])
    assert.throws(()=>checkGroupJob(e,{...event,...p},source));
  const project='tas-group40-200-0123456789abcdef',api='a'.repeat(64),db='b'.repeat(64);
  const stack=exampleStack(project,api,db);
  assert.equal(checkGroupContainers(stack,project,api,db).loginLimit,5);
  assert.throws(()=>checkLiveContainers(stack,project,api,db));
  for(const mutate of [s=>s[0].Config.Env.push('Jwt__LifetimeMinutes=15'),
    s=>s[1].Config.Labels['com.docker.compose.project']='other',
    s=>s[0].Config.Env[1]='StudentSessions__RateLimitPermitLimit=100']){
    const wrong=structuredClone(stack);mutate(wrong);
    assert.throws(()=>checkGroupContainers(wrong,project,api,db));
  }
});
test('one-shot group bootstrap hands only verified bindings to enrollment, no launcher',async()=>{
  const f=example(),created=[],source=f.owner.bootstrap;
  let prepared=0,reads=0;
  f.owner.bootstrap=createGroupBootstrap({inspect:f.owner.inspect,signal:f.signal,now:f.now,
    prepare:async()=>prepared++,create:async r=>created.push(r),read:async()=>{reads++;return source(created);}});
  const r=await f.start();
  assert.equal(prepared,1);assert.equal(reads,1);assert.equal(created.length,10);
  assert.equal((await r.verify()).approvedMembers,30);
  await assert.rejects(f.owner.bootstrap(created),/^Error: UNVERIFIED_OWNERSHIP$/);
  assert.equal(prepared,1);
});
test('bootstrap refuses extra, mixed or unverifiable rows; first login must still fit',async()=>{
  for(const fault of ['ok','extra','pair','email','repeat','unbound','drift','late','backward','aborted',
    'during','atRead','duplicate','zero','foreign','missing','raw']){
    const f=example(),created=[],control=new AbortController();
    const seeds=Array.from({length:10},(_,i)=>({slug:'tas-calendar-group-0'+i,
      email:'calendar-group-0'+i+'@example.invalid',password:String(i).repeat(48)}));
    if(fault==='extra')seeds.push(seeds[0]);
    if(fault==='pair')seeds[1].slug='tas-calendar-pair-01';
    if(fault==='email')seeds[1].email=seeds[0].email;
    if(fault==='repeat')seeds[9].password=seeds[0].password;
    let t=fault==='late'?162250:162249,checked=0,prepared=0;
    if(fault==='aborted')control.abort();
    const bootstrap=createGroupBootstrap({now:()=>t,signal:control.signal,inspect:async()=>{
      checked++;
      return {...await f.owner.inspect(),ownedListener:fault!=='unbound'&&!(fault==='drift'&&checked===2)};
    },prepare:async()=>{prepared++;if(fault==='backward')t--;},create:async s=>{
      if(fault==='raw')throw Error('DO_NOT_DISCLOSE');
      created.push(s);if(fault==='during'&&created.length===5)t++;
    },read:async()=>{
      const rows=await f.owner.bootstrap(created);
      if(fault==='atRead')t++;
      if(fault==='duplicate')rows[9].ownerMember=rows[0].workspace;
      if(fault==='zero')rows[1].teacher='00000000-0000-0000-0000-000000000000';
      if(fault==='foreign')rows[3].slug=rows[2].slug;
      if(fault==='missing')rows.pop();
      return rows;
    }});
    if(fault==='ok'){
      const rows=await bootstrap(seeds);
      assert.equal(rows.length,10);assert.equal(checked,2);
      assert.doesNotMatch(JSON.stringify(rows),/password|pupils/);
    }else await assert.rejects(bootstrap(seeds),/^Error: UNVERIFIED_OWNERSHIP$/,fault);
    if(['extra','pair','email','repeat','unbound','late','aborted'].includes(fault))assert.equal(prepared,0);
    if(fault==='during')assert.equal(created.length,5);
    if(fault==='backward')assert.equal(created.length,0);
    assert.equal(f.starts.length,0);
  }
});

test('real enrollment functions with a shifted fake clock: all 40 replies must fit, not just sends',async()=>{
  for(const first of [143008,162224,162225]){
    const f=example();
    await f.sleep(first-f.now());
    const roster=await f.start(),start=f.now();
    assert.equal(start,first+39*12250+25);
    assert.equal(f.starts.length,40);assert.equal(f.reads.length,20);
    const plan=()=>planFortyWindow({profile:'groups',trace:roster.trace,start});
    if(first===162225)assert.throws(plan,/JOB_BUDGET/);
    else{
      assert.equal(plan().drawBudgetMs,first===143008?219216:200000);
      assert.equal(plan().exitBy,929999);assert.equal(plan().load,'NOT_RUN');
    }
  }
});

test('a late inspection or overslept slot is terminal before the now-infeasible sign-in',async()=>{
  for(const n of [0,5,39]){
    const f=example(),inspect=f.owner.inspect,seed=f.owner.bootstrap;
    let seeded=false;
    f.owner.bootstrap=async rooms=>{const rows=await seed(rooms);seeded=true;return rows;};
    f.owner.inspect=async()=>{
      if(seeded&&f.starts.length===n&&f.reads.length===Math.min(n,10)*2&&
        (n===0||f.now()>=f.starts.at(-1)-25+12250))
        await f.sleep(640000-(39-n)*12250-f.now());
      return inspect();
    };
    await assert.rejects(f.start(),/^Error: GROUP_START_TOO_LATE$/);
    assert.equal(f.starts.length,n);
  }
});

// Execute the actual private openStack and start bodies, stubbing only their
// module dependencies. No child process, port, path, host env or network access.
test('setup, pair and group reach readiness only with their own job and an empty database',async()=>{
  const text=await readFile(new URL('./scale06-pair40-owned.mjs',import.meta.url),'utf8');
  const code=text.replace(/^import .* from 'node:.*';$/gm,'').replace(/^export /gm,'')+
    '\n[openOwnedRunner,openLivePairRunner,openGroupRunner]';
  for(const [index,name] of ['pair40-setup','pair40-live','group40-live'].entries()){
    const source='f'.repeat(40),sha='e'.repeat(40),repo='Arthur200014/testing-hosting';
    const file='.github/workflows/scale06-'+name+'.yml',ref='refs/heads/ci/scale06-'+name+'-'+source;
    const event={before:source,after:sha,ref,created:false,deleted:false,forced:false,
      repository:{full_name:repo,private:false,fork:false}};
    const group=index===2,api='a'.repeat(64),db='b'.repeat(64);
    const scope=(group?'group40':'pair40')+'-200-'+'a'.repeat(16);
    const stack=exampleStack('tas-'+scope,api,db);
    if(!index){
      stack[0].Config.Env=stack[0].Config.Env.slice(0,4);stack[1].NetworkSettings.Ports={};
    }else{
      stack[0].Config.Env[8]='BoardPrototype__SigningKey='+'Z'.repeat(43)+'=';
      stack[0].Config.Env[9]='BoardPrototype__SceneRootKey='+'Z'.repeat(43)+'=';
      stack[1].Config.Env.push('POSTGRES_PASSWORD='+'a'.repeat(48));
    }
    const now=()=>1000,signal=new AbortController().signal,options={now,signal,deadline:930000};
    const env={GITHUB_WORKSPACE:'/work',RUNNER_TEMP:'/temp',GITHUB_ACTIONS:'true',CI:'true',
      GITHUB_REPOSITORY:repo,GITHUB_RUN_ATTEMPT:'1',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ID:'200',
      GITHUB_SHA:sha,GITHUB_REF:ref,GITHUB_WORKFLOW_REF:repo+'/'+file+'@'+ref,
      RUNNER_ENVIRONMENT:'github-hosted',RUNNER_OS:'Linux',RUNNER_ARCH:'X64',
      [group?'TAS_GROUP40_LIVE':index?'TAS_PAIR40_LIVE':'TAS_PAIR40_SETUP_ONLY']:'1',
      [group?'TAS_GROUP40_JOB_STARTED_MS':'TAS_PAIR40_JOB_STARTED_MS']:'1800000000000'};
    let count='0',ready=0,queries=0,starts=0;
    async function execFile(tool,args){
      if(tool==='git'){
        const request=args.join(' ');
        if(request==='rev-parse HEAD'||request==='rev-parse '+sha+'^')return {stdout:source};
        if(request==='diff --name-status '+source+' '+sha)return {stdout:'A\t'+file};
        assert.equal(request,'status --porcelain');return {stdout:''};
      }
      assert.equal(tool,'docker');assert.equal(args.slice(0,2).join(' '),'--context default');
      const cmd=args.slice(2);
      if(cmd[1]==='ls')return {stdout:''};
      if(cmd[1]==='inspect')return {stdout:JSON.stringify(stack)};
      assert.equal(cmd[0],'compose');assert.equal(cmd[cmd.indexOf('-p')+1],'tas-'+scope);
      const suffix=cmd.slice(cmd.lastIndexOf('-f')+2).join(' ');
      if(suffix==='config --services')return {stdout:'api\ndb\nmigrate'};
      if(suffix==='up --build -d db migrate api'){starts++;return {stdout:''};}
      if(suffix==='ps -q api')return {stdout:api};
      if(suffix==='ps -q db')return {stdout:db};
      if(suffix.startsWith('exec -T db psql ')&&suffix.includes('SELECT (SELECT count(*)')){
        queries++;return {stdout:count};
      }
      assert.equal(suffix,'--profile admin down --timeout 10 --volumes --remove-orphans');return {stdout:''};
    }
    let spawned=0;
    const line='2026-01-01T00:00:00Z TAS HTTP '+'f'.repeat(32)+' POST /api/v1/teacher-sessions 200 3ms completed';
    function spawn(tool,args,opts){
      spawned++;
      assert.ok(index);
      assert.equal(tool,'docker');
      assert.equal(args.slice(0,3).join(' '),'--context default compose');
      assert.equal(args[args.indexOf('-p')+1],'tas-'+scope);
      assert.equal(args.slice(args.lastIndexOf('-f')+2).join(' '),'logs --no-color --no-log-prefix --timestamps api');
      assert.equal(opts.shell,false);assert.equal(opts.signal,signal);
      assert.deepEqual([...opts.stdio],['ignore','pipe','pipe']);assert.ok(opts.timeout>0&&opts.timeout<930000);
      return pipe([line.slice(0,23),line.slice(23)+'\n'],['noise\n']);
    }
    const open=runInNewContext(code,{execFile,spawn,once,Buffer,TextDecoder,promisify:x=>x,process:{argv:['node','runner'],env,cwd:()=>'/work'},
      Date:{now:()=>1800000001000,parse:Date.parse},randomBytes:n=>({toString:k=>k==='hex'?'a'.repeat(n*2):'Z'.repeat(43)+'='}),
      join:(...p)=>p.join('/'),readFile:async()=>JSON.stringify(event),mkdtemp:async()=>'/fake',
      writeFile:async()=>{},rm:async()=>{},AbortSignal,fetch:async url=>{
        assert.equal(url,'http://127.0.0.1:18081/health/ready');ready++;return {status:200};
      }});
    for(const [i,openOne] of open.entries())if(i!==index)await assert.rejects(openOne(options),/UNVERIFIED_OWNERSHIP/);
    assert.equal(starts,0);
    const runner=await open[index](options);
    await runner.start();
    assert.equal(ready,1);assert.equal(queries,1);assert.equal(starts,1);
    if(index){
      await runner.inspect();
      assert.deepEqual([...(await runner.ledger())],[line]);
    }
    assert.equal(spawned,index?1:0);
    await assert.rejects(runner.bootstrap([]),/UNVERIFIED_OWNERSHIP/);
    assert.equal(await runner.cleanup(),true);
    count='1';
    const dirty=await open[index](options);
    await assert.rejects(dirty.start(),/UNVERIFIED_OWNERSHIP/);
    assert.equal(ready,2);assert.equal(queries,2);assert.equal(await dirty.cleanup(),true);
  }
});

function pipe(stdout,stderr=[]){
  const child=new EventEmitter();
  child.stdout=Readable.from(stdout.map(v=>Buffer.from(v)));
  child.stderr=Readable.from(stderr.map(v=>Buffer.from(v)));
  child.exitCode=null;child.kill=()=>{child.killed=true;};
  setImmediate(()=>{child.exitCode=0;child.emit('close',0,null);});
  return child;
}

test('group reads all initial and later receipts from owned streams; never accept a changed or partial prefix',async()=>{
  const f=example();
  const read=(lines,stderr=[],tail='\n')=>collectPairLedger(pipe([lines.join('\n'),tail],stderr),f.signal);
  f.owner.ledger=()=>read(f.ledger);
  const roster=await f.start();
  for(let i=0;i<11;i++){
    await f.sleep(12250);
    await roster.login(i,{guard:{accept(){}},signal:f.signal,latestSend:f.now()+1000});
  }
  assert.equal((await roster.verify()).matched,51);
  const first=f.ledger[0];
  for(const rows of [f.ledger.slice(0,-1),[...f.ledger,first],[first.replace('25ms','26ms'),...f.ledger.slice(1)],
    [...f.ledger,first.replace(' 200 ',' 429 ')],[...f.ledger,'TAS HTTP invalid /other-sessions']]){
    f.owner.ledger=()=>read(rows);
    await assert.rejects(roster.verify(),/GROUP_LEDGER/);
  }
  f.owner.ledger=()=>read(f.ledger,[first+'\n']);
  await assert.rejects(roster.verify(),/^Error: LEDGER_STDERR$/);
  f.owner.ledger=()=>read(f.ledger,[],'');
  await assert.rejects(roster.verify(),/^Error: LEDGER_TRUNCATED$/);
  f.owner.ledger=async()=>{throw Error('LEDGER_STREAM private content');};
  await assert.rejects(roster.verify(),/^Error: GROUP_LEDGER_READ$/);
});
