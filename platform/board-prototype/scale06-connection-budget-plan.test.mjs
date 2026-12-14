import test from 'node:test';
import assert from 'node:assert/strict';
import {checkConnectionBudgetPlan as check} from './scale06-connection-budget-plan.mjs';

// Entirely fictional plans. Explicit zero inputs are for arithmetic only;
// no deployment value or live configuration is selected by these examples.
const fixture=(max=96)=>({capacity:100,superuserReserved:3,reserved:0,safetyMargin:0,
 processGroups:[{processCount:1,processSlots:[1],pools:[{allocation:1,maxConnections:max}]}],
 nonPool:{maxConnections:1,allocations:[{allocation:2,maxConnections:1}]},
 otherClients:{maxConnections:0,allocations:[]}});
const reject=(p,reason)=>{const r=check(p);assert.equal(r.status,'REJECTED');assert.equal(r.reason,reason);assert.equal(r.capacityAcceptance,'NOT_EVALUATED');return r;};
test('100 minus both reserves and observer gives optimistic 96; old 100 ceiling rejected',()=>{
 const r=reject(fixture(100),'reserve-budget-exceeded');
 assert.equal(r.poolUpperBound,96);assert.equal(r.aggregatePoolCeiling,100);assert.equal(r.remainingOrdinarySlots,-4);
});
test('exact boundary passes declared arithmetic, one above fails',()=>{
 const r=check(fixture());assert.equal(r.status,'PASS_DECLARED_BUDGET_PLAN');
 assert.equal(r.poolUpperBound,96);assert.equal(r.remainingOrdinarySlots,0);
 assert.equal(r.topologyVerification,'NOT_PERFORMED');assert.equal(r.runtimeConfiguration,'NOT_EVALUATED');
 assert.equal(reject(fixture(97),'reserve-budget-exceeded').remainingOrdinarySlots,-1);
});
test('both reserves, margin, direct and other clients counted exactly once',()=>{
 const p=fixture(80);p.reserved=2;p.safetyMargin=5;
 p.nonPool={maxConnections:4,allocations:[{allocation:2,maxConnections:1},{allocation:3,maxConnections:3}]};
 p.otherClients={maxConnections:6,allocations:[{allocation:4,maxConnections:6}]};
 const r=check(p);assert.equal(r.status,'PASS_DECLARED_BUDGET_PLAN');assert.equal(r.poolUpperBound,80);
 assert.equal(r.allocatedOrdinarySlots,95);assert.equal(r.remainingOrdinarySlots,0);
});
test('independent pools multiplied by simultaneously present process count',()=>{
 const p=fixture();
 p.processGroups=[{processCount:2,processSlots:[1,2],pools:[{allocation:1,maxConnections:30},{allocation:3,maxConnections:10}]},
 {processCount:1,processSlots:[3],pools:[{allocation:4,maxConnections:16}]}];
 const r=check(p);assert.equal(r.status,'PASS_DECLARED_BUDGET_PLAN');assert.equal(r.processCount,3);
 assert.equal(r.declaredIndependentPoolInstances,5);assert.equal(r.aggregatePoolCeiling,96);
 p.processGroups[1].pools[0].maxConnections=17;reject(p,'reserve-budget-exceeded');
});
test('missing budget fields, nulls and implicit zeros rejected',()=>{
 for(const k of Object.keys(fixture())){const p=fixture();delete p[k];reject(p,'invalid-plan-fields');}
 for(const k of ['capacity','superuserReserved','reserved','safetyMargin'])for(const v of [null,undefined,'0',-1,0.5,NaN,Infinity]){
   const p=fixture();p[k]=v;reject(p,'invalid-capacity-reserve-or-margin');
 }
 const p=fixture();delete p.nonPool.maxConnections;reject(p,'invalid-client-allocation-fields');
 const q=fixture();delete q.otherClients.allocations;reject(q,'invalid-client-allocation-fields');
 const r=fixture();delete r.processGroups[0].pools[0].maxConnections;reject(r,'invalid-pool-ceiling');
});
test('double allocation within pools, between groups, across direct and other buckets rejected',()=>{
 for(const mutate of [
  p=>p.processGroups[0].pools.push({...p.processGroups[0].pools[0]}),
  p=>p.processGroups.push({processCount:1,processSlots:[2],pools:[{allocation:1,maxConnections:1}]}),
  p=>p.nonPool.allocations[0].allocation=1,
  p=>{p.otherClients={maxConnections:1,allocations:[{allocation:2,maxConnections:1}]};},
  p=>{p.nonPool.allocations.push({...p.nonPool.allocations[0]});p.nonPool.maxConnections=2;}
 ]){const p=fixture();mutate(p);reject(p,'duplicate-consumer-allocation');}
});
test('process slot duplication and inconsistent process count rejected',()=>{
 const p=fixture();p.processGroups[0].processCount=2;reject(p,'process-count-mismatch');
 const q=fixture();q.processGroups[0].processCount=2;q.processGroups[0].processSlots=[1,1];reject(q,'duplicate-process-slot');
 const r=fixture();r.processGroups.push({processCount:1,processSlots:[1],pools:[{allocation:3,maxConnections:1}]});reject(r,'duplicate-process-slot');
});
test('declared outside totals must reconcile and empty zero must be explicit',()=>{
 const p=fixture();p.nonPool.maxConnections=2;reject(p,'client-total-mismatch');
 const q=fixture();q.otherClients.maxConnections=1;reject(q,'client-total-mismatch');
 const r=fixture();r.otherClients={maxConnections:0,allocations:[]};assert.equal(check(r).status,'PASS_DECLARED_BUDGET_PLAN');
});
test('bad pool ceilings, impossible reserves and arithmetic overflow fail closed',()=>{
 for(const v of [0,-1,'96',Infinity,1.5,null]){const p=fixture(v);reject(p,'invalid-pool-ceiling');}
 const p=fixture();p.superuserReserved=100;reject(p,'invalid-reserve-total');
 const q=fixture(Number.MAX_SAFE_INTEGER);q.processGroups[0].processCount=2;q.processGroups[0].processSlots=[1,2];reject(q,'arithmetic-overflow');
 const r=fixture(1);r.safetyMargin=98;assert.equal(reject(r,'reserve-budget-exceeded').poolUpperBound,-2);
});
test('strict input shape, no secret echo, no mutation and deterministic result',()=>{
 const p=fixture();const copy=structuredClone(p);assert.deepEqual(check(p),check(p));assert.deepEqual(p,copy);
 const q=fixture();q.processGroups[0].pools[0].name='PRIVATE_CONNECTION_STRING';const r=reject(q,'invalid-pool-ceiling');assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
 const u=fixture();u.otherClients.allocations=[{allocation:'PRIVATE_USER_ID',maxConnections:0}];assert.doesNotMatch(JSON.stringify(reject(u,'invalid-allocation-ordinal')),/PRIVATE/);
});
