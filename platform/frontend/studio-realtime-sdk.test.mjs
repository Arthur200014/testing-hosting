import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export {createStudioRealtime} from './src/cabinet/shared/studio/realtime-state';
 export {createParameterLesson} from './src/cabinet/shared/studio/document';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioRealtime,createParameterLesson}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const navigation='studio:navigation',parameter='studio:parameter:graph-a';
const identity=Object.freeze({id:'session-fixture',materialId:'studio:pinned-fixture',materialVersion:1,mode:'teacher-led'});
const makeDocument=()=>{
 const full=createParameterLesson('page-1',['theory-a','graph-a','question-a']);
 delete full.pages[0].blocks[2].rubric;
 full.pages.push({id:'page-2',blocks:[{id:'p2-theory',type:'theory',version:1,config:{text:'Следующая страница'}}]});
 return full;
};
async function waitFor(predicate,message){
 const until=Date.now()+1000;
 while(!predicate()&&Date.now()<until)await delay(2);
 assert.ok(predicate(),message);
}
function fake(role='teacher',mode='teacher-led',overrides={}){
 const listeners=new Map(),events=[],sources=[],receipts=[],heads={shared:0,personal:0};
 let status,leaves=0;
 const actualIdentity={...identity,mode,...overrides.identity};
 const doc=makeDocument();
 const sdk=createStudioRealtime({
  document:doc,role,mode,coalesceMs:overrides.coalesceMs??12,
  validateJoin:got=>got.id===identity.id&&got.materialId===identity.materialId&&got.materialVersion===1&&got.mode===mode,
  transport:onStatus=>{
   status=state=>onStatus({state});
   return {
    connect:async()=>actualIdentity,
    subscribe:(stream,handler,options)=>{
     assert.equal(options.checkpoint,true);
     assert.ok(!listeners.has(stream));
     sources.push(stream);listeners.set(stream,handler);
     return ()=>listeners.delete(stream);
    },
    flush:async()=>{status('ready');},
    send:async(stream,kind,target,value)=>{
     events.push({stream,kind,target,value});
     if(overrides.manual)return new Promise((resolve,reject)=>receipts.push({resolve,reject}));
     return {revision:++heads[stream]};
    },
    leave:()=>{leaves++;status('closed');},
   };
  },
 });
 return {
  sdk,doc,events,sources,receipts,listeners,get leaves(){return leaves;},
  status:(state)=>status(state),
  receive(stream,frame){
   const handler=listeners.get(stream);
   assert.ok(handler,'no active subscriber for '+stream);
   handler(frame);
   heads[stream]=Math.max(heads[stream],frame.revision);
  }
 };
}
const page=(value,revision)=>({kind:'page',target:navigation,value,revision});
const slider=(value,revision)=>({kind:'object',target:parameter,value:{value},revision});

test('pinned session admission; teacher shares navigation and coalesces a slider burst',async()=>{
 const f=fake(),{sdk}=f;
 const snapshotBefore=JSON.stringify(f.doc);
 assert.equal(sdk.setPage('page-2'),false);
 try{
  await sdk.start();
  assert.equal(sdk.getSnapshot().status,'ready');
  assert.deepEqual(f.sources,['shared']);
  assert.equal(sdk.setPage('invalid-page'),false);
  assert.equal(sdk.setParameter('graph-a',1,'personal'),false);
  assert.equal(sdk.setPage('page-2'),true);
  assert.equal(sdk.getSnapshot().page,'page-2');
  await waitFor(()=>f.events.length===1&&sdk.getSnapshot().status==='ready','page receipt not projected');
  assert.deepEqual(f.events,[{stream:'shared',kind:'page',target:navigation,value:'page-2'}]);
  assert.equal(sdk.setPage('page-2'),false);
  assert.equal(sdk.setParameter('graph-a',.1,'shared'),false);
  assert.equal(sdk.setParameter('absent',1,'shared'),false);
  assert.equal(sdk.setParameter('graph-a',3,'shared'),true);
  assert.equal(sdk.setParameter('graph-a',4,'shared'),true);
  assert.equal(sdk.setParameter('graph-a',5,'shared'),true);
  assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],5);
  await waitFor(()=>f.events.length===2&&sdk.getSnapshot().status==='ready','coalesced value not persisted');
  assert.deepEqual(f.events[1],{stream:'shared',kind:'object',target:parameter,value:{value:5}});
  assert.equal(JSON.stringify(f.doc),snapshotBefore,'reducer mutated immutable published document');
 }finally{sdk.dispose();}
 assert.equal(f.leaves,1);
 assert.equal(f.listeners.size,0);
});

