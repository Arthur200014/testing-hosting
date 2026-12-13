// Setup-only stays board-free. The two live profiles require disjoint owned
// RT-02 loopback fixtures. No CLI, default group launcher or Docker context.
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';

const exec=promisify(execFile),repo='Arthur200014/testing-hosting';
// Outer startup guard only: 639999 is the last admissible tick for the
// shared 200s minimum budget; enrollment and admission recheck actual clocks.
const groups=Symbol('10 x 1+3'),bootstrapLimit=640000-39*12250;
const profile=live=>live===groups?'group40-live':live?'pair40-live':'pair40-setup';
const jobFile=live=>'.github/workflows/scale06-'+profile(live)+'.yml';
const need=v=>{if(!v)throw Error('UNVERIFIED_OWNERSHIP');};
const id=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const countEmpty='SELECT (SELECT count(*) FROM platform."Workspaces") + (SELECT count(*) FROM platform."TeacherUsers") + (SELECT count(*) FROM platform."Programs");';
// Same sole non-API seed as calendar-real-browser.sh: no create UI for programs.
const seed=live=>'INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt") '+
  'SELECT gen_random_uuid(),"Id",\'TEST-MATH\',\'Учебная математика\',true,NOW() '+
  'FROM platform."Workspaces" WHERE "Slug" ~ \'^tas-calendar-'+(live===groups?'group-0[0-9]':'pair-[0-9]{2}')+'$\';';
const readOwners=live=>'SELECT w."Slug", w."Id", p."Id", t."Email", t."Id"'+(live?', m."Id"':'')+' FROM platform."Workspaces" w '+
  'JOIN platform."Programs" p ON p."WorkspaceId"=w."Id" AND p."IsActive" '+
  'JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id" AND m."Role"=\'owner\' AND m."IsActive" '+
  'JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId" AND t."IsActive" '+
  (live===groups?'WHERE p."Code"=\'TEST-MATH\' ':'')+'ORDER BY w."Slug";';

export const checkJob=(...args)=>checkPush(false,...args);
export const checkLiveJob=(...args)=>checkPush(true,...args);
export const checkGroupJob=(...args)=>checkPush(groups,...args);
function checkPush(live,e,event,source){
  if(live===groups)need(event?.before!==event?.after);
  if(live)need(event?.created===false&&event?.deleted===false&&event?.forced===false);
  need(e.GITHUB_ACTIONS==='true'&&e.CI==='true'&&e.GITHUB_EVENT_NAME==='push'&&
    e.GITHUB_REPOSITORY===repo&&e.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9]\d+$/.test(e.GITHUB_RUN_ID)&&
    e.RUNNER_ENVIRONMENT==='github-hosted'&&e.RUNNER_OS==='Linux'&&e.RUNNER_ARCH==='X64'&&
    event?.repository?.full_name===repo&&event.repository.private===false&&event.repository.fork===false&&
    event.before===source&&event.after===e.GITHUB_SHA&&event.ref===e.GITHUB_REF&&
    /^[a-f0-9]{40}$/.test(source)&&/^[a-f0-9]{40}$/.test(e.GITHUB_SHA)&&
    e.GITHUB_REF==='refs/heads/ci/scale06-'+profile(live)+'-'+source&&
    e.GITHUB_WORKFLOW_REF===repo+'/'+jobFile(live)+'@'+e.GITHUB_REF&&
    !Object.keys(e).some(k=>/^(DOCKER_HOST|DOCKER_CONTEXT|DOCKER_CONFIG|COMPOSE_FILE|COMPOSE_PROJECT_NAME|NODE_USE_ENV_PROXY)$/.test(k))&&
    e[live===groups?'TAS_GROUP40_LIVE':live?'TAS_PAIR40_LIVE':'TAS_PAIR40_SETUP_ONLY']==='1'&&
    /^\d{13}$/.test(live===groups?e.TAS_GROUP40_JOB_STARTED_MS:e.TAS_PAIR40_JOB_STARTED_MS)&&
    Object.keys(e).filter(k=>k.startsWith('TAS_')).length===2);
}

