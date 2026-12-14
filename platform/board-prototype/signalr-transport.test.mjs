import test from 'node:test';
import assert from 'node:assert/strict';
import {createSignalRTransport,PREVIEW_PUBLISH_WINDOW,SignalRTransportInterrupted} from './editor/signalr-transport.mjs';
const RS='\u001e';
class FakeSocket {
  static latest;
  static waitVersion=0;
  constructor(url){this.url=url;this.readyState=0;this.sent=[];FakeSocket.latest=this;queueMicrotask(()=>{this.readyState=1;this.onopen?.();});}
  send(raw){
    const value=JSON.parse(raw.slice(0,-1));this.sent.push(value);
    if(value.protocol){queueMicrotask(()=>this.onmessage?.({data:'{}'+RS}));return;}
    if(value.type!==1)return;
    if(value.target==='Join'||value.target==='JoinPreview')this.reply(value,{protocolVersion:1,previewVersion:1,previewWaitVersion:FakeSocket.waitVersion,workspace:'w',board:'b',role:'editor'});
    if(value.target==='ExchangePreview'||value.target==='WaitPreview')this.reply(value,{ok:true,revision:7,previews:[],participants:{teachers:1,students:0,editors:1,viewers:0,limited:false}});
    if(value.target==='PublishPreview'&&!this.holdPublish)this.reply(value,{ok:true,limited:false});
    if(value.target==='GetLegacyFile')this.reply(value,{ok:true,file:{id:'f',data:'AAH/'}});
    if(value.target==='SubmitLegacy')this.reply(value,{ok:true,seq:7,messageId:value.arguments[0].messageId});
    if(value.target==='ReplayLegacy')this.reply(value,{ok:true,checkpoint:null,frames:[],next:value.arguments[0],head:7,more:false});
    if(value.target==='CheckpointLegacy')this.reply(value,{ok:true,accepted:true,base:value.arguments[0].base});
    if(value.target==='PutLegacyFile')this.reply(value,{ok:true,file:{id:value.arguments[0].id}});
  }
  reply(invocation,result){queueMicrotask(()=>this.onmessage?.({data:JSON.stringify({type:6})+RS+JSON.stringify({type:3,invocationId:invocation.invocationId,result})+RS}));}
  close(){this.readyState=3;queueMicrotask(()=>this.onclose?.());}
}
const permit={token:'secret-test-permit',workspace:'w',board:'b',role:'editor'};
const data={messageId:'old-id',ciphertext:new Uint8Array([0,1,255]),iv:new Uint8Array(12),fileIds:['f']};
test('SignalR uses signed Join, binary JSON mapping and unchanged operation identifiers',async t=>{
  const net=createSignalRTransport('http://127.0.0.1:8080',{WebSocketImpl:FakeSocket});t.after(()=>net.close());
  await net.connect(permit);
  const ws=FakeSocket.latest;assert.equal(ws.url,'ws://127.0.0.1:8080/hubs/board-rt01');
  assert.equal(net.connected,true);assert.deepEqual(ws.sent[1].arguments,[permit.token]);
  assert.equal((await net.request('submit',data)).seq,7);
  assert.equal(ws.sent.at(-1).arguments[0].ciphertext,'AAH/');
  assert.equal(ws.sent.at(-1).arguments[0].messageId,'old-id');
  assert.deepEqual((await net.request('file:get',{id:'f'})).file.data,new Uint8Array([0,1,255]));
  await net.request('file:put',{id:'f',data:new Uint8Array([255])});
  assert.equal(ws.sent.at(-1).arguments[0].data,'/w==');
  await net.request('checkpoint',{...data,base:7});
  assert.equal(ws.sent.at(-1).target,'CheckpointLegacy');
  assert.equal((await net.request('replay',{after:7,wait:true})).next,7);
  assert.deepEqual(ws.sent.at(-1).arguments,[7]);
  net.disconnect();assert.equal(net.connected,false);
  await net.connect(permit);
  await net.request('submit',data);
  assert.equal(FakeSocket.latest.sent.at(-1).arguments[0].messageId,'old-id');
});
test('SignalR rejects room mismatch and pending call on disconnect',async t=>{
  const net=createSignalRTransport('https://localhost',{WebSocketImpl:FakeSocket});t.after(()=>net.close());
  await assert.rejects(net.connect({...permit,board:'different'}),/identity mismatch/);
  await net.connect(permit);
  const ws=FakeSocket.latest;ws.send=()=>{};
  const pending=net.request('submit',data);
  ws.close();await assert.rejects(pending,/closed/);
  assert.equal(net.connected,false);
});
test('SignalR timeout closes the connection before retry, preventing overlapping writes',async t=>{
  const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket});t.after(()=>net.close());
  await net.connect(permit);FakeSocket.latest.send=()=>{};
  await assert.rejects(net.request('submit',data,5),error=>error instanceof SignalRTransportInterrupted&&/timed out/.test(error.message));
  assert.equal(net.connected,false);
});