test('teacher-led and shared learner roles keep private working values separate and never reflect received events',async()=>{
 for(const mode of ['teacher-led','shared']){
  const f=fake('student',mode),{sdk}=f;
  try{
   await sdk.start();
   assert.deepEqual(f.sources,['shared','personal']);
   assert.equal(sdk.setPage('page-2'),false);
   f.receive('shared',page('page-2',1));
   f.receive('shared',slider(4,2));
   f.receive('personal',slider(6,1));
   assert.equal(sdk.getSnapshot().page,'page-2');
   assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],4);
   assert.equal(sdk.getSnapshot().personalParameters['graph-a'],6);
   // Late replay of a still-known valid op must not revert either stream.
   f.receive('shared',slider(3,1));
   assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],4);
   assert.deepEqual(f.events,[],'incoming events echoed back to transport');
   assert.equal(sdk.setParameter('graph-a',5,'shared'),mode==='shared');
   assert.equal(sdk.setParameter('graph-a',7,'personal'),true);
   await waitFor(()=>f.events.length===(mode==='shared'?2:1)&&sdk.getSnapshot().status==='ready','learner writes did not settle');
   assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],mode==='shared'?5:4);
   assert.equal(sdk.getSnapshot().personalParameters['graph-a'],7);
   assert.ok(f.events.every(event=>event.kind==='object'&&Object.keys(event.value).length===1));
   const last=sdk.getSnapshot();
   assert.throws(()=>f.receive('shared',{kind:'object',target:parameter,value:{value:8,answer:1},revision:20}),/Invalid Studio event/);
   assert.deepEqual(sdk.getSnapshot(),last,'malformed event partly mutated the scene');
  }finally{sdk.dispose();}
 }
});

test('single in-flight command; failed acknowledgement rolls back only unconfirmed edits',async()=>{
 const f=fake('teacher','teacher-led',{manual:true,coalesceMs:0}),{sdk}=f;
 const settled=()=>sdk.getSnapshot().status==='ready';
 try{
  await sdk.start();
  assert.equal(sdk.setParameter('graph-a',3,'shared'),true);
  await waitFor(()=>f.receipts.length===1,'first change not sent');
  assert.equal(sdk.getSnapshot().status,'pending');
  assert.equal(sdk.setParameter('graph-a',4,'shared'),true);
  assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],4);
  assert.equal(f.events.length,1,'in-flight command repeated or parallelized');
  f.receipts[0].reject(new Error('Revision conflict'));
  await waitFor(()=>f.receipts.length===2,'last user intent was discarded');
  assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],4);
  f.receipts[1].resolve({revision:1});
  await waitFor(settled,'new intent not confirmed');
  assert.equal(sdk.getSnapshot().notice,'');
  assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],4);
  assert.equal(sdk.setParameter('graph-a',5,'shared'),true);
  await waitFor(()=>f.receipts.length===3,'third change not sent');
  f.receipts[2].reject(new Error('Revision conflict'));
  await waitFor(settled,'conflict did not settle');
  assert.equal(sdk.getSnapshot().sharedParameters['graph-a'],4);
  assert.match(sdk.getSnapshot().notice,/не сохранено/i);
 }finally{sdk.dispose();}
});

test('wrong immutable version or revoked admission fails closed and never sends queued intent',async()=>{
 const bad=fake('student','shared',{identity:{materialVersion:2}});
 try{
  await bad.sdk.start();
  assert.equal(bad.sdk.getSnapshot().status,'blocked');
  assert.deepEqual(bad.sources,[]);
  assert.equal(bad.sdk.setParameter('graph-a',1,'shared'),false);
  assert.deepEqual(bad.events,[]);
 }finally{bad.sdk.dispose();}
 const f=fake('student','shared',{manual:true,coalesceMs:50}),{sdk}=f;
 try{
  await sdk.start();
  f.receive('personal',slider(6,1));
  assert.equal(sdk.setParameter('graph-a',3,'personal'),true);
  f.status('blocked');
  assert.equal(sdk.getSnapshot().personalParameters['graph-a'],6);
  assert.equal(sdk.getSnapshot().status,'blocked');
  assert.equal(sdk.setParameter('graph-a',4,'personal'),false);
  await delay(65);
  assert.deepEqual(f.events,[],'revoked timer sent an update');
 }finally{sdk.dispose();}
});
