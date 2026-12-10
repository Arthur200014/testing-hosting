import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {budget40Mode,budgetReason,createBudgetGuard,pairSamples,connectionAccounting,verifyBudgetReport,writeBudgetReport} from './scale06-budget40.mjs';
const group=(owner,n,state='idle',kind='client')=>({kind,owner,state,count:n,maxStateAgeMs:100,maxTransactionAgeMs:0,maxBackendAgeMs:1000});
const pg=(at,n=20)=>({sampleAt:at,maxConnections:100,superuserReserved:3,reserved:0,clientBackends:n,walSenders:0,backgroundBackends:5,
 roleSuperuser:true,roleCanUseReserved:true,roleConnectionLimit:-1,databaseConnectionLimit:-1,
 groups:[group('observer',1,'active'),...(n>1?[group('fixture-role',n-1)]:[]),group('other-db',5,'other','background')]});
const pool=at=>({at,poolUsed:3,poolIdle:16,poolMax:100,poolUsedMeasurements:1,poolIdleMeasurements:1,poolMaxMeasurements:1});
const env={TAS_SCALE06_BUDGET:'1',TAS_SCALE05_PROFILE:'scale06-40',TAS_SCALE06_DIAGNOSTIC:'0',GITHUB_RUN_ATTEMPT:'1'};
function fixture(){const times=Array.from({length:10},(_,i)=>10000+i*10000),pairs=times.map(at=>({poolAt:at,pgAt:at}));const c={status:'PASS_BUDGET_40',smallBudget:true,diagnostic:false,production:'NOT_RUN',profile:{participants:40,uniqueSubjects:40,rooms:10,rounds:8},budgetEvidence:{stop:null,pollOmitted:0,baseline:pairs[0],rounds:pairs.slice(1,9).map((p,i)=>({round:i+1,startAt:p.poolAt-500,endAt:p.poolAt+500,pairs:[p]})),after:pairs[9],afterExit:{pgAt:times[9]+1000}},dbSnapshots:times.map(pool),failureEvidence:Object.fromEntries(['http','operations','replay'].map(k=>[k,{observed:0}])),errors:[],diagnosticErrors:[],sessionStats:{'mixed active and idle rooms with simultaneous real drawing|renew':{ok:40}},counts:{commits:48,activeRounds:48,idleRoomChecks:32}};
 const samples=[...times,times[9]+1000].map(at=>({pg:pg(at),finishedAt:at+10}));return [c,{profile:'scale06-40',relay:{live:0,opened:12,closed:12},connectionBudget:{stop:null,observed:samples.length,omitted:0,failures:[],samples}},{source:'structured-api-failures',lines:12,eventCount:0,failedPermitHttpCount:0,malformed:0,samplesTruncated:false,failedPermitHttpTruncated:false},{complete:true}];}
