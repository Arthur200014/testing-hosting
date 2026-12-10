import assert from 'node:assert/strict';
import test from 'node:test';
import {createFixture} from './scale07-two-instance-offline.mjs';
import {runOfflineSequence} from './scale07-sequence.mjs';

const proof={sourceMatched:true,resolvedConfigMatched:true,exclusiveProject:true,processInventoryComplete:true,overlapBounded:true,poolMax:12,poolsPerDotnet:2,nonPoolPerDotnet:3,journalMax:12,observerMax:1,healthMax:1,safetyMargin:20};
const settings={capacity:100,superuserReserved:3,reserved:0,safetyMargin:20};
function fake(f,{fault}={}){
  const project=f.compose.name,token='test-lease',own=new Map(),foreign=new Set(),calls=[];
  let claimed=false;
  const valid=s=>{assert.equal(s.project,project);assert.equal(s.token,token);assert.ok(claimed);};
  const adapter={kind:'offline-simulation',calls,own,foreign,
    async preflight(){calls.push('preflight');return {project,...proof,...(fault==='proof'?{overlapBounded:false}:{})};},
    async claim(p){calls.push('claim');assert.equal(p,project);claimed=true;return {project,token,fresh:true};},
    async inspect(s){valid(s);calls.push('inspect');return {project,token,inventoryComplete:true,exclusive:true,overlapBounded:true,bounds:{...proof,...(fault==='bound'&&own.has('api_a')?{poolMax:30}:{})},dbIdentity:'platform_tests',dbFresh:true,dbSettings:{...settings,...(fault==='db-settings'?{capacity:99}:{})},processes:[...own.values(),...foreign]};},
    async start(s,name){valid(s);calls.push('start:'+name);assert.ok(!own.has(name));own.set(name,{db:'db',migrate:'migrate',api_a:'a:migrate',api_b:'b:migrate'}[name]);if(fault==='partial-start'&&name==='api_b')throw Error('partial');return true;},
    async ready(s,name){valid(s);calls.push('ready:'+name);if(fault==='ready'&&name==='api_a')return false;if(name==='api_a')own.set(name,'a:web');if(name==='api_b')own.set(name,'b:web');if(fault==='overlap'&&name==='api_a')foreign.add('a:migrate');return true;},
    async finishMigration(s){valid(s);calls.push('finish:migrate');if(fault==='migration')return false;own.delete('migrate');return true;},
    async stop(s,name){valid(s);calls.push('stop:'+name);if(fault==='stop'&&name==='api_b')return false;own.delete(name);return true;},
    async cleanupOwned(s,names){valid(s);calls.push('cleanup:'+names.join(','));for(const n of names){assert.ok(['db','migrate','api_a','api_b'].includes(n));if(fault!=='cleanup')own.delete(n);}claimed=false;return {project,token,ownResourcesRemaining:fault==='cleanup'?1:own.size,released:fault!=='cleanup'};}
  };return adapter;
}
async function run(fault){const f=createFixture(),a=fake(f,{fault});return {a,r:await runOfflineSequence(f,a)};}
test('normal sequence checks migration, both readiness gates and reverse stop',async()=>{
  const {a,r}=await run();assert.equal(r.status,'PASS_OFFLINE_SEQUENCE');assert.equal(r.cleanup,'PASS');assert.equal(r.servicesStarted,0);assert.equal(r.runtimeAdmission,'BLOCKED');assert.equal(r.productRouting,'SOURCE_IMPLEMENTED_RUNTIME_NOT_RUN');
  assert.deepEqual(a.calls.filter(x=>x!=='inspect'),['preflight','claim','start:db','ready:db','start:migrate','finish:migrate','start:api_a','ready:api_a','start:api_b','ready:api_b','stop:api_b','stop:api_a','stop:db','cleanup:api_b,api_a,migrate,db']);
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
