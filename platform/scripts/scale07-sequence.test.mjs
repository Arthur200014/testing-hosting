import assert from 'node:assert/strict';
import test from 'node:test';
import {createFixture} from './scale07-two-instance-offline.mjs';
import {runOfflineSequence} from './scale07-sequence.mjs';
import {parseDbSettings} from './scale07-pre-api-budget.mjs';

const proof={sourceMatched:true,resolvedConfigMatched:true,exclusiveProject:true,processInventoryComplete:true,overlapBounded:true,poolMax:12,poolsPerDotnet:2,nonPoolPerDotnet:3,journalMax:12,observerMax:1,healthMax:1,safetyMargin:20};
const settings={capacity:100,superuserReserved:3,reserved:0,safetyMargin:20};
function fake(f,{fault}={}){
  const project=f.compose.name,token='test-lease',own=new Map(),foreign=new Set(),calls=[];
  let claimed=false,migrated=false;
  const receipt=(service,id)=>({project,type:'container',id:id.repeat(64),service});
  const startedAt='2026-12-11T00:00:00Z',image='sha256:'+'3'.repeat(64),database={receipt:receipt('db','1'),startedAt};
  const migration={receipt:receipt('migrate','2'),databaseId:database.receipt.id,databaseStartedAt:startedAt,image,state:{Status:'exited',Running:false,ExitCode:0,OOMKilled:false,Dead:false,StartedAt:'2026-12-11T00:00:01Z',FinishedAt:'2026-12-11T00:00:02Z'}};
  const facts={database,migration,apis:Object.fromEntries(['api_a','api_b'].map(name=>[name,{image,environment:structuredClone(f.compose.services[name].environment),libraries:{Npgsql:'10.0.0','Npgsql.EntityFrameworkCore.PostgreSQL':'10.0.0'},maxProcesses:1,independentPools:2,nonPoolMax:3}])),journal:{poolCount:1,max:12,setupClientMax:1,setupOverlapsPool:false},observer:{maxClients:1,serializedWithProbe:true},health:{maxClients:1}};
  const valid=s=>{assert.equal(s.project,project);assert.equal(s.token,token);assert.ok(claimed);};
  const adapter={kind:'offline-simulation',calls,own,foreign,facts,
    async preflight(){calls.push('preflight');return {project,...proof,...(fault==='proof'?{overlapBounded:false}:{})};},
    async claim(p){calls.push('claim');assert.equal(p,project);claimed=true;return {project,token,fresh:true};},
    async inspect(s){valid(s);calls.push('inspect');return {project,token,inventoryComplete:true,exclusive:true,overlapBounded:true,bounds:{...proof,...(fault==='bound'&&own.has('api_a')?{poolMax:30}:{})},dbIdentity:'platform_tests',dbFresh:true,dbSettings:{...settings,...(fault==='db-settings'?{capacity:99}:{})},processes:[...own.values(),...foreign],...(migrated?{preApi:structuredClone(facts)}:{})};},
    async readDatabase(p,r){assert.ok(claimed);assert.equal(p,project);assert.deepEqual(r,database.receipt);calls.push('db-read');return {...parseDbSettings(JSON.stringify({database:'platform_tests',user:'platform_tests',capacity:100,superuserReserved:3,reserved:0,otherClientBackends:own.has('api_a')?2:0})),execution:'SIMULATED_COMMANDS'};},
    async start(s,name){valid(s);calls.push('start:'+name);assert.ok(!own.has(name));own.set(name,{db:'db',migrate:'migrate',api_a:'a:migrate',api_b:'b:migrate'}[name]);if(fault==='partial-start'&&name==='api_b')throw Error('partial');return true;},
    async ready(s,name){valid(s);calls.push('ready:'+name);if(fault==='ready'&&name==='api_a')return false;if(name==='api_a')own.set(name,'a:web');if(name==='api_b')own.set(name,'b:web');if(fault==='overlap'&&name==='api_a')foreign.add('a:migrate');return true;},
    async finishMigration(s){valid(s);calls.push('finish:migrate');if(fault==='migration')return false;own.delete('migrate');migrated=true;return structuredClone(migration);},
    async stop(s,name){valid(s);calls.push('stop:'+name);if(fault==='stop'&&name==='api_b')return false;own.delete(name);return true;},
    async cleanupOwned(s,names){valid(s);calls.push('cleanup:'+names.join(','));for(const n of names){assert.ok(['db','migrate','api_a','api_b'].includes(n));if(fault!=='cleanup')own.delete(n);}claimed=false;return {project,token,ownResourcesRemaining:fault==='cleanup'?1:own.size,released:fault!=='cleanup'};}
  };return adapter;
}
async function run(fault){const f=createFixture(),a=fake(f,{fault});return {a,r:await runOfflineSequence(f,a)};}
test('normal sequence checks migration, both readiness gates and reverse stop',async()=>{
  const {a,r}=await run();assert.equal(r.status,'PASS_OFFLINE_SEQUENCE');assert.equal(r.cleanup,'PASS');assert.equal(r.servicesStarted,0);assert.equal(r.runtimeAdmission,'BLOCKED');assert.equal(r.productRouting,'SOURCE_IMPLEMENTED_RUNTIME_NOT_RUN');
  assert.deepEqual(a.calls.filter(x=>x!=='inspect'),['preflight','claim','start:db','ready:db','start:migrate','finish:migrate','db-read','start:api_a','ready:api_a','db-read','start:api_b','ready:api_b','stop:api_b','stop:api_a','stop:db','cleanup:api_b,api_a,migrate,db']);
  assert.deepEqual(r.events.map(x=>x.allocated),[22,22,49,49,49,49,76,76,88,88,61,34,22]);assert.ok(r.events.every(x=>x.ordinary===97));
});
test('readiness failure stops before second API and cleans own resources',async()=>{const {a,r}=await run('ready');assert.deepEqual(r.failure,{phase:'ready-api_a',reason:'READINESS_FAILED'});assert.ok(!a.calls.includes('start:api_b'));assert.equal(a.own.size,0);assert.equal(r.cleanup,'PASS');});
test('unexpected migration/web overlap blocks second start, foreign process preserved',async()=>{const {a,r}=await run('overlap');assert.deepEqual(r.failure,{phase:'before-b',reason:'UNEXPECTED_PROCESS_SET'});assert.ok(!a.calls.includes('start:api_b'));assert.deepEqual([...a.foreign],['a:migrate']);assert.equal(a.own.size,0);});
test('stop error prevents normal subsequent stops; scoped cleanup still runs',async()=>{const {a,r}=await run('stop');assert.deepEqual(r.failure,{phase:'stop-api_b',reason:'STOP_FAILED'});assert.ok(!a.calls.includes('stop:api_a'));assert.equal(r.cleanup,'PASS');assert.equal(a.own.size,0);});
test('unknown configuration never claims or starts a project',async()=>{const {a,r}=await run('proof');assert.equal(r.failure.reason,'UNPROVEN_CONFIGURATION');assert.deepEqual(a.calls,['preflight']);assert.equal(r.cleanup,'NOT_NEEDED');});
test('effective database settings mismatch stops before migration',async()=>{const {a,r}=await run('db-settings');assert.equal(r.failure.reason,'DB_SETTINGS_UNPROVEN');assert.ok(!a.calls.includes('start:migrate'));assert.equal(a.own.size,0);});
test('unproven changed pool bound refuses transition',async()=>{const {a,r}=await run('bound');assert.equal(r.failure.reason,'UNPROVEN_PHASE_BOUND');assert.ok(!a.calls.includes('start:api_b'));assert.equal(a.own.size,0);});
test('migration failure cannot start API',async()=>{const {a,r}=await run('migration');assert.equal(r.failure.reason,'MIGRATION_FAILED');assert.ok(!a.calls.includes('start:api_a'));assert.equal(a.own.size,0);});
test('partial start is registered before call and cleaned',async()=>{const {a,r}=await run('partial-start');assert.equal(r.failure.phase,'start-api_b');assert.ok(a.calls.includes('cleanup:api_b,api_a,migrate,db'));assert.equal(a.own.size,0);});
test('cleanup failure cannot be reported PASS',async()=>{const {r}=await run('cleanup');assert.equal(r.cleanup,'FAILED');assert.deepEqual(r.failure,{phase:'cleanup',reason:'CLEANUP_FAILED'});});
test('non-offline adapter cannot be used',async()=>{const f=createFixture(),a=fake(f);a.kind='live';const r=await runOfflineSequence(f,a);assert.equal(r.failure.reason,'ADAPTER_NOT_OFFLINE');assert.deepEqual(a.calls,[]);});
test('invalid generated config does not claim a scope',async()=>{const f=createFixture(),a=fake(f);f.compose.services.api_a.ports[0].host_ip='0.0.0.0';const r=await runOfflineSequence(f,a);assert.equal(r.failure.reason,'PREFLIGHT_ERROR');assert.deepEqual(a.calls,[]);});
test('duplicate web process for a single owner prevents second owner start',async()=>{
  const f=createFixture(),a=fake(f),inspect=a.inspect;
  a.inspect=async s=>{const snap=await inspect(s);if(snap.processes.includes('a:web'))snap.processes.push('a:web');return snap;};
  const r=await runOfflineSequence(f,a);assert.deepEqual(r.failure,{phase:'before-b',reason:'UNEXPECTED_PROCESS_SET'});assert.ok(!a.calls.includes('start:api_b'));assert.equal(r.cleanup,'PASS');
});

