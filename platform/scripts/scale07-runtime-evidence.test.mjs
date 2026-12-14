import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyOrdinaryProcess,observeOrdinary} from './scale07-runtime-evidence.mjs';
import {commandSpec,verifyOwned,parseDbSettings} from './scale07-compose-adapter.mjs';
const ownerKey='BoardSignalR__StaticRoomRouting__LocalOwner',label='com.docker.compose.';
function fixture(){
  const project='tas-scale07-'+'1'.repeat(24),services={},receipts={},objects={},calls=[];
  const id=n=>String(n).repeat(64),networkId=id(4),volumeName=project+'_postgres-data';
  for(const [name,n,published,target] of [['api_a',1,18081,8080],['api_b',2,18082,8080],['db',3,15439,5432]]){
    const db=name==='db',port={target,host_ip:'127.0.0.1',published:String(published)},env=db?{POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests'}:{Database__ConnectionString:'synthetic',map:'same',[ownerKey]:name==='api_a'?'a':'b'};
    services[name]={ports:[port],environment:env,...(db?{image:'postgres:17-alpine',command:['postgres','-c','max_connections=100']}:{})};
    const ports={[target+'/tcp']:[{HostIp:port.host_ip,HostPort:port.published}]};
    receipts[name]={project,type:'container',id:id(n),service:name};
    objects[id(n)]={Id:id(n),Name:'/'+project+'-'+name+'-1',Image:'sha256:'+id(db?7:8),State:{Running:true,Pid:100+n},HostConfig:{Privileged:false,RestartPolicy:{Name:'no'},NetworkMode:project+'_default',PortBindings:ports,PidMode:'',IpcMode:'private'},NetworkSettings:{Networks:{[project+'_default']:{NetworkID:networkId}},Ports:ports},Config:{Labels:{[label+'project']:project,[label+'service']:name,[label+'oneoff']:'False'},Env:Object.entries(env).map(([k,v])=>k+'='+v),Image:db?services[name].image:'fixture-api',Cmd:db?services[name].command:null,Entrypoint:db?['docker-entrypoint.sh']:['/app/runtime-entrypoint.sh']},Mounts:db?[{Type:'volume',Name:volumeName,Destination:'/var/lib/postgresql/data',RW:true}]:[]};
  }
  receipts.network={project,type:'network',id:networkId};receipts.volume={project,type:'volume',name:volumeName,createdAt:'2026-12-10T00:00:00Z'};
  objects[networkId]={Id:networkId,Name:project+'_default',Labels:{[label+'project']:project,[label+'network']:'default'},Driver:'bridge',Scope:'local',Containers:Object.fromEntries([1,2,3].map(n=>[id(n),{}]))};objects[volumeName]={Name:volumeName,CreatedAt:receipts.volume.createdAt,Driver:'local',Options:{},Labels:{[label+'project']:project,[label+'volume']:'postgres-data'}};
  const dbSettings={database:'platform_tests',user:'platform_tests',capacity:100,superuserReserved:3,reserved:0,safetyMargin:20,otherClientBackends:8,source:'PSQL_OBSERVATION',phaseBound:'NOT_PROVEN'};
  const top={ [id(1)]:'PID PPID COMMAND\n101 5 dotnet /app/Platform.Api.dll\n',[id(2)]:'PID PPID COMMAND\n102 6 dotnet /app/Platform.Api.dll\n'};
  const state={extra:[],dbSettings,top,objects,receipts,calls};
  const dependencies={async execute(kind,p){calls.push([kind,p.type,p.resource]);assert.equal(p.project,project);if(kind==='list'||kind==='list-names')return [id(1),id(2),id(3),...state.extra].join('\n');if(kind==='inspect')return JSON.stringify([objects[p.resource]]);if(kind==='top')return top[p.resource];if(kind==='db')return JSON.stringify(dbSettings);throw Error('unexpected command');},verifyOwned,parseDbSettings};
  return {f:{compose:{name:project,services}},state,dependencies,run:()=>observeOrdinary({compose:{name:project,services}},receipts,dependencies)};
}
test('ordinary process requires exact web command and inspect PID',()=>{
  assert.ok(verifyOrdinaryProcess('PID PPID COMMAND\n101 1 dotnet /app/Platform.Api.dll\n',101));
  for(const s of ['PID PPID COMMAND\n101 1 dotnet /app/Platform.Api.dll --migrate','PID PPID COMMAND\n101 1 dotnet /app/Platform.Api.dll\n102 1 dotnet /app/Platform.Api.dll','PID PPID COMMAND\n102 1 dotnet /app/Platform.Api.dll','PID PPID COMMAND\n101 1 /bin/sh /app/runtime-entrypoint.sh','invalid'])assert.throws(()=>verifyOrdinaryProcess(s,101));
});
test('read-only observation collects exact owner processes, shared image/env and DB without admitting runtime',async()=>{
  const {run,state}=fixture(),r=await run();assert.equal(r.status,'ORDINARY_SNAPSHOT_MATCH');assert.deepEqual(r.owners,{a:1,b:1});assert.equal(r.database.otherClientBackends,8);assert.equal(r.continuousExclusivity,'NOT_PROVEN');assert.equal(r.phaseBounds,'NOT_PROVEN');assert.equal(r.runtimeAdmission,'BLOCKED');assert.deepEqual(state.calls.filter(x=>x[0]==='top').length,2);assert.equal(state.calls.filter(x=>x[0]==='db').length,1);assert.equal(state.calls.filter(x=>x[0]==='list').length,2);
});
test('duplicate, missing or unexpected resource blocks before database read',async()=>{
  for(const mutate of [s=>s.extra.push('9'.repeat(64)),s=>s.receipts.api_b.id=s.receipts.api_a.id,s=>delete s.receipts.volume,s=>s.objects['2'.repeat(64)].Config.Labels[label+'project']='foreign',s=>delete s.objects['4'.repeat(64)].Containers['2'.repeat(64)]]){const {run,state}=fixture();mutate(state);await assert.rejects(run());assert.ok(!state.calls.some(x=>x[0]==='db'));}
});
test('changed owner, common environment, image, port, mount or process fails closed',async()=>{
  for(const mutate of [s=>s.objects['2'.repeat(64)].Config.Env.push('Unexpected=1'),s=>s.objects['2'.repeat(64)].Config.Env.push(ownerKey.toLowerCase()+'=a'),s=>s.objects['2'.repeat(64)].Image='sha256:'+'9'.repeat(64),s=>s.objects['2'.repeat(64)].HostConfig.PortBindings['8080/tcp'][0].HostIp='0.0.0.0',s=>s.objects['3'.repeat(64)].Mounts[0].Name='foreign',s=>s.top['1'.repeat(64)]+='109 1 dotnet /app/Platform.Api.dll\n',s=>s.top['1'.repeat(64)]=s.top['1'.repeat(64)].replace('.dll','.dll --migrate')]){const {run,state}=fixture();mutate(state);await assert.rejects(run());assert.ok(!state.calls.some(x=>x[0]==='db'));}
});
test('observed connection reserve breach is rejected, not converted to pool proof',async()=>{
  const {run,state}=fixture();state.dbSettings.otherClientBackends=77;await assert.rejects(run(),/OBSERVED_DB_RESERVE_EXCEEDED/);
});
test('process replacement after query and late extra container invalidate observation',async()=>{
  for(const mutate of [s=>s.objects['1'.repeat(64)].State.Pid=999,s=>s.extra.push('9'.repeat(64))]){const {run,state,dependencies}=fixture(),execute=dependencies.execute;dependencies.execute=async(kind,p)=>{const value=await execute(kind,p);if(kind==='db')mutate(state);return value;};await assert.rejects(run());}
});
test('new top command is bounded, local, read-only and requires full container ID',()=>{
  const project='tas-scale07-'+'1'.repeat(24),resource='a'.repeat(64),type='container';
  assert.deepEqual(commandSpec('top',{project,resource,type}),{args:['--host','unix:///var/run/docker.sock','container','top',resource,'-eo','pid,ppid,args'],timeout:5000});
  assert.ok(commandSpec('list',{project,type}).args.includes('--no-trunc'));
  for(const p of [{project:'other',type,resource},{project,type,resource:'--all'},{project,type,resource:resource.slice(0,12)},{project,type:'network',resource}])assert.throws(()=>commandSpec('top',p));
  assert.throws(()=>commandSpec('stop',{project,resource,type}),/COMMAND_NOT_ALLOWED/);
});
