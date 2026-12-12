// One native planned room handoff, never Compose admission. Ordinary hosted user only.
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, mkdir, readFile, readdir, stat, realpath, open, rm} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';
import {createFixture,verifyFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {createTwoRoomSeed,prepareNativeTwoRoomInputs} from './scale07-handoff-inputs.mjs';
import {requireCheckpointRoute} from './scale07-checkpoint-tail-contract.mjs';
import {runPlannedHandoffScenario} from './scale07-handoff-driver.mjs';
import {terminateOwned,live as ownLive,HOST_SHUTDOWN_MS,EXIT_OBSERVATION_MS} from './scale07-owned-lifecycle.mjs';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter} from './postgres.mjs';

const need=(x,code)=>{if(!x)throw Error(code);};
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const report=Object.fromEntries(['runner','toolchain','sourcePins','privateCluster','dbBinding','migration','seed','budgetA','apiA','budgetB','apiB','journal','browserInputs','criterion','cleanup'].map(k=>[k,'NOT_RUN']));
let stage='runner',failure=null,root,identity,pgChild,site,browser,journal,cleanupUncertain=false;
const children=[];
const exec=promisify(execFile);
const allowedOrigins=['http://127.0.0.1:18081','http://127.0.0.1:18082'];
const pgBin='/usr/lib/postgresql/16/bin';
const port=15439;
const fixture=createFixture();
const seed=createTwoRoomSeed(fixture);
const planned=verifyFixture(fixture);
const pass=()=>{report[stage]='PASS';console.log('NATIVE_STAGE '+stage+'=PASS');};
const step=s=>{stage=s;};
const hash=x=>createHash('sha256').update(x).digest('hex');
const password=fixture.compose.services.db.environment.POSTGRES_PASSWORD;
const conn=fixture.compose.services.migrate.environment.Database__ConnectionString.replace('Host=test-db;Port=5432;','Host=127.0.0.1;Port=15439;');
const uri='postgres://platform_tests:'+password+'@127.0.0.1:15439/platform_tests';
const baseEnv=()=>({PATH:process.env.PATH,HOME:join(root,'home'),LANG:'C.UTF-8',DOTNET_CLI_HOME:join(root,'home'),DOTNET_NOLOGO:'1',DOTNET_CLI_TELEMETRY_OPTOUT:'1'});
let data,socket,adminUser,pgStart,systemId,dll;
const lifecycleRecords=new Map();
const reportStop=(label,r)=>console.log('NATIVE_PROCESS_EXIT '+JSON.stringify({label,mode:r.mode,elapsedMs:r.elapsedMs,exitCode:r.exitCode,signal:r.signal,requested:r.requested,fallback:r.fallback,gone:r.gone,clean:r.clean,crash:r.crash}));
async function run(command,args,env,code,timeout=90000){
  try{const r=await exec(command,args,{cwd:command==='dotnet'&&dll?dirname(dll):repo,env,timeout,maxBuffer:2*1024*1024,killSignal:'SIGTERM'});return r.stdout;}
  catch(e){if(e.killed||e.signal)cleanupUncertain=true;throw Error(code);}
}
async function child(command,args,env,name){
  const out=await open(join(root,name+'.log'),constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600);
  try{
    const c=spawn(command,args,{cwd:command==='dotnet'&&dll?dirname(dll):repo,env,stdio:['ignore',out.fd,out.fd]});
    c.on('error',()=>{c.failed=true;});
    children.push(c);
    await new Promise((ok,bad)=>{c.once('spawn',ok);c.once('error',()=>bad(Error('PROCESS_SPAWN_FAILED')));});
    return c;
  }finally{await out.close();}
}
async function stop(c,mode='graceful',signal='SIGTERM'){
  const r=await terminateOwned(c,children,mode,signal);
  lifecycleRecords.set(c,r);return r;
}
async function free(p){
  const server=createServer();
  await new Promise((ok,bad)=>{server.once('error',()=>bad(Error('LOOPBACK_PORT_UNAVAILABLE')));server.listen(p,'127.0.0.1',()=>server.close(e=>e?bad(Error('LOOPBACK_PROBE_FAILED')):ok()));});
}
async function trusted(path){
  const s=await stat(path);need(s.isFile()&&s.uid===0&&!(s.mode&0o022),'POSTGRES_TOOL_UNTRUSTED');
}
async function query(config,fn){
  const c=new pg.Client({...config,connectionTimeoutMillis:3000,query_timeout:10000,statement_timeout:10000});
  try{await c.connect();return await fn(c);}finally{await c.end();}
}
const admin=()=>({host:socket,port,user:adminUser,database:'postgres'});
const app=()=>({connectionString:uri});
async function owned(){
  need(ownLive(pgChild),'PRIVATE_DB_PROCESS_LOST');
  const pid=(await readFile(join(data,'postmaster.pid'),'utf8')).split('\n');
  need(Number(pid[0])===pgChild.pid&&pid[1]===data&&Number(pid[3])===port,'PRIVATE_DB_PID_MISMATCH');
  const r=await query(admin(),async c=>(await c.query("SELECT current_setting('data_directory') AS data, current_setting('port')::int AS port, current_setting('listen_addresses') AS listen, current_setting('unix_socket_directories') AS socket, current_setting('server_version_num')::int AS version, pg_postmaster_start_time()::text AS started, (pg_control_system()).system_identifier::text AS id, current_setting('max_connections')::int AS capacity, current_setting('superuser_reserved_connections')::int AS super, current_setting('reserved_connections')::int AS reserved")).rows[0]);
  need(r.data===data&&r.port===port&&r.listen==='127.0.0.1'&&r.socket===socket&&r.version>=160000&&r.version<170000&&r.capacity===100&&r.super===3&&r.reserved===0,'PRIVATE_DB_SETTINGS_MISMATCH');
  if(systemId)need(r.id===systemId&&r.started===pgStart,'PRIVATE_DB_GENERATION_CHANGED');
  else{systemId=r.id;pgStart=r.started;}
  return r;
}
async function binding(){
  await owned();
  const r=await query(app(),async c=>(await c.query("SELECT current_user AS role,current_database() AS db,host(inet_server_addr()) AS host,inet_server_port() AS port,pg_postmaster_start_time()::text AS started,rolsuper AS superuser,rolconnlimit AS rolelimit,datconnlimit AS dblimit FROM pg_roles CROSS JOIN pg_database WHERE rolname=current_user AND datname=current_database()")).rows[0]);
  need(r.role==='platform_tests'&&r.db==='platform_tests'&&r.host==='127.0.0.1'&&r.port===port&&r.started===pgStart&&!r.superuser&&r.rolelimit===66&&r.dblimit===67,'APPLICATION_DB_BINDING_UNPROVEN');
}
async function budget(existing,existingJournal=false){
  const r=await owned();
  await binding();
  const stats=await query(admin(),async c=>(await c.query("SELECT count(*) FILTER(WHERE pid<>pg_backend_pid() AND backend_type='client backend')::int AS others,count(*) FILTER(WHERE pid<>pg_backend_pid() AND backend_type='client backend' AND (usename IS DISTINCT FROM 'platform_tests' OR datname IS DISTINCT FROM 'platform_tests'))::int AS foreign_clients FROM pg_stat_activity")).rows[0]);
  need(stats.foreign_clients===0&&stats.others<=existing*27+(existingJournal?12:0),'UNEXPECTED_DB_CONSUMERS');
  // Existing plan: 4 pools x 12 + journal 12 + 6 nonpool + observer 1 + health 1.
  // Non-superuser role and database caps are additionally enforced by this new cluster.
  const ceiling=68,ordinary=r.capacity-r.super-r.reserved;
  // allocatedOrdinarySlots ALREADY includes safetyMargin (20); remaining is
  // extra capacity AFTER that margin. Require the same exact planned peak.
  const margin=20;
  const phaseOk=planned.phases.every(p=>p.ordinary===ordinary&&p.remaining===ordinary-p.allocated&&p.remaining>=0);
  need(ordinary-ceiling>=margin&&phaseOk&&Math.max(...planned.phases.map(p=>p.allocated))===ceiling+margin,'CONNECTION_RESERVE_UNPROVEN');
  console.log('NATIVE_BUDGET '+JSON.stringify({capacity:r.capacity,superuserReserved:r.super,reserved:r.reserved,roleLimit:66,databaseLimit:67,plannedPeak:ceiling,guaranteedReserve:ordinary-ceiling,otherClients:stats.others}));
}
const apiEnv=(owner,extra={})=>{
  const e=fixture.compose.services[owner?'api_'+owner:'migrate'].environment;
  return {...baseEnv(),...e,Database__ConnectionString:conn,ASPNETCORE_URLS:owner?allowedOrigins[owner==='a'?0:1]:allowedOrigins[0],Logging__LogLevel__Default:'Warning',Logging__LogLevel__Microsoft:'Warning',...(owner?{BoardSignalR__PlannedRoomHandoff:'true'}:{}),...extra};
};
async function ready(c,origin){
  for(let i=0;i<120;i++){
    need(ownLive(c),'API_PROCESS_EXITED');
    try{const r=await fetch(origin+'/health/migrations',{redirect:'error',signal:AbortSignal.timeout(1000)});if(r.ok){const q=await fetch(origin+'/health/ready',{redirect:'error',signal:AbortSignal.timeout(1000)});if(q.ok)return;}}catch{}
    await delay(500);
  }
  throw Error('API_NOT_READY');
}
async function closeResources(){
  let ok=!cleanupUncertain;
  if(browser)try{await browser.close();}catch{ok=false;}
  if(site)try{await new Promise((res,rej)=>site.httpServer.close(e=>e?rej(e):res()));}catch{ok=false;}
  if(journal)try{await journal.close();}catch{ok=false;}
  for(const c of children.slice().reverse())try{
    const previous=lifecycleRecords.get(c);
    const r=previous?.gone&&!ownLive(c)?previous:await stop(c,'cleanup',c===pgChild?'SIGINT':'SIGTERM');
    reportStop(c===pgChild?'postgres-cleanup':'api-cleanup',r);
    if(!r.gone||(c===pgChild&&!r.clean))ok=false;
  }catch{ok=false;}
  // Disposal is independent of graceful-stop acceptance. A confirmed killed
  // API no longer owns resources; DB still must stop cleanly.
  if(children.some(c=>ownLive(c)))ok=false;
  if(apiA||apiB)try{await free(18081);await free(18082);}catch{ok=false;}
  if(root&&ok){
    try{
      const s=await stat(root);need(s.dev===identity.dev&&s.ino===identity.ino&&s.uid===process.getuid()&&!(s.mode&0o077),'PRIVATE_ROOT_CHANGED');
      if(pgChild){need(!ownLive(pgChild)&&pgChild.exitCode===0,'PRIVATE_DB_STILL_RUNNING');try{await stat(join(data,'postmaster.pid'));throw Error('POSTMASTER_PID_REMAINS');}catch(e){if(e.code!=='ENOENT')throw e;}}
      await rm(root,{recursive:true,force:false});
      try{await stat(root);ok=false;}catch(e){if(e.code!=='ENOENT')ok=false;}
    }catch{ok=false;}
  }
  return ok;
}
let apiA,apiB;
// Exact private coordinator command, using the same tested C# transaction
// primitive. One nonpooled connection, serialized with the runner's probes.
async function coordinator(args,extra={}){
  await binding();
  const stdout=await run('dotnet',[dll,'--scale07-handoff-fixture',...args],apiEnv('a',{SCALE07_NATIVE_HANDOFF_FIXTURE:'1',...extra}),'HANDOFF_COORDINATOR_FAILED',25000);
  const receipts=stdout.split('\n').filter(l=>l.startsWith('SCALE07_HANDOFF_RECEIPT '));
  need(receipts.length===1,'HANDOFF_RECEIPT_MISSING');
  return JSON.parse(receipts[0].slice('SCALE07_HANDOFF_RECEIPT '.length));
}
async function ownerBindingsDrained(room){
  const prefix='SCALE07_ROOM_BINDINGS '+hash(room.workspace+'|'+room.board)+' 1 ';
  for(let i=0;i<100;i++){
    need(ownLive(apiA)&&ownLive(apiB),'API_PROCESS_EXITED');
    const lines=(await readFile(join(root,'api-a.log'),'utf8')).split('\n').filter(l=>l.startsWith(prefix));
    const joins=lines.filter(l=>l.slice(prefix.length).startsWith('join '));
    const leaves=lines.filter(l=>l.slice(prefix.length).startsWith('leave '));
    if(joins.length===6&&leaves.length===6&&lines.at(-1)===prefix+'leave 0')return;
    need(joins.length<=6&&leaves.length<=6,'OLD_BINDING_COUNT_INVALID');
    await delay(50);
  }
  throw Error('OLD_SERVER_BINDINGS_NOT_DRAINED');
}
async function journalFingerprint(room){
  return query(app(),async c=>{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try{
      const data=[];
      for(const [table,order] of [['board_heads','revision'],['board_frames','seq'],['board_checkpoints','base'],['board_receipts','kind,actor,message_id'],['board_files','id']]){
        const rows=(await c.query('SELECT * FROM tas_board_rt02_test.'+table+' WHERE workspace=$1 AND board=$2 ORDER BY '+order,[room.workspace,room.board])).rows;
        data.push(rows);
      }
      await c.query('COMMIT');return hash(JSON.stringify(data));
    }catch(e){await c.query('ROLLBACK');throw e;}
  });
}
async function rejectStaleJoin(permit){
  // Real ordinary Hub handshake on the still-running original loopback API.
  // Never emit the permit or raw frames to the log.
  await new Promise((ok,bad)=>{
    const ws=new WebSocket('ws://127.0.0.1:18081/hubs/board-rt01'),rs=String.fromCharCode(30);
    let joined=false,denied=false,done=false;
    const finish=e=>{if(done)return;done=true;clearTimeout(timer);try{ws.close();}catch{}e?bad(Error('STALE_OWNER_JOIN_NOT_REJECTED')):ok();};
    const timer=setTimeout(()=>finish(true),8000);
    ws.addEventListener('open',()=>ws.send(JSON.stringify({protocol:'json',version:1})+rs));
    ws.addEventListener('message',e=>{
      try{
        need(typeof e.data==='string','STALE_JOIN_FRAME');
        for(const raw of e.data.split(rs).filter(Boolean)){
          const m=JSON.parse(raw);
          if(!joined){need(!m.error&&m.type===undefined,'STALE_JOIN_HANDSHAKE');joined=true;ws.send(JSON.stringify({type:1,invocationId:'1',target:'Join',arguments:[permit]})+rs);}
          else if(m.type===3&&m.invocationId==='1'){
            need(typeof m.error==='string'&&m.error.includes('ROOM_OWNER_CHANGED')&&!m.result,'STALE_JOIN_ACCEPTED');
            denied=true;ws.close();
          }
        }
      }catch{finish(true);}
    });
    ws.addEventListener('error',()=>finish(true));
    ws.addEventListener('close',()=>finish(!denied));
  });
}
try{
  const checkpointTail=process.env.SCALE07_CHECKPOINT_TAIL==='1';
  need(checkpointTail||process.env.SCALE07_CHECKPOINT_TAIL===undefined,'CHECKPOINT_VARIANT_INVALID');
  need(process.platform==='linux'&&process.arch==='x64'&&process.getuid()!==0&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GITHUB_REPOSITORY==='Arthur200014/testing-hosting'&&process.env.GITHUB_RUN_ATTEMPT==='1','RUNNER_SCOPE_UNPROVEN');
  if(checkpointTail)requireCheckpointRoute(process.env,JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,'utf8')));
  else need(process.env.GITHUB_REF==='refs/heads/ci/scale07-native-functional-once-20261211','RUNNER_SCOPE_UNPROVEN');
  need((await readFile('/etc/os-release','utf8')).includes('VERSION_ID="24.04"'),'RUNNER_IMAGE_MISMATCH');
  pass();
  step('toolchain');
  const runnerTemp=await realpath(process.env.RUNNER_TEMP);
  need(runnerTemp.startsWith('/home/runner/')||runnerTemp.startsWith('/mnt/'),'RUNNER_TEMP_UNPROVEN');
  root=await mkdtemp(join(runnerTemp,'scale07-native-'));
  identity=await stat(root);need(identity.uid===process.getuid()&&!(identity.mode&0o077),'PRIVATE_ROOT_UNPROVEN');
  await mkdir(join(root,'home'),{mode:0o700});
  data=join(root,'pgdata');socket=join(root,'sock');await mkdir(socket,{mode:0o700});
  adminUser=(await run('/usr/bin/id',['-un'],baseEnv(),'RUNNER_USER_UNPROVEN',5000)).trim();
  need(/^[a-z][a-z0-9_-]{0,30}$/.test(adminUser)&&adminUser!=='platform_tests','RUNNER_USER_UNPROVEN');
  for(const binary of ['initdb','postgres'])await trusted(join(pgBin,binary));
  for(const p of [port,18081,18082,8768])await free(p);
  need(typeof process.env.SCALE07_NATIVE_PUBLISH==='string','PUBLISH_PATH_UNPROVEN');
  const publish=await realpath(process.env.SCALE07_NATIVE_PUBLISH);
  need(publish.startsWith(runnerTemp+'/'),'PUBLISH_PATH_UNPROVEN');
  dll=join(publish,'Platform.Api.dll');await stat(dll);
  const deps=JSON.parse(await readFile(join(publish,'Platform.Api.deps.json'),'utf8')).libraries;
  need(['Npgsql/10.0.0','Npgsql.EntityFrameworkCore.PostgreSQL/10.0.0','Microsoft.EntityFrameworkCore/10.0.0'].every(k=>Object.hasOwn(deps,k)),'DEPENDENCY_PINS_UNPROVEN');
  const config=JSON.parse(await readFile(join(publish,'appsettings.json'),'utf8'));
  need(!Object.keys(config).some(k=>/shutdown|hostoptions/i.test(k))&&!Object.values(fixture.compose.services).some(s=>Object.keys(s.environment??{}).some(k=>/shutdown|hostoptions/i.test(k))),'HOST_SHUTDOWN_OVERRIDE');
  console.log('NATIVE_SHUTDOWN_POLICY '+JSON.stringify({hostDefaultMs:HOST_SHUTDOWN_MS,exitObservationMs:EXIT_OBSERVATION_MS,configurationChanged:false}));
  pass();
  step('sourcePins');
  const expectedSource=process.env.SCALE07_HANDOFF_SHA;
  need(/^[a-f0-9]{40}$/.test(expectedSource??'')&&(await run('git',['rev-parse','HEAD'],baseEnv(),'SOURCE_SHA_UNPROVEN',5000)).trim()===expectedSource,'SOURCE_SHA_UNPROVEN');
  const sourcePaths=['platform/src/Platform.Api','platform/tests/Platform.Api.IntegrationTests','platform/board-prototype','platform/scripts'];
  await run('git',['diff','--quiet','HEAD','--',...sourcePaths],baseEnv(),'SOURCE_DIRTY',5000);
  need((await run('git',['ls-files','--others','--exclude-standard','--',...sourcePaths],baseEnv(),'SOURCE_UNTRACKED',5000)).trim()==='','SOURCE_UNTRACKED');
  pass();
  step('privateCluster');
  await run(join(pgBin,'initdb'),['-D',data,'--username='+adminUser,'--auth-local=peer','--auth-host=scram-sha-256','--no-locale','--encoding=UTF8'],baseEnv(),'INITDB_FAILED');
  pgChild=await child(join(pgBin,'postgres'),['-D',data,'-p',String(port),'-c','listen_addresses=127.0.0.1','-c','unix_socket_directories='+socket,'-c','unix_socket_permissions=0700','-c','max_connections=100','-c','superuser_reserved_connections=3','-c','reserved_connections=0','-c','password_encryption=scram-sha-256'],baseEnv(),'postgres');
  let readyDb=false;
  for(let i=0;i<60;i++){need(ownLive(pgChild),'PRIVATE_DB_PROCESS_EXITED');try{await owned();readyDb=true;break;}catch{}await delay(250);}
  need(readyDb,'PRIVATE_DB_START_UNPROVEN');
  await query(admin(),async c=>{
    need(/^[a-f0-9]{48}$/.test(password),'SYNTHETIC_PASSWORD_INVALID');
    await c.query("CREATE ROLE platform_tests LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 66 PASSWORD '"+password+"'");
    await c.query('CREATE DATABASE platform_tests OWNER platform_tests CONNECTION LIMIT 67');
  });pass();
  step('dbBinding');await binding();pass();
  step('migration');
  need(conn.startsWith('Host=127.0.0.1;Port=15439;Database=platform_tests;Username=platform_tests;')&&conn.endsWith(';Maximum Pool Size=12;Minimum Pool Size=0'),'API_DB_CONFIG_UNPROVEN');
  await run('dotnet',[dll,'--migrate'],apiEnv(null),'MIGRATION_PROCESS_FAILED',120000);
  const expected=(await readdir(join(repo,'platform/src/Platform.Api/Persistence/Migrations'))).filter(x=>/^\d{14}_.+\.cs$/.test(x)&&!x.endsWith('.Designer.cs')).map(x=>x.slice(0,-3)).sort();
  const actual=await query(app(),async c=>(await c.query('SELECT "MigrationId" FROM public."__EFMigrationsHistory" ORDER BY "MigrationId"')).rows.map(x=>x.MigrationId));
  need(expected.length>0&&JSON.stringify(actual)===JSON.stringify(expected),'MIGRATION_HISTORY_MISMATCH');pass();
  step('seed');
  await query(app(),async c=>{
    await c.query('BEGIN');
    try{
      await c.query('INSERT INTO platform."Workspaces" ("Id","Slug","IsActive","CreatedAt") VALUES ($1,$2,true,NOW())',[seed.workspace.id,seed.workspace.slug]);
      await c.query('INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt") VALUES ($1,$2,$3,$4,true,NOW())',[seed.program.id,seed.workspace.id,seed.program.code,seed.program.displayName]);
      await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}
  });
  await run('dotnet',[dll,'--bootstrap-teacher'],apiEnv(null,{TeacherBootstrap__Workspace:seed.teacherBootstrap.workspace,TeacherBootstrap__Email:seed.teacherBootstrap.email,TeacherBootstrap__Password:seed.teacherBootstrap.password}),'BOOTSTRAP_PROCESS_FAILED');
  process.env.TAS_SIGNALR_RT02_TEST_ONLY='1';
  journal=await openSignalRCompatibilityFixture(uri);await journal.close();journal=null;
  await switchSignalRFixtureWriter(uri,'socketio','signalr');
  // Real DB primitive contract, before either API starts. The test binary
  // was built from the same exact checkout; no host or production database.
  const tests=await realpath(process.env.SCALE07_HANDOFF_TEST_DLL);
  need(tests.startsWith(publish.slice(0,publish.lastIndexOf('/'))+'/')&&tests.endsWith('/Platform.Api.IntegrationTests.dll'),'TEST_BINARY_UNPROVEN');
  const contractResult=await run('dotnet',['vstest',tests,'--TestCaseFilter:FullyQualifiedName~PlannedRoomOwnershipTests'],{...baseEnv(),TEST_DATABASE_CONNECTION_STRING:conn},'ROOM_TRANSACTION_CONTRACT_FAILED',90000);
  need(/Passed:\s*2\b/.test(contractResult)||/Total tests:\s*2\b[\s\S]*Passed:\s*2\b/.test(contractResult),'ROOM_TRANSACTION_CONTRACT_UNPROVEN');
  console.log('HANDOFF_TRANSACTION_CONTRACT=PASS 2/2');
  const seeded=await coordinator(['seed',seed.rooms[0].workspace,seed.rooms[0].board,seed.rooms[1].board]);
  need(seeded.status==='seeded'&&seeded.rooms===2,'OWNER_SEED_UNPROVEN');pass();
  step('budgetA');await budget(0);pass();
  step('apiA');apiA=await child('dotnet',[dll],apiEnv('a'),'api-a');await ready(apiA,allowedOrigins[0]);pass();
  step('budgetB');await budget(1);pass();
  step('apiB');apiB=await child('dotnet',[dll],apiEnv('b'),'api-b');await ready(apiB,allowedOrigins[1]);need(ownLive(apiA)&&apiA.pid!==apiB.pid,'API_TOPOLOGY_UNPROVEN');pass();
  step('journal');await binding();journal=await openSignalRCompatibilityFixture(uri);pass();
  step('browserInputs');
  const cwd=process.cwd();process.chdir(dirname(fileURLToPath(import.meta.url)));
  try{await build({logLevel:'silent'});site=await preview({logLevel:'silent',preview:{host:'127.0.0.1',port:8768,strictPort:true}});}finally{process.chdir(cwd);}
  browser=await chromium.launch({headless:true});
  const inputs=await prepareNativeTwoRoomInputs(seed,{
    kind:'native-functional-input',seed,observeOwnerOutage:true,plannedHandoff:true,checkpointTail,
    async assertOwnedScope(){await binding();need(ownLive(apiA)&&ownLive(apiB)&&apiA.pid!==apiB.pid,'API_TOPOLOGY_UNPROVEN');},
    journal:{kind:'native-journal-input',seed,read:(...args)=>journal.read(...args)},
    async request({origin,method,path,token,body}){
      need(allowedOrigins.includes(origin)&&path.startsWith('/api/v1/')&&!path.includes('..'),'ORDINARY_API_SCOPE_INVALID');
      const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
      return {status:r.status,body:r.status===204?undefined:await r.json()};
    },
    async newPage(){const context=await browser.newContext({viewport:{width:1280,height:800}});return context.newPage();}
  });
  need(inputs.status==='NATIVE_INPUTS_READY'&&browser.contexts().length===4&&inputs.site==='http://127.0.0.1:8768','BROWSER_INPUTS_UNPROVEN');
  for(const room of inputs.rooms)for(const m of room.members)await m.page.goto(inputs.site,{timeout:90000});
  pass();
  step('criterion');
  const originalA=apiA,originalB=apiB;
  const requireBothAlive=async()=>{
    need(apiA===originalA&&apiB===originalB&&ownLive(apiA)&&ownLive(apiB)&&apiA.pid!==apiB.pid,'API_TOPOLOGY_CHANGED');
    await binding();
  };
  const result=await runPlannedHandoffScenario(inputs.rooms,{
    requireBothAlive,
    async requireDrained(room){await requireBothAlive();await ownerBindingsDrained(room);},
    async drain(room,head){
      await requireBothAlive();await budget(2,true);
      const transfer=randomUUID(),r=await coordinator(['drain',room.workspace,room.board,transfer]);
      need(r.status==='draining'&&r.transferId===transfer&&r.generation===1&&r.head===head,'DRAIN_RECEIPT_INVALID');
      await ownerBindingsDrained(room);return r;
    },
    async activate(room,receipt){
      await requireBothAlive();await ownerBindingsDrained(room);
      const r=await coordinator(['activate',room.workspace,room.board,receipt.transferId,String(receipt.head)]);
      need(r.status==='active'&&r.owner==='b'&&r.generation===2&&r.head===receipt.head&&r.transferId===receipt.transferId&&r.revision===hash('tas-planned-room-ownership:v1\n'+room.workspace+'|'+room.board+'|b|2'),'ACTIVATE_RECEIPT_INVALID');
      return {...r,at:Date.now()};
    },
    async probeStale(room,permit){
      await requireBothAlive();
      const before=await journalFingerprint(room);
      await rejectStaleJoin(permit);
      const probe=await coordinator(['probe-stale',room.workspace,room.board],{SCALE07_STALE_PERMIT:permit});
      need(probe.status==='stale-rejected'&&probe.frame===true&&probe.checkpoint===true&&probe.file===true,'STALE_WRITER_FENCE_UNPROVEN');
      need(before===await journalFingerprint(room),'STALE_WRITER_CHANGED_JOURNAL');
    }
  },{checkpointTail});
  if(checkpointTail)need(result.freshCheckpoint?.base===1&&result.freshCheckpoint?.head===3&&result.freshCheckpoint?.tail?.join(',')==='2,3','FRESH_CHECKPOINT_RESULT_MISSING');
  need(result.status==='OWNER_TRANSFER_MATCH'&&result.rooms===2&&result.members===4&&result.strokes===6&&result.closedLanes===6&&result.recoveredLanes===6&&result.survivingLanes===6&&result.ownerTransfer==='PASS','OWNER_TRANSFER_UNPROVEN');
  console.log('NATIVE_OWNER_TRANSFER '+JSON.stringify(result));
  pass();
}catch(e){
  const message=String(e?.message||'');
  failure=/^[A-Z][A-Z0-9_]{2,100}$/.test(message)?message:'UNEXPECTED_STAGE_ERROR';
  report[stage]='BLOCKED';
  console.log('NATIVE_STAGE '+stage+'=BLOCKED '+failure);
}finally{
  report.cleanup=await closeResources()?'PASS':'BLOCKED';
  console.log('NATIVE_STAGE cleanup='+report.cleanup);
}
console.log('NATIVE_RESULT '+JSON.stringify({status:!failure&&report.cleanup==='PASS'?'NATIVE_OWNER_TRANSFER_PASS':'BLOCKED',failure,stages:report,composeAcceptance:'NOT_RUN',scale08:'NOT_STARTED'}));
process.exitCode=!failure&&report.cleanup==='PASS'?0:1;
