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
