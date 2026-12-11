// Offline only. IDs are stable inventory ordinals, not PIDs or connection
// strings. Input must independently establish all ceilings, targets, aliases,
// role/DB caps, process exclusivity and backend closure. Never admits runtime.
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {PHASES} from './scale07-split40-preparation.mjs';
import {checkConnectionBudgetPlan} from './scale06-connection-budget-plan.mjs';
const need=(v,c)=>{if(!v)throw Error(c);};
const pos=v=>Number.isSafeInteger(v)&&v>0;
const nat=v=>Number.isSafeInteger(v)&&v>=0;
const list=v=>Array.isArray(v)&&v.length<=256;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
function caps(rows){
  need(list(rows)&&rows.length>0,'CAPS'); const map=new Map();
  for(const r of rows){need(exact(r,['id','limit'])&&pos(r.id)&&nat(r.limit)&&!map.has(r.id),'CAPS');map.set(r.id,r.limit);}
  return map;
}
const optional=new Set(['migration:provider-admin','migration:nonpool','bootstrap:nonpool','setup:nonpool','a:nonpool','b:nonpool']);
const sum=rows=>rows.reduce((s,r)=>s+BigInt(r.max),0n);
function targeted(rows,key,limits,why){
  const used=new Map();
  for(const r of rows){need(limits.has(r[key]),why);used.set(r[key],(used.get(r[key])??0n)+BigInt(r.max));}
  for(const [id,n] of used)need(n<=BigInt(limits.get(id)),why);
  return Object.fromEntries([...used].map(([id,n])=>[id,Number(n)]));
}
export function checkSplit40Phases(manifest){return budget(manifest,true);}
// Plan input must NOT contain observed exit receipts, even empty arrays.
export function checkSplit40Plan(manifest){return budget(manifest,false);}
function budget(manifest,withReceipts){
  need(exact(manifest,['limits','background','phases']),'MANIFEST');
  const {limits,background,phases}=manifest;
  need(exact(limits,['capacity','superuserReserved','reserved','safetyMargin','roles','databases'])&&limits.safetyMargin>=20&&nat(limits.safetyMargin),'MARGIN');
  const roles=caps(limits.roles),dbs=caps(limits.databases);
  need(list(background)&&Array.isArray(phases)&&phases.length===PHASES.length,'PHASE_COUNT');
  const seen=new Set(),backgroundIds=new Set();
  for(const r of background){
    need(exact(r,['id','max','role','database'])&&pos(r.id)&&pos(r.max)&&pos(r.role)&&pos(r.database)&&!backgroundIds.has(r.id),'BACKGROUND');
    backgroundIds.add(r.id);
  }
  let previous=new Map(),closure=[],priorPhase; const output=[];
  for(const [i,[name,labels]] of PHASES.entries()){
    const s=phases[i];
    const keys=['name','allocations','excluded'];
    need(exact(s,withReceipts?[...keys,'closedBeforeNext']:keys)&&s.name===name&&list(s.allocations)&&list(s.excluded)&&(!withReceipts||list(s.closedBeforeNext)),'PHASE_ORDER');
    const current=new Map(),covered=new Set(),excluded=new Set(),byProc=new Map(),non=[];
    for(const l of s.excluded){need(labels.includes(l)&&optional.has(l)&&!excluded.has(l),'EXCLUSION');excluded.add(l);}
    for(const r of s.allocations){
      const paired=Array.isArray(r?.labels)&&r.labels.length===2;
      const fields=['id','process','max','role','database','kind','labels'];
      need(exact(r,paired?[...fields,'sharedPool']:fields)&&[r.id,r.process,r.max,r.role,r.database].every(pos)&&
        !backgroundIds.has(r.id)&&!current.has(r.id)&&list(r.labels)&&r.labels.length>=1&&r.labels.length<=2,'ALLOCATION');
      need(r.kind==='pool'||r.kind==='nonpool','ALLOCATION_KIND');
      for(const l of r.labels){need(labels.includes(l)&&!excluded.has(l),'COVERAGE');covered.add(l);}
      if(r.labels.length===2){
        const pair=[...r.labels].sort().join('|');need(r.kind==='pool'&&['setup:direct|setup:ef','a:direct|a:ef','b:direct|b:ef'].includes(pair),'ALIAS');
        // Independent receipt references are anonymous ordinals, never the key/string itself.
        const h=r.sharedPool;
        need(exact(h,['process','efPool','directPool','efKey','directKey','configurationFrozen','poolingEnabled','effectiveMax'])&&
          h.process===r.process&&h.efPool===r.id&&h.directPool===r.id&&pos(h.efKey)&&h.efKey===h.directKey&&
          h.configurationFrozen===true&&h.poolingEnabled===true&&h.effectiveMax===r.max,'POOL_BINDING');
      }
      const signature={...r,labels:[...r.labels].sort()};
      if(previous.has(r.id)){
        // The two bootstrap commands must exit separately. Only the future
        // live A/B sequence permits a consumer to survive a phase boundary.
        need(i>0&&name.startsWith('future-')&&priorPhase.startsWith('future-')&&same(previous.get(r.id),signature),'CHANGED_OR_OVERLAPPING');
      }else need(!seen.has(r.id),'REUSED_AFTER_CLOSE');
      seen.add(r.id);current.set(r.id,signature);
      const slice={allocation:r.id,maxConnections:r.max};
      if(r.kind==='pool'){if(!byProc.has(r.process))byProc.set(r.process,[]);byProc.get(r.process).push(slice);}
      else non.push(slice);
    }
    need(labels.every(l=>covered.has(l)||excluded.has(l)),'MISSING_CONSUMER');
    // Actual closure receipts must cover exactly the allocations that retire,
    // including the last phase. An omitted pool may not silently disappear.
    if(withReceipts)checkClosure(closure,previous,current);
    const all=[...s.allocations,...background];
    const budget=checkConnectionBudgetPlan({capacity:limits.capacity,superuserReserved:limits.superuserReserved,reserved:limits.reserved,safetyMargin:limits.safetyMargin,
      processGroups:[...byProc].map(([p,pools])=>({processCount:1,processSlots:[p],pools})),
      nonPool:{maxConnections:Number(sum(s.allocations.filter(x=>x.kind==='nonpool'))),allocations:non},
      otherClients:{maxConnections:Number(sum(background)),allocations:background.map(r=>({allocation:r.id,maxConnections:r.max}))}});
    need(budget.status==='PASS_DECLARED_BUDGET_PLAN','CLUSTER_BUDGET');
    output.push({name,remainingAfterMargin:budget.remainingOrdinarySlots,
      roleDemand:targeted(all,'role',roles,'ROLE_BUDGET'),databaseDemand:targeted(all,'database',dbs,'DATABASE_BUDGET')});
    previous=current;closure=s.closedBeforeNext;priorPhase=name;
  }
  if(withReceipts)checkClosure(closure,previous,new Map());
  return {status:withReceipts?'PASS_DECLARED_PHASE_BUDGETS':'PASS_DECLARED_PHASE_PLAN',runtimeAdmission:'BLOCKED',profile:'NOT_RUN',phases:output};
}
function checkClosure(receipts,previous,current){
  const remaining=new Set([...previous.keys()].filter(k=>!current.has(k)));
  for(const r of receipts){
    need(exact(r,['id','remainingBackends','closed'])&&remaining.delete(r.id)&&r.closed===true&&r.remainingBackends===0,'CLOSURE');
  }
  need(remaining.size===0,'CLOSURE');
}

