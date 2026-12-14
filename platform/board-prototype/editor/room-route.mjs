// Isolated static room-owner contract. The permit remains an opaque credential;
// only the server verifies its signature and authorization.
const origins=Object.freeze({a:'http://127.0.0.1:18081',b:'http://127.0.0.1:18082'});
function denied(){const e=new Error('Room route mismatch');e.denied=true;return e;}
export function readRoomRoute(permit){
  const r=permit?.route;
  if(r===undefined||r===null)return null;
  if(typeof r!=='object'||Array.isArray(r)||typeof r.owner!=='string'||!Object.hasOwn(origins,r.owner)||
    r.origin!==origins[r.owner]||typeof r.revision!=='string'||!/^[a-f0-9]{64}$/.test(r.revision))throw denied();
  const planned=r.generation!==undefined&&r.generation!==null;
  if(planned&&(!Number.isSafeInteger(r.generation)||r.generation<1||
      (r.generation===1?r.cutoverHead!=null:!Number.isSafeInteger(r.cutoverHead)||r.cutoverHead<0)))throw denied();
  if(!planned&&r.cutoverHead!=null)throw denied();
  return Object.freeze({owner:r.owner,origin:r.origin,revision:r.revision,
    ...(planned?{generation:r.generation,cutoverHead:r.cutoverHead??null}:{})});
}
export function selectRoomRoute(permit,fallback,isolated){
  const route=readRoomRoute(permit);
  if(route&&!isolated)throw denied();
  return {route,origin:route?.origin??fallback};
}
export function requireStableRoute(initial,permit){
  const next=readRoomRoute(permit);
  if(initial===null?next!==null:!next||next.owner!==initial.owner||next.origin!==initial.origin||next.revision!==initial.revision||next.generation!==initial.generation||next.cutoverHead!==initial.cutoverHead)throw denied();
  return next;
}
export function requireJoinRoute(route,joined){
  if(route?joined?.routeOwner!==route.owner||joined?.routeRevision!==route.revision||(joined?.routeGeneration??undefined)!==route.generation:
    joined?.routeOwner!=null||joined?.routeRevision!=null||joined?.routeGeneration!=null)throw denied();
}
// Only an explicit isolated forward transition can change the owner.
export function requirePlannedHandoff(previous,next){
  const before=readRoomRoute(previous),after=readRoomRoute(next);
  if(!before?.generation||!after?.generation||after.generation!==before.generation+1||
    after.owner===before.owner||after.revision===before.revision||!Number.isSafeInteger(after.cutoverHead)||
    previous.workspace!==next.workspace||previous.board!==next.board||(previous.role??'editor')!==(next.role??'editor')||
    previous.keyVersion!==1||next.keyVersion!==1||previous.sceneKey!==next.sceneKey||
    typeof previous.actor!=='string'||!previous.actor||previous.actor!==next.actor||
    typeof previous.membership!=='string'||!previous.membership||previous.membership!==next.membership||
    typeof next.token!=='string'||!next.token||next.token===previous.token||
    !Number.isSafeInteger(next.expiresAt)||next.expiresAt*1000<=Date.now())throw denied();
  return after;
}
// Ordinary permit renewal is the only source of new credentials. Preserve the
// original assignment across every reconnect; never switch a live scene to a
// different owner or silently downgrade to the legacy path.
export function bindRoomRoute(permit,fallback,isolated,renewPermit){
  const {route,origin}=selectRoomRoute(permit,fallback,isolated);
  if(route&&typeof renewPermit!=='function')throw denied();
  let active=route;
  return {url:origin,renewPermit:typeof renewPermit==='function'?async()=>{
    const next=await renewPermit();requireStableRoute(active,next);
    if(active?.generation&&(next.actor!==permit.actor||next.membership!==permit.membership))throw denied();
    return next;
  }:renewPermit,...(route?.generation?{requestHandoffPermit:async(previous,minHead)=>{
    requireStableRoute(active,previous);
    const next=await renewPermit(),target=requirePlannedHandoff(previous,next);
    if(!Number.isSafeInteger(minHead)||target.cutoverHead<minHead)throw denied();
    active=target;return next;
  }}:{})};
}
