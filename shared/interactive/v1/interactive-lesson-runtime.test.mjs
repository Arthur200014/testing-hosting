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
const worksheet = moduleUrl(await read('worksheet-pdf.js'));
const ui = moduleUrl(`export {createWorksheetPdfExporter as createLessonPdf, captureWorksheetJpeg} from '${worksheet}';
export function createInteractiveLessonUI(options) { if (options.mountError) throw Error('mount failed'); return { dispose: options.dispose }; }`);
const { createInteractiveLessonRuntime, createLessonPdf } = await import(moduleUrl((await read('interactive-lesson-runtime.js'))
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
  assert.equal(lesson.pdf,null);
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

const jpeg = {w:2,h:1,bytes:Uint8Array.of(255,216,255,217)};
test('PDF is opt-in: teacher gets all clean sheets; notes include only marked sheets and reach TAS', async () => {
  let role='student';
  const snapshots=[], rendered=[], progress=[], deliveries=[];
  const channel={exportPdf:async (blob,mode)=>deliveries.push({blob,mode})};
  const lesson=createInteractiveLessonRuntime({ui:false,pdf:{
    getRole:()=>role, getTasChannel:()=>channel,
    getPages:async mode=>{
      snapshots.push(mode);
      return [{id:'A',hasInk:true},{id:'B',hasInk:false},{id:'C',hasInk:true}];
    },
    capture:async ({id},{mode,includeInk})=>{
      rendered.push([id,mode,includeInk]);
      return id==='C'?[jpeg,jpeg]:jpeg;
    },
    onProgress:(i,n)=>progress.push([i,n])
  }});
  assert.equal(lesson.pdf.canExport('all'),false);
  assert.equal(lesson.pdf.canExport('notes'),true);
  await assert.rejects(lesson.pdf.download('all'));
  await assert.rejects(lesson.pdf.export('unknown'));
  assert.deepEqual(snapshots,[]);
  const notes=await lesson.pdf.download('notes');
  assert.equal(notes.type,'application/pdf');
  assert.match(await notes.text(),/\/Count 3\b/);
  assert.deepEqual(deliveries,[{blob:notes,mode:'notes'}]);
  assert.deepEqual(progress,[[1,2],[2,2]]);
  assert.deepEqual(rendered,[['A','notes',true],['C','notes',true]]);
  role='teacher';
  assert.equal(lesson.pdf.canExport('all'),true);
  const all=await lesson.pdf.download('all');
  assert.match(await all.text(),/\/Count 4\b/);
  assert.deepEqual(rendered.slice(2),[['A','all',false],['B','all',false],['C','all',false]]);
  assert.deepEqual(snapshots,['notes','all']);
  assert.deepEqual(deliveries[1],{blob:all,mode:'all'});
  lesson.dispose();
  assert.equal(lesson.pdf.canExport('notes'),false);
  await assert.rejects(lesson.pdf.download('notes'));
  assert.equal(deliveries.length,2);
});

test('PDF: empty, busy, revoked, switched or disposed exports never deliver stale work', async () => {
  let role='teacher', session='one', saves=0, marked=false;
  const make=()=>createLessonPdf({
    getRole:()=>role,getSessionKey:()=>session,
    getPages:()=>[{hasInk:marked}],
    capture:async()=>jpeg,
    save:()=>{saves++;}
  });
  const pdf=make();
  assert.equal(await pdf.download('notes'),null);
  assert.equal(pdf.busy,false);
  marked=true;
  for (const change of ['role','session','channel','dispose']) {
    let channel=null;
    role='teacher';
    let resume, started;
    const ready=new Promise(r=>{started=r;});
    const pending=createLessonPdf({
      getRole:()=>role,getSessionKey:()=>session,getTasChannel:()=>channel,
      getPages:()=>[{hasInk:true}],
      capture:()=>new Promise(resolve=>{resume=()=>resolve(jpeg);started();}),
      save:()=>{saves++;}
    });
    const job=pending.download(change==='role'?'all':'notes');
    await ready;
    assert.equal(pending.busy,true);
    await assert.rejects(pending.download('notes'));
    if(change==='role')role='student';
    if(change==='session')session='two';
    if(change==='channel')channel={exportPdf:()=>{saves++;}};
    if(change==='dispose')pending.dispose();
    resume();
    await assert.rejects(job);
    assert.equal(pending.busy,false);
  }
  assert.equal(saves,0);
  assert.ok(await pdf.download('notes'));
  assert.equal(saves,1);
});


test('confirmed ink erase uses the exact scope without optimistic updates, and preserves ink on denial', async () => {
  const {createLiveInkStream}=await import(moduleUrl(await read('drawing-transport.js')));
  let settle,deny;
  const writes=[],events=[];
  const id='strokeA',scope='room-A',surface='sheet1__figure__pupil-A';
  const original={id,scope,surface,rev:3,count:2,points:[[3,5],[14,12]],author:'pupil-A',done:true};
  const transport={
    subscribeChildAdded(path,fn){fn({key:id,val:()=>original});return ()=>{};},
    subscribeChildChanged(){return ()=>{};},
    subscribeChildRemoved(){return ()=>{};},
    transaction(path,update,opts){
      writes.push(path);
      assert.equal(opts.applyLocally,false);
      assert.equal(update(null),undefined);
      assert.equal(update({...original,scope:'wrong'}),undefined);
      assert.equal(update({...original,surface:'wrong'}),undefined);
      const mark=update({...original,rev:4});
      assert.deepEqual(mark,{...original,rev:5,deleted:true});
      return new Promise((ok,no)=>{
        settle=(committed=true)=>ok({committed,snapshot:{val:()=>mark}});deny=no;
      });
    }
  };
  const stream=createLiveInkStream({transport,scope,path:'slidePupilInk/pupil-A',onChange:r=>events.push(!!r.deleted)});
  try{
    assert.equal(await stream.eraseConfirmed(id,'another-sheet__figure__pupil-A'),false);
    assert.equal(await stream.eraseConfirmed(id,surface,()=>false),false);
    assert.deepEqual(writes,[]);
    const denied=stream.eraseConfirmed(id,surface);
    assert.deepEqual(stream.getRecords(),[original]);
    deny(new Error('PERMISSION_DENIED'));await assert.rejects(denied,/PERMISSION_DENIED/);
    assert.deepEqual(events,[false]);
    assert.deepEqual(stream.getRecords(),[original]);
    await new Promise(resolve=>setTimeout(resolve,300));
    assert.deepEqual(writes,['slidePupilInk/pupil-A/room-A/strokeA'],'denial unexpectedly retried');
    const changed=stream.eraseConfirmed(id,surface);
    settle(false);assert.equal(await changed,false);
    assert.deepEqual(stream.getRecords(),[original]);
    const allowed=stream.eraseConfirmed(id,surface);
    assert.deepEqual(stream.getRecords(),[original]);
    settle();assert.equal(await allowed,true);
    assert.deepEqual(events,[false,true]);
    assert.deepEqual(stream.getRecords(),[]);
  }finally{stream.dispose();}
});
