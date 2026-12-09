// SCALE-06 synthetic protocol client: one bounded lifecycle for every lane/RPC.
// No server permission changes; no automatic retry of any dispatched operation.
export const PERMIT_HEADROOM_MS=15000;
export const BURST_LEASE_MS=65000; // 3*(5s publish+5s read)+10s commit+5s clear+5s read+15s headroom
export const OPERATIONS=Object.freeze({
  'preview:wait':Object.freeze({lane:'reader',timeout:5000}),
  'preview':Object.freeze({lane:'reader',timeout:5000}),
  'preview:publish':Object.freeze({lane:'writer',timeout:5000}),
  'submit':Object.freeze({lane:'durable',timeout:10000}),
  'replay':Object.freeze({lane:'durable',timeout:10000}),
  'checkpoint':Object.freeze({lane:'durable',timeout:10000}),
  'file:get':Object.freeze({lane:'durable',timeout:10000}),
  'file:put':Object.freeze({lane:'durable',timeout:10000})
});
const lanes=['durable','reader','writer'];
const kind=e=>e?.denied===true?'access-denied':e?.name==='AbortError'?'cancelled':/timed out/i.test(String(e?.message??''))?'timeout':'other';
const closeBundle=b=>{for(const name of lanes)b?.links?.[name]?.close();};
function ttl(b,now){const exp=b?.permit?.expiresAt;return Number.isSafeInteger(exp)?exp*1000-now:null;}
export async function settleAll(promises){
  const settled=await Promise.allSettled(promises);
  const failed=settled.find(x=>x.status==='rejected');
  if(failed)throw failed.reason;
  return settled.map(x=>x.value);
}
export function createScale06Session({open,now=Date.now,onEvent=()=>{}}){
  let active=false,busy=false,terminal=null,bundle=null,lastPermit=null,controller=null,generation=0;
  const readyFor=(minimum=PERMIT_HEADROOM_MS)=>active&&!terminal&&!!bundle&&
    lanes.every(name=>bundle.links?.[name]?.connected)&&ttl(bundle,now())>=minimum;
  function retire(){const old=bundle;bundle=null;generation++;closeBundle(old);}
  function stop(){active=false;controller?.abort();retire();}
  async function exclusive(fn){
    if(terminal)throw terminal;
    if(busy)throw Error('Concurrent protocol session operation');
    busy=true;controller=new AbortController();
    try{return await fn(controller.signal);}
    finally{busy=false;controller=null;}
  }
  async function ensure(minimum,signal){
    if(!active)throw Error('Protocol session is not open');
    signal.throwIfAborted();
    if(readyFor(minimum))return false;
    const began=now();retire();
    let next;
    try{
      next=await open(minimum,signal);
      signal.throwIfAborted();
      if(!active)throw Error('Protocol session closed during renewal');
      const p=next?.permit;
      if(!p||typeof p.token!=='string'||!p.token||p.keyVersion!==1||!p.sceneKey||!p.workspace||!p.board||p.role!=='editor'||
          (lastPermit&&['workspace','board','role','keyVersion','sceneKey'].some(k=>p[k]!==lastPermit[k]))){
        terminal=Error('Protocol permit scope, role or key changed');throw terminal;
      }
      if(!lanes.every(name=>next.links?.[name]?.connected)||ttl(next,now())<minimum||ttl(next,now())===null)
        throw Error('Fresh protocol permit or connection unavailable');
      bundle=next;lastPermit=p;generation++;
      onEvent({operation:'renew',ok:true,elapsedMs:now()-began,remainingTtlMs:ttl(bundle,now()),generation});
      return true;
    }catch(error){
      closeBundle(next);retire();
      if(error?.denied===true)terminal=error;
      onEvent({operation:'renew',ok:false,stage:'renewal',kind:kind(error),elapsedMs:now()-began,generation});
      throw error;
    }
  }
  function prepare(minimum=PERMIT_HEADROOM_MS){
    if(!Number.isSafeInteger(minimum)||minimum<PERMIT_HEADROOM_MS||minimum>BURST_LEASE_MS)throw Error('Invalid protocol lease budget');
    return exclusive(signal=>ensure(minimum,signal));
  }
  async function connect(){
    if(active)throw Error('Protocol session already open');
    if(terminal)throw terminal;
    active=true;
    try{await prepare();}
    catch(error){stop();throw error;}
  }
  function request(operation,payload,{lease}={}){
    const spec=Object.hasOwn(OPERATIONS,operation)?OPERATIONS[operation]:null;
    if(!spec)throw Error('Unsupported protocol session operation');
    return exclusive(async signal=>{
      const started=now(),initialTtlMs=ttl(bundle,started);
      let stage='readiness',dispatchAt=null,dispatchTtlMs=null,renewed=false;
      try{
        if(lease!==undefined){
          // A prepared drawing burst must never tear down a publisher while
          // peers are reading that frame. Fail rather than replaying a stroke.
          if(lease!==generation||!readyFor())throw Error('Prepared room lease expired or disconnected');
        }else renewed=await ensure(PERMIT_HEADROOM_MS,signal);
        signal.throwIfAborted();
        if(!readyFor())throw Error('Fresh protocol permit unavailable at dispatch');
        dispatchAt=now();dispatchTtlMs=ttl(bundle,dispatchAt);stage='dispatch';
        const value=await bundle.links[spec.lane].request(operation,payload,spec.timeout);
        signal.throwIfAborted();
        onEvent({operation,ok:true,renewed,elapsedMs:now()-started,dispatchTtlMs,requestMs:now()-dispatchAt,generation});
        return value;
      }catch(error){
        const ended=now();
        onEvent({operation,ok:false,stage,kind:kind(error),initialTtlMs,dispatchTtlMs,remainingTtlMs:ttl(bundle,ended),
          elapsedMs:ended-started,requestMs:dispatchAt===null?null:ended-dispatchAt,renewed,generation});
        if(error?.denied===true)terminal=error;
        // Never retry a denied request or ambiguous write. The caller must
        // fail the workload and preserve its last verified durable cursor.
        retire();throw error;
      }
    });
  }
  return {connect,prepare,request,disconnect:stop,readyFor,get generation(){return generation;},
    get key(){if(!bundle)throw Error('Protocol session not ready');return bundle.key;}};
}
// Recheck all members after the slowest renewal. Only readiness is repeated,
// never an already dispatched operation. The bounded lease covers a whole ink
// burst and clear; durable replay afterwards uses the ordinary per-RPC guard.
export async function prepareScale06Room(sessions){
  if(!Array.isArray(sessions)||sessions.length<1||sessions.length>4||new Set(sessions).size!==sessions.length)
    throw Error('Invalid protocol room membership');
  for(let pass=0;pass<3;pass++){
    await settleAll(sessions.map(session=>session.prepare(BURST_LEASE_MS)));
    if(sessions.every(session=>session.readyFor(BURST_LEASE_MS)))
      return new Map(sessions.map(session=>[session,session.generation]));
  }
  throw Error('Room could not establish a bounded common permit lease');
}
