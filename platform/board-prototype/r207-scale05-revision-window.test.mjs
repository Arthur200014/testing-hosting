import test from 'node:test';
import assert from 'node:assert/strict';
import {revisionBase,inRevisionWindow,completeRevisionWindow} from './r207-scale05-revision-window.mjs';
test('converged revision watermark ignores delayed pre-phase ACK without using clock',()=>{
  const base=revisionBase([[1,2,3],[2,3]]);
  assert.equal(base,3);
  assert.equal(inRevisionWindow(3,base),false);
  assert.equal(inRevisionWindow(4,base),true);
  assert.deepEqual(completeRevisionWindow(base,[5,4],[[4,5],[5,4]]),{base:3,final:5,commits:2,editors:2});
});
test('rejects divergent, missing, or invalid watermarks and incomplete deliveries',()=>{
  for(const input of [[],[[]],[[1],[2]],[[NaN]],[[0]]]) assert.throws(()=>revisionBase(input));
  for(const [acks,applied] of [[[5],[[5]]],[[4,5],[[4]]],[[4],[[4,5]]],[[4,4],[[4]]],[[4,6],[[4,6]]]]) assert.throws(()=>completeRevisionWindow(3,acks,applied));
  assert.throws(()=>inRevisionWindow(-1,3));
});
