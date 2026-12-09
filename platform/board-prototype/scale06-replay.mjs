// Isolated SCALE-06 protocol harness only. Never retry a denied operation.
// Maintain the existing 15-second renewal headroom at the point of each
// durable replay request, not just at the beginning of a drawing round.
export const PROTOCOL_PERMIT_HEADROOM_MS=15000;
export const REPLAY_TIMEOUT_MS=10000;
function remaining(p,now){
  const exp=p.permit?.expiresAt;
  return Number.isSafeInteger(exp)?exp*1000-now:null;
}
export function protocolNeedsRenewal(p,now=Date.now()){
  const ttl=remaining(p,now);
  return !p.links||ttl===null||ttl<PROTOCOL_PERMIT_HEADROOM_MS||
    !p.links.durable?.connected||!p.links.reader?.connected||!p.links.writer?.connected;
}
export async function readScale06ReplayPage(p,renew,{now=Date.now,onFailure=()=>{}}={}){
  const initialAt=now(),initialTtlMs=remaining(p,initialAt),initialPermit=p.permit;
  let stage='renewal',dispatchTtlMs=null,dispatchAt=null;
  try{
    if(protocolNeedsRenewal(p,initialAt))await renew();
    stage='readiness';
    const at=now();
    if(protocolNeedsRenewal(p,at))throw Error('Fresh protocol permit or connection unavailable before replay');
    // Preserve the actual last verified cursor. No fallback to a snapshot,
    // fabricated catch-up, TTL extension, or suppressed authorization failure.
    stage='replay';dispatchAt=at;dispatchTtlMs=remaining(p,at);
    return await p.links.durable.request('replay',{after:p.after},REPLAY_TIMEOUT_MS);
  }catch(error){
    const ended=now();
    onFailure({stage,after:p.after,initialTtlMs,dispatchTtlMs,remainingTtlMs:remaining(p,ended),
      elapsedMs:ended-initialAt,requestMs:dispatchAt===null?null:ended-dispatchAt,
      renewed:p.permit!==initialPermit,kind:error?.denied===true?'access-denied':/timed out/i.test(String(error?.message??''))?'timeout':'other'});
    throw error;
  }
}
