import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createInteractiveSessionClient} from '../interactive-session-client.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export {createStudioRealtime} from './src/cabinet/shared/studio/realtime-state';
 export {createStudioBlock,validateStudioDocument} from './src/cabinet/shared/studio/document';
 export {validStudioInkSnapshot,nearestStudioInkStroke,eraseNearestStudioInkStroke} from './src/cabinet/shared/studio/drawing-model';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioRealtime,createStudioBlock,validateStudioDocument,validStudioInkSnapshot,nearestStudioInkStroke,eraseNearestStudioInkStroke}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const own='aabbccdd-1111-2222-3333-444455556666',other='aabbccdd-1111-2222-3333-444455557777',sessionId='aabbccdd-1111-2222-3333-444455558888',workspace='aabbccdd-1111-2222-3333-444455559999';
const who=id=>id.replaceAll('-','');
const target=id=>'studio:ink:canvas:'+who(id);
const document=()=>({schemaVersion:1,title:'Studio',pages:[{id:'p',blocks:[createStudioBlock('drawing','canvas')]}]});
const stroke=[[[0,0],[1000,600]]];
async function until(predicate){for(let i=0;i<100&&!predicate();i++)await delay(2);assert.ok(predicate());}
function fake(role,mode){
 const handlers=new Map(),events=[],heads={shared:0,personal:0};let status;
 const runtime=createStudioRealtime({document:document(),role,mode,validateJoin:()=>true,
  transport:onStatus=>{
   status=onStatus;
   return {memberId:own,connect:async()=>({}),leave:()=>{},subscribe:(s,h)=>{handlers.set(s,h);return ()=>handlers.delete(s);},
    flush:async()=>status({state:'ready'}),
    send:async(stream,kind,target,value)=>{events.push({stream,kind,target,value});return {revision:++heads[stream]};}};
  }});
 return {runtime,events,handlers,status:(state,code)=>status({state,code}),receive(stream,actor,strokes,t=target(actor)){
  handlers.get(stream)({kind:'ink',actor,target:t,value:{strokes},revision:++heads[stream]});
 }};
}
test('inert drawing schema and bounded snapshots',()=>{
 const d=document();assert.deepEqual(validateStudioDocument(d),[]);
 d.pages[0].blocks[0].config.strokes=[];assert.equal(validateStudioDocument(d)[0]?.code,'unexpected_field');
 assert.ok(validStudioInkSnapshot(Array.from({length:8},()=>Array.from({length:128},()=>[1000,600]))));
 assert.equal(validStudioInkSnapshot(Array.from({length:9},()=>Array.from({length:128},()=>[1000,600]))),false);
 assert.equal(validStudioInkSnapshot([[[0.5,0]]]),false);
});
test('actor admission, private vs shared, no echo, own snapshot clearing and spoofed replay denied',async()=>{
 for(const mode of ['teacher-led','shared']){
  const f=fake('student',mode),r=f.runtime;
  try{
   assert.equal(r.setDrawing('canvas',stroke,'personal'),false);await r.start();
   f.receive('shared',other,stroke);assert.deepEqual(r.getSnapshot().sharedInk.canvas.peers,[stroke]);
   assert.deepEqual(r.getSnapshot().personalInk.canvas.peers,[]);
   assert.equal(r.setDrawing('canvas',stroke,'shared'),mode==='shared');
   assert.equal(r.setDrawing('canvas',stroke,'personal'),true);
   await until(()=>f.events.length===(mode==='shared'?2:1)&&r.getSnapshot().status==='ready');
   assert.ok(f.events.every(x=>x.target===target(own)&&x.kind==='ink'));
   assert.deepEqual(r.getSnapshot().personalInk.canvas.own,stroke);
   assert.equal(r.setDrawing('canvas',[],'personal'),true);
   await until(()=>f.events.length===(mode==='shared'?3:2)&&r.getSnapshot().status==='ready');
   assert.deepEqual(r.getSnapshot().personalInk.canvas.own,[]);
   assert.deepEqual(r.getSnapshot().sharedInk.canvas.peers,[stroke]);
   assert.throws(()=>f.receive('shared',other,stroke,target(own)),/Invalid Studio event/);
   assert.throws(()=>f.receive('personal',other,stroke),/Invalid Studio event/);
   f.status('blocked','ROOM_ENDED');
   assert.equal(r.getSnapshot().status,'ended');assert.equal(r.setDrawing('canvas',stroke,'personal'),false);
  }finally{r.dispose();}
 }
});
test('trusted interactive SDK carries bound actor; ROOM_ENDED is terminal both before join and during replay',async()=>{
 for(const phase of ['join','replay']){
  const statuses=[],calls=[];
  const join={protocolVersion:1,session:{id:sessionId,materialId:'studio:'+who(sessionId),materialVersion:1,mode:'shared',classKind:'individual',classId:sessionId,participantCount:1,participantSlot:1},role:'student',workspace,member:own,expiresAt:Math.floor(Date.now()/1000)+3600};
  let connected=false;
  const client=createInteractiveSessionClient({origin:'https://example.invalid',sessionId,getAccessToken:async()=> 'synthetic-only',autoPoll:false,onStatus:s=>statuses.push(s),
   connectionFactory:()=>({get connected(){return connected;},open:async()=>{connected=true;},close:()=>{connected=false;},
    invoke:async(method)=>{
     calls.push(method);
     if(method==='Join'&&phase==='join'||method==='Replay'&&phase==='replay')throw Object.assign(Error('ROOM_ENDED'),{code:'ROOM_ENDED'});
     if(method==='Join')return join;
     if(method==='GetCheckpoint')return null;
     return {head:0,next:0,more:false,events:[]};
    }}),
  });
  const r=createStudioRealtime({document:document(),role:'student',mode:'shared',validateJoin:id=>id.id===sessionId,
   transport:onStatus=>new Proxy(client,{get(t,k){if(k==='connect')return async()=>{try{return await t.connect();}finally{const s=statuses.at(-1);if(s)onStatus(s);}};if(k==='flush')return async()=>{await t.flush();const s=statuses.at(-1);if(s)onStatus(s);};return Reflect.get(t,k);}})});
  try{await r.start();assert.equal(r.getSnapshot().status,'ended');assert.equal(client.connected,false);assert.equal(client.memberId,null);assert.equal(r.setDrawing('canvas',stroke,'personal'),false);const count=calls.length;await client.flush();assert.equal(calls.length,count);}
  finally{r.dispose();}
 }
});

test('optional stroke eraser hits nearest segments, respects ends, and leaves original ink untouched',()=>{
 const ink=[[[10,10],[100,10]],[[10,40],[100,40]],[[40,10],[60,10]],[[90,90]]];
 assert.equal(nearestStudioInkStroke(ink,[50,12],10),2); // newest overlapping stroke
 assert.equal(nearestStudioInkStroke(ink,[50,36],10),1); // segment interior
 assert.equal(nearestStudioInkStroke(ink,[104,10],5),0); // clamped endpoint
 assert.equal(nearestStudioInkStroke(ink,[90,93],4),3); // single point
 assert.equal(nearestStudioInkStroke(ink,[500,500],8),-1);
 assert.equal(eraseNearestStudioInkStroke(ink,[500,500],8),ink);
 const result=eraseNearestStudioInkStroke(ink,[50,36],10);
 assert.deepEqual(result,[ink[0],ink[2],ink[3]]);assert.equal(ink.length,4);assert.equal(result[0],ink[0]);
 assert.equal(nearestStudioInkStroke(ink,[50,36],NaN),-1);
});
