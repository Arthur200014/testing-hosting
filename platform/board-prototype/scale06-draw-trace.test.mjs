import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionPopulation,createDrawTrace,ROUND_HISTORY_LIMIT} from './scale06-draw-trace.mjs';
import {createScale06Session} from './scale06-session.mjs';

test('initial establishment, renewals and reconnect establishment have disjoint populations',()=>{
  assert.equal(connectionPopulation(false,false),'initialJoin');
  assert.equal(connectionPopulation(true,true),'renew');
  assert.equal(connectionPopulation(false,true),'reconnectSetup');
});

async function slowRound(delayed){
  // Use the real session's renewal event and its real three callbacks, no server or clock waits.
  let t=200000,probe=null,online=false;
  const trace=createDrawTrace(()=>t),timing={initialJoin:[],renew:[],reconnectSetup:[]};
  let connectedBefore=false,begin=0,room=null;
  const session=createScale06Session({now:()=>t,
    acquireIdentity:async()=>{begin=t;probe=room?.startRenew()??null;if(online&&delayed==='identity')t+=40000;
      return {token:'fixture',subject:'subject',expiresAt:t+900000};},
    issuePermit:async()=>{probe?.step('permit');return {token:'test',workspace:'w',board:'b',role:'editor',
      keyVersion:1,sceneKey:'key',expiresAt:Math.floor((t+120000)/1000)};},
    openTransport:async()=>{probe?.step('openTransport');if(online&&delayed==='openTransport')t+=40000;
      return {key:'fixture',links:Object.fromEntries(['durable','reader','writer'].map(k=>[k,{connected:true,close(){this.connected=false;}}]))};},
    onEvent:e=>{if(e.operation==='renew'){if(e.ok)timing[connectionPopulation(online,connectedBefore)].push(t-begin);probe?.finish(e.ok);}}
  });
  await session.connect();online=true;connectedBefore=true;t+=110000;
  trace.startDraw();trace.startRound(1);
  const other=trace.startRoom(7,'protocolIdle','idlePreview');
  room=trace.startRoom(9,'protocolActive','prepareLease');
  t+=2;other.finish(true);
  await session.prepare(65000);
  room.step('livePreview');t+=3;room.finish(true);trace.endBarrier();t+=4;trace.endRound();
  t+=5; // gate failure before another round; duration stops here, not after cleanup.
  trace.stopDraw();t+=99999;session.disconnect();
  return {evidence:trace.snapshot(),timing};
}
test('same 40s renewal is observably identity vs transport; deadline exit preserves elapsed, not a PASS',async()=>{
  for(const delayed of ['identity','openTransport']){
    const {evidence,timing}=await slowRound(delayed),r=evidence.rounds[0];
    assert.deepEqual(timing,{initialJoin:[0],renew:[40000],reconnectSetup:[]});
    assert.equal(evidence.drawElapsedMs,40014);assert.deepEqual([r.barrierMs,r.afterBarrierMs,r.finishedRooms],[40005,4,2]);
    assert.deepEqual(r.latestFinisher.longestStep,{step:'prepareLease',ms:40002});assert.equal(r.latestFinisher.room,9);
    assert.deepEqual(r.longestRenew,r.latestFinisher.longestRenew);
    assert.deepEqual(r.longestRenew,{room:9,ok:true,elapsedMs:40000,identity:delayed==='identity'?40000:0,permit:0,openTransport:delayed==='openTransport'?40000:0});
    assert.equal('status' in evidence,false);
  }
});
test('failed or unobserved stages are not recorded as zero; retain only bounded recent rounds',()=>{
  let t=0;const trace=createDrawTrace(()=>t);
  assert.equal(trace.snapshot().drawElapsedMs,null);trace.startDraw();
  for(let n=1;n<=ROUND_HISTORY_LIMIT+3;n++){
    trace.startRound(n);const room=trace.startRoom(0,'protocolIdle','idlePreview'),renew=room.startRenew();
    t+=11;renew.finish(false);room.finish(false);trace.endBarrier();
    if(n===ROUND_HISTORY_LIMIT+3)trace.stopDraw();else trace.endRound();
  }
  const r=trace.snapshot();assert.equal(r.rounds.length,ROUND_HISTORY_LIMIT);assert.equal(r.omittedRounds,3);
  assert.equal(r.rounds[0].round,4);assert.deepEqual(r.rounds.at(-1).longestRenew,
    {room:0,ok:false,elapsedMs:11,identity:11,permit:null,openTransport:null});
  assert.equal(r.rounds.at(-1).latestFinisher.ok,false);
});
