import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {installSplit40InkObserver} from './scale07-split40-first-visible.mjs';
import {instrumentSplit40Editor} from './scale07-split40-editor-probe.mjs';
import {firstVisibleRow,createFirstFrameLedger} from './scale07-split40-first-frame.mjs';
const id='f7e3cca7-feb0-47b0-811f-901e07c4b792';
test('Split40 traces actual first visible node; separates down frame, visible frame and unprovable evidence',async()=>{
 const editor=await readFile(new URL('./editor/transient-preview.mjs',import.meta.url),'utf8');
 const built=instrumentSplit40Editor(editor);assert.ok(built.includes('__SPLIT40_DOM_LINKS?.set(entry.path'));assert.ok(built.includes("phase:'encode'"));assert.throws(()=>instrumentSplit40Editor(built),/ANCHOR/);
 // Execute the actual browser observer callback. No service, protocol client or second live test.
 const path={d:'M0 0 l0.01 0',getAttribute(n){return n==='d'?this.d:'#000000';}};
 const original=Object.fromEntries(['window','document','MutationObserver'].map(k=>[k,globalThis[k]]));
 let callback;
 try{
  globalThis.window={};globalThis.document={querySelector:()=>({}),querySelectorAll:()=>[path]};
  globalThis.MutationObserver=class{constructor(f){callback=f;}observe(){}disconnect(){}};
  const arm=()=>installSplit40InkObserver({selector:'path',color:'#000000'});
  const write=()=>({type:'attributes',target:path,attributeName:'d',oldValue:'M0 0 l0.01 0'});
  arm();window.__SPLIT40_DOM_LINKS.set(path,{stroke:id,sequence:1,at:10});callback([write()]);assert.equal(window.__S06_INK.first,null);
  path.d='M0 0 L1 1';window.__SPLIT40_DOM_LINKS.set(path,{stroke:id,sequence:2,at:19});callback([write()]);assert.equal(window.__S06_INK.firstVisible.sequence,2);
  arm();callback([write()]);assert.equal(window.__S06_INK.firstVisible.reason,'MISSING_RENDER_IDENTITY');
  arm();callback([write(),write()]);assert.equal(window.__S06_INK.firstVisible.reason,'AMBIGUOUS_D_MUTATIONS');
 }finally{for(const [k,v] of Object.entries(original))if(v===undefined)delete globalThis[k];else globalThis[k]=v;}
 const ev=(kind,at,opts={})=>({kind,at,id,...opts}),inputs=[{id:1,kind:'pointerdown',at:101,buttons:1},{id:2,kind:'pointermove',at:108,buttons:1}];
 const srcTrace=[ev('strokeStart',102,{input:1,inputAt:101})],wire=[];
 for(const [s,input,start] of [[1,inputs[0],102],[2,inputs[1],108]]){
  const common={input:input.id,inputAt:input.at,inputPhase:input.kind,revision:s,wake:s,encodedWake:s};
  srcTrace.push(ev('sample',start,common),ev('scheduler',start+1,{wake:s,mode:'input'}),ev('encode',start+3,{...common,seq:s,startedAt:start+2,cached:false}),
  ev('dispatch',start+4,{...common,seq:s,lease:false}));
  wire.push({kind:'send',target:'PublishPreview',stroke:id,seq:s,at:start+5,socket:1,invocation:String(s)},
    {kind:'completion',target:'PublishPreview',ok:true,at:start+7,socket:1,invocation:String(s),serverTiming:{authorizationMs:s,secret:'not emitted'}});
 }
 const src={member:0,writer:true,page:{pointer:{records:inputs},editorTrace:{records:srcTrace}},wire:{records:wire}};
 const recv={kind:'completion',target:'WaitPreview',at:117,ok:true,socket:2,invocation:'1',previews:[{stroke:id,seq:2}],serverTiming:{authorizationMs:5}};
 const ink={first:120,firstVisible:{status:'LINKED',stroke:id,sequence:2,at:119,mutationAt:120}};
 const peer={member:1,cutoff:130,page:{ink,editorTrace:{records:[ev('decode',118,{seq:2}),ev('dom',119,{seq:2})]}},wire:{records:[recv]}};
 const step={room:0,cycle:1,round:1,windowStart:98,first:103,gateFinished:135,observations:[src,peer]};
 const row=()=>firstVisibleRow(step,src,peer),pass=row();
 assert.deepEqual(pass.missing,[]);assert.deepEqual(pass.clockConflict,[]);
 assert.deepEqual([pass.firstSequence,pass.visibleSequence,pass.firstRevision,pass.visibleRevision],[1,2,1,2]);
 assert.deepEqual([pass.ms.downToFirstWire,pass.ms.firstWireToVisibleWire,pass.ms.visibleWireToReceipt,pass.ms.receiptToDecode,pass.ms.decodeToSvgWrite],[6,6,4,1,1]);
 assert.deepEqual([pass.firstPublish.authorizationMs,pass.publish.authorizationMs,pass.receive.authorizationMs],[1,2,5]);
 const led=createFirstFrameLedger();led.add(step);assert.equal(led.snapshot().total,1);
 assert.ok(!JSON.stringify(led.snapshot()).includes(id));assert.ok(!JSON.stringify(led.snapshot()).includes('secret'));
 peer.wire.records.push({...recv});assert.ok(row().missing.includes('RECEIVE'));peer.wire.records.pop();
 recv.at=121;assert.ok(row().clockConflict.includes('receiptToDecode'));recv.at=117;
 peer.page.ink.firstVisible={status:'UNKNOWN',reason:'AMBIGUOUS_D_MUTATIONS'};assert.equal(row().visibleSequence,null);assert.ok(row().missing.includes('AMBIGUOUS_D_MUTATIONS'));
});
