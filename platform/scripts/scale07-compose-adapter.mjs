// Read-only local Compose adapter for SCALE-07. No start, stop, remove, or prune.
// Real lifecycle admission remains blocked until process/ownership evidence is proven.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {realpathSync, statSync, mkdtempSync, writeFileSync, rmSync, rmdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {isDeepStrictEqual} from 'node:util';
import {verifyFixture,verifyOwnerTopology,verifySourcePins} from './scale07-two-instance-offline.mjs';
import {observeOrdinary} from './scale07-runtime-evidence.mjs';
import {collectResolvedDiagnostics} from './scale07-compose-diagnostics.mjs';
const exec=promisify(execFile), socket='/var/run/docker.sock';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const id=/^[a-f0-9]{64}$/, projectPattern=/^tas-scale07-[a-f0-9]{24}$/;
const services=['db','migrate','api_a','api_b'];
const label='com.docker.compose.';
const sql="SELECT json_build_object('database',current_database(),'user',current_user,'capacity',current_setting('max_connections')::int,'superuserReserved',current_setting('superuser_reserved_connections')::int,'reserved',current_setting('reserved_connections')::int,'otherClientBackends',(SELECT count(*) FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()))";
export const timeouts=Object.freeze({version:5000,config:15000,list:5000,inspect:5000,top:5000,db:5000});
// No environment Docker host/context overrides, no shell, and no remote daemon.
export function commandSpec(kind,{project,root,file,type,resource}={}){
  const base=['--host','unix:///var/run/docker.sock'];
  if(kind==='version')return {args:[...base,'version','--format','{{.Server.Version}}'],timeout:timeouts.version};
  need(projectPattern.test(project),'PROJECT_INVALID');
  if(kind==='config'){
    need(typeof root==='string'&&root.startsWith('/')&&typeof file==='string'&&file.startsWith('/'),'PATH_INVALID');
    return {args:[...base,'compose','--project-name',project,'--project-directory',root,'--env-file','/dev/null','--file',file,'--profile','scale07-offline','config','--format','json'],timeout:timeouts.config};
  }
  need(['container','network','volume'].includes(type),'RESOURCE_TYPE_INVALID');
  if(kind==='list'||kind==='list-names')return {args:[...base,type,'ls',...(type==='container'?['--all','--no-trunc']:[]),'--filter',kind==='list'?'label='+label+'project='+project:'name='+project,'--quiet'],timeout:timeouts.list};
  if(kind==='inspect'){
    need(type==='volume'?resource===project+'_postgres-data':id.test(resource),'RESOURCE_ID_INVALID');
    return {args:[...base,type,'inspect',resource],timeout:timeouts.inspect};
  }
  if(kind==='top'){
    need(type==='container'&&id.test(resource),'RESOURCE_ID_INVALID');
    return {args:[...base,'container','top',resource,'-eo','pid,ppid,args'],timeout:timeouts.top};
  }
  if(kind==='db'){
    need(type==='container'&&id.test(resource),'DB_ID_INVALID');
    return {args:[...base,'exec',resource,'psql','-X','-v','ON_ERROR_STOP=1','-At','-U','platform_tests','-d','platform_tests','-c',sql],timeout:timeouts.db};
  }
  throw Error('COMMAND_NOT_ALLOWED');
}
// Ownership requires both actual inspect metadata and a previously recorded
// creation receipt. Matching a project label/name alone grants no authority.
export function verifyOwned(project,type,actual,receipt){
  need(projectPattern.test(project)&&receipt?.project===project&&receipt.type===type,'OWNERSHIP_UNPROVEN');
  const labels=type==='container'?actual?.Config?.Labels:actual?.Labels;
  need(labels?.[label+'project']===project,'FOREIGN_PROJECT');
  if(type==='container'){
    need(id.test(actual?.Id)&&actual.Id===receipt.id&&services.includes(receipt.service)&&labels[label+'service']===receipt.service,'CONTAINER_IDENTITY');
    need(actual.Name==='/'+project+'-'+receipt.service+'-1'&&labels[label+'oneoff']==='False','CONTAINER_NAME');
  }else if(type==='network'){
    need(id.test(actual?.Id)&&actual.Id===receipt.id&&actual.Name===project+'_default'&&labels[label+'network']==='default','NETWORK_IDENTITY');
  }else if(type==='volume'){
    // Docker volumes have no immutable container-style ID. Do not treat name
    // and labels as sufficient for deletion; require creation time as well.
    need(actual.Name===project+'_postgres-data'&&receipt.name===actual.Name&&labels[label+'volume']==='postgres-data'&&typeof receipt.createdAt==='string'&&receipt.createdAt.length>0&&actual.CreatedAt===receipt.createdAt&&actual.Driver==='local'&&Object.keys(actual.Options??{}).length===0,'VOLUME_IDENTITY');
  }else throw Error('RESOURCE_TYPE_INVALID');
  return true;
}
export function parseDbSettings(stdout){
  let r;try{r=JSON.parse(stdout);}catch{throw Error('DB_RESPONSE_INVALID');}
  need(r?.database==='platform_tests'&&r.user==='platform_tests','DB_IDENTITY_MISMATCH');
  need([r.capacity,r.superuserReserved,r.reserved,r.otherClientBackends].every(x=>Number.isSafeInteger(x)&&x>=0),'DB_RESPONSE_INVALID');
  need(r.capacity===100&&r.superuserReserved===3&&r.reserved===0,'DB_SETTINGS_MISMATCH');
  return {capacity:r.capacity,superuserReserved:r.superuserReserved,reserved:r.reserved,otherClientBackends:r.otherClientBackends,safetyMargin:20,source:'PSQL_OBSERVATION',phaseBound:'NOT_PROVEN'};
}
// Compose 2.38.2 / compose-go 2.7.1 serializes zero-valued IPAMConfig as {}.
// Admit exactly that representation, not an IPAM configuration or extra network fields.
export function verifyResolvedNetwork(networks,projectName){
  const n=networks?.default;
  need(isDeepStrictEqual(Object.keys(networks??{}),['default'])&&n&&typeof n==='object'&&!Array.isArray(n)&&n.name===projectName+'_default'&&Object.keys(n).every(k=>['name','driver','ipam'].includes(k))&&(!Object.hasOwn(n,'driver')||n.driver==='bridge')&&(!Object.hasOwn(n,'ipam')||isDeepStrictEqual(n.ipam,{})),'RESOLVED_NETWORK');
  return true;
}
// Compare critical effective Compose fields against the already validated input.
// Unknown normalized fields fail closed rather than silently permitting launch.
function runResolvedChecks(fixture,c,root,check){
  const f=fixture.compose;
  const only=(o,keys)=>o&&Object.keys(o).every(k=>keys.includes(k));
  check('project','RESOLVED_EXTRA_FIELD',()=>only(c,['name','services','networks','volumes']));
  check('project','RESOLVED_SERVICES',()=>c?.name===f.name&&isDeepStrictEqual(Object.keys(c.services??{}).sort(),Object.keys(f.services).sort()));
  check('network.default','RESOLVED_NETWORK',()=>verifyResolvedNetwork(c?.networks,f.name));
  check('volume.postgres-data','RESOLVED_VOLUME',()=>isDeepStrictEqual(Object.keys(c.volumes??{}),['postgres-data'])&&c.volumes['postgres-data'].name===f.name+'_postgres-data'&&only(c.volumes['postgres-data'],['name','driver'])&&(!c.volumes['postgres-data'].driver||c.volumes['postgres-data'].driver==='local'));
  for(const [name,want] of Object.entries(f.services)){
    const got=c?.services?.[name];
    check('service.'+name,'RESOLVED_EXTRA_SERVICE_FIELD',()=>only(got,['build','image','profiles','restart','environment','command','entrypoint','ports','volumes','networks','healthcheck']));
    check('service.'+name,'RESOLVED_ENV',()=>isDeepStrictEqual(got.environment,want.environment)&&got.restart==='no'&&isDeepStrictEqual(got.profiles,want.profiles));
    const ports=p=>(p??[]).map(x=>[x.host_ip,String(x.published),Number(x.target),x.protocol]);
    // compose-go v2.7.1 portDefaults supplies ingress when omitted; the
    // standalone Compose binding path uses host_ip/published/target/protocol.
    const portFields=['host_ip','published','target','protocol','mode'];
    check('service.'+name,'RESOLVED_PORT',()=>(!Object.hasOwn(got,'ports')||Array.isArray(got.ports)&&got.ports.every(p=>p&&typeof p==='object'&&!Array.isArray(p)&&only(p,portFields)&&(!Object.hasOwn(p,'mode')||p.mode==='ingress')))&&isDeepStrictEqual(ports(got.ports),ports(want.ports)));
    check('service.'+name,'RESOLVED_PROCESS_POLICY',()=>isDeepStrictEqual(got.command??null,want.command??null)&&(!Object.hasOwn(got,'entrypoint')||got.entrypoint===null)&&!got.privileged&&!got.network_mode&&!got.container_name&&!got.deploy&&!got.volumes_from&&!got.devices&&!got.cap_add);
    if(want.build)check('service.'+name,'RESOLVED_BUILD',()=>!Object.hasOwn(got,'image')&&only(got.build,['context','target','dockerfile'])&&got.build?.context===resolve(root,'platform')&&got.build.target==='runtime'&&(!got.build.dockerfile||got.build.dockerfile==='Dockerfile'));
    else check('service.'+name,'RESOLVED_IMAGE',()=>!Object.hasOwn(got,'build')&&got.image===want.image);
    check('service.'+name,'RESOLVED_SERVICE_NETWORK',()=>isDeepStrictEqual(Object.keys(got.networks??{}),['default']));
    if(name==='db'){
      check('service.'+name,'RESOLVED_DB_ALIAS',()=>only(got.networks.default,['aliases'])&&isDeepStrictEqual(got.networks.default?.aliases,['test-db']));
      check('service.'+name,'RESOLVED_DB_HEALTH',()=>isDeepStrictEqual(got.healthcheck,want.healthcheck));
      // Only the reported named-volume shape: no copy/subpath/driver options,
      // alternate mount kind, or unrecognized nested properties.
      check('service.'+name,'RESOLVED_DB_MOUNT',()=>{
        const v=got.volumes;
        if(!Array.isArray(v)||v.length!==1)return false;
        const m=v[0];
        return m&&typeof m==='object'&&!Array.isArray(m)&&only(m,['type','source','target','read_only','volume'])&&m.type==='volume'&&m.source==='postgres-data'&&m.target==='/var/lib/postgresql/data'&&(!Object.hasOwn(m,'read_only')||m.read_only===false)&&(!Object.hasOwn(m,'volume')||isDeepStrictEqual(m.volume,{}));
      });
    }else check('service.'+name,'RESOLVED_EXTRA_MOUNT',()=>!got.volumes?.length&&!got.healthcheck&&(!got.networks.default||Object.keys(got.networks.default).length===0));
  }
  check('services','RESOLVED_OWNER_TOPOLOGY',()=>verifyOwnerTopology(fixture,c?.services));
}
export function verifyResolved(fixture,c,root){
  verifyFixture(fixture);
  runResolvedChecks(fixture,c,root,(_scope,category,predicate)=>need(predicate(),category));
  return true;
}
export function diagnoseResolved(fixture,c,root){
  verifyFixture(fixture);
  return collectResolvedDiagnostics(c,check=>runResolvedChecks(fixture,c,root,check));
}
async function localRunner(spec){
  // Use only the default local Unix socket. No install or fallback.
  let s;try{s=statSync(socket);}catch{throw Error('LOCAL_DOCKER_SOCKET_MISSING');}
  need(s.isSocket(),'LOCAL_DOCKER_SOCKET_INVALID');
  try{const r=await exec('docker',spec.args,{timeout:spec.timeout,killSignal:'SIGKILL',maxBuffer:2*1024*1024,env:{PATH:process.env.PATH??'/usr/bin:/bin',HOME:process.env.HOME??'/nonexistent',LANG:'C'}});return r.stdout;}
  catch(e){throw Error(e.code==='ENOENT'?'DOCKER_CLI_MISSING':e.killed?'DOCKER_COMMAND_TIMEOUT':'DOCKER_COMMAND_FAILED');}
}
export function createLocalComposeAdapter({runner=localRunner}={}){
  // Injected runners are exclusively contract tests; cannot promote admission.
  const execute=(kind,params)=>runner(commandSpec(kind,params));
  return Object.freeze({kind:'local-compose-readonly',
    async preflight(fixture,root){
      const declared=verifyFixture(fixture);const project=fixture.compose.name;
      const sourceAudit=runner===localRunner?verifySourcePins(root):{status:'NOT_RUN_SIMULATED'};
      const version=(await execute('version')).trim();need(/^\d+\.\d+/.test(version),'DOCKER_VERSION_UNPROVEN');
      root=realpathSync(root);need(statSync(join(root,'platform','Dockerfile')).isFile(),'REPO_ROOT_INVALID');
      const dir=mkdtempSync(join(tmpdir(),'scale07-config-'));const file=join(dir,'compose.json');
      try{writeFileSync(file,JSON.stringify(fixture.compose),{mode:0o600});
        const normalized=JSON.parse(await execute('config',{project,root,file}));
        try{verifyResolved(fixture,normalized,root);}catch(error){
          // Attach only the safe aggregate, preserving the original failure.
          try{error.resolvedDiagnostic=diagnoseResolved(fixture,normalized,root);}
          catch{error.resolvedDiagnostic={status:'DIAGNOSTIC_UNAVAILABLE'};}
          throw error;
        }
        for(const type of ['container','network','volume'])for(const kind of ['list','list-names'])need(!(await execute(kind,{project,type})).trim(),'PROJECT_COLLISION');
        return {configuration:'RESOLVED_MATCH',sourceAudit,projectEmpty:true,topology:verifyOwnerTopology(fixture,normalized.services),
          declaredBudget:{scope:'DECLARED_ONLY',safetyMargin:20,phases:declared.phases},effectiveDbSettings:'NOT_RUN',
          execution:runner===localRunner?'LOCAL_READ_ONLY':'SIMULATED_COMMANDS',runtimeAdmission:'BLOCKED',reason:'LIVE_PROCESS_AND_OWNERSHIP_PROOF_NOT_IMPLEMENTED'};
      }finally{rmSync(file,{force:true});rmdirSync(dir);}
    },
    async observeOrdinary(fixture,receipts,root){
      verifyFixture(fixture);
      const sourceAudit=runner===localRunner?verifySourcePins(root):{status:'NOT_RUN_SIMULATED'};
      const evidence=await observeOrdinary(fixture,receipts,{execute,verifyOwned,parseDbSettings});
      return {...evidence,sourceAudit,execution:runner===localRunner?'LOCAL_READ_ONLY':'SIMULATED_COMMANDS'};
    },
    async readDatabase(project,receipt){
      const result=JSON.parse(await execute('inspect',{project,type:'container',resource:receipt.id}));
      need(Array.isArray(result)&&result.length===1,'INSPECT_RESPONSE_INVALID');
      verifyOwned(project,'container',result[0],receipt);need(receipt.service==='db'&&result[0].State?.Running===true,'DB_NOT_RUNNING');
      return {...parseDbSettings(await execute('db',{project,type:'container',resource:receipt.id})),execution:runner===localRunner?'LOCAL_READ_ONLY':'SIMULATED_COMMANDS'};
    }
  });
}