// Inspect only the specific deployment created below. Never print raw output.
export const checkContainers=(...args)=>checkStack(false,...args);
export const checkLiveContainers=(...args)=>checkStack(true,...args);
export const checkGroupContainers=(...args)=>checkStack(groups,...args);
function checkStack(live,list,project,api,db){
  need(!live||(live===groups?/^tas-group40-[1-9]\d*-[0-9a-f]{16}$/:/^tas-pair40-[1-9]\d*-[0-9a-f]{16}$/).test(project));
  need(id.test(api)&&id.test(db)&&api!==db&&list.length===2);
  const [http,pg]=list;
  for(const [container,key,service] of [[http,api,'api'],[pg,db,'db']]){
    need(container.Id===key&&container.State.Running===true&&container.RestartCount===0&&
      !!Date.parse(container.State.StartedAt)&&
      container.Config.Labels['com.docker.compose.project']===project&&
      container.Config.Labels['com.docker.compose.service']===service&&
      Object.keys(container.NetworkSettings.Networks).join()===project+'_default');
  }
  const ports=http.NetworkSettings.Ports,bindings=ports['8080/tcp'];
  need(bindings?.length===1&&bindings[0].HostIp==='127.0.0.1'&&bindings[0].HostPort==='18081'&&
    Object.entries(ports).every(([k,v])=>k==='8080/tcp'||v===null)&&
    (live?Object.entries(pg.NetworkSettings.Ports).every(([k,v])=>k==='5432/tcp'||v===null):
      Object.values(pg.NetworkSettings.Ports).every(v=>v===null))&&
    pg.Mounts.some(m=>m.Type==='volume'&&m.Name===project+'_postgres-data'&&m.Destination==='/var/lib/postgresql/data'));
  const apiEnv=http.Config.Env;
  for(const expected of ['ASPNETCORE_ENVIRONMENT=IntegrationTests','StudentSessions__RateLimitPermitLimit=5',
    'StudentSessions__RateLimitWindowSeconds=60','Jwt__LifetimeMinutes=10']){
    const key=expected.split('=')[0].toLowerCase()+'=';
    need(apiEnv.includes(expected)&&apiEnv.filter(v=>v.toLowerCase().startsWith(key)).length===1);
  }
  need(!apiEnv.some(v=>/^(TeacherBootstrap__|TeacherAssignments__|DOTNET_ENVIRONMENT=)/i.test(v)));
  const board=apiEnv.filter(v=>/^Board/i.test(v));
  if(live){
    const map=pg.NetworkSettings.Ports['5432/tcp'];
    need(map?.length===1&&map[0].HostIp==='127.0.0.1'&&map[0].HostPort==='15439'&&
      pg.NetworkSettings.Networks[project+'_default'].Aliases?.includes('test-db')&&
      pg.Config.Env.includes('POSTGRES_DB=platform_tests')&&pg.Config.Env.includes('POSTGRES_USER=platform_tests'));
    const dbLine=apiEnv.filter(v=>/^Database__ConnectionString=/i.test(v));
    need(dbLine.length===1&&/^Database__ConnectionString=Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password=[a-f0-9]{48}$/.test(dbLine[0]));
    need(board.length===5&&board.includes('BoardPrototype__Enabled=true')&&board.includes('BoardSignalR__Enabled=true')&&
      board.includes('BoardPrototype__PermitLifetimeSeconds=120')&&
      ['SigningKey','SceneRootKey'].every(k=>board.some(v=>v.startsWith('BoardPrototype__'+k+'=')&&
        /^[A-Za-z0-9+/]{43}=$/.test(v.split('__'+k+'=')[1])))&&
      apiEnv.includes('Cors__AllowedOrigins__1=http://127.0.0.1:8768'));
    return {environment:'IntegrationTests',ownedListener:true,routingDisabled:true,routedApisStopped:true,
      loginLimit:5,loginWindowSeconds:60,jwtLifetimeSeconds:600,permitLifetimeSeconds:120,boardDisabled:false};
  }
  need(board.length===0);
  return {environment:'IntegrationTests',ownedListener:true,routingDisabled:true,routedApisStopped:true,
    loginLimit:5,loginWindowSeconds:60,jwtLifetimeSeconds:600,permitLifetimeSeconds:null,boardDisabled:true};
}