test('hosted SignalR uses direct same-origin WSS endpoint and keeps permit out of URL',async t=>{
  const net=createSignalRTransport('https://boards.example.invalid',{hosted:true,WebSocketImpl:FakeSocket});t.after(()=>net.close());
  await net.connect(permit);
  assert.equal(FakeSocket.latest.url,'wss://boards.example.invalid/board-pilot/hubs/board');
  assert.deepEqual(FakeSocket.latest.sent[1].arguments,[permit.token]);
  assert.throws(()=>createSignalRTransport('http://boards.example.invalid',{hosted:true,WebSocketImpl:FakeSocket}),/HTTPS/);
});

test('transient connection negotiates capability and cannot use durable client operations',async t=>{
  const net=createSignalRTransport('http://127.0.0.1:8080',{WebSocketImpl:FakeSocket,previewOnly:true});t.after(()=>net.close());
  await net.connect(permit);const ws=FakeSocket.latest;
  assert.equal(ws.sent[1].target,'JoinPreview');assert.equal(net.previewVersion,1);
  const stroke={strokeId:'00000000-0000-0000-0000-000000000001',sequence:1,ciphertext:new Uint8Array([0,1,255]),iv:new Uint8Array(12)};
  assert.equal((await net.request('preview',stroke)).participants.editors,1);
  assert.equal(ws.sent.at(-1).target,'ExchangePreview');assert.equal(ws.sent.at(-1).arguments[0].ciphertext,'AAH/');
  await net.request('preview',null);assert.deepEqual(ws.sent.at(-1).arguments,[null]);
  await assert.rejects(net.request('submit',data),/cannot use durable/);
});

test('event-driven preview is negotiated, cursor checked, and binary publisher separated from receiver',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  const options={WebSocketImpl:FakeSocket,previewOnly:true};
  const receiver=createSignalRTransport('http://127.0.0.1:8080',options);
  const publisher=createSignalRTransport('http://127.0.0.1:8080',options);
  t.after(()=>{receiver.close();publisher.close();});
  await receiver.connect(permit);const readSocket=FakeSocket.latest;
  await publisher.connect(permit);const writeSocket=FakeSocket.latest;
  assert.equal(receiver.previewWaitVersion,1);assert.equal(publisher.previewWaitVersion,1);
  assert.notEqual(readSocket,writeSocket);
  const result=await receiver.request('preview:wait',{after:-1});
  assert.equal(result.revision,7);
  assert.equal(readSocket.sent.at(-1).target,'WaitPreview');
  assert.deepEqual(readSocket.sent.at(-1).arguments,[-1]);
  await assert.rejects(receiver.request('preview:wait',{after:-2}),/cursor/);
  const frame={strokeId:'00000000-0000-0000-0000-000000000001',sequence:1,ciphertext:new Uint8Array([0,1,255]),iv:new Uint8Array(12)};
  assert.equal((await publisher.request('preview:publish',frame)).limited,false);
  assert.equal(writeSocket.sent.at(-1).target,'PublishPreview');
  assert.equal(writeSocket.sent.at(-1).arguments[0].ciphertext,'AAH/');
  await publisher.request('preview:publish',null);
  assert.deepEqual(writeSocket.sent.at(-1).arguments,[null]);
  await assert.rejects(receiver.request('replay',{after:0}),/cannot use durable/);
  publisher.disconnect();assert.equal(publisher.previewWaitVersion,0);
  assert.equal(receiver.connected,true);
});
test('old server does not silently accept new preview calls',async t=>{
  const net=createSignalRTransport('http://127.0.0.1:8080',{WebSocketImpl:FakeSocket,previewOnly:true});
  t.after(()=>net.close());
  await net.connect(permit);
  assert.equal(net.previewWaitVersion,0);
  await assert.rejects(net.request('preview:wait',{after:-1}),/Unsupported/);
  await assert.rejects(net.request('preview:publish',null),/Unsupported/);
  assert.equal((await net.request('preview',null)).ok,true);
});

