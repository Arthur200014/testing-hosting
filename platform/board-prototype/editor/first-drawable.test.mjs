// Run the real editor lifecycle with deterministic time and an inert, authorized
// transport. No browser, network or second load profile. Test the exact source
// transform used by the live Chromium test; its anchors must apply unchanged.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {instrumentSplit40Editor} from '../scale07-split40-editor-probe.mjs';
import {PREVIEW_PUBLISH_WINDOW,SignalRTransportInterrupted} from './signalr-transport.mjs';
test('first drawable uses an eligible slot, dot grace expires once, release/cancel cannot send stale geometry',async()=>{
 let now=0,next=0,conn=0;const events=[],timers=new Map(),handlers=new Map();
 const scope={token:'test',role:'editor',workspace:'test',board:'test'};
 const fake={PREVIEW_PUBLISH_WINDOW,SignalRTransportInterrupted,
   performance:{now:()=>now},setTimeout:(fn,ms)=>{const i=++next;timers.set(i,{at:now+ms,fn});return i;},
   clearTimeout:i=>timers.delete(i),window:{addEventListener:(k,f)=>handlers.set(k,f),removeEventListener:k=>handlers.delete(k)},
   crypto:{randomUUID:()=>String(++next),getRandomValues:x=>x,subtle:{encrypt:async(_,__,data)=>data.buffer}},
   createSignalRTransport(){const lane=++conn;return {connected:false,previewWaitVersion:1,
    async connect(){this.connected=true;},disconnect(){this.connected=false;},close(){this.connected=false;},
    request(k,frame){if(k==='preview:wait')return new Promise(()=>{});
     assert.equal(lane,2);assert.equal(k,'preview:publish');events.push({at:now,seq:frame?.sequence??null,
       points:frame?JSON.parse(new TextDecoder().decode(frame.ciphertext)).points.length:0});return Promise.resolve({limited:false});}
   };}
 };
 const token=Symbol.for('split40.first.drawable.test');globalThis[token]=fake;
 let subject;try{
 const original=await readFile(new URL('./transient-preview.mjs',import.meta.url),'utf8');
 const transformed=instrumentSplit40Editor(original).replace("import {createSignalRTransport,PREVIEW_PUBLISH_WINDOW,SignalRTransportInterrupted} from './signalr-transport.mjs';",
 "const {createSignalRTransport,PREVIEW_PUBLISH_WINDOW,SignalRTransportInterrupted,window,crypto,performance,setTimeout,clearTimeout}=globalThis[Symbol.for('split40.first.drawable.test')];");
 const {createTransientPreview,previewPath}=await import('data:text/javascript;base64,'+Buffer.from(transformed).toString('base64'));
 assert.ok(!previewPath([[0,0]]).includes('L'));assert.ok(previewPath([[0,0],[3,0]]).includes('L'));
 const drain=async()=>{for(let n=0;n<20;n++)await Promise.resolve();};
 async function until(end){await drain();let guard=0;for(;;){const candidate=[...timers].filter(([,t])=>t.at<=end).sort(([,a],[,b])=>a.at-b.at)[0];
   if(!candidate)break;assert.ok(++guard<75);const [i,t]=candidate;timers.delete(i);now=Math.max(now,t.at);t.fn();await drain();}now=end;await drain();}
 let down,up;const off=()=>()=>{};const api={getAppState:()=>({zoom:{value:1},scrollX:0,scrollY:0,currentItemStrokeColor:'#abcdef',currentItemStrokeWidth:2,currentItemOpacity:100}),
 onPointerDown:f=>{down=f;return ()=>{};},onPointerUp:f=>{up=f;return ()=>{};},onScrollChange:off,onChange:off};
 const emit=(t,x)=>({type:t,clientX:x,clientY:10,pointerId:5,button:0,isPrimary:true});
 const press=()=>down({type:'freedraw'},null,emit('pointerdown',10)),release=()=>up(null,null,emit('pointerup',10));
 const move=x=>handlers.get('pointermove')(emit('pointermove',x));
 subject=createTransientPreview({api,overlay:{replaceChildren(){}},url:'http://127.0.0.1',permitSource:()=>scope,enabled:()=>true,key:null});
 await until(0);assert.ok(subject.lanesReady);assert.equal(events.length,0);
 press();await until(10);move(10);await until(20);assert.equal(events.length,0);move(14);await until(20);
 assert.deepEqual(events,[{at:20,seq:1,points:2}]);
 await until(21);move(22);await until(59);assert.equal(events.length,1);await until(60);
 assert.deepEqual(events.at(-1),{at:60,seq:2,points:3});release();await until(100);assert.equal(events.at(-1).seq,null);
 press();await until(179);assert.equal(events.filter(x=>x.points===1).length,0);await until(180);
 assert.deepEqual(events.at(-1),{at:180,seq:1,points:1});move(10);await until(219);
 assert.equal(events.filter(x=>x.points===1).length,1);release();await until(220);
 // A tap ending before its grace interval remains native/durable, without
 // a stale post-release transient. Cancel finalized by native handler likewise.
 const n=events.length;press();await until(230);release();await until(320);assert.equal(events.length,n);
 press();await until(330);handlers.get('pointercancel')(emit('pointercancel',10));await until(420);assert.equal(events.length,n);
 // Don't defer replacement when the preceding stroke is still on the wire.
 press();await until(430);move(16);await until(430);assert.equal(events.at(-1).points,2);
 release();press();await until(470);assert.deepEqual(events.at(-1),{at:470,seq:1,points:1});
 }finally{subject?.close();delete globalThis[token];}
});