// Same 24 observations and same 250ms interval. All ESTABLISHED
// sockets count, including idle HTTP; an unverified table cannot pass.
export async function checkPairHostDrain(read,wait,report=()=>{}){
  for(let i=0;i<24;i++){
    const table=await read();
    const states=table.split('\n').map(s=>s.trim().split(/\s+/)).filter(v=>v[1]?.endsWith(':1F90'));
    const listening=states.filter(v=>v[3]==='0A').length;
    const established=states.filter(v=>v[3]==='01').length;
    report({probes:i+1,listening,established});
    if(!listening)throw Error('HOST_NO_LISTENER');
    if(!established)return;
    if(i===23)throw Error('HOST_STILL_CONNECTED');
    await wait(250);
  }
}

// Read one owned log stream to EOF, never an expanding execFile buffer.
// Other API traffic is discarded one complete line at a time. The 1 MiB
// line bound applies even to noise. Preserve the exact candidates from
// createPair40Meter.serverLine, including failed/malformed/duplicate rows.
export async function collectPairLedger(child,signal){
  const lines=[];
  let failure;
  const fail=reason=>{failure=reason;throw Error(reason);};
  async function consume(stream,diagnostic){
    const line=Buffer.alloc(1024*1024),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
    let size=0;
    for await(const chunk of stream){
      signal.throwIfAborted();
      for(let pos=0;pos<chunk.length;){
        const lf=chunk.indexOf(10,pos),end=lf===-1?chunk.length:lf;
        if(size+end-pos>line.length)fail('LEDGER_BOUND');
        size+=chunk.copy(line,size,pos,end);
        if(lf===-1)break;
        let s;
        try{s=decoder.decode(line.subarray(0,size));}catch{fail('LEDGER_ENCODING');}
        if(s.includes('TAS HTTP ')&&s.includes('-sessions')){
          if(diagnostic)fail('LEDGER_STDERR');
          if(size>2048||lines.length>=80)fail('LEDGER_BOUND');
          lines.push(s);
        }
        size=0;pos=lf+1;
      }
    }
    if(size)fail('LEDGER_TRUNCATED');
  }
  try{
    const [[code,stop]]=await Promise.all([
      once(child,'close'),consume(child.stdout,false),consume(child.stderr,true)
    ]);
    if(signal.aborted||stop||code!==0)fail('LEDGER_COMMAND');
    return lines;
  }catch{
    if(child.exitCode===null&&!child.killed)child.kill('SIGKILL');
    throw Error(failure??'LEDGER_STREAM');
  }
}

