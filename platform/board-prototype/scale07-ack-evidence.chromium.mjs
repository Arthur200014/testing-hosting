// Short measurement-only regression with entirely synthetic messages.
// No Platform API, database, external address, tokens, or real user data.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {WebSocketServer} from 'ws';
import {chromium} from '@playwright/test';
import {installBrowserAckProbe,createAckLossObserver,lostAckEvidence,exactRetryEvidence} from './scale07-ack-evidence.mjs';
const rs=String.fromCharCode(30),origin='http://127.0.0.1:18081';
const servers=[];let browser,proxyFault=false;
async function endpoint(port){
  const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<html></html>');});
  const wss=new WebSocketServer({server,path:'/hubs/board-rt01'});servers.push({server,wss});
  wss.on('connection',ws=>ws.on('message',raw=>{
    try{
      const m=JSON.parse(raw.toString().slice(0,-1)),f=m.arguments[0];
      const seq=f.messageId==='baseline'?1:2;
      ws.send(JSON.stringify({type:3,invocationId:m.invocationId,result:{ok:true,seq,messageId:f.messageId}})+rs);
    }catch{proxyFault=true;}
  }));
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(port,'127.0.0.1',ok);});
}
try{
  await endpoint(18081);await endpoint(18082);
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext(),page=await context.newPage();
  const observer=createAckLossObserver();
  await page.addInitScript(installBrowserAckProbe,{routed:true});
  await context.routeWebSocket('ws://127.0.0.1:18081/hubs/board-rt01',route=>{
    const server=route.connectToServer();
    route.onMessage(message=>{try{observer.browserMessage(server,message,origin);server.send(message);}catch{proxyFault=true;}});
    server.onMessage(message=>{try{const out=observer.serverMessage(server,message);if(out!==null)route.send(out);}catch{proxyFault=true;}});
  });
  await page.goto(origin,{timeout:10000});
  await page.evaluate(async()=>{
    const open=port=>new Promise((resolve,reject)=>{const s=new WebSocket('ws://127.0.0.1:'+port+'/hubs/board-rt01');s.onopen=()=>resolve(s);s.onerror=()=>reject(Error('FIXTURE_SOCKET_FAILED'));});
    window.a=await open(18081);window.b=await open(18082);
    window.sendFixture=(s,id,messageId)=>s.send(JSON.stringify({type:1,target:'SubmitLegacy',invocationId:id,arguments:[{messageId,ciphertext:'dGVzdA==',iv:'AAAAAAAAAAAAAAAA',fileIds:[]}]})+String.fromCharCode(30));
    sendFixture(a,'1','baseline');
  });
  const read=()=>page.evaluate(()=>window.__S07_NATIVE_ACK_PROBE());
  await page.waitForFunction(async()=>{const r=await window.__S07_NATIVE_ACK_PROBE();return r.rows.length===1&&r.rows[0].completions===1;},null,{timeout:5000});
  const baseline=await read();assert.equal(baseline.fault,null);assert.equal(baseline.boundary,'routed-editor');assert.equal(baseline.rows[0].ackMessage,baseline.rows[0].message);assert.equal(baseline.rows[0].seq,1);
  observer.arm();await page.evaluate(()=>sendFixture(a,'2','lost'));
  const deadline=Date.now()+5000;while(!observer.observed()?.ackAt&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
  const withheld=observer.observed();assert.ok(withheld?.ackAt);assert.equal(proxyFault,false);
  const before=await read();assert.equal(before.fault,null);assert.equal(before.boundary,'routed-editor');
  const beforeVerdict=lostAckEvidence(before.rows,withheld);
  console.log('HANDOFF_ACK_METER_OBSERVATION '+JSON.stringify({phase:'beforeClose',boundary:before.boundary,...beforeVerdict.evidence,code:beforeVerdict.code??null}));
  assert.equal(beforeVerdict.ok,true,beforeVerdict.code);
  await page.evaluate(()=>a.close());
  await page.waitForFunction(()=>a.readyState===WebSocket.CLOSED,null,{timeout:5000});
  const closed=await read();assert.equal(closed.fault,null);assert.equal(closed.boundary,'routed-editor');
  const closedVerdict=lostAckEvidence(closed.rows,observer.observed());
  console.log('HANDOFF_ACK_METER_OBSERVATION '+JSON.stringify({phase:'afterClose',boundary:closed.boundary,...closedVerdict.evidence,code:closedVerdict.code??null}));
  assert.equal(closedVerdict.ok,true,closedVerdict.code);
  await page.evaluate(()=>sendFixture(b,'1','lost'));
  await page.waitForFunction(async()=>{const r=await window.__S07_NATIVE_ACK_PROBE();return r.rows.length===3&&r.rows[2].completions===1;},null,{timeout:5000});
  const after=await read();assert.equal(after.fault,null);assert.equal(after.boundary,'routed-editor');assert.equal(proxyFault,false);
  assert.equal(exactRetryEvidence(after.rows,{...withheld,invocation:withheld.id}),true);
  console.log('HANDOFF_ACK_METER_REAL_BROWSER=PASS baseline=1 serverAck=1 suppressed=1 browserAck=0 retryAck=1');
}finally{
  await browser?.close();
  for(const {server,wss} of servers.reverse()){
    for(const client of wss.clients)client.terminate();
    await new Promise(resolve=>wss.close(resolve));
    await new Promise(resolve=>server.close(resolve));
  }
}