test('40 selector cannot select larger profile, special scenario or rerun',()=>{assert.equal(budget40Mode(env),true);assert.equal(budget40Mode({}),false);for(const x of [{TAS_SCALE05_PROFILE:'scale06-500'},{TAS_SCALE05_PROFILE:'scale06-1000'},{TAS_SCALE06_DIAGNOSTIC:'1'},{GITHUB_RUN_ATTEMPT:'2'}])assert.throws(()=>budget40Mode({...env,...x}));});
test('reserve stop is latched, missing and stale samples stop',()=>{const g=createBudgetGuard();assert.equal(g.observe({pg:pg(1000,56)},1000),null);assert.equal(g.observe({pg:pg(2000,57)},2000),'reserve-threshold');assert.equal(g.observe({pg:pg(3000,10)},3000),'reserve-threshold');assert.throws(()=>g.check());assert.equal(budgetReason(null,1000),'budget-sample-unavailable');assert.equal(budgetReason({pg:pg(1000)},5001),'budget-sample-unavailable');});
test('pair requires actual pool measurements and time window',()=>{assert.deepEqual(pairSamples([pool(10000)],[pg(11000)],9999,10001),[{poolAt:10000,pgAt:11000}]);assert.deepEqual(pairSamples([pool(10000)],[pg(13000)],9999,10001),[]);assert.deepEqual(pairSamples([{...pool(10000),poolMaxMeasurements:0}],[pg(10000)],9999,10001),[]);});
test('complete fictional reports, stop, and missing evidence never give false PASS',()=>{assert.equal(verifyBudgetReport(...fixture()).status,'PASS_BUDGET_MEASUREMENT_40');for(const mutate of [f=>f[0].budgetEvidence.stop='reserve-threshold',f=>f[0].partial=true,f=>f[0].budgetEvidence.rounds[0].pairs=[],f=>f[1].connectionBudget.omitted=1,f=>f[1].connectionBudget.samples[2].pg.clientBackends=57,f=>f[2].eventCount=1,f=>f[3].complete=false,f=>f[0].dbSnapshots[2].poolMaxMeasurements=0,f=>f[0].budgetEvidence.afterExit.pgAt=0]){const f=fixture();mutate(f);assert.notEqual(verifyBudgetReport(...f).status,'PASS_BUDGET_MEASUREMENT_40');}});
test('actual report writer persists stop and missing artifact',async()=>{const dir=await mkdtemp(join(tmpdir(),'budget40-'));try{const paths=Array.from({length:5},(_,i)=>join(dir,i+'.json'));const f=fixture();f[0].budgetEvidence.stop='reserve-threshold';await Promise.all(f.map((d,i)=>writeFile(paths[i],JSON.stringify(d))));assert.equal((await writeBudgetReport(paths)).status,'STOPPED');assert.equal(JSON.parse(await readFile(paths[4],'utf8')).stop,'reserve-threshold');await rm(paths[1]);assert.equal((await writeBudgetReport(paths)).status,'INCOMPLETE');assert.equal(JSON.parse(await readFile(paths[4],'utf8')).reason,'missing-or-invalid-artifact');}finally{await rm(dir,{recursive:true,force:true});}});