// No Docker or HTTP defaults here. Budget includes the job's elapsed time;
// before the first login, at least 39 further 12.25s spacings still have to fit.
// Actual enrollment, telemetry, headroom and the full window remain separate.
export function createGroupBootstrap({inspect,prepare,create,read,now,signal}){
  let used=false,last=0;
  function budget(){
    const t=now();
    need(!signal.aborted&&Number.isSafeInteger(t)&&t>=last&&t<bootstrapLimit);
    last=t;
  }
  async function binding(){
    const h=await inspect();budget();
    need(h?.environment==='IntegrationTests'&&h.ownedListener===true&&h.routingDisabled===true&&
      h.routedApisStopped===true&&h.loginLimit===5&&h.loginWindowSeconds===60&&
      h.jwtLifetimeSeconds===600&&h.boardDisabled===false&&h.permitLifetimeSeconds===120);
  }
  return async rooms=>{
    try{
      need(!used);used=true;budget();
      need(Array.isArray(rooms)&&rooms.length===10);
      const seeds=Array.from(rooms,({slug,email,password},i)=>{
        need(slug==='tas-calendar-group-0'+i&&email==='calendar-group-0'+i+'@example.invalid'&&
          typeof password==='string'&&/^[a-f0-9]{48}$/.test(password));
        return Object.freeze({slug,email,password});
      });
      need(new Set(seeds.map(s=>s.password)).size===10);
      await binding();
      await prepare();budget();
      for(const row of seeds){await create(row);budget();}
      const rows=await read();budget();
      need(Array.isArray(rows)&&rows.length===10);
      const seen=new Set();
      const verified=Array.from(rows,({slug,email,workspace,program,teacher,ownerMember},i)=>{
        need(slug===seeds[i].slug&&email===seeds[i].email);
        for(const v of [workspace,program,teacher,ownerMember]){
          need(typeof v==='string'&&uuid.test(v)&&/[1-9a-f]/.test(v)&&!seen.has(v));
          seen.add(v);
        }
        return {slug,email,workspace,program,teacher,ownerMember};
      });
      await binding();
      return verified;
    }catch{throw Error('UNVERIFIED_OWNERSHIP');}
  };
}

