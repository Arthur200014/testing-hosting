// Candidate only: imported by the private PG16 provisioner, never a service or CI trigger.
// No network or process action on import. Requires a real, fresh, OWNED local cluster.
// Caller creates/cleans the DB child+private root and supplies an exact-source release;
// see the companion setup recipe. No A/B, journal, permit or load entry point exists.
import {spawn,execFile,ChildProcess} from 'node:child_process';
import {promisify,isDeepStrictEqual as same} from 'node:util';
import {readFile,readdir,readlink,realpath,stat} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {splitShape} from './scale07-split40-contract.mjs';
import {createSplit40LaunchBuilder} from './scale07-split40-launch.mjs';
import {inspectSplit40PoolDependencies} from './scale07-split40-pool-deps.mjs';
import {seedLiveOwners} from './scale07-split40-live-ownership.mjs';
import {prepareOrdinarySplit40} from './scale07-split40-ordinary-setup.mjs';
import {terminateOwned,live} from './scale07-owned-lifecycle.mjs';

const repo=fileURLToPath(new URL('../..',import.meta.url)), port=15439, origin='http://127.0.0.1:18081';
const pg='/usr/lib/postgresql/16/bin/', exec=promisify(execFile), sides=['north','south'];
const need=(v,code)=>{if(!v)throw Error(code);};
const text=p=>readFile(p,'utf8'), entries=p=>readdir(p);
const norm=x=>x.replaceAll('-','');
async function run(exe,args,env,cwd,code,timeout=30000){
  try{return (await exec(exe,args,{cwd,env,timeout,maxBuffer:2**21})).stdout.trim();}catch{throw Error(code);}
}
async function proc(pid){
  const s=await text('/proc/'+pid+'/stat'), fields=s.slice(s.lastIndexOf(')')+2).split(' ');
  return {ppid:Number(fields[1]),pgrp:Number(fields[2]),start:fields[19]};
}
async function listeners(){
  let records=[];
  for(const name of ['tcp','tcp6']){
    const lines=(await text('/proc/net/'+name)).trim().split('\n').slice(1);
    for(const l of lines){const f=l.trim().split(/\s+/);if(f[3]==='0A')records.push({address:f[1].split(':')[0],port:parseInt(f[1].split(':')[1],16),inode:f[9]});}
  }
  return records;
}
async function ownedFD(pid,inode){
  for(const f of await entries('/proc/'+pid+'/fd'))try{if(await readlink('/proc/'+pid+'/fd/'+f)==='socket:['+inode+']')return true;}catch(e){if(e.code!=='ENOENT')throw e;}
  return false;
}
async function membersOfGroup(pgid){
  const result=[];
  for(const n of await entries('/proc'))if(/^\d+$/.test(n)){
    try{if((await proc(n)).pgrp===pgid)result.push(Number(n));}catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}
  }
  return result;
}
const countSql="SELECT count(*) FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND backend_type IN ('client backend','walsender')";
const bindingSql=`SELECT COALESCE(json_agg(t ORDER BY t.slug),'[]') FROM (
  SELECT w."Slug" AS slug,w."Id" AS workspace,p."Id" AS program,u."Email" AS email
  FROM platform."Workspaces" w JOIN platform."Programs" p ON p."WorkspaceId"=w."Id" AND p."IsActive"
  JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id" AND m."IsActive" AND m."Role"='owner'
  JOIN platform."TeacherUsers" u ON u."Id"=m."TeacherUserId" AND u."IsActive" AND u."PasswordHash" IS NOT NULL
  WHERE w."IsActive" AND p."Code"='TEST-MATH') t`;

