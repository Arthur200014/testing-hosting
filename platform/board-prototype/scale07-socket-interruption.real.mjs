// Real browser/native WebSocket regression, only a new loopback echo server.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocketServer} from 'ws';
import {chromium} from '@playwright/test';
import {closeRoomRoutes} from './scale07-socket-interruption.mjs';
let browser,server,context;
try{
  server=new WebSocketServer({host:'127.0.0.1',port:0});
  const peers=new Set(),closed=[];
  server.on('connection',ws=>{peers.add(ws);ws.on('close',code=>{closed.push(code);peers.delete(ws);});});
  await once(server,'listening');
  const url='ws://127.0.0.1:'+server.address().port+'/probe';
  browser=await chromium.launch({headless:true});
  context=await browser.newContext();
  const routes=[],nativeClosed=[];
  await context.routeWebSocket('**/probe',route=>{routes.push({route,server:route.connectToServer()});});
  const page=await context.newPage();
  page.on('websocket',ws=>{assert.equal(ws.url(),url);ws.on('close',()=>nativeClosed.push(true));});
  await page.evaluate(async url=>{
    window.probes=Array.from({length:3},()=>new WebSocket(url));window.probeClosed=[];
    await Promise.all(window.probes.map(ws=>new Promise((res,rej)=>{
      ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});
      ws.addEventListener('close',e=>window.probeClosed.push(e.code));
    })));
  },url);
  assert.equal(routes.length,3);assert.equal(peers.size,3);
  await closeRoomRoutes(routes);
  await page.waitForFunction(()=>window.probeClosed.length===3&&window.probes.every(ws=>ws.readyState===WebSocket.CLOSED),null,{timeout:10000});
  for(let i=0;i<100&&(closed.length!==3||nativeClosed.length!==3);i++)await delay(100);
  assert.deepEqual(closed.sort(),[4001,4001,4001]);
  assert.equal(nativeClosed.length,3);
  assert.deepEqual(await page.evaluate(()=>window.probeClosed.sort()),[4001,4001,4001]);
  console.log('REAL_SOCKET_REGRESSION=PASS browser=3 server=3 native=3');
}finally{
  await context?.close();await browser?.close();
  if(server){for(const peer of server.clients)peer.terminate();await new Promise(res=>server.close(res));}
}
