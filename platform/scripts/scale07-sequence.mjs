// SCALE-07 orchestration contract. Only an injected offline simulation is admitted.
// No Docker, shell, network, or live adapter is provided by this module.
import {isDeepStrictEqual} from 'node:util';
import {bindPreApiBudget} from './scale07-pre-api-budget.mjs';
import {verifyFixture} from './scale07-two-instance-offline.mjs';
import {checkConnectionBudgetPlan} from '../board-prototype/scale06-connection-budget-plan.mjs';

const services=['db','migrate','api_a','api_b'];
const dbSettings={capacity:100,superuserReserved:3,reserved:0,safetyMargin:20};
const expectedProof={sourceMatched:true,resolvedConfigMatched:true,exclusiveProject:true,
  processInventoryComplete:true,overlapBounded:true,poolMax:12,poolsPerDotnet:2,
  nonPoolPerDotnet:3,journalMax:12,observerMax:1,healthMax:1,safetyMargin:20};
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&[...a].sort().every((v,i)=>v===[...b].sort()[i]);
const require=(ok,code)=>{if(!ok)throw new Error(code);};

// Include the journal allowance during ordinary work and stop, even though
// this control-only scenario does not start a journal or any browser workload.
function plannedBudget(dotnet,journal){
  const processGroups=Array.from({length:dotnet},(_,i)=>({processCount:1,processSlots:[i+1],pools:[{allocation:10+2*i,maxConnections:12},{allocation:11+2*i,maxConnections:12}]}));
  if(journal)processGroups.push({processCount:1,processSlots:[99],pools:[{allocation:30,maxConnections:12}]});
  const allocations=Array.from({length:dotnet},(_,i)=>({allocation:40+i,maxConnections:3}));
  allocations.push({allocation:50,maxConnections:1});
  return checkConnectionBudgetPlan({...dbSettings,processGroups,nonPool:{maxConnections:allocations.reduce((n,x)=>n+x.maxConnections,0),allocations},otherClients:{maxConnections:1,allocations:[{allocation:60,maxConnections:1}]}});
}

