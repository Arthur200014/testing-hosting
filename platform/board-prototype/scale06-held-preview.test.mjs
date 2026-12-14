import test from 'node:test';
import assert from 'node:assert/strict';
import {publishWhilePeersRead,STATIONARY_PREVIEW_MS} from './scale06-held-preview.mjs';
import {createScale06Session} from './scale06-session.mjs';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>Promise.withResolvers();
function timers(){
  let now=0,id=0;
  const jobs=new Map();
  return {now:()=>now,setTimer(fn,ms){jobs.set(++id,{at:now+ms,fn});return id;},clearTimer(id){jobs.delete(id);},
    async to(t){await flush();for(;;){const next=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>t)break;
      now=next[1].at;jobs.delete(next[0]);next[1].fn();await flush();}now=t;await flush();},
    get scheduled(){return jobs.size;}};
}
const frame=Object.freeze({strokeId:'sample',sequence:1,ciphertext:Uint8Array.of(1,2),iv:Uint8Array.of(3)});

test('same held frame remains visible to a delayed third peer; no retry or refresh after release',async()=>{
  const t=timers(),peers=deferred(),writes=[];let last=-Infinity,reads=0;
  const read=()=>{reads++;assert.ok(t.now()-last<1200,'expected one unexpired room preview');};
  const step=publishWhilePeersRead({...t,frame,publish:async(f,refresh,remaining)=>{
    assert.strictEqual(f,frame);if(refresh)assert.equal(remaining,5000-t.now());
    writes.push(t.now());last=t.now();
  },readAll:async()=>{read();read();await peers.promise;read();}});
  await t.to(1300);peers.resolve();await step;await t.to(5000);
  assert.deepEqual(writes,[0,400,800,1200]);assert.equal(reads,3);assert.equal(t.scheduled,0);
});
test('drains at most one pending acknowledgement before next sequence; propagates errors',async()=>{
  const t=timers(),peers=deferred(),ack=deferred();let writes=0,ended=false;
  const step=publishWhilePeersRead({...t,frame,publish:async(_f,refresh)=>{writes++;if(refresh)await ack.promise;},readAll:()=>peers.promise});
  step.then(()=>{ended=true;},()=>{ended=true;});
  await t.to(1700);assert.equal(writes,2);peers.resolve();await flush();assert.equal(ended,false);
  ack.reject(Error('publish rejected'));await assert.rejects(step,/publish rejected/);await t.to(5500);
  assert.equal(writes,2);assert.equal(t.scheduled,0);
});
test('a failed read is never repeated or hidden',async()=>{
  const t=timers();let reads=0,writes=0;
  await assert.rejects(publishWhilePeersRead({...t,frame,publish:async()=>{writes++;},
    readAll:async()=>{reads++;throw Error('wrong geometry');}}),/wrong geometry/);
  await t.to(5000);assert.equal(reads,1);assert.equal(writes,1);
});
test('a held refresh cannot increase the per-RPC timeout or extend the original read deadline',async()=>{
  const t=timers(),wait=deferred(),timeouts=[];
  const session=createScale06Session({now:t.now,acquireIdentity:async()=>({token:'a',subject:'u',expiresAt:900000}),
    issuePermit:async()=>({token:'p',expiresAt:800,workspace:'w',board:'b',role:'editor',sceneKey:'k',keyVersion:1}),
    openTransport:async()=>({links:Object.fromEntries(['writer','reader','durable'].map(l=>[l,{connected:true,close(){},async request(op,p,n){timeouts.push(n);return {ok:true};}}]))})});
  await session.connect();const lease=session.generation;
  const step=publishWhilePeersRead({...t,frame,publish:(f,refresh,remaining)=>session.request('preview:publish',f,
    {lease,...(refresh?{heldDeadlineMs:t.now()+remaining}:{})}),readAll:()=>wait.promise});
  await t.to(5400);wait.resolve();await step;
  assert.equal(timeouts[0],5000);assert.equal(timeouts.at(-1),200);
  assert.equal(timeouts.length,13);assert.ok(timeouts.every(n=>n>0&&n<=5000));
  await assert.rejects(session.request('submit',{}, {lease,heldDeadlineMs:6000}),/Invalid held preview deadline/);
  session.disconnect();
});
