import test from 'node:test';
import assert from 'node:assert/strict';
import {PROFILE,ROSTER,bindRoster,connectionContract} from './scale07-split40-contract.mjs';
const id=n=>n.toString(16).padStart(32,'0');
const fixture=()=>ROSTER.map(r=>({index:r.index,workspace:id(r.index<5?1:2),board:'lesson-'+id(100+r.index),
  members:r.members.map(m=>({...m,subject:id(200+m.slot),membership:id(300+m.slot)}))}));
test('exact existing 40/10 roster: 5 rooms and 20 identities per owner',()=>{
  const out=bindRoster(fixture().reverse());assert.equal(out.status,'PASS_DECLARED_ROSTER');assert.equal(out.runtimeAdmission,'BLOCKED');
  assert.equal(out.authorization,'NOT_RUN');assert.equal(out.singleWriter,'NOT_PROVEN');assert.equal(out.rooms.length,10);
  assert.deepEqual(out.assignment,{a:{rooms:5,participants:20,browser:4,protocol:16},b:{rooms:5,participants:20,browser:4,protocol:16}});
  assert.deepEqual(out.rooms.filter(r=>r.kind==='browser').map(r=>r.index),[0,5]);
  assert.equal(out.rooms.flatMap(r=>r.members).filter(m=>m.role==='teacher').length,2);
  assert.equal(out.rooms.flatMap(r=>r.members).filter(m=>m.role==='student').length,38);
  assert.equal(new Set(out.rooms.flatMap(r=>r.members.map(m=>m.subject))).size,40);
  assert.equal(Object.isFrozen(out.rooms[0].members[0]),true);
  assert.deepEqual(PROFILE,{name:'scale06-40',participants:40,rooms:10,workspaces:2,browser:8,protocol:32,minSteadyMs:180000,minRounds:8,deadlineMs:240000,roundCadenceMs:10000,peerUpdates:2,heldGateMs:5000,leaves:10,rejoins:10,permitDenials:20});
});
const bad=[
  ['missing room',r=>r.pop(),'ROOM_COUNT'],['extra room',r=>r.push(r[0]),'ROOM_COUNT'],
  ['duplicate slot',r=>r[9].index=0,'ROOM_SLOT'],['foreign owner field',r=>r[0].owner='b','ROOM_SLOT'],
  ['wrong board type',r=>r[0].board='board-'+id(100),'ROOM_ID'],['duplicate board',r=>r[9].board=r[0].board,'DUPLICATE_ROOM'],
  ['mixed workspace',r=>r[1].workspace=id(3),'WORKSPACE_BINDING'],['merged workspace',r=>r[5].workspace=r[0].workspace,'WORKSPACE_BINDING'],
  ['missing member',r=>r[0].members.pop(),'ROOM_MEMBER_COUNT'],['extra member',r=>r[0].members.push(r[0].members[0]),'ROOM_MEMBER_COUNT'],
  ['wrong role',r=>r[0].members[0].role='student','MEMBER_SLOT_OR_ROLE'],['wrong member slot',r=>r[1].members[0].slot=0,'MEMBER_SLOT_OR_ROLE'],
  ['duplicate actor',r=>r[9].members[0].subject=r[0].members[0].subject,'DUPLICATE_OR_INVALID_IDENTITY'],
  ['duplicate membership',r=>r[9].members[0].membership=r[0].members[0].membership,'DUPLICATE_OR_INVALID_IDENTITY'],
  ['empty actor',r=>r[0].members[0].subject='0'.repeat(32),'DUPLICATE_OR_INVALID_IDENTITY']
];
for(const [name,mutate,code] of bad)test('reject '+name,()=>{const r=fixture();mutate(r);assert.throws(()=>bindRoster(r),{message:code});});
test('historical split pool 30 cannot fit two owners',()=>{
  const b=connectionContract(30),ordinary=b.phases.find(p=>p.phase==='ordinary');
  assert.equal(ordinary.poolCeiling,132);assert.equal(ordinary.clientCeiling,140);assert.equal(ordinary.reserve,-43);assert.equal(ordinary.globalBudget,'REJECTED');
  assert.equal(b.phases.find(p=>p.phase==='start-b').clientCeiling,128);assert.equal(b.runtimeAdmission,'BLOCKED');
});
test('prior native pool 12 is arithmetic only, including overlap and role/database caps',()=>{
  const b=connectionContract(12),p=b.phases.find(p=>p.phase==='ordinary'),extra=b.phases.find(p=>p.extraCoordinator);
  assert.equal(p.poolCeiling,60);assert.equal(p.clientCeiling,68);assert.equal(p.reserve,29);assert.equal(p.globalBudget,'PASS_DECLARED_BUDGET_PLAN');
  assert.equal(extra.clientCeiling,69);assert.equal(extra.reserve,28);assert.equal(p.roleBudget,'UNPROVEN_ROLE_HEADROOM');assert.equal(p.databaseBudget,'UNPROVEN_DATABASE_HEADROOM');
  assert.equal(b.livePoolInventory,'NOT_PROVEN');assert.equal(b.runtimeAdmission,'BLOCKED');assert.throws(()=>connectionContract(13),/UNSUPPORTED_POOL_CANDIDATE/);
});
