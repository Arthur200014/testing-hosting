import test from 'node:test';
import assert from 'node:assert/strict';
import {bindOfflineDaemonBackend} from './scale07-daemon-boundary.mjs';
import {verifyOwned,claimOfflineProject} from './scale07-ownership.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const project='tas-scale07-'+'1'.repeat(24),root='/tmp/scale07-synthetic',label='com.docker.compose.',tokenLabel='tas.scale07.receipt';
const manifest={project,job:'a'.repeat(64),root,daemonId:'synthetic-daemon',pid:42,startTicks:10,socketDevice:2,socketInode:3};
function fixture(){
  const binding={job:manifest.job,daemonId:manifest.daemonId,pid:42,startTicks:10,socketDevice:2,socketInode:3,engine:'28.0.4',api:'1.48',socket:root+'/engine.sock',dataRoot:root+'/data',execRoot:root+'/exec',pidfile:root+'/daemon.pid',containerdRoot:root+'/containerd'};
  const w={kind:'offline-daemon-witness',source:'SIMULATED_PROVISIONER',binding,runnerDedicated:true,soleWriter:true,privateStorage:true,privateSocket:true,otherListeners:0,sharedContainerd:false,inventory:{containers:[],volumes:[],networks:[{name:'none',driver:'null'},{name:'bridge',driver:'bridge'},{name:'host',driver:'host'}]}};
  const records=new Map(),calls=[];let serial=0,sequence=0;
  const key=r=>r.type==='volume'?r.name:r.id;
  const backend={kind:'offline-ownership-simulation',
    async list(r){calls.push('list');return [...records].filter(([,a])=>r.type===(a.Config?'container':a.Driver==='local'?'volume':'network')&&(r.mode==='name'?a.Name.includes(project):(a.Config?.Labels??a.Labels)?.[label+'project']===project)).map(([k])=>k);},
    async create(r){calls.push('create');const id=(++serial).toString(16).padStart(64,'0'),labels={[label+'project']:project,[tokenLabel]:r.token};let a,out;
      if(r.type==='container'){a={Id:id,Name:'/'+r.name,Config:{Labels:{...labels,[label+'service']:r.service,[label+'oneoff']:'False'}},State:{Running:false}};out={id};}
      else if(r.type==='network'){a={Id:id,Name:r.name,Labels:{...labels,[label+'network']:'default'},dependents:[]};out={id};}
      else{a={Name:r.name,CreatedAt:'synthetic-time',Driver:'local',Options:{},Labels:{...labels,[label+'volume']:'postgres-data'},dependents:[]};out={name:r.name,createdAt:a.CreatedAt};}
      records.set(r.type==='volume'?r.name:id,a);return {...out,created:true,token:r.token};},
    async inspect(r){calls.push('inspect');return structuredClone(records.get(key(r))??null);},
    async removeIfOwned(r){calls.push('remove');const a=records.get(key(r));try{verifyOwned(project,r.type,a,r);if((r.type==='container'?a.Config.Labels:a.Labels)[tokenLabel]!==r.token)return false;}catch{return false;}records.delete(key(r));return true;}
  };
  const f={w,backend,records,calls,observe:async()=>({...structuredClone(w),sequence:++sequence})};
  f.bind=()=>bindOfflineDaemonBackend(manifest,()=>f.observe(),backend);
  return f;
}
const removals=f=>f.calls.filter(x=>x==='remove').length;
function spec(type,service='db',token='b'.repeat(64)){return {project,type,token,...(type==='container'?{service,name:project+'-'+service+'-1'}:{name:project+(type==='network'?'_default':'_postgres-data')})};}
async function create(b,type,service='db',token){const s=spec(type,service,token),r=await b.create(s);return {project,type,token:s.token,...(type==='volume'?{name:r.name,createdAt:r.createdAt}:{id:r.id,...(type==='container'?{service}:{})})};}
test('dedicated simulated boundary accepts only confirmed full-ID container and network cleanup',async()=>{
  const f=fixture(),b=await f.bind();assert.equal(b.runtimeAdmission,'BLOCKED');
  const c=await create(b,'container'),n=await create(b,'network','db','c'.repeat(64));
  assert.equal(await b.removeIfOwned(c),true);assert.equal(await b.removeIfOwned(n),true);assert.equal(removals(f),2);assert.equal(f.records.size,0);
});
test('common daemon, wrong job, shared roots or socket, remote listener and shared containerd are rejected before operations',async()=>{
  for(const mutate of [w=>w.runnerDedicated=false,w=>w.soleWriter=false,w=>w.privateStorage=false,w=>w.privateSocket=false,w=>w.otherListeners=1,w=>w.sharedContainerd=true,w=>w.binding.job='other',w=>w.binding.socket='/var/run/docker.sock',w=>w.binding.dataRoot='/var/lib/docker',w=>w.binding.execRoot='/var/run/docker',w=>w.binding.containerdRoot='/var/lib/containerd',w=>w.binding.pidfile='/var/run/docker.pid']){
    const f=fixture();mutate(f.w);await assert.rejects(f.bind(),/DAEMON_BOUNDARY_BROKEN/);assert.deepEqual(f.calls,[]);
  }
});
test('exact engine/API, witness provenance and fresh complete inventory required',async()=>{
  for(const mutate of [w=>w.binding.engine='28.0.5',w=>w.binding.api='1.49',w=>w.source='ENV_FLAG',w=>w.kind='real',w=>delete w.inventory,w=>w.inventory.containers.push({id:'foreign'}),w=>w.inventory.volumes.push({name:'foreign'}),w=>w.inventory.networks.push({name:'foreign',driver:'bridge'}),w=>w.inventory.networks.pop()]){
    const f=fixture();mutate(f.w);await assert.rejects(f.bind(),/DAEMON_BOUNDARY_BROKEN/);assert.deepEqual(f.calls,[]);
  }
  const f=fixture();f.backend.kind='local-compose-readonly';await assert.rejects(f.bind(),/BACKEND_NOT_OFFLINE/);
});
test('changed daemon ID, process generation or socket inode permanently revoke boundary',async()=>{
  for(const mutate of [w=>w.binding.daemonId='replaced',w=>w.binding.pid++,w=>w.binding.startTicks++,w=>w.binding.socketDevice++,w=>w.binding.socketInode++]){
    const f=fixture(),b=await f.bind(),r=await create(b,'container');mutate(f.w);await assert.rejects(b.removeIfOwned(r),/DAEMON_BOUNDARY_BROKEN/);assert.equal(removals(f),0);assert.equal(f.records.size,1);
    f.w.binding={...f.w.binding,daemonId:manifest.daemonId,pid:42,startTicks:10,socketDevice:2,socketInode:3};await assert.rejects(b.list({project,type:'container',mode:'label'}),/DAEMON_BOUNDARY_BROKEN/);
  }
});
test('stale witness or lost sole-writer evidence between inspect and removal blocks deletion',async()=>{
  for(const mutate of [f=>{f.observe=async()=>({...structuredClone(f.w),sequence:1});},f=>{f.w.soleWriter=false;}]){
    const f=fixture(),b=await f.bind(),r=await create(b,'container'),inspect=f.backend.inspect;f.backend.inspect=async r=>{const a=await inspect(r);mutate(f);return a;};await assert.rejects(b.removeIfOwned(r),/DAEMON_BOUNDARY_BROKEN/);assert.equal(removals(f),0);
  }
});
test('foreign project, unknown or mismatched receipt and short ID cannot reach deletion',async()=>{
  const f=fixture(),b=await f.bind(),r=await create(b,'container');
  for(const v of [{...r,project:project+'other'},{...r,id:'f'.repeat(64)},{...r,id:r.id.slice(0,12)},{...r,token:'f'.repeat(64)},{...r,service:'api_a'}])await assert.rejects(b.removeIfOwned(v));
  await assert.rejects(b.inspect({...r,id:'f'.repeat(64)}),/RECEIPT_UNPROVEN/);assert.equal(removals(f),0);assert.equal(f.records.size,1);
});
test('foreign identity, token, running state and ambiguous network attachments are skipped',async()=>{
  for(const [type,mutate] of [['container',a=>a.Config.Labels[label+'project']='foreign'],['container',a=>a.Config.Labels[tokenLabel]='foreign'],['container',a=>a.Id='f'.repeat(64)],['container',a=>a.State.Running=true],['network',a=>a.dependents=['foreign']],['network',a=>delete a.dependents]]){
    const f=fixture(),b=await f.bind(),r=await create(b,type);mutate(f.records.get(r.id));assert.equal(await b.removeIfOwned(r),false);assert.equal(removals(f),0);assert.equal(f.records.size,1);
  }
});
test('named volume deletion remains blocked even with exact receipt and positive isolation witness',async()=>{
  const f=fixture(),b=await f.bind(),r=await create(b,'volume');assert.equal(await b.removeIfOwned(r),false);assert.equal(removals(f),0);assert.equal(f.records.size,1);
});
test('lost or negative creation result never grants a receipt and blocks new creation',async()=>{
  for(const mode of ['throw','negative']){const f=fixture(),b=await f.bind(),orig=f.backend.create;let result;f.backend.create=async s=>{result=await orig(s);if(mode==='throw')throw Error('raw');return {...result,created:false};};const s=spec('container');await assert.rejects(b.create(s),/CREATION_UNPROVEN/);await assert.rejects(b.removeIfOwned({project,type:'container',service:'db',id:result.id,token:s.token}),/RECEIPT_UNPROVEN/);await assert.rejects(b.create(spec('network','db','c'.repeat(64))),/CREATION_SCOPE_INVALID/);assert.equal(removals(f),0);}
});
test('registry integration removes only its confirmed IDs and keeps name-addressed volume blocked',async t=>{
  const f=fixture(),b=await f.bind(),dir=mkdtempSync(join(tmpdir(),'scale07-boundary-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const r=await claimOfflineProject(project,dir,b);for(const slot of ['network','volume','db'])assert.equal((await r.create(slot)).status,'REGISTERED');
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.equal(removals(f),2);assert.equal(f.records.size,1);assert.ok(f.records.has(project+'_postgres-data'));
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.equal(removals(f),2);
});
test('closed request shape rejects unscoped options and built-in network creation',async()=>{
  const f=fixture(),b=await f.bind();await assert.rejects(b.list({project,type:'network',mode:'name',all:true}),/LIST_MODE_INVALID/);
  await assert.rejects(b.create({...spec('network'),name:'bridge'}),/CREATION_SCOPE_INVALID/);
  await assert.rejects(b.create({...spec('container'),force:true}),/CREATION_SCOPE_INVALID/);assert.deepEqual(f.calls,[]);
});
