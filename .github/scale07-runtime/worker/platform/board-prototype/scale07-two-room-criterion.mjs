// Future admitted two-room recovery harness: acceptance assertions only.
// No runner, credentials, network or live admission. Reuse the ordinary
// recovery scenario's stored()/compare(), held-ink gate and reconnect control.
import {createHash} from 'node:crypto';
import {readRoomRoute,requireJoinRoute} from './editor/room-route.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const lanes=['durable','preview-publish','preview-receive'];
const roles=['teacher','student'];
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0;
const distinct=a=>Array.isArray(a)&&new Set(a).size===a.length;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Pass this function directly to page.evaluate BEFORE the writer presses down.
// Count path mutation records rather than just the final SVG: a transient path
// added and removed before a polling read must still fail the isolation gate.
export function installOtherRoomInkGuard(){
  if(window.__S07_OTHER_INK)throw Error('Isolation observer already installed');
  const target=document.querySelector('[data-testid=board-preview-overlay]');
  if(!target)throw Error('Missing real preview overlay');
  const selector='path',containsPath=n=>n.nodeType===1&&(n.matches(selector)||n.querySelector(selector));
  const state={start:Date.now(),initialPaths:target.querySelectorAll(selector).length,mutations:0};
  const collect=records=>{for(const r of records){
    if(r.type==='attributes'&&r.target.matches(selector)||r.type==='childList'&&
       [...r.addedNodes,...r.removedNodes].some(containsPath))state.mutations++;
  }};
  const observer=new MutationObserver(collect);
  observer.observe(target,{childList:true,subtree:true,attributes:true});
  // Observe the document tree as well so replacing/removing the entire overlay cannot
  // silently invalidate the guard. No other DOM changes are used as ink proof.
  const overlay='[data-testid=board-preview-overlay]';
  const replacement=rs=>{for(const r of rs)if([...r.removedNodes,...r.addedNodes].some(n=>n.nodeType===1&&(n===target||n.contains(target)||n.matches(overlay)||n.querySelector(overlay))))state.mutations++;};
  const parentObserver=new MutationObserver(replacement);
  parentObserver.observe(document.documentElement,{childList:true,subtree:true});
  window.__S07_OTHER_INK=()=>{
    collect(observer.takeRecords());
    replacement(parentObserver.takeRecords());
    observer.disconnect();parentObserver.disconnect();delete window.__S07_OTHER_INK;
    return {...state,end:Date.now(),finalPaths:target.querySelectorAll(selector).length,continuous:target.isConnected&&document.querySelector('[data-testid=board-preview-overlay]')===target};
  };
}
export function finishOtherRoomInkGuard(){
  if(!window.__S07_OTHER_INK)throw Error('Missing isolation observer');
  return window.__S07_OTHER_INK();
}
function snapshot(s){
  // From the existing stable durable/browser comparison, not a local count.
  // stored() must still enforce contiguous retained revisions and unique ops.
  need(s&&time(s.head)&&hash(s.hash)&&distinct(s.elementIds)&&s.elementIds.every(x=>typeof x==='string'&&x.length>0),'SNAPSHOT_INVALID');
  return s;
}
function unchanged(a,b){snapshot(a);snapshot(b);need(a.head===b.head&&a.hash===b.hash&&same(a.elementIds,b.elementIds),'SCENE_CHANGED');}
function addedOne(before,after){snapshot(before);snapshot(after);need(after.head>before.head&&after.elementIds.length===before.elementIds.length+1&&before.elementIds.every(x=>after.elementIds.includes(x)),'STROKE_NOT_UNIQUE');return after.elementIds.find(x=>!before.elementIds.includes(x));}
function route(room,revision,evidence){
  const p=evidence?.permit;
  need(p?.workspace===room.workspace&&p.board===room.board,'ROOM_SCOPE_MISMATCH');
  const r=readRoomRoute(p);need(r&&r.owner===room.owner&&r.revision===revision,'ASSIGNMENT_MISMATCH');
  need(Array.isArray(evidence.joins)&&evidence.joins.length===3&&same(evidence.joins.map(x=>x.lane).sort(),lanes),'JOIN_COVERAGE_MISSING');
  for(const j of evidence.joins){need(j.origin===r.origin,'OWNER_ORIGIN_MISMATCH');requireJoinRoute(r,j);}
}
function member(room,revision,m,role){
  need(m?.role===role&&typeof m.context==='string'&&m.context.length>0&&typeof m.document==='string'&&m.document.length>0,'MEMBER_MISSING');
  route(room,revision,m);return m;
}
function otherRoomGuard(other,guards,start,end){
  need(Array.isArray(guards)&&guards.length===2,'ISOLATION_COVERAGE_MISSING');
  for(const m of other.members){const matches=guards.filter(g=>g.context===m.context&&g.document===m.document);
    need(matches.length===1,'ISOLATION_COVERAGE_MISSING');const g=matches[0];
    need(time(g.start)&&time(g.end)&&g.start<=start&&g.end>=end&&g.continuous===true&&g.initialPaths===0&&g.finalPaths===0&&g.mutations===0,'CROSS_ROOM_INK');
  }
}
function held(stroke,room,other){
  need(time(stroke.down)&&time(stroke.up)&&stroke.up>stroke.down,'STROKE_WINDOW_INVALID');
  // Original SCALE-06 criterion: two distinct SVG path updates within 5s,
  // while pointer remains down; no extra retries or late frames.
  const g=stroke.gate;
  need(g?.context===room.members[1].context&&g.document===room.members[1].document&&g.outcome==='passed'&&g.foreign===false&&time(g.startedAt)&&time(g.finishedAt)&&g.startedAt>=stroke.down&&g.finishedAt>=g.startedAt&&g.finishedAt-g.startedAt<=5000&&g.finishedAt<stroke.up&&Array.isArray(g.updatesAt)&&g.updatesAt.length===g.updates&&g.updates<=256&&g.updatesAt.filter(t=>time(t)&&t>=stroke.down&&t<=g.finishedAt).length>=2,'HELD_INK_MISSING');
  otherRoomGuard(other,stroke.otherGuards,stroke.down,stroke.up);
}
// Exactly two rooms, four ordinary members, sequential teacher->student held
// stroke then one saved stroke while that student is disconnected, per room.
// Future harness supplies observations from actual permits, Join completions,
// original held gate, guards and stable stored()/compare() reads. It is not
// enough to call this with simulated data to obtain a runtime/acceptance PASS.
export function verifyTwoRoomCriterion(rooms,rounds){
  need(Array.isArray(rooms)&&rooms.length===2&&same(rooms.map(r=>r.owner),['a','b'])&&Array.isArray(rounds)&&rounds.length===2,'ROOM_COUNT_INVALID');
  const scopes=rooms.map(r=>{
    need(/^[a-f0-9]{32}$/.test(r.workspace)&&!/^0+$/.test(r.workspace)&&/^board-[a-f0-9]{32}$/.test(r.board)&&!/^board-0+$/.test(r.board),'ROOM_SCOPE_INVALID');return r.workspace+'|'+r.board;
  });
  need(distinct(scopes),'ROOM_SCOPE_DUPLICATE');
  const revision=createHash('sha256').update('tas-static-room-routing:v1\n'+rooms.map(r=>r.workspace+'|'+r.board+'|'+r.owner).sort().join('\n')).digest('hex');
  const members=[];for(const room of rooms){need(Array.isArray(room.members)&&room.members.length===2,'MEMBER_MISSING');for(const [i,role] of roles.entries())members.push(member(room,revision,room.members[i],role));}
  need(distinct(members.map(m=>m.context))&&distinct(members.map(m=>m.document)),'MEMBER_DUPLICATE');
  const states=rooms.map(r=>{const s=snapshot(r.initial);need(s.head===0&&s.elementIds.length===0,'ROOM_NOT_EMPTY');return s;});
  let previousRoundEnd=0;
  for(let i=0;i<2;i++){
    const room=rooms[i],other=rooms[1-i],r=rounds[i];need(r?.owner===room.owner,'ROUND_ORDER_INVALID');
    const {online,offline,reconnect}=r;
    need(online.down>=previousRoundEnd,'ROUND_ORDER_INVALID');held(online,room,other);unchanged(states[i],online.before);unchanged(states[1-i],online.otherBefore);unchanged(online.otherBefore,online.otherAfter);
    const added=addedOne(online.before,online.after);
    need(online.gate.heldElementIdHash===createHash('sha256').update(added).digest('hex'),'HELD_ELEMENT_MISMATCH');
    need(online.after.elementIds.every(x=>!states[1-i].elementIds.includes(x)),'CROSS_ROOM_ELEMENT');
    need(time(offline.down)&&time(offline.up)&&offline.down>=online.up&&offline.up>offline.down,'STROKE_WINDOW_INVALID');
    otherRoomGuard(other,offline.otherGuards,offline.down,offline.up);
    unchanged(online.after,offline.before);unchanged(online.otherAfter,offline.otherBefore);unchanged(offline.otherBefore,offline.otherAfter);addedOne(offline.before,offline.after);
    need(offline.after.elementIds.every(x=>!states[1-i].elementIds.includes(x)),'CROSS_ROOM_ELEMENT');
    const student=room.members[1];
    need(time(reconnect.closedAt)&&time(reconnect.joinedAt)&&reconnect.closedAt>=online.up&&reconnect.closedAt<=offline.down&&reconnect.joinedAt>offline.up&&reconnect.context===student.context&&reconnect.document===student.document&&time(reconnect.previousJoins)&&time(reconnect.currentJoins)&&reconnect.previousJoins>0&&reconnect.currentJoins>reconnect.previousJoins,'RECONNECT_NOT_OBSERVED');
    route(room,revision,reconnect);
    need(reconnect.disconnectedScene?.hash===online.after.hash&&same(reconnect.disconnectedScene.elementIds,online.after.elementIds),'DISCONNECTED_SCENE_CHANGED');
    unchanged(offline.after,reconnect.recovered);unchanged(offline.otherAfter,reconnect.otherAfter);
    previousRoundEnd=reconnect.joinedAt;
    states[i]=reconnect.recovered;states[1-i]=reconnect.otherAfter;
  }
  return Object.freeze({status:'CRITERION_MATCH',rooms:2,members:4,strokes:4,reconnects:2,runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN'});
}
