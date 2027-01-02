// Persistent browser credentials stay in an HttpOnly cookie. Access tokens remain in memory.
export function createBrowserSession(apiOrigin, role) {
  const enabled = apiOrigin === location.origin;
  let current = null, pending = null, timer, renewAt = 0, version = 0;
  let onRenew = () => {}, onEnd = () => {}, onUnavailable = () => {};
  const path = apiOrigin + '/api/v1/' + role + '-sessions/';
  function schedule(delay) {
    clearTimeout(timer);
    const expected = version;
    timer = setTimeout(() => restore().catch(() => {
      if (version === expected) schedule(30000);
    }), delay);
  }
  function accept(session) {
    current = session;
    if (enabled) {
      const now = Date.now();
      const remaining = new Date(session.expiresAt).getTime() - now;
      const delay = Math.max(1000, remaining - Math.min(30000, remaining * 0.15));
      renewAt = now + delay;
      schedule(delay);
    }
  }
  function stop() {
    version++;
    clearTimeout(timer);
    current = null;
    pending = null;
  }
  function account(session) {
    return role === 'teacher'
      ? [session.teacherId, session.workspaceId, session.workspaceRole].join('/')
      : [session.student?.id, session.student?.workspaceId].join('/');
  }
  async function readCurrent() {
    const response = await fetch(path + 'current', {credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(10000)});
    if (!response.ok && response.status !== 401) throw new Error('Не удалось восстановить вход. Повторите попытку.');
    return response.status === 204 || response.status === 401 ? null : response.json();
  }
  // An optional UI capability check must not end a working bearer-session login
  // just because the browser did not keep its persistent cookie.
  async function previewCurrent() {
    if(!enabled || !current) return null;
    const expected=current;
    try {
      const restored=await readCurrent();
      return current===expected && restored && account(restored)===account(expected)?restored:null;
    } catch {return null;}
  }
  function restore() {
    if (!enabled) return Promise.resolve(null);
    if (pending) return pending;
    const expected = version;
    const operation = readCurrent()
      .then(session => {
        if (version !== expected) return null;
        if (session && current && account(session) !== account(current)) {
          stop();
          onEnd();
          return null;
        }
        if (session) { accept(session); onRenew(session); }
        else if (current) { stop(); onEnd(); }
        return session;
      }).catch(error => {
        if(version===expected) onUnavailable();
        throw error;
      }).finally(() => { if (pending === operation) pending = null; });
    pending = operation;
    return operation;
  }
  async function fresh() {
    if (enabled && current && Date.now() >= renewAt) await restore();
  }
  function watch(renew, end, unavailable = () => {}) { onRenew = renew; onEnd = end; onUnavailable = unavailable; }
  return {enabled, accept, stop, restore, previewCurrent, fresh, watch};
}

// Keep the sign-in form hidden until the server confirms there is no session.
export function startCabinetSession(browserSession, {loading, status, retry, login, enter}) {
  async function start() {
    retry.hidden = true;
    status.textContent = 'Открываем кабинет…';
    let session;
    try {
      session = await browserSession.restore();
    } catch {
      status.textContent = 'Не удалось проверить вход. Повторите попытку.';
      retry.hidden = false;
      return;
    }
    if (!session) login.hidden = false;
    else await enter(session);
    loading.hidden = true;
  }
  retry.addEventListener('click', start);
  return start();
}

