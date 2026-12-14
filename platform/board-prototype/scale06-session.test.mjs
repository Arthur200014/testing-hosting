import test from 'node:test';
import assert from 'node:assert/strict';
import {createScale06Session,createScale06PermitFlight,prepareScale06Room,settleAll,OPERATIONS,BURST_LEASE_MS,MAX_SESSION_WAITERS} from './scale06-session.mjs';

function fixture(clock={at:100000},waitSignal){
  const calls=[],events=[],bundles=[],transitions=[];
  const ctl={ttl:120000,delay:0,patch:{},error:null,requestError:null,hold:null,identityHold:null,identityPatch:{},identityError:null,transportError:null,transportHold:null};
  const acquireIdentity=async(minimum,signal)=>{
    transitions.push({stage:'identity',minimum});
    if(ctl.identityHold)await ctl.identityHold;
    signal.throwIfAborted();
    if(ctl.identityError)throw ctl.identityError;
    return {token:'access',subject:'subject',expiresAt:clock.at+600000,...ctl.identityPatch};
  };
  const issuePermit=async(identity,signal)=>{
    transitions.push({stage:'permit'});
    if(ctl.hold)await ctl.hold;
    clock.at+=ctl.delay;
    signal.throwIfAborted();
    if(ctl.error)throw ctl.error;
    return {token:'synthetic',workspace:'w',board:'b',role:'editor',keyVersion:1,sceneKey:'key',
      expiresAt:Math.floor((clock.at+ctl.ttl)/1000),...ctl.patch};
  };
  const openTransport=async(permit,signal)=>{
    transitions.push({stage:'transport',priorOpen:bundles.some(b=>Object.values(b.links).some(x=>x.connected))});
    if(ctl.transportHold)await ctl.transportHold;
    signal.throwIfAborted();
    if(ctl.transportError)throw ctl.transportError;
    const links=Object.fromEntries(['durable','reader','writer'].map(lane=>[lane,{
      connected:true,close(){this.connected=false;},
      async request(operation,payload,timeout){calls.push({lane,operation,payload,timeout});if(ctl.requestError)throw ctl.requestError;return {ok:true};}
    }]));
    const b={permit,links,key:'key-object'};bundles.push(b);return b;
  };
  const session=createScale06Session({acquireIdentity,issuePermit,openTransport,now:()=>clock.at,onEvent:x=>events.push(x),waitSignal});
  return {session,clock,ctl,calls,events,bundles,transitions,advance:ms=>{clock.at+=ms;}};
}
for(const [operation,spec] of Object.entries(OPERATIONS)){
  test(operation+' renews at dispatch after permit expiry; exact payload and timeout',async()=>{
    const f=fixture();await f.session.connect();const payload={after:8,messageId:'unchanged'};
    f.advance(121000);await f.session.request(operation,payload);
    assert.equal(f.bundles.length,2);
    assert.ok(Object.values(f.bundles[0].links).every(x=>!x.connected));
    assert.deepEqual(f.calls,[{lane:spec.lane,operation,payload,timeout:spec.timeout}]);
    assert.equal(f.calls[0].payload,payload);
    assert.equal(f.events.at(-1).renewed,true);
    assert.ok(f.events.at(-1).dispatchTtlMs>=15000);
  });
}
test('each replay page preserves its caller cursor; fresh session does not churn',async()=>{
  const f=fixture();await f.session.connect();
  await f.session.request('replay',{after:8});await f.session.request('replay',{after:9});
  assert.equal(f.bundles.length,1);assert.deepEqual(f.calls.map(x=>x.payload.after),[8,9]);
});
test('a slower peer renewal cannot leave a stale prepared room lease',async()=>{
  const clock={at:100000},a=fixture(clock),b=fixture(clock);
  await a.session.connect();await b.session.connect();clock.at+=70000;
  // Advance the shared clock only AFTER A's first renewal has actually
  // completed. Otherwise the fake clock expires A during its own opening,
  // which exercises the separate short-renewal rejection, not the room barrier.
  let release,first=true;
  const firstReady=new Promise(resolve=>{release=resolve;});
  const fast={get generation(){return a.session.generation;},readyFor:a.session.readyFor,
    async prepare(ms){const value=await a.session.prepare(ms);release();return value;}};
  const delayed={get generation(){return b.session.generation;},readyFor:b.session.readyFor,
    async prepare(ms){if(first){first=false;await firstReady;clock.at+=60000;}return b.session.prepare(ms);}};
  const lease=await prepareScale06Room([fast,delayed]);
  assert.ok(a.session.readyFor(BURST_LEASE_MS)&&b.session.readyFor(BURST_LEASE_MS));
  assert.equal(a.bundles.length,3,'A was renewed again after the slowest peer');
  assert.equal(b.bundles.length,2,'B did not churn a fresh permit');
  assert.equal(lease.get(fast),a.session.generation);
  await a.session.request('preview:publish',{sequence:1},{lease:lease.get(fast)});
  assert.equal(a.calls.length,1);
});
test('expired or replaced pinned generation does not interrupt an active burst with renewal',async()=>{
  const f=fixture();await f.session.connect();const lease=f.session.generation;
  f.advance(121000);
  await assert.rejects(f.session.request('preview:wait',{after:-1},{lease}),/Prepared room lease/);
  assert.equal(f.bundles.length,1);assert.equal(f.calls.length,0);
});
for(const operation of ['preview:wait','preview:publish','submit','replay','checkpoint','file:get','file:put']){
  test(operation+' denial is terminal, no retry or resurrection',async()=>{
    const f=fixture();await f.session.connect();const denial=Object.assign(Error('ACCESS_DENIED'),{denied:true});f.ctl.requestError=denial;
    await assert.rejects(f.session.request(operation,{}),e=>e===denial);
    await assert.rejects(f.session.request(operation,{}),e=>e===denial);
    f.session.disconnect();await assert.rejects(f.session.connect(),e=>e===denial);
    assert.equal(f.calls.length,1);assert.equal(f.bundles.length,1);
    assert.equal(f.events.at(-1).kind,'access-denied');
  });
}
test('renewal denial never dispatches, including a durable write',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  f.ctl.error=Object.assign(Error('ACCESS_DENIED'),{denied:true});
  await assert.rejects(f.session.request('submit',{}),e=>e===f.ctl.error);
  assert.equal(f.calls.length,0);assert.ok(Object.values(f.bundles[0].links).every(x=>!x.connected));
});
test('insufficient lifetime after a slow open is rejected without sending',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);f.ctl.ttl=14000;
  await assert.rejects(f.session.request('preview:wait',{}),/Fresh protocol permit/);
  assert.equal(f.calls.length,0);assert.equal(f.bundles.length,1);assert.ok(Object.values(f.bundles[0].links).every(x=>!x.connected));
});
test('changed room, role or key never becomes ready',async()=>{
  for(const patch of [{workspace:'other'},{board:'other'},{role:'viewer'},{sceneKey:'other'},{keyVersion:2}]){
    const f=fixture();await f.session.connect();f.advance(121000);f.ctl.patch=patch;
    await assert.rejects(f.session.request('replay',{}),/scope, role or key changed/);
    assert.equal(f.calls.length,0);assert.equal(f.bundles.length,1);assert.ok(Object.values(f.bundles[0].links).every(x=>!x.connected));
  }
});
test('network loss before dispatch renews; ambiguous in-flight submit is never retried',async()=>{
  const f=fixture();await f.session.connect();f.bundles[0].links.reader.connected=false;
  await f.session.request('preview:wait',{});assert.equal(f.bundles.length,2);
  f.ctl.requestError=Error('SignalR invocation timed out');
  await assert.rejects(f.session.request('submit',{messageId:'same'}),/timed out/);
  assert.equal(f.calls.filter(x=>x.operation==='submit').length,1);
  assert.equal(f.events.at(-1).kind,'timeout');
});
test('close cancels a renewal and queued work; explicit rejoin succeeds later',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);let release;
  f.ctl.hold=new Promise(resolve=>{release=resolve;});
  const pending=f.session.request('replay',{after:8});
  const queued=f.session.request('submit',{});
  const queuedCheck=assert.rejects(queued,/disconnect|abort/i);
  f.session.disconnect();release();await assert.rejects(pending,/abort/i);await queuedCheck;
  assert.equal(f.calls.length,0);f.ctl.hold=null;
  await f.session.connect();await f.session.request('replay',{after:8});
  assert.equal(f.calls.length,1);
});
test('failure drains the rest of the bounded batch before teardown',async()=>{
  let settled=false,release;
  const other=new Promise(resolve=>{release=()=>{settled=true;resolve();};});
  const batch=settleAll([Promise.reject(Error('failure')),other]);const check=assert.rejects(batch,/failure/);
  await Promise.resolve();assert.equal(settled,false);release();await check;assert.equal(settled,true);
});

