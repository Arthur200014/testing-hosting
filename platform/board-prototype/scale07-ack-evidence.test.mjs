import test from 'node:test';
import assert from 'node:assert/strict';
import {installBrowserAckProbe,createAckLossObserver,lostAckEvidence,exactRetryEvidence} from './scale07-ack-evidence.mjs';
const rs=String.fromCharCode(30),frame=m=>JSON.stringify(m)+rs;
const origin='http://127.0.0.1:18081';
const f={messageId:'synthetic-lost',ciphertext:'dGVzdA==',iv:'AAAAAAAAAAAAAAAA',fileIds:[]};
const submit=(id,payload=f)=>frame({type:1,target:'SubmitLegacy',invocationId:id,arguments:[payload]});
const ack=(id,seq=2,payload=f)=>frame({type:3,invocationId:id,result:{ok:true,messageId:payload.messageId,seq}});

test('synthetic native events separate actual delivery, proxy observation and exact retry',async()=>{
  // Deliberately fake the browser event source; actual trusted-event delivery
  // is separately verified by Chromium before the functional scenario.
  class FixtureSocket{
    constructor(url){this.url=url;this.listeners=[];}
    addEventListener(type,fn){if(type==='message')this.listeners.push(fn);}
    send(data){this.sent=data;}
    receive(data){for(const fn of this.listeners)fn({isTrusted:true,data});}
  }
  globalThis.window={WebSocket:FixtureSocket};
  try{
    installBrowserAckProbe();
    const a=new window.WebSocket('ws://127.0.0.1:18081/hubs/board-rt01'),b=new window.WebSocket('ws://127.0.0.1:18082/hubs/board-rt01');
    const normal={...f,messageId:'baseline'};a.send(submit('0',normal));a.receive(ack('0',1,normal));
    const p=createAckLossObserver(),server={};p.arm();a.send(submit('1'));p.browserMessage(server,a.sent,origin);
    const ping=frame({type:6});const output=p.serverMessage(server,ping+ack('1'));
    assert.equal(output,ping);a.receive(output);
    const w=p.observed(),snapshot=await window.__S07_NATIVE_ACK_PROBE();assert.equal(snapshot.fault,null);
    assert.equal(snapshot.rows[0].completions,1);assert.equal(snapshot.rows[0].ackMessage,snapshot.rows[0].message);
    assert.deepEqual(lostAckEvidence(snapshot.rows,w),{ok:true,evidence:{requests:1,exact:1,browserCompletions:0,serverAcks:1,suppressed:1}});
    const lost={...w,invocation:w.id};b.send(submit('1'));b.receive(ack('1'));
    const after=await window.__S07_NATIVE_ACK_PROBE();assert.equal(after.fault,null);assert.ok(exactRetryEvidence(after.rows,lost));
    const row=snapshot.rows[1];
    for(const [rows,proxy,code] of [
      [[],w,'ACK_LOSS_BROWSER_REQUEST_COUNT'],[[row,row],w,'ACK_LOSS_BROWSER_REQUEST_COUNT'],
      [[{...row,envelope:'wrong'}],w,'ACK_LOSS_ENVELOPE_MISMATCH'],
      [[{...row,invocation:'other'}],w,'ACK_LOSS_ENVELOPE_MISMATCH'],
      [[row],{...w,serverAcks:2},'ACK_LOSS_SERVER_SUPPRESSION_UNPROVEN'],
      [[row],{...w,suppressed:0},'ACK_LOSS_SERVER_SUPPRESSION_UNPROVEN'],
      [[{...row,completions:1,ack:1,seq:2}],w,'ACK_LOSS_BROWSER_DELIVERED']])
      assert.equal(lostAckEvidence(rows,proxy).code,code);
    const changed=after.rows.map(x=>({...x}));changed[2].seq=3;assert.equal(exactRetryEvidence(changed,lost),false);
    assert.equal(p.serverMessage(server,ack('1')),ack('1'));assert.equal(p.observed().serverAcks,2);assert.equal(p.observed().suppressed,1);
  }finally{delete globalThis.window;}
});

for(const order of ['probe-first','route-first'])test('routed editor boundary, '+order,async()=>{
  // Model the pinned Playwright wrapper: capture the native constructor,
  // receive real server data on the inner object, dispatch only forwarded
  // responses as untrusted MessageEvents on the outer application object.
  class NativeFixtureSocket{
    constructor(url){this.url=url;this.listeners=[];}
    addEventListener(type,fn){if(type==='message')this.listeners.push(fn);}
    send(data){this.sent=data;}
    receive(data){for(const fn of this.listeners)fn({isTrusted:true,data});}
  }
  const observer=createAckLossObserver();
  globalThis.window={WebSocket:NativeFixtureSocket};
  function installRoute(){
    const Native=window.WebSocket;
    assert.equal(Native,NativeFixtureSocket,'inner constructor must be untouched');
    window.__pwWebSocketDispatch=()=>{};
    class Mock extends EventTarget{
      constructor(url){super();this.url=url;this._apiConnect();}
      _apiConnect(){this.inner=new Native(this.url);this.inner.addEventListener('message',e=>{
        const out=observer.serverMessage(this.inner,e.data);if(out!==null)this._apiSendToPage(out);
      });}
      _apiSendToPage(data){this.dispatchEvent(new MessageEvent('message',{data}));}
      send(data){observer.browserMessage(this.inner,data,this.url.replace(/^ws:/,'http:').split('/hubs/')[0]);this.inner.send(data);}
    }
    window.WebSocket=class WebSocket extends Mock{};
  }
  try{
    if(order==='probe-first'){
      installBrowserAckProbe({routed:true});
      assert.equal((await window.__S07_NATIVE_ACK_PROBE()).boundary,'pending');
      installRoute();
    }else{installRoute();installBrowserAckProbe({routed:true});}
    const a=new window.WebSocket('ws://127.0.0.1:18081/hubs/board-rt01');
    const b=new window.WebSocket('ws://127.0.0.1:18082/hubs/board-rt01');
    const normal={...f,messageId:'baseline'};
    a.send(submit('0',normal));a.inner.receive(ack('0',1,normal));
    observer.arm();a.send(submit('1'));a.inner.receive(ack('1'));
    const w=observer.observed(),snapshot=await window.__S07_NATIVE_ACK_PROBE();
    assert.equal(snapshot.fault,null);assert.equal(snapshot.boundary,'routed-editor');
    assert.equal(snapshot.rows.length,2,'inner traffic must not create rows');
    assert.equal(snapshot.rows[0].completions,1);assert.equal(snapshot.rows[0].ackMessage,snapshot.rows[0].message);
    assert.deepEqual(lostAckEvidence(snapshot.rows,w),{ok:true,evidence:{requests:1,exact:1,browserCompletions:0,serverAcks:1,suppressed:1}});
    b.send(submit('1'));b.inner.receive(ack('1'));
    const retry=await window.__S07_NATIVE_ACK_PROBE();assert.equal(retry.fault,null);assert.equal(retry.rows.length,3);
    assert.ok(exactRetryEvidence(retry.rows,{...w,invocation:w.id}));
    // Deliberate late forwarding must still invalidate the no-delivery gate.
    a._apiSendToPage(ack('1'));const late=await window.__S07_NATIVE_ACK_PROBE();
    assert.equal(lostAckEvidence(late.rows.slice(0,2),w).code,'ACK_LOSS_BROWSER_DELIVERED');
  }finally{delete globalThis.window;}
});
