import test from 'node:test';
import assert from 'node:assert/strict';
import {ROSTER} from './scale07-split40-contract.mjs';
import {SECTION,buildSplit40Map} from './scale07-split40-map.mjs';
const id=n=>n.toString(16).padStart(32,'0');
const fixture=()=>ROSTER.map(r=>({index:r.index,workspace:id(r.index<5?2:1),board:'lesson-'+id(100+r.index),members:r.members.map(m=>({...m,subject:id(200+m.slot),membership:id(300+m.slot)}))}));
test('exact same map for both owners, local owner alone differs',()=>{
  const a=buildSplit40Map(fixture(),'a'),b=buildSplit40Map(fixture().reverse(),'b');
  assert.equal(a.revision,b.revision);assert.match(a.revision,/^[a-f0-9]{64}$/);
  assert.equal(a.runtimeAdmission,'BLOCKED');assert.equal(Object.keys(a.settings).length,31);
  assert.deepEqual({...a.settings,[SECTION+':LocalOwner']:'b'},b.settings);
  assert.equal(a.assignments.filter(r=>r.owner==='a').length,5);
  assert.equal(a.assignments.filter(r=>r.owner==='b').length,5);
  assert.ok(Object.isFrozen(a.assignments[0]));
  assert.ok(Object.keys(a.settings).every(k=>k.startsWith(SECTION+':')));
});
test('revisions change on any room identity change, not on input order',()=>{
  const original=buildSplit40Map(fixture(),'a');const changed=fixture();changed[9].board='lesson-'+id(999);
  assert.notEqual(buildSplit40Map(changed,'a').revision,original.revision);
  assert.equal(buildSplit40Map(fixture().reverse(),'a').revision,original.revision);
});
test('reject partial or ambiguous map before projection',()=>{
  assert.throws(()=>buildSplit40Map(fixture(),'c'),{message:'LOCAL_OWNER'});
  assert.throws(()=>buildSplit40Map(fixture().slice(0,2),'a'),{message:'ROOM_COUNT'});
  const duplicate=fixture();duplicate[9].board=duplicate[0].board;
  assert.throws(()=>buildSplit40Map(duplicate,'b'),{message:'DUPLICATE_ROOM'});
});
