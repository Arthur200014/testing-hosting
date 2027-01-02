import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startCabinetSync} from '../browser-session.mjs';

const sleep = n=>new Promise(r=>setTimeout(r,n));
async function waitFor(match) {
  for(let i=0;i<80;i++){if(match())return;await sleep(25);}
  assert.fail('asynchronous cabinet sync condition did not arrive');
}

test('event hint refreshes safe lists, preserves drafts and pauses hidden tabs',async()=>{
  globalThis.location={origin:'https://synthetic.invalid'};
  const doc=new EventTarget();
  doc.hidden=false;doc.querySelector=()=>({});
  let identity='synthetic-membership', route='works', pending=false, revision=0, events, notify;
  const calls=[], applied=[];
  function requestFetch(url, options) {
    calls.push({url,credentials:options.credentials,auth:options.headers.Authorization});
    if(url.endsWith('/revision'))return Promise.resolve(Response.json({revision:String(revision)}));
    return Promise.resolve(new Response(new ReadableStream({
      start(controller){events=controller; options.signal.addEventListener('abort',()=>{try{controller.close()}catch{}});},
    }),{headers:{'Content-Type':'text/event-stream'}}));
  }
  const stop=startCabinetSync({role:'student',scope:()=>identity,route:()=>route,
    fresh:async()=>{},getToken:()=> 'synthetic-only-token',subscribe:fn=>{notify=fn;return()=>{};},
    refresh:async view=>{if(pending)return false;applied.push(view);return true;},requestFetch,doc,interval:250});
  const signal=()=>events.enqueue(new TextEncoder().encode('data: changed\n\n'));
  try{
    await waitFor(()=>events);
    revision=1;signal();await waitFor(()=>applied.length===1);
    assert.deepEqual(applied,['works']);
    pending=true;revision=2;signal();await sleep(300);
    assert.deepEqual(applied,['works']);
    pending=false;await waitFor(()=>applied.length===2);
    // A changed route receives the authoritative latest revision, not a remount.
    route='history';notify();await waitFor(()=>applied.length===3);
    assert.deepEqual(applied,['works','works','history']);
    doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));
    const requestCount=calls.length;await sleep(350);assert.equal(calls.length,requestCount);
    assert.ok(calls.every(c=> c.url.startsWith(location.origin+'/api/v1/student/telegram/sync/')&&c.credentials==='omit'&&c.auth==='Bearer synthetic-only-token'));
    identity=null;notify();
  }finally{stop();}
});
test('disabled marker performs no fetch',()=>{
  let called=false;
  const doc=new EventTarget();doc.querySelector=()=>null;
  const stop=startCabinetSync({role:'teacher',doc,requestFetch:()=>{called=true;}});
  stop();assert.equal(called,false);
});