const source=rows=>({samples:rows.map(p=>({pg:p,finishedAt:p.sampleAt+10})),observed:rows.length,omitted:0,failures:[]});
test('aligned counts separate observer, same-role unknown, other role/database and background',()=>{
  const p=pg(1000,25);p.groups=[group('observer',1,'active'),group('fixture-role',19),group('other-role',2),group('other-db',3),group('other-db',5,'other','background')];
  p.walSenders=1;p.groups.push(group('other-db',1,'other','walsender'));
  const r=connectionAccounting(source([p]),[pool(1000)]),q=r.rows[0];
  assert.equal(r.status,'BALANCED_COUNTS_ONLY');assert.equal(r.poolIdentity,'UNRESOLVED');
  assert.equal(r.physicalOpenClose,'NOT_OBSERVED');assert.equal(r.logicalCheckoutReturn,'NOT_OBSERVED');
  assert.deepEqual([q.observer,q.fixtureRoleUnclassified,q.otherDatabase,q.otherRoleSameDatabase,q.poolTotal,q.fixtureRoleResidual,q.unattributedDifference,q.walSenders,q.backgroundBackends,q.conservativeHeadroom],[1,19,3,2,19,0,6,1,5,71]);
  assert.equal(q.clientStates.active,1);assert.equal(q.clientStates.idle,24);
});
test('unknown remainder and negative residual are not assigned to a process or pool',()=>{
  const a=connectionAccounting(source([pg(1000,23),pg(5000,18)]),[pool(1000),{...pool(5000),poolMaxMeasurements:2,poolUsedMeasurements:2,poolIdleMeasurements:2}]);
  assert.equal(a.status,'UNATTRIBUTED_OR_SKEWED');assert.deepEqual(a.rows.map(x=>x.fixtureRoleResidual),[3,-2]);
  assert.deepEqual(a.rows.map(x=>x.residualStatus),['UNATTRIBUTED_POSITIVE','NEGATIVE_RESIDUAL_NONATOMIC']);
  assert.equal(a.poolIdentity,'UNRESOLVED');assert.equal(a.rows[1].poolMeasurements,2);
});
test('unpaired timestamps and PG-only samples do not invent a pool observation',()=>{
  const a=connectionAccounting(source([pg(1000),pg(20000)]),[pool(4000)]);
  assert.equal(a.status,'INCOMPLETE');assert.equal(a.unpairedPool,1);assert.equal(a.rows.length,0);
  const b=connectionAccounting(source([pg(1000),pg(20000)]),[pool(1250)]);
  assert.equal(b.status,'BALANCED_COUNTS_ONLY');assert.equal(b.pgWithoutPairedPool,1);assert.equal(b.rows[0].deltaMs,250);
});
test('missing, malformed, duplicated or capped source data explicitly incomplete',()=>{
  const p=pg(1000),q=pool(1000);
  for(const [s,ps] of [[null,[q]],[source([p]),null],[source([{...p,groups:[]}]),[q]],
    [source([{...p,groups:p.groups.map(g=>({...g,owner:'PRIVATE_UNKNOWN'}))}]),[q]],
    [source([p,p]),[q]],[source([p]),[q,q]],[{...source([p]),omitted:1},[q]],
    [{...source([p]),failures:[{}]},[q]],[source([p]),[{...q,poolUsedMeasurements:0}]],
    [source([p]),Array.from({length:1200},(_,i)=>pool(1000+i))]]){
    const a=connectionAccounting(s,ps);assert.equal(a.status,'INCOMPLETE');assert.doesNotMatch(JSON.stringify(a),/PRIVATE_UNKNOWN/);
  }
});
test('report retention bound counts omitted rows and computes simultaneous total, not separate maxima',()=>{
  const rows=Array.from({length:150},(_,i)=>pg(1000+i*1000));
  const pools=rows.map((p,i)=>({...pool(p.sampleAt),poolUsed:i%2?6:0,poolIdle:i%2?13:19}));
  const r=connectionAccounting(source(rows),pools);
  assert.equal(r.status,'BALANCED_COUNTS_ONLY');assert.equal(r.paired,150);assert.equal(r.retained,128);assert.equal(r.omitted,22);
  assert.equal(r.maxObservedPoolTotal,19);
});
test('actual report rejects missing category evidence; projection never copies untrusted fields',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'budget40-projection-'));
  try{
    const paths=Array.from({length:5},(_,i)=>join(dir,i+'.json')),f=fixture();
    for(const row of f[1].connectionBudget.samples){row.pg.privateField='PRIVATE_SQL';for(const g of row.pg.groups)g.poolName='PRIVATE_CONNECTION';}
    for(const q of f[0].dbSnapshots)q.name='PRIVATE_SECRET';
    await Promise.all(f.map((d,i)=>writeFile(paths[i],JSON.stringify(d))));
    const r=await writeBudgetReport(paths);assert.equal(r.status,'PASS_BUDGET_MEASUREMENT_40');assert.equal(r.accounting.status,'BALANCED_COUNTS_ONLY');
    assert.doesNotMatch(await readFile(paths[4],'utf8'),/PRIVATE_/);
    f[1].connectionBudget.samples[2].pg.groups=[];await writeFile(paths[1],JSON.stringify(f[1]));
    const bad=await writeBudgetReport(paths);assert.equal(bad.status,'INCOMPLETE');assert.equal(bad.reason,'connection-accounting-incomplete');
    f[0].budgetEvidence.stop='PRIVATE_STOP';f[0].status='PRIVATE_STATUS';await writeFile(paths[0],JSON.stringify(f[0]));
    assert.equal((await writeBudgetReport(paths)).stop,'unknown-stop');assert.doesNotMatch(await readFile(paths[4],'utf8'),/PRIVATE_/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