test('only the dedicated publisher pipelines a bounded number of ordered requests',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  const options={WebSocketImpl:FakeSocket,previewOnly:true};
  const net=createSignalRTransport('http://127.0.0.1:8080',{...options,previewPublisher:true});
  const receiver=createSignalRTransport('http://127.0.0.1:8080',options);
  t.after(()=>{net.close();receiver.close();});
  await net.connect(permit);const ws=FakeSocket.latest;ws.holdPublish=true;
  const frame={strokeId:'00000000-0000-0000-0000-000000000001',ciphertext:new Uint8Array([0,1,255]),iv:new Uint8Array(12)};
  const calls=Array.from({length:PREVIEW_PUBLISH_WINDOW},(_,i)=>net.request('preview:publish',{...frame,sequence:i+1}));
  const invocations=ws.sent.filter(x=>x.target==='PublishPreview');
  assert.deepEqual(invocations.map(x=>x.arguments[0].sequence),[1,2,3,4]);
  await assert.rejects(net.request('preview:publish',{...frame,sequence:5}),/already pending/);
  assert.equal(ws.sent.filter(x=>x.target==='PublishPreview').length,PREVIEW_PUBLISH_WINDOW);
  await assert.rejects(net.request('preview:wait',{after:0}),/cannot receive/);
  ws.reply(invocations[0],{ok:true,limited:false});await calls[0];
  const clear=net.request('preview:publish',null);
  const terminal=ws.sent.at(-1);assert.deepEqual(terminal.arguments,[null]);
  for(const item of invocations.slice(1))ws.reply(item,{ok:true,limited:false});
  ws.reply(terminal,{ok:true,limited:false});
  await Promise.all([...calls.slice(1),clear]);
  await receiver.connect(permit);const readWs=FakeSocket.latest;readWs.holdPublish=true;
  const one=receiver.request('preview:publish',{...frame,sequence:1});
  await assert.rejects(receiver.request('preview:publish',{...frame,sequence:2}),/already pending/);
  readWs.reply(readWs.sent.at(-1),{ok:true,limited:false});await one;
});
test('disconnect settles every outstanding transient publication without replay',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket,previewOnly:true,previewPublisher:true});
  t.after(()=>net.close());
  await net.connect(permit);const ws=FakeSocket.latest;ws.holdPublish=true;
  const calls=[net.request('preview:publish',null),net.request('preview:publish',null)];
  const settled=Promise.allSettled(calls);
  net.disconnect();
  assert.ok((await settled).every(x=>x.status==='rejected'));
  await net.connect(permit);assert.equal(FakeSocket.latest.sent.filter(x=>x.target==='PublishPreview').length,0);
});

 test('server denial is not classified as a locally interrupted connection',async t=>{
  const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket});t.after(()=>net.close());
  await net.connect(permit);const ws=FakeSocket.latest;
  ws.send=raw=>{const v=JSON.parse(raw.slice(0,-1));queueMicrotask(()=>ws.onmessage({data:JSON.stringify({type:3,invocationId:v.invocationId,error:'ACCESS_DENIED'})+RS}));};
  await assert.rejects(net.request('replay',{after:0}),e=>e.denied===true&&!(e instanceof SignalRTransportInterrupted));
});

test('ordered publisher work may exceed one total timeout while every head completes in time',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket,previewOnly:true,previewPublisher:true});
  t.after(()=>net.close());
  await net.connect(permit);const ws=FakeSocket.latest;ws.holdPublish=true;
  t.mock.timers.enable({apis:['setTimeout']});
  const calls=Array.from({length:PREVIEW_PUBLISH_WINDOW},(_,i)=>
    net.request('preview:publish',{...data,sequence:i+1},1500));
  const settled=Promise.allSettled(calls);
  const sent=ws.sent.filter(x=>x.target==='PublishPreview');
  assert.equal(sent.length,4);
  for(const [i,ms] of [950,210,1050,900].entries()){
    t.mock.timers.tick(ms);
    assert.ok(net.connected,'steady ordered acknowledgements must not reset a healthy publisher');
    ws.reply(sent[i],{ok:true,limited:false});await calls[i];
  }
  assert.ok((await settled).every(x=>x.status==='fulfilled'));
  assert.equal(FakeSocket.latest,ws);
});

