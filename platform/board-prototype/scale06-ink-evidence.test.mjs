import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPreviewWire,waitForInkGate,captureInkStep,writeInkReport} from './scale06-ink-evidence.mjs';
const stroke='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const frame=(ws,event,msg)=>ws.emit(event,{payload:JSON.stringify(msg)+String.fromCharCode(30)});
function wire(now){
  const trace=createPreviewWire({now}),ws=new EventEmitter();trace.attach(ws);return {trace,ws};
}
test('ordinary gate retains every receiver and preserves failed chain before cleanup',async()=>{
  let t=1000;const now=()=>t;const env={TAS_SCALE06_DIAGNOSTIC:'0'};
  assert.equal(env.TAS_SCALE06_DIAGNOSTIC,'0');
  const writerWire=wire(now),r1=wire(now),r2=wire(now),r3=wire(now);
  const inv=(w,id,target,args=[])=>frame(w.ws,'framesent',{type:1,invocationId:String(id),target,arguments:args});
  const done=(w,id,result)=>frame(w.ws,'framereceived',{type:3,invocationId:String(id),result});
  for(const r of [r1,r2,r3])inv(r,1,'WaitPreview',[-1]);
  t=1100;inv(writerWire,1,'PublishPreview',[{strokeId:stroke,sequence:1,ciphertext:'PRIVATE_BODY',iv:'PRIVATE_KEY'}]);
  t=1120;done(writerWire,1,{ok:true,limited:false});
  for(const r of [r1,r2])done(r,1,{ok:true,participants:{limited:false},previews:[{strokeId:stroke,sequence:1,ciphertext:'PRIVATE_BODY'}]});
  done(r3,1,{ok:true,participants:{limited:true},previews:[]});
  let cleaned=false;const calls=[];let timeoutReject;
  const waiting=new Promise((_,reject)=>{timeoutReject=reject;});
  const members=[writerWire,r1,r2,r3].map((w,i)=>({previewWire:w.trace,page:{
    waitForFunction(fn,arg,opts){calls.push({i,fn:String(fn),timeout:opts.timeout});return i===3?waiting:Promise.resolve();},
    async evaluate(fn,arg){assert.equal(cleaned,false);assert.equal(typeof fn,'function');
      return {at:now(),visibility:'visible',hasFocus:false,ink:i===0?null:{updates:i===3?0:2,first:i===3?null:1130,foreign:false,updatesAt:i===3?[]:[1130,1140],truncated:false},
        pointer:{observed:i===0?2:0,dropped:0,windowMayBeTruncated:false,records:i===0?[{kind:'pointermove',at:1050,buttons:1}]:[]}};}
  }}));
  t=1150;const pending=waitForInkGate(members.slice(1),{now});
  await Promise.resolve();t=6150;timeoutReject(Object.assign(Error('PRIVATE_ERROR'),{name:'TimeoutError'}));
  const gate=await pending;
  assert.equal(gate.failed.outcome,'timeout');assert.deepEqual(calls.map(x=>x.timeout),[5000,5000,5000]);
  assert.ok(calls.every(x=>x.fn.includes('updates>=2')));
  const result=await captureInkStep({members,writer:members[0],checks:gate.checks,first:1000,gateStarted:1150,gateFinished:t,gatePassed:false,driver:[{index:1,at:1050,done:1051}],room:0,cycle:3,round:3,phase:'mixed',now});
  assert.deepEqual(result.observations.slice(1).map(o=>o.gate.outcome),['passed','passed','timeout']);
  assert.equal(result.observations[1].chain.receive,'matched-stroke-sequence');
  assert.equal(result.observations[3].chain.receive,'missing');assert.equal(result.observations[3].chain.render,'missing');
  assert.equal(result.observations[3].chain.limitedReplies,1);
  assert.equal(result.observations[3].chain.input,'observed');assert.equal(result.observations[3].chain.send,'observed');
  const dir=await mkdtemp(join(tmpdir(),'s06-ink-'));
  try{const p=join(dir,'report.json');await writeInkReport(p,{status:'FAIL',partial:true,inkDiagnostics:[result]});cleaned=true;
    const saved=JSON.parse(await readFile(p,'utf8'));assert.equal(saved.inkDiagnostics[0].observations.length,4);assert.doesNotMatch(JSON.stringify(saved),/PRIVATE/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('bounded wire history explicitly reports omitted and invalid data',()=>{
  let t=0;const trace=createPreviewWire({limit:2,now:()=>++t}),ws=new EventEmitter();trace.attach(ws);
  for(let i=1;i<=3;i++)frame(ws,'framesent',{type:1,target:'PublishPreview',invocationId:String(i),arguments:[{strokeId:'PRIVATE',sequence:i}]});
  ws.emit('framereceived',{payload:'not-json'});
  const s=trace.snapshot(0,99);assert.equal(s.observed,3);assert.equal(s.dropped,1);assert.equal(s.windowMayBeTruncated,true);assert.equal(s.parseErrors,1);assert.equal(s.records[0].stroke,null);assert.doesNotMatch(JSON.stringify(s),/PRIVATE/);
});
test('unavailable page probe retains wire and explicit missing links',async()=>{
  const w={previewWire:createPreviewWire(),page:{evaluate:()=>new Promise(()=>{})}},p={previewWire:createPreviewWire(),page:{evaluate:async()=>{throw Error('PRIVATE');}}};
  const r=await captureInkStep({members:[w,p],writer:w,checks:[{p,outcome:'timeout',startedAt:1,finishedAt:5001}],first:1,gateStarted:1,gateFinished:5001,gatePassed:false,driver:[],room:0,cycle:1,round:1,phase:'mixed',probeTimeout:5});
  assert.ok(r.observations.every(x=>x.probe==='unavailable'&&x.wire));
  assert.deepEqual([r.observations[1].chain.input,r.observations[1].chain.send,r.observations[1].chain.receive,r.observations[1].chain.render],['missing','missing','missing','missing']);
});

test('closed publisher preserves exact four pending calls, not a guessed server outcome',()=>{
  let t=1000;const w=wire(()=>t);
  const send=(i)=>frame(w.ws,'framesent',{type:1,invocationId:String(i),target:'PublishPreview',arguments:[{strokeId:stroke,sequence:i,ciphertext:'PRIVATE_BODY'}]});
  send(1);t+=10;frame(w.ws,'framereceived',{type:3,invocationId:'1',result:{ok:true}});
  for(let i=2;i<=5;i++){t+=10;send(i);}
  t+=10;frame(w.ws,'framereceived',{type:7,error:'PRIVATE_REASON',allowReconnect:false});
  w.ws.emit('socketerror','PRIVATE_SOCKET_ERROR');t+=10;w.ws.emit('close');
  const snapshot=w.trace.snapshot(1000,t),close=snapshot.records.find(r=>r.kind==='close');
  assert.equal(close.pending,4);
  assert.deepEqual(close.pendingCalls.map(r=>[r.invocation,r.seq,r.outcome]),[2,3,4,5].map(i=>[String(i),i,'completion-not-observed']));
  assert.ok(close.pendingCalls.every(r=>r.stroke===stroke&&r.target==='PublishPreview'&&r.sentAt<close.at));
  assert.equal(snapshot.records.find(r=>r.kind==='signalr-close').hasError,true);
  assert.equal(snapshot.records.find(r=>r.kind==='signalr-close').allowReconnect,false);
  assert.equal(snapshot.records.filter(r=>r.kind==='socket-error').length,1);
  assert.equal(snapshot.records.filter(r=>r.kind==='completion').length,1);
  assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE/);
});

test('server timing is kept only for the exact successful per-socket completion',()=>{
  let t=1000, mono=10;
  const trace=createPreviewWire({now:()=>t,monotonic:()=>mono}), writer=new EventEmitter(), peer=new EventEmitter();
  trace.attach(writer);trace.attach(peer);
  frame(peer,'framesent',{type:1,target:'WaitPreview',invocationId:'1',arguments:[0]});
  t+=10;mono+=10;
  frame(writer,'framesent',{type:1,target:'PublishPreview',invocationId:'1',arguments:[{strokeId:stroke,sequence:3,ciphertext:'PRIVATE_BODY'}]});
  t+=20;mono+=20;
  const fields={authorizationMs:4,waitMs:18,lockWaitMs:1,storeWorkMs:2};
  frame(peer,'framereceived',{type:3,invocationId:'1',result:{ok:true,timing:{...fields,admissionMs:-3,db:'PRIVATE_DB',completedAt:1},previews:[{strokeId:stroke,sequence:3}]}});
  t+=3;mono+=3;
  frame(writer,'framereceived',{type:3,invocationId:'1',result:{ok:true,timing:{...fields,waitMs:0,authorizationMs:7},previews:[]}});
  const result=trace.snapshot(1000,t), replies=result.records.filter(r=>r.kind==='completion');
  assert.deepEqual(replies.map(r=>[r.socket,r.target,r.observerRoundTripMs]),[[2,'WaitPreview',30],[1,'PublishPreview',23]]);
  assert.deepEqual(replies[0].previews,[{stroke,seq:3}]);assert.deepEqual(replies[0].serverTiming,fields);
  assert.equal(replies[1].serverTiming.waitMs,0);assert.equal(replies[1].serverTiming.authorizationMs,7);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|completedAt/);
});
