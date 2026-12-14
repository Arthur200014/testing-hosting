import test from 'node:test';
import assert from 'node:assert/strict';
import {readRoomRoute,selectRoomRoute,requireStableRoute,requirePlannedHandoff,bindRoomRoute} from './editor/room-route.mjs';
import {createSignalRTransport} from './editor/signalr-transport.mjs';
const RS='\u001e',revision='a'.repeat(64),fallback='http://127.0.0.1:8080';
const permit=(owner,board='board-a')=>({token:'synthetic-'+board,workspace:'w',board,role:'editor',route:{owner,revision,origin:'http://127.0.0.1:'+({a:18081,b:18082}[owner])}});
class Socket {
  static opened=[];
  static permits=new Map();
  static change=x=>x;
  constructor(url){this.url=url;this.readyState=0;this.sent=[];Socket.opened.push(this);queueMicrotask(()=>{this.readyState=1;this.onopen?.();});}
  send(raw){const m=JSON.parse(raw.slice(0,-1));this.sent.push(m);if(m.protocol){queueMicrotask(()=>this.onmessage?.({data:'{}'+RS}));return;}
    if(m.type!==1)return;
    const p=Socket.permits.get(m.arguments[0]);
    const result=Socket.change({protocolVersion:1,previewVersion:1,previewWaitVersion:1,workspace:p.workspace,board:p.board,role:p.role,...(p.route?{routeOwner:p.route.owner,routeRevision:p.route.revision}:{})});
    queueMicrotask(()=>this.onmessage?.({data:JSON.stringify({type:3,invocationId:m.invocationId,result})+RS}));}
  close(){this.readyState=3;}
}
const lanes=[{}, {previewOnly:true}, {previewOnly:true,previewPublisher:true}];
test('two authorized-response room routes choose distinct fixed owners; caller fallback is not used',()=>{
  const a=permit('a'),b=permit('b','board-b');assert.equal(selectRoomRoute(a,fallback,true).origin,a.route.origin);assert.equal(selectRoomRoute(b,fallback,true).origin,b.route.origin);
  assert.notEqual(a.route.origin,b.route.origin);assert.deepEqual(requireStableRoute(readRoomRoute(a),{...a,token:'renewed'}),a.route);
});
test('actual SignalR transport uses one route for all three lanes and ordinary reconnect in both rooms',async t=>{
  Socket.opened=[];Socket.change=x=>x;
  for(const p of [permit('a'),permit('b','board-b')]){
    const q={...p,token:p.token+'-renewed'};Socket.permits.set(p.token,p);Socket.permits.set(q.token,q);
    const binding=bindRoomRoute(p,fallback,true,async()=>q);const origin=binding.url;
    const nets=lanes.map(l=>createSignalRTransport(origin,{WebSocketImpl:Socket,...l}));t.after(()=>nets.forEach(n=>n.close()));
    for(const [i,n] of nets.entries()){await n.connect(p);const first=Socket.opened.at(-1);assert.equal(first.url,origin.replace('http:','ws:')+'/hubs/board-rt01');assert.equal(first.sent[1].target,i===0?'Join':'JoinPreview');assert.deepEqual(first.sent[1].arguments,[p.token]);n.disconnect();await n.connect(await binding.renewPermit());const next=Socket.opened.at(-1);assert.equal(next.url,first.url);assert.deepEqual(next.sent[1].arguments,[q.token]);assert.ok(n.connected);}
  }
  assert.equal(Socket.opened.length,12);
});
test('disabled mode keeps old origin, old Join response and reconnect unchanged',async t=>{
  const p={token:'legacy',workspace:'w',board:'legacy',role:'editor'};Socket.permits.set(p.token,p);Socket.change=x=>x;
  assert.deepEqual(selectRoomRoute(p,fallback,false),{route:null,origin:fallback});
  const n=createSignalRTransport(fallback,{WebSocketImpl:Socket});t.after(()=>n.close());await n.connect(p);assert.equal(Socket.opened.at(-1).url,'ws://127.0.0.1:8080/hubs/board-rt01');n.disconnect();await n.connect(p);assert.ok(n.connected);
});
test('malformed, external and non-isolated routes fail closed; renewal never changes owner',()=>{
  const a=permit('a');for(const r of [{...a.route,origin:'https://example.invalid'},{...a.route,origin:'http://127.0.0.1:18082'},{...a.route,revision:'bad'}, {...a.route,owner:'c'}])assert.throws(()=>selectRoomRoute({...a,route:r},fallback,true),e=>e.denied===true);
  assert.throws(()=>selectRoomRoute(a,fallback,false),e=>e.denied===true);
  for(const q of [{...a,route:null},permit('b'),{...a,route:{...a.route,revision:'b'.repeat(64)}}])assert.throws(()=>requireStableRoute(readRoomRoute(a),q),e=>e.denied===true);
});
test('transport rejects mismatched origin before opening and missing/wrong join attestation before ready',async t=>{
  const p=permit('a');Socket.permits.set(p.token,p);const n=createSignalRTransport(p.route.origin,{WebSocketImpl:Socket}),wrong=createSignalRTransport('http://127.0.0.1:18082',{WebSocketImpl:Socket});t.after(()=>{n.close();wrong.close();Socket.change=x=>x;});
  const count=Socket.opened.length;await assert.rejects(wrong.connect(p),e=>e.denied===true);assert.equal(Socket.opened.length,count);
  for(const change of [r=>({...r,routeOwner:'b'}),r=>({...r,routeRevision:null})]){Socket.change=change;await assert.rejects(n.connect(p),e=>e.denied===true);assert.equal(n.connected,false);}
  Socket.change=x=>x;await n.connect(p);await assert.rejects(n.connect({...p,route:null}),e=>e.denied===true);assert.equal(n.connected,false);
});
test('scene binding rejects missing renewal and changed route before returning permit',async()=>{
  const p=permit('a');assert.throws(()=>bindRoomRoute(p,fallback,true),e=>e.denied===true);
  let q={...p,token:'renewed'};const binding=bindRoomRoute(p,fallback,true,async()=>q);assert.equal(binding.url,p.route.origin);assert.equal(await binding.renewPermit(),q);
  q={...p,route:null};await assert.rejects(binding.renewPermit(),e=>e.denied===true);
  q=permit('b');await assert.rejects(binding.renewPermit(),e=>e.denied===true);
  const legacy={token:'old'};q=legacy;const old=bindRoomRoute(legacy,fallback,false,async()=>q);assert.equal(old.url,fallback);assert.equal(await old.renewPermit(),legacy);
  q=p;await assert.rejects(old.renewPermit(),e=>e.denied===true);
});

