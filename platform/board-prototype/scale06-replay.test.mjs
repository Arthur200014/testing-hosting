import test from 'node:test';
import assert from 'node:assert/strict';
import {protocolNeedsRenewal,readScale06ReplayPage,REPLAY_TIMEOUT_MS} from './scale06-replay.mjs';

function fixture(){
  let at=100000;
  const calls=[],failures=[];
  const request=async(event,payload,timeout)=>{calls.push({event,payload,timeout});return {ok:true,frames:[{seq:9}],head:9,more:false};};
  const p={after:8,permit:{expiresAt:116},links:{durable:{connected:true,request},reader:{connected:true},writer:{connected:true}}};
  let renewals=0;
  const renew=async()=>{renewals++;p.permit={expiresAt:Math.floor(at/1000)+120};};
  return {p,calls,failures,renew,get renewals(){return renewals;},advance:ms=>{at+=ms;},
    read:()=>readScale06ReplayPage(p,renew,{now:()=>at,onFailure:x=>failures.push(x)}),
    needs:()=>protocolNeedsRenewal(p,at)};
}

test('recovery renews the remaining peer after its initially valid permit expires while another peer rejoins',async()=>{
  const f=fixture();
  assert.equal(f.needs(),false);
  f.advance(20000);
  assert.equal(f.needs(),true);
  const page=await f.read();
  assert.equal(f.renewals,1);
  assert.deepEqual(f.calls,[{event:'replay',payload:{after:8},timeout:REPLAY_TIMEOUT_MS}]);
  assert.equal(page.frames[0].seq,9);
  assert.equal(f.p.after,8,'caller verifies and advances the durable cursor');
  assert.deepEqual(f.failures,[]);
});

test('each page rechecks headroom, but a fresh connected peer is not rejoined unnecessarily',async()=>{
  const f=fixture();
  await f.read();assert.equal(f.renewals,0);
  f.p.after=9;f.advance(2000);
  await f.read();assert.equal(f.renewals,1);
  assert.equal(f.calls[1].payload.after,9);
});

test('a permission denial is propagated once, with bounded safe diagnostics and no retry',async()=>{
  const f=fixture(),denial=Object.assign(new Error('ACCESS_DENIED'),{denied:true});
  let attempts=0;
  f.p.links.durable.request=async()=>{attempts++;throw denial;};
  await assert.rejects(f.read(),e=>e===denial);
  assert.equal(attempts,1);assert.equal(f.renewals,0);
  assert.equal(f.failures.length,1);assert.equal(f.failures[0].kind,'access-denied');
  assert.equal(f.failures[0].stage,'replay');assert.equal(f.failures[0].dispatchTtlMs,16000);
  assert.equal(f.p.after,8);
});

test('a denied renewal sends no replay; an expired or incomplete renewal fails closed',async()=>{
  const f=fixture();f.advance(20000);
  const denied=Object.assign(Error('ACCESS_DENIED'),{denied:true});
  await assert.rejects(readScale06ReplayPage(f.p,async()=>{throw denied;},{now:()=>120000}),e=>e===denied);
  await assert.rejects(readScale06ReplayPage(f.p,async()=>{},{now:()=>120000}),/Fresh protocol permit/);
  assert.deepEqual(f.calls,[]);
});

test('a lost transport is renewed even if its permit is still fresh',async()=>{
  const f=fixture();f.p.links.reader.connected=false;
  await readScale06ReplayPage(f.p,async()=>{await f.renew();f.p.links.reader.connected=true;},{now:()=>100000});
  assert.equal(f.renewals,1);assert.equal(f.calls.length,1);
});
