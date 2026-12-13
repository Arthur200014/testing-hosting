// Pre-API budget join for the offline sequence only. No DB/Docker transport.
// Configured ceilings and a DB observation are distinct; neither is a live lease.
import {isDeepStrictEqual} from 'node:util';
import {checkConnectionBudgetPlan} from '../board-prototype/scale06-connection-budget-plan.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const fullId=/^[a-f0-9]{64}$/;
const imageId=/^sha256:[a-f0-9]{64}$/;
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&isDeepStrictEqual(Object.keys(v).sort(),[...k].sort());
const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&Date.parse(x)>0;

// Existing readDatabase() parser, unchanged: actual PostgreSQL settings, not
// settings inferred from Compose or a count of active connections.
export function parseDbSettings(stdout){
  let r;try{r=JSON.parse(stdout);}catch{throw Error('DB_RESPONSE_INVALID');}
  need(r?.database==='platform_tests'&&r.user==='platform_tests','DB_IDENTITY_MISMATCH');
  need([r.capacity,r.superuserReserved,r.reserved,r.otherClientBackends].every(x=>Number.isSafeInteger(x)&&x>=0),'DB_RESPONSE_INVALID');
  need(r.capacity===100&&r.superuserReserved===3&&r.reserved===0,'DB_SETTINGS_MISMATCH');
  return {capacity:r.capacity,superuserReserved:r.superuserReserved,reserved:r.reserved,otherClientBackends:r.otherClientBackends,safetyMargin:20,source:'PSQL_OBSERVATION',phaseBound:'NOT_PROVEN'};
}