test('planned forward transition is explicit, ordinary renewal stays strict',async()=>{
  const base={...permit('a'),keyVersion:1,actor:'synthetic-actor',membership:'synthetic-member',sceneKey:'synthetic-same-key',expiresAt:Math.floor(Date.now()/1000)+100};
  const old={...base,route:{...base.route,generation:1}};
  const next={...base,token:'new-token',route:{owner:'b',origin:'http://127.0.0.1:18082',revision:'b'.repeat(64),generation:2,cutoverHead:4}};
  let reply=next;
  const bound=bindRoomRoute(old,fallback,true,async()=>reply);
  await assert.rejects(bound.renewPermit(),e=>e.denied);
  for(const candidate of [{...next,board:'other'},{...next,sceneKey:'other'},{...next,actor:'other'},{...next,membership:'other'},
    {...next,route:{...next.route,generation:3}},{...next,route:{...next.route,cutoverHead:null}},
    {...next,route:{...next.route,origin:'https://example.invalid'}}])
    assert.throws(()=>requirePlannedHandoff(old,candidate),e=>e.denied);
  await assert.rejects(bound.requestHandoffPermit(old,5),e=>e.denied);
  assert.equal(await bound.requestHandoffPermit(old,4),next);
  assert.equal(await bound.renewPermit(),next);
  reply=old;await assert.rejects(bound.renewPermit(),e=>e.denied);
});
