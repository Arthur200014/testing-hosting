import {createSignalRTransport,PREVIEW_PUBLISH_WINDOW,SignalRTransportInterrupted} from './signalr-transport.mjs';

const MAX_POINTS=96,MAX_BYTES=8192,MAX_COORD=1e7;
export const ACTIVE_PREVIEW_MS=40,IDLE_PREVIEW_MS=80;
// The isolated 1000 profile measured successful preview admission up to 1.85s.
// Bound only the oldest publish RPC on its socket; read and ink deadlines are separate.
const BROWSER_PUBLISH_HEAD_DEADLINE_MS=5000;
// A one-point preview can consume an active slot without drawing a line.
// Give the next distinct input two normal 40ms slots to arrive. This is only
// a minimum for the first idle publisher slot, never a rate/backoff override.
const FIRST_DOT_GRACE_MS=2*ACTIVE_PREVIEW_MS;
function firstDotNotBefore(stroke,replacingLivePreview){
  return !replacingLivePreview&&stroke?.sequence===0&&stroke.points.length===1
    ?stroke.beganAt+FIRST_DOT_GRACE_MS:-Infinity;
}
export function shouldPrewarmPreviewPublisher(canDraw,role){return canDraw===true&&role==='editor';}
// A skipped stationary sample must not postpone newly arriving geometry.
export const publishDueAt=(now,lastSend,interval,backoff=ACTIVE_PREVIEW_MS)=>Math.max(now,lastSend+Math.max(interval,backoff));
// An accepted pointer batch can consume an already-due slot without a second
// event-loop turn. A future slot or error backoff must still use the timer.
export const publishWakeAction=(now,due,queuedDue,inputReady=false)=>inputReady&&due<=now?'dispatch':queuedDue<=due?'keep':'schedule';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const colorPattern=/^#[0-9a-f]{6}$/i,idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=MAX_COORD;
const decoder=new TextDecoder(),encoder=new TextEncoder();
const from64=value=>Uint8Array.from(atob(value),x=>x.charCodeAt(0));
const round=n=>Math.round(n*100)/100;

export function appendPreviewPoint(points,x,y){
  if(!finite(x)||!finite(y))return points;
  const point=[round(x),round(y)],last=points.at(-1);
  if(last&&Math.hypot(last[0]-point[0],last[1]-point[1])<.25)return points;
  if(points.length>=MAX_POINTS){
    const reduced=points.filter((_,i)=>i%2===0);
    if(reduced.at(-1)!==last)reduced.push(last);
    points.splice(0,points.length,...reduced);
  }
  points.push(point);return points;
}
export function validPreview(value){
  return value&&Array.isArray(value.points)&&value.points.length>=1&&value.points.length<=MAX_POINTS&&
    value.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(finite))&&colorPattern.test(value.color)&&
    Number.isFinite(value.width)&&value.width>=.5&&value.width<=16&&Number.isFinite(value.opacity)&&value.opacity>=0&&value.opacity<=100&&
    (value.elementId===null||typeof value.elementId==='string'&&idPattern.test(value.elementId));
}
export function scenePoint(app,event){
  const z=app.zoom?.value;
  if(!Number.isFinite(z)||z<=0)return null;
  const x=(event.clientX-(app.offsetLeft??0))/z-app.scrollX,y=(event.clientY-(app.offsetTop??0))/z-app.scrollY;
  return finite(x)&&finite(y)?[x,y]:null;
}
// Round only small corners of observed geometry; keep the exact endpoints,
 // never extrapolate ahead of the received pointer, and never delay first ink.
