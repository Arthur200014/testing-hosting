// One native functional scenario, never Compose admission. Ordinary hosted user only.
import {createServer as makeHttp} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {createRequire} from 'node:module';
import {closeRoomRoutes,closeBlockedRoomRoute} from './scale07-socket-interruption.mjs';
import {terminateOwned,live as ownLive} from './scale07-owned-lifecycle.mjs';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, mkdir, readFile, readdir, stat, realpath, open, rm} from 'node:fs/promises';
import {constants} from 'node:fs';
import {lstat} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {chromium} from '@playwright/test';
import {createFixture,verifyFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {createTwoRoomSeed,prepareNativeTwoRoomInputs} from './native-inputs.mjs';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter} from './postgres.mjs';

const OVERLAYS={"native-ack.mjs":"818458fc453699607299a1172edf7477cb2e104934932f0e448ae887d5595d07","native-inputs.mjs":"1ab2d905624859d95f70d2a76dbec8b8b184539dd811631e17aff15d943b5e74"};
const KNOWN=new Set(['S08_ARM','S08_BACK','S08_CANCEL','S08_COLD','S08_CONFIRM','S08_CONTEXT','S08_CUT','S08_DISABLED','S08_DOC','S08_EXIT','S08_FOCUS','S08_IFRAME','S08_INITIAL_JOIN','S08_INITIAL_SCENE','S08_INK','S08_MEMBERS','S08_NOT_EMPTY','S08_OUTAGE','S08_PENDING','S08_POINTER','S08_RESTORE','S08_RETRY','S08_SAVED','S08_SCOPE','S08_STORE',"S07_ROLE_PROOF_MISSING","S07_CLOSE_PROOF_MISSING","OBSERVATION_DEADLINE","ACK_SCOPE_NOT_CLOSED","ADMISSION_UNEXPECTED","API_DB_CONFIG_UNPROVEN","API_NOT_READY","API_ORIGIN_INVALID","API_PROCESS_EXITED","API_TOPOLOGY_UNPROVEN","APPLICATION_DB_BINDING_UNPROVEN","ASSET_COUNT","ASSET_SCOPE","BEGIN","BOARD_COLLISION","BOARD_MEMBER_UNPROVEN","BOARD_SCOPE_UNPROVEN","BOOTSTRAP_PROCESS_FAILED","BROWSER_CONTEXT_UNPROVEN","BROWSER_EVIDENCE_INVALID","BROWSER_INPUTS_UNPROVEN","BROWSER_SCENE_MISMATCH","BROWSER_SCOPE","CHECKPOINT_INVALID","CHROME_ARGUMENTS","CHROME_PATH","CHROME_VERSION","COMMIT","CONNECTION_RESERVE_UNPROVEN","CRITERION_MATCH","DEPENDENCY_PINS_UNPROVEN","DISPOSABLE_ENVIRONMENT_UNPROVEN","DOCUMENT_RELOADED","DOCUMENT_SCOPE","DOCUMENT_UNOBSERVED","DUPLICATE_STORED_OPERATION","DURABLE_ACK_MISSING","DURABLE_DUPLICATE","DURABLE_DURING_HELD","DURABLE_HEAD","ENDPOINT","ENOENT","FIXTURE_ALREADY_BOUND","FRAME_ENCODING_INVALID","FRAME_UNOBSERVED","GET","HELD_GATE_FAILED","HTTP_OUT_OF_SCOPE","INCOMPLETE_SETUP","INITDB_FAILED","INITIAL_ASSIGNMENT_UNPROVEN","INK_OBSERVATION_INCOMPLETE","INTERRUPTION_INVALID","INVALID_PREVIEW_REVISION","JOIN_COVERAGE_MISSING","JOIN_SCOPE_INVALID","JOIN_UNOBSERVED","JOURNAL_CURSOR_INVALID","JOURNAL_DECRYPT_FAILED","JOURNAL_HEAD_CHANGED","JOURNAL_HEAD_UNREACHED","JOURNAL_PAGE_LIMIT","JOURNAL_READ_IN_PROGRESS","JOURNAL_ROOM_NOT_EMPTY","JOURNAL_SCOPE_OR_SEQUENCE","JOURNAL_VIEW_INVALID","LANE_UNOBSERVED","LOCAL_INPUTS_READY","LOOPBACK_PORT_UNAVAILABLE","LOOPBACK_PROBE_FAILED","MEMBERSHIP","MIGRATION_HISTORY_MISMATCH","MIGRATION_PROCESS_FAILED","NATIVE_ASSERTION","NATIVE_BACK_PASS","NATIVE_INPUTS_READY","NODE_ENV","OLD_SOCKETS_NOT_CLOSED","OPTIONS","ORDINARY_API_UNPROVEN","ORDINARY_SETUP_FAILED","PAGE_COUNT","PAGE_RELOAD","PERMIT_SCOPE_UNPROVEN","PERMIT_UNOBSERVED","POINTER_UNOBSERVED","POINTER_WINDOW_UNOBSERVED","POST","POSTGRES_TOOL_UNTRUSTED","POSTMASTER_PID_REMAINS","PREVIOUS_STROKE_CHANGED","PRIVATE_DB_GENERATION_CHANGED","PRIVATE_DB_PID_MISMATCH","PRIVATE_DB_PROCESS_EXITED","PRIVATE_DB_PROCESS_LOST","PRIVATE_DB_SETTINGS_MISMATCH","PRIVATE_DB_START_UNPROVEN","PRIVATE_DB_STILL_RUNNING","PRIVATE_ROOT_CHANGED","PRIVATE_ROOT_UNPROVEN","PROCESS_SPAWN_FAILED","PROGRAM_SCOPE_UNPROVEN","PUBLISH_PATH_UNPROVEN","PUT","RECONNECT_INVALID","RECONNECT_JOIN_MISSING","ROLE","ROLLBACK","ROOM_BINDING","ROOM_DRIVER_INVALID","ROOM_KEY_AMBIGUOUS","ROOM_REVISION","RUNNER_IMAGE_MISMATCH","RUNNER_SCOPE_UNPROVEN","RUNNER_TEMP_UNPROVEN","RUNNER_USER_UNPROVEN","SANDBOX_NOT_PROVEN","SANDBOX_STAGE_CLOSE","SCOPE_MISPLACED","SEED_SCOPE_CHANGED","SEED_SCOPE_UNPROVEN","SEQUENCE","SESSION_INVALID","SETUP_RESPONSE","SIGINT","SIGTERM","SOCKET_CONTROL_MISSING","SOCKET_UNEXPECTED","SOURCE_PINS_UNPROVEN","SOURCE_SCOPE","STATIC_MANIFEST","STATIC_REQUEST","STATIC_SCOPE","STORED_COMPARISON_MISSING","STORED_ELEMENTS_INVALID","STUDENT_SCOPE_UNPROVEN","SUBMIT_ACK_UNOBSERVED","SUBMIT_UNOBSERVED","SYNTHETIC_PASSWORD_INVALID","TEACHER_SCOPE_UNPROVEN","TEST_OVERLAY_PIN","TRANSPORT_CHANGED","TRANSPORT_NOT_OBSERVED","TWO_ROOM_CRITERION_UNPROVEN","UNEXPECTED_DB_CONSUMERS","UNEXPECTED_STAGE_ERROR","UNEXPECTED_STORED_FILE","WORKSPACE_AMBIGUOUS"]);
const need=(x,code='NATIVE_ASSERTION')=>{if(!x)throw Error(code);};
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const report=Object.fromEntries(['runner','toolchain','sourcePins','sandbox','ack','editor','privateCluster','dbBinding','migration','seed','budgetA','apiA','budgetB','apiB','journal','browserInputs','uiOpen','offlineWrite','cancelBack','durableRetry','cleanBack','coldRead','criterion','cleanup'].map(k=>[k,'NOT_RUN']));
let stage='runner',failure=null,root,identity,pgChild,site,browser,journal,cleanupUncertain=false;
const children=[];
const exec=promisify(execFile);
const allowedOrigins=['http://127.0.0.1:18081','http://127.0.0.1:18082'];
const pgBin=join(repo,'pgsql16','bin'),tzDir=join(repo,'pgsql16','share','timezone');
const port=15439;
const fixture=createFixture();
const seed=createTwoRoomSeed(fixture);
const planned=verifyFixture(fixture);
const pass=()=>{report[stage]='PASS';console.log('NATIVE_STAGE '+stage+'=PASS');};
let expired=false;
const inTime=()=>need(!expired,'OBSERVATION_DEADLINE');
const step=s=>{inTime();stage=s;};
const password=fixture.compose.services.db.environment.POSTGRES_PASSWORD;
const conn=fixture.compose.services.migrate.environment.Database__ConnectionString.replace('Host=test-db;Port=5432;','Host=127.0.0.1;Port=15439;');
const uri='postgres://platform_tests:'+password+'@127.0.0.1:15439/platform_tests';
const baseEnv=()=>({PATH:process.env.PATH,TZ:'UTC',TZDIR:tzDir,HOME:join(root,'home'),LANG:'C.UTF-8',DOTNET_CLI_HOME:join(root,'home'),DOTNET_NOLOGO:'1',DOTNET_CLI_TELEMETRY_OPTOUT:'1'});
let data,socket,adminUser,pgStart,systemId,dll;
async function run(command,args,env,code,timeout=90000){
  inTime();try{const r=await exec(command,args,{cwd:command==='dotnet'&&dll?dirname(dll):repo,env,timeout,maxBuffer:2*1024*1024,killSignal:'SIGTERM'});return r.stdout;}
  catch(e){if(e.killed||e.signal)cleanupUncertain=true;throw Error(code);}
}
async function child(command,args,env,name){
  const out=await open(join(root,name+'.log'),constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600);
  try{
    inTime();const c=spawn(command,args,{cwd:command==='dotnet'&&dll?dirname(dll):repo,env,stdio:['ignore',out.fd,out.fd]});
    c.on('error',()=>{c.failed=true;});
    children.push(c);
    await new Promise((ok,bad)=>{c.once('spawn',ok);c.once('error',()=>bad(Error('PROCESS_SPAWN_FAILED')));});
    return c;
  }finally{await out.close();}
}
async function free(p){
  const server=createServer();
  await new Promise((ok,bad)=>{server.once('error',()=>bad(Error('LOOPBACK_PORT_UNAVAILABLE')));server.listen(p,'127.0.0.1',()=>server.close(e=>e?bad(Error('LOOPBACK_PROBE_FAILED')):ok()));});
}
async function trusted(path){
  const s=await lstat(path);need(s.isFile()&&s.uid===0&&!(s.mode&0o022),'CHROME_PATH');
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
  const r=await query(admin(),async c=>(await c.query("SELECT current_setting('data_directory') AS data, current_setting('port')::int AS port, current_setting('listen_addresses') AS listen, current_setting('unix_socket_directories') AS socket, current_setting('server_version_num')::int AS version, current_setting('TimeZone') AS tz, current_setting('log_timezone') AS ltz, pg_postmaster_start_time()::text AS started, (pg_control_system()).system_identifier::text AS id, current_setting('max_connections')::int AS capacity, current_setting('superuser_reserved_connections')::int AS super, current_setting('reserved_connections')::int AS reserved")).rows[0]);
  need(r.data===data&&r.port===port&&r.listen==='127.0.0.1'&&r.socket===socket&&r.version===160016&&r.tz==='UTC'&&r.ltz==='UTC'&&r.capacity===100&&r.super===3&&r.reserved===0,'PRIVATE_DB_SETTINGS_MISMATCH');
  if(systemId)need(r.id===systemId&&r.started===pgStart,'PRIVATE_DB_GENERATION_CHANGED');
  else{systemId=r.id;pgStart=r.started;}
  return r;
}
async function binding(){
  await owned();
  const r=await query(app(),async c=>(await c.query("SELECT current_user AS role,current_database() AS db,host(inet_server_addr()) AS host,inet_server_port() AS port,pg_postmaster_start_time()::text AS started,rolsuper AS superuser,rolconnlimit AS rolelimit,datconnlimit AS dblimit FROM pg_roles CROSS JOIN pg_database WHERE rolname=current_user AND datname=current_database()")).rows[0]);
  need(r.role==='platform_tests'&&r.db==='platform_tests'&&r.host==='127.0.0.1'&&r.port===port&&r.started===pgStart&&!r.superuser&&r.rolelimit===66&&r.dblimit===67,'APPLICATION_DB_BINDING_UNPROVEN');
}
async function budget(existing){
  const r=await owned();
  await binding();
  const stats=await query(admin(),async c=>(await c.query("SELECT count(*) FILTER(WHERE pid<>pg_backend_pid() AND backend_type='client backend')::int AS others,count(*) FILTER(WHERE pid<>pg_backend_pid() AND backend_type='client backend' AND (usename IS DISTINCT FROM 'platform_tests' OR datname IS DISTINCT FROM 'platform_tests'))::int AS foreign_clients FROM pg_stat_activity")).rows[0]);
  need(stats.foreign_clients===0&&stats.others<=existing*27,'UNEXPECTED_DB_CONSUMERS');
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
  return {...baseEnv(),...e,Database__ConnectionString:conn,ASPNETCORE_URLS:owner?allowedOrigins[owner==='a'?0:1]:allowedOrigins[0],Logging__LogLevel__Default:'Warning',Logging__LogLevel__Microsoft:'Warning',...extra};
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
  let ok=!cleanupUncertain,drained=false,stopped=0,portsFree=0,disposed=false;
  if(browser)try{await browser.close();}catch{ok=false;}
  if(site?.listening)try{await new Promise((res,rej)=>site.close(e=>e?rej(e):res()));}catch{ok=false;}
  if(journal)try{await journal.close();}catch{ok=false;}
  for(const c of children.slice().reverse())try{
      if(c===pgChild&&systemId){
        try{await owned();const remaining=await query(admin(),async q=>(await q.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND backend_type IN ('client backend','walsender')")).rows[0].n);if(remaining!==0)ok=false;else drained=true;}catch{ok=false;}
      }
      const r=await terminateOwned(c,children,'cleanup',c===pgChild?'SIGINT':'SIGTERM');
      if(!r.wasLive||!r.requested||r.fallback||!r.gone||!r.clean)ok=false;else stopped++;
    }catch{ok=false;}
    if(children.some(ownLive)||(browser&&browser.isConnected())||site?.listening||scopeFailed)ok=false;
    if(identity)try{for(const p of [port,18081,18082,8768]){await free(p);portsFree++;}}catch{ok=false;}
  if(root&&ok){
    try{
      const s=await lstat(root);need(s.isDirectory()&&s.dev===identity.dev&&s.ino===identity.ino&&s.uid===process.getuid()&&!(s.mode&0o077),'PRIVATE_ROOT_CHANGED');
      if(pgChild){need(!ownLive(pgChild)&&pgChild.exitCode===0,'PRIVATE_DB_STILL_RUNNING');try{await lstat(join(data,'postmaster.pid'));throw Error('POSTMASTER_PID_REMAINS');}catch(e){if(e.code!=='ENOENT')throw e;}}
      await rm(root,{recursive:true,force:false});
      try{await lstat(root);ok=false;}catch(e){if(e.code!=='ENOENT')ok=false;else disposed=true;}
    }catch{ok=false;}
  }
  if(!failure){
    if(!ok||!drained||!disposed||portsFree!==4||stopped!==3||children.length!==3||
       !pgChild||!apiA||!apiB||new Set(children).size!==3||
       ![pgChild,apiA,apiB].every(c=>children.includes(c)&&c.exitCode===0&&c.signalCode===null))return false;
    console.log('NATIVE_TEARDOWN cleanExits=3 dbClients=0 portsFree=4 privateData=REMOVED');
  }
  return ok;
}
// Test-only adapter for this exact private copy, never a deployment API.
const board=dirname(fileURLToPath(import.meta.url));
const SITE='http://127.0.0.1:8768';
const sourceRequire=createRequire(import.meta.url);
const frozen=Object.freeze;
const noLeak=()=>{scopeFailed=true;};
let scopeFailed=false,assets;
const forbid=['--no-sandbox','--disable-setuid-sandbox','--disable-seccomp-filter-sandbox',
  '--disable-namespace-sandbox','--disable-gpu-sandbox','--disable-web-security','--single-process',
  '--disable-site-isolation-trials','--ignore-certificate-errors','--allow-running-insecure-content'];
async function checkBrowser(){
  const stable='/usr/local/share/chromium/chrome-linux/chrome';
  need(await realpath(stable)===stable,'CHROME_PATH');
  await trusted(stable);
  inTime();browser=await chromium.launch({executablePath:stable,headless:true,chromiumSandbox:true,timeout:30000,
    env:{...baseEnv(),TMPDIR:join(root,'home')},
    ignoreDefaultArgs:['--disable-client-side-phishing-detection','--unsafely-disable-devtools-self-xss-warnings','--enable-unsafe-swiftshader']});
  need(browser.version()==='158.0.8127.0','CHROME_VERSION');
  const cdp=await browser.newBrowserCDPSession();
  try{
    const cmd=(await cdp.send('Browser.getBrowserCommandLine')).arguments;
    need(cmd[0]===stable&&cmd.every(x=>!forbid.includes(x.split('=')[0])),'CHROME_ARGUMENTS');
  }finally{await cdp.detach();}
  const ctx=await browser.newContext();
  try{
    const tab=await ctx.newPage();
    await tab.goto('chrome://sandbox/',{waitUntil:'domcontentloaded',timeout:8000});
    await tab.waitForFunction(()=>document.querySelector('#evaluation')?.textContent?.trim().length>0,null,{timeout:5000});
    const ok=await tab.evaluate(()=>{
      const rows=new Map([...document.querySelectorAll('#sandbox-status tr')].map(tr=>[...tr.querySelectorAll('td')].map(td=>td.textContent.trim())));
      return document.querySelector('#evaluation').textContent.trim()==='You are adequately sandboxed.'&&
        rows.get('Layer 1 Sandbox')==='Namespace'&&['PID namespaces','Network namespaces','Seccomp-BPF sandbox'].every(x=>rows.get(x)==='Yes');
    });
    need(ok,'SANDBOX_NOT_PROVEN');
  }finally{await ctx.close();}
  need(browser.contexts().length===0,'SANDBOX_STAGE_CLOSE');
}
async function inspectSandboxAndAck(){
  step('sandbox');
  await checkBrowser();pass();
  step('ack');
  const {checkAck}=await import('./native-ack.mjs');
  await checkAck(browser);
  need(browser.isConnected()&&browser.contexts().length===0,'ACK_SCOPE_NOT_CLOSED');
  await free(18081);await free(18082);pass();
}
const SHELL='/s08.html',UI='/s08.js',LABEL='Назад к доскам';
const WARNING='На доске могут быть несохранённые правки. Закрыть доску?';
const outerCsp="default-src 'none'; script-src "+SITE+UI+"; style-src 'unsafe-inline'; frame-src "+SITE+"/; connect-src 'none'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
async function serving(){
  const scopes=new Map(),members=[];
  const shell=new Map([[SHELL,Buffer.from('<!doctype html><html lang="ru"><meta charset="utf-8"><link rel="icon" href="data:,"><title>Доски</title><body><button id="open">Открыть доску</button></body></html>')],
    [UI,await readFile(join(board,'..','lesson-board-ui.mjs'))]]);
  need(digest(shell.get(UI))==='9e7c5fe094305b8783d343050a357a6c107b85a0f7f14b7788a1e5f77faba6a4'&&
    [...shell.keys()].every(k=>!assets.has(k)),'SOURCE_PINS_UNPROVEN');
  inTime();site=makeHttp({maxHeaderSize:16384,headersTimeout:5000,requestTimeout:10000},(req,res)=>{
    try{
      const k=req.headers['x-s07-scope'],doc=req.url==='/'||req.url===SHELL;
      need(!scopeFailed&&req.method==='GET'&&req.headers.host==='127.0.0.1:8768'&&req.socket.remoteAddress==='127.0.0.1'&&
        req.socket.localAddress==='127.0.0.1'&&req.socket.localPort===8768&&!req.headers['transfer-encoding']&&!req.headers['content-length']&&
        (assets.has(req.url)||shell.has(req.url)),'STATIC_REQUEST');
      if(doc){
        need(scopes.has(k)&&scopes.get(k).path===req.url,'STATIC_SCOPE');
        res.setHeader('content-security-policy',scopes.get(k).csp);scopes.delete(k);
      }else need(!k,'SCOPE_MISPLACED');
      const type=doc?'text/html':req.url.endsWith('.js')?'text/javascript':
        req.url.endsWith('.css')?'text/css':req.url.endsWith('.woff2')?'font/woff2':'text/plain';
      const b=shell.get(req.url)??assets.get(req.url);
      res.writeHead(200,{'content-type':type==='font/woff2'?type:type+'; charset=utf-8','content-length':b.length,'cache-control':'no-store',
        'x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(b);
    }catch{noLeak();res.destroy();}
  });
  site.on('clientError',(_,s)=>{noLeak();s.destroy();});site.on('upgrade',(_,s)=>{noLeak();s.destroy();});
  await new Promise((ok,bad)=>{site.once('error',bad);site.listen({host:'127.0.0.1',port:8768,exclusive:true},ok);});
  site.on('error',noLeak);
  async function newPage(room,role,token){
    need(members.length<2&&!scopeFailed&&room===seed.rooms[0]&&role===['student','teacher'][members.length]&&typeof token==='string'&&token.length>0,'PAGE_COUNT');
    const policy=browserPolicy(seed,room.owner,role,[...assets.keys()].map(x=>SITE+x));
    const key=randomBytes(20).toString('hex'),outer=randomBytes(20).toString('hex');
    scopes.set(key,{path:'/',csp:policy.csp});scopes.set(outer,{path:SHELL,csp:outerCsp});
    const ctx=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block',acceptDownloads:false,bypassCSP:false,ignoreHTTPSErrors:false});
    const page=await ctx.newPage(),top=page.mainFrame();
    page.setDefaultTimeout(16000);
    let frame,loaded=false,parent=false,module=false,closing=false,detached=false;
    const valid=()=>!scopeFailed&&frame&&loaded&&parent&&module&&!scopes.has(key)&&!scopes.has(outer)&&
      page.url()===SITE+SHELL&&frame.url()===SITE+'/'&&page.frames().length===2&&!frame.isDetached()&&frame.parentFrame()===top;
    ctx.on('page',noLeak);page.on('popup',noLeak);page.on('download',noLeak);page.on('crash',noLeak);page.on('pageerror',noLeak);
    page.on('frameattached',f=>{if(frame||f.parentFrame()!==top||!module)noLeak();else frame=f;});
    page.on('framedetached',f=>{if(f!==frame||!closing||detached)noLeak();else detached=true;});
    page.on('response',resp=>{
      try{
        const q=resp.request(),url=resp.url();
        if(resp.status()!==200&&!(q.method()==='OPTIONS'&&resp.status()===204))noLeak();
        if(url===SITE+SHELL){
          if(parent||q.frame()!==top||resp.headers()['content-security-policy']!==outerCsp)noLeak();else parent=true;
        }else if(url===SITE+'/'){
          if(loaded||q.frame()!==frame||resp.headers()['content-security-policy']!==policy.csp)noLeak();else loaded=true;
        }
      }catch{noLeak();}
    });
    await ctx.route('**/*',async r=>{
      try{
        const q=r.request(),url=q.url(),nav=q.isNavigationRequest(),main=q.frame()===top;
        need(!scopeFailed&&!q.redirectedFrom()&&!q.headers()['x-s07-scope'],'HTTP_OUT_OF_SCOPE');
        if(main){
          need(q.method()==='GET'&&!frame&&!closing,'HTTP_OUT_OF_SCOPE');
          if(url===SITE+SHELL&&nav&&scopes.has(outer)&&!parent)return await r.continue({headers:{...q.headers(),'x-s07-scope':outer}});
          need(parent&&!scopes.has(outer)&&url===SITE+UI&&!nav&&!module,'STATIC_SCOPE');
          module=true;return await r.continue();
        }
        need(parent&&module&&frame&&q.frame()===frame&&frame.parentFrame()===top&&policy.http(q.method(),url),'HTTP_OUT_OF_SCOPE');
        if(url===SITE+'/'){
          need(scopes.has(key)&&nav&&!loaded,'PAGE_RELOAD');
          return await r.continue({headers:{...q.headers(),'x-s07-scope':key}});
        }
        need(loaded&&!scopes.has(key)&&!nav,'ASSET_SCOPE');await r.continue();
      }catch{noLeak();await r.abort('blockedbyclient').catch(()=>{});}
    });
    await page.addInitScript(()=>{
      if(window===window.top||location.href!=='http://127.0.0.1:8768/')return;
      window.__BOARD_TEST_TRANSPORT='signalr';
      let down=0,move=0,up=0,cancel=0;
      const doc=crypto.randomUUID();
      Object.defineProperty(window,'__S08_INFO',{value:()=>({doc,down,move,up,cancel})});
      window.addEventListener('pointerdown',e=>{if(e.isTrusted&&e.target instanceof HTMLCanvasElement&&e.buttons===1)down++;},true);
      window.addEventListener('pointermove',e=>{if(e.isTrusted&&down>up&&e.buttons===1)move++;},true);
      window.addEventListener('pointerup',e=>{if(e.isTrusted&&down>up&&e.buttons===0)up++;},true);
      window.addEventListener('pointercancel',()=>{cancel++;},true);
    });
    const trace=await watchBoard(page,room,role,policy,()=>Boolean(valid()),()=>closing);
    let dialogs=0,expecting=false,dismissed=false;
    page.on('dialog',async d=>{
      const ok=expecting&&dialogs===0&&d.type()==='confirm'&&d.message()===WARNING&&role==='student';dialogs++;
      if(!ok)noLeak();
      try{await d.dismiss();dismissed=ok;}catch{noLeak();}
    });
    const back=page.getByRole('button',{name:LABEL,exact:true});
    const member={page,role,trace,
      async open(){
        const res=await page.goto(SITE+SHELL,{timeout:16000});
        need(res?.status()===200&&parent&&!module&&!frame&&page.url()===SITE+SHELL&&!scopeFailed,'DOCUMENT_SCOPE');
        await page.evaluate(async({origin,role,boardId,token,label})=>{
          const {createLessonBoard}=await import('http://127.0.0.1:8768/s08.js');
          window.__TAS_ISOLATED_BOARD_RELAY=origin;
          const app=createLessonBoard(origin,()=>token,role);
          if(!app.enabled)throw Error('S08_DISABLED');
          document.getElementById('open').addEventListener('click',()=>app.open(boardId,label,true,null,'#open'),{once:true});
        },{origin:room.origin,role,boardId:room.boardId,token,label:LABEL});
        await page.locator('#open').click();
        await until(()=>valid(),'S08_IFRAME');
        need(await back.getAttribute('data-board-back')===''&&await page.locator('dialog[open] iframe').count()===1,'S08_BACK');
        await until(()=>trace.ready(),'S08_INITIAL_JOIN');
        return frame;
      },
      async cancel(){
        need(valid()&&!closing&&dialogs===0,'S08_IFRAME');
        expecting=true;await back.click();await until(()=>dismissed,'S08_CONFIRM');expecting=false;
        need(valid()&&dialogs===1&&await page.locator('dialog[open] iframe').count()===1,'S08_CANCEL');
      },
      async exit(){
        const wanted=role==='student'?1:0;
        need(valid()&&dialogs===wanted&&!closing,'S08_IFRAME');
        closing=true;await back.click();
        await until(()=>detached&&frame.isDetached()&&page.frames().length===1&&trace.closed(),'S08_EXIT');
        need(dialogs===wanted&&await page.locator('dialog,iframe').count()===0&&await page.evaluate(()=>document.activeElement?.id==='open'),'S08_FOCUS');
      },
      complete:()=>!scopeFailed&&detached&&closing&&dialogs===(role==='student'?1:0)&&page.url()===SITE+SHELL&&page.frames().length===1&&trace.closed()
    };
    members.push(member);
    return member;
  }
  return {newPage,complete(){
    need(!scopeFailed&&members.length===2&&members.every(m=>m.complete())&&scopes.size===0&&browser.contexts().length===2&&
      browser.contexts().every(c=>c.pages().length===1&&members.some(m=>m.page===c.pages()[0])),'BROWSER_SCOPE');
  }};
}

const GUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

const origins=['http://127.0.0.1:18081','http://127.0.0.1:18082'];
const api='/api/v1/', boards='/board-prototype/boards';
function rooms(seed){
  const rr=seed.rooms;
  need(rr.length===2&&new Set(rr.map(x=>x.board)).size===2&&rr.every((r,i)=>
    r.owner==='ab'[i]&&r.origin===origins[i]&&GUID.test(r.boardId)
    &&r.board==='board-'+r.boardId.replaceAll('-','')&&GUID.test(seed.workspace.id)
    &&r.workspace===seed.workspace.id.replaceAll('-','')),'ROOM_BINDING');
  const revision=createHash('sha256').update('tas-static-room-routing:v1\n'+
    rr.map(r=>r.workspace+'|'+r.board+'|'+r.owner).sort().join('\n')).digest('hex');
  need(revision===seed.mapRevision,'ROOM_REVISION');
  return rr;
}
function endpoints(seed,owner,role){
  const r=rooms(seed).find(room=>room.owner===owner);
  need(r&&['teacher','student'].includes(role),'ROLE');
  return Object.freeze({site:SITE,origin:r.origin,
    permit:r.origin+api+role+boards+'/'+r.boardId+'/permit',
    socket:r.origin.replace('http:','ws:')+'/hubs/board-rt01'});
}
// Closed 4 + 8 + 8 setup sequence. No URL supplied by responses or caller-selected base URL.
// Sender is the in-scope transport (no redirect, no proxy, bounded response, no request logging).
function bindSetup(seed,checkedSend){
  const queue=[];
  const append=(o,m,p,status=200)=>queue.push([o,m,api+p,status]);
  const rr=rooms(seed),a=rr[0].origin;
  append(a,'POST','teacher-sessions');
  for(const name of ['teacher/me','teacher/programs','teacher'+boards])append(a,'GET',name);
  for(const room of rr){
    const o=room.origin,base='teacher'+boards+'/'+room.boardId;
    append(o,'POST','teacher/students',201);
    append(o,'PUT',base);append(o,'PUT',base+'/members/{membership}',204);
    append(o,'GET',base+'/members');append(o,'POST','student-sessions');
    append(o,'GET','student'+boards);append(o,'POST',base+'/permit');
    append(o,'POST','student'+boards+'/'+room.boardId+'/permit');
  }
  let membership=null,used=0,active=false,failed=false;
  async function request(q){
    if(failed||active||used===queue.length){failed=true;throw Error('SEQUENCE');}
    active=true;
    try{
      const [origin,method,path,status]=queue[used++];
      const expected=path.replace('{membership}',membership??'');
      need(q.origin===origin&&q.method===method&&q.path===expected,'ENDPOINT');
      const r=await checkedSend({...q,origin,method,path:expected});
      need(!failed&&r.status===status,'SETUP_RESPONSE');
      if(path===api+'teacher/students'){
        need(GUID.test(r.body?.membershipId),'MEMBERSHIP');
        membership=r.body.membershipId;
      }
      return r;
    } catch { failed=true; throw Error('ORDINARY_SETUP_FAILED'); }
    finally { active=false; }
  }
  return Object.freeze({request,completed(){
    need(!failed&&!active&&used===20,'INCOMPLETE_SETUP');
    return used;
  }});
}
function browserPolicy(seed,owner,role,staticUrls){
  const p=endpoints(seed,owner,role);
  need(Array.isArray(staticUrls)&&staticUrls.includes(SITE+'/')
    &&staticUrls.every(x=>typeof x==='string'&&x.startsWith(SITE+'/')&&new URL(x).href===x
       &&!/[?#%\\]/.test(x)),'STATIC_MANIFEST');
  const assets=new Set(staticUrls);
  return Object.freeze({
    // Bind before navigation. Never fulfill API or WS, rewrite a request or follow a redirect.
    http(method,url){return (method==='GET'&&assets.has(url))
      ||((method==='OPTIONS'||method==='POST')&&url===p.permit);},
    socket(url){return url===p.socket;},
    csp:"connect-src 'self' "+p.permit+' '+p.socket+'; object-src \'none\'; frame-src \'none\'; base-uri \'none\''
  });
}

const digest=value=>createHash('sha256').update(value).digest('hex');
async function until(test,reason){
  const end=Date.now()+22000;
  do{
    inTime();need(!scopeFailed,'S08_SCOPE');
    const v=await test();if(v&&!scopeFailed)return v;
    await delay(50);
  }while(Date.now()<end);
  throw Error(reason);
}
function packets(raw){
  need(typeof raw==='string'&&raw.length>1&&raw.length<=8388608&&raw.endsWith('\x1e'),'FRAME_UNOBSERVED');
  return raw.slice(0,-1).split('\x1e').map(line=>JSON.parse(line));
}
function bodyHash(frame){
  const x=frame.arguments[0];
  need(frame.type===1&&frame.target==='SubmitLegacy'&&frame.arguments.length===1&&GUID.test(x.messageId)&&
    typeof x.iv==='string'&&typeof x.ciphertext==='string'&&x.ciphertext.length>24&&Array.isArray(x.fileIds)&&x.fileIds.length===0,'SUBMIT_UNOBSERVED');
  return digest(JSON.stringify(x));
}
async function watchBoard(page,room,role,policy,valid,closing){
  const writer=role==='student',permits=new Set(),routes=[],wire=[];
  let issued=0,pending=0,armed=false,offline=false,released=false,closed=false,cut=[],lost,attempts=0,forwarded=0,submitted=0,acks=0,denials=0;
  const guard=f=>(...args)=>{try{return f(...args);}catch{noLeak();}};
  const permit=endpoints(seed,room.owner,role).permit;
  page.on('response',resp=>{
    if(resp.url()!==permit||resp.request().method()!=='POST')return;
    if(++issued>32||!valid()||resp.status()!==200){noLeak();return;}
    pending++;
    void resp.json().then(p=>{
      need(p.workspace===room.workspace&&p.board===room.board&&p.role==='editor'&&p.keyVersion===1&&p.route.owner===room.owner&&
        p.route.origin===room.origin&&p.route.revision===seed.mapRevision&&typeof p.token==='string'&&p.token.length>0,'PERMIT_UNOBSERVED');
      permits.add(digest(p.token));
    }).catch(noLeak).finally(()=>{pending--;});
  });
  page.on('websocket',guard(ws=>{
    need(valid()&&!closing()&&!offline&&policy.socket(ws.url())&&wire.length<32,'SOCKET_UNEXPECTED');
    const s={ws,closed:false,joined:false,after:released};wire.push(s);
    ws.on('close',()=>{s.closed=true;});
    ws.on('socketerror',()=>{if(!offline&&!closing())noLeak();});
    ws.on('framesent',guard(({payload})=>{
      for(const f of packets(payload)){
        if(f.type!==1)continue;
        if(f.target==='Join'||f.target==='JoinPreview'){
          need(!s.join&&!s.joined&&typeof f.invocationId==='string'&&typeof f.arguments[0]==='string','JOIN_UNOBSERVED');
          s.join={kind:f.target,token:digest(f.arguments[0]),id:f.invocationId};
        }
        if(f.target==='SubmitLegacy'){
          need(writer&&released&&s.after&&s.joined&&s.join.kind==='Join'&&bodyHash(f)===lost&&++submitted===1&&typeof f.invocationId==='string','SUBMIT_UNOBSERVED');
          s.ack={id:f.invocationId,msg:digest(f.arguments[0].messageId)};
        }
      }
    }));
    ws.on('framereceived',guard(({payload})=>{
      for(const f of packets(payload)){
        if(f.type!==3)continue;
        if(s.join?.id===f.invocationId&&s.join){
          const v=f.result;
          need(!s.joined&&!f.error&&v.protocolVersion===1&&v.workspace===room.workspace&&v.board===room.board&&v.role==='editor'&&
            v.routeOwner===room.owner&&v.routeRevision===seed.mapRevision,'JOIN_SCOPE_INVALID');
          s.joined=true;
        }
        if(s.ack&&s.ack.id===f.invocationId){
          need(!f.error&&f.result.ok===true&&digest(f.result.messageId)===s.ack.msg&&f.result.seq===1&&++acks===1,'DURABLE_ACK_MISSING');
        }
      }
    }));
  }));
  function ready(){
    const alive=wire.filter(s=>!s.closed&&!s.ws.isClosed());
    return !scopeFailed&&valid()&&!pending&&!offline&&alive.length===3&&
      alive.every(s=>s.after===released&&s.joined&&permits.has(s.join.token))&&alive.filter(s=>s.join.kind==='Join').length===1;
  }
  await page.context().routeWebSocket('**/*',async route=>{
    if(!valid()||closing()||!policy.socket(route.url())||routes.length>=32){noLeak();await closeBlockedRoomRoute(route);return;}
    if(offline){if(++denials>32)noLeak();await closeBlockedRoomRoute(route);return;}
    const server=route.connectToServer(),pair={route,server,after:released};routes.push(pair);
    // Relay every original outbound message unchanged except a single lost write.
    // Inbound delivery remains Playwright's own direct forwarding.
    route.onMessage(guard(raw=>{
      const [m,...extra]=packets(raw);
      need(extra.length===0,'FRAME_UNOBSERVED');
      if(m.type===1&&m.target==='SubmitLegacy'){
        need(writer&&armed&&attempts<2,'SUBMIT_UNOBSERVED');
        if(++attempts===1){
          need(!released&&!offline&&ready()&&wire.length===3&&routes.length===3,'S08_CUT');
          lost=bodyHash(m);offline=true;cut=wire.slice();
          void closeRoomRoutes(routes.slice()).then(()=>{closed=true;}).catch(noLeak);
          return;
        }
        need(!offline&&released&&pair.after&&bodyHash(m)===lost&&++forwarded===1,'S08_RETRY');
      }
      if(!offline&&pair.after===released&&!scopeFailed)server.send(raw);
    }));
  });
  const down=()=>!scopeFailed&&offline&&closed&&cut.length===3&&wire.length===3&&cut.every(s=>s.closed&&s.ws.isClosed())&&
    attempts===1&&forwarded===0&&submitted===0&&acks===0;
  const saved=()=>writer&&released&&attempts===2&&submitted===1&&forwarded===1&&acks===1&&issued>=2;
  return {
    ready,down,arm(){need(writer&&!armed&&ready()&&!attempts,'S08_ARM');armed=true;},
    restore(){need(down()&&!released,'S08_OUTAGE');released=true;offline=false;},
    recovered:()=>ready()&&saved(),
    closed:()=>!scopeFailed&&!pending&&closing()&&wire.length>=3&&wire.every(s=>s.closed&&s.ws.isClosed()&&s.joined&&permits.has(s.join.token))&&
      (writer?saved():attempts===0&&submitted===0&&acks===0)
  };
}

async function stateOf(frame){
  const value=await frame.evaluate(()=>{
    const api=window.__BOARD_EDITOR;
    const notice=document.querySelector('[data-testid=board-sync-notice]');
    if(!api||!window.__S08_INFO||typeof window.__TAS_BOARD_HAS_PENDING!=='function')return null;
    return {trace:window.__S08_INFO(),elements:api.getSceneElementsIncludingDeleted(),pending:window.__TAS_BOARD_HAS_PENDING(),
      visible:Boolean(notice?.getClientRects().length&&notice.textContent.length),sync:document.getElementById('status')?.dataset.sync,
      saved:document.getElementById('status')?.textContent==='Сохранено',normal:window.__BOARD_TEST_CONFIG===undefined};
  });
  need(value?.normal&&GUID.test(value.trace.doc),'S08_DOC');
  return value;
}
const clean=s=>s.saved&&s.sync==='ready'&&!s.pending&&!s.visible;
const dirty=s=>!s.saved&&s.pending&&s.visible&&s.sync==='problem';
const geometry=list=>{
  need(list.length===1&&list[0].type==='freedraw'&&!list[0].isDeleted,'S08_INK');
  const {id,x,y,points}=list[0];
  need(typeof id==='string'&&id.length>0&&Number.isFinite(x)&&Number.isFinite(y)&&points.length>=3&&
    points.every(p=>p.length===2&&p.every(Number.isFinite))&&new Set(points.map(p=>p.join(','))).size>=3,'S08_INK');
  return digest(JSON.stringify([id,x,y,points]));
};
async function assertEmpty(room){
  const v=await room.stored();
  need(v.head===0&&v.checkpoint===0&&v.frames===0&&v.elements.length===0,'S08_NOT_EMPTY');
}
async function assertOne(room,hash){
  const v=await room.stored();
  need(v.head===1&&v.frames===1&&v.checkpoint===0&&geometry(v.elements)===hash,'S08_STORE');
}
async function backScenario(inputs,confirm){
  const [room,neighbor]=inputs.rooms,[writer,reader]=room.members;
  need(room.owner==='a'&&neighbor.owner==='b'&&room.members.length===2&&neighbor.members.length===0&&
    writer.role==='student'&&reader.role==='teacher'&&writer.page.context()!==reader.page.context(),'S08_MEMBERS');
  step('uiOpen');
  const frame=await writer.open(),page=writer.page;
  const before=await until(async()=>{const s=await stateOf(frame);return clean(s)&&s.elements.length===0?s:null;},'S08_INITIAL_SCENE');
  await assertEmpty(room);await assertEmpty(neighbor);
  const target=page.locator('dialog[open] iframe'),box=await target.boundingBox();
  need(box&&box.width>700&&box.height>500,'S08_IFRAME');
  await frame.getByRole('button',{name:'Чёрное перо',exact:true}).click();
  await frame.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  pass();
  step('offlineWrite');
  await page.mouse.move(box.x+300,box.y+320);await page.mouse.down();
  for(let i=1;i<=16;i++){await page.mouse.move(box.x+300+i*7,box.y+320+(i%3)*9);await delay(50);}
  const held=await stateOf(frame);
  need(held.trace.down===1&&held.trace.move>=2&&held.trace.up===0&&held.trace.cancel===0&&held.trace.doc===before.trace.doc,'S08_POINTER');
  writer.trace.arm();await page.mouse.up();
  await until(writer.trace.down,'S08_OUTAGE');
  const pending=await until(async()=>{const s=await stateOf(frame);return dirty(s)&&s.elements.length===1?s:null;},'S08_PENDING');
  need(pending.trace.doc===held.trace.doc&&pending.trace.down===1&&pending.trace.up===1&&pending.trace.cancel===0,'S08_POINTER');
  const hash=geometry(pending.elements);
  await assertEmpty(room);await confirm();pass();
  step('cancelBack');
  await writer.cancel();
  const after=await stateOf(frame);
  need(writer.trace.down()&&dirty(after)&&same(after.trace,pending.trace)&&geometry(after.elements)===hash,'S08_CANCEL');
  await assertEmpty(room);await assertEmpty(neighbor);pass();
  step('durableRetry');
  writer.trace.restore();
  await until(writer.trace.recovered,'S08_RETRY');
  const saved=await until(async()=>{const s=await stateOf(frame);return clean(s)?s:null;},'S08_SAVED');
  need(same(saved.trace,pending.trace)&&geometry(saved.elements)===hash,'S08_RESTORE');
  await assertOne(room,hash);await confirm();pass();
  step('cleanBack');
  await writer.exit();await assertOne(room,hash);pass();
  step('coldRead');
  need(reader.page.url()==='about:blank','S08_CONTEXT');
  const fresh=await reader.open();
  const reopened=await until(async()=>{const s=await stateOf(fresh);return clean(s)&&s.elements.length===1?s:null;},'S08_COLD');
  need(reopened.trace.doc!==before.trace.doc&&reopened.trace.down===0&&geometry(reopened.elements)===hash,'S08_COLD');
  await reader.exit();await assertOne(room,hash);await assertEmpty(neighbor);await confirm();pass();
}

async function buildEditorInventory(){
  const root=join(board,'editor');
  const environment={...process.env};
  need(!Object.hasOwn(environment,'NODE_ENV'));
  need(await realpath(board)===board&&await realpath(root)===root);
  const bytes=async p=>{const s=await lstat(p);need(s.isFile()&&s.size>0&&s.size<=12*1024*1024&&await realpath(p)===p);return readFile(p);};
  const signal=await bytes(join(root,'signalr-transport.mjs')),route=await bytes(join(root,'room-route.mjs'));
  const blob=x=>createHash('sha1').update('blob '+x.length+'\0').update(x).digest('hex');
  need(blob(signal)==='1b1588e706d26d0a512044a45cb56f37ec1177f3'&&blob(route)==='c158846095722309a9c15a6e5900efb89fa41aa3','TRANSPORT_CHANGED');
  const nn=join(board,'node_modules'),font=join(nn,'@fontsource/arimo/files/arimo-latin-400-normal.woff2');
  const vite=await import(pathToFileURL(join(nn,'vite/dist/node/index.js')));
  const esbuild=sourceRequire('esbuild');
  const assets=new Map();let total=0;
  function put(path,data){
    need(/^\/[a-zA-Z0-9_./-]*$/.test(path)&&!path.includes('..')&&!path.includes('//')&&
      (path==='/'||/^\/(?:assets|excalidraw-assets)\/.+\.(?:js|css|woff2)$/.test(path)||/^\/(?:THIRD_PARTY|FONT)_NOTICES\.txt$/.test(path))&&!assets.has(path));
    const b=Buffer.from(data);total+=b.length;
    need(b.length>0&&b.length<12*1024*1024&&assets.size<512&&total<32*1024*1024);
    assets.set(path,b);
  }
  let output;
  try{
    const b=await vite.build({root,base:'./',mode:'production',configFile:false,envFile:false,publicDir:false,logLevel:'silent',
      plugins:[{name:'reviewed-local-font',enforce:'pre',resolveId(id){if(/LiberationSans-Regular\.woff2(?:\?url)?$/.test(id))return font;}}],
      build:{write:false,emptyOutDir:false,copyPublicDir:false,sourcemap:false}});
    output=b.output;
  }finally{
    try{await esbuild.stop();}
    finally{
      // Vite's production build sets NODE_ENV. No other change is allowed.
      need(process.env.NODE_ENV==='production');
      delete process.env.NODE_ENV;
      need(same({...process.env},environment));
    }
  }
  for(const x of output)put(x.fileName==='index.html'?'/':'/'+x.fileName,x.type==='chunk'?x.code:x.source);
  const graph=output.flatMap(o=>o.type==='chunk'?Object.keys(o.modules):[]);
  need(graph.filter(n=>n===root+'/signalr-transport.mjs').length===1&&graph.includes(root+'/room-route.mjs')
    &&assets.get('/')?.includes('src="./assets/')&&output.some(o=>o.type==='chunk'&&o.code.includes('tas:open-lesson-board')&&!o.code.includes('__S07_SOCKET_ROLES')));
  const dir=join(nn,'@excalidraw/excalidraw/dist/prod/fonts');
  need(await realpath(dir)===dir);
  for(const family of await readdir(dir,{withFileTypes:true})){
    need(family.isDirectory()&&/^[a-zA-Z0-9_-]+$/.test(family.name));
    for(const f of await readdir(join(dir,family.name),{withFileTypes:true})){
      need(f.isFile()&&/^[-a-zA-Z0-9._]+\.woff2$/.test(f.name));
      const rel=family.name+'/'+f.name;
      put('/excalidraw-assets/fonts/'+rel,await bytes(rel==='Liberation/LiberationSans-Regular.woff2'?font:join(dir,rel)));
    }
  }
  for(const name of ['THIRD_PARTY_NOTICES.txt','FONT_NOTICES.txt'])put('/'+name,await bytes(join(board,name)));
  need(assets.has('/excalidraw-assets/fonts/Liberation/LiberationSans-Regular.woff2'));
  need(assets.size===363,'ASSET_COUNT');return assets;
}


let apiA,apiB,watch;
async function observe(){
  need(process.platform==='linux'&&process.arch==='x64'&&process.getuid()!==0&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GITHUB_REPOSITORY==='Arthur200014/testing-hosting'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&process.env.GITHUB_REF==='refs/heads/ci/scale08-native-back-1e313d50-20261214-v4','RUNNER_SCOPE_UNPROVEN');
  need(process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_JOB==='ordinary'&&process.env.ImageVersion==='20261207.385.1'&&process.env.NATIVE_SOURCE==='1e313d50b17209f2ffce99834417bd0b56c8458b'&&process.env.NATIVE_TREE==='ba554a31f57696a0ea47ea6e9274080e95cedbe1'&&process.env.NATIVE_PARENT==='b3f884328df0a3e2bb0c3497f30cde8f04967ed7'&&/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA),'SOURCE_SCOPE');
  need((await readFile('/etc/os-release','utf8')).includes('VERSION_ID="22.04"'),'RUNNER_IMAGE_MISMATCH');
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
  need(process.env.TZDIR===tzDir&&process.env.TZ==='UTC'&&process.execPath===join(repo,'node22/bin/node')&&process.version==='v22.23.5','POSTGRES_TOOL_UNTRUSTED');
  for(const path of [join(pgBin,'initdb'),join(pgBin,'postgres'),join(tzDir,'UTC'),join(repo,'pgsql16/lib/plpgsql.so')]){
    const s=await lstat(path);need(await realpath(path)===path&&s.isFile()&&s.uid===process.getuid()&&!(s.mode&0o022),'POSTGRES_TOOL_UNTRUSTED');
  }
  for(const p of [port,18081,18082,8768])await free(p);
  need(typeof process.env.SCALE07_NATIVE_PUBLISH==='string','PUBLISH_PATH_UNPROVEN');
  const publish=await realpath(process.env.SCALE07_NATIVE_PUBLISH);
  need(publish.startsWith(runnerTemp+'/'),'PUBLISH_PATH_UNPROVEN');
  dll=join(publish,'Platform.Api.dll');await stat(dll);
  const deps=JSON.parse(await readFile(join(publish,'Platform.Api.deps.json'),'utf8')).libraries;
  need(['Npgsql/10.0.0','Npgsql.EntityFrameworkCore.PostgreSQL/10.0.0','Microsoft.EntityFrameworkCore/10.0.0'].every(k=>Object.hasOwn(deps,k)),'DEPENDENCY_PINS_UNPROVEN');
  pass();
  step('sourcePins');
  need(repo===await realpath(repo)&&repo.startsWith(runnerTemp+'/')&&publish===join(repo,'publish')&&
    process.env.NATIVE_SCRIPT===createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),'SOURCE_PINS_UNPROVEN');
  for(const [name,sha] of Object.entries(OVERLAYS))need(createHash('sha256').update(await readFile(join(board,name))).digest('hex')===sha,'TEST_OVERLAY_PIN');
  pass();
  await inspectSandboxAndAck();
  step('editor');assets=await buildEditorInventory();pass();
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
  await switchSignalRFixtureWriter(uri,'socketio','signalr');pass();
  step('budgetA');await budget(0);pass();
  step('apiA');apiA=await child('dotnet',[dll],apiEnv('a'),'api-a');await ready(apiA,allowedOrigins[0]);pass();
  step('budgetB');await budget(1);pass();
  step('apiB');apiB=await child('dotnet',[dll],apiEnv('b'),'api-b');await ready(apiB,allowedOrigins[1]);need(ownLive(apiA)&&apiA.pid!==apiB.pid,'API_TOPOLOGY_UNPROVEN');pass();
  step('journal');await binding();journal=await openSignalRCompatibilityFixture(uri);pass();
  step('browserInputs');
  const pages=await serving();
  const confirm=async()=>{
    need(!scopeFailed&&browser.isConnected()&&ownLive(apiA)&&ownLive(apiB)&&apiA.pid!==apiB.pid,'API_TOPOLOGY_UNPROVEN');
    // A single serialized Unix admin census, never a 67th role connection.
    await owned();
    const n=await query(admin(),async c=>(await c.query("SELECT count(*)::int AS all_clients,count(*) FILTER(WHERE usename='platform_tests' AND datname='platform_tests' AND client_addr='127.0.0.1'::inet)::int AS owned_clients FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND backend_type IN ('client backend','walsender')")).rows[0]);
    need(n.all_clients===n.owned_clients&&n.owned_clients<=66,'UNEXPECTED_DB_CONSUMERS');
  };
  const ops=bindSetup(seed,async({origin,method,path,token,body})=>{
    await confirm();
    const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
    return {status:r.status,body:r.status===204?undefined:await r.json()};
  });
  const inputs=await prepareNativeTwoRoomInputs(seed,{
    kind:'native-functional-input',seed,assertOwnedScope:confirm,
    journal:{kind:'native-journal-input',seed,read:(...args)=>journal.read(...args)},
    request:ops.request,newPage:pages.newPage
  });
  need(inputs.status==='NATIVE_INPUTS_READY'&&inputs.site===SITE&&ops.completed()===20,'BROWSER_INPUTS_UNPROVEN');
  await confirm();pass();
  await backScenario(inputs,confirm);
  step('criterion');
  pages.complete();await confirm();
  console.log('NATIVE_UI_CRITERION contexts=2 offline=1 warns=1 dismiss=1 sameFrame=1 lost=1 replay=1 ack=1 pg=1 cleanBack=1 coldRead=1 neighbor=0');
  pass();
}
try{
  await Promise.race([observe(),new Promise((_,bad)=>{watch=setTimeout(()=>{
    expired=true;cleanupUncertain=true;bad(Error('OBSERVATION_DEADLINE'));
  },170000);})]);
}catch(e){
  const message=String(e?.message||'');
  failure=KNOWN.has(message)?message:'UNEXPECTED_STAGE_ERROR';
  report[stage]='BLOCKED';
  console.log('NATIVE_STAGE '+stage+'=BLOCKED '+failure);
}finally{
  clearTimeout(watch);
  report.cleanup=await closeResources()?'PASS':'BLOCKED';
  console.log('NATIVE_STAGE cleanup='+report.cleanup);
}
console.log('NATIVE_RESULT '+JSON.stringify({status:!failure&&report.cleanup==='PASS'?'NATIVE_BACK_PASS':'BLOCKED',failure,stages:report,composeAcceptance:'NOT_RUN',capacity:'NOT_RUN',source:process.env.NATIVE_SOURCE,tree:process.env.NATIVE_TREE,parent:process.env.NATIVE_PARENT,trigger:process.env.GITHUB_SHA,ref:process.env.GITHUB_REF,script:process.env.NATIVE_SCRIPT}));
process.exitCode=!failure&&report.cleanup==='PASS'?0:1;
