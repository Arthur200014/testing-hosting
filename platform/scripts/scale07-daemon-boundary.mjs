// Offline witness contract for a future per-job daemon. Never connect to Docker.
// A simulated witness is NOT evidence of a real exclusive daemon or live admission.
import {posix} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {verifyOwned} from './scale07-ownership.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const projectId=x=>typeof x==='string'&&/^tas-scale07-[a-f0-9]{24}$/.test(x);
const types=['container','network','volume'],services=['db','migrate','api_a','api_b'];
const cleanPath=x=>typeof x==='string'&&x.startsWith('/')&&posix.normalize(x)===x&&!x.includes('\0');
const keys=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&isDeepStrictEqual(Object.keys(x).sort(),[...fields].sort());
const label='tas.scale07.receipt';
function validateManifest(m){
  need(keys(m,['project','job','root','daemonId','pid','startTicks','socketDevice','socketInode'])&&projectId(m.project)&&hex64(m.job)&&typeof m.daemonId==='string'&&/^[A-Za-z0-9:-]{1,128}$/.test(m.daemonId),'MANIFEST_INVALID');
  need(cleanPath(m.root)&&m.root.startsWith('/tmp/scale07-')&&m.root!=='/tmp/scale07-'&&!m.root.includes('/../'),'MANIFEST_INVALID');
  for(const n of [m.pid,m.startTicks,m.socketDevice,m.socketInode])need(Number.isSafeInteger(n)&&n>0,'MANIFEST_INVALID');
}
function expectedBinding(m){
  return {job:m.job,daemonId:m.daemonId,pid:m.pid,startTicks:m.startTicks,socketDevice:m.socketDevice,socketInode:m.socketInode,
    engine:'28.0.4',api:'1.48',socket:m.root+'/engine.sock',dataRoot:m.root+'/data',execRoot:m.root+'/exec',pidfile:m.root+'/daemon.pid',containerdRoot:m.root+'/containerd'};
}
// Only these built-in networks may pre-exist; none is a cleanup target.
const builtins=[{name:'bridge',driver:'bridge'},{name:'host',driver:'host'},{name:'none',driver:'null'}];
function freshInventory(i){
  return keys(i,['containers','volumes','networks'])&&Array.isArray(i.containers)&&i.containers.length===0&&Array.isArray(i.volumes)&&i.volumes.length===0&&Array.isArray(i.networks)&&isDeepStrictEqual([...i.networks].sort((a,b)=>String(a?.name).localeCompare(String(b?.name))),builtins);
}
export async function bindOfflineDaemonBackend(manifest,observe,backend){
  validateManifest(manifest);const m=structuredClone(manifest),binding=expectedBinding(m);
  need(typeof observe==='function'&&backend?.kind==='offline-ownership-simulation'&&['list','create','inspect','removeIfOwned'].every(k=>typeof backend[k]==='function'),'BACKEND_NOT_OFFLINE');
  let sequence=0,broken=false,busy=false,creationBlocked=false;
  const receipts=new Map(),attempted=new Set(),tokens=new Set();
  // Every witness is a simulation input. No environment flag, socket path or
  // daemon info alone is accepted as actual runner/sole-writer attestation.
  async function check(initial=false){
    need(!broken,'DAEMON_BOUNDARY_BROKEN');
    try{
      const w=await observe();
      need(w?.kind==='offline-daemon-witness'&&w.source==='SIMULATED_PROVISIONER'&&Number.isSafeInteger(w.sequence)&&w.sequence>sequence,'WITNESS_UNPROVEN');
      need(isDeepStrictEqual(w.binding,binding)&&w.runnerDedicated===true&&w.soleWriter===true&&w.privateStorage===true&&w.privateSocket===true&&w.otherListeners===0&&w.sharedContainerd===false,'DAEMON_ISOLATION_UNPROVEN');
      need(!initial||freshInventory(w.inventory),'DAEMON_NOT_FRESH');
      sequence=w.sequence;
    }catch{broken=true;throw Error('DAEMON_BOUNDARY_BROKEN');}
  }
  async function operation(fn){need(!busy,'BOUNDARY_BUSY');busy=true;try{await check();return await fn();}finally{busy=false;}}
  function scope(r){need(r?.project===m.project&&types.includes(r.type),'SCOPE_MISMATCH');}
  function slot(r){scope(r);if(r.type==='container'){need(services.includes(r.service),'SLOT_INVALID');return r.service;}return r.type;}
  function confirmed(r){const saved=receipts.get(slot(r));need(saved&&isDeepStrictEqual(saved,r),'RECEIPT_UNPROVEN');return saved;}
  await check(true);
  return Object.freeze({kind:'offline-ownership-simulation',runtimeAdmission:'BLOCKED',
    list(r){return operation(()=>{scope(r);need(keys(r,['project','type','mode'])&&['name','label'].includes(r.mode),'LIST_MODE_INVALID');return backend.list({...r});});},
    create(r){return operation(async()=>{
      const s=slot(r),name=r.type==='container'?m.project+'-'+s+'-1':m.project+(r.type==='network'?'_default':'_postgres-data');
      need(keys(r,['project','type','token','name',...(r.type==='container'?['service']:[])])&&!creationBlocked&&r.name===name&&hex64(r.token)&&!attempted.has(s)&&!tokens.has(r.token),'CREATION_SCOPE_INVALID');
      attempted.add(s);tokens.add(r.token);
      try{
      const result=await backend.create({...r});
      // A receipt must originate from the positive creation result, never discovery.
      need(result?.created===true&&result.token===r.token,'CREATION_UNPROVEN');
      let receipt={project:m.project,type:r.type,token:r.token};
      if(r.type==='volume'){need(result.name===name&&typeof result.createdAt==='string'&&result.createdAt.length>0,'CREATION_UNPROVEN');Object.assign(receipt,{name,createdAt:result.createdAt});}
      else{need(hex64(result.id),'CREATION_UNPROVEN');Object.assign(receipt,{id:result.id,...(r.type==='container'?{service:s}:{})});}
      await check();
      receipts.set(s,receipt);return result;
      }catch{creationBlocked=true;throw Error('CREATION_UNPROVEN');}
    });},
    inspect(r){return operation(()=>backend.inspect({...confirmed(r)}));},
    removeIfOwned(r){return operation(async()=>{
      const saved=confirmed(r);
      // Docker 28.0.4 local volumes have name-only removal; no CAS endpoint.
      // Keep that operation blocked even for a positive simulated daemon witness.
      if(saved.type==='volume')return false;
      const actual=await backend.inspect({...saved});
      if(actual===null)return false;
      try{verifyOwned(m.project,saved.type,actual,saved);}catch{return false;}
      const labels=saved.type==='container'?actual.Config.Labels:actual.Labels;
      if(labels[label]!==saved.token)return false;
      if(saved.type==='container'?actual.State?.Running!==false:!Array.isArray(actual.dependents)||actual.dependents.length!==0)return false;
      await check();
      // Only a simulated conditional deletion is delegated. No live transport,
      // command construction, force deletion, or name-addressed ID deletion.
      return backend.removeIfOwned({...saved});
    });}
  });
}

// Observation only: this does not supply an offline witness or open real admission.
export {verifyObservedDaemonFacts,runObservedDaemonProbe} from './scale07-daemon-observation.mjs';
