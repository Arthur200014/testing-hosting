import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {connectScene} from './scene-client.mjs';
const realTimer=globalThis.setTimeout;

// Real client, SignalR adapter, scheduled renewal, publication and cursor logic.
// A deterministic loopback peer controls only delivery order. No real accounts.
async function fixture(t,{role='editor',patch={},holdIssue=false}={}){
  const origin='http://127.0.0.1:18081',start=1800000000000;
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:start});
  const old={workspace:'w',board:'b',role,token:'first',keyVersion:1,
    sceneKey:Buffer.alloc(32).toString('base64'),expiresAt:start/1000+2};
  const next={...old,token:'second',expiresAt:start/1000+120,...patch};
  const join={protocolVersion:1,previewVersion:1,previewWaitVersion:1,workspace:'w',board:'b',role};
  const sockets=[],calls=[];
  let peak=0,invalid=0,issue,down,client;
  const live=()=>sockets.filter(s=>s.readyState===1);
  class Peer extends EventTarget {
    readyState=0;
    constructor(){super();sockets.push(this);queueMicrotask(()=>{
      if(this.readyState===3)return;
      this.readyState=1;peak=Math.max(peak,live().length);this.onopen();
    });}
    receive(message){queueMicrotask(()=>this.onmessage({data:JSON.stringify(message)+'\u001e'}));}
    send(raw){
      assert.equal(this.readyState,1);
      const m=JSON.parse(raw.slice(0,-1));
      if(m.protocol)return this.receive({});
      if(m.type===6)return;
      const {target,invocationId,arguments:args}=m;
      if(target==='Join'||target==='JoinPreview'){this.token=args[0];this.lane=target;}
      const reply=(result,error)=>this.receive({type:3,invocationId,result,error});
      calls.push({target,args,reply,socket:this,at:Date.now()});
      if(target==='JoinPreview'||target==='Join'&&this.token==='first')reply(join);
      else if(target==='ReplayLegacy')reply({ok:true,frames:[],more:false});
      else assert.ok(['Join','WaitPreview','PublishPreview'].includes(target));
    }
    close(){if(this.readyState===3)return;this.readyState=3;this.dispatchEvent(new Event('close'));this.onclose?.();}
  }
  t.after(()=>client?.close());
  const install=(name,value)=>{
    const prior=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>prior?Object.defineProperty(globalThis,name,prior):delete globalThis[name]);
  };
  install('window',new EventTarget());install('location',new URL(origin));install('WebSocket',Peer);
  install('document',{querySelector:()=>null});install('performance',{now:()=>Date.now()-start});
  const api={getFiles:()=>({}),getSceneElementsIncludingDeleted:()=>[],updateScene:()=>{},
    getAppState:()=>({zoom:{value:1},scrollX:0,scrollY:0,currentItemStrokeColor:'#000000',currentItemStrokeWidth:1,currentItemOpacity:100}),
    onPointerDown:fn=>{down=fn;return ()=>{};},onPointerUp:()=>()=>{},onChange:()=>()=>{},onScrollChange:()=>()=>{}};
  const find=(target,token='first')=>calls.filter(c=>c.target===target&&c.socket.token===token);
  const tick=async ms=>{t.mock.timers.tick(ms);await turn();};
  const pointer=(x=10)=>({pointerId:1,clientX:x,clientY:x,button:0,isPrimary:true});
  const move=x=>window.dispatchEvent(Object.assign(new Event('pointermove'),pointer(x)));
  client=connectScene({url:origin,permit:old,sceneKey:old.sceneKey,api,transport:'signalr',
    status:()=>{},CaptureUpdateAction:{NEVER:0},previewOverlay:{replaceChildren(){}},
    onRoleInvalidated:()=>invalid++,renewPermit:async()=>holdIssue?new Promise(r=>issue=r):next});
  await tick(0);assert.ok(client.ready);
  await tick(85);await tick(0);
  assert.equal(find('WaitPreview')[0].args[0],-1);
  assert.equal(live().length,role==='viewer'?2:3);
  const draw=async()=>{
    down({type:'freedraw'},null,pointer());move(20);await tick(45);
    // WebCrypto executes on native workers, outside the simulated clock.
    for(let i=0;i<200&&!find('PublishPreview').length;i++)await new Promise(r=>realTimer(r,5));
    assert.equal(find('PublishPreview').length,1);
  };
  const renew=async()=>{await tick(start+1050-Date.now());};
  const main=()=>find('Join','second')[0];
  const finish=async()=>{main().reply(join);await tick(0);await tick(85);await tick(0);};
  return {old,next,find,draw,move,tick,renew,main,finish,live,join,client,
    issue:()=>issue(next),get peak(){return peak},get invalid(){return invalid}};
}
test('delayed scheduled Join keeps the old preview only through its pending FIFO; fresh receiver starts at -1',async t=>{
  const f=await fixture(t);await f.draw();await f.renew();
  assert.ok(f.main());
  const read=f.find('WaitPreview')[0],first=f.find('PublishPreview')[0];
  read.reply({ok:true,revision:37,previews:[]});await f.tick(0);await f.tick(45);
  assert.equal(f.find('WaitPreview').at(-1).args[0],37);
  assert.equal(first.socket.readyState,1);
  await f.finish();
  assert.equal(f.find('JoinPreview','second').length,0);
  assert.equal(f.find('ReplayLegacy','second').length,1,'durable RPC not blocked by the drain');
  const pending=f.find('PublishPreview');f.move(30);await f.tick(80);
  assert.equal(f.find('PublishPreview').length,pending.length,'no new publication after drain starts');
  for(const p of pending)p.reply({ok:true});
  await f.tick(0);await f.tick(85);await f.tick(0);
  assert.equal(first.socket.readyState,3);
  assert.equal(f.find('WaitPreview','second')[0].args[0],-1);
  assert.equal(f.find('JoinPreview','second').length,2);
  assert.equal(f.peak,3);
  read.reply({ok:true,revision:99,previews:[]});await f.tick(0);
  assert.equal(f.live().length,3,'stale callback cannot reset the new binding');
});
for(const phase of ['issue','join','drain'])test('old expiration during '+phase+' cancels the bridge',async t=>{
  const f=await fixture(t,{holdIssue:phase==='issue'});await f.draw();await f.renew();
  if(phase==='drain')await f.finish();
  await f.tick(f.old.expiresAt*1000-Date.now());
  assert.equal(f.live().filter(s=>s.token==='first'&&s.lane==='JoinPreview').length,0);
  const prior=f.find('PublishPreview').length;
  f.move(35);await f.tick(75);
  assert.equal(f.find('PublishPreview').length,prior);
  if(phase==='issue'){f.issue();await f.tick(0);}
  if(phase!=='drain')await f.finish();
  assert.equal(f.find('WaitPreview','second')[0].args[0],-1);
});
test('viewer never gains a publisher during successful renewal',async t=>{
  const f=await fixture(t,{role:'viewer'});await f.renew();await f.finish();
  assert.equal(f.find('JoinPreview','second').length,1);
  assert.equal(f.find('WaitPreview','second')[0].args[0],-1);
  assert.equal(f.peak,2);
});
for(const phase of ['denied','closed','drop','mismatch'])test('a '+phase+' renewal cannot leave old preview lanes alive',async t=>{
  const f=await fixture(t);await f.draw();await f.renew();
  if(phase==='closed')f.client.close();
  if(phase==='drop')f.main().socket.close();
  if(phase==='denied')f.main().reply(undefined,'ACCESS_DENIED');
  if(phase==='mismatch')f.main().reply({...f.join,board:'changed'});
  await f.tick(0);
  assert.equal(f.live().length,0);
  if(phase==='denied')assert.equal(f.invalid,1);
});
test('a late successful Join cannot extend the incoming permission',async t=>{
  const f=await fixture(t,{patch:{expiresAt:1800000002}});
  await f.renew();await f.tick(960);await f.finish();
  assert.equal(f.find('ReplayLegacy','second').length,0);
  assert.equal(f.find('JoinPreview','second').length,0);
  assert.equal(f.live().length,0);
});
test('repeating a credential with a later expiration is not a fresh permit',async t=>{
  const f=await fixture(t,{patch:{token:'first'}});await f.renew();
  assert.equal(f.find('Join').length,1);assert.equal(f.invalid,1);assert.equal(f.live().length,0);
});
for(const patch of [{board:'changed'},{role:'viewer'},{actor:'changed'},{membership:'changed'},{expiresAt:0},{token:''},
  {route:{origin:'http://127.0.0.1:18081',owner:'a',generation:1,revision:'a'.repeat(64)}}])
  test('incompatible '+Object.keys(patch)[0]+' never enters a rotation',async t=>{
    const f=await fixture(t,{patch});await f.renew();
    assert.equal(f.live().length,0);assert.equal(f.invalid,1);assert.equal(f.main(),undefined);
  });
