// Isolated static room-owner contract. The permit remains an opaque credential;
// only the server verifies its signature and authorization.
const origins=Object.freeze({a:'http://127.0.0.1:18081',b:'http://127.0.0.1:18082'});
function denied(){const e=new Error('Room route mismatch');e.denied=true;return e;}
export function readRoomRoute(permit){
  const r=permit?.route;
  if(r===undefined||r===null)return null;
  if(typeof r!=='object'||Array.isArray(r)||typeof r.owner!=='string'||!Object.hasOwn(origins,r.owner)||
    r.origin!==origins[r.owner]||typeof r.revision!=='string'||!/^[a-f0-9]{64}$/.test(r.revision))throw denied();
  return Object.freeze({owner:r.owner,origin:r.origin,revision:r.revision});
}
export function selectRoomRoute(permit,fallback,isolated){
  const route=readRoomRoute(permit);
  if(route&&!isolated)throw denied();
  return {route,origin:route?.origin??fallback};
}
export function requireStableRoute(initial,permit){
  const next=readRoomRoute(permit);
  if(initial===null?next!==null:!next||next.owner!==initial.owner||next.origin!==initial.origin||next.revision!==initial.revision)throw denied();
  return next;
}
export function requireJoinRoute(route,joined){
  if(route?joined?.routeOwner!==route.owner||joined?.routeRevision!==route.revision:
    joined?.routeOwner!=null||joined?.routeRevision!=null)throw denied();
}
// Ordinary permit renewal is the only source of new credentials. Preserve the
// original assignment across every reconnect; never switch a live scene to a
// different owner or silently downgrade to the legacy path.
export function bindRoomRoute(permit,fallback,isolated,renewPermit){
  const {route,origin}=selectRoomRoute(permit,fallback,isolated);
  if(route&&typeof renewPermit!=='function')throw denied();
  return {url:origin,renewPermit:typeof renewPermit==='function'?async()=>{
    const next=await renewPermit();requireStableRoute(route,next);return next;
  }:renewPermit};
}
