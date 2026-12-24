// TAS interactive SDK, trusted cabinet only. Lesson iframes receive a
// separate capability-limited broker, never a bearer token. No Firebase paths.
const sep='\u001e';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const streamPattern=/^(shared|teacher|personal|student\/[0-9a-f]{32})$/;
const targetPattern=/^[A-Za-z0-9_:.\-]{1,128}$/;
const kinds=new Set(['page','reveal','camera','object','ink','answer','hint','progress']);
const known=['ROOM_ENDED','ACCESS_DENIED','OPERATION_CONFLICT','REVISION_CONFLICT','INVALID_EVENT','INVALID_CURSOR','STREAM_QUOTA','RATE_LIMIT'];
const error=(code,message=code)=>Object.assign(new Error(message),{code});
const size=text=>new TextEncoder().encode(text).length;

export function createInteractiveSignalRConnection(origin,{WebSocketImpl=globalThis.WebSocket}={}){
  const url=new URL(origin);
  if(!['https:','http:'].includes(url.protocol)||url.pathname!=='/'||url.search||url.hash||url.username||url.password||
    url.protocol==='http:'&&url.origin!=='http://127.0.0.1:18081'||
    typeof location!=='undefined'&&url.origin!==location.origin)throw error('INVALID_ORIGIN');
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  url.pathname='/hubs/interactives';
  let socket,handshake,waiting,ping,nextId=0,buffer='',ready=false;
  function stop(reason=error('DISCONNECTED')){
    const current=socket;socket=null;ready=false;buffer='';clearInterval(ping);
    if(handshake){clearTimeout(handshake.timer);handshake.reject(reason);handshake=null;}
    if(waiting){clearTimeout(waiting.timer);waiting.reject(reason);waiting=null;}
    if(current&&current.readyState<2)try{current.close();}catch{}
  }
  function transmit(value){if(socket?.readyState!==1)throw error('DISCONNECTED');socket.send(JSON.stringify(value)+sep);}
  function receive(current,data){
    if(socket!==current)return;
    if(typeof data!=='string')throw error('BAD_WIRE');
    buffer+=data;if(buffer.length>2*1024*1024)throw error('BAD_WIRE');
    let index;
    while((index=buffer.indexOf(sep))!==-1){
      const raw=buffer.slice(0,index);buffer=buffer.slice(index+1);
      const msg=JSON.parse(raw);
      if(handshake){
        const h=handshake;handshake=null;clearTimeout(h.timer);
        if(msg.error||'type' in msg){h.reject(error('BAD_HANDSHAKE'));stop();return;}
        ready=true;h.resolve();continue;
      }
      if(msg.type===6)continue;
      if(msg.type===7){stop(error('DISCONNECTED'));return;}
      if(msg.type!==3||!waiting||msg.invocationId!==waiting.id)throw error('BAD_WIRE');
      const p=waiting;waiting=null;clearTimeout(p.timer);
      if(msg.error){const code=known.find(k=>new RegExp('(^|\\W)'+k+'(\\W|$)').test(msg.error));p.reject(error(code||'SERVER_ERROR'));}
      else p.resolve(msg.result);
    }
  }
  async function open(){
    stop();const current=new WebSocketImpl(url.href);socket=current;
    await new Promise((resolve,reject)=>{
      handshake={resolve,reject,timer:setTimeout(()=>stop(error('HANDSHAKE_TIMEOUT')),5000)};
      current.onopen=()=>{if(current===socket)try{transmit({protocol:'json',version:1});}catch(e){stop(e);}};
      current.onmessage=e=>{if(current===socket)try{receive(current,e.data);}catch{stop(error('BAD_WIRE'));}};
      current.onerror=current.onclose=()=>{if(current===socket)stop(error('DISCONNECTED'));};
    });
    if(socket!==current||!ready)throw error('DISCONNECTED');
    ping=setInterval(()=>{try{transmit({type:6});}catch{stop();}},10000);
  }
  function invoke(target,args){
    if(!ready||socket?.readyState!==1||waiting)return Promise.reject(error('DISCONNECTED'));
    return new Promise((resolve,reject)=>{
      const id=String(++nextId);
      waiting={id,resolve,reject,timer:setTimeout(()=>stop(error('INVOCATION_TIMEOUT')),8000)};
      try{transmit({type:1,invocationId:id,target,arguments:args});}catch(e){stop(e);}
    });
  }
  return {open,invoke,close:stop,get connected(){return ready&&socket?.readyState===1;}};
}