test('a stuck publisher head still times out and late completions cannot affect the new socket',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket,previewOnly:true,previewPublisher:true});
  t.after(()=>net.close());
  await net.connect(permit);const old=FakeSocket.latest;old.holdPublish=true;
  t.mock.timers.enable({apis:['setTimeout']});
  const calls=Array.from({length:4},()=>net.request('preview:publish',null,1500));
  const settled=Promise.allSettled(calls);
  const sent=old.sent.filter(x=>x.target==='PublishPreview');
  t.mock.timers.tick(1000);old.reply(sent[0],{ok:true,limited:false});await calls[0];
  // Completion of a newer call (and the fake socket's Ping) is not head progress.
  t.mock.timers.tick(1499);old.reply(sent[2],{ok:true,limited:false});await calls[2];
  assert.ok(net.connected);
  t.mock.timers.tick(1);
  assert.equal(net.connected,false);
  const results=await settled;
  assert.deepEqual(results.map(x=>x.status),['fulfilled','rejected','fulfilled','rejected']);
  for(const i of [1,3])assert.ok(results[i].reason instanceof SignalRTransportInterrupted);
  await net.connect(permit);const current=FakeSocket.latest;
  old.reply(sent[1],{ok:true,limited:false});await Promise.resolve();
  t.mock.timers.tick(6000);
  assert.ok(net.connected);assert.notEqual(current,old);
  assert.equal(current.sent.filter(x=>x.target==='PublishPreview').length,0);
  assert.equal((await net.request('preview:publish',null,1500)).ok,true);
});

test('denied preview publication rejects the whole publisher window without retry',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket,previewOnly:true,previewPublisher:true});
  t.after(()=>net.close());
  await net.connect(permit);const ws=FakeSocket.latest;ws.holdPublish=true;
  const calls=Array.from({length:4},()=>net.request('preview:publish',null,1500));
  const settled=Promise.allSettled(calls);
  const first=ws.sent.find(x=>x.target==='PublishPreview');
  ws.onmessage({data:JSON.stringify({type:3,invocationId:first.invocationId,error:'ACCESS_DENIED'})+RS});
  const results=await settled;
  assert.ok(results.every(x=>x.status==='rejected'&&x.reason.denied===true&&!(x.reason instanceof SignalRTransportInterrupted)));
  assert.equal(net.connected,false);
  assert.equal(ws.sent.filter(x=>x.target==='PublishPreview').length,4);
});

test('invalid acknowledgement or server error fails closed without advancing a pending publisher head',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  for(const payload of [{result:{}},{error:'SERVER_ERROR'}]){
    const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket,previewOnly:true,previewPublisher:true});
    try{
      await net.connect(permit);const ws=FakeSocket.latest;ws.holdPublish=true;
      const settled=Promise.allSettled([net.request('preview:publish',null),net.request('preview:publish',null)]);
      const first=ws.sent.find(x=>x.target==='PublishPreview');
      ws.onmessage({data:JSON.stringify({type:3,invocationId:first.invocationId,...payload})+RS});
      assert.ok((await settled).every(x=>x.status==='rejected'&&!x.reason.denied));
      assert.equal(net.connected,false);
    }finally{net.close();}
  }
});

test('same four pending publications retain the first local terminal cause, not a later close',async t=>{
  FakeSocket.waitVersion=1;t.after(()=>{FakeSocket.waitVersion=0;});
  for(const [cause,timeout] of [['head-deadline',30],['hub-close',3000],['owner-disconnect',3000]]){
    const events=[];
    const net=createSignalRTransport('http://localhost',{WebSocketImpl:FakeSocket,previewOnly:true,previewPublisher:true,
      onTerminal:e=>{events.push(e);throw Error('observers cannot interfere');}});
    await net.connect(permit);const ws=FakeSocket.latest;ws.holdPublish=true;
    const frame={strokeId:'private-stroke',sequence:1,ciphertext:new Uint8Array(8),iv:new Uint8Array(12)};
    const done=Promise.allSettled(Array.from({length:4},()=>net.request('preview:publish',frame,timeout)));
    if(cause==='hub-close')ws.onmessage({data:JSON.stringify({type:7,error:'PRIVATE_REASON'})+RS});
    if(cause==='owner-disconnect')net.disconnect();
    assert.ok((await done).every(x=>x.status==='rejected'));
    net.close();await Promise.resolve();
    assert.equal(events.length,1);const [row]=events;
    assert.deepEqual({...row,headAgeMs:null},{cause,pending:4,invocation:2,target:'PublishPreview',deadlineMs:timeout,headAgeMs:null});
    assert.ok(Number.isInteger(row.headAgeMs)&&row.headAgeMs>=0);
    if(cause==='head-deadline')assert.ok(row.headAgeMs>=timeout-2);
    assert.doesNotMatch(JSON.stringify(row),/PRIVATE|private-stroke|secret-test-permit/);
  }
});
