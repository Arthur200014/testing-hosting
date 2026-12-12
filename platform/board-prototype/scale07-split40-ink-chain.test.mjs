import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSplit40InkStep,createSplit40InkLedger} from './scale07-split40-ink-chain.mjs';
const id='5ebdf833-5717-4879-9b59-af14c6a5798a';
const foreign='c30b2b72-777f-4d39-9b3c-7f003a178bdf';
const at=(kind,offset,seq=8,stroke=id)=>({kind,at:offset,seq,id:stroke});
function evidence(){
 const writer={writer:true,member:0,wire:{records:[{kind:'send',target:'PublishPreview',stroke:id,seq:8,at:15}]},page:{editorTrace:{records:[
  at('strokeStart',10,null),at('encode',12),at('dispatch',14)]}}};
 const peer={writer:false,member:1,cutoff:29,wire:{records:[
  {kind:'completion',ok:true,at:17,previews:[{stroke:id,seq:7},{stroke:foreign,seq:8}]},
  {kind:'completion',ok:true,at:19,previews:[{stroke:id,seq:8},{stroke:id,seq:9}]}]},page:{editorTrace:{records:[
    at('decode',20,8),at('dom',21,9),at('dom',23,8),at('dom',33,8)]}}};
 return {room:0,cycle:1,round:1,windowStart:10,gateFinished:30,observations:[writer,peer]};
}
test('Split40 joins exact ordered frame boundaries, never guesses, and emits bounded redacted data',()=>{
 const sample=evidence(), [writer,peer]=sample.observations;
 const expected={room:0,cycle:1,round:1,writer:0,peer:1,sequence:8,encodeToDispatchMs:2,dispatchToWireMs:1,wireToPeerMs:4,peerToDecodeMs:1,decodeToDomMs:3,wireToDomMs:8};
 assert.deepEqual(projectSplit40InkStep(sample),{rows:[expected],peers:1,matched:1,incomplete:0,orderConflict:0,truncated:0});
 const ledger=createSplit40InkLedger({limit:1});ledger.add(sample);ledger.add(sample);ledger.unavailable();
 assert.deepEqual(ledger.snapshot().rows,[expected]);assert.equal(ledger.snapshot().counts.omittedRows,1);assert.equal(ledger.snapshot().counts.captureUnavailable,1);
 assert.ok(!JSON.stringify(ledger.snapshot()).includes(id));
 peer.cutoff=22;assert.equal(projectSplit40InkStep(sample).incomplete,1);peer.cutoff=29;
 peer.wire.records[1].at=22;assert.equal(projectSplit40InkStep(sample).orderConflict,1);peer.wire.records[1].at=19;
 peer.wire.records[1].previews[0].stroke=foreign;assert.equal(projectSplit40InkStep(sample).incomplete,1);peer.wire.records[1].previews[0].stroke=id;
 writer.wire.records.push({...writer.wire.records[0],at:16});assert.equal(projectSplit40InkStep(sample).incomplete,1);writer.wire.records.pop();
 peer.page.editorTrace.windowMayBeTruncated=true;assert.equal(projectSplit40InkStep(sample).truncated,1);
});
