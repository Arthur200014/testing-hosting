import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {guardedOneRoomPreflight,auditCurrentOneRoom,PHASES,PROOFS} from './scale06-one-room-budget-preflight.mjs';

// Explicit fictional values, not intended runtime settings.
const example=()=>({plans:PHASES.map(phase=>({phase,plan:{
  capacity:50,superuserReserved:3,reserved:2,safetyMargin:5,
  processGroups:[{processCount:1,processSlots:[1],pools:[{allocation:1,maxConnections:10}]}],
  nonPool:{maxConnections:2,allocations:[{allocation:2,maxConnections:2}]},
  otherClients:{maxConnections:1,allocations:[{allocation:3,maxConnections:1}]}
}})),verified:Object.fromEntries(PROOFS.map(k=>[k,true]))});
function spy(){const calls={launch:0,db:0};return {calls,start:async()=>{calls.launch++;calls.db++;}};}
test('rejected synthetic plan stops before launch or any DB callback',async()=>{
 const p=example(),s=spy();p.plans[2].plan.processGroups[0].pools[0].maxConnections=100;
 const r=await guardedOneRoomPreflight(p,s.start);
 assert.equal(r.status,'BLOCKED');assert.equal(r.startInvocations,0);assert.deepEqual(s.calls,{launch:0,db:0});
 assert.equal(r.phases[2].budget.reason,'reserve-budget-exceeded');
});
test('admissible synthetic plan calls the stand-in launch exactly once after every phase',async()=>{
 const s=spy(),r=await guardedOneRoomPreflight(example(),s.start);
 assert.equal(r.status,'PASS_DECLARED_ONE_ROOM_PREFLIGHT');assert.equal(r.startInvocations,1);
 assert.deepEqual(s.calls,{launch:1,db:1});assert.equal(r.smoke,'NOT_RUN');
 assert.ok(r.phases.every(x=>x.budget.status==='PASS_DECLARED_BUDGET_PLAN'));
});
test('missing numbers, duplicate or omitted phases, and missing evidence never start',async()=>{
 for(const mutate of [
  p=>delete p.plans[0].plan.reserved,p=>p.plans[0].plan.nonPool.maxConnections=null,
  p=>p.plans.pop(),p=>p.plans[1].phase=p.plans[0].phase,
  p=>p.verified.poolInventory=false,p=>delete p.verified.ordinarySmokeEntry
 ]){
  const p=example(),s=spy();mutate(p);const r=await guardedOneRoomPreflight(p,s.start);
  assert.equal(r.status,'BLOCKED');assert.deepEqual(s.calls,{launch:0,db:0});
 }
});
test('a failed continuation is not retried or called a smoke pass',async()=>{
 let n=0;const r=await guardedOneRoomPreflight(example(),async()=>{n++;throw Error('fictional');});
 assert.equal(n,1);assert.equal(r.startInvocations,1);assert.equal(r.status,'BLOCKED');assert.equal(r.smoke,'NOT_RUN');
});
test('real fixture source audit cannot turn historical numbers into current configuration',async()=>{
 const r=await auditCurrentOneRoom();
 assert.equal(r.sourceAudit.status,'MATCHED');assert.equal(r.status,'BLOCKED');assert.equal(r.startInvocations,0);
 assert.equal(r.facts.journalPoolCeiling,12);assert.equal(r.facts.observerConnections,1);
 assert.ok(r.blockers.includes('db-image-tag-not-pinned-and-slot-settings-not-declared'));
 assert.ok(r.phases.every(x=>x.budget.status==='REJECTED'));
 assert.equal(r.dbAccess,'NOT_ATTEMPTED_BY_PREFLIGHT');assert.equal(r.containerLaunch,'NOT_ATTEMPTED_BY_PREFLIGHT');
});
test('actual CLI fail-closed and persists report even if source missing; no external tools',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'one-room-preflight-'));
 try{
  const path=fileURLToPath(new URL('./scale06-one-room-budget-preflight.mjs',import.meta.url));
  const p=spawnSync(process.execPath,[path],{cwd:dir,env:{PATH:dir},encoding:'utf8'});
  assert.equal(p.status,2);const r=JSON.parse(await readFile(join(dir,'test-results/r207-one-room-budget-preflight.json'),'utf8'));
  assert.equal(r.sourceAudit.status,'STALE_OR_MISSING');assert.equal(r.startInvocations,0);assert.equal(r.status,'BLOCKED');
 }finally{await rm(dir,{recursive:true,force:true});}
});
