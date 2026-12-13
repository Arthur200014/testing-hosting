import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {socketRoleProbe,socketRoles} from './scale07-socket-roles.mjs';

const root=fileURLToPath(new URL('./editor',import.meta.url));
const source=await readFile(root+'/signalr-transport.mjs','utf8'),room=await readFile(root+'/room-route.mjs','utf8');
const config={mode:'scale07-disposable',root,write:false,configFile:false};

test('probe is single-use, in-memory only, with the exact transport and routing',()=>{
  for(const override of [{mode:'hosted'},{mode:'production'},{configFile:true},{write:true},{root:'/other'}])
    assert.throws(()=>socketRoleProbe({...config,...override}),/NOT_DISPOSABLE/);
  const probe=socketRoleProbe(config);
  assert.throws(()=>probe(source+' ',room),/NOT_PINNED/);
  assert.throws(()=>probe(source,room),/ALREADY_USED/);
  assert.throws(()=>socketRoleProbe(config)(source,room+' '),/NOT_PINNED/);
});

// No network: the exact transport sees a local Hub double. The two preview
// joins have identical replies; the publisher never sends a stroke.
test('an idle publisher is not a spare receiver; close request is not a close event',async()=>{
  const modules=socketRoleProbe(config)(source,room);
  const route='data:text/javascript;base64,'+Buffer.from(modules['/room-route.mjs']).toString('base64');
  const code=modules['/signalr-transport.mjs'].replace("'./room-route.mjs'",JSON.stringify(route));
  const {createSignalRTransport}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  const api='http://127.0.0.1:18081',permit={token:'synthetic',workspace:'one',board:'two',role:'editor'};
  let reply;
  const sockets=[],clients=[],page={evaluate:fn=>fn()};
  class LocalSocket extends EventTarget{
    constructor(){super();sockets.push(this);this.readyState=1;queueMicrotask(()=>this.onopen());}
    send(data){
      const m=JSON.parse(data.slice(0,-1));
      const result=m.target==='WaitPreview'?reply:
        {protocolVersion:1,workspace:'one',board:'two',role:'editor',previewVersion:1,previewWaitVersion:1};
      const response=m.protocol?{}:{type:3,invocationId:m.invocationId,result};
      queueMicrotask(()=>this.onmessage({data:JSON.stringify(response)+String.fromCharCode(30)}));
    }
    close(){this.readyState=2;}
    finish(){this.readyState=3;this.dispatchEvent(new Event('close'));}
  }
  function make(options){
    const c=createSignalRTransport(api,{WebSocketImpl:LocalSocket,...options});clients.push(c);return c;
  }
  const fixture={url:api,transport:'signalr',metrics:true};
  globalThis.window={__S07_DOCUMENT:true,__BOARD_TEST_CONFIG:fixture};
  globalThis.location={origin:'http://127.0.0.1:8767'};
  try{
    await assert.rejects(make().connect(permit),/PROBE_INVALID/);
    location.origin='http://127.0.0.1:8768';fixture.metrics=false;
    await assert.rejects(make().connect(permit),/PROBE_INVALID/);
    assert.equal(sockets.length,0);fixture.metrics=true;
    const durable=make(),receiver=make({previewOnly:true}),standby=make({previewOnly:true});
    await standby.connect(permit);await durable.connect(permit);await receiver.connect(permit);
    assert.ok(await socketRoles(page,3)===null);
    const publisher=make({previewOnly:true,previewPublisher:true});await publisher.connect(permit);
    assert.ok(await socketRoles(page,4)===null);
    standby.close();assert.ok(await socketRoles(page,4)===null);
    sockets[0].finish();
    for(reply of [{ok:true},{ok:true,revision:-1},{ok:true,revision:1.5},{ok:true,revision:Number.MAX_SAFE_INTEGER+1},{ok:false,revision:0}]){
      await assert.rejects(receiver.request('preview:wait',{after:-1}),/Invalid preview revision/);
      assert.ok(await socketRoles(page,4)===null);
    }
    reply={ok:true,revision:0};await receiver.request('preview:wait',{after:-1});
    const active=await socketRoles(page,4);
    assert.deepEqual(active.map(r=>r.role).sort(),['durable','preview-publish','preview-receive']);
    assert.ok(active.every(row=>Object.keys(row).sort().join(',')==='id,role,state'));
    for(const c of clients)c.close();
    assert.equal(await socketRoles(page,4,active),false);
    for(const ws of sockets.slice(1))ws.finish();
    assert.equal(await socketRoles(page,4,active),true);
  }finally{for(const c of clients)c.close();delete globalThis.window;delete globalThis.location;}
});
