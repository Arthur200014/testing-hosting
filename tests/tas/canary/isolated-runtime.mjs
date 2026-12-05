// Real isolated Docker images and PostgreSQL. All credentials are generated
// for the disposable network, not retrieved from any connected system.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
export const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../..');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.TAS_DISPOSABLE_CANARY,'1');
export const origin='http://127.0.0.1:18081';
const baseSha='19d4a6af065f3a1f0183c4086d7333eea46b054a';
const prefix='tas-sa03-canary-'+randomBytes(6).toString('hex');
const temp=mkdtempSync(join(tmpdir(),prefix+'-'));
export const paths={old:join(temp,'baseline'),next:join(temp,'candidate')};
const network=prefix+'-net',db=prefix+'-db',volume=prefix+'-data',api=prefix+'-api';
const images={old:prefix+':old',next:prefix+':next'};
export const password=randomBytes(24).toString('hex');
const pgPassword=randomBytes(24).toString('hex'),key=n=>randomBytes(n).toString('base64');
const common={
 Database__ConnectionString:'Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+pgPassword,
 Jwt__Issuer:'tas-canary',Jwt__Audience:'tas-canary',Jwt__SigningKey:key(48),Jwt__LifetimeMinutes:'10',
 StudentCodes__Pepper:key(48),Cors__AllowedOrigins__0:origin,ASPNETCORE_URLS:'http://+:8080',
 ASPNETCORE_ENVIRONMENT:'IntegrationTests',DOTNET_EnableDiagnostics:'0',
 BoardPrototype__Enabled:'true',BoardPrototype__HostedPilot:'true',BoardPrototype__HostedOrigin:origin,
 BoardPrototype__SigningKey:key(32),BoardPrototype__SceneRootKey:key(32),
 BoardSignalR__Enabled:'true',BoardSignalR__HostedContractTest:'true'
};
const report={scope:'isolated candidate only',events:[],result:'FAIL'};
const evidence=process.env.SA03_CANARY_EVIDENCE||join(temp,'evidence.json');
function save(){mkdirSync(dirname(evidence),{recursive:true});writeFileSync(evidence,JSON.stringify(report,null,2)+'\n');}
export function event(step,details={}){const row={step,...details};report.events.push(row);console.log(JSON.stringify(row));save();}
export function finish(){report.result='PASS';save();}
export function run(command,args,options={}){return (execFileSync(command,args,{cwd:root,encoding:'utf8',timeout:600000,maxBuffer:8*1024*1024,...options})??'').trim();}
function d(...args){return run('docker',args);}
function cleanup(command,args){try{run(command,args,{stdio:['ignore','pipe','pipe']});}catch{}}
export function sql(statement){return run('docker',['exec','-i',db,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','platform_tests','-d','platform_tests'],{input:statement});}
function containerRun(name,image,env,args=[]){
 const flags=Object.keys(env).flatMap(k=>['--env',k]);
 run('docker',['run','-d','--name',name,'--network',network,...args,...flags,image],{env:{...process.env,...env}});
}
function stop(){cleanup('docker',['stop','-t','5',api]);cleanup('docker',['rm',api]);}
export const ids={};
function build(version){
 const path=paths[version],sha=run('git',['rev-parse','HEAD'],{cwd:path});
 assert.equal(run('git',['status','--porcelain'],{cwd:path}),'');
 const source=run('bash',['platform/scripts/release-source-id.sh'],{cwd:path});
 run('docker',['build','--target','runtime','--build-arg','TAS_BUILD_COMMIT='+sha,'-t',images[version],join(path,'platform')],{stdio:['ignore','inherit','inherit']});
 const meta=JSON.parse(d('run','--rm','--entrypoint','cat',images[version],'/app/tas-release.json'));
 assert.deepEqual(meta,{schema:1,commit:sha,sourceId:source});
 ids[version]={sha,source,image:d('image','inspect','--format','{{.Id}}',images[version])};
 event('image-built',{version,...ids[version]});
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export let running;
async function until(fn,message,seconds=75){for(let i=0;i<seconds;i++){if(await fn())return;await delay(1000);}throw new Error(message);}
export async function start(version,flags={}){
 stop();
 containerRun(api,images[version],{...common,...flags},['-p','127.0.0.1:18081:8080']);
 running=ids[version];
 assert.equal(d('inspect','--format','{{.Image}}',api),running.image);
 await until(async()=>{try{return (await fetch(origin+'/health/ready',{signal:AbortSignal.timeout(2000)})).status===200;}catch{return false;}},'isolated API failed readiness');
 const v=await fetch(origin+'/health/version');assert.equal(v.status,200);assert.equal((await v.json()).commit,running.sha);
}
export async function call(path,status,{token,data}={}){
 const res=await fetch(origin+'/api/v1/'+path,{method:data===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(12000),
 headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data===undefined?{}:{'Content-Type':'application/json'})},
 body:data===undefined?undefined:JSON.stringify(data)});
 assert.equal(res.status,status,path);
 assert.equal(res.headers.get('x-tas-commit'),running.sha,path+' wrong build');
 assert.equal(res.headers.get('x-tas-source'),running.source,path+' wrong source');
 return status===200||status===201?await res.json():null;
}
export function fingerprint(){
 const tables=['InteractiveSessions','InteractiveParticipants','InteractiveStreams','InteractiveEvents','InteractiveEventArchive','InteractiveCheckpoints'];
 const fields=tables.map(t=>"'"+t+"',(SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text) FROM platform.\""+t+"\" x)").join(',');
 return sql("SELECT encode(sha256(convert_to(jsonb_build_object("+fields+")::text,'UTF8')),'hex');");
}
export function dbIdentity(){return d('inspect','--format','{{.Id}}/{{range .Mounts}}{{.Name}}{{end}}',db);}
export async function prepare(){
 save();
 run('git',['worktree','add','--detach',paths.old,baseSha]);
 run('git',['worktree','add','--detach',paths.next,'HEAD']);
 run('python3',[join(here,'prepare-candidate.py'),paths.next]);
 run('git',['add','platform'],{cwd:paths.next});
 run('git',['-c','user.name=SA03 synthetic CI','-c','user.email=synthetic@example.invalid','commit','-m','Isolated canary and compatible interactive client candidate'],{cwd:paths.next});
 build('old');build('next');assert.notEqual(ids.old.source,ids.next.source);
 d('network','create',network);d('volume','create',volume);
 containerRun(db,'postgres:17-alpine',{POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests',POSTGRES_PASSWORD:pgPassword},
 ['--network-alias','test-db','--mount','type=volume,source='+volume+',target=/var/lib/postgresql/data']);
 await until(async()=>{try{d('exec',db,'pg_isready','-h','127.0.0.1','-U','platform_tests','-d','platform_tests');return true;}catch{return false;}},'db not ready');
}
export async function withBlockedHistory(action){
 const locker=spawn('docker',['exec','-i',db,'psql','-Xq','-v','ON_ERROR_STOP=1','-U','platform_tests','-d','platform_tests'],{stdio:['pipe','ignore','pipe']});
 const finished=new Promise((res,rej)=>{locker.on('error',rej);locker.on('close',code=>code===0?res():rej(new Error('lock fixture failed')));});
 locker.stdin.end('BEGIN; LOCK TABLE public."__EFMigrationsHistory" IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(16); ROLLBACK;');
 try{
  await until(async()=>sql("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='public.\"__EFMigrationsHistory\"'::regclass AND mode='AccessExclusiveLock' AND granted);")==='t','migration lock missing',8);
  await action();
 }finally{await finished;}
}
export function dispose(){
 stop();cleanup('docker',['rm','-f',db]);cleanup('docker',['volume','rm',volume]);cleanup('docker',['network','rm',network]);
 for(const image of Object.values(images))cleanup('docker',['image','rm',image]);
 for(const path of Object.values(paths))cleanup('git',['worktree','remove','--force',path]);
 rmSync(temp,{recursive:true,force:true});
}
