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
// One scoped, in-flight issuance, never a cache of completed permits.
// Waiting callers are bounded independently of the owner's HTTP deadline.
export const MAX_SESSION_WAITERS=8;
export const SESSION_WAIT_MS=20000;
const waitDeadline=()=>AbortSignal.timeout(SESSION_WAIT_MS);
const validateMinimum=minimum=>{
  if(!Number.isSafeInteger(minimum)||minimum<PERMIT_HEADROOM_MS||minimum>BURST_LEASE_MS)
    throw Error('Invalid protocol lease budget');
};
const invariant=message=>Object.assign(Error(message),{terminal:true});
function awaitFlight(promise,signal,deadline){
  const combined=signal?AbortSignal.any([signal,deadline]):deadline;
  return new Promise((resolve,reject)=>{
    const cancel=()=>{cleanup();reject(combined.reason);};
    const cleanup=()=>combined.removeEventListener('abort',cancel);
    if(combined.aborted){reject(combined.reason);return;}
    combined.addEventListener('abort',cancel,{once:true});
    promise.then(value=>{cleanup();resolve(value);},error=>{cleanup();reject(error);});
  });
}
export function createScale06PermitFlight({acquireIdentity,issuePermit,now=Date.now,onStage=()=>{},waitSignal=waitDeadline}){
  let flight=null,lastSubject=null,lastPermit=null,terminal=null,waiters=0;
  async function issue(minimum,signal){
    const identityMinimum=Math.max(30000,minimum+PERMIT_HEADROOM_MS);
    onStage('identity');
    const identity=await acquireIdentity(identityMinimum,signal);
    signal?.throwIfAborted();
    if(!identity||typeof identity.token!=='string'||!identity.token||typeof identity.subject!=='string'||!identity.subject||
        (lastSubject!==null&&identity.subject!==lastSubject))
      throw invariant('Protocol identity changed or unavailable');
    if(!Number.isSafeInteger(identity.expiresAt)||identity.expiresAt-now()<=identityMinimum)
      throw Error('Authenticated session has insufficient remaining lifetime');
    lastSubject=identity.subject;onStage('permit');
    const p=await issuePermit(identity,signal);
    signal?.throwIfAborted();
    if(!p||typeof p.token!=='string'||!p.token||p.keyVersion!==1||!p.sceneKey||!p.workspace||!p.board||p.role!=='editor'||
        (lastPermit&&['workspace','board','role','keyVersion','sceneKey'].some(k=>p[k]!==lastPermit[k])))
      throw invariant('Protocol permit scope, role or key changed');
    if(!Number.isSafeInteger(p.expiresAt)||p.expiresAt*1000>identity.expiresAt||p.expiresAt*1000-now()<minimum)
      throw Error('Fresh protocol permit or connection unavailable');
    lastPermit=p;return p;
  }
  async function renew(minimum,signal){
    validateMinimum(minimum);signal?.throwIfAborted();
    if(terminal)throw terminal;
    if(flight){
      if(waiters>=MAX_SESSION_WAITERS)throw Error('Protocol permit wait queue full');
      waiters++;
      try{
        const p=await awaitFlight(flight,signal,waitSignal());
        signal?.throwIfAborted();
        if(p.expiresAt*1000-now()<minimum)throw Error('Shared protocol permit has insufficient remaining lifetime');
        return p;
      }finally{waiters--;}
    }
    // Start synchronously to preserve deterministic stage visibility. The
    // async issue function cannot resolve before this flight is published.
    const current=issue(minimum,signal);
    flight=current;
    try{return await current;}
    catch(error){if(error?.denied===true||error?.terminal===true)terminal=error;throw error;}
    finally{if(flight===current)flight=null;}
  }
  return {renew};
}
export function createScale06Session({acquireIdentity,issuePermit,openTransport,now=Date.now,onEvent=()=>{},waitSignal=waitDeadline}){
  let active=false,busy=false,terminal=null,bundle=null,controller=null,generation=0;
  let identityState='idle',permitState='empty',transportState='closed';
  const queue=[];
  let renewalStage='identity';
  const permits=createScale06PermitFlight({acquireIdentity,issuePermit,now,waitSignal,onStage:stage=>{
    renewalStage=stage;
    if(stage==='identity')identityState='acquiring';
    else{identityState='ready';permitState='issuing';}
  }});
  const state=()=>Object.freeze({active,busy,terminal:!!terminal,identity:identityState,permit:permitState,transport:transportState,generation});
  const readyFor=(minimum=PERMIT_HEADROOM_MS)=>active&&!terminal&&!!bundle&&
    identityState==='ready'&&permitState==='ready'&&transportState==='ready'&&
    lanes.every(name=>bundle.links?.[name]?.connected)&&ttl(bundle,now())>=minimum;
  function retire(){const old=bundle;bundle=null;generation++;closeBundle(old);transportState='closed';}
  function stop(){active=false;controller?.abort();rejectQueue(new DOMException('Session disconnected','AbortError'));retire();identityState='idle';permitState='empty';}
  function failClosed(error,stage){
    if(error?.denied===true||error?.terminal===true)terminal=error;
    retire();
    if(!active)return;
    if(stage==='identity')identityState='failed';
    permitState=terminal?'denied':stage==='permit'?'failed':'empty';
    transportState=stage==='transport'||stage==='dispatch'?'failed':'closed';
  }
  function rejectQueue(error){
    for(const entry of queue.splice(0)){entry.cleanup();entry.reject(error);}
  }
  async function execute(fn,queuedGeneration){
    busy=true;controller=new AbortController();
    try{return await fn(controller.signal,queuedGeneration);}
    catch(error){rejectQueue(error);throw error;}
    finally{
      busy=false;controller=null;
      const next=queue.shift();
      if(next){
        next.cleanup();
        if(!active||terminal){next.reject(terminal??Error('Protocol session is not open'));rejectQueue(terminal??Error('Protocol session is not open'));}
        else execute(next.fn,next.generation).then(next.resolve,next.reject);
      }
    }
  }
  function exclusive(fn){
    if(terminal)return Promise.reject(terminal);
    if(!active)return Promise.reject(Error('Protocol session is not open'));
    if(!busy)return execute(fn,undefined);
    if(queue.length>=MAX_SESSION_WAITERS)return Promise.reject(Error('Protocol session wait queue full'));
    return new Promise((resolve,reject)=>{
      const deadline=waitSignal();
      const entry={fn,resolve,reject,generation,cleanup:()=>deadline.removeEventListener('abort',expire)};
      function expire(){
        const index=queue.indexOf(entry);
        if(index!==-1)queue.splice(index,1);
        entry.cleanup();reject(deadline.reason);
      }
      if(deadline.aborted){reject(deadline.reason);return;}
      queue.push(entry);deadline.addEventListener('abort',expire,{once:true});
    });
  }
  async function ensure(minimum,signal,queuedGeneration){
    if(!active)throw Error('Protocol session is not open');
    signal.throwIfAborted();
    if(readyFor(minimum))return false;
    // A caller waiting through a completed renewal cannot initiate a second
    // one in the same batch just because it requested more headroom.
    if(queuedGeneration!==undefined&&queuedGeneration!==generation)
      throw Error('Shared protocol permit has insufficient remaining lifetime');
    const began=now();let stage='identity',next;
    try{
      const p=await permits.renew(minimum,signal);
      signal.throwIfAborted();
      permitState='ready';
      // The current protocol binds the permit at join. Keep exactly three
      // lanes and close the previous generation before opening its replacement.
      stage='transport';retire();transportState='connecting';
      next=await openTransport(p,signal);
      signal.throwIfAborted();
      if(!active)throw Error('Protocol session closed during renewal');
      if(!lanes.every(name=>next?.links?.[name]?.connected)||p.expiresAt*1000-now()<minimum)
        throw Error('Fresh protocol permit or connection unavailable');
      bundle={...next,permit:p};generation++;transportState='ready';
      onEvent({operation:'renew',ok:true,elapsedMs:now()-began,remainingTtlMs:ttl(bundle,now()),generation});
      return true;
    }catch(error){
      if(stage!=='transport')stage=renewalStage;
      closeBundle(next);failClosed(error,stage);
      onEvent({operation:'renew',ok:false,stage,kind:kind(error),elapsedMs:now()-began,generation});
      throw error;
    }
  }
  function prepare(minimum=PERMIT_HEADROOM_MS){
    validateMinimum(minimum);
    return exclusive((signal,queuedGeneration)=>ensure(minimum,signal,queuedGeneration));
  }
  async function connect(){
    if(active||busy)throw Error('Protocol session already open or closing');
    if(terminal)throw terminal;
    active=true;
    try{await prepare();}
    catch(error){stop();throw error;}
  }
  function request(operation,payload,{lease,heldDeadlineMs}={}){
    const spec=Object.hasOwn(OPERATIONS,operation)?OPERATIONS[operation]:null;
    if(!spec)throw Error('Unsupported protocol session operation');
    if(heldDeadlineMs!==undefined&&(operation!=='preview:publish'||lease===undefined||!Number.isFinite(heldDeadlineMs)))
      return Promise.reject(Error('Invalid held preview deadline'));
    return exclusive(async (signal,queuedGeneration)=>{
      const started=now(),initialTtlMs=ttl(bundle,started);
      let stage='readiness',dispatchAt=null,dispatchTtlMs=null,renewed=false,preparing=false;
      try{
        if(lease!==undefined){
          if(lease!==generation||!readyFor())throw Error('Prepared room lease expired or disconnected');
        }else{
          preparing=true;renewed=await ensure(PERMIT_HEADROOM_MS,signal,queuedGeneration);preparing=false;
        }
        signal.throwIfAborted();
        if(!readyFor())throw Error('Fresh protocol permit unavailable at dispatch');
        dispatchAt=now();dispatchTtlMs=ttl(bundle,dispatchAt);stage='dispatch';
        const timeout=heldDeadlineMs===undefined?spec.timeout:Math.min(spec.timeout,Math.floor(heldDeadlineMs-dispatchAt));
        if(timeout<1)throw Error('Held preview missed its read deadline');
        const value=await bundle.links[spec.lane].request(operation,payload,timeout);
        signal.throwIfAborted();
        onEvent({operation,ok:true,renewed,elapsedMs:now()-started,dispatchTtlMs,requestMs:now()-dispatchAt,generation});
        return value;
      }catch(error){
        const ended=now();
        onEvent({operation,ok:false,stage,kind:kind(error),initialTtlMs,dispatchTtlMs,remainingTtlMs:ttl(bundle,ended),
          elapsedMs:ended-started,requestMs:dispatchAt===null?null:ended-dispatchAt,renewed,generation});
        // ensure() already retired its failed generation. Preserve the exact
        // failed phase and never replay a dispatched operation automatically.
        if(!preparing)failClosed(error,stage);
        throw error;
      }
    });
  }
  return {connect,prepare,request,disconnect:stop,readyFor,get generation(){return generation;},get state(){return state();},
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