// Shared by the real provisioner before role/database creation and later pre-request checks.
export async function inspectOwnedSplit40Postmaster(pgChild,pgData,pgSocket){
  need(pgChild instanceof ChildProcess&&live(pgChild)&&(await proc(pgChild.pid)).ppid===process.pid&&
    await realpath('/proc/'+pgChild.pid+'/exe')===pg+'postgres','PG_HANDLE');
  const pidfile=(await text(join(pgData,'postmaster.pid'))).split('\n');
  need(pidfile[0]===String(pgChild.pid)&&pidfile[1]===pgData&&pidfile[3]===String(port)&&pidfile[4]===pgSocket,'PG_IDENTITY');
  const socks=(await listeners()).filter(x=>x.port===port);
  need(socks.length===1&&socks[0].address==='0100007F'&&await ownedFD(pgChild.pid,socks[0].inode),'PG_LISTENER_OWNERSHIP');
  const socket=join(pgSocket,'.s.PGSQL.'+port),unix=(await text('/proc/net/unix')).split('\n').map(l=>l.trim().split(/\s+/)).filter(v=>v[7]===socket&&v[3]==='00010000'&&v[4]==='0001'&&v[5]==='01');
  need(unix.length===1&&(await stat(socket)).isSocket()&&await ownedFD(pgChild.pid,unix[0][6]),'PG_SOCKET_OWNERSHIP');
}
export async function privateSplit40EndpointsAbsent(ports){return !(await listeners()).some(r=>ports.includes(r.port));}

