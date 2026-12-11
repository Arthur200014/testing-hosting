import test from 'node:test';
import assert from 'node:assert/strict';
import {ROSTER} from './scale07-split40-contract.mjs';
import {projectOwnershipReadback} from './scale07-split40-preparation.mjs';

test('full initial ownership readback is verified, then ordered by roster slot',()=>{
  const uid=n=>n.toString(16).padStart(32,'0');
  // Deliberately do not correlate board lexical order with the roster slot.
  const roster=ROSTER.map(r=>({index:r.index,workspace:uid(r.index<5?2:1),board:'lesson-'+uid(12-r.index),
    members:r.members.map(m=>({...m,subject:uid(100+m.slot),membership:uid(200+m.slot)}))}));
  const query=roster.map((r,i)=>({workspace:r.workspace,board:r.board,owner:i<5?'a':'b',generation:['1',1,1n][i%3],
    state:'active',target_owner:null,transfer_id:null,cutover_head:null})).reverse();
  const result=projectOwnershipReadback([...roster].reverse(),query);
  assert.deepEqual(result,roster.map((r,i)=>({workspace:r.workspace,board:r.board,owner:i<5?'a':'b',generation:1,
    state:'active',targetOwner:null,transferId:null,cutoverHead:null})));
  assert.equal(query[0].board,roster.at(-1).board);
  const rejects=(rows,code)=>assert.throws(()=>projectOwnershipReadback(roster,rows),{message:code});
  rejects(query.slice(1),'READBACK_COUNT');
  rejects([...query,query[0]],'READBACK_COUNT');
  rejects([query[1],...query.slice(1)],'READBACK_SCOPE');
  for(const change of [{workspace:roster[0].workspace},{board:'lesson-'+uid(99)}]){
    rejects([{...query[0],...change},...query.slice(1)],'READBACK_SCOPE');
  }
  for(const change of [{owner:'a'},{generation:'01'},{generation:2n},{state:'draining'},
    {target_owner:'b'},{transfer_id:uid(44)},{cutover_head:0}]){
    rejects([{...query[0],...change},...query.slice(1)],'READBACK_STATE');
  }
  const {transfer_id,...missing}=query[0];
  rejects([missing,...query.slice(1)],'READBACK_COLUMNS');
});