// One new targeted vertical regression. The old controller cases stay separate.
test('pre-API budget joins database observation, migration receipt and bounded consumers',async()=>{
  const {a,r}=await run();assert.equal(r.status,'PASS_OFFLINE_SEQUENCE');assert.equal(r.runtimeAdmission,'BLOCKED');assert.equal(r.servicesStarted,0);
  const gates=r.events.filter(x=>x.preApiBudget).map(x=>x.preApiBudget);
  assert.deepEqual(gates.map(x=>x.stage),['before-a','before-b']);
  for(const g of gates){assert.equal(g.status,'PRE_API_LOCAL_BUDGET_MATCH');assert.equal(g.livePhaseBounds,'NOT_PROVEN');assert.equal(g.source,'LOCAL_TEST_FACTS');
    assert.deepEqual(g.startA,{clientCeiling:29,allocated:49,ordinary:97,reserve:68,remaining:48});
    assert.deepEqual(g.startB,{clientCeiling:56,allocated:76,ordinary:97,reserve:41,remaining:21});
    assert.deepEqual(g.peak,{clientCeiling:68,allocated:88,ordinary:97,reserve:29,remaining:9});}
  assert.deepEqual(gates.map(x=>x.observedOtherClients),[0,2]);
  assert.deepEqual(a.calls.filter(x=>x==='db-read'||x.startsWith('start:api')),['db-read','start:api_a','db-read','start:api_b']);
  const cases=[
    ['PRE_API_FACTS_MISSING',x=>{const inspect=x.inspect;x.inspect=async s=>{const v=await inspect(s);delete v.preApi;return v;};}],
    ['PRE_API_MIGRATION_UNPROVEN',x=>{x.facts.migration.state.ExitCode=1;}],
    ['PRE_API_MIGRATION_UNPROVEN',x=>{x.facts.migration.state.Running=true;}],
    ['PRE_API_MIGRATION_UNPROVEN',x=>{x.facts.migration.databaseId='9'.repeat(64);}],
    ['PRE_API_DB_UNPROVEN',x=>{x.facts.database.receipt.project='foreign';}],
    ['PRE_API_POOL_UNPROVEN',x=>{delete x.facts.apis.api_b;}],
    ['PRE_API_POOL_UNPROVEN',x=>{x.facts.apis.api_a.environment.Database__ConnectionString=x.facts.apis.api_a.environment.Database__ConnectionString.replace('Size=12','Size=30');}],
    ['PRE_API_POOL_UNPROVEN',x=>{x.facts.apis.api_b.independentPools=3;}],
    ['PRE_API_POOL_UNPROVEN',x=>{delete x.facts.apis.api_a.libraries.Npgsql;}],
    ['PRE_API_CLIENT_BOUND_UNPROVEN',x=>{x.facts.journal.poolCount=2;}],
    ['PRE_API_CLIENT_BOUND_UNPROVEN',x=>{x.facts.journal.setupOverlapsPool=true;}],
    ['PRE_API_CLIENT_BOUND_UNPROVEN',x=>{x.facts.observer.serializedWithProbe=false;}],
    ['PRE_API_CLIENT_BOUND_UNPROVEN',x=>{x.facts.health.maxClients=2;}],
    ['PRE_API_DB_UNPROVEN',x=>{delete x.readDatabase;}],
    ['PRE_API_DB_UNPROVEN',x=>{x.readDatabase=async()=>null;}],
    ['DB_SETTINGS_MISMATCH',x=>{x.readDatabase=async()=>parseDbSettings(JSON.stringify({database:'platform_tests',user:'platform_tests',capacity:99,superuserReserved:3,reserved:0,otherClientBackends:0}));}],
    ['PRE_API_UNEXPLAINED_CLIENTS',x=>{const read=x.readDatabase;x.readDatabase=async(...args)=>({...await read(...args),otherClientBackends:2});}],
    ['PRE_API_FACTS_CHANGED',x=>{const read=x.readDatabase;x.readDatabase=async(...args)=>{const v=await read(...args);x.facts.observer.maxClients=2;return v;};}]
  ];
  for(const [reason,mutate] of cases){const f=createFixture(),x=fake(f);mutate(x);const result=await runOfflineSequence(f,x);assert.deepEqual(result.failure,{phase:'before-a',reason},reason);assert.ok(!x.calls.some(c=>c.startsWith('start:api')),reason);assert.equal(result.cleanup,'PASS');assert.equal(result.runtimeAdmission,'BLOCKED');}
  // Re-observe before B, rather than reuse A's sample. Preserve the A gate
  // and stop at B on an unexplained additional consumer or changed identity.
  for(const kind of ['clients','identity']){const f=createFixture(),x=fake(f),read=x.readDatabase,ready=x.ready;
    if(kind==='clients')x.readDatabase=async(...args)=>{const v=await read(...args);return {...v,otherClientBackends:x.own.has('api_a')?29:0};};
    else x.ready=async(...args)=>{const v=await ready(...args);if(args[1]==='api_a'){x.facts.apis.api_a.image='sha256:'+'4'.repeat(64);}return v;};
    const result=await runOfflineSequence(f,x);assert.equal(result.failure.phase,'before-b');assert.equal(result.failure.reason,kind==='clients'?'PRE_API_UNEXPLAINED_CLIENTS':'PRE_API_POOL_UNPROVEN');assert.ok(x.calls.includes('start:api_a'));assert.ok(!x.calls.includes('start:api_b'));assert.equal(result.cleanup,'PASS');}
});
