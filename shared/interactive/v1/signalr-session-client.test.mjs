import test from 'node:test';
import assert from 'node:assert/strict';
import {createInteractiveSessionClient,createInteractiveSignalRConnection} from './signalr-session-client.mjs';
const id='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',workspace='33333333-3333-4333-8333-333333333333';
function fixture(){
  const streams=new Map(),sent=[],statuses=[];
  let lose=false,changed=false,changedSlot=false,sequence=0,deny=false;
  const client=createInteractiveSessionClient({sessionId:id,getAccessToken:async()=> 'synthetic-only',autoPoll:false,
    newOperationId:()=>`aaaaaaaa-aaaa-4aaa-8aaa-${String(++sequence).padStart(12,'0')}`,
    onStatus:s=>statuses.push(s),connectionFactory:()=>{
      let connected=false;
      return {get connected(){return connected;},open:async()=>{connected=true;},close:()=>{connected=false;},
        invoke:async(method,args)=>{
          if(deny)throw Object.assign(new Error('denied'),{code:'ACCESS_DENIED'});
          if(method==='Join')return {protocolVersion:1,session:{id,mode:'shared',materialId:'pilot',materialVersion:1,participantCount:2,participantSlot:changedSlot?2:1},
            role:'student',workspace,member:changed?workspace:member,expiresAt:Math.floor(Date.now()/1000)+120};
          if(method==='GetCheckpoint'){
            const rows=streams.get(args[0])||[];
            return rows.length<16?null:{revision:16,events:rows.slice(0,16)};
          }
          if(method==='Replay'){
            const [stream,after]=args,events=streams.get(stream)||[],page=events.slice(after,after+32);
            return {head:events.length,next:after+page.length,more:after+page.length<events.length,events:page};
          }
          function apply(input){
            const r=JSON.parse(JSON.stringify(input));sent.push(r);
            const events=streams.get(r.stream)||[];streams.set(r.stream,events);
            const prior=events.find(e=>e.operationId===r.operationId);
            if(prior)return {operationId:r.operationId,revision:prior.revision};
            if(r.target==='reject')throw Object.assign(new Error('invalid'),{code:'INVALID_EVENT'});
            if(r.baseRevision!==events.length)throw Object.assign(new Error('conflict'),{code:'REVISION_CONFLICT'});
            const revision=events.length+1;
            events.push({operationId:r.operationId,revision,actor:member,kind:r.kind,target:r.target,value:r.value});
            if(lose){lose=false;connected=false;throw new Error('lost acknowledgement');}
            return {operationId:r.operationId,revision};
          }
          if(method==='Submit')return apply(args[0]);
          if(method==='SubmitBatch'){
            const acks=[];
            for(const request of args[0])try{acks.push(apply(request));}
            catch(e){if(['REVISION_CONFLICT','INVALID_EVENT'].includes(e.code))return {acks,error:e.code};throw e;}
            return {acks,error:null};
          }
          throw new Error('unexpected '+method);
        }};
    }});
  return {client,streams,sent,statuses,lose:()=>lose=true,change:()=>changed=true,changeSlot:()=>changedSlot=true,deny:()=>deny=true};
}
test('immutable lost-ack retry, ordered catch-up, no duplicate durable effect',async()=>{
  const f=fixture(),seen=[];f.client.subscribe('shared',e=>seen.push(e));await f.client.connect();
  const value={x:1,y:2};f.lose();const ack=f.client.send('shared','object','point-a',value);value.x=99;
  await f.client.flush();assert.equal(f.client.pending,1);assert.equal(f.streams.get('shared').length,1);
  await f.client.flush();assert.equal((await ack).revision,1);
  assert.deepEqual(f.sent[0],f.sent[1]);assert.equal(f.sent[0].value.x,1);
  await f.client.flush();assert.equal(seen.length,1);assert.equal(f.client.pending,0);f.client.leave();
});
test('reconnect refuses changed identity before replay or retry',async()=>{
  const f=fixture();f.client.subscribe('personal',()=>{});await f.client.connect();
  f.lose();const pending=f.client.send('personal','answer','q1','private');const rejected=assert.rejects(pending,{code:'IDENTITY_CHANGED'});
  await f.client.flush();f.change();await f.client.flush();await rejected;
  assert.equal(f.sent.length,1);assert.equal(f.client.pending,0);f.client.leave();
});
test('reconnect refuses a changed participant slot before retry',async()=>{
  const f=fixture();f.client.subscribe('personal',()=>{});await f.client.connect();
  f.lose();const pending=f.client.send('personal','answer','q1','private');
  const rejected=assert.rejects(pending,{code:'IDENTITY_CHANGED'});
  await f.client.flush();f.changeSlot();await f.client.flush();await rejected;
  assert.equal(f.sent.length,1);f.client.leave();
});
test('access revocation blocks queued private changes',async()=>{
  const f=fixture();f.client.subscribe('personal',()=>{});await f.client.connect();f.deny();
  const rejected=assert.rejects(f.client.send('personal','answer','q1','private'),{code:'ACCESS_DENIED'});
  await f.client.flush();await rejected;assert.equal(f.sent.length,0);f.client.leave();
});
test('subscriptions and outbox have hard bounds; disposal rejects outstanding work',async()=>{
  const f=fixture();f.client.subscribe('shared',()=>{});assert.throws(()=>f.client.subscribe('shared',()=>{}),{code:'INVALID_SUBSCRIPTION'});
  await assert.rejects(f.client.send('other','object','a',{}),{code:'INVALID_EVENT'});
  await assert.rejects(f.client.send('shared','object','a',{data:'x'.repeat(17000)}),{code:'INVALID_EVENT'});
  const rejects=[];for(let i=0;i<64;i++)rejects.push(assert.rejects(f.client.send('shared','object','a',{x:i}),{code:'CLOSED'}));
  await assert.rejects(f.client.send('shared','object','a',{}),{code:'OUTBOX_FULL'});f.client.leave();await Promise.all(rejects);
});
test('wire handshake and invocation send only trusted same-origin websocket, never bearer in URL',async()=>{
  let instance;
  class Socket{
    constructor(url){this.url=url;this.readyState=0;this.messages=[];instance=this;queueMicrotask(()=>{this.readyState=1;this.onopen();});}
    send(text){const msg=JSON.parse(text.slice(0,-1));this.messages.push(msg);
      queueMicrotask(()=>this.onmessage({data:JSON.stringify(msg.protocol?{}:{type:3,invocationId:msg.invocationId,result:{ok:true}})+'\u001e'}));}
    close(){this.readyState=3;}
  }
  const wire=createInteractiveSignalRConnection('https://tests.invalid',{WebSocketImpl:Socket});
  await wire.open();assert.equal(instance.url,'wss://tests.invalid/hubs/interactives');
  assert.deepEqual(await wire.invoke('Join',['synthetic-token',id]),{ok:true});
  assert.equal(instance.messages[1].arguments[0],'synthetic-token');
  assert.throws(()=>createInteractiveSignalRConnection('https://tests.invalid/with-path',{WebSocketImpl:Socket}),{code:'INVALID_ORIGIN'});wire.close();
});