// Authenticated, read-only cabinet data hints. Existing session owner remains
// the only credential source. SSE is a local post-commit hint; the bounded
// revision GET covers missed hints, proxy/reconnect and multi-replica delivery.
// Never navigate, confirm, remount or clear another caller's draft here.
export function startCabinetSync({role,scope,route,fresh,getToken,subscribe,refresh,requestFetch=fetch,
    doc=document,origin=location.origin,marker=true,interval=15000}={}) {
  if(!['teacher','student'].includes(role)||!marker||doc.querySelector?.('meta[name="tas-telegram-sync"][content="1"]')===null)
    return ()=>{};
  if(new URL(origin).origin!==origin||origin!==location.origin)return ()=>{};
  const base=origin+'/api/v1/'+role+'/telegram/sync/';
  let current=null,revision=0n,applied=new Map(),session=null,pollTimer,streamTimer,retry=2000,
    polling=false,refreshing=false,disposed=false,disabled=false,lastRoute=null;
  const active=state=>!disposed&&session===state&&!state.signal.aborted&&scope()===current&&!doc.hidden;
  function stop(){session?.abort();session=null;clearTimeout(pollTimer);clearTimeout(streamTimer);pollTimer=streamTimer=undefined;polling=false;refreshing=false;}
  async function headers(state){await fresh();if(!active(state))throw new Error('Scope changed');const token=getToken();if(typeof token!=='string'||!token)throw new Error('Session unavailable');return {Authorization:'Bearer '+token};}
  async function apply(state){
    const view=route();if(!active(state)||disabled||refreshing||typeof view!=='string'||revision<=0n||applied.get(view)===revision)return;
    refreshing=true;const wanted=revision,identity=current;
    try{if(await refresh(view)&&active(state)&&scope()===identity&&route()===view)applied.set(view,wanted);}
    catch{/* read failure: preserve prior data and retry only at the bounded check */}
    finally{if(session===state)refreshing=false;}
  }
  function schedulePoll(state,delay=interval){
    if(!active(state)||disabled)return;clearTimeout(pollTimer);pollTimer=setTimeout(()=>void check(state),delay);
  }
  async function check(state){
    if(!active(state)||disabled||polling)return;polling=true;clearTimeout(pollTimer);
    try{
      const response=await requestFetch(base+'revision',{headers:await headers(state),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.any([state.signal,AbortSignal.timeout(6000)])});
      if(!active(state))return;
      if([401,403,404].includes(response.status)){disabled=true;stop();return;}
      if(!response.ok)throw new Error('Revision unavailable');
      const body=await response.json();if(!active(state)||typeof body?.revision!=='string'||!/^\d{1,19}$/.test(body.revision))return;
      const next=BigInt(body.revision);if(next>revision)revision=next;
      await apply(state);
    }catch{/* no disruptive error notice or credential exposure on a background read */}
    finally{if(session===state){polling=false;schedulePoll(state);}}
  }
  async function stream(state){
    if(!active(state)||disabled)return;
    try{
      const response=await requestFetch(base+'events',{headers:{...await headers(state),Accept:'text/event-stream'},cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.any([state.signal,AbortSignal.timeout(70000)])});
      if(!active(state))return;
      if([401,403,404].includes(response.status)){disabled=true;stop();return;}
      if(!response.ok||!response.body||!response.headers.get('content-type')?.startsWith('text/event-stream'))throw new Error('Event stream unavailable');
      retry=2000;const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
      try{while(active(state)){
        const {value,done}=await reader.read();if(done)break;
        buffer+=decoder.decode(value,{stream:true});if(buffer.length>4096)throw new Error('Unexpected stream frame');
        let i;while((i=buffer.indexOf('\n\n'))!==-1){const frame=buffer.slice(0,i);buffer=buffer.slice(i+2);if(frame==='data: changed')schedulePoll(state,100);}
      }}finally{void reader.cancel().catch(()=>{});}
    }catch{/* revisions remain durable; poll fallback remains active */}
    finally{if(active(state)&&!disabled){streamTimer=setTimeout(()=>void stream(state),retry);retry=Math.min(30000,retry*2);}}
  }
  function reconcile(){
    if(disposed)return;const next=scope();if(next!==current){stop();current=next;revision=0n;applied=new Map();retry=2000;disabled=false;lastRoute=null;}
    if(!next||doc.hidden){stop();return;}
    if(disabled)return;
    if(!session){session=new AbortController();const state=session;void check(state);void stream(state);}
    const view=route();if(view!==lastRoute){lastRoute=view;if(session)void apply(session);}
  }
  const off=subscribe(reconcile);doc.addEventListener('visibilitychange',reconcile);reconcile();
  return ()=>{disposed=true;stop();off();doc.removeEventListener('visibilitychange',reconcile);};
}
