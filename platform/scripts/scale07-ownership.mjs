// SCALE-07 ownership ledger; simulation only. No Docker commands or runtime admission.
import {randomBytes} from 'node:crypto';
import {openSync,writeFileSync,fsyncSync,closeSync,realpathSync,statSync} from 'node:fs';
import {join} from 'node:path';
const id=/^[a-f0-9]{64}$/, projectPattern=/^tas-scale07-[a-f0-9]{24}$/;
const services=['db','migrate','api_a','api_b'];
const label='com.docker.compose.', runLabel='tas.scale07.receipt';
const need=(ok,code)=>{if(!ok)throw Error(code);};
// Existing read-only adapter identity check, shared without changing its rules.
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
const order=['api_b','api_a','migrate','db','network','volume'];
const types=['container','network','volume'];
function specFor(project,slot){
  need(order.includes(slot),'SLOT_INVALID');
  return services.includes(slot)?{project,type:'container',service:slot,name:project+'-'+slot+'-1'}:slot==='network'?{project,type:'network',name:project+'_default'}:{project,type:'volume',name:project+'_postgres-data'};
}
function receiptFor(spec,token,result){
  need(result&&typeof result==='object'&&result.created===true&&result.token===token,'CREATION_UNPROVEN');
  const {project,type,service,name}=spec;
  if(type==='volume'){
    need(result.name===name&&typeof result.createdAt==='string'&&result.createdAt.length>0,'CREATION_UNPROVEN');
    return {project,type,name,createdAt:result.createdAt,token};
  }
  need(typeof result.id==='string'&&id.test(result.id),'CREATION_UNPROVEN');
  return {project,type,id:result.id,...(type==='container'?{service}:{}),token};
}
function verifyReceipt(project,receipt,actual){
  verifyOwned(project,receipt.type,actual,receipt);
  const labels=receipt.type==='container'?actual.Config.Labels:actual.Labels;
  need(labels[runLabel]===receipt.token,'RECEIPT_TOKEN_MISMATCH');
}
// Inventory must be complete, independently by label and name, for all 3 types.
async function empty(project,backend){
  for(const type of types)for(const mode of ['label','name']){
    const r=await backend.list({project,type,mode});
    need(Array.isArray(r)&&r.length===0,'PROJECT_NOT_EMPTY_OR_UNPROVEN');
  }
}
// One permanent O_EXCL claim per project in the runner's shared private ledger
// directory. Never reopen or recycle a claim: an interrupted process fails closed.
// This is exclusive among cooperating callers using this directory, NOT a Docker lease.
export async function claimOfflineProject(project,ledgerRoot,backend){
  need(typeof project==='string'&&projectPattern.test(project),'PROJECT_INVALID');
  need(backend?.kind==='offline-ownership-simulation'&&['list','create','inspect','removeIfOwned'].every(k=>typeof backend[k]==='function'),'BACKEND_NOT_OFFLINE');
  const root=realpathSync(ledgerRoot),st=statSync(root);
  need(st.isDirectory()&&(st.mode&0o077)===0,'LEDGER_NOT_PRIVATE');
  const path=join(root,project+'.jsonl');
  let fd;try{fd=openSync(path,'wx',0o600);}catch(e){throw Error(e?.code==='EEXIST'?'PROJECT_ALREADY_CLAIMED':'LEDGER_UNAVAILABLE');}
  // Persist only synthetic ownership metadata, never configuration or inspect data.
  const run=randomBytes(32).toString('hex'), entries=new Map();
  function record(event){writeFileSync(fd,JSON.stringify(event)+'\n');fsyncSync(fd);}
  try{record({event:'CLAIM',project,run});await empty(project,backend);record({event:'EMPTY'});}catch{closeSync(fd);throw Error('CLAIM_BLOCKED');}
  let busy=false,blocked=false,cleaning=false,released=false;
  async function exclusive(fn){need(!busy,'OPERATION_IN_PROGRESS');busy=true;try{return await fn();}finally{busy=false;}}
  return Object.freeze({kind:'offline-ownership-registry',runtimeAdmission:'BLOCKED',
    create(slot){return exclusive(async()=>{
      need(!blocked&&!cleaning&&!released,'CREATION_BLOCKED');
      const spec=specFor(project,slot);need(!entries.has(slot),'SLOT_ALREADY_ATTEMPTED');
      const token=randomBytes(32).toString('hex');
      const entry={spec,token,state:'PENDING'};entries.set(slot,entry);
      try{
        record({event:'INTENT',slot,token});
        // Contract: create returns a creation receipt, never a discovery/adoption.
        const result=await backend.create({...spec,token});
        const receipt=receiptFor(spec,token,result);
        record({event:'RECEIPT',slot,receipt});
        entry.receipt=receipt;
        const actual=await backend.inspect({...receipt});
        verifyReceipt(project,receipt,actual);
        entry.state='CONFIRMED';record({event:'CONFIRMED',slot});
        return {status:'REGISTERED',slot};
      }catch{blocked=true;return {status:'CREATION_UNPROVEN',slot};}
    });},
    cleanup(){return exclusive(async()=>{
      if(released)return {status:'PASS',runtimeAdmission:'BLOCKED',released:true};
      cleaning=true;let incomplete=false;
      for(const slot of order){
        const entry=entries.get(slot);if(!entry||entry.state==='REMOVED')continue;
        if(!entry.receipt){incomplete=true;continue;} // Lost result: never adopt by name/token search.
        const receipt=entry.receipt;
        try{
          const actual=await backend.inspect({...receipt});
          if(actual!==null){
            verifyReceipt(project,receipt,actual);
            // No forced removal, and no removal with attached or unknown dependents.
            if(receipt.type==='container')need(actual.State?.Running===false,'RESOURCE_RUNNING');
            else need(Array.isArray(actual.dependents)&&actual.dependents.length===0,'DEPENDENTS_UNPROVEN');
            // Simulation backend MUST compare identity and dependencies again atomically
            // at deletion. A name-only real volume rm cannot satisfy this contract yet.
            record({event:'REMOVE_INTENT',slot});
            need(await backend.removeIfOwned({...receipt})===true,'REMOVAL_UNPROVEN');
            need(await backend.inspect({...receipt})===null,'REMOVAL_UNPROVEN');
          }
          record({event:'REMOVED',slot});entry.state='REMOVED';
        }catch{incomplete=true;}
      }
      try{await empty(project,backend);}catch{incomplete=true;}
      if(incomplete)return {status:'CLEANUP_UNPROVEN',runtimeAdmission:'BLOCKED',released:false};
      try{record({event:'RELEASED'});closeSync(fd);released=true;}
      catch{return {status:'CLEANUP_UNPROVEN',runtimeAdmission:'BLOCKED',released:false};}
      return {status:'PASS',runtimeAdmission:'BLOCKED',released:true};
    });}
  });
}
