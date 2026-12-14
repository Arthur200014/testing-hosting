// A narrow adapter for ASP.NET Core SignalR JSON Hub Protocol over WebSocket.
// No second server/bridge; the existing scene client owns retry, permit renewal,
// encryption and durable replay. The RT-02 endpoint is test-only.
import {readRoomRoute,requireStableRoute,requireJoinRoute} from './room-route.mjs';
const separator = '\u001e';
// Only the dedicated transient publisher may have a small window of
// outstanding ordered invocations. Durable and receive lanes stay single-flight.
export const PREVIEW_PUBLISH_WINDOW=4;
// Only locally detected transport loss is recoverable independently. Server
// denial and malformed/identity-mismatched replies are never this type.
export class SignalRTransportInterrupted extends Error {}
const encode = value => {
  const b = value instanceof Uint8Array ? value : new Uint8Array(value);
  let s = '';
  for (let i=0;i<b.length;i+=8192) s+=String.fromCharCode(...b.subarray(i,i+8192));
  return btoa(s);
};
const decode = value => Uint8Array.from(atob(value), x=>x.charCodeAt(0));
const denied = message => {
  const e = new Error(message || 'SignalR disconnected');
  if (/(^|\W)ACCESS_DENIED(\W|$)/.test(e.message)) e.denied=true;
  return e;
};

