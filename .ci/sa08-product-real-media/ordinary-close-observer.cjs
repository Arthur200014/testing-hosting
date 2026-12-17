'use strict';
const assert=require('node:assert/strict');
const sdkUrl='https://video-preview.tas.test/video-pilot/cabinet/lesson-video-livekit-2-18-6.mjs';
const sdkIntegrity='sha256-hKAFsu1a7WypbKez6fdqwagft6Bqs0cY4dhMdx6rEZs=';
function observeStockSdk({sdkUrl,sdkIntegrity}) {
  const here=new URL(location.href);
  if(here.origin!==new URL(sdkUrl).origin || !/^\/video-pilot\/cabinet\/(?:teacher|student)\.html$/.test(here.pathname))return;
  let room,rooms=0,disconnects=0,typedDeletions=0,armed=false,sdkReady=false;
  const pair=()=>{
    if(rooms!==1 || room?.state!=='connected' || room.remoteParticipants.size!==1)return null;
    const own=room.localParticipant.identity, other=room.remoteParticipants.keys().next().value;
    return typeof own==='string'&&own.length>0&&typeof other==='string'&&other.length>0&&own!==other?[own,other]:null;
  };
  Object.defineProperty(window,'__sa08OrdinaryCloseWitness',{value:Object.freeze({
    arm(){const ids=pair();if(!sdkReady||armed||!ids||disconnects!==0)return null;armed=true;return ids;},
    status(){return {armed,rooms,disconnects,typedDeletions,disconnected:room?.state==='disconnected'};}
  })});
  // The non-bubbling resource event reaches document in capture, not Window.
  document.addEventListener('load',event=>{
    const s=event.target;
    if(sdkReady||!event.isTrusted||!(s instanceof HTMLScriptElement)||s.src!==sdkUrl||s.integrity!==sdkIntegrity||s.crossOrigin!=='anonymous')return;
    const sdk=window.LivekitClient;
    if(typeof sdk?.Room!=='function'||sdk.RoomEvent?.Disconnected!=='disconnected'||sdk.DisconnectReason?.ROOM_DELETED!==5)return;
    const desc=Object.getOwnPropertyDescriptor(sdk,'Room');
    if(!desc||!('value'in desc)||!(desc.writable||desc.configurable))return;
    const observed=new Proxy(sdk.Room,{construct(target,args,newTarget){
      const created=Reflect.construct(target,args,newTarget);rooms++;
      if(rooms===1){room=created;created.on(sdk.RoomEvent.Disconnected,reason=>{
        disconnects++;if(armed&&reason===sdk.DisconnectReason.ROOM_DELETED)typedDeletions++;
      });}
      return created;
    }});
    Object.defineProperty(sdk,'Room',{...desc,value:observed});sdkReady=sdk.Room===observed;
  },true);
}
async function installStockCloseObservation(context){await context.addInitScript(observeStockSdk,{sdkUrl,sdkIntegrity});}
async function armStockClosePair(teacher,pupil){
  const [a,b]=await Promise.all([teacher,pupil].map(p=>p.evaluate(()=>window.__sa08OrdinaryCloseWitness?.arm())));
  assert.ok(Array.isArray(a)&&Array.isArray(b)&&a.length===2&&b.length===2&&a[0]===b[1]&&b[0]===a[1]&&a[0]!==a[1],
    'Expected exactly one real, mutual room per authenticated role.');
}
async function waitForStockRoomDeleted(teacher,pupil){
  await Promise.all([teacher,pupil].map(p=>p.waitForFunction(()=>{
    const x=window.__sa08OrdinaryCloseWitness?.status();
    return x?.armed===true&&x.rooms===1&&x.disconnects===1&&x.typedDeletions===1&&x.disconnected===true;
  },undefined,{timeout:15000})));
  const out=await Promise.all([teacher,pupil].map(p=>p.evaluate(()=>window.__sa08OrdinaryCloseWitness?.status())));
  assert.ok(out.every(x=>x?.armed===true&&x.rooms===1&&x.disconnects===1&&x.typedDeletions===1&&x.disconnected===true),
    'Expected both real SDK ROOM_DELETED receipts before cleanup.');
  return 2;
}
async function waitForTrustedCloseController(input,output,signal=AbortSignal.timeout(20000)){
  const {addAbortSignal}=require('node:stream');
  const expected=Buffer.from('SA08_CLOSE_SERVER_CONFIRMED\n','ascii');
  let offset=0;
  output.write('SA08_CLOSE_READY\n');
  for await (const chunk of addAbortSignal(signal,input)) {
    if(!Buffer.isBuffer(chunk)||chunk.length>expected.length-offset||
       !chunk.equals(expected.subarray(offset,offset+chunk.length)))throw Error('STOCK_CLOSE_CONTROL_REJECTED');
    offset+=chunk.length;
  }
  if(offset!==expected.length)throw Error('STOCK_CLOSE_CONTROL_REJECTED');
}
module.exports={installStockCloseObservation,armStockClosePair,waitForStockRoomDeleted,waitForTrustedCloseController};