test('identity, permit and transport transition independently; valid old transport remains until permit is ready',async()=>{
  const f=fixture();assert.deepEqual(f.session.state,{active:false,busy:false,terminal:false,identity:'idle',permit:'empty',transport:'closed',generation:0});
  await f.session.connect();
  assert.deepEqual(f.transitions.map(x=>x.stage),['identity','permit','transport']);
  assert.equal(f.transitions[0].minimum,30000);
  assert.equal(f.session.state.transport,'ready');
  f.advance(70000);
  let release;f.ctl.hold=new Promise(resolve=>{release=resolve;});
  const pending=f.session.prepare(BURST_LEASE_MS);
  await Promise.resolve();
  assert.equal(f.session.state.identity,'ready');assert.equal(f.session.state.permit,'issuing');
  assert.equal(f.session.state.transport,'ready');assert.equal(f.session.readyFor(),false);
  assert.ok(Object.values(f.bundles[0].links).every(x=>x.connected));
  release();await pending;
  assert.equal(f.transitions[3].minimum,80000);
  assert.equal(f.transitions[5].priorOpen,false);
  assert.ok(f.session.readyFor(BURST_LEASE_MS));
  assert.equal(f.session.state.permit,'ready');
});
test('identity failure stops before permit issuance or transport; subject cannot change',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  f.ctl.identityError=Error('identity unavailable');
  await assert.rejects(f.session.prepare(),/identity unavailable/);
  assert.equal(f.session.state.identity,'failed');assert.equal(f.session.state.transport,'closed');
  assert.equal(f.events.at(-1).stage,'identity');
  assert.deepEqual(f.transitions.map(x=>x.stage),['identity','permit','transport','identity']);
  f.ctl.identityError=null;f.ctl.identityPatch={subject:'different'};
  await assert.rejects(f.session.prepare(),/identity changed/);assert.equal(f.session.state.terminal,true);
  assert.equal(f.bundles.length,1);
});
test('board permit cannot outlive identity; no transport is opened with invalid candidate',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  f.ctl.identityPatch={expiresAt:f.clock.at+100000};
  await assert.rejects(f.session.prepare(),/Fresh protocol permit/);
  assert.equal(f.session.state.identity,'ready');assert.equal(f.session.state.permit,'failed');
  assert.equal(f.session.state.transport,'closed');assert.equal(f.bundles.length,1);
});
test('transport failure is distinct from permit failure and dispatch never occurs',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  f.ctl.transportError=Error('transport unavailable');
  await assert.rejects(f.session.request('submit',{messageId:'retained'}),/transport unavailable/);
  assert.equal(f.session.state.identity,'ready');assert.equal(f.session.state.transport,'failed');
  assert.equal(f.session.state.permit,'empty');assert.equal(f.calls.length,0);
  assert.equal(f.events.findLast(e=>e.operation==='renew').stage,'transport');
});
test('disconnect during credential acquisition never resurrects transport',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  let release;f.ctl.identityHold=new Promise(resolve=>{release=resolve;});
  const pending=f.session.prepare();assert.equal(f.session.state.identity,'acquiring');
  f.session.disconnect();release();await assert.rejects(pending,/abort/i);
  assert.equal(f.session.state.identity,'idle');assert.equal(f.session.state.transport,'closed');
  assert.equal(f.session.state.active,false);assert.equal(f.bundles.length,1);
});