export function createInteractiveSessionClient({origin,sessionId,getAccessToken,
    connectionFactory=()=>createInteractiveSignalRConnection(origin),onStatus=()=>{},autoPoll=true,pollMs=300,
    now=()=>Date.now(),newOperationId=()=>crypto.randomUUID()}={}){
  if(!uuid.test(sessionId||'')||typeof getAccessToken!=='function')throw error('INVALID_SESSION');
  if(!Number.isFinite(pollMs)||pollMs<250)throw error('INVALID_POLL_INTERVAL');
  const subscribers=new Map(),queue=[];
  let connection,joined,closed=false,terminal,started=false,timer,cyclePromise,bytes=0,retry=500;
  const status=(state,code)=>{try{onStatus({state,code,pending:queue.length});}catch{}};
  function schedule(delay=pollMs){if(!autoPoll||!started||closed||terminal||timer)return;
    timer=setTimeout(()=>{timer=null;void flush();},delay);}
  function remove(item,err,ack){const i=queue.indexOf(item);if(i<0)return;queue.splice(i,1);bytes-=item.bytes;
    if(err)item.reject(err);else item.resolve(ack);}
  function fail(e){terminal=e;connection?.close();connection=null;clearTimeout(timer);timer=null;
    for(const item of [...queue])remove(item,e);subscribers.clear();status('blocked',e.code);}
  function identity(response){
    const session=response?.session;
    if(response?.protocolVersion!==1||!session||session.id!==sessionId||
      !uuid.test(response.workspace||'')||!uuid.test(response.member||'')||
      !['teacher','student'].includes(response.role)||!['teacher-led','shared','personal'].includes(session.mode)||
      !Number.isSafeInteger(response.expiresAt)||response.expiresAt*1000<=now()||
      typeof session.materialId!=='string'||!Number.isSafeInteger(session.materialVersion)||
      !Number.isSafeInteger(session.participantCount)||session.participantCount<1||session.participantCount>100||
      !Number.isSafeInteger(session.participantSlot)||
      (response.role==='teacher'?session.participantSlot!==0:session.participantSlot<1||session.participantSlot>session.participantCount))
      throw error('INVALID_JOIN');
    return [response.workspace,response.member,response.role,session.id,session.materialId,session.materialVersion,session.mode,session.classKind,session.classId,session.participantCount,session.participantSlot].join('|');
  }
  async function ensure(){
    if(closed||terminal)throw terminal||error('CLOSED');
    if(connection?.connected&&joined&&joined.expiresAt*1000>now()+15000)return;
    connection?.close();connection=connectionFactory();
    const current=connection;
    const token=await getAccessToken();
    if(closed)throw error('CLOSED');
    if(typeof token!=='string'||!token||token.length>4096)throw error('ACCESS_DENIED');
    await current.open();
    const response=await current.invoke('Join',[token,sessionId]);
    if(closed)throw error('CLOSED');
    const key=identity(response);
    if(joined&&joined.key!==key)throw error('IDENTITY_CHANGED');
    joined={...response,key};
  }
  function deliver(stream,sub,event){
    if(event.revision!==sub.after+1||!uuid.test(event.operationId||'')||!uuid.test(event.actor||'')||
       !kinds.has(event.kind)||!targetPattern.test(event.target||''))throw error('INVALID_REPLAY');
    if(subscribers.get(stream)!==sub)return false;
    try{sub.handler(event);}catch{throw error('SUBSCRIBER_FAILED');}
    sub.after=event.revision;return true;
  }
  async function pull(stream,sub){
    if(sub.checkpoint&&!sub.checkpointRead&&sub.after===0){
      const snapshot=await connection.invoke('GetCheckpoint',[stream]);
      if(snapshot!=null){
        if(!Number.isSafeInteger(snapshot.revision)||snapshot.revision<1||snapshot.revision>512||
           !Array.isArray(snapshot.events)||snapshot.events.length!==snapshot.revision||
           size(JSON.stringify(snapshot.events))>1024*1024)throw error('INVALID_REPLAY');
        for(const event of snapshot.events)if(!deliver(stream,sub,event))return true;
      }
      sub.checkpointRead=true;
    }
    for(let i=0;i<2;i++){
      const cursor=sub.after;
      const page=await connection.invoke('Replay',[stream,cursor]);
      if(!page||!Number.isSafeInteger(page.head)||page.head<cursor||page.head>65536||
        !Array.isArray(page.events)||page.events.length>32||
        page.next!==cursor+page.events.length||page.next>page.head||page.more!==(page.next<page.head)||
        page.more&&page.events.length===0)throw error('INVALID_REPLAY');
      for(const event of page.events)if(!deliver(stream,sub,event))return true;
      if(!page.more)return true;
    }
    return false;
  }
  async function cycle(){
    if(closed||terminal)return;
    let delay=pollMs;
    try{
      await ensure();
      const caught=new Set();
      for(const [stream,sub] of [...subscribers])if(await pull(stream,sub))caught.add(stream);
      const item=queue[0];
      if(item){
        const sub=subscribers.get(item.stream);
        if(!sub)remove(item,error('UNSUBSCRIBED'));
        else if(item.request||caught.has(item.stream)){
          // Freeze each attempted operation. On uncertain commit the same UUID,
          // base revision and value are retried. Only a server-confirmed
          // unattempted suffix may be assigned a new base later.
          const batch=[item],wasFrozen=!!item.request;
          const base=item.request?.baseRevision??sub.after;
          for(let i=1;i<Math.min(queue.length,6);i++){
            const next=queue[i];
            if(next.stream!==item.stream||!!next.request!==wasFrozen||
              wasFrozen&&next.request.baseRevision!==base+i)break;
            batch.push(next);
          }
          batch.forEach((entry,i)=>{entry.request??={protocolVersion:1,operationId:entry.operationId,baseRevision:base+i,
            stream:entry.stream,kind:entry.kind,target:entry.target,value:entry.value};});
          const rejectionCodes=['OPERATION_CONFLICT','REVISION_CONFLICT','INVALID_EVENT','STREAM_QUOTA'];
          const checkAck=(entry,ack)=>{
            if(ack?.operationId!==entry.operationId||ack.revision!==entry.request.baseRevision+1)throw error('INVALID_ACK');
          };
          if(batch.length===1){
            try{
              const ack=await connection.invoke('Submit',[item.request]);checkAck(item,ack);remove(item,null,ack);
            }catch(e){
              if(rejectionCodes.includes(e.code)){remove(item,e);status('conflict',e.code);}else throw e;
            }
          }else{
            const result=await connection.invoke('SubmitBatch',[batch.map(x=>x.request)]);
            const acks=result?.acks,code=result?.error;
            if(!Array.isArray(acks)||acks.length>batch.length||
               (code==null?acks.length!==batch.length:!rejectionCodes.includes(code)||acks.length>=batch.length))
              throw error('INVALID_ACK');
            // Validate the entire reply before removing any queued operations.
            acks.forEach((ack,i)=>checkAck(batch[i],ack));
            acks.forEach((ack,i)=>remove(batch[i],null,ack));
            if(code!=null){
              remove(batch[acks.length],error(code));status('conflict',code);
              for(const entry of batch.slice(acks.length+1))delete entry.request;
            }
          }
        }
      }
      retry=500;status(queue.length?'pending':caught.size!==subscribers.size?'syncing':'ready');
    }catch(e){
      if(closed)return;
      if(['ROOM_ENDED','ACCESS_DENIED','IDENTITY_CHANGED','INVALID_JOIN','INVALID_REPLAY','INVALID_CURSOR','SUBSCRIBER_FAILED'].includes(e.code))fail(e);
      else {
        connection?.close();connection=null;
        delay=retry;retry=Math.min(5000,retry*2);
        status('offline',e.code||'DISCONNECTED');
      }
    }finally{schedule(delay);}
  }
  function flush(){
    if(!cyclePromise)cyclePromise=cycle().finally(()=>{cyclePromise=null;});
    return cyclePromise;
  }
  async function connect(){started=true;await flush();
    if(terminal)throw terminal;if(closed||!connection?.connected||!joined)throw error('DISCONNECTED');
    return joined.session;}
  function subscribe(stream,handler,{checkpoint=false}={}){
    if(closed||terminal||!streamPattern.test(stream)||typeof handler!=='function'||
      subscribers.has(stream)||subscribers.size>=4)throw error('INVALID_SUBSCRIPTION');
    const sub={after:0,handler,checkpoint,checkpointRead:false};subscribers.set(stream,sub);schedule();
    return ()=>{if(subscribers.get(stream)===sub)subscribers.delete(stream);};
  }
  function send(stream,kind,target,value){
    if(closed||terminal)return Promise.reject(terminal||error('CLOSED'));
    if(!subscribers.has(stream)||!kinds.has(kind)||!targetPattern.test(target||''))return Promise.reject(error('INVALID_EVENT'));
    let text;try{text=JSON.stringify(value);}catch{return Promise.reject(error('INVALID_EVENT'));}
    if(typeof text!=='string'||size(text)>16384)return Promise.reject(error('INVALID_EVENT'));
    const cost=size(text)+256;
    if(queue.length>=64||bytes+cost>262144)return Promise.reject(error('OUTBOX_FULL'));
    const operationId=newOperationId();if(!uuid.test(operationId))return Promise.reject(error('INVALID_EVENT'));
    const promise=new Promise((resolve,reject)=>queue.push({stream,kind,target,value:JSON.parse(text),operationId,bytes:cost,resolve,reject}));
    bytes+=cost;schedule(0);status('pending');return promise;
  }
  function leave(){
    if(closed)return;closed=true;clearTimeout(timer);timer=null;connection?.close();connection=null;
    for(const item of [...queue])remove(item,error('CLOSED'));subscribers.clear();status('closed');
  }
  return {connect,subscribe,send,flush,leave,dispose:leave,get pending(){return queue.length;},
    get connected(){return Boolean(connection?.connected&&joined&&!terminal&&!closed);},
    get memberId(){return joined&&!terminal&&!closed?joined.member:null;}};
}