export function previewPath(points){
  if(!points.length)return '';
  const xy=p=>p[0]+' '+p[1];
  if(points.length===1)return 'M'+xy(points[0])+' l0.01 0';
  let d='M'+xy(points[0]);
  for(let i=1;i<points.length-1;i++){
    const a=points[i-1],b=points[i],c=points[i+1];
    const lenA=Math.hypot(b[0]-a[0],b[1]-a[1]),lenC=Math.hypot(c[0]-b[0],c[1]-b[1]);
    const r=Math.min(2,lenA/2,lenC/2);
    if(!r){d+=' L'+xy(b);continue;}
    const enter=[round(b[0]+(a[0]-b[0])*r/lenA),round(b[1]+(a[1]-b[1])*r/lenA)];
    const leave=[round(b[0]+(c[0]-b[0])*r/lenC),round(b[1]+(c[1]-b[1])*r/lenC)];
    d+=' L'+xy(enter)+' Q'+xy(b)+' '+xy(leave);
  }
  return d+' L'+xy(points.at(-1));
}
function presenceShape(p){
  if(!p||typeof p.limited!=='boolean'||!['teachers','students','editors','viewers'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=0&&p[k]<=64))return null;
  if(p.teachers+p.students!==p.editors+p.viewers)return null;
  return {teachers:p.teachers,students:p.students,editors:p.editors,viewers:p.viewers,limited:p.limited};
}