test('bounded batch survives partial unknown acknowledgement without duplicated durable effects',async()=>{
 const f=fixture();f.client.subscribe('shared',()=>{});await f.client.connect();
 const pending=[1,2,3].map(x=>f.client.send('shared','object','p'+x,{x}));f.lose();
 await f.client.flush();assert.equal(f.client.pending,3);assert.equal(f.streams.get('shared').length,1);
 await f.client.flush();assert.deepEqual((await Promise.all(pending)).map(x=>x.revision),[1,2,3]);
 assert.equal(f.streams.get('shared').length,3);assert.deepEqual(f.sent[0],f.sent[1]);f.client.leave();
});
test('batch rejection commits prefix, rejects failed operation and retries only never-attempted suffix on fresh revision',async()=>{
 const f=fixture();f.client.subscribe('shared',()=>{});await f.client.connect();
 const first=f.client.send('shared','object','p1',{x:1});
 const failed=f.client.send('shared','object','reject',{x:2});const rejected=assert.rejects(failed,{code:'INVALID_EVENT'});
 const last=f.client.send('shared','object','p3',{x:3});
 await f.client.flush();assert.equal((await first).revision,1);await rejected;assert.equal(f.client.pending,1);
 assert.equal(f.sent.length,2);await f.client.flush();assert.equal((await last).revision,2);
 assert.equal(f.sent[2].baseRevision,1);assert.equal(f.streams.get('shared').length,2);f.client.leave();
});


test('checkpoint restores an exact bounded prefix and then the ordered event tail',async()=>{
 const f=fixture(),seen=[];
 const rows=Array.from({length:20},(_,i)=>({revision:i+1,operationId:'bbbbbbbb-bbbb-4bbb-8bbb-'+String(i+1).padStart(12,'0'),actor:member,kind:'object',target:'p'+i,value:{x:i}}));
 f.streams.set('shared',rows);
 f.client.subscribe('shared',e=>seen.push(e),{checkpoint:true});
 await f.client.connect();assert.deepEqual(seen,rows);await f.client.flush();
 assert.equal(seen.length,20);f.client.leave();
});