test('simultaneous prepare and requests share one generation, each distinct write dispatches once',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  let release;f.ctl.hold=new Promise(resolve=>{release=resolve;});
  const first=f.session.prepare(),second=f.session.prepare(),write1=f.session.request('submit',{messageId:'one'}),write2=f.session.request('submit',{messageId:'two'});
  await Promise.resolve();
  assert.equal(f.calls.length,0);release();
  assert.deepEqual((await Promise.all([first,second,write1,write2])).slice(0,2),[true,false]);
  assert.equal(f.transitions.filter(x=>x.stage==='permit').length,2);
  assert.deepEqual(f.calls.map(x=>x.payload.messageId),['one','two']);
  assert.equal(f.bundles.length,2);
});
test('failed permit renewal rejects whole waiting batch, without new issuance or write',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);
  let release;f.ctl.hold=new Promise(resolve=>{release=resolve;});
  const first=f.session.prepare(),queued=f.session.request('submit',{messageId:'never'});
  const both=Promise.allSettled([first,queued]);f.ctl.error=Error('HTTP dependency failure');release();
  assert.ok((await both).every(x=>x.status==='rejected'&&x.reason===f.ctl.error));
  assert.equal(f.transitions.filter(x=>x.stage==='permit').length,2);assert.equal(f.calls.length,0);
});
test('waiting work expires and never dispatches, queue capacity is bounded',async()=>{
  const deadlines=[];const f=fixture(undefined,()=>{const c=new AbortController();deadlines.push(c);return c.signal;});
  await f.session.connect();f.advance(121000);
  let release;f.ctl.hold=new Promise(resolve=>{release=resolve;});
  const first=f.session.prepare(),queued=Array.from({length:MAX_SESSION_WAITERS},(_,i)=>f.session.request('submit',{messageId:String(i)}));
  const settled=Promise.allSettled(queued);
  await assert.rejects(f.session.request('submit',{messageId:'overflow'}),/queue full/);
  for(const c of deadlines)c.abort(new DOMException('Wait budget expired','TimeoutError'));
  assert.ok((await settled).every(x=>x.status==='rejected'&&x.reason.name==='TimeoutError'));
  release();await first;assert.equal(f.calls.length,0);
});
test('ambiguous dispatched write is not retried and waiting writes are not sent',async()=>{
  const f=fixture();await f.session.connect();f.ctl.requestError=Error('SignalR invocation timed out');
  const results=await Promise.allSettled([f.session.request('submit',{messageId:'unknown'}),f.session.request('submit',{messageId:'waiting'})]);
  assert.ok(results.every(x=>x.status==='rejected'));assert.deepEqual(f.calls.map(x=>x.payload.messageId),['unknown']);
});
function flightFixture(){
  let issued=0,identities=0,release,hold=null;
  const deadlines=[],ctl={error:null,ttl:120000};
  const clock={at:100000};
  const make=()=>createScale06PermitFlight({
    now:()=>clock.at,waitSignal:()=>{const c=new AbortController();deadlines.push(c);return c.signal;},
    acquireIdentity:async()=>{identities++;return {subject:'subject',token:'access',expiresAt:clock.at+600000};},
    issuePermit:async()=>{issued++;if(hold)await hold;if(ctl.error)throw ctl.error;return {token:'permit',workspace:'w',board:'b',role:'editor',keyVersion:1,sceneKey:'key',expiresAt:Math.floor((clock.at+ctl.ttl)/1000)};}
  });
  return {make,ctl,deadlines,hold(){hold=new Promise(r=>{release=r;});},release(){release();hold=null;},get issued(){return issued;},get identities(){return identities;}};
}
test('permit-only single flight coalesces callers, never caches completed authorization, isolates scopes',async()=>{
  const f=flightFixture(),a=f.make(),b=f.make();f.hold();
  const callers=[a.renew(15000),a.renew(65000),a.renew(15000),b.renew(15000)];
  await Promise.resolve();assert.equal(f.issued,2);assert.equal(f.identities,2);
  f.release();const values=await Promise.all(callers);
  assert.equal(values[0],values[1]);assert.equal(values[0],values[2]);assert.notEqual(values[0],values[3]);
  await a.renew(15000);assert.equal(f.issued,3);
});
test('permit-only waiting timeout does not cancel owner or trigger another HTTP call',async()=>{
  const f=flightFixture(),a=f.make();f.hold();
  const owner=a.renew(15000),waiter=a.renew(15000),check=assert.rejects(waiter,e=>e.name==='TimeoutError');
  f.deadlines[0].abort(new DOMException('Wait budget expired','TimeoutError'));await check;
  f.release();await owner;assert.equal(f.issued,1);
});
test('permit-only denial shared by all waiters and terminal for the scope',async()=>{
  const f=flightFixture(),a=f.make();f.hold();
  const results=Promise.allSettled([a.renew(15000),a.renew(15000)]);
  f.ctl.error=Object.assign(Error('denied'),{denied:true});f.release();
  assert.ok((await results).every(x=>x.status==='rejected'&&x.reason===f.ctl.error));
  await assert.rejects(a.renew(15000),e=>e===f.ctl.error);assert.equal(f.issued,1);
});
test('larger minimum cannot trigger a second permit issuance in the same flight',async()=>{
  const f=flightFixture(),a=f.make();f.hold();f.ctl.ttl=40000;
  const owner=a.renew(15000),waiter=a.renew(65000),check=assert.rejects(waiter,/insufficient/);
  f.release();await owner;await check;assert.equal(f.issued,1);
});
