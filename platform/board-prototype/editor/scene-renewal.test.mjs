import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {previewBytes} from './transient-preview.mjs';
import {connectScene} from './scene-client.mjs';
import {bindRoomRoute} from './room-route.mjs';
const realTimer=globalThis.setTimeout;

// Real client, SignalR adapter, scheduled renewal, publication and cursor logic.
// A deterministic loopback peer controls only delivery order. No real accounts.
async function fixture(t,{role='editor',patch={},holdIssue=false,planned=false,scene,ink,onDurableScene}={}){
  const origin='http://127.0.0.1:18081',start=1800000000000;
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:start});
  const old={workspace:'w',board:'b',role,token:'first',keyVersion:1,
    sceneKey:Buffer.alloc(32).toString('base64'),expiresAt:start/1000+2};
  if(planned)Object.assign(old,{actor:'actor',membership:'member',
    route:{origin,owner:'a',revision:'a'.repeat(64),generation:1}});
  const next={...old,token:'second',expiresAt:start/1000+120,...patch};
  const moved={...next,token:'moved',route:{origin:'http://127.0.0.1:18082',
    owner:'b',revision:'b'.repeat(64),generation:2,cutoverHead:0}};
  const join={protocolVersion:1,previewVersion:1,previewWaitVersion:1,workspace:'w',board:'b',role};
  const routed=({owner,revision,generation})=>({routeOwner:owner,routeRevision:revision,routeGeneration:generation});
  const movedJoin={...join,...routed(moved.route)};
  if(planned)Object.assign(join,routed(old.route));
  const pauses=[];
  let transferred=false;
  const sockets=[],calls=[];
  let peak=0,invalid=0,issue,down,client;
  const live=()=>sockets.filter(s=>s.readyState===1);
  class Peer extends EventTarget {
    readyState=0;
    constructor(url){super();this.url=url;sockets.push(this);queueMicrotask(()=>{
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
      if(target==='JoinPreview'&&this.token==='moved')return; // manual arrival for each lane
      if(target==='JoinPreview'||target==='Join'&&this.token==='first')reply(join);
      else if(scene&&target==='SubmitLegacy')reply({ok:true,messageId:args[0].messageId,seq:calls.filter(c=>c.target===target).length});
      else if(target==='ReplayLegacy')reply({ok:true,frames:ink?.replay.splice(0)??[],more:false});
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
  if(ink){
    install('requestAnimationFrame',fn=>setTimeout(fn,1));install('cancelAnimationFrame',clearTimeout);
    document.createElementNS=()=>({
      attrs:new Map(),getAttribute(k){return this.attrs.get(k);},setAttribute(k,v){this.attrs.set(k,v);},
      append(path){ink.visible.add(path);},remove(){ink.events.push('detach');ink.visible.delete(this);}
    });
  }
  const api={getFiles:()=>({}),getSceneElementsIncludingDeleted:()=>scene?.elements??[],updateScene:({elements})=>{
      if(ink){scene.elements=elements;ink.events.push('apply');}
    },
    getAppState:()=>({newElement:scene?.current,zoom:{value:1},scrollX:0,scrollY:0,currentItemStrokeColor:'#000000',currentItemStrokeWidth:1,currentItemOpacity:100}),
    onPointerDown:fn=>{down=fn;return ()=>{};},onPointerUp:()=>()=>{},onChange:()=>()=>{},onScrollChange:()=>()=>{}};
  const find=(target,token='first')=>calls.filter(c=>c.target===target&&c.socket.token===token);
  const tick=async ms=>{t.mock.timers.tick(ms);await turn();};
  const pointer=(x=10)=>({pointerId:1,clientX:x,clientY:x,button:0,isPrimary:true});
  const move=x=>window.dispatchEvent(Object.assign(new Event('pointermove'),pointer(x)));
  const renewPermit=async()=>transferred?moved:holdIssue?new Promise(r=>issue=r):next;
  const binding=planned?bindRoomRoute(old,origin,true,renewPermit):{url:origin,renewPermit};
  client=connectScene({...binding,permit:old,sceneKey:old.sceneKey,api,transport:'signalr',
    status:()=>{},onDurableScene,CaptureUpdateAction:{NEVER:0},previewOverlay:{replaceChildren(){ink?.visible.clear();}},
    ...(ink?{getFreeDrawSvgPath:brush=>{ink.brush=brush;return 'M0 0 L1 1 Z';},
      flushInk:apply=>{apply();ink.events.push('flush');}}:{}),
    onRoleInvalidated:()=>invalid++,onHandoffPaused:paused=>pauses.push(paused)});
  await tick(0);assert.ok(client.ready);
  await tick(85);await tick(0);
  assert.equal(find('WaitPreview')[0].args[0],-1);
  assert.equal(live().length,role==='viewer'?2:3);
  const draw=async(token='first')=>{
    down({type:'freedraw'},null,pointer());move(20);await tick(45);
    // WebCrypto executes on native workers, outside the simulated clock.
    for(let i=0;i<200&&!find('PublishPreview',token).length;i++)await new Promise(r=>realTimer(r,5));
    assert.equal(find('PublishPreview',token).length,1);
  };
  const renew=async()=>{await tick(start+1050-Date.now());};
  const main=()=>find('Join','second')[0];
  const finish=async()=>{main().reply(join);await tick(0);await tick(85);await tick(0);};
  return {old,next,find,draw,move,tick,renew,main,finish,live,join,client,
    pauses,movedJoin,transfer:()=>{transferred=true;},
    down,pointer,issue:()=>issue(next),get peak(){return peak},get invalid(){return invalid}};
}
// A planned transfer can overlap renewal while the editor is idle. Exercise the
// actual route binding, scene and transports; model only the peer and timing.
for(const phase of ['issue','join'])test('planned handoff while owner A renewal waits for '+phase,async t=>{
  const f=await fixture(t,{planned:true,holdIssue:phase==='issue'});
  const oldWait=f.find('WaitPreview')[0];
  await f.renew();
  const oldJoin=f.main();
  assert.equal(Boolean(oldJoin),phase==='join');
  assert.equal(f.live().length,3);
  assert.ok(f.live().every(s=>s.url==='ws://127.0.0.1:18081/hubs/board-rt01'));
  const pause=f.client.prepareHandoff();
  await f.tick(0);
  assert.deepEqual(f.pauses,[true]);
  assert.equal(f.live().length,0);
  if(phase==='issue'){f.issue();await f.tick(0);}
  await f.tick(25);
  assert.deepEqual(await pause,{generation:1,after:0,pending:false});
  assert.equal(f.live().length,0);
  f.transfer();
  const resume=f.client.completeHandoff();
  await f.tick(0);await f.tick(0);
  const b=f.find('Join','moved')[0];
  assert.ok(b);
  assert.deepEqual(f.pauses,[true]);
  b.reply(f.movedJoin);
  await f.tick(0);await f.tick(85);await f.tick(0);
  // The reader negotiates event-driven preview before the publisher starts.
  f.find('JoinPreview','moved')[0].reply(f.movedJoin);
  await f.tick(0);await f.tick(200);
  const lanes=f.find('JoinPreview','moved');
  assert.equal(lanes.length,2);
  assert.deepEqual(f.pauses,[true],'one lane must not resume editing');
  lanes[1].reply(f.movedJoin);
  for(let i=0;i<8;i++)await f.tick(50);
  assert.deepEqual(await resume,{generation:2,head:0});
  assert.deepEqual(f.pauses,[true,false]);
  const fresh=f.live();
  assert.equal(fresh.length,3);
  assert.ok(fresh.every(s=>s.url==='ws://127.0.0.1:18082/hubs/board-rt01'&&s.token==='moved'));
  assert.equal(f.find('WaitPreview','moved')[0].args[0],-1);
  const prior=f.find('ReplayLegacy','moved').length;
  assert.ok(prior>0);
  oldJoin?.reply(f.join);
  oldWait.reply({ok:true,revision:37,previews:[]});
  await f.tick(f.old.expiresAt*1000+100-Date.now());
  assert.equal(f.live().length,3);
  assert.ok(fresh.every(s=>f.live().includes(s)));
  assert.ok(f.find('ReplayLegacy','moved').length>prior);
  await f.draw('moved');
  assert.ok(fresh.includes(f.find('PublishPreview','moved')[0].socket));
  assert.equal(f.find('PublishPreview','first').length,0);
  assert.equal(f.find('PublishPreview','second').length,0);
  assert.equal(f.find('ReplayLegacy','second').length,0);
  assert.equal(f.find('JoinPreview','second').length,0);
  assert.equal(f.invalid,0);
  assert.equal(f.peak,3);
});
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

test('full preview window coalesces geometry and picks the next stroke without truncating durable submissions',async t=>{
  const scene={elements:[],current:null};
  const f=await fixture(t,{scene});
  const publications=()=>f.find('PublishPreview'),submits=()=>f.find('SubmitLegacy');
  const begin=(id,x)=>{
    scene.current={id,type:'freedraw',isDeleted:false,version:1,versionNonce:0,points:[[x,x]]};
    scene.elements.push(scene.current);
    f.down({type:'freedraw'},null,f.pointer(x));
  };
  const drag=x=>{
    scene.current.points.push([x,x]);scene.current.version++;
    f.move(x);f.client.changed(scene.elements);
  };
  const release=()=>{
    window.dispatchEvent(Object.assign(new Event('pointerup'),f.pointer()));
    scene.current=null;f.client.changed(scene.elements);
  };
  // Only the real WebCrypto worker runs outside the controlled clock.
  const expectCount=async (read,n)=>{
    for(let i=0;i<200&&read().length<n;i++)await new Promise(r=>realTimer(r,5));
    assert.equal(read().length,n);
  };
  const key=await crypto.subtle.importKey('raw',Buffer.from(f.old.sceneKey,'base64'),'AES-GCM',false,['decrypt']);
  const decode=async ({args:[payload]})=>{
    const {iv,ciphertext,strokeId,sequence}=payload;
    const algorithm={name:'AES-GCM',iv:Buffer.from(iv,'base64')};
    if(strokeId)algorithm.additionalData=new TextEncoder().encode('tas-board-preview:v1:w:b:'+strokeId+':'+sequence);
    const plain=await crypto.subtle.decrypt(algorithm,key,Buffer.from(ciphertext,'base64'));
    return JSON.parse(new TextDecoder().decode(plain));
  };
  const freeSlot=async index=>{
    publications()[index].reply({ok:true});
    await f.tick(0);await f.tick(0); // settle ACK, then deliver scheduled wake
    await expectCount(publications,index+5);
  };
  begin('first',10);
  for(let n=1;n<=4;n++){drag(10+n);await f.tick(45);await expectCount(publications,n);}
  for(let x=15;x<=614;x++)drag(x);
  await f.tick(45);
  assert.equal(publications().length,4);assert.equal(submits().length,0);
  await freeSlot(0);
  const latest=await decode(publications()[4]);
  assert.equal(latest.elementId,'first');assert.ok(latest.points.length<=96);
  assert.deepEqual(latest.points.at(-1),[614,614]);

  // Release and draw again while all four preview slots are still occupied.
  release();begin('second',700);drag(710);await f.tick(45);
  assert.equal(publications().length,5);
  await expectCount(submits,1);
  assert.deepEqual((await decode(submits()[0])).elements,[scene.elements[0]]);
  await freeSlot(1);
  const fresh=await decode(publications()[5]);
  assert.equal(fresh.elementId,'second');assert.deepEqual(fresh.points,[[700,700],[710,710]]);
  release();await f.tick(45);await freeSlot(2);
  assert.equal(publications()[6].args[0],null);
  for(const p of publications().slice(3))p.reply({ok:true});
  await f.tick(0);await f.tick(165);await expectCount(submits,2);
  assert.deepEqual((await decode(submits()[1])).elements,[scene.elements[1]]);
  await f.tick(410);
  assert.equal(publications().length,7);assert.equal(submits().length,2);
});

// Exercise the actual encrypted reader, socket rotation, ordered replay and
// original lease. Browser tests separately sample the visible canvas pixels.
async function inkFixture(t,onDurableScene){
  const ink={visible:new Set(),events:[],replay:[]},scene={elements:[]};
  const f=await fixture(t,{role:'viewer',ink,scene,onDurableScene});
  const key=await crypto.subtle.importKey('raw',Buffer.from(f.old.sceneKey,'base64'),'AES-GCM',false,['encrypt']);
  const sourceId=crypto.randomUUID(),strokeId=crypto.randomUUID();
  const element={type:'freedraw',id:'native',x:10,y:15,simulatePressure:true,version:1,versionNonce:1,
    points:Array.from({length:1400},(_,i)=>[i,i%15])};
  const stroke={points:[[10,15],[11,16]],color:'#1864ab',width:4,opacity:65};
  const envelope=async (bytes,sequence)=>{
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const algorithm={name:'AES-GCM',iv};
    if(sequence)algorithm.additionalData=new TextEncoder().encode('tas-board-preview:v1:w:b:'+strokeId+':'+sequence);
    const data=await crypto.subtle.encrypt(algorithm,key,bytes);
    return {ciphertext:Buffer.from(data).toString('base64'),iv:Buffer.from(iv).toString('base64')};
  };
  const publish=async (token,sequence)=>{
    const frame={sourceId,strokeId,sequence,...await envelope(previewBytes(stroke,element),sequence)};
    f.find('WaitPreview',token).at(-1).reply({ok:true,revision:sequence,previews:[frame]});
    for(let i=0;i<50&&ink.brush?.points.length!==element.points.length;i++){
      await new Promise(r=>realTimer(r,2));await f.tick(1);
    }
    assert.equal(ink.brush.points.length,element.points.length);
    assert.equal(ink.visible.size,1);
  };
  const replay=async isDeleted=>{
    const bytes=new TextEncoder().encode(JSON.stringify({elements:[{...element,isDeleted}]}));
    ink.replay.push({seq:1,...await envelope(bytes)});
    await f.tick(151);
    for(let i=0;i<50&&!ink.events.includes('detach');i++)await new Promise(r=>realTimer(r,2));
  };
  await publish('first',1);
  return {...f,ink,element,publish,replay};
}
test('verified same-scope renewal keeps prefix and opacity until an authenticated new projection',async t=>{
  const f=await inkFixture(t);
  const [path]=f.ink.visible;
  assert.equal(path.getAttribute('opacity'),'0.65');
  assert.equal(path.getAttribute('fill'),'#1864ab');
  assert.equal(path.getAttribute('stroke-width'),'0');
  await f.renew();await f.finish();
  assert.ok(f.ink.visible.has(path));
  f.element.points.push(...Array.from({length:200},(_,i)=>[1400+i,i%15]));await f.publish('second',2);
  assert.ok(f.ink.visible.has(path));assert.deepEqual(f.ink.brush.points,f.element.points);
});
test('rotation without fresh projection cannot extend the prior ink lease',async t=>{
  const f=await inkFixture(t);
  await f.renew();await f.finish();
  assert.equal(f.ink.visible.size,1);
  await f.tick(152);assert.equal(f.ink.visible.size,0);
});
for(const phase of ['denied','closed','drop','mismatch'])test('live ink clears immediately on '+phase,async t=>{
  const f=await inkFixture(t);await f.renew();
  if(phase==='closed')f.client.close();
  if(phase==='drop')f.main().socket.close();
  if(phase==='denied')f.main().reply(undefined,'ACCESS_DENIED');
  if(phase==='mismatch')f.main().reply({...f.join,board:'changed'});
  await f.tick(0);assert.equal(f.ink.visible.size,0);
});
for(const deleted of [false,true])test('projection clear waits only for matching ordered '+(deleted?'deletion':'drawing'),async t=>{
  const f=await inkFixture(t);
  await f.tick(45);
  f.find('WaitPreview').at(-1).reply({ok:true,revision:2,previews:[]});await f.tick(0);await f.tick(2);
  assert.equal(f.ink.visible.size,1);
  f.ink.events.length=0;await f.replay(deleted);
  assert.deepEqual(f.ink.events.slice(0,3),['apply','flush','detach']);
  assert.equal(f.ink.visible.size,0);
});

// The gallery preview is offered only from ordered journal replay. The actual
// live preview transport sees the stroke earlier, but doesn't enter that path.
test('personal raster sees only durable replay, not an ephemeral stroke',async t=>{
  const offers=[];
  const f=await inkFixture(t,(revision,elements)=>offers.push({revision,elements}));
  assert.deepEqual(offers,[]);
  assert.equal(f.client.durablePreviewRevision,0);
  await f.replay(false);
  assert.equal(offers.length,1);
  assert.equal(offers[0].revision,1);
  assert.deepEqual(offers[0].elements.map(x=>x.id),[f.element.id]);
  assert.equal(f.client.durablePreviewRevision,1);
  await f.tick(151);
  assert.equal(offers.length,1,'unchanged durable scene is never offered twice');
});
