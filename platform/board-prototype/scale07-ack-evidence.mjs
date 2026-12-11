import {createHash} from 'node:crypto';
// Test-only observation at the native browser WebSocket boundary.
// Retain only digests, invocation identity, counts and timestamps.
export function installBrowserAckProbe(){
  const Native=window.WebSocket,states=new WeakMap(),rows=[],tasks=new Set();let serial=0,fault=null;
  const rs=String.fromCharCode(30),digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
  function fail(code){fault??=code;}
  function task(p){const tracked=p.catch(()=>fail('BROWSER_ACK_DIGEST_FAILED'));tasks.add(tracked);void tracked.finally(()=>tasks.delete(tracked));}
  function frames(data,fn){try{if(typeof data!=='string')throw Error();for(const raw of data.split(rs).filter(Boolean))fn(JSON.parse(raw));}catch{fail('BROWSER_ACK_FRAME_INVALID');}}
  class ObservedSocket extends Native{
    constructor(...args){
      super(...args);const u=new URL(this.url);
      if(!['ws://127.0.0.1:18081','ws://127.0.0.1:18082'].includes(u.origin)||u.pathname!=='/hubs/board-rt01')return;
      const s={serial:++serial,origin:u.origin.replace(/^ws:/,'http:'),pending:new Map()};states.set(this,s);
      this.addEventListener('message',event=>{
        if(!event.isTrusted){fail('BROWSER_ACK_UNTRUSTED');return;}
        frames(event.data,m=>{
          if(m.type!==3||!s.pending.has(m.invocationId))return;
          const row=s.pending.get(m.invocationId),v=m.result;
          row.completions++;row.ack=Date.now();row.seq=v?.seq??null;
          if(m.error||v?.ok!==true||typeof v.messageId!=='string'||!Number.isSafeInteger(v.seq)||v.seq<1){fail('BROWSER_ACK_INVALID');return;}
          task(digest(v.messageId).then(h=>{row.ackMessage=h;}));
        });
      });
    }
    send(data){
      const s=states.get(this);if(s)frames(data,m=>{
        if(m.type!==1||m.target!=='SubmitLegacy')return;
        const f=m.arguments?.[0],id=m.invocationId;
        if(typeof id!=='string'||typeof f?.messageId!=='string'||typeof f.ciphertext!=='string'||typeof f.iv!=='string'||s.pending.has(id)||rows.length>=32){fail('BROWSER_SUBMIT_INVALID');return;}
        const row={socket:s.serial,origin:s.origin,invocation:id,sent:Date.now(),message:null,envelope:null,seq:null,ack:null,ackMessage:null,completions:0};
        rows.push(row);s.pending.set(id,row);
        task(Promise.all([digest(f.messageId),digest(JSON.stringify([f.messageId,f.ciphertext,f.iv,f.fileIds??[]]))]).then(([message,envelope])=>{row.message=message;row.envelope=envelope;}));
      });
      return super.send(data);
    }
  }
  window.WebSocket=ObservedSocket;
  Object.defineProperty(window,'__S07_NATIVE_ACK_PROBE',{value:async()=>{while(tasks.size)await Promise.all([...tasks]);return {fault,rows:rows.map(r=>({...r}))};}});
}

// The route observer sees the real server completion before deciding whether
// to forward it. It is not a browser receipt observer.
export function createAckLossObserver(){
  const rs=String.fromCharCode(30),hash=x=>createHash('sha256').update(x).digest('hex');
  let armed=false,record=null,peer=null;
  const check=(ok,code)=>{if(!ok)throw Error(code);};
  return {
    arm(){check(!armed&&!record,'ACK_LOSS_SCOPE_INVALID');armed=true;},
    browserMessage(server,message,origin){
      if(!armed||typeof message!=='string')return;
      for(const raw of message.split(rs).filter(Boolean)){
        const m=JSON.parse(raw);if(m.type!==1||m.target!=='SubmitLegacy')continue;
        const f=m.arguments?.[0];check(typeof m.invocationId==='string'&&typeof f?.messageId==='string'&&typeof f.ciphertext==='string'&&typeof f.iv==='string','ACK_LOSS_PROXY_REQUEST_INVALID');
        armed=false;peer=server;record={id:m.invocationId,origin,message:hash(f.messageId),envelope:hash(JSON.stringify([f.messageId,f.ciphertext,f.iv,f.fileIds??[]])),seq:null,ackAt:null,serverAcks:0,suppressed:0};break;
      }
    },
    serverMessage(server,message){
      if(!record||peer!==server||typeof message!=='string')return message;
      const keep=[];let dropped=false;
      for(const raw of message.split(rs).filter(Boolean)){
        const m=JSON.parse(raw);
        if(m.type===3&&m.invocationId===record.id){
          check(!m.error&&m.result?.ok===true&&hash(m.result.messageId)===record.message&&Number.isSafeInteger(m.result.seq)&&m.result.seq>0,'WITHHELD_ACK_INVALID');
          record.serverAcks++;
          if(record.suppressed===0){record.seq=m.result.seq;record.ackAt=Date.now();record.suppressed++;dropped=true;continue;}
        }
        keep.push(raw);
      }
      return dropped?(keep.length?keep.join(rs)+rs:null):message;
    },
    observed(){return record?{...record}:null;}
  };
}

export function lostAckEvidence(rows,w){
  const matching=rows.filter(x=>x.message===w.message);
  const count=matching.length,exact=matching.filter(x=>x.envelope===w.envelope&&x.invocation===w.id&&x.origin===w.origin);
  const delivered=matching.reduce((n,x)=>n+x.completions,0);
  const evidence={requests:count,exact:exact.length,browserCompletions:delivered,serverAcks:w.serverAcks,suppressed:w.suppressed};
  const fail=code=>({ok:false,code,evidence});
  if(count!==1)return fail('ACK_LOSS_BROWSER_REQUEST_COUNT');
  if(exact.length!==1)return fail('ACK_LOSS_ENVELOPE_MISMATCH');
  if(w.serverAcks!==1||w.suppressed!==1||!Number.isSafeInteger(w.seq)||w.seq<1)return fail('ACK_LOSS_SERVER_SUPPRESSION_UNPROVEN');
  if(delivered!==0||matching[0].ack!==null||matching[0].seq!==null)return fail('ACK_LOSS_BROWSER_DELIVERED');
  return {ok:true,evidence};
}
export function exactRetryEvidence(rows,lost){
  const matching=rows.filter(x=>x.message===lost.message);
  if(matching.length!==2)return false;
  const [a,b]=matching;
  return a.origin==='http://127.0.0.1:18081'&&b.origin==='http://127.0.0.1:18082'&&a.socket!==b.socket&&a.envelope===lost.envelope&&a.invocation===lost.invocation&&a.completions===0&&a.ack===null&&a.seq===null&&b.envelope===lost.envelope&&b.completions===1&&b.ack!==null&&b.ackMessage===lost.message&&b.seq===lost.seq;
}