// Adapter must report complete consumer inventory, not merely container names.
// Startup roles distinguish sequential entrypoint migration from web process;
// an overlap of both for one service is never an acceptable snapshot.
export async function runOfflineSequence(fixture,adapter){
  let phase='preflight',failure=null,scope=null,cleanup='NOT_NEEDED';
  const events=[],attempted=[],active=new Set();
  let admitted=false,configured=false,completedMigration=null,preApiIdentity=null;
  const report=()=>({status:failure?'BLOCKED_OFFLINE_SEQUENCE':'PASS_OFFLINE_SEQUENCE',failure,cleanup,events,
    execution:'OFFLINE_ADAPTER_ONLY',runtimeAdmission:'BLOCKED',productRouting:'SOURCE_IMPLEMENTED_RUNTIME_NOT_RUN',productAcceptance:'NOT_RUN',servicesStarted:0});
  try{
    require(adapter?.kind==='offline-simulation','ADAPTER_NOT_OFFLINE');
    const config=verifyFixture(fixture);
    require(config.status==='PASS_OFFLINE_CONFIG_AND_DECLARED_BUDGET','CONFIG_NOT_VALID');
    const project=fixture.compose.name;
    const proof=await adapter.preflight(fixture);
    require(proof?.project===project&&Object.entries(expectedProof).every(([k,v])=>proof[k]===v),'UNPROVEN_CONFIGURATION');
    configured=true;
    // No cleanup authority exists until an exclusive fresh scope is issued.
    scope=await adapter.claim(project);
    require(scope?.project===project&&typeof scope.token==='string'&&scope.token.length>0&&scope.fresh===true,'SCOPE_NOT_PROVEN');
    admitted=true;
    const check=async(stage,alternatives,dotnet,journal=false,db=false)=>{
      phase=stage;
      const snap=await adapter.inspect(scope);
      require(snap?.project===project&&snap.token===scope.token&&snap.inventoryComplete===true&&snap.exclusive===true,'INVENTORY_UNPROVEN');
      require(alternatives.some(x=>same(snap.processes,x)),'UNEXPECTED_PROCESS_SET');
      require(snap.overlapBounded===true&&Object.entries(expectedProof).every(([k,v])=>snap.bounds?.[k]===v),'UNPROVEN_PHASE_BOUND');
      if(db)require(snap.dbIdentity==='platform_tests'&&snap.dbFresh===true&&Object.entries(dbSettings).every(([k,v])=>snap.dbSettings?.[k]===v),'DB_SETTINGS_UNPROVEN');
      const b=plannedBudget(dotnet,journal);
      require(b.status==='PASS_DECLARED_BUDGET_PLAN'&&b.safetyMargin===20&&b.ordinarySlots===97,'BUDGET_REJECTED');
      let preApiBudget;
      if(stage==='before-a'||stage==='before-b'){
        const gate=bindPreApiBudget(fixture,scope,stage,snap,completedMigration);
        require(typeof adapter.readDatabase==='function','PRE_API_DB_UNPROVEN');
        if(stage==='before-b')require(isDeepStrictEqual(preApiIdentity,snap.preApi),'PRE_API_FACTS_CHANGED');
        const observed=await adapter.readDatabase(project,gate.receipt);
        preApiBudget=gate.evaluate(observed,await adapter.inspect(scope));
        require(preApiBudget[stage==='before-a'?'startA':'startB'].allocated===b.allocatedOrdinarySlots&&preApiBudget.peak.allocated===plannedBudget(2,true).allocatedOrdinarySlots,'PRE_API_RESERVE_REJECTED');
        if(stage==='before-a')preApiIdentity=structuredClone(snap.preApi);
      }
      events.push({phase:stage,allocated:b.allocatedOrdinarySlots,ordinary:b.ordinarySlots,...(preApiBudget?{preApiBudget}:{})});
    };
    const start=async(service)=>{
      require(services.includes(service)&&!attempted.includes(service),'INVALID_START');
      attempted.push(service); // recorded before invocation, including partial-start failure
      phase='start-'+service;
      require(await adapter.start(scope,service)===true,'START_FAILED');
      active.add(service);
    };
    const ready=async(service)=>{phase='ready-'+service;require(await adapter.ready(scope,service)===true,'READINESS_FAILED');};
    const stop=async(service)=>{phase='stop-'+service;require(active.has(service)&&await adapter.stop(scope,service)===true,'STOP_FAILED');active.delete(service);};
    await check('before-db',[[]],0);
    await start('db');await check('db-started',[['db']],0);
    await ready('db');await check('before-migration',[['db']],1,false,true);
    await start('migrate');await check('migration-running',[['db','migrate']],1,false,true);
    phase='migration-completion';
    const completed=await adapter.finishMigration(scope);
    require(completed&&typeof completed==='object'&&!Array.isArray(completed),'MIGRATION_FAILED');
    completedMigration=structuredClone(completed);active.delete('migrate');
    await check('before-a',[['db']],1,false,true);
    await start('api_a');await check('a-starting',[['db','a:migrate'],['db','a:web']],1,false,true);
    await ready('api_a');await check('before-b',[['db','a:web']],2,false,true);
    await start('api_b');await check('b-starting',[['db','a:web','b:migrate'],['db','a:web','b:web']],2,false,true);
    await ready('api_b');await check('ordinary',[['db','a:web','b:web']],2,true,true);
    await check('before-stop-b',[['db','a:web','b:web']],2,true,true);
    await stop('api_b');await check('before-stop-a',[['db','a:web']],1,true,true);
    await stop('api_a');await check('before-stop-db',[['db']],0,true,true);
    await stop('db');await check('after-stop',[[]],0);
  }catch(e){
    const codes=new Set(['ADAPTER_NOT_OFFLINE','CONFIG_NOT_VALID','UNPROVEN_CONFIGURATION','SCOPE_NOT_PROVEN','INVENTORY_UNPROVEN','UNEXPECTED_PROCESS_SET','UNPROVEN_PHASE_BOUND','DB_SETTINGS_UNPROVEN','BUDGET_REJECTED','INVALID_START','START_FAILED','READINESS_FAILED','STOP_FAILED','MIGRATION_FAILED','PRE_API_SCOPE_UNPROVEN','PRE_API_INVENTORY_UNPROVEN','PRE_API_FACTS_MISSING','PRE_API_DB_UNPROVEN','PRE_API_MIGRATION_UNPROVEN','PRE_API_POOL_UNPROVEN','PRE_API_CLIENT_BOUND_UNPROVEN','PRE_API_FACTS_CHANGED','PRE_API_UNEXPLAINED_CLIENTS','PRE_API_RESERVE_REJECTED','DB_RESPONSE_INVALID','DB_IDENTITY_MISMATCH','DB_SETTINGS_MISMATCH']);
    failure={phase,reason:codes.has(e?.message)?e.message:configured?'ADAPTER_OR_CHECK_ERROR':'PREFLIGHT_ERROR'};
  }finally{
    // Emergency cleanup is not an admission transition. Never sweep unknown
    // processes, containers or projects. The lease is mandatory; the adapter
    // must verify exact ownership of each attempted resource before deletion.
    if(admitted){
      try{
        const result=await adapter.cleanupOwned(scope,[...attempted].reverse());
        cleanup=result?.project===scope.project&&result.token===scope.token&&result.ownResourcesRemaining===0&&result.released===true?'PASS':'FAILED';
      }catch{cleanup='FAILED';}
      if(cleanup!=='PASS'&&!failure)failure={phase:'cleanup',reason:'CLEANUP_FAILED'};
    }
  }
  return report();
}

// Local adapter handoff is deliberately read-only. Do not pass real Docker
// evidence through the simulation's boolean proof or service-count report.
export async function checkLocalSequence(fixture,adapter,root){
  const base={runtimeAdmission:'BLOCKED',productRouting:'SOURCE_IMPLEMENTED_RUNTIME_NOT_RUN',productAcceptance:'NOT_RUN',servicesStarted:0};
  if(adapter?.kind!=='local-compose-readonly')return {...base,status:'BLOCKED_LOCAL_SEQUENCE',reason:'LOCAL_ADAPTER_REQUIRED'};
  try{return {...base,status:'BLOCKED_LOCAL_SEQUENCE',preflight:await adapter.preflight(fixture,root)};}
  catch(e){return {...base,status:'BLOCKED_LOCAL_SEQUENCE',reason:/^[A-Z_]+$/.test(e?.message??'')?e.message:'LOCAL_PREFLIGHT_FAILED'};}
}
