import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const nested = moduleUrl(await read('realtime-result-queue.js'));
const runtime = moduleUrl(`import {createRealtimeNestedResultQueue} from '${nested}';
export function createInteractiveRuntime(options) {
  return { data: { createResultQueue: createRealtimeNestedResultQueue, submitResult: options.data?.submitResult },
    realtime: options.realtime, dispose: () => options.data?.onDispose?.() };
}`);
const ui = moduleUrl(`export function createInteractiveLessonUI(options) { if (options.mountError) throw Error('mount failed'); return { dispose: options.dispose }; }`);
const { createInteractiveLessonRuntime } = await import(moduleUrl((await read('interactive-lesson-runtime.js'))
  .replace('./interactive-runtime.js', runtime).replace('./interactive-lesson-ui.js', ui)
  .replace('./realtime-result-queue.js', nested)));
function config(overrides = {}) {
  const local = new Map();
  return { queueKey:'guide:results', toPayload:(n,{ round })=>({eventId:round, score:n}),
    storage:{ getItem:key=>local.get(key),setItem:(key,value)=>local.set(key,value) }, ...overrides };
}

test('one entry combines the technical and visual layer, with results disabled by default', () => {
  const disposal = [];
  const lesson = createInteractiveLessonRuntime({ data:{onDispose:()=>disposal.push('data')},
    realtime:{ marker:'room' }, ui:{dispose:()=>disposal.push('UI')} });
  assert.equal(lesson.results,null);
  assert.equal(lesson.realtime.marker,'room');
  lesson.dispose();lesson.dispose();
  assert.deepEqual(disposal,['UI','data']);
});

test('results are projected by each exercise, survive offline, and report a server receipt only after retry', async () => {
  const writes=[], receipts=[];
  let online=false, accept=false;
  const settings = config({isOnline:()=>online,
    onSaved:(id,receipt)=>receipts.push([id,receipt.id])});
  const data = {submitResult:async payload=>{
    writes.push(payload);
    if (!accept) throw Error('offline or rejected');
    return {ok:true,id:'receipt'};
  }};
  let lesson = createInteractiveLessonRuntime({data,ui:false,results:settings});
  assert.deepEqual(await lesson.results.submit(7,{round:'sheet6/1'}),{eventId:'sheet6/1',status:'queued'});
  assert.equal(lesson.results.pendingCount(),1);
  assert.deepEqual(writes,[]);
  lesson.dispose();
  lesson=createInteractiveLessonRuntime({data,ui:false,results:settings});
  online=true;
  await lesson.results.retryPending();
  assert.deepEqual(receipts,[]);
  assert.equal(lesson.results.pendingCount(),1);
  accept=true;
  await lesson.results.retryPending();
  assert.deepEqual(writes,[{eventId:'sheet6/1',score:7},{eventId:'sheet6/1',score:7}]);
  assert.deepEqual(receipts,[['sheet6/1','receipt']]);
  assert.equal(lesson.results.pendingCount(),0);
  assert.equal((await lesson.results.submit(7,{round:'sheet6/1'})).status,'saved');
  assert.equal(writes.length,2);
  lesson.dispose();
});

test('simultaneous submit and retry only deliver one copy, and invalid results never post', async () => {
  const writes=[];
  const lesson = createInteractiveLessonRuntime({ui:false,results:config({isOnline:()=>true}),
    data:{submitResult:async payload=>{writes.push(payload);return {ok:true};}}});
  await assert.rejects(lesson.results.submit(4,{round:''}),/stable eventId/);
  const a=lesson.results.submit(1,{round:'once'});
  const b=lesson.results.submit(1,{round:'once'});
  await lesson.results.retryPending();
  assert.equal((await a).status,'saved');
  assert.equal((await b).status,'saved');
  assert.equal(writes.length,1);
});

test('missing configuration or UI initialization failure disposes the technical runtime', () => {
  const stop=[];
  assert.throws(()=>createInteractiveLessonRuntime({results:{},data:{onDispose:()=>stop.push(1)}}),/Results require/);
  assert.throws(()=>createInteractiveLessonRuntime({ui:{mountError:true},data:{onDispose:()=>stop.push(2)}}),/mount failed/);
  assert.deepEqual(stop,[1,2]);
});

test('after submit, going online retries the outbox; runtime disposal removes the listener', async () => {
  const events=new EventTarget();
  let online=false, pending=0;
  let received;
  const receipt=new Promise(resolve=>{received=resolve;});
  const settings=config({events,isOnline:()=>online,onSaved:received});
  const data={submitResult:async()=>{pending++;return {ok:true,id:'receipt'};}};
  const lesson=createInteractiveLessonRuntime({data,ui:false,results:settings});
  assert.equal((await lesson.results.submit(3,{round:'retry-on-online'})).status,'queued');
  assert.equal(pending,0);
  online=true;events.dispatchEvent(new Event('online'));
  assert.equal(await receipt,'retry-on-online');
  assert.equal(pending,1);
  lesson.dispose();
  events.dispatchEvent(new Event('online'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(pending,1);
});

test('a provider refusal is queued, never mistaken for a receipt', async () => {
  const refusals=[];
  const data={submitResult:async()=>({ok:true,saved:false})};
  const lesson=createInteractiveLessonRuntime({data,ui:false,results:config({
    isOnline:()=>true,onFailure:(id,error)=>refusals.push([id,error.message])
  })});
  assert.equal((await lesson.results.submit(2,{round:'refused'})).status,'queued');
  assert.equal(lesson.results.pendingCount(),1);
  assert.deepEqual(refusals,[['refused','Result provider did not confirm delivery']]);
  lesson.dispose();
});
