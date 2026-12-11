import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyTwoRoomCriterion,installOtherRoomInkGuard,finishOtherRoomInkGuard} from './scale07-two-room-criterion.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const snapshot=(head,elementIds)=>({head,elementIds,hash:digest(JSON.stringify(elementIds))});
function fixture(){
  const rooms=['a','b'].map((owner,i)=>({owner,workspace:'1'.repeat(32),board:'board-'+String(i+2).repeat(32),initial:snapshot(0,[])}));
  const revision=digest('tas-static-room-routing:v1\n'+rooms.map(r=>r.workspace+'|'+r.board+'|'+r.owner).sort().join('\n'));
  for(const [i,r] of rooms.entries()){
    const origin='http://127.0.0.1:'+String(18081+i);
    r.members=['teacher','student'].map(role=>({role,context:r.owner+role,document:r.owner+role+'-document',permit:{workspace:r.workspace,board:r.board,route:{owner:r.owner,origin,revision}},joins:['durable','preview-publish','preview-receive'].map(lane=>({lane,origin,routeOwner:r.owner,routeRevision:revision}))}));
  }
  const states=rooms.map(r=>r.initial),rounds=[];
  for(const [i,r] of rooms.entries()){
    const start=1000+i*10000,other=rooms[1-i],student=r.members[1],before=states[i],otherBefore=states[1-i];
    const after=snapshot(1,[r.owner+'1']),saved=snapshot(2,[r.owner+'1',r.owner+'2']);
    const guard=(down,up)=>other.members.map(m=>({context:m.context,document:m.document,start:down-1,end:up+1,continuous:true,initialPaths:0,finalPaths:0,mutations:0}));
    const online={down:start,up:start+100,before,after,otherBefore,otherAfter:otherBefore,otherGuards:guard(start,start+100),gate:{context:student.context,document:student.document,outcome:'passed',foreign:false,startedAt:start+20,finishedAt:start+90,updates:2,updatesAt:[start+30,start+60],heldElementIdHash:digest(r.owner+'1')}};
    const offline={down:start+200,up:start+300,before:after,after:saved,otherBefore,otherAfter:otherBefore,otherGuards:guard(start+200,start+300)};
    const reconnect={...student,closedAt:start+150,joinedAt:start+400,previousJoins:1,currentJoins:2,disconnectedScene:{hash:after.hash,elementIds:after.elementIds},recovered:saved,otherAfter:otherBefore};
    rounds.push({owner:r.owner,online,offline,reconnect});states[i]=saved;
  }
  return {rooms,rounds};
}
// One target regression: criteria only, no real browser/transport/DB admission.
test('two-room held-ink isolation and same-owner recovery criterion rejects incomplete or contaminated evidence',()=>{
  const f=fixture();assert.deepEqual(verifyTwoRoomCriterion(f.rooms,f.rounds),{status:'CRITERION_MATCH',rooms:2,members:4,strokes:4,reconnects:2,runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN'});
  for(const mutate of [
    f=>f.rooms.pop(), f=>f.rooms[1].owner='a', f=>f.rooms[1].board=f.rooms[0].board,
    f=>f.rooms[1].members[0].context=f.rooms[0].members[0].context,
    f=>f.rooms[1].members[1].joins.pop(), f=>f.rooms[0].members[1].permit.route=null,
    f=>f.rounds[0].online.gate.updatesAt=[1030,1101],
    f=>f.rounds[0].online.gate.finishedAt=f.rounds[0].online.up,
    f=>f.rounds[0].online.gate.heldElementIdHash=digest('different'),
    f=>f.rounds[0].online.otherGuards[1].mutations=1,
    f=>f.rounds[0].online.otherGuards.pop(),
    f=>f.rounds[0].online.otherGuards[0].start=1001,
    f=>f.rounds[0].online.otherGuards[0].end=1099,
    f=>f.rounds[0].online.otherGuards[0].continuous=false,
    f=>f.rounds[0].offline.otherGuards[0].mutations=1,
    f=>f.rounds[0].online.otherAfter={...f.rounds[0].online.otherAfter,head:1},
    f=>f.rounds[1].offline.after=snapshot(3,['b1','b1']),
    f=>f.rounds[1].offline.after=snapshot(2,['b1','a1']),
    f=>f.rounds[0].reconnect.document='reloaded',
    f=>f.rounds[0].reconnect.currentJoins=1,
    f=>f.rounds[0].reconnect.closedAt=1250,
    f=>f.rounds[0].reconnect.permit.route.revision=digest('changed'),
    f=>f.rounds[0].reconnect.joins[0].routeOwner='b',
    f=>f.rounds[0].reconnect.joins[0].origin='http://127.0.0.1:18082',
    f=>f.rounds[0].reconnect.disconnectedScene={hash:digest('leak'),elementIds:['a1','a2']},
    f=>f.rounds[0].reconnect.recovered={...f.rounds[0].reconnect.recovered,head:3},
    f=>f.rounds[1].reconnect.recovered={...f.rounds[1].reconnect.recovered,hash:digest('changed')}
  ]){const bad=structuredClone(f);mutate(bad);assert.throws(()=>verifyTwoRoomCriterion(bad.rooms,bad.rounds));}
  // Exercise the new passive mutation guard using tiny DOM doubles. A path
  // that appeared and disappeared between polls is still counted via records.
  const old={window:globalThis.window,document:globalThis.document,MutationObserver:globalThis.MutationObserver};
  try{
    const observers=[];const target={isConnected:true,querySelectorAll:()=>[]};
    globalThis.window={};globalThis.document={querySelector:()=>target,documentElement:{}};
    globalThis.MutationObserver=class{constructor(cb){this.cb=cb;this.records=[];observers.push(this);}observe(){}disconnect(){}takeRecords(){return this.records.splice(0);}};
    installOtherRoomInkGuard();
    const path={nodeType:1,matches:s=>s==='path',querySelector:()=>null};
    observers[0].records.push({type:'childList',addedNodes:[path],removedNodes:[path]});
    const observed=finishOtherRoomInkGuard();assert.equal(observed.mutations,1);assert.equal(observed.initialPaths,0);assert.equal(observed.finalPaths,0);
  }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}
});