// Offline seam for a future runner. Only this object's callback invocations are
// sequenced. Never opens a connection. Caller must supply a trusted, independent
// observer of the owned resources, not values copied from the work callback.
export function createSplit40PhaseGate(input,observe){
  need(typeof observe==='function','OBSERVER_REQUIRED');
  const plan=structuredClone(input);
  checkSplit40Plan(plan); // every phase must fit before any callback can run
  let index=0,state='READY';
  const status=()=>({state,completed:index,next:state==='READY'?plan.phases[index].name:null,
    runtimeAdmission:'BLOCKED',profile:'NOT_RUN'});
  const advance=async(name,execute)=>{
    need(state==='READY','GATE_NOT_READY');
    const phase=plan.phases[index];
    need(name===phase.name&&typeof execute==='function','NEXT_PHASE');
    state='BUSY';
    try{
      const done=await execute(Object.freeze({phase:name}));
      need(exact(done,['phase','completed'])&&done.phase===name&&done.completed===true,'WORK_INCOMPLETE');
      const current=new Map(phase.allocations.map(r=>[r.id,r]));
      const next=new Map((plan.phases[index+1]?.allocations??[]).map(r=>[r.id,r]));
      const retiring=Object.freeze([...current.keys()].filter(id=>!next.has(id)));
      // Challenge is issued only AFTER the callback has completed. It binds the
      // reply to this run's barrier; it is not proof of observer provenance.
      const challenge=randomUUID();
      const actual=await observe(Object.freeze({phase:name,challenge,retiring}));
      need(exact(actual,['phase','challenge','observations'])&&actual.phase===name&&actual.challenge===challenge&&list(actual.observations),'OBSERVATION_MISMATCH');
      checkClosure(actual.observations,current,next);
      index++;state=index===plan.phases.length?'COMPLETE':'READY';
      return status();
    }catch(error){state='BLOCKED';throw error;}
  };
  return Object.freeze({status,advance});
}
