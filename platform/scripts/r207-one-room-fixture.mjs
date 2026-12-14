// Shared closed fixture for one-room and explicitly approved split 500/1000 runs. No product, shared compose, PostgreSQL setting, role or TTL change.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,mkdirSync,rmSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SCALE1000_API_TREE,verifyDormantScale1000Routing,createScale1000ConstructorAudit} from '../board-prototype/scale06-1000-pinned-audit.mjs';
import {auditCurrentOneRoom,guardedOneRoomPreflight,PHASES,PROOFS} from '../board-prototype/scale06-one-room-budget-preflight.mjs';
import {checkConnectionBudgetPlan} from '../board-prototype/scale06-connection-budget-plan.mjs';

const env=process.env,wait=ms=>new Promise(r=>setTimeout(r,ms));
assert.equal(env.GITHUB_ACTIONS,'true');
assert.equal(env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
assert.equal(env.GITHUB_EVENT_NAME,'push');
assert.equal(env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
const mode=env.TAS_R207_BUDGETED_SERVER??'one-room';
assert.ok(['one-room','check','split-500','split-1000'].includes(mode));
const large=mode==='split-1000',split=mode==='split-500'||large,check=mode==='check';
const marker=large?'[scale06-1000-approved]':split?'[scale06-500-approved]':check?'[scale06-budgeted-fixture-check]':'[r207-one-room-smoke]';
const wf=mode==='one-room'?'r207-browser-recovery-contract.yml':'r207-scale05-preflight.yml';
assert.equal(env.GITHUB_WORKFLOW_REF,'Arthur200014/testing-hosting/.github/workflows/'+wf+'@refs/heads/tas/release-02-r2-07-board-navigation');
const message=execFileSync('git',['log','-1','--format=%B'],{encoding:'utf8'});
assert.ok(message.includes(marker));
if(mode==='one-room')assert.equal(env.TAS_R207_ONE_ROOM_SMOKE,'1');
else{
  assert.ok(!message.includes('[scale06-budget40-approved]')&&!message.includes('[r207-one-room-smoke]'));
  if(split){
    assert.equal(env.TAS_SCALE05_PROFILE,large?'scale06-1000':'scale06-500');
    assert.ok(!message.includes(large?'[scale06-500-approved]':'[scale06-1000-approved]'));
    if(large){
      const fd=execFileSync('bash',['-c','ulimit -Sn'],{encoding:'utf8'}).trim();
      assert.ok(fd==='unlimited'||(/^\d+$/.test(fd)&&Number(fd)>=8192),'BLOCKED: insufficient runner file-descriptor budget');
      console.log('SCALE06 1000 isolated fixture selected; JWT lifetime 15min; FD budget verified');
    }
    assert.equal(env.TAS_SCALE05_SERVER_ONLY,'1');
    assert.equal(env.TAS_BOARD_TEST_ONLY,'1');
    assert.equal(env.TAS_SIGNALR_RT02_TEST_ONLY,'1');
    assert.equal(env.TAS_SIGNALR_RT03_LOAD,'1');
    assert.equal(env.TAS_R207_SCALE_DIAGNOSTICS,'true');
    assert.equal(env.TAS_R207_ADMISSION_TEST,'true');
    assert.equal(env.TAS_BOARD_PARALLEL_TEST_ONLY,'1');
    assert.ok(!message.includes('[scale06-budgeted-fixture-check]'));
  }else{
    assert.ok(!message.includes('[scale06-500-approved]')&&!message.includes('[scale06-1000-approved]'));
    assert.notEqual(env.TAS_SCALE05_SERVER_ONLY,'1');
  }
  assert.equal(execFileSync('git',['rev-parse','HEAD:platform/board-prototype/r207-scale05-network.mjs'],{encoding:'utf8'}).trim(),'96925cb022b2640c34089b9fb310c38317d396b8','Reaudit changed split journal/observer lifecycle');
}
const audit=await auditCurrentOneRoom(process.cwd(),{scale1000:large});
assert.equal(audit.sourceAudit.status,'MATCHED','Existing fixture source fingerprints changed');
assert.equal(execFileSync('git',['rev-parse','HEAD:platform/src/Platform.Api'],{encoding:'utf8'}).trim(),large?SCALE1000_API_TREE:'aa94420078573517da8da42075ee08c54658426a','Reaudit changed API connection factories');
const tree=execFileSync('git',['ls-files','platform/src/Platform.Api'],{encoding:'utf8'}).trim().split('\n').filter(p=>p.endsWith('.cs'));
assert.ok(tree.length>100);
const dormant=large?createScale1000ConstructorAudit():null;
for(const path of tree){
  const source=readFileSync(path,'utf8');
  // One configured connection string in Program, direct raw callers of that
  // same string, and EF contexts borrowing existing raw connections.
  // The only alternate nonpooled strings are the maintenance admission and
  // explicitly selected offline/admin commands, not ordinary API endpoints.
  const allowedOffline=/\/(?:WorkspaceMaintenanceAdmission|WorkspaceOfflineActivation|DatabaseRoleReport)\.cs$/.test(path);
  const simplified=source.replace(/\s+/g,'');
  for(const match of simplified.matchAll(/newNpgsqlConnection\(/g)){
    const tail=simplified.slice(match.index,match.index+130);
    assert.ok(allowedOffline||tail.startsWith('newNpgsqlConnection(StartupConfiguration.GetConnectionString(')||dormant?.accept(path,tail),'Unclassified Npgsql constructor: '+path);
  }
  assert.ok(!/\b(?:new\s+NpgsqlDataSourceBuilder|NpgsqlDataSource\.Create|AddNpgsqlDataSource)\b/.test(source),'Independent data source requires inventory: '+path);
  if(/\bUseNpgsql\s*\(/.test(source))assert.ok(/\/(?:Program|ScopedBoardWriteFence|WorkspaceOfflineActivation)\.cs$/.test(path),'Unclassified EF connection source: '+path);
}
if(large)assert.ok(dormant.complete(),'Reaudited dormant constructors changed');
const dir=mkdtempSync(join(tmpdir(),'tas-one-room-'));
const project='tas-calendar-browser-'+env.GITHUB_RUN_ID+'-'+randomBytes(4).toString('hex');
const hex=()=>randomBytes(24).toString('hex'),b64=n=>randomBytes(n).toString('base64');
// Test-only candidate 30 per pool: two conservative pools plus the journal/setup
// overlap (12), three nonpool slots, health probe (1), and margin20 fit in 97.
// This is an upper bound, not a throughput sizing recommendation. Check actual DB.
const password=hex(),poolMax=mode==='one-room'?12:30,margin=20;
const childEnv={...env,POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests',POSTGRES_PASSWORD:password,
  JWT_SIGNING_KEY:b64(48),STUDENT_CODE_PEPPER:b64(48),TAS_REAL_TEST_PASSWORD:hex(),
  TAS_BOARD_SIGNING_KEY:b64(32),TAS_BOARD_SCENE_ROOT_KEY:b64(32),
  API_PORT:'18081',CORS_ALLOWED_ORIGIN:'http://127.0.0.1:8767',
  TAS_REAL_COMPOSE_PROJECT:project,TAS_REAL_API:'http://127.0.0.1:18081',TAS_REAL_SITE:'http://127.0.0.1:8767',
  TAS_SIGNALR_RT02_TEST_ONLY:'1',TAS_BOARD_PERMIT_LIFETIME_SECONDS:'120',
  ...(mode==='one-room'?{}:{STUDENT_SESSION_RATE_LIMIT:'100',STUDENT_SESSION_RATE_WINDOW_SECONDS:'60'}),
  ...(large?{JWT_LIFETIME_MINUTES:'15'}:{}),
  BOARD_TEST_DATABASE_URL:'postgres://platform_tests:'+password+'@127.0.0.1:15439/platform_tests'};
const connection='Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+password+';Maximum Pool Size='+poolMax+';Minimum Pool Size=0';
// The image enters via /bin/sh, which strips dotted environment names.
// ASP.NET Core loads this environment-specific file in the disposable API only;
// keep the ordinary entrypoint, automatic migration and all application settings.
const loggingPath=join(dir,'appsettings.IntegrationTests.json');
const loggingTarget='/app/appsettings.IntegrationTests.json';
const loggingConfig={Logging:{Console:{FormatterName:'json',FormatterOptions:{IncludeScopes:true}},
  LogLevel:{'Microsoft.AspNetCore.SignalR.Internal.DefaultHubDispatcher':'Trace',
    'Microsoft.AspNetCore.SignalR.HubConnectionContext':'Debug',
    'Microsoft.AspNetCore.Http.Connections.Internal.Transports.WebSocketsTransport':'Debug'}}};
writeFileSync(loggingPath,JSON.stringify(loggingConfig),{mode:0o644});
const override=join(dir,'fixture.json');
writeFileSync(override,JSON.stringify({services:{
  db:{restart:'no',ports:['127.0.0.1:15439:5432'],networks:{default:{aliases:['test-db']}}},
  migrate:{environment:{Database__ConnectionString:connection}},
  'teacher-bootstrap':{environment:{Database__ConnectionString:connection}},
  api:{restart:'no',volumes:[{type:'bind',source:loggingPath,target:loggingTarget,read_only:true,bind:{create_host_path:false}}],environment:{Database__ConnectionString:connection,ASPNETCORE_ENVIRONMENT:'IntegrationTests',
    BoardPrototype__Enabled:'true',BoardPrototype__PermitLifetimeSeconds:'120',
    BoardPrototype__SigningKey:childEnv.TAS_BOARD_SIGNING_KEY,BoardPrototype__SceneRootKey:childEnv.TAS_BOARD_SCENE_ROOT_KEY,
    Cors__AllowedOrigins__1:'http://127.0.0.1:8768',BoardSignalR__Enabled:'true',
    BoardSignalR__PreviewDiagnostics:'true',BoardSignalR__AdmissionTest:'true',BoardSignalR__Scale1000Fixture:large?'true':'false'}}
}}),{mode:0o600});
const prefix=['compose','--env-file','.env.example','-p',project,'-f','compose.yaml','-f',override,'--profile','admin'];
const capture=(...args)=>execFileSync('docker',[...prefix,...args],{env:childEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const run=(...args)=>execFileSync('docker',[...prefix,...args],{env:childEnv,stdio:'inherit'});
const reportPath=split?'test-results/scale05-server.json':'test-results/r207-one-room-smoke.json';
let phase='config',dbStarted=false,workStarted=false,smokeStarted=false,cleanup=false,decision=null,settings=null,fail=null,previewTransport=null,fixtureLoggingVerified=false;
function oneLoopbackPort(ports,published,target){
  assert.equal(ports?.length,1);const p=ports[0];
  assert.ok(p.host_ip==='127.0.0.1'&&Number(p.published)===published&&Number(p.target)===target,'Fixture port not loopback');
}
try{
  const cfg=JSON.parse(capture('config','--format','json'));
  assert.equal(cfg.name,project);
  if(large)verifyDormantScale1000Routing(cfg,childEnv);
  assert.equal(String(cfg.services.api.environment.BoardSignalR__Scale1000Fixture),large?'true':'false');
  assert.equal(cfg.services.api.environment.ASPNETCORE_ENVIRONMENT,'IntegrationTests');
  const logMount=cfg.services.api.volumes?.filter(v=>v.target===loggingTarget)??[];
  assert.equal(logMount.length,1);assert.equal(logMount[0].type,'bind');
  assert.equal(logMount[0].source,loggingPath);assert.equal(logMount[0].read_only,true);
  assert.ok(!cfg.services.api.command&&!cfg.services.api.entrypoint,'Ordinary entrypoint must remain unchanged');
  if(large)assert.equal(String(cfg.services.api.environment.Jwt__LifetimeMinutes),'15');
  for(const name of ['api','migrate','teacher-bootstrap'])assert.ok(cfg.services[name].environment.Database__ConnectionString===connection,'Pool cap missing in '+name);
  oneLoopbackPort(cfg.services.db.ports,15439,5432);oneLoopbackPort(cfg.services.api.ports,18081,8080);
  assert.ok(!cfg.networks.default.external&&!cfg.volumes['postgres-data'].external);
  for(const name of ['db','api','migrate','teacher-bootstrap'])assert.ok(!cfg.services[name].network_mode&&!cfg.services[name].privileged&&!cfg.services[name].container_name);
  phase='build';
  run('build','migrate','teacher-bootstrap','api');
  // Read the actual resolved dependency from the built disposable image, with
  // no DB or API running. EF PG v10.0.0 ExistsAsync uses the configured
  // relational connection; CreateAdminConnection is nonpooled, DataSourceManager
  // has at most one configured data source. Count EF and raw pools separately
  // even where Npgsql canonicalizes them into the same shared pool.
  const deps=JSON.parse(capture('run','--rm','--no-deps','--entrypoint','cat','migrate','/app/Platform.Api.deps.json'));
  assert.ok(Object.hasOwn(deps.libraries,'Npgsql.EntityFrameworkCore.PostgreSQL/10.0.0')&&Object.hasOwn(deps.libraries,'Npgsql/10.0.0'),'Resolved Npgsql version not audited');
  phase='db-only';
  dbStarted=true;run('up','-d','--wait','db');
  const dbId=capture('ps','-q','db');assert.match(dbId,/^[a-f0-9]{12,64}$/);
  assert.equal(execFileSync('docker',['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',dbId],{encoding:'utf8'}).trim(),project);
  let ready=false;
  for(let n=0;n<30;n++){
    const check=spawnSync('docker',[...prefix,'exec','-T','db','pg_isready','-h','127.0.0.1','-U','platform_tests','-d','platform_tests'],{env:childEnv,stdio:'ignore'});
    if(check.status===0){ready=true;break;}await wait(1000);
  }
  assert.ok(ready,'Disposable PostgreSQL TCP startup incomplete');
  const sql="SELECT current_setting('max_connections'),current_setting('superuser_reserved_connections'),current_setting('reserved_connections'),current_database(),current_user,(SELECT count(*) FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid())";
  const values=capture('exec','-T','db','psql','-v','ON_ERROR_STOP=1','-At','-F','|','-U','platform_tests','-d','platform_tests','-c',sql).split('|');
  assert.equal(values.length,6);assert.equal(values[3],'platform_tests');assert.equal(values[4],'platform_tests');
  assert.ok(values.slice(0,3).every(v=>/^\d+$/.test(v))&&/^\d+$/.test(values[5])&&Number(values[5])<=1,'Unexpected client before admission');
  settings={capacity:Number(values[0]),superuserReserved:Number(values[1]),reserved:Number(values[2]),safetyMargin:margin};
  // Migration/bootstrap never overlap the API. The split journal is closed
  // before the relay/ordinary observer starts; charge it only in journal-setup.
  // For the local browser check it remains alive through ordinary/cleanup.
  const phaseNames=split?['migration','bootstrap','api-prepare','journal-setup','ordinary','cleanup']:PHASES;
  const plans=phaseNames.map(name=>{
    const journal=split?name==='journal-setup':name==='ordinary'||name==='cleanup';
    const browserOrObserver=name==='ordinary'||name==='cleanup';
    const processGroups=[{processCount:1,processSlots:[1],pools:[{allocation:1,maxConnections:poolMax},{allocation:2,maxConnections:poolMax}]}];
    if(journal)processGroups.push({processCount:1,processSlots:[2],pools:[{allocation:3,maxConnections:12}]});
    // 3 conservatively covers observer plus transient clients during browser work;
    // 2 covers maintenance/admin/psql during sequential preparation.
    const unpooled=browserOrObserver?3:2;
    return {phase:name,plan:{...settings,processGroups,
      nonPool:{maxConnections:unpooled,allocations:[{allocation:4,maxConnections:unpooled}]},
      otherClients:{maxConnections:1,allocations:[{allocation:5,maxConnections:1}]}}};
  });
  const splitPlans=['migration','bootstrap','api-prepare','journal-setup','ordinary','cleanup'].map(name=>{
    const groups=[{processCount:1,processSlots:[1],pools:[{allocation:1,maxConnections:poolMax},{allocation:2,maxConnections:poolMax}]}];
    if(name==='journal-setup')groups.push({processCount:1,processSlots:[2],pools:[{allocation:3,maxConnections:12}]});
    return {phase:name,plan:{...settings,processGroups:groups,nonPool:{maxConnections:2,allocations:[{allocation:4,maxConnections:2}]},otherClients:{maxConnections:1,allocations:[{allocation:5,maxConnections:1}]}}};
  });
  const candidateSplit=mode==='one-room'?null:splitPlans.map(x=>({phase:x.phase,budget:checkConnectionBudgetPlan(x.plan)}));
  if(candidateSplit)assert.ok(candidateSplit.every(x=>x.budget.status==='PASS_DECLARED_BUDGET_PLAN'),'Split budget exceeds actual ordinary slots');
  phase='budget';
  const verified=Object.fromEntries(PROOFS.map(k=>[k,true]));
  const start=async()=>{
    workStarted=true;
    console.log('FIXTURE_BUDGET_ADMITTED '+JSON.stringify({mode,settings,perNpgsqlPool:poolMax,phaseClientCeilings:Object.fromEntries(plans.map(x=>[x.phase,checkConnectionBudgetPlan(x.plan).allocatedOrdinarySlots-margin])),candidateSplit,margin}));
    phase='migration';run('run','--rm','--no-deps','migrate');
    phase='bootstrap';
    for(const side of ['north','south']){
      childEnv.TEACHER_BOOTSTRAP_WORKSPACE='tas-calendar-'+side;
      childEnv.TEACHER_BOOTSTRAP_EMAIL='calendar-'+side+'@example.invalid';
      childEnv.TEACHER_BOOTSTRAP_PASSWORD=childEnv.TAS_REAL_TEST_PASSWORD;
      run('run','--rm','--no-deps','teacher-bootstrap');
    }
    run('exec','-T','db','psql','-v','ON_ERROR_STOP=1','-U','platform_tests','-d','platform_tests','-c',
      "INSERT INTO platform.\"Programs\" (\"Id\",\"WorkspaceId\",\"Code\",\"DisplayName\",\"IsActive\",\"CreatedAt\") SELECT gen_random_uuid(),\"Id\",'TEST-MATH','Учебная математика',true,NOW() FROM platform.\"Workspaces\" WHERE \"Slug\" IN ('tas-calendar-north','tas-calendar-south')");
    assert.equal(capture('ps','--status','running','--services'),'db','Administrative processes must finish before API');
    phase='api';
    run('up','-d','--no-deps','api');
    ready=false;
    for(let n=0;n<45;n++){
      try{const response=await fetch(childEnv.TAS_REAL_API+'/health/ready',{signal:AbortSignal.timeout(3000),redirect:'error'});if(response.ok){ready=true;await response.body?.cancel();break;}await response.body?.cancel();}catch{}
      await wait(2000);
    }
    assert.ok(ready,'Isolated API readiness failed');
    // Read only the static non-secret fixture settings inside the running API
    // container. Actual emitted dispatch/return events remain the final gate.
    assert.deepEqual(JSON.parse(capture('exec','-T','api','cat',loggingTarget)),loggingConfig);
    fixtureLoggingVerified=true;
    assert.equal(capture('ps','-q','db'),dbId,'Database instance changed');
    assert.deepEqual(capture('ps','--status','running','--services').split('\n').sort(),['api','db']);
    phase=split?'split-server':'ordinary-smoke';smokeStarted=true;
    const browserEnv={...childEnv,TAS_R207_ONE_ROOM_SMOKE:'1',TAS_ONE_ROOM_MAX_CLIENTS:String(2*poolMax+16)};
    for(const key of ['JWT_SIGNING_KEY','STUDENT_CODE_PEPPER','TAS_BOARD_SIGNING_KEY','TAS_BOARD_SCENE_ROOT_KEY'])delete browserEnv[key];
    if(split){
      delete browserEnv.TAS_R207_ONE_ROOM_SMOKE;
      const server=spawnSync(process.execPath,['platform/board-prototype/r207-scale05-network.mjs','server'],{env:browserEnv,stdio:'inherit'});
      assert.equal(server.status,0,'Private server route failed');
    }else{
      const smoke=spawnSync(process.execPath,['platform/board-prototype/scale06-one-room-smoke.mjs'],{env:browserEnv,stdio:'inherit'});
      assert.equal(smoke.status,0,'Ordinary browser smoke failed');
    }
  };
  if(split){
    decision={scope:large?'SPLIT_1000_FIXTURE_ONLY':'SPLIT_500_FIXTURE_ONLY',status:'BLOCKED',startInvocations:0,phases:candidateSplit};
    assert.ok(candidateSplit.every(x=>x.budget.status==='PASS_DECLARED_BUDGET_PLAN'));
    decision.startInvocations++;
    await start();
    decision.status='PASS_DECLARED_SPLIT_FIXTURE_BUDGET';
  }else{
    decision=await guardedOneRoomPreflight({plans,verified},start);
    assert.equal(decision.status,'PASS_DECLARED_ONE_ROOM_PREFLIGHT','One-room budget or continuation rejected');
    if(candidateSplit)decision.candidateSplit=candidateSplit;
  }
  assert.equal(decision.startInvocations,1);
}catch(e){fail={phase,type:e?.name??'Error',message:e?.message?.startsWith('Unclassified')?e.message:'See failing step and bounded evidence'};console.error('ONE_ROOM_FAILED '+JSON.stringify(fail));}
finally{
  if(split||smokeStarted){
    mkdirSync('test-results',{recursive:true});
    // Preserve the original collector's merged stdout/stderr and pipeline
    // failure semantics; never print raw API logs or credentials.
    const filtered=spawnSync('bash',['-c','set -o pipefail; "$@" 2>&1 | python3 platform/scripts/r207-scale-api-errors.py','fixture-log-collector','docker',...prefix,'logs','--no-color','--no-log-prefix','--timestamps','--tail=all','api'],{env:childEnv,timeout:90000,maxBuffer:16*1024*1024});
    let collected={source:'structured-api-failures',collectionFailed:true};
    if(filtered?.status===0)try{collected=JSON.parse(filtered.stdout);}catch{}
    previewTransport={...(collected.previewTransport??{collectionFailed:true}),fixtureLoggingVerified};
    if(split)writeFileSync('test-results/scale05-api-errors.json',JSON.stringify({...collected,previewTransport}));
  }
  try{
    run('down','-v','--remove-orphans');
    const remaining=(args)=>execFileSync('docker',args,{encoding:'utf8'}).trim();
    cleanup=!remaining(['ps','-aq','--filter','label=com.docker.compose.project='+project])&&
      !remaining(['volume','ls','-q','--filter','label=com.docker.compose.project='+project])&&
      !remaining(['network','ls','-q','--filter','label=com.docker.compose.project='+project]);
  }catch{cleanup=false;}
  rmSync(dir,{recursive:true,force:true});
  mkdirSync('test-results',{recursive:true});
  let report={status:smokeStarted?'FAIL':'BLOCKED',partial:false,phases:[]};
  if(existsSync(reportPath))try{report=JSON.parse(readFileSync(reportPath,'utf8'));}catch{}
  report.fixture={mode,sourceAudit:audit.sourceAudit,settings,decision,workStarted,smokeStarted,cleanup,failure:fail};
  if(!split&&smokeStarted)report.previewTransport=previewTransport??{collectionFailed:true};
  if(split){
    const good=!!decision&&decision.status==='PASS_DECLARED_SPLIT_FIXTURE_BUDGET'&&decision.startInvocations===1&&!fail&&cleanup&&Array.isArray(report.connectionBudget?.samples)&&report.connectionBudget.samples.length>0&&report.connectionBudget.omitted===0&&Array.isArray(report.connectionBudget.failures)&&report.connectionBudget.failures.length===0&&report.connectionBudget.samples.every(x=>x.pg.clientBackends+margin<=x.pg.maxConnections-x.pg.superuserReserved-x.pg.reserved);
    report.fixture.status=good?'PASS_SPLIT_FIXTURE_ONLY':'FAIL_OR_BLOCKED_SPLIT_FIXTURE';
  }else if(fail||!cleanup||report.partial||report.status!=='PASS_ONE_ROOM_SMOKE')report.status=smokeStarted?'FAIL':'BLOCKED';
  writeFileSync(reportPath+'.tmp',JSON.stringify(report,null,2));renameSync(reportPath+'.tmp',reportPath);
  console.log('ONE_ROOM_FINAL '+JSON.stringify({status:split?report.fixture.status:report.status,cleanup,workStarted,smokeStarted,phase:fail?.phase??null,renewal:report.renewal??null,ink:report.observedUpdates??null}));
  if(split?report.fixture.status!=='PASS_SPLIT_FIXTURE_ONLY':report.status!=='PASS_ONE_ROOM_SMOKE')process.exitCode=1;
}