export const openOwnedRunner=opts=>openStack(false,opts);
export const openLivePairRunner=opts=>openStack(true,opts);
export const openGroupRunner=opts=>openStack(groups,opts);
async function openStack(live,{now,deadline,signal}){
  const group=live===groups;
  if(live)need(deadline===930000);
  const workflow=jobFile(live);
  const e=process.env;
  need(process.argv.length===2&&Number.isSafeInteger(now())&&now()>=0&&now()<deadline&&
    e.GITHUB_WORKSPACE===process.cwd()&&e.GITHUB_EVENT_NAME==='push'&&e.GITHUB_ACTIONS==='true');
  const git=async(...args)=>(await exec('git',args,{timeout:5000,signal})).stdout.trim();
  const source=await git('rev-parse','HEAD');
  checkPush(live,e,JSON.parse(await readFile(e.GITHUB_EVENT_PATH,'utf8')),source);
  need(await git('rev-parse',e.GITHUB_SHA+'^')===source&&
    await git('diff','--name-status',source,e.GITHUB_SHA)==='A\t'+workflow&&
    await git('status','--porcelain')==='');
  if(group){
    const elapsed=Date.now()-Number(e.TAS_GROUP40_JOB_STARTED_MS),at=now();
    need(!signal.aborted&&elapsed>=0&&elapsed<bootstrapLimit&&Number.isSafeInteger(at)&&
      at>=0&&at<bootstrapLimit&&Math.abs(elapsed-at)<1000);
  }
  const scope=group?'group40-':'pair40-';
  const project='tas-'+scope+e.GITHUB_RUN_ID+'-'+randomBytes(8).toString('hex');
  const env={PATH:e.PATH,HOME:e.HOME,API_PORT:'18081',POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests',
    POSTGRES_PASSWORD:randomBytes(24).toString('hex'),JWT_SIGNING_KEY:randomBytes(48).toString('base64'),
    STUDENT_CODE_PEPPER:randomBytes(48).toString('base64'),
    // Compose interpolates all profiles. The tools profile is never enabled.
    PGADMIN_DEFAULT_PASSWORD:randomBytes(24).toString('hex')};
  if(live){
    env.PAIR_SIGNING=randomBytes(32).toString('base64');
    env.PAIR_SCENE=randomBytes(32).toString('base64');
  }
  let dir,compose,api,db,owned=false,cleaning=false,verifiedEmpty=false,limit=group?bootstrapLimit:deadline;
  const docker=async(args,extra={})=>{
    const at=now(),timeout=limit-at;
    if(group)need(Number.isSafeInteger(at)&&at>=0);
    need(timeout>0);
    const {stdout}=await exec('docker',['--context','default',...args],{env:{...env,...extra},timeout,
      maxBuffer:16*1024*1024,signal:cleaning?undefined:signal});
    return stdout.trim();
  };
  const cleanScope=async()=>{
    for(const kind of ['container','network','volume']){
      const args=[kind,'ls',...(kind==='container'?['-a']:[])];
      const names=await docker([...args,'--format',kind==='container'?'{{.Names}}':'{{.Name}}']);
      need(!names.includes(project));
      need(await docker([...args,'-q','--filter','label=com.docker.compose.project='+project])==='');
    }
  };
  const psql=query=>docker([...compose,'exec','-T','db','psql','-X','-v','ON_ERROR_STOP=1','-U',
    'platform_tests','-d','platform_tests','-Atqc',query]);
  const inspect=async()=>{
    need(owned&&id.test(api)&&id.test(db));
    const list=JSON.parse(await docker(['container','inspect',api,db]));
    const binding=checkStack(live,list,project,api,db);
    if(live)need(list[1].Config.Env.includes('POSTGRES_PASSWORD='+env.POSTGRES_PASSWORD)&&
      list[0].Config.Env.includes('Database__ConnectionString=Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+env.POSTGRES_PASSWORD)&&
      list[0].Config.Env.includes('BoardPrototype__SigningKey='+env.PAIR_SIGNING)&&
      list[0].Config.Env.includes('BoardPrototype__SceneRootKey='+env.PAIR_SCENE));
    return binding;
  };
  async function start(){
    need(!dir&&!owned);
    await cleanScope();
    dir=await mkdtemp(join(e.RUNNER_TEMP,scope));
    const override=join(dir,'setup.yaml'),empty=join(dir,'empty.env');
    await writeFile(empty,'',{flag:'wx'});
    const board=live?[
      '      BoardPrototype__Enabled: "true"','      BoardSignalR__Enabled: "true"',
      '      BoardPrototype__PermitLifetimeSeconds: "120"',
      '      BoardPrototype__SigningKey: ${PAIR_SIGNING}','      BoardPrototype__SceneRootKey: ${PAIR_SCENE}',
      '      Cors__AllowedOrigins__1: http://127.0.0.1:8768',
      '      Database__ConnectionString: Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password=${POSTGRES_PASSWORD}',
      '  db:','    ports: ["127.0.0.1:15439:5432"]','    networks:','      default:','        aliases: [test-db]',''
    ].join('\n'):'';
    await writeFile(override,'services:\n  api:\n    environment:\n      ASPNETCORE_ENVIRONMENT: IntegrationTests\n'+board,{flag:'wx'});
    compose=['compose','--env-file',empty,'-p',project,'-f','compose.yaml','-f',override];
    need((await docker([...compose,'config','--services'])).split('\n').sort().join()==='api,db,migrate');
    owned=true;
    await docker([...compose,'up','--build','-d','db','migrate','api']);
    api=await docker([...compose,'ps','-q','api']);
    db=await docker([...compose,'ps','-q','db']);
    await inspect();
    // Readiness only. No sign-in or write is ever retried.
    for(let i=0;i<45;i++){
      need(now()<limit&&!signal.aborted);
      let ready=false;
      try{
        const r=await fetch('http://127.0.0.1:18081/health/ready',{redirect:'error',
          signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])});
        await r.body?.cancel();
        ready=r.status===200;
      }catch{}
      if(ready){need(await psql(countEmpty)==='0');verifiedEmpty=true;return;}
      await delay(2000,undefined,{signal});
    }
    throw Error('NOT_READY');
  }
  const prepare=()=>docker([...compose,'--profile','admin','build','teacher-bootstrap']);
  const create=room=>docker([...compose,'--profile','admin','run','-T','--rm','--no-deps','teacher-bootstrap'],{
    TEACHER_BOOTSTRAP_EMAIL:room.email,TEACHER_BOOTSTRAP_WORKSPACE:room.slug,TEACHER_BOOTSTRAP_PASSWORD:room.password});
  async function read(){
    await psql(seed(live));
    if(group)need(await psql(countEmpty)==='30');
    const owners=readOwners(live);
    const rows=(await psql(owners)).split('\n').map(line=>{
      const [slug,workspace,program,email,teacher,...extra]=line.split('|');
      if(live){
        need(extra.length===1&&[workspace,program,teacher,extra[0]].every(x=>uuid.test(x)));
        return {slug,workspace,program,email,teacher,ownerMember:extra[0]};
      }
      need(!extra.length&&[workspace,program,teacher].every(x=>uuid.test(x)));
      return {slug,workspace,program,email,teacher};
    });
    return rows;
  }
  const provision=group?createGroupBootstrap({inspect,prepare,create,read,now,signal}):null;
  async function bootstrap(rooms){
    if(group){
      need(owned&&verifiedEmpty&&!cleaning);verifiedEmpty=false;
      const verified=await provision(rooms);
      need(!cleaning);limit=deadline;
      return verified;
    }
    need(owned&&rooms.length===20);
    await prepare();
    for(const room of rooms)await create(room);
    const rows=await read();
    need(rows.length===20&&new Set(rows.flatMap(r=>[r.workspace,r.program,r.teacher])).size===60);
    return rows;
  }
  async function cleanup(){
    cleaning=true;limit=deadline+75000; // leave 15s inside the 18 minute ceiling
    let ok=true;
    if(owned){
      try{await docker([...compose,'--profile','admin','down','--timeout','10','--volumes','--remove-orphans']);}
      catch{ok=false;}
      try{await cleanScope();}catch{ok=false;}
    }else ok=false;
    if(dir)await rm(dir,{recursive:true});
    return ok;
  }
  // No runner-supplied SQL. A fresh, empty test schema and sole SignalR
  // writer must be proven before joining; attest all saved revisions after.
  const journal=async prepare=>{
    await inspect();
    need(await psql("SELECT to_regnamespace('tas_board_rt02_test') IS NULL")==='t');
    await prepare('postgres://platform_tests:'+env.POSTGRES_PASSWORD+'@127.0.0.1:15439/platform_tests');
    await inspect();
    need(await psql("SELECT mode FROM tas_board_rt02_test.writer_fence WHERE singleton")==='signalr'&&
      await psql('SELECT count(*) FROM tas_board_rt02_test.board_heads')==='0');
  };
  const drain=async(step=()=>{},probe=()=>{})=>{
    step('inspect');
    await inspect();
    step('tcp');
    await checkPairHostDrain(()=>docker(['exec',api,'cat','/proc/net/tcp','/proc/net/tcp6']),
      ms=>delay(ms,undefined,{signal}),probe);
    step('journal-query');
    const rows=await psql("SELECT h.workspace,h.board,h.revision,count(f.seq),string_agg(DISTINCT f.actor,',' ORDER BY f.actor),min(f.seq),max(f.seq) "+
      'FROM tas_board_rt02_test.board_heads h LEFT JOIN tas_board_rt02_test.board_frames f USING(workspace,board) '+
      'GROUP BY h.workspace,h.board,h.revision');
    step('writer-fence');
    if(await psql("SELECT mode FROM tas_board_rt02_test.writer_fence WHERE singleton")!=='signalr')
      throw Error('HOST_WRITER_FENCE');
    return rows.split('\n').map(s=>s.split('|'));
  };
  const ledger=async()=>{
    const args=[...compose,'logs','--no-color','--no-log-prefix','--timestamps','api'];
    if(!live)return (await docker(args)).split('\n');
    // verify() immediately re-inspected this owned project. No shell, no
    // tail/since, no retries. Only read api and respect the original deadline.
    const timeout=limit-now();
    need(owned&&!cleaning&&id.test(api)&&timeout>0&&!signal.aborted);
    const child=spawn('docker',['--context','default',...args],{env,signal,timeout,
      stdio:['ignore','pipe','pipe'],shell:false,killSignal:'SIGKILL'});
    return collectPairLedger(child,signal);
  };
  return {live:true,start,bootstrap,inspect,cleanup,...(live?{journal,drain}:{}),ledger};
}
