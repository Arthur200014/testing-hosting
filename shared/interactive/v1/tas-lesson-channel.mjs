// Child-side adapter. Accept the initial port only from the actual parent and
// configured TAS origin. The sandboxed lesson has no API token.
const origins=new Set(['https://arthur200014-testing-hosting-8c4e.twc1.net','http://127.0.0.1:18081']);
const knownKinds=new Set(['page','reveal','camera','object','ink','answer','progress']);
export function acceptTasLessonChannel({window:win=globalThis.window,timeout=10000,initialEvent=null}={}){
  return new Promise((resolve,reject)=>{
    if(!win||win.parent===win){reject(new Error('TAS parent required'));return;}
    let timer=setTimeout(()=>{win.removeEventListener('message',receive);reject(new Error('TAS channel unavailable'));},timeout);
    function receive(event){
      if(event.source!==win.parent||!origins.has(event.origin)||event.data?.type!=='tas:interactive-channel'||
        event.data.protocolVersion!==1||event.ports?.length!==1)return;
      clearTimeout(timer);win.removeEventListener('message',receive);
      const port=event.ports[0],subscribers=new Map(),pending=new Map(),statusHandlers=new Set();
      let initialized=false,closed=false,info,lastStatus,writeFailure=false;
      function requestId(){
        const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
        const h=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
        return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
      }
      function effectiveStatus(){
        const localWrites=[...pending.values()].filter(x=>x.write).length;
        const remote=lastStatus||{type:'status',state:'syncing',pending:0};
        if(['closed','blocked','offline'].includes(remote.state))return remote;
        if(writeFailure)return {...remote,state:'conflict',pending:Math.max(localWrites,remote.pending||0)};
        if(localWrites)return {...remote,state:'pending',pending:Math.max(localWrites,remote.pending||0)};
        return remote;
      }
      function notifyStatus(){const status=effectiveStatus();for(const cb of statusHandlers)cb(status);}
      const backlog=new Map();let bufferedBytes=0,bufferedCount=0;
      function close(){
        if(closed)return;closed=true;clearTimeout(timer);port.close();
        for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(new Error('TAS channel closed'));}
        pending.clear();subscribers.clear();statusHandlers.clear();backlog.clear();
      }
      timer=setTimeout(()=>{close();reject(new Error('TAS channel initialization timeout'));},timeout);
      port.onmessageerror=()=>{close();reject(new Error('Invalid TAS channel'));};
      port.onmessage=({data})=>{
        if(closed)return;
        if(!initialized){
          if(data?.type!=='init'||data.protocolVersion!==1||!data.session||!Array.isArray(data.capabilities?.streams)){
            close();reject(new Error('Invalid TAS initialization'));return;
          }
          initialized=true;clearTimeout(timer);info=data;
          resolve({
            session:info.session,role:info.role,capabilities:info.capabilities,
            subscribe(stream,callback){
              if(closed||!info.capabilities.streams.includes(stream)||typeof callback!=='function')throw new Error('Unavailable stream');
              let set=subscribers.get(stream);if(!set)subscribers.set(stream,set=new Set());set.add(callback);
              const buffered=backlog.get(stream);if(buffered){backlog.delete(stream);for(const entry of buffered){bufferedBytes-=entry.bytes;bufferedCount--;callback(entry.event);}}
              return ()=>set.delete(callback);
            },
            onStatus(callback){statusHandlers.add(callback);if(lastStatus||pending.size)callback(effectiveStatus());return ()=>statusHandlers.delete(callback);},
            send(stream,kind,target,value){
              if(closed||!knownKinds.has(kind)||!Object.hasOwn(info.capabilities.writable,stream)||
                !info.capabilities.writable[stream].includes(kind)||pending.size>=32)return Promise.reject(new Error('Unavailable operation'));
              // crypto.randomUUID is unavailable in some opaque sandbox contexts.
              const id=requestId();
              return new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>{pending.delete(id);writeFailure=true;notifyStatus();reject(new Error('Confirmation unavailable'));},30000);
                pending.set(id,{resolve,reject,timer,write:true});notifyStatus();
                try{port.postMessage({type:'send',id,stream,kind,target,value});}
                catch(e){clearTimeout(timer);pending.delete(id);writeFailure=true;notifyStatus();reject(e);}
              });
            },
            exportPdf(blob,mode){
              if(closed||!info.capabilities.pdf||!(blob instanceof Blob)||blob.size>32*1024*1024||
                 !['notes','all'].includes(mode)||mode==='all'&&info.role!=='teacher'||pending.size>=32)
                return Promise.reject(new Error('PDF unavailable'));
              const id=requestId();
              return new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>{pending.delete(id);reject(new Error('PDF confirmation unavailable'));},30000);
                pending.set(id,{resolve,reject,timer});
                try{port.postMessage({type:'pdf',id,mode,blob});}
                catch(e){clearTimeout(timer);pending.delete(id);reject(e);}
              });
            },close
          });return;
        }
        if(data?.type==='event'&&info.capabilities.streams.includes(data.stream)){
          const set=subscribers.get(data.stream);
          if(set?.size){for(const callback of set)callback(data.event);}
          else {const bytes=new TextEncoder().encode(JSON.stringify(data.event)).length;if(++bufferedCount>8192||(bufferedBytes+=bytes)>32*1024*1024){close();return;}let list=backlog.get(data.stream);if(!list)backlog.set(data.stream,list=[]);list.push({event:data.event,bytes});}
        }else if(data?.type==='status'){
          lastStatus=data;notifyStatus();
          if(data.state==='blocked'||data.state==='closed')close();
        }else if(data?.type==='result'||data?.type==='pdf-result'){
          const entry=pending.get(data.id);if(!entry)return;
          pending.delete(data.id);clearTimeout(entry.timer);
          if(data.ok)entry.resolve({revision:data.revision});else {
            if(entry.write)writeFailure=true;
            entry.reject(Object.assign(new Error(data.error),{code:data.error}));
          }
          if(entry.write)notifyStatus();
        }
      };
      port.start?.();
    }
    win.addEventListener('message',receive);
    if(initialEvent)receive(initialEvent); // an offline-capable page may capture the one port before lazy imports finish
  });
}


// Shared page-mode contract. The server-assigned ordinal is the only student
// slot; no material may choose a membership, workspace, or arbitrary stream.
export function twoSeatLessonRouting(channel){
 const teacher=channel.role==='teacher',personal=channel.session.mode==='personal';
 if(!['teacher','student'].includes(channel.role)||!['personal','teacher-led','shared'].includes(channel.session.mode)||teacher&&personal)
  throw new Error('Этот режим урока ещё проверяется.');
 const limit=personal?1:channel.session.participantCount,slot=teacher||personal?1:channel.session.participantSlot;
 if(![1,2].includes(limit)||!Number.isInteger(slot)||slot<1||slot>limit)
  throw new Error('Для этого урока выберите одного или двух учеников.');
 return Object.freeze({teacher,personal,limit,slot,member:teacher?'teacher':slot===2?'student-B':'student-A',
  ownStream:teacher?'shared':'personal',navigationStream:personal?'personal':'shared',
  inkStream:teacher||channel.session.mode==='shared'?'shared':'personal',
  streams:personal?['personal']:teacher?['shared',...(channel.capabilities?.streams||[]).filter(x=>/^participant:[12]$/.test(x))]:['shared','personal']});
}