// Only call with the scope and snapshot checked by the existing offline
// controller. All facts are local test inputs until a real exclusive lifecycle
// collector exists. In particular, these fields are NOT a live attestation.
export function bindPreApiBudget(fixture,scope,stage,snap,completedMigration){
  need(['before-a','before-b'].includes(stage)&&scope?.fresh===true&&scope.project===fixture.compose.name&&snap?.project===scope.project&&snap.token===scope.token,'PRE_API_SCOPE_UNPROVEN');
  snap=structuredClone(snap);
  const wanted=stage==='before-a'?['db']:['a:web','db'];
  need(snap.inventoryComplete===true&&snap.exclusive===true&&snap.overlapBounded===true&&Array.isArray(snap.processes)&&isDeepStrictEqual([...snap.processes].sort(),wanted),'PRE_API_INVENTORY_UNPROVEN');
  const f=snap.preApi;
  need(keys(f,['database','migration','apis','journal','observer','health']),'PRE_API_FACTS_MISSING');
  const receipt=(r,service)=>keys(r,['project','type','id','service'])&&r.project===scope.project&&r.type==='container'&&r.service===service&&fullId.test(r.id);
  const db=f.database,m=f.migration;
  need(isDeepStrictEqual(m,completedMigration),'PRE_API_MIGRATION_UNPROVEN');
  need(keys(db,['receipt','startedAt'])&&receipt(db.receipt,'db')&&time(db.startedAt),'PRE_API_DB_UNPROVEN');
  need(keys(m,['receipt','databaseId','databaseStartedAt','state','image'])&&receipt(m.receipt,'migrate')&&m.receipt.id!==db.receipt.id&&m.databaseId===db.receipt.id&&m.databaseStartedAt===db.startedAt&&imageId.test(m.image),'PRE_API_MIGRATION_UNPROVEN');
  const st=m.state;
  need(keys(st,['Status','Running','ExitCode','OOMKilled','Dead','StartedAt','FinishedAt'])&&st.Status==='exited'&&st.Running===false&&st.ExitCode===0&&st.OOMKilled===false&&st.Dead===false&&time(st.StartedAt)&&time(st.FinishedAt)&&Date.parse(db.startedAt)<=Date.parse(st.StartedAt)&&Date.parse(st.StartedAt)<=Date.parse(st.FinishedAt),'PRE_API_MIGRATION_UNPROVEN');
  need(keys(f.apis,['api_a','api_b']),'PRE_API_POOL_UNPROVEN');
  const caps=[];
  for(const name of ['api_a','api_b']){
    const a=f.apis[name],want=fixture.compose.services[name].environment;
    // The verified Compose fixture has exactly the shared configured connection
    // string, with explicit Max=12/Min=0. Compare effective config without logging it.
    need(keys(a,['image','environment','libraries','maxProcesses','independentPools','nonPoolMax'])&&a.image===m.image&&isDeepStrictEqual(a.environment,want)&&keys(a.libraries,['Npgsql','Npgsql.EntityFrameworkCore.PostgreSQL'])&&Object.values(a.libraries).every(v=>v==='10.0.0')&&a.maxProcesses===1&&a.independentPools===2&&a.nonPoolMax===3,'PRE_API_POOL_UNPROVEN');
    const match=a.environment.Database__ConnectionString.match(/;Maximum Pool Size=(\d+);Minimum Pool Size=0$/);
    need(match&&Number(match[1])===12,'PRE_API_POOL_UNPROVEN');
    caps.push({max:Number(match[1]),pools:a.independentPools,nonPool:a.nonPoolMax});
  }
  // Pinned journal setup closes its direct Client before the single Pool opens;
  // the existing read-only observer is one persistent Client, serialized with
  // the pre-API psql probe. Never allocate a second pool/observer here.
  need(isDeepStrictEqual(f.journal,{poolCount:1,max:12,setupClientMax:1,setupOverlapsPool:false})&&isDeepStrictEqual(f.observer,{maxClients:1,serializedWithProbe:true})&&isDeepStrictEqual(f.health,{maxClients:1}),'PRE_API_CLIENT_BOUND_UNPROVEN');
  const saved=snap;
  return Object.freeze({receipt:Object.freeze({...db.receipt}),evaluate(observed,after){
    need(isDeepStrictEqual(after,saved),'PRE_API_FACTS_CHANGED');
    need(keys(observed,['capacity','superuserReserved','reserved','otherClientBackends','safetyMargin','source','phaseBound','execution'])&&observed.execution==='SIMULATED_COMMANDS'&&observed.source==='PSQL_OBSERVATION'&&observed.phaseBound==='NOT_PROVEN'&&Number.isSafeInteger(observed.otherClientBackends)&&observed.otherClientBackends>=0,'PRE_API_DB_UNPROVEN');
    const settings={capacity:observed.capacity,superuserReserved:observed.superuserReserved,reserved:observed.reserved,safetyMargin:observed.safetyMargin};
    need(isDeepStrictEqual(settings,saved.dbSettings)&&isDeepStrictEqual(settings,{capacity:100,superuserReserved:3,reserved:0,safetyMargin:20}),'PRE_API_DB_UNPROVEN');
    // This is a contradiction check ONLY. It does not derive the ceiling from
    // pg_stat_activity. The probe itself is excluded by the existing SQL.
    const currentOtherMax=f.health.maxClients+(stage==='before-b'?caps[0].max*caps[0].pools+caps[0].nonPool:0);
    need(observed.otherClientBackends<=currentOtherMax,'PRE_API_UNEXPLAINED_CLIENTS');
    function phase(count,journal){
      const processGroups=caps.slice(0,count).map((a,i)=>({processCount:1,processSlots:[i+1],pools:Array.from({length:a.pools},(_,j)=>({allocation:10+2*i+j,maxConnections:a.max}))}));
      if(journal)processGroups.push({processCount:1,processSlots:[99],pools:[{allocation:30,maxConnections:Math.max(f.journal.max,f.journal.setupClientMax)}]});
      const allocations=caps.slice(0,count).map((a,i)=>({allocation:40+i,maxConnections:a.nonPool}));
      allocations.push({allocation:50,maxConnections:f.observer.maxClients});
      const b=checkConnectionBudgetPlan({...settings,processGroups,nonPool:{maxConnections:allocations.reduce((n,x)=>n+x.maxConnections,0),allocations},otherClients:{maxConnections:f.health.maxClients,allocations:[{allocation:60,maxConnections:f.health.maxClients}]}});
      need(b.status==='PASS_DECLARED_BUDGET_PLAN'&&b.ordinarySlots-b.aggregatePoolCeiling-b.nonPoolMax-b.otherClientMax>=20,'PRE_API_RESERVE_REJECTED');
      return {clientCeiling:b.allocatedOrdinarySlots-b.safetyMargin,allocated:b.allocatedOrdinarySlots,ordinary:b.ordinarySlots,reserve:b.ordinarySlots-(b.allocatedOrdinarySlots-b.safetyMargin),remaining:b.remainingOrdinarySlots};
    }
    const startA=phase(1,false),startB=phase(2,false),peak=phase(2,true);
    return {status:'PRE_API_LOCAL_BUDGET_MATCH',stage,source:'LOCAL_TEST_FACTS',configuredCeilings:{apiPool:12,apiPoolsPerProcess:2,journal:12,observer:1,health:1},observedOtherClients:observed.otherClientBackends,startA,startB,peak,runtimeAdmission:'BLOCKED',livePhaseBounds:'NOT_PROVEN'};
  }});
}
