// Owned loopback fixture for the isolated Pair40 setup-only job. No CLI inputs,
// no remote Docker context, shared workspace, .env, exposed DB or board service.
import {execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';

const exec=promisify(execFile),repo='Arthur200014/testing-hosting';
const workflow='.github/workflows/scale06-pair40-setup.yml';
const need=v=>{if(!v)throw Error('UNVERIFIED_OWNERSHIP');};
const id=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const countEmpty='SELECT (SELECT count(*) FROM platform."Workspaces") + (SELECT count(*) FROM platform."TeacherUsers") + (SELECT count(*) FROM platform."Programs");';
// Same sole non-API seed as calendar-real-browser.sh: no create UI for programs.
const seed='INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt") '+
  'SELECT gen_random_uuid(),"Id",\'TEST-MATH\',\'Учебная математика\',true,NOW() '+
  'FROM platform."Workspaces" WHERE "Slug" ~ \'^tas-calendar-pair-[0-9]{2}$\';';
const readOwners='SELECT w."Slug", w."Id", p."Id", t."Email", t."Id" FROM platform."Workspaces" w '+
  'JOIN platform."Programs" p ON p."WorkspaceId"=w."Id" AND p."IsActive" '+
  'JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id" AND m."Role"=\'owner\' AND m."IsActive" '+
  'JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId" AND t."IsActive" ORDER BY w."Slug";';

export function checkJob(e,event,source){
  need(e.GITHUB_ACTIONS==='true'&&e.CI==='true'&&e.GITHUB_EVENT_NAME==='push'&&
    e.GITHUB_REPOSITORY===repo&&e.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9]\d+$/.test(e.GITHUB_RUN_ID)&&
    e.RUNNER_ENVIRONMENT==='github-hosted'&&e.RUNNER_OS==='Linux'&&e.RUNNER_ARCH==='X64'&&
    event?.repository?.full_name===repo&&event.repository.private===false&&event.repository.fork===false&&
    event.before===source&&event.after===e.GITHUB_SHA&&event.ref===e.GITHUB_REF&&
    /^[a-f0-9]{40}$/.test(source)&&/^[a-f0-9]{40}$/.test(e.GITHUB_SHA)&&
    e.GITHUB_REF==='refs/heads/ci/scale06-pair40-setup-'+source&&
    e.GITHUB_WORKFLOW_REF===repo+'/'+workflow+'@'+e.GITHUB_REF&&
    !Object.keys(e).some(k=>/^(DOCKER_HOST|DOCKER_CONTEXT|DOCKER_CONFIG|COMPOSE_FILE|COMPOSE_PROJECT_NAME|NODE_USE_ENV_PROXY)$/.test(k))&&
    e.TAS_PAIR40_SETUP_ONLY==='1'&&/^\d{13}$/.test(e.TAS_PAIR40_JOB_STARTED_MS)&&
    Object.keys(e).filter(k=>k.startsWith('TAS_')).length===2);
}

// Inspect only the specific deployment created below. Never print raw output.
export function checkContainers(list,project,api,db){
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
    Object.values(pg.NetworkSettings.Ports).every(v=>v===null)&&
    pg.Mounts.some(m=>m.Type==='volume'&&m.Name===project+'_postgres-data'&&m.Destination==='/var/lib/postgresql/data'));
  const apiEnv=http.Config.Env;
  for(const expected of ['ASPNETCORE_ENVIRONMENT=IntegrationTests','StudentSessions__RateLimitPermitLimit=5',
    'StudentSessions__RateLimitWindowSeconds=60','Jwt__LifetimeMinutes=10']){
    const key=expected.split('=')[0].toLowerCase()+'=';
    need(apiEnv.includes(expected)&&apiEnv.filter(v=>v.toLowerCase().startsWith(key)).length===1);
  }
  need(!apiEnv.some(v=>/^(Board|TeacherBootstrap__|TeacherAssignments__|DOTNET_ENVIRONMENT=)/i.test(v)));
  return {environment:'IntegrationTests',ownedListener:true,routingDisabled:true,routedApisStopped:true,
    loginLimit:5,loginWindowSeconds:60,jwtLifetimeSeconds:600,permitLifetimeSeconds:null,boardDisabled:true};
}

export async function openOwnedRunner({now,deadline,signal}){
  const e=process.env;
  need(process.argv.length===2&&Number.isSafeInteger(now())&&now()>=0&&now()<deadline&&
    e.GITHUB_WORKSPACE===process.cwd()&&e.GITHUB_EVENT_NAME==='push'&&e.GITHUB_ACTIONS==='true');
  const git=async(...args)=>(await exec('git',args,{timeout:5000,signal})).stdout.trim();
  const source=await git('rev-parse','HEAD');
  checkJob(e,JSON.parse(await readFile(e.GITHUB_EVENT_PATH,'utf8')),source);
  need(await git('rev-parse',e.GITHUB_SHA+'^')===source&&
    await git('diff','--name-status',source,e.GITHUB_SHA)==='A\t'+workflow&&
    await git('status','--porcelain')==='');
  const project='tas-pair40-'+e.GITHUB_RUN_ID+'-'+randomBytes(8).toString('hex');
  const env={PATH:e.PATH,HOME:e.HOME,API_PORT:'18081',POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests',
    POSTGRES_PASSWORD:randomBytes(24).toString('hex'),JWT_SIGNING_KEY:randomBytes(48).toString('base64'),
    STUDENT_CODE_PEPPER:randomBytes(48).toString('base64'),
    // Compose interpolates all profiles. The tools profile is never enabled.
    PGADMIN_DEFAULT_PASSWORD:randomBytes(24).toString('hex')};
  let dir,compose,api,db,owned=false,cleaning=false,limit=deadline;
  const docker=async(args,extra={})=>{
    const timeout=limit-now();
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
    return checkContainers(JSON.parse(await docker(['container','inspect',api,db])),project,api,db);
  };
  async function start(){
    need(!dir&&!owned);
    await cleanScope();
    dir=await mkdtemp(join(e.RUNNER_TEMP,'pair40-'));
    const override=join(dir,'setup.yaml'),empty=join(dir,'empty.env');
    await writeFile(empty,'',{flag:'wx'});
    await writeFile(override,'services:\n  api:\n    environment:\n      ASPNETCORE_ENVIRONMENT: IntegrationTests\n',{flag:'wx'});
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
      if(ready){need(await psql(countEmpty)==='0');return;}
      await delay(2000,undefined,{signal});
    }
    throw Error('NOT_READY');
  }
  async function bootstrap(rooms){
    need(owned&&rooms.length===20);
    const admin=[...compose,'--profile','admin'];
    await docker([...admin,'build','teacher-bootstrap']);
    for(const room of rooms){
      await docker([...admin,'run','-T','--rm','--no-deps','teacher-bootstrap'],{
        TEACHER_BOOTSTRAP_EMAIL:room.email,TEACHER_BOOTSTRAP_WORKSPACE:room.slug,TEACHER_BOOTSTRAP_PASSWORD:room.password});
    }
    await psql(seed);
    const rows=(await psql(readOwners)).split('\n').map(line=>{
      const [slug,workspace,program,email,teacher,...extra]=line.split('|');
      need(!extra.length&&[workspace,program,teacher].every(x=>uuid.test(x)));
      return {slug,workspace,program,email,teacher};
    });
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
  return {live:true,start,bootstrap,inspect,cleanup,
    ledger:async()=>(await docker([...compose,'logs','--no-color','--no-log-prefix','--timestamps','api'])).split('\n')};
}
