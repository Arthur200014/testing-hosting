import test from 'node:test';
import assert from 'node:assert/strict';
import {createScale06Session,prepareScale06Room,settleAll,OPERATIONS,BURST_LEASE_MS} from './scale06-session.mjs';

function fixture(clock={at:100000}){
  const calls=[],events=[],bundles=[];
  const ctl={ttl:120000,delay:0,patch:{},error:null,requestError:null,hold:null};
  const open=async(minimum,signal)=>{
    if(ctl.hold)await ctl.hold;
    clock.at+=ctl.delay;
    signal.throwIfAborted();
    if(ctl.error)throw ctl.error;
    const permit={token:'synthetic',workspace:'w',board:'b',role:'editor',keyVersion:1,sceneKey:'key',
      expiresAt:Math.floor((clock.at+ctl.ttl)/1000),...ctl.patch};
    const links=Object.fromEntries(['durable','reader','writer'].map(lane=>[lane,{
      connected:true,close(){this.connected=false;},
      async request(operation,payload,timeout){calls.push({lane,operation,payload,timeout});if(ctl.requestError)throw ctl.requestError;return {ok:true};}
    }]));
    const b={permit,links,key:'key-object'};bundles.push(b);return b;
  };
  const session=createScale06Session({open,now:()=>clock.at,onEvent:x=>events.push(x)});
  return {session,clock,ctl,calls,events,bundles,advance:ms=>{clock.at+=ms;}};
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
  assert.equal(f.calls.length,0);assert.ok(Object.values(f.bundles[1].links).every(x=>!x.connected));
});
test('changed room, role or key never becomes ready',async()=>{
  for(const patch of [{workspace:'other'},{board:'other'},{role:'viewer'},{sceneKey:'other'},{keyVersion:2}]){
    const f=fixture();await f.session.connect();f.advance(121000);f.ctl.patch=patch;
    await assert.rejects(f.session.request('replay',{}),/scope, role or key changed/);
    assert.equal(f.calls.length,0);assert.ok(Object.values(f.bundles[1].links).every(x=>!x.connected));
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
test('close cancels a renewal and rejects concurrent work; explicit rejoin succeeds later',async()=>{
  const f=fixture();await f.session.connect();f.advance(121000);let release;
  f.ctl.hold=new Promise(resolve=>{release=resolve;});
  const pending=f.session.request('replay',{after:8});
  await assert.rejects(f.session.request('submit',{}),/Concurrent protocol/);
  f.session.disconnect();release();await assert.rejects(pending,/abort/i);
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