// Local optimistic ink comes from Excalidraw, never from this layer. The
// overlay only shows authenticated, encrypted transient peer strokes. It is
// not an Excalidraw element, is never replayed/acknowledged, and is never saved.
export function createTransientPreview({api,overlay,url,hosted,permitSource:ownerPermit,enabled:ownerEnabled,canDraw=ownerEnabled,allowPrewarm=()=>false,key,onPresence=()=>{}}){
  // During a scheduled Join the existing preview sockets retain exactly
  // their own credential, never the incoming one. No second reader, publisher
  // or cursor transfer. Both the timer and the operation guard use the OLD exp.
  let renewal;
  const permitSource=()=>renewal?.scope??ownerPermit();
  const enabled=()=>ownerEnabled()&&(!renewal||Date.now()<renewal.until);
  let closed=false,timer,raf,local=null,remote=[],boundToken,delay=IDLE_PREVIEW_MS,serial=0,lastPresence='';
  let busy=false,lastStart=-Infinity,group=null;
  // Negotiated event capability belongs to the current checked permit, not
  // the liveness of a particular receive socket.
  let scopeToken,waitCapable=false;
  const paths=new Map();
  let decoded=new Map(),cursor=-1;
  let publishTimer,publishDue=Infinity,publishBusy=false,publishStart=-Infinity,publishDelay=ACTIVE_PREVIEW_MS,pubToken;
  let hasPublished=false,lastPublished=null,lastPublishAt=-Infinity,publishEpoch=0;
  const publishPending=new Set();
  // Only an explicitly armed, isolated browser probe can collect these
  // timings. No geometry, keys, permits, user IDs or ciphertext are recorded.
  const testTraceEnabled=['localhost','127.0.0.1'].includes(new URL(url).hostname)&&globalThis.__BOARD_TEST_CONFIG?.metrics===true;
  const trace=(kind,stroke,sequence,details={})=>{
    if(!testTraceEnabled)return;
    const rows=globalThis.__TAS_LOAD_WIRE;
    if(Array.isArray(rows)&&rows.length<4096)rows.push({kind,id:stroke,seq:sequence,at:Date.now(),...details});
  };
  // A stroke id is generated locally. Suppress our own transient echo across
  // separate authenticated receive/publish connections, including after up.
  const ownStrokes=new Set();
  const rememberOwn=id=>{ownStrokes.add(id);if(ownStrokes.size>64)ownStrokes.delete(ownStrokes.values().next().value);};
  // One in-flight exchange, no backlog and no bursts after a slow response.
  // Active cadence stays below the existing server rate budget. Idle observers
  // poll less often; a local pointer wakes the next exchange early.
  function schedule(interval){
    clearTimeout(timer);
    if(closed)return;
    timer=setTimeout(tick,Math.max(0,lastStart+interval-performance.now()));
  }
  const terminal=lane=>testTraceEnabled?detail=>trace('transportTerminal',null,null,{lane,...detail}):undefined;
  // A slow read isn't proof that its socket is dead. Warm one authenticated
  // replacement without issuing another read; commit the handoff only if it
  // joins before the original projection arrives. No old snapshots are replayed.
  let net,standby,dismissing,slowReadEpisode=false;
  function receiver(){
    const socket=createSignalRTransport(url,{hosted,previewOnly:true,confirmReceiverClose:true,
      onDisconnect:()=>{if(net===socket)clearRemote();},
      onTerminal:testTraceEnabled?detail=>{if(net===socket)terminal('receiver')(detail);}:undefined});
    return socket;
  }
  net=receiver();
  const publisher=createSignalRTransport(url,{hosted,previewOnly:true,previewPublisher:true,onTerminal:terminal('publisher')});
  function eventDriven(){return waitCapable&&scopeToken===permitSource()?.token;}
  // Prewarm each authorized editor's dedicated transient publisher as soon as
  // the receive lane is ready. This removes the one-time SignalR/JoinPreview
  // handshake from the first held stroke. JoinPreview validates the permit but
  // does not reserve a preview-store entry; only a real PublishPreview does.
  function wantsPublisher(){return shouldPrewarmPreviewPublisher(canDraw()||allowPrewarm(),permitSource()?.role);}
  function publisherNeeded(){return wantsPublisher()&&(!publisher.connected||pubToken!==permitSource().token);}
  function stopPublisher(){
    clearTimeout(publishTimer);publishTimer=undefined;publishDue=Infinity;
    // Invalidate all old completion handlers before closing their socket.
    publishEpoch++;publishPending.clear();
    publisher.disconnect();pubToken=undefined;hasPublished=false;lastPublished=null;lastPublishAt=-Infinity;
  }
  function schedulePublish(interval=ACTIVE_PREVIEW_MS,fromInput=false){
    if(closed||renewal?.draining||publishBusy||publishPending.size>=PREVIEW_PUBLISH_WINDOW||!enabled()||!eventDriven()||(!local&&!hasPublished&&!publisherNeeded()))return;
    const now=performance.now();
    const due=Math.max(publishDueAt(now,publishStart,interval,publishDelay),
      publisherNeeded()?-Infinity:firstDotNotBefore(local,hasPublished));
    const inputReady=fromInput&&!!local&&publisher.connected&&pubToken===permitSource()?.token;
    const action=publishWakeAction(now,due,publishTimer!==undefined?publishDue:Infinity,inputReady);
    if(action==='keep')return;
    clearTimeout(publishTimer);
    if(action==='dispatch'){
      const overdue=Number.isFinite(publishDue)?Math.max(0,now-publishDue):0;
      publishTimer=undefined;publishDue=Infinity;
      trace('scheduler',local.id,null,{ms:overdue,pending:publishPending.size,mode:'input'});
      void publishTick();
      return;
    }
    publishDue=due;
    publishTimer=setTimeout(()=>{
      publishTimer=undefined;publishDue=Infinity;
      trace('scheduler',local?.id??null,null,{ms:Math.max(0,performance.now()-due),pending:publishPending.size,mode:'timer'});
      publishTick();
    },Math.max(0,due-now));
  }
  function wakePublisher(fromInput=false){if(eventDriven()&&!publishBusy)schedulePublish(ACTIVE_PREVIEW_MS,fromInput);}
  function presence(p){
    const next=JSON.stringify(p);if(next!==lastPresence){lastPresence=next;onPresence(p);}
  }
  function clearRemote(){if(raf){cancelAnimationFrame(raf);raf=undefined;}remote=[];decoded.clear();paths.clear();group=null;presence(null);overlay.replaceChildren();}
  // A socket/permit renewal is not the end of a physical pointer gesture.
  // Keep the bounded local geometry while no preview can be sent. A new
  // exchange still requires the same checked permit and ordinary server auth.
  function dismissSpare(spare){
    if(standby!==spare)return;
    if(closed){standby=undefined;dismissing=undefined;spare.close();return;}
    if(dismissing===spare)return;
    dismissing=spare;spare.disconnect();
    if(!spare.retiring){standby=undefined;dismissing=undefined;spare.close();return;}
    spare.retired().then(()=>{if(standby===spare){standby=undefined;dismissing=undefined;spare.close();}});
  }
  function sameScope(scope){
    const now=permitSource();return now?.token===scope.token&&now?.role===scope.role&&
      now?.workspace===scope.workspace&&now?.board===scope.board;
  }
  function resetReceiver(){
    if(standby)dismissSpare(standby);
    slowReadEpisode=false;boundToken=undefined;cursor=-1;net.disconnect();clearRemote();
  }
  const receiveSoftMs=1500,receiveHardMs=5000;
  async function readProjection(scope,generation){
    const original=net,start=performance.now();
    const current=()=>!closed&&generation===serial&&enabled()&&sameScope(scope)&&net===original;
    let timer,candidate,settled=false;
    const slow=!slowReadEpisode&&!standby&&new Promise((resolve,reject)=>{
      timer=setTimeout(()=>{
        if(settled||renewal||!current())return;
        slowReadEpisode=true;candidate=standby=receiver();
        candidate.connect(scope).then(()=>{
          if(!settled&&current()&&standby===candidate){
            if(candidate.previewWaitVersion!==1)reject(new Error('Preview capability changed'));
            else resolve({replacement:candidate});
          }
        },error=>{
          // Refused, expired, identity-mismatched or malformed joins must
          // fail closed; an interrupted spare cannot invalidate a live read.
          if(!settled&&current()&&!(error instanceof SignalRTransportInterrupted))reject(error);
        });
      },receiveSoftMs);
    });
    try{
      const primary=original.request('preview:wait',{after:cursor},receiveHardMs).then(response=>({response}));
      const winner=slow?await Promise.race([primary,slow]):await primary;
      if(!current())throw new Error('Preview scope changed');
      if(!winner.replacement){
        if(performance.now()-start<receiveSoftMs)slowReadEpisode=false;
        return winner.response;
      }
      // Ownership changes synchronously before closing the old socket. Its
      // late callback cannot clear the new lane or publish an old projection.
      if(!await original.retire(receiveSoftMs)||!current())
        throw new SignalRTransportInterrupted('Previous preview socket did not retire');
      net=winner.replacement;standby=undefined;candidate=undefined;cursor=-1;
      return await net.request('preview:wait',{after:-1},receiveHardMs);
    }finally{
      settled=true;clearTimeout(timer);
      if(candidate)dismissSpare(candidate);
    }
  }
  // Only retain an intact, authenticated pair (reader only for a viewer).
  // Do not open old-scope replacements during the transition.
  function beginRenewal(next){
    const scope=ownerPermit();
    if(closed||renewal||!enabled()||!eventDriven()||!net.connected||standby||
      boundToken!==scope.token||scope.token===next.token||
      (scope.role!=='viewer'&&(!publisher.connected||pubToken!==scope.token)))return;
    const until=scope.expiresAt*1000;
    if(!Number.isSafeInteger(until)||until<=Date.now())return;
    const handoff=renewal={scope,until,draining:false};
    handoff.timer=setTimeout(()=>{if(renewal===handoff)reset();},until-Date.now());
    return joined=>{
      if(renewal!==handoff)return;
      // Do not block durable replay or wait for pointerup. Once authenticated,
      // stop queuing new frames, drain the bounded FIFO, then rejoin cold.
      if(!joined||!enabled()||!publishPending.size){reset();return;}
      handoff.draining=true;
    };
  }
  // Outside a renewal an ordinary receive interruption only replaces the
  // receiver. During renewal any loss invalidates the entire old binding.
  function reset(){
    if(renewal){clearTimeout(renewal.timer);renewal=undefined;}
    serial++;scopeToken=undefined;waitCapable=false;resetReceiver();stopPublisher();publishDelay=ACTIVE_PREVIEW_MS;
  }
  function sample(event){
    if(!local||event.pointerId!==local.pointerId)return;
    const point=scenePoint(api.getAppState(),event);
    if(point){
      // Keep real viewport coordinates for native finalization after cancel.
      local.lastInput={clientX:event.clientX,clientY:event.clientY,pointerId:event.pointerId,pointerType:event.pointerType,isPrimary:event.isPrimary,pressure:event.pressure};
      const last=local.points.at(-1);
      appendPreviewPoint(local.points,...point);
      if(last!==local.points.at(-1)){local.revision++;local.sampleAt=performance.now();trace('sample',local.id,null,{revision:local.revision});return true;}
    }
    return false;
  }
  function begin(tool,_,raw){
    const event=raw.nativeEvent??raw;
    if(closed||!canDraw()||permitSource().role==='viewer'||tool.type!=='freedraw'||event.button!==0||event.isPrimary===false)return;
    const app=api.getAppState(),color=app.currentItemStrokeColor,width=app.currentItemStrokeWidth,opacity=app.currentItemOpacity;
    if(!colorPattern.test(color)||!Number.isFinite(width)||width<.5||width>16||!Number.isFinite(opacity)||opacity<0||opacity>100)return;
    local={id:crypto.randomUUID(),sequence:0,revision:0,beganAt:performance.now(),encoded:null,pointerId:event.pointerId,points:[],color,width,opacity};
    trace('strokeStart',local.id,null,{publisherReady:publisher.connected&&pubToken===permitSource().token});
    rememberOwn(local.id);sample(event);
    if(eventDriven())wakePublisher();
    else if(!busy&&delay<=IDLE_PREVIEW_MS)schedule(ACTIVE_PREVIEW_MS);
  }
  function end(raw){
    const event=raw?.nativeEvent??raw;
    if(!event||event.pointerId===local?.pointerId){
      local=null;
      if(eventDriven())wakePublisher();
      else if(!busy&&delay<=IDLE_PREVIEW_MS)schedule(ACTIVE_PREVIEW_MS);
    }
  }
  const offDown=api.onPointerDown(begin),offUp=api.onPointerUp((_,__,event)=>end(event));
  const move=e=>{
    if(!local)return;
    let changed=false;
    // Snapshot the latest geometry once after the complete input batch;
    // duplicate/stationary samples do not wake the publisher.
    for(const event of e.getCoalescedEvents?.()??[e])if(sample(event))changed=true;
    if(sample(e))changed=true;
    if(changed)wakePublisher(true);
  };
  // Excalidraw 0.18.1 handles canvas pointercancel by removing its pointer
  // from the gesture map, but finalizes a freehand element in the window
  // pointerup handler (including history and native listener cleanup).
  // Finish only the tracked primary freehand gesture after native cancel
  // handling. Dispatch to window, not the canvas (no click/link side effects).
  // Preserve the observed stroke; never use potentially zero cancel coords.
  const cancel=event=>{
    const stroke=local;
    if(!stroke||event.pointerId!==stroke.pointerId)return;
    const input=stroke.lastInput;
    queueMicrotask(()=>{
      if(closed||local!==stroke)return;
      if(canDraw()&&input&&api.getAppState().newElement?.type==='freedraw'){
        window.dispatchEvent(new PointerEvent('pointerup',{...input,button:0,buttons:0,bubbles:false,cancelable:false}));
      }
      // If the native editor already ended the gesture, or permission was
      // lost, just clear preview. Never finalize a different gesture.
      if(local===stroke)end(event);
    });
  };
  const blur=()=>end();
  window.addEventListener('pointermove',move,{passive:true,capture:true});
  window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',blur);
  function paint(){
    if(raf||(!remote.length&&!paths.size))return;
    const queuedAt=performance.now();
    raf=requestAnimationFrame(()=>{
      const paintStart=performance.now();
      raf=undefined;if(closed)return;
      if(!enabled()){clearRemote();return;}
      const app=api.getAppState(),z=app.zoom?.value;
      if(!Number.isFinite(z)||z<=0){overlay.replaceChildren();paths.clear();group=null;return;}
      const actual=new Set(api.getSceneElementsIncludingDeleted().map(e=>e.id));
      if(!group){
        group=document.createElementNS('http://www.w3.org/2000/svg','g');
        overlay.replaceChildren(group);
      }
      const transform='translate('+((app.offsetLeft??0)+app.scrollX*z)+' '+((app.offsetTop??0)+app.scrollY*z)+') scale('+z+')';
      if(group.getAttribute('transform')!==transform)group.setAttribute('transform',transform);
      const live=new Set();
      for(const row of remote){
        if(row.elementId&&actual.has(row.elementId))continue;
        live.add(row.id);
        let entry=paths.get(row.id);
        if(!entry){
          const path=document.createElementNS('http://www.w3.org/2000/svg','path');
          path.setAttribute('fill','none');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
          entry={path,sequence:0};paths.set(row.id,entry);group.append(path);
        }
        // Stable DOM nodes and unchanged attributes avoid needless layout and
        // flicker on the animation frame. A stale packet cannot replace new ink.
        if(row.sequence<=entry.sequence)continue;
        entry.sequence=row.sequence;
        entry.path.setAttribute('d',previewPath(row.points));
        entry.path.setAttribute('stroke',row.color);
        entry.path.setAttribute('stroke-width',String(row.width*2));
        entry.path.setAttribute('stroke-opacity',String(row.opacity/100));
        trace('dom',row.id.split('/').at(-1),row.sequence,{rafWaitMs:paintStart-queuedAt,domMs:performance.now()-paintStart});
      }
      for(const [id,entry] of paths)if(!live.has(id)){entry.path.remove();paths.delete(id);}

    });
  }
  const offScroll=api.onScrollChange(()=>{if(remote.length)paint();});
  const offChange=api.onChange(()=>{if(remote.length)paint();if(eventDriven()&&publisherNeeded())wakePublisher();});
  const resize=()=>{if(remote.length)paint();};window.addEventListener('resize',resize);
  function aad(scope,id,sequence){return encoder.encode('tas-board-preview:v1:'+scope.workspace+':'+scope.board+':'+id+':'+sequence);}
  async function encode(scope){
    const stroke=local;if(!stroke?.points.length)return null;
    const app=api.getAppState(),elementId=app.newElement?.type==='freedraw'&&idPattern.test(app.newElement.id)?app.newElement.id:null;
    const revision=stroke.revision,encodeStart=performance.now(),sampleAt=stroke.sampleAt;
    if(stroke.encoded?.revision===revision&&stroke.encoded.elementId===elementId)return stroke.encoded.frame;
    const payload={points:stroke.points.map(p=>[...p]),color:stroke.color,width:stroke.width,opacity:stroke.opacity,elementId};
    const sequence=++stroke.sequence,iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(scope,stroke.id,sequence)},await key,encoder.encode(JSON.stringify(payload)));
    if(local!==stroke||data.byteLength>MAX_BYTES)return null;
    const frame={strokeId:stroke.id,sequence,iv,ciphertext:new Uint8Array(data)};
    stroke.encoded={revision,elementId,frame};
    trace('encode',stroke.id,sequence,{ms:performance.now()-encodeStart,sampleToEncodeMs:Number.isFinite(sampleAt)?encodeStart-sampleAt:null});
    return frame;
  }
  async function decode(scope,frame){
    if(!uuid.test(frame?.sourceId)||!uuid.test(frame?.strokeId)||!Number.isSafeInteger(frame.sequence)||frame.sequence<1||frame.sequence>1e9||
      typeof frame.ciphertext!=='string'||frame.ciphertext.length>10924||typeof frame.iv!=='string'||frame.iv.length!==16)return null;
    try{
      const decodeStart=performance.now();
      const data=from64(frame.ciphertext),iv=from64(frame.iv);
      if(data.length<16||data.length>MAX_BYTES||iv.length!==12)return null;
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(scope,frame.strokeId,frame.sequence)},await key,data);
      const value=JSON.parse(decoder.decode(plain));
      trace('decode',frame.strokeId,frame.sequence,{ms:performance.now()-decodeStart});
      return validPreview(value)?{...value,id:frame.sourceId+'/'+frame.strokeId,sequence:frame.sequence}:null;
    }catch{return null;}
  }
  function publishInterval(){
    return local&&local.encoded?.revision===local.revision&&local.encoded.frame===lastPublished?400:ACTIVE_PREVIEW_MS;
  }
  function failPublisher(){
    if(renewal){reset();return;}
    stopPublisher();publishStart=performance.now();
    publishDelay=Math.min(2000,Math.max(500,publishDelay*2));
  }
  // Serialize encoding and dispatch, but not the round trip. The server
  // still processes invocations in order on this connection and checks each
  // operation. A full window pauses dispatch; the next slot uses current
  // geometry rather than a backlog of sampled pointer events.
  async function publishTick(){
    if(closed||renewal?.draining||publishBusy||publishPending.size>=PREVIEW_PUBLISH_WINDOW||!enabled()||!eventDriven())return;
    if(!canDraw())local=null;
    if(!local&&!hasPublished&&!publisherNeeded())return;
    publishBusy=true;
    const generation=serial;
    let epoch=publishEpoch;
    try{
      const scope=permitSource();
      if(!publisher.connected||pubToken!==scope.token){
        if(renewal){reset();return;}
        const connectStarted=performance.now();
        stopPublisher();epoch=publishEpoch;
        if(!local&&!wantsPublisher())return;
        const prewarming=!local;
        await publisher.connect(scope);
        if(closed||generation!==serial||epoch!==publishEpoch||!enabled()||!eventDriven()){
          if(epoch===publishEpoch)publisher.disconnect();
          return;
        }
        if(publisher.previewWaitVersion!==1)throw new Error('Unsupported preview publish capability');
        pubToken=scope.token;
        trace('publisherConnect',local?.id??null,null,{ms:performance.now()-connectStarted,prewarming});
      }
      // An old queued wake or an asynchronous publisher connect may now see a
      // different gesture. Re-evaluate the *current* stroke before encoding.
      if(performance.now()<firstDotNotBefore(local,hasPublished))return;
      const update=await encode(scope);
      if(closed||renewal?.draining||generation!==serial||epoch!==publishEpoch||!enabled()||!eventDriven()||pubToken!==permitSource().token)return;
      if(!update&&!hasPublished)return;
      // Keep the existing stationary lease refresh and active send cadence.
      if(update&&update===lastPublished&&performance.now()-lastPublishAt<400)return;
      publishStart=performance.now();
      const ticket={};publishPending.add(ticket);
      trace('dispatch',update?.strokeId??null,update?.sequence??null,{pending:publishPending.size,revision:local?.encoded?.frame===update?local.encoded.revision:null,lease:!!update&&update===lastPublished});
      hasPublished=!!update;lastPublished=update;lastPublishAt=publishStart;
      const settle=failed=>{
        if(!publishPending.delete(ticket)||closed||generation!==serial||epoch!==publishEpoch)return;
        if(renewal?.draining&&!publishPending.size){reset();return;}
        if(failed)failPublisher();
        else publishDelay=ACTIVE_PREVIEW_MS;
        schedulePublish(publishInterval());
      };
      publisher.request('preview:publish',update,BROWSER_PUBLISH_HEAD_DEADLINE_MS).then(
        response=>settle(response.limited===true),
        error=>{
          if(error?.denied&&publishPending.has(ticket)&&!closed&&generation===serial&&epoch===publishEpoch)reset();
          else settle(true);
        }
      );
    }catch(error){
      if(!closed&&generation===serial&&epoch===publishEpoch){if(error?.denied)reset();else failPublisher();}
    }finally{
      publishBusy=false;
      if(!closed)schedulePublish(publishInterval());
    }
  }
  async function tick(){
    if(closed||busy)return;
    busy=true;lastStart=performance.now();
    let generation=serial;
    try{
      if(!canDraw())local=null;
      if(!enabled()){if(scopeToken||boundToken||remote.length||net.connected||publisher.connected)reset();return;}
      const scope=permitSource();
      if(scopeToken!==scope.token){reset();generation=serial;scopeToken=scope.token;}
      if(!net.connected||boundToken!==scope.token){
        if(renewal){reset();return;}
        resetReceiver();
        if(net.retiring&&!await net.retired())return;
        if(closed||generation!==serial||!enabled()||!sameScope(scope))return;
        await net.connect(scope);
        if(closed||generation!==serial||!enabled()||scope.token!==permitSource()?.token){net.disconnect();return;}
        boundToken=scope.token;
        const negotiated=net.previewWaitVersion===1;
        if(waitCapable&&!negotiated)stopPublisher();
        waitCapable=negotiated;
      }
      const eventMode=eventDriven();
      if(eventMode&&(local||publisherNeeded())&&!publishBusy&&publishTimer===undefined)schedulePublish();
      const update=eventMode||scope.role==='viewer'?null:await encode(scope);
      if(closed||generation!==serial||!enabled())return;
      const response=eventMode?await readProjection(scope,generation):await net.request('preview',update,1500);
      if(closed||generation!==serial)return;
      if(!enabled()||!sameScope(scope)){reset();return;}
      if(eventMode)cursor=response.revision;
      if(!Array.isArray(response.previews)||response.previews.length>64)throw new Error('Invalid transient projection');
      const previous=decoded,next=new Map();
      const rows=await Promise.all(response.previews.map(async frame=>{
        if(ownStrokes.has(frame?.strokeId))return null;
        const id=frame?.sourceId+'/'+frame?.strokeId,prior=previous.get(id);
        // Reuse only an identical authenticated envelope, not merely a
        // matching sequence supplied by an untrusted message.
        if(prior&&prior.sequence===frame.sequence&&prior.iv===frame.iv&&prior.ciphertext===frame.ciphertext){next.set(id,prior);return prior.row;}
        const row=await decode(scope,frame);
        if(row&&(!prior||row.sequence>prior.sequence)){next.set(id,{sequence:frame.sequence,iv:frame.iv,ciphertext:frame.ciphertext,row});return row;}
        return null;
      }));
      if(closed||generation!==serial||!enabled())return;
      if(!sameScope(scope)){reset();return;}
      const projection=rows.filter(Boolean);
      const changed=projection.length!==remote.length||projection.some((row,i)=>row!==remote[i]);
      decoded=next;remote=projection;presence(presenceShape(response.participants));if(changed)paint();
      // A long wait is already its own idle throttle. Cap fast wakeups at
      // the same 40ms cadence, even with multiple concurrent publishers.
      delay=eventMode||local||remote.length?ACTIVE_PREVIEW_MS:IDLE_PREVIEW_MS;
    }catch(error){
      if(!closed&&generation===serial){
        if(!renewal&&error instanceof SignalRTransportInterrupted&&eventDriven()&&enabled())resetReceiver();
        else reset();
        delay=Math.min(2000,Math.max(500,delay*2));
      }
    }finally{busy=false;if(!closed)schedule(delay);}
  }
  tick();
  return {
    get drawing(){return !!local&&canDraw();},
    get lanesReady(){const token=permitSource()?.token;return !!token&&net.connected&&publisher.connected&&boundToken===token&&pubToken===token;},
    beginRenewal,get renewing(){return !!renewal;},reset,
    close(){if(closed)return;closed=true;local=null;clearTimeout(timer);if(raf)cancelAnimationFrame(raf);reset();net.close();publisher.close();ownStrokes.clear();offDown();offUp();offScroll();offChange();window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',blur);window.removeEventListener('resize',resize);}
  };
}
