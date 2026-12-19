'use strict';
const assert=require('node:assert/strict');
const sdkUrl='https://arthur200014-testing-hosting-stand-adfd.twc1.net/video-pilot/cabinet/lesson-video-livekit-2-18-6.mjs';
const sdkIntegrity='sha256-hKAFsu1a7WypbKez6fdqwagft6Bqs0cY4dhMdx6rEZs=';
function observeStockSdk({sdkUrl,sdkIntegrity}) {
  const here=new URL(location.href);
  if(here.origin!==new URL(sdkUrl).origin || !/^\/video-pilot\/cabinet\/(?:teacher|student)\.html$/.test(here.pathname))return;
  const isTeacher=here.pathname.endsWith('/teacher.html');
  let room,rooms=0,disconnects=0,typedDeletions=0,armed=false,sdkReady=false;
  let acceptedBoundEnd=0,localCallsAfter200=0,localClientAfter200=0;
  if(isTeacher){
    // Observe the actual JSON body only when the stock code consumes it. Do
    // not issue requests, read headers, clone the body, or alter the result.
    const originalFetch=window.fetch;
    window.fetch=new Proxy(originalFetch,{apply(target,receiver,args){
      const reply=Reflect.apply(target,receiver,args);
      const [url,options]=args;
      if(typeof url!=='string'||options?.method!=='POST'||typeof options.body!=='string')return reply;
      const parsed=new URL(url,here.origin);
      if(parsed.origin!==here.origin||parsed.search||parsed.hash||
         !/^\/api\/v1\/teacher\/lessons\/[a-f0-9-]{36}\/video-call\/end$/.test(parsed.pathname))return reply;
      let expected;
      try{expected=JSON.parse(options.body);}catch{return reply;}
      if(!expected||Object.keys(expected).sort().join(',')!=='expectedGeneration,sessionId'||
         expected.expectedGeneration!==1||typeof expected.sessionId!=='string'||
         !/^[a-f0-9-]{36}$/.test(expected.sessionId))return reply;
      return reply.then(res=>{
        if(!armed||res.status!==200||res.url!==parsed.href)return res;
        const json=res.json;
        Object.defineProperty(res,'json',{value:async function(...jsonArgs){
          const body=await Reflect.apply(json,this,jsonArgs);
          if(body?.state==='ended'&&body.session?.id===expected.sessionId&&body.session?.generation===expected.expectedGeneration)
            acceptedBoundEnd++;
          return body;
        }});
        return res;
      });
    }});
  }
  const pair=()=>{
    if(rooms!==1 || room?.state!=='connected' || room.remoteParticipants.size!==1)return null;
    const own=room.localParticipant.identity, other=room.remoteParticipants.keys().next().value;
    return typeof own==='string'&&own.length>0&&typeof other==='string'&&other.length>0&&own!==other?[own,other]:null;
  };
  Object.defineProperty(window,'__sa08OrdinaryCloseWitness',{value:Object.freeze({
    arm(){const ids=pair();if(!sdkReady||armed||!ids||disconnects!==0)return null;armed=true;return ids;},
    status(){return {armed,rooms,disconnects,typedDeletions,localClientAfter200,disconnected:room?.state==='disconnected'};}
  })});
  // The non-bubbling resource event reaches document in capture, not Window.
  document.addEventListener('load',event=>{
    const s=event.target;
    if(sdkReady||!event.isTrusted||!(s instanceof HTMLScriptElement)||s.src!==sdkUrl||s.integrity!==sdkIntegrity||s.crossOrigin!=='anonymous')return;
    const sdk=window.LivekitClient;
    if(typeof sdk?.Room!=='function'||sdk.RoomEvent?.Disconnected!=='disconnected'||sdk.DisconnectReason?.ROOM_DELETED!==5||sdk.DisconnectReason?.CLIENT_INITIATED!==1)return;
    const desc=Object.getOwnPropertyDescriptor(sdk,'Room');
    if(!desc||!('value'in desc)||!(desc.writable||desc.configurable))return;
    const observed=new Proxy(sdk.Room,{construct(target,args,newTarget){
      const created=Reflect.construct(target,args,newTarget);rooms++;
      if(rooms===1){
        room=created;
        if(isTeacher){
          const disconnect=created.disconnect;
          if(typeof disconnect!=='function')throw Error('SHIPPED_DISCONNECT_WITNESS_UNAVAILABLE');
          created.disconnect=new Proxy(disconnect,{apply(target,receiver,args){
            if(armed&&acceptedBoundEnd===1)localCallsAfter200++;
            return Reflect.apply(target,receiver,args);
          }});
        }
        created.on(sdk.RoomEvent.Disconnected,reason=>{
          disconnects++;
          if(armed&&reason===sdk.DisconnectReason.ROOM_DELETED)typedDeletions++;
          if(isTeacher&&armed&&reason===sdk.DisconnectReason.CLIENT_INITIATED&&
             acceptedBoundEnd===1&&localCallsAfter200===1)localClientAfter200++;
        });
      }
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
async function waitForShippedDisconnects(teacher,pupil){
  const pages=[teacher,pupil];
  await Promise.all(pages.map((page,n)=>page.waitForFunction(allowLocal=>{
    const x=window.__sa08OrdinaryCloseWitness?.status();
    return x?.armed===true&&x.rooms===1&&x.disconnects===1&&x.disconnected===true&&
      (x.typedDeletions===1&&x.localClientAfter200===0||
       allowLocal&&x.typedDeletions===0&&x.localClientAfter200===1);
  },n===0,{timeout:15000})));
  const out=await Promise.all(pages.map(page=>page.evaluate(()=>window.__sa08OrdinaryCloseWitness?.status())));
  aStock(out.every(x=>x?.armed===true&&x.rooms===1&&x.disconnects===1&&x.disconnected===true));
  aStock(out[1].typedDeletions===1&&out[1].localClientAfter200===0);
  const teacherProvider=out[0].typedDeletions===1&&out[0].localClientAfter200===0;
  aStock(teacherProvider||out[0].typedDeletions===0&&out[0].localClientAfter200===1);
  return {teacherDisconnectReason:teacherProvider?'ROOM_DELETED':'CLIENT_INITIATED_AFTER_BOUND_200',
    pupilDisconnectReason:'ROOM_DELETED',browserRoomDeleted:teacherProvider?2:1};
}
const aStock=condition=>assert.ok(condition,'Exact shipped SDK disconnect reason not confirmed.');
async function waitForTrustedCloseController(input,output,signal=AbortSignal.timeout(35000)){
  const {addAbortSignal}=require('node:stream');
  const expected=Buffer.from('SA08_SHIPPED_END_PROCEED\n','ascii');
  let offset=0;
  output.write('SA08_SHIPPED_BOTH_MEDIA_READY\n');
  for await (const chunk of addAbortSignal(signal,input)) {
    if(!Buffer.isBuffer(chunk)||chunk.length>expected.length-offset||
       !chunk.equals(expected.subarray(offset,offset+chunk.length)))throw Error('STOCK_CLOSE_CONTROL_REJECTED');
    offset+=chunk.length;
  }
  if(offset!==expected.length)throw Error('STOCK_CLOSE_CONTROL_REJECTED');
}
module.exports={installStockCloseObservation,armStockClosePair,waitForShippedDisconnects,waitForTrustedCloseController};