export function createSignalRTransport(origin, {WebSocketImpl=globalThis.WebSocket,onDisconnect=()=>{},onConnectError=()=>{},onTerminal,hosted=false,previewOnly=false,previewPublisher=false,confirmReceiverClose=false}={}) {
  const target=new URL(origin);
  if (!['http:','https:'].includes(target.protocol) || target.username || target.password ||
      target.pathname!=='/' || target.search || target.hash) throw new Error('Invalid SignalR origin');
  if(hosted && target.protocol!=='https:' && target.origin!=='http://127.0.0.1:18081')throw new Error('Hosted SignalR requires HTTPS');
  const originalOrigin=target.origin;
  let initialRoute,routeBound=false;
  target.protocol=target.protocol==='https:'?'wss:':'ws:';
  target.pathname=hosted?'/board-pilot/hubs/board':'/hubs/board-rt01';
  let active, joined=false, disposed=false, nextId=0, previewVersion=0, previewWaitVersion=0;
  let ping, buffer='', handshake, pending=new Map();
  // A read handoff must not treat a local close request as a closed socket.
  // Keep the fence even after a bounded retire() wait times out. Reconnects
  // cannot open a new lane until native close or explicit owner teardown.
  let fence;
  function watchClose(socket){
    if(!confirmReceiverClose||!socket||socket.readyState===3||fence)return;
    let complete;const promise=new Promise(resolve=>{complete=resolve;});
    const item={promise,finish(ok){
      socket.removeEventListener('close',onClose);
      if(fence===item)fence=undefined;
      complete(ok);
    }};
    const onClose=()=>item.finish(true);
    fence=item;socket.addEventListener('close',onClose,{once:true});
  }
  function send(socket, value) {
    if (socket.readyState!==1) throw new Error('SignalR disconnected');
    socket.send(JSON.stringify(value)+separator);
  }
  function stop(reason, notify=true, cause='owner-disconnect') {
    const socket=active;active=undefined;
    if(!disposed)watchClose(socket);
    // Once per active socket, before rejection handlers or onclose can follow.
    // No errors, payloads, permits, URLs or identities enter the observer.
    if(socket&&onTerminal)try{
      const head=pending.entries().next().value,call=head?.[1];
      onTerminal({cause,pending:pending.size,invocation:head?Number(head[0]):null,target:call?.target??null,
        headAgeMs:call?.armedAt==null?null:Math.max(0,Math.round(performance.now()-call.armedAt)),deadlineMs:call?.timeout??null});
    }catch{/* Observing a close must not affect its handling. */}
    joined=false;previewVersion=0;previewWaitVersion=0;buffer='';
    clearInterval(ping);ping=undefined;
    handshake?.reject(reason);handshake=undefined;
    for (const p of pending.values()){clearTimeout(p.timer);p.reject(reason);}
    pending.clear();
    if(socket && socket.readyState<2) try{socket.close();}catch{}
    if(socket&&notify)onDisconnect(reason);
  }
  // The Hub executes one invocation at a time per connection. Only the
  // dedicated transient publisher pipelines calls. Its successors are already
  // in the socket, but can make no progress until the current head completes.
  // Time the head, not time spent behind it. Pings and out-of-order replies
  // never extend a stuck head; the window also bounds total waiting time.
  function armHeadTimeout(){
    const first=pending.entries().next();
    if(first.done)return;
    const [id,call]=first.value;
    if(call.timer!==null)return;
    const socket=active;
    if(onTerminal)call.armedAt=performance.now();
    call.timer=setTimeout(()=>{
      if(active===socket&&pending.get(id)===call)
        stop(new SignalRTransportInterrupted('SignalR invocation timed out'),true,'head-deadline');
    },call.timeout);
  }
  function invoke(target, args, timeout=3000) {
    const socket=active;
    if(!socket || socket.readyState!==1)return Promise.reject(new Error('SignalR disconnected'));
    const pipeline=joined&&previewOnly&&previewPublisher&&target==='PublishPreview';
    const limit=pipeline?PREVIEW_PUBLISH_WINDOW:1;
    if(pending.size>=limit||pending.size>0&&(!pipeline||[...pending.values()].some(p=>p.target!=='PublishPreview')))
      return Promise.reject(new Error('SignalR invocation already pending'));
    const invocationId=String(++nextId);
    return new Promise((resolve,reject)=>{
      pending.set(invocationId,{resolve,reject,timer:null,target,timeout});
      armHeadTimeout();
      try{send(socket,{type:1,invocationId,target,arguments:args});}
      catch(e){stop(e,true,'send-failed');}
    });
  }
  function receive(socket, text) {
    if(socket!==active)return;
    if(typeof text!=='string')throw new Error('Invalid SignalR JSON frame');
    // Max checkpoint + 8 frame page, encoded as base64. No unbounded buffering.
    buffer+=text;
    if(buffer.length>8*1024*1024)throw new Error('SignalR response too large');
    let index;
    while((index=buffer.indexOf(separator))>=0){
      const raw=buffer.slice(0,index);buffer=buffer.slice(index+1);
      const message=JSON.parse(raw);
      if(handshake){
        const h=handshake;handshake=undefined;clearTimeout(h.timer);
        if(message.error || 'type' in message){h.reject(denied(message.error||'Invalid SignalR handshake'));return;}
        h.resolve();continue;
      }
      if(message.type===6)continue; // server ping
      if(message.type===7){stop(denied(message.error||'SignalR closed'),true,'hub-close');return;}
      if(message.type!==3)throw new Error('Unexpected SignalR message');
      const p=pending.get(message.invocationId);
      if(!p)throw new Error('Unexpected SignalR completion');
      const error=message.error?denied(message.error):null;
      if(previewOnly&&previewPublisher&&p.target==='PublishPreview'&&(error||message.result?.ok!==true)){
        stop(error??new Error('Invalid preview acknowledgement'),true,'publish-rejected');return;
      }
      pending.delete(message.invocationId);clearTimeout(p.timer);
      armHeadTimeout();
      if(error)p.reject(error);
      else p.resolve(message.result);
    }
  }
  async function connect(permit){
    if(disposed)throw new Error('SignalR transport closed');
    stop(new Error('SignalR reconnect'),false,'owner-reconnect');
    if(fence)throw new SignalRTransportInterrupted('Previous receiver is closing');
    const route=routeBound?requireStableRoute(initialRoute,permit):readRoomRoute(permit);
    if(route&&(hosted||route.origin!==originalOrigin)){const e=new Error('Room route mismatch');e.denied=true;throw e;}
    initialRoute=route;routeBound=true;
    const socket=new WebSocketImpl(target.href);
    active=socket;
    try{
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>stop(new SignalRTransportInterrupted('SignalR handshake timed out'),false,'handshake-deadline'),5000);
        handshake={resolve,reject:e=>{clearTimeout(timer);reject(e);},timer};
        socket.onopen=()=>{if(socket===active)try{send(socket,{protocol:'json',version:1});}catch(e){stop(e,true,'send-failed');}};
        socket.onmessage=event=>{if(socket===active)try{receive(socket,event.data);}catch(e){stop(e,true,'protocol-error');}};
        socket.onerror=()=>{if(socket===active)stop(new SignalRTransportInterrupted('SignalR network error'),true,'socket-error');};
        socket.onclose=()=>{if(socket===active)stop(new SignalRTransportInterrupted('SignalR connection closed'),true,'socket-close');};
      });
      const result=await invoke(previewOnly?'JoinPreview':'Join',[permit.token],5000);
      if(socket!==active||result?.protocolVersion!==1||result.workspace!==permit.workspace||
        result.board!==permit.board||result.role!==(permit.role??'editor'))throw new Error('SignalR room identity mismatch');
      requireJoinRoute(route,result);
      previewVersion=result.previewVersion===1?1:0;
      previewWaitVersion=previewVersion===1&&result.previewWaitVersion===1?1:0;
      if(previewOnly&&!previewVersion)throw new Error('Unsupported preview capability');
      joined=true;
      ping=setInterval(()=>{if(socket===active)try{send(socket,{type:6});}catch(e){stop(e,true,'send-failed');}},10000);
    }catch(e){if(socket===active)stop(e,false,'connect-failed');onConnectError(e);throw e;}
  }
  async function request(event,payload,timeout=3000){
    if(!joined)throw new Error('SignalR room not joined');
    let result;
    if(previewOnly){
      if(previewPublisher&&event!=='preview:publish')throw new Error('Publisher connection cannot receive projections');
      if(!['preview','preview:wait','preview:publish'].includes(event))throw new Error('Transient connection cannot use durable operations');
      if(event!=='preview'&&previewWaitVersion!==1)throw new Error('Unsupported event-driven preview capability');
      if(event==='preview:wait'){
        if(!Number.isSafeInteger(payload?.after)||payload.after < -1)throw new Error('Invalid preview cursor');
        result=await invoke('WaitPreview',[payload.after],timeout);
        if(!result||result.ok!==true||!Number.isSafeInteger(result.revision)||result.revision<0)throw new Error('Invalid preview revision');
      }else{
        const update=payload?{...payload,ciphertext:encode(payload.ciphertext),iv:encode(payload.iv)}:null;
        result=await invoke(event==='preview:publish'?'PublishPreview':'ExchangePreview',[update],timeout);
      }
      if(!result||result.ok!==true)throw new Error('Invalid preview acknowledgement');
      return result;
    }
    switch(event){
      case 'submit':
      case 'checkpoint':
        result=await invoke(event==='submit'?'SubmitLegacy':'CheckpointLegacy',
          [{...payload,ciphertext:encode(payload.ciphertext),iv:encode(payload.iv)}],timeout);break;
      case 'replay':
        result=await invoke('ReplayLegacy',[payload.after],timeout);break;
      case 'file:put':
        result=await invoke('PutLegacyFile',[{...payload,data:encode(payload.data)}],timeout);break;
      case 'file:get':
        result=await invoke('GetLegacyFile',[payload.id],timeout);
        if(result?.file?.data)result={...result,file:{...result.file,data:decode(result.file.data)}};
        break;
      default:throw new Error('Unsupported SignalR operation');
    }
    if(!result || result.ok!==true)throw new Error('Invalid SignalR acknowledgement');
    return result;
  }
  return {
    get connected(){return joined && active?.readyState===1;},
    get previewVersion(){return previewVersion;},
    get previewWaitVersion(){return previewWaitVersion;},
    connect,request,
    cancelReplay(){/* replay is a bounded immediate RPC, not a long-poll */},
    get retiring(){return !!fence;},
    retired(){return fence?.promise??Promise.resolve(true);},
    retire(timeout){
      stop(new Error('SignalR receiver retired'),false);
      if(!fence)return Promise.resolve(true);
      const closed=fence.promise;let timer;
      return Promise.race([closed,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeout);})])
        .finally(()=>clearTimeout(timer));
    },
    disconnect(){stop(new Error('SignalR disconnected'),false);},
    close(){disposed=true;stop(new Error('SignalR closed'),false,'owner-close');fence?.finish(false);}
  };
}
