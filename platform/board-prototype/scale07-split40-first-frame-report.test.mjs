import test from 'node:test';
import assert from 'node:assert/strict';
import {emitSplit40FirstFrame} from './scale07-split40-first-frame-report.mjs';
test('first-frame summary uses all matched samples and emits bounded ordered chunks',()=>{
  const rows=Array.from({length:9},(_,i)=>({ms:{firstWire:i,serverWait:i===8?null:i+30},missing:i===8?['server-wait']:[]}));
  const lines=[], result=emitSplit40FirstFrame({method:'test',total:9,rows},line=>lines.push(line));
  assert.deepEqual(result,{method:'test',total:9,rowCount:9,chunks:3,metrics:{firstWire:{samples:9,p50Ms:4,p95Ms:8},serverWait:{samples:8,p50Ms:33,p95Ms:37}},missingByStage:{'server-wait':1}});
  assert.deepEqual(lines.flatMap(l=>JSON.parse(l.slice(l.indexOf('{'))).rows),rows);
  assert.deepEqual(lines.map(l=>JSON.parse(l.slice(l.indexOf('{'))).offset),[0,4,8]);
});