// pgChild is the still-live child returned by native spawn(postgres), not a PID
// or a pg_ctl daemon. pgData/pgSocket/dll are private real paths inside root.
// approvedP has no default: it is a SETUP-ONLY input, never a workload ceiling.
export function runOwnedOrdinarySetup(input){return runOrdinaryCore(input,null);}
// New route alone retains private live references. The ordinary-only interface does
// not return them. Post-setup work is unreachable until the core's finally passed.
export async function runOwnedIntegratedSplit40Setup(input,{prepareJournal,afterSeed}){
  need(typeof prepareJournal==='function'&&typeof afterSeed==='function','INTEGRATED_CALLBACKS');
  let resume;const setup=await runOrdinaryCore(input,fn=>{need(!resume,'DUPLICATE_HANDOFF');resume=fn;});
  need(typeof resume==='function','MISSING_VERIFIED_HANDOFF');
  return resume(setup,prepareJournal,afterSeed);
}
async function runOrdinaryCore({root,pgData,pgSocket,pgChild,dotnet,dll,sourceSha,fixture,approvedP,buildFiles,signal,size=40},capture){
  const {profile}=splitShape(size);
  need(size===40||typeof capture==='function','INTEGRATED_ONLY');
  need(process.platform==='linux'&&process.arch==='x64'&&process.getuid()!==0&&process.env.GITHUB_ACTIONS==='true'&&
    process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GITHUB_REPOSITORY==='Arthur200014/testing-hosting'&&
    process.env.GITHUB_RUN_ATTEMPT==='1'&&process.env.GITHUB_REF==='refs/heads/ci/split'+size+'-native-'+(capture?'load-':'setup-')+sourceSha&&
    (await text('/etc/os-release')).includes('VERSION_ID="24.04"'),'SETUP_HOST');
  need(signal instanceof AbortSignal,'SUPERVISOR_SIGNAL');signal.throwIfAborted();
  const rt=await realpath(process.env.RUNNER_TEMP);
  need(root===await realpath(root)&&dirname(root)===rt&&(await stat(root)).uid===process.getuid()&&((await stat(root)).mode&0o077)===0,'SETUP_ROOT');
  for(const p of [pgData,pgSocket,dll])need(p.startsWith(root+'/')&&p===await realpath(p),'SETUP_PATH');
  need(dotnet===join(root,'sdk','dotnet')&&dotnet===await realpath(dotnet)&&pgChild instanceof ChildProcess&&live(pgChild)&&
    (await proc(pgChild.pid)).ppid===process.pid&&(await realpath('/proc/'+pgChild.pid+'/exe'))===pg+'postgres','SETUP_PG_HANDLE');
  for(const name of [pg+'psql',pg+'postgres']){const f=await stat(name);need(f.isFile()&&f.uid===0&&!(f.mode&0o022)&&await realpath(name)===name,'PG_TOOL');}
  const ownEnv={PATH:'/usr/bin:/bin',HOME:root,LANG:'C',TZ:'UTC'};
  need(/^[a-f0-9]{40}$/.test(sourceSha)&&await run('/usr/bin/git',['rev-parse','HEAD'],ownEnv,repo,'SOURCE_HEAD')===sourceSha,'SOURCE_HEAD');
  await run('/usr/bin/git',['diff','--quiet','HEAD','--','platform'],ownEnv,repo,'SOURCE_DIRTY');
  need(await run('/usr/bin/git',['ls-files','--others','--exclude-standard','--','platform'],ownEnv,repo,'SOURCE_DIRTY')==='','SOURCE_DIRTY');
  const publish=dirname(dll);need((await text(join(publish,'appsettings.json')))===await text(join(repo,'platform/src/Platform.Api/appsettings.json'))&&
    !(await entries(publish)).some(x=>/^appsettings\..+\.json$/i.test(x)),'PUBLISH_CONFIG');
  const appCfg=JSON.parse(await text(join(publish,'appsettings.json')));
  need(Object.keys(appCfg).every(k=>['Jwt','StudentSessions','Logging','AllowedHosts'].includes(k)),'PUBLISH_CONFIG');
  inspectSplit40PoolDependencies(JSON.parse(await text(join(publish,'Platform.Api.deps.json'))));
  // Digests from the independently pinned exact-source publish step, not computed
  // by this supervisor and handed straight back to itself. Do not equate this
  // local deployment-byte check with exercising every DI/path at runtime.
  const shipped=['Platform.Api','Npgsql','Npgsql.EntityFrameworkCore.PostgreSQL','Microsoft.EntityFrameworkCore','Microsoft.EntityFrameworkCore.Relational','Microsoft.EntityFrameworkCore.Abstractions'].map(x=>x+'.dll');
  need(buildFiles&&same(Object.keys(buildFiles).sort(),[...shipped].sort()),'PUBLISH_ATTESTATION');
  const digest=async path=> createHash('sha256').update(await readFile(path)).digest('hex');
  for(const n of shipped){const path=join(publish,n);need(path===await realpath(path)&&/^[a-f0-9]{64}$/.test(buildFiles[n])&&await digest(path)===buildFiles[n],'PUBLISH_BINARY');}
  const spec=createSplit40LaunchBuilder({fixture,privateRoot:root,dotnet,dll},size)({role:'setup',poolMax:approvedP,testAdmission:false});
  const [file,args,opts]=spec.privateSpawnArguments();need(file===dotnet&&same(args,[dll])&&opts.cwd===publish&&opts.shell===false&&
    spec.receipt.revision===null&&spec.receipt.declaredMaintenanceLease===0,'SETUP_LAUNCH');
  const pass=fixture.compose.services.db.environment.POSTGRES_PASSWORD;
  const sql=(asApp,q,timeout=10000)=>run(pg+'psql',['-X','--no-password','-At','--set=ON_ERROR_STOP=1','-h',asApp?'127.0.0.1':pgSocket,'-p',String(port),
    '-U',asApp?'platform_tests':'runner','-d',asApp?'platform_tests':'postgres','-c',q],
    asApp?{...ownEnv,PGPASSWORD:pass,PGCONNECT_TIMEOUT:'3'}:{...ownEnv,PGCONNECT_TIMEOUT:'3'},root,'SETUP_SQL',timeout);
  const observer=q=>run(pg+'psql',['-X','--no-password','-At','--set=ON_ERROR_STOP=1','-h',pgSocket,'-p',String(port),'-U','runner','-d','platform_tests','-c',q],ownEnv,root,'OBSERVATION_SQL');
  let pgSettings;
  const ownedDb=async(timeout=10000)=>{
    await inspectOwnedSplit40Postmaster(pgChild,pgData,pgSocket);
    const r=JSON.parse(await sql(false,`SELECT json_build_array(current_setting('data_directory'),current_setting('unix_socket_directories'),current_setting('port'),
      current_setting('listen_addresses'),current_setting('max_connections'),current_setting('superuser_reserved_connections'),current_setting('reserved_connections'),
      current_setting('server_version_num'),pg_postmaster_start_time(),(pg_control_system()).system_identifier::text)`,timeout));
    need(same(r.slice(0,7),[pgData,pgSocket,String(port),'127.0.0.1','100','3','0'])&&Number(r[7])>=160000&&Number(r[7])<170000,'DB_IDENTITY');
    pgSettings={version:Number(r[7]),max:Number(r[4]),superuserReserved:Number(r[5]),reserved:Number(r[6])};return [r[8],r[9]];
  };
  const dbId=await ownedDb();
  const gen=JSON.parse(await sql(true,`SELECT json_build_array(pg_postmaster_start_time(),current_user,current_database(),host(inet_server_addr()),inet_server_port(),
    rolconnlimit,datconnlimit,rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls OR pg_has_role(current_user,'pg_use_reserved_connections','USAGE'))
    FROM pg_roles CROSS JOIN pg_database WHERE rolname=current_user AND datname=current_database()`));
  need(same(gen,[dbId[0],'platform_tests','platform_tests','127.0.0.1',port,66,67,false]),'DB_ROLE_BINDING');
  // Conservative conditional ceilings for this serial candidate only: allow two
  // separately bounded ordinary allocations per CLI/web host, one admin slot,
  // one separate observer. No journal/A/B; no runtime admission claim.
  const conservative=2*approvedP+2;
  need(conservative+20<=97&&conservative<=66&&conservative<=67,'SETUP_DECLARED_BUDGET');
  const empty=async()=>{const deadline=Date.now()+5000,remaining=()=>{const ms=deadline-Date.now();need(ms>0,'SURVIVING_BACKENDS');return ms;};do{
    need(same(await ownedDb(remaining()),dbId),'DB_REPLACED');if(await sql(false,countSql,remaining())==='0'){remaining();return;}
    if(Date.now()>=deadline)break;await delay(150);
  }while(true);throw Error('SURVIVING_BACKENDS');};
  await empty();
  need(await sql(true,"SELECT to_regclass('public.\"__EFMigrationsHistory\"') IS NULL")==='t','NONEMPTY_DATABASE');
  need(!(await listeners()).some(x=>[18081,18082].includes(x.port)),'FOREIGN_API');
  const owned=[],nonce=randomUUID(),teachers={},persisted={};let api,stamp,handle;
  const start=async(argv,env)=>{ // only supervisor-owned fd/group controls; payload env,cwd,executable remain frozen
    signal.throwIfAborted();const c=spawn(file,argv,{...opts,env,stdio:'ignore',detached:true});
    owned.push(c);await new Promise((ok,bad)=>{c.once('spawn',ok);c.once('error',()=>{c.failed=true;bad(Error('PROCESS_SPAWN'));});});return c;
  };
  async function cli(flag,extra={}){
    const c=await start([dll,flag],{...opts.env,...extra});
    for(let i=0;i<1200&&live(c);i++){signal.throwIfAborted();await delay(100);};
    need(c.exitCode===0&&c.signalCode===null&&(await membersOfGroup(c.pid)).length===0,'CLI_EXIT');await empty();
  }
  const master=()=>Object.fromEntries(Object.entries(teachers).map(([side,t])=>[side,{workspace:t.workspace,program:t.program,slug:t.slug,email:t.email}]));
  const readBinding=async()=>{const rows=JSON.parse(await observer(bindingSql));
    need(rows.length===2,'SEED_READBACK');const bySide={};for(const side of sides){const r=rows.find(x=>x.slug==='tas-calendar-'+side);
      need(r&&r.email==='calendar-'+side+'@example.invalid','SEED_READBACK');bySide[side]=r;}return bySide;};
  async function identify({allowUnbound=false}={}){signal.throwIfAborted();
    need(live(api)&&(await proc(api.pid)).ppid===process.pid&&(await proc(api.pid)).start===stamp&&
      (await realpath('/proc/'+api.pid+'/exe'))===file&&(await realpath('/proc/'+api.pid+'/cwd'))===publish&&
      same((await text('/proc/'+api.pid+'/cmdline')).split('\0').filter(Boolean),args.length===1?[file,dll]:[]),'SETUP_PID_GENERATION');
    // Compare the actual process environment to our allowlisted private invocation
    // without printing any values. The parsed publish config is checked on each inspection.
    const environment=Object.fromEntries((await text('/proc/'+api.pid+'/environ')).split('\0').filter(Boolean).map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
    need(same(environment,opts.env)&&!Object.keys(environment).some(k=>/(?:StaticRoomRouting|Split40RoomRouting|Split100RoomRouting)/i.test(k))&&
      environment.DOTNET_ENVIRONMENT==='IntegrationTests'&&environment.ASPNETCORE_ENVIRONMENT==='IntegrationTests'&&
      environment.BoardSignalR__PlannedRoomHandoff==='false'&&environment.ASPNETCORE_URLS===origin&&environment.URLS===origin&&
      same(JSON.parse(await text(join(publish,'appsettings.json'))),appCfg)&&!(await entries(publish)).some(x=>/^appsettings\..+\.json$/i.test(x)),'ACTUAL_CONFIG');
    const all=await listeners(), setup=all.filter(x=>x.port===18081);
    need(!all.some(x=>x.port===18082)&&same(await membersOfGroup(api.pid),[api.pid]),'SETUP_PROCESS_SCOPE');
    if(allowUnbound&&setup.length===0)return false;
    need(setup.length===1&&setup[0].address==='0100007F'&&await ownedFD(api.pid,setup[0].inode),'SETUP_LISTENER');
    // Keep the closed launch environment untouched. This muxer resolves frameworks relative to itself.
    // Once the listener exists, corroborate the actual loaded CLR and reject foreign framework mappings.
    const sdkRoot=dirname(file),shared=join(sdkRoot,'shared'),paths=(await text('/proc/'+api.pid+'/maps')).split('\n').map(l=>l.match(/\s(\/.*)$/)?.[1]).filter(Boolean);
    need(paths.includes(join(shared,'Microsoft.NETCore.App','10.0.16','libcoreclr.so'))&&
      paths.filter(p=>/\/shared\/Microsoft\.(?:NETCore|AspNetCore)\.App\//.test(p)).every(p=>['Microsoft.NETCore.App','Microsoft.AspNetCore.App'].some(n=>p.startsWith(join(shared,n,'10.0.16')+'/'))),'ACTUAL_RUNTIME_ORIGIN');
    return true;
  }
  try{
    await cli('--migrate');
    const expected=(await entries(join(repo,'platform/src/Platform.Api/Persistence/Migrations'))).filter(x=>/^\d{14}_.+\.cs$/.test(x)&&!x.endsWith('.Designer.cs')).map(x=>x.slice(0,-3)).sort();
    need(expected.length>0&&same(JSON.parse(await observer('SELECT json_agg("MigrationId" ORDER BY "MigrationId") FROM public."__EFMigrationsHistory"')),expected),'MIGRATION_HISTORY');
    for(const side of sides)teachers[side]={workspace:randomUUID(),program:randomUUID(),slug:'tas-calendar-'+side,email:'calendar-'+side+'@example.invalid',password:randomBytes(32).toString('hex')};
    // All interpolated values here are freshly generated UUIDs or the two closed slugs.
    const inserts=sides.flatMap(s=>{const t=teachers[s];return [
      `INSERT INTO platform."Workspaces" ("Id","Slug","IsActive","CreatedAt") VALUES ('${t.workspace}','${t.slug}',true,NOW())`,
      `INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt") VALUES ('${t.program}','${t.workspace}','TEST-MATH','Synthetic math',true,NOW())`];});
    await sql(true,'BEGIN;'+inserts.join(';')+';COMMIT');await empty();
    for(const side of sides){const t=teachers[side];await cli('--bootstrap-teacher',{TeacherBootstrap__Workspace:t.slug,TeacherBootstrap__Email:t.email,TeacherBootstrap__Password:t.password});}
    Object.assign(persisted,await readBinding());need(same(master(),persisted),'BOOTSTRAP_READBACK');
    await empty();api=await start(args,opts.env);stamp=(await proc(api.pid)).start;handle=api.pid;
    let ready=false,lastStatus=0;for(let i=0;i<100;i++){need(live(api),'SETUP_EXIT_EARLY');
      if(await identify({allowUnbound:true})){
        let r;try{r=await fetch(origin+'/health/ready',{redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(1000)])});}
        catch(e){signal.throwIfAborted();if(e.name!=='TimeoutError'&&e.cause?.code!=='ECONNREFUSED')throw Error('READY_TRANSPORT');}
        if(r){lastStatus=r.status;await r.body?.cancel();if(r.ok){ready=true;break;}need(r.status===503,'READY_HTTP_'+r.status);}
      }await delay(300,undefined,{signal});}
    need(ready,'SETUP_NOT_READY_'+lastStatus);
    const inspect=async(side)=>{need(sides.includes(side),'SIDE');await identify();need(same(await ownedDb(),dbId),'DB_REPLACED');
      const current=await readBinding();need(same(current,persisted),'BOOTSTRAP_CHANGED');
      return {instance:nonce,endpoint:origin,environment:'IntegrationTests',phase:'ordinary-setup',ownedListener:true,routingDisabled:true,routedApisStopped:true,...current[side]};
    };
    const result=await prepareOrdinarySplit40({endpoint:origin,instance:nonce,teachers},{inspect,wait:ms=>delay(ms,undefined,{signal}),
      transport:(uri,opts)=>fetch(uri,{...opts,signal:AbortSignal.any([signal,opts.signal].filter(Boolean))})},size);
    const stop=await terminateOwned(api,owned);need(stop.clean&&!stop.fallback&&stop.gone,'UNCLEAN_API_EXIT');
    need((await membersOfGroup(handle)).length===0&&!(await listeners()).some(r=>[18081,18082].includes(r.port)),'SETUP_STILL_LIVE');await empty();
    const rows=JSON.parse(await observer(`SELECT json_agg(row_to_json(t) ORDER BY t.lesson) FROM (
      SELECT l."Id" AS lesson,l."WorkspaceId" AS workspace,l."GroupClassId" AS "group",
      array_agg(replace(p."MembershipId"::text,'-','') ORDER BY p."MembershipId") AS members
      FROM platform."Lessons" l JOIN platform."LessonParticipants" p ON p."LessonId"=l."Id" AND p."WorkspaceId"=l."WorkspaceId"
      GROUP BY l."Id",l."WorkspaceId",l."GroupClassId") t`));
    need(Array.isArray(rows)&&rows.length===profile.rooms&&await observer('SELECT count(*) FROM platform."Lessons"')===String(profile.rooms),'LESSON_READBACK');
    for(const l of result.lessons){const db=rows.find(x=>x.lesson===l.lesson),r=result.roster.find(x=>x.index===l.index);
      need(r&&db&&db.workspace===l.workspace&&db.group===l.group&&r.workspace===norm(db.workspace)&&r.board==='lesson-'+norm(db.lesson)&&
        same(db.members,r.members.filter(m=>m.role==='student').map(m=>m.membership).sort()),'LESSON_READBACK');}
    await empty();
    const lessonDigest=createHash('sha256').update(result.lessons.slice().sort((a,b)=>a.index-b.index).map(x=>[x.index,x.workspace,x.group,x.lesson].join(':')).join('\n')+'\n').digest('hex');
    if(capture)capture(async(setup,prepareJournal,afterSeed)=>{
      const verifyDb=async()=>{await inspectOwnedSplit40Postmaster(pgChild,pgData,pgSocket);};
      const ensureClosed=async()=>{need(!(await listeners()).some(r=>[18081,18082].includes(r.port)),'CAPTURED_API_REMAINS');await empty();};
      const launchBase=Object.freeze({fixture,privateRoot:root,dotnet,dll});
      // One independent administrative connection at a time; exclude only self.
      let tail=Promise.resolve();
      const census=()=>{const probe=tail.then(async()=>{signal.throwIfAborted();await verifyDb();const db=JSON.parse(await sql(false,`SELECT json_build_array(
        pg_postmaster_start_time(),(pg_control_system()).system_identifier::text,current_setting('max_connections')::int,
        current_setting('superuser_reserved_connections')::int,current_setting('reserved_connections')::int,
        (SELECT rolconnlimit FROM pg_roles WHERE rolname='platform_tests'),(SELECT datconnlimit FROM pg_database WHERE datname='platform_tests'),
        count(*),count(*) FILTER(WHERE backend_type='walsender' OR datname IS DISTINCT FROM 'platform_tests' OR usename IS DISTINCT FROM 'platform_tests' OR host(client_addr) IS DISTINCT FROM '127.0.0.1'))
        FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND backend_type IN ('client backend','walsender')`));
        need(same(db.slice(0,2),dbId)&&same(db.slice(2,7),[pgSettings.max,pgSettings.superuserReserved,pgSettings.reserved,gen[5],gen[6]])&&
          Number.isSafeInteger(db[7])&&Number.isSafeInteger(db[8])&&db[7]>=db[8]&&db[8]>=0,'LIVE_CENSUS');
        return {generation:setup.dbGenerationSha256,capacity:db[2],superuserReserved:db[3],reserved:db[4],roleLimit:db[5],databaseLimit:db[6],clients:db[7],foreign:db[8]};});
        tail=probe.catch(()=>{});return probe;};
      try{return await seedLiveOwners({size,result,teachers,launchBase,signal,dbId,setup,ensureClosed,observeSql:observer,writeSql:q=>sql(true,q),census,prepareJournal,afterSeed});}
      finally{await tail;await ensureClosed();}
    });
    return {status:'SETUP_READBACK_COMPLETE_AWAITING_OUTER_CLEANUP',sourceSha,run:process.env.GITHUB_RUN_ID,dbGenerationSha256:createHash('sha256').update(JSON.stringify(dbId)).digest('hex'),participants:size,lessons:profile.rooms,dbRows:rows.length,orderedLessonSha256:lessonDigest,setupApiExit:0,remainingClientBackends:0,actual:{pg:pgSettings,roleLimit:gen[5],databaseLimit:gen[6],apiExit:stop.exitCode,leaseEnforced:spec.receipt.declaredMaintenanceLease},runtimeAdmission:'BLOCKED',profile:'NOT_RUN'};
  }finally{
    for(const c of owned.toReversed())if(live(c))await terminateOwned(c,owned,'cleanup');
    need(owned.every(c=>!live(c)),'OWNED_CLEANUP');
    for(const c of owned)if(Number.isInteger(c.pid))need((await membersOfGroup(c.pid)).length===0,'OWNED_GROUP_REMAINS');
    need(!(await listeners()).some(r=>[18081,18082].includes(r.port)),'API_LISTENER_REMAINS');await empty(); // check zero even after failure
  }
}
