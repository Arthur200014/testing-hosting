import test from 'node:test';
import assert from 'node:assert/strict';
import {createFailureEvidence,observeHttpRequest,apiRoute} from './scale06-failure-evidence.mjs';
import {settleAll} from './scale06-session.mjs';

const id=n=>n.toString(16).padStart(32,'0');
const context=n=>({phase:'mixed active and idle rooms with simultaneous real drawing',room:n,member:2,after:5,secret:'PRIVATE_TOKEN'});
const response=(n,status=500,extra={})=>({status,headers:new Map([['x-request-id',id(n)],['x-tas-trace-id',id(n+100)],['authorization','PRIVATE_TOKEN']]),body:{cancel:async()=>{}},...extra});
const run=(evidence,n,fetchResponse,expected=[200],consume=async()=>({ok:true}))=>observeHttpRequest({evidence,context:context(n),route:'student-permit',expected,fetchResponse,consume});
test('parallel physical failures survive aggregate first rejection, including cancel rejection',async()=>{
  const evidence=createFailureEvidence({now:()=>123});
  let release;const barrier=new Promise(r=>{release=r;});
  const promises=[1,2,3].map(n=>run(evidence,n,async()=>{await barrier;return response(n,n===2?503:500,n===3?{body:{cancel:async()=>{throw Error('PRIVATE_BODY');}}}:{});}));
  const joined=assert.rejects(settleAll(promises),/Unexpected isolated API status 500/);
  release();await joined;
  const r=evidence.snapshot().http;
  assert.equal(r.observed,3);assert.equal(r.retained,3);assert.equal(r.omitted,0);
  assert.deepEqual(r.records.map(v=>v.requestId),[id(1),id(2),id(3)]);
  assert.deepEqual(r.records.map(v=>v.traceId),[id(101),id(102),id(103)]);
  assert.deepEqual(r.records.map(v=>v.status),[500,503,500]);
  assert.ok(r.records.every(v=>v.stage==='response-status'&&v.member===2&&v.after===5));
  assert.equal(r.missingRequestId,0);assert.equal(r.missingTraceId,0);
  assert.doesNotMatch(JSON.stringify(evidence.snapshot()),/PRIVATE/);
});
test('bounded ledger counts every observation even after truncation, missing IDs distinguished from no response',async()=>{
  const evidence=createFailureEvidence({limit:2,now:()=>123});
  const jobs=[
    run(evidence,1,async()=>response(1)),
    run(evidence,2,async()=>response(2,500,{headers:new Map([['x-request-id','PRIVATE_TOKEN']])})),
    run(evidence,3,async()=>response(3,503,{headers:new Map()})),
    run(evidence,4,async()=>{throw Object.assign(Error('PRIVATE_SQL'),{name:'TimeoutError'});})
  ];
  await Promise.allSettled(jobs);
  const r=evidence.snapshot().http;
  assert.equal(r.observed,4);assert.equal(r.retained,2);assert.equal(r.omitted,2);assert.equal(r.truncated,true);
  assert.equal(r.missingRequestId,2);assert.equal(r.missingTraceId,2);assert.equal(r.noHttpStatus,1);
  assert.equal(r.records[1].requestId,null);assert.equal(r.records[1].traceId,null);
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('expected isolation denials and successful requests do not create failure records',async()=>{
  const evidence=createFailureEvidence();
  await run(evidence,1,async()=>response(1,403),[403,404]);
  await run(evidence,2,async()=>response(2,200));
  await assert.rejects(run(evidence,3,async()=>response(3,403)),e=>e.denied===true&&e.status===403);
  const r=evidence.snapshot().http;
  assert.equal(r.observed,1);assert.equal(r.records[0].status,403);assert.equal(r.missingTraceId,0);
});
test('body failure, browser HTTP event and missing response use distinct safe stages',async()=>{
  const evidence=createFailureEvidence();
  await assert.rejects(run(evidence,1,async()=>response(1,200),[200],async()=>{throw Error('PRIVATE_BODY');}),/could not be consumed/);
  await assert.rejects(run(evidence,2,async()=>{throw Object.assign(Error('PRIVATE_TOKEN'),{name:'AbortError'});}),e=>e.name==='AbortError');
  evidence.recordHttp({context:context(3),source:'browser-permit',route:'teacher-permit',stage:'response-status',status:500,headers:{'x-request-id':id(3),'x-tas-trace-id':id(103)},kind:'unexpected-status'});
  const r=evidence.snapshot().http;
  assert.deepEqual(r.records.map(v=>v.stage),['response-body','fetch','response-status']);
  assert.deepEqual(r.records.map(v=>v.status),[200,null,500]);
  assert.equal(r.records[0].requestId,id(1));assert.equal(r.records[1].kind,'cancelled');assert.equal(r.records[2].source,'browser-permit');
  assert.equal(r.noHttpStatus,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('operation and replay sample caps independent; only known fields survive',()=>{
  const evidence=createFailureEvidence({limit:1});
  evidence.recordOperation(context(1),{operation:'renew',stage:'permit',kind:'other',elapsedMs:42,generation:2,message:'PRIVATE_SQL'});
  evidence.recordOperation(context(2),{operation:'replay',stage:'dispatch',kind:'timeout',generation:3,payload:'PRIVATE_BODY'});
  evidence.recordOperation(context(3),{operation:'replay',stage:'PRIVATE_TOKEN',kind:'PRIVATE_TOKEN'});
  const r=evidence.snapshot();
  assert.equal(r.operations.observed,3);assert.equal(r.operations.omitted,2);assert.equal(r.operations.unknownStage,1);
  assert.equal(r.replay.observed,2);assert.equal(r.replay.retained,1);assert.equal(r.replay.omitted,1);assert.equal(r.replay.unknownStage,1);
  assert.equal(r.replay.records[0].operation,'replay');assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('route and phase are allowlisted; malformed fields do not survive',()=>{
  const evidence=createFailureEvidence();
  assert.equal(apiRoute('student/board-prototype/lessons/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/permit'),'student-permit');
  assert.equal(apiRoute('student/board-prototype/lessons/PRIVATE_TOKEN/permit'),'unknown');
  evidence.recordHttp({context:{phase:'PRIVATE_TOKEN',room:'PRIVATE_TOKEN'},source:'PRIVATE_TOKEN',route:'PRIVATE_TOKEN',stage:'PRIVATE_TOKEN',status:'PRIVATE_TOKEN',headers:{'x-request-id':'PRIVATE_TOKEN'},kind:'PRIVATE_TOKEN'});
  const r=evidence.snapshot().http;
  assert.equal(r.unknownStage,1);assert.equal(r.noHttpStatus,1);
  assert.equal(r.records[0].phase,'unknown');assert.equal(r.records[0].room,null);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
