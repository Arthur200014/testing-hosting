// SA-08: video only inside an explicit authenticated lesson. No credentials persist in the cabinet.
const lessonIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const zeroId='00000000-0000-0000-0000-000000000000';
const validId=id=>typeof id==='string'&&lessonIdPattern.test(id)&&id.toLowerCase()!==zeroId;
export const studentVideoLessonId=hash=>{
  const key=typeof hash==='string'&&hash.startsWith('#lesson-call=')?hash.slice(13):'';
  return validId(key)?key.toLowerCase():null;
};
const sessionOf=x=>x&&validId(x.id)&&Number.isSafeInteger(x.generation)&&x.generation>0
  ?{id:x.id,generation:x.generation}:null;
export function videoAvailability(x,role) {
  if(!x||x.available!==true||typeof x.canStart!=='boolean'||!('session' in x)||
     (x.session!==null&&!sessionOf(x.session))) return null;
  const session=sessionOf(x.session);
  const canStart=role==='teacher'&&x.canStart===true;
  // Older previews retain their exact contract and never expose an end-for-all action.
  if(!('state' in x)&&!('canEnd' in x)&&!('canJoin' in x))return {session,canStart};
  if(!['idle','starting','active','ending','ended','unavailable'].includes(x.state)||
     typeof x.canEnd!=='boolean'||typeof x.canJoin!=='boolean'||
     (['active','ending','ended'].includes(x.state)&&!session)||
     (x.state==='idle'&&session))return null;
  const isActive=x.state==='active';
  return {session,state:x.state,canStart:x.state==='idle'&&canStart,
    canEnd:role==='teacher'&&isActive&&x.canEnd,canJoin:isActive&&x.canJoin};
}
const sameSession=(a,b)=>a&&b&&a.id.toLowerCase()===b.id.toLowerCase()&&a.generation===b.generation;
const joinable=a=>!!a&&(a.state===undefined?!!a.session:a.canJoin===true);
const observedUnavailable=x=>x?.available===false&&x?.state==='unavailable'&&x.canStart===false&&
  x.canEnd===false&&x.canJoin===false&&(x.session===null||!!sessionOf(x.session));
const weakLinkCopy='Связь нестабильна. Попробуйте выключить камеру, чтобы лучше слышать друг друга.';
const weakLinkDelay=4000,recoveredLinkDelay=8000;
const recoveryCopy='Не получилось подключиться к звонку. Урок и доска остаются открыты. Проверьте связь, чтобы попробовать снова.';
const endCopy={
  ending:'Завершаем звонок для всех. Урок и доска остаются открыты.',
  endUnknown:'Не удалось подтвердить завершение звонка для всех. Проверьте состояние. Если связь ещё открыта, можете выйти только за себя.',
  ended:'Звонок завершён для всех. Урок и доска остаются открыты.'
};
function credentialOf(x) {
  const url=new URL(x?.url);
  if(url.protocol!=='wss:'||url.username||url.password||url.search||url.hash||
     typeof x.token!=='string'||x.token.length>4096||!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(x.token)||
     typeof x.expiresAt!=='string'||!(Date.parse(x.expiresAt)>Date.now())) throw new Error();
  return {url:url.href,token:x.token};
}
let sdkPromise;
function loadLiveKit(doc) {
  if(!sdkPromise){
    sdkPromise=new Promise((resolve,reject)=>{
      const script=doc.createElement('script');
      const timer=setTimeout(()=>{script.remove();reject(new Error());},12000);
      script.src=new URL('./lesson-video-livekit-2-18-6.mjs',import.meta.url).href;
      script.integrity='sha256-hKAFsu1a7WypbKez6fdqwagft6Bqs0cY4dhMdx6rEZs=';
      script.crossOrigin='anonymous';script.referrerPolicy='no-referrer';
      script.onload=()=>{clearTimeout(timer);script.remove();const sdk=doc.defaultView.LivekitClient;
        if(sdk?.Room&&sdk?.RoomEvent)resolve(sdk);else reject(new Error());};
      script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error());};
      doc.head.append(script);
    }).catch(e=>{sdkPromise=null;throw e;});
  }
  return sdkPromise;
}
function installStyle(doc) {
  if(doc.getElementById('tas-lesson-video-css'))return;
  const link=doc.createElement('link');
  link.id='tas-lesson-video-css';link.rel='stylesheet';
  link.href=new URL('./lesson-video-call.css',import.meta.url).href;
  doc.head.append(link);
}
function element(doc,tag,text){
  const node=doc.createElement(tag);
  if(text)node.textContent=text;
  return node;
}
const controlPaths={
  microphone:'M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm-6-3a6 6 0 0 0 12 0m-6 6v3m-3 0h6',
  camera:'M3 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm14 3 4-3v10l-4-3',
  link:'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 1 0-6-6l-1 1m2 4a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 6 6l1-1',
  leave:'M14 4h-3a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h3m-2-8h8m-3-3 3 3-3 3',
  end:'M3.3 14.7l3.6.1 2.2-2.6a11 11 0 0 1 5.8 0l2.2 2.6 3.6-.1a1 1 0 0 0 .9-1.1l-.2-2.1a2 2 0 0 0-1.1-1.6 18 18 0 0 0-16.6 0 2 2 0 0 0-1.1 1.6l-.2 2.1a1 1 0 0 0 .9 1.1Z',
  play:'M4 10v4h3l4 4V6l-4 4Zm10-1a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10'
};
function icon(doc,key){
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class','tas-call-control-icon');svg.setAttribute('focusable','false');
  const path=doc.createElementNS(ns,'path');path.setAttribute('d',controlPaths[key]);svg.append(path);
  if(key==='microphone'||key==='camera'){
    const slash=doc.createElementNS(ns,'path');slash.setAttribute('d','m3 3 18 18');
    slash.setAttribute('class','tas-call-control-off');svg.append(slash);
  }
  return svg;
}
function caption(node,copy){
  const label=node.querySelector('.tas-call-button-text');
  if(label)label.textContent=copy;else node.textContent=copy;
  node.title=copy;
}
// Only browser-local device preferences; never credentials or room data.
const emptyMediaPreferences=()=>({mic:false,camera:false,micId:'',cameraId:''});
export function readMediaPreferences(storage,key) {
  try {
    const value=JSON.parse(storage?.getItem(key)||'null');
    const id=name=>typeof value?.[name]==='string'&&value[name].length<=512?value[name]:'';
    return {mic:value?.mic===true,camera:value?.camera===true,micId:id('micId'),cameraId:id('cameraId')};
  }catch{return emptyMediaPreferences();}
}
async function permissionGranted(nav,name) {
  try{return (await nav?.permissions?.query({name:name==='mic'?'microphone':'camera'}))?.state==='granted';}
  catch{return false;}
}
export function createLessonVideoMount({role,getToken,doc=document,fetcher=fetch,sdkLoader=loadLiveKit,openBoard,mountPresentation=null}) {
  if(!['teacher','student'].includes(role))throw new TypeError('Unknown cabinet role');
  // The explicitly marked ordinary production cabinet and staging cabinet
  // both use same-origin assets and authenticated same-origin API requests.
  const page=doc.location;
  const production=page.origin==='https://arthur200014-testing-hosting-8c4e.twc1.net'&&
    page.pathname==='/board-pilot/cabinet/'+role+'.html'&&
    doc.head.querySelector('meta[name="tas-video-production-access"]')?.content==='1';
  if(page.protocol!=='https:'||(!production&&page.pathname!=='/video-pilot/cabinet/'+role+'.html')||
     new URL(import.meta.url).origin!==page.origin||
     doc.head.querySelector('meta[name="tas-video-call-preview"]')?.content!=='1')
    return {sync(){},clear(){},reset(){},openScheduledWorkspace(){return 'blocked';}};
  const apiOrigin=page.origin;
  // Only an admitted private cabinet needs its HttpOnly perimeter cookie.
  // This mount and all its API URLs are already constrained to this origin.
  const privatePilot=doc.head.querySelector('meta[name="tas-video-private-access"]')?.content==='1';
  const credentials=privatePilot?'same-origin':'omit';
  const nav=doc.defaultView?.navigator;
  const preferenceKey='tas.lesson.media.v1.'+role;
  let storage;try{storage=doc.defaultView?.localStorage;}catch{}
  let prefs=readMediaPreferences(storage,preferenceKey);
  function savePrefs(patch){
    prefs={...prefs,...patch};
    try{storage?.setItem(preferenceKey,JSON.stringify(prefs));}catch{}
  }
  let target=null,authInstance;
  // No bearer in this memory. Bound it without discarding a previous local write fence.
  const closureHistory=new Map(),historyLimit=64;
  const active=t=>target===t&&!t.signal.aborted;
  const closureKey=(t,session)=>t.id+':'+session.id.toLowerCase()+':'+session.generation;
  const canRemember=(t,session)=>!!session&&
    (closureHistory.has(closureKey(t,session))||closureHistory.size<historyLimit);
  function rememberClosure(t,fence){
    if(canRemember(t,fence.session))closureHistory.set(closureKey(t,fence.session),{...fence});
  }
  function showClosure(t) {
    if(t.closeFence)show(t,t.closeFence.phase,endCopy[t.closeFence.phase]);
  }
  // The actual engine remains the sole owner of availability, write fences,
  // device preferences, media tracks and Room. React reads this immutable view.
  function publishReact(t) {
    if(!active(t)||!t.ui?.react)return;const ui=t.ui,phase=t.uiPhase||'ready',fenced=!!t.closeFence;
    const canJoin=joinable(t.availability),canStart=!!t.availability?.canStart,connected=phase==='connected',busy=['requesting','granted','reconnecting','leaving'].includes(phase);
    const shareVisible=!fenced&&role==='teacher'&&canJoin;if(!shareVisible)t.shareHref=null;
    const networkAllowed=privatePilot||production,weakVisible=networkAllowed&&connected&&!fenced&&t.camera&&t.handle?.weakLink===true;
    const control=(visible,disabled=false)=>({visible:!!visible,disabled:!!disabled});
    const deviceState=name=>({enabled:!!t[name],preference:!!prefs[name],selectedId:prefs[name+'Id'],devices:ui.devices[name],selectDisabled:!!(t.devicePending||t[name]||busy)});
    ui.snapshot={admitted:!!t.availability,role,layout:t.boardFooter?'dock':'inline',phase,message:t.uiText||'',
      primary:{...control(!fenced&&!busy&&!connected&&phase!=='leaveFailed'&&(canJoin||canStart)),label:canJoin?'Подключиться':'Начать звонок'},
      refresh:{...control(fenced?t.closeFence.phase!=='ended'&&!t.endWrite&&!t.closeReading&&!busy:!busy&&!connected&&!canJoin&&!canStart,phase==='checkingRecovery'),label:fenced?'Проверить состояние':t.recovery?'Проверить связь':'Проверить звонок'},
      mic:{...control(connected&&!fenced,t.devicePending),state:deviceState('mic')},camera:{...control(connected&&!fenced,t.devicePending),state:deviceState('camera')},
      leave:{...control(connected||phase==='leaveFailed'||phase==='reconnecting'||fenced&&t.handle&&!busy),label:phase==='leaveFailed'?'Повторить выход':'Выйти из звонка'},
      settingsVisible:!fenced&&!busy&&phase!=='leaveFailed',network:{text:weakVisible?weakLinkCopy:'',action:control(networkAllowed&&(weakVisible||connected&&!fenced&&t.networkCameraPending),t.devicePending)},
      play:control(t.playVisible),board:control(typeof openBoard==='function'&&connected&&!fenced&&!t.boardSlot),end:control(role==='teacher'&&!fenced&&!busy&&phase!=='leaveFailed'&&t.availability?.canEnd&&canRemember(t,t.availability.session)),
      share:control(shareVisible),shareHref:t.shareHref||null,shareRevision:t.shareRevision||0,roomEmpty:!!t.boardSlot&&!ui.media.querySelector('video')};
    ui.wrap.dataset.callState=phase;ui.dock.dataset.callState=phase;for(const listener of ui.listeners)listener();
  }
  function setPlay(t,visible){if(t.ui?.react){t.playVisible=!!visible;publishReact(t);}else if(t.ui?.play)t.ui.play.hidden=!visible;}
  function show(t,phase,message) {
    if(!active(t))return;
    const {wrap,label,primary,mic,camera,leave,refresh,share,shareLink,end,board}=t.ui;
    t.uiPhase=phase;t.uiText=message;
    if(t.ui.react){publishReact(t);return;}
    wrap.dataset.callState=phase;t.ui.dock.dataset.callState=phase;label.textContent=message;
    const fenced=!!t.closeFence;
    const canJoin=joinable(t.availability),canStart=!!t.availability?.canStart;
    const connected=phase==='connected', busy=['requesting','granted','reconnecting','leaving'].includes(phase);
    primary.hidden=fenced||busy||connected||phase==='leaveFailed'||!(canJoin||canStart);
    caption(primary,canJoin?'Подключиться':'Начать звонок');
    caption(refresh,fenced?'Проверить состояние':t.recovery?'Проверить связь':'Проверить звонок');
    refresh.disabled=phase==='checkingRecovery';
    refresh.hidden=fenced
      ? t.closeFence.phase==='ended'||t.endWrite||t.closeReading||busy
      : busy||connected||canJoin||canStart;
    mic.hidden=camera.hidden=!connected||fenced;
    mic.disabled=camera.disabled=t.devicePending;
    t.ui.settings.hidden=fenced||busy||phase==='leaveFailed';
    for(const name of ['mic','camera']){
      t.ui.preferenceChecks[name].checked=prefs[name];
      t.ui.deviceSelects[name].disabled=t.devicePending||t[name]||busy;
    }
    mic.setAttribute('aria-pressed',String(t.mic));camera.setAttribute('aria-pressed',String(t.camera));
    leave.hidden=!connected&&phase!=='leaveFailed'&&phase!=='reconnecting'&&!(fenced&&t.handle&&!busy);
    caption(leave,phase==='leaveFailed'?'Повторить выход':'Выйти из звонка');
    share.hidden=fenced||role!=='teacher'||!canJoin;
    if(share.hidden){shareLink.hidden=true;shareLink.value='';}
    if(end)end.hidden=fenced||busy||phase==='leaveFailed'||!t.availability?.canEnd||!canRemember(t,t.availability.session);
    if(board)board.hidden=!connected||fenced||!!t.boardSlot;
    renderWeakLink(t);
  }
  function renderWeakLink(t) {
    if(t.ui?.react){publishReact(t);return;}
    if(!t.ui?.networkHint)return;
    const {networkHint:hint,networkAction:action,camera}=t.ui;
    const connected=t.uiPhase==='connected'&&!t.closeFence;
    const visible=connected&&t.camera&&t.handle?.weakLink===true;
    const offer=visible||(connected&&t.networkCameraPending);
    // Keep an in-progress action focusable if quality recovers before the SDK answers.
    if(!offer&&doc.activeElement===action&&!camera.hidden&&!camera.disabled)camera.focus({preventScroll:true});
    action.hidden=!offer;
    action.setAttribute('aria-disabled',String(t.devicePending));
    const copy=visible?weakLinkCopy:'';
    if(hint.textContent!==copy){
      hint.textContent=copy;
      if(visible)camera.setAttribute('aria-describedby',hint.id);
      else camera.removeAttribute('aria-describedby');
    }
  }
  function cancelLinkTimer(handle) {
    clearTimeout(handle.linkTimer);
    handle.linkTimer=undefined;handle.pendingWeak=undefined;
  }
  function resetLinkQuality(handle) {
    cancelLinkTimer(handle);
    handle.weakLink=false;
  }
  function observeLinkQuality(t,handle,quality,levels) {
    const current=()=>active(t)&&t.handle===handle&&!handle.closed&&!handle.closing&&
      !t.closeFence&&t.uiPhase==='connected'&&handle.room.state==='connected';
    if(!current())return;
    if(![levels.Poor,levels.Lost,levels.Good,levels.Excellent].includes(quality)){
      resetLinkQuality(handle);renderWeakLink(t);return;
    }
    const weak=quality===levels.Poor||quality===levels.Lost;
    if(handle.pendingWeak===weak)return;
    cancelLinkTimer(handle);
    if(handle.weakLink===weak)return;
    handle.pendingWeak=weak;
    handle.linkTimer=setTimeout(()=>{
      cancelLinkTimer(handle);
      if(!current())return;
      handle.weakLink=weak;renderWeakLink(t);
    },weak?weakLinkDelay:recoveredLinkDelay);
  }
  function hide(t) {
    if(!active(t))return;
    t.ui?.wrap.remove();t.ui?.dock.remove();t.slot.hidden=true;if(t.boardSlot)t.boardSlot.hidden=true;
    if(t.boardFooter)t.boardFooter.hidden=true;t.availability=null;t.recovery=false;publishReact(t);
  }
  function offerRecovery(t,error) {
    // Only keep a previously verified observed-pilot panel. No old credentials,
    // start, join, share or admin actions may be used until a fresh authorized read.
    if(!active(t)||!t.ui||t.closeFence||t.availability?.state===undefined||
       (error?.status!==undefined&&![409,429,502,503,504].includes(error.status)))return false;
    t.recovery=true;
    t.availability={...t.availability,canStart:false,canJoin:false,canEnd:false};
    show(t,'recovery',recoveryCopy);
    return true;
  }
  function placeReact(t){
    const ui=t.ui,slot=t.boardSlot||t.slot;
    if(t.boardFooter&&ui.dock.parentNode!==t.boardFooter){
      t.boardFooter.append(ui.dock);ui.dock.append(ui.statusBox,ui.dockControls,ui.shareLink);ui.dockControls.append(ui.play,ui.controls);t.boardFooter.hidden=false;
    }else if(!t.boardFooter&&ui.controls.parentNode===ui.dockControls){ui.wrap.insertBefore(ui.statusBox,ui.remote);ui.wrap.append(ui.controls,ui.shareLink);ui.remote.append(ui.play);ui.dock.remove();}
    if(ui.wrap.parentNode!==slot){if(ui.wrap.isConnected&&slot.isConnected&&typeof slot.moveBefore==='function')slot.moveBefore(ui.wrap,null);else slot.append(ui.wrap);}
    t.slot.hidden=slot!==t.slot;slot.hidden=false;publishReact(t);
  }
  function place(t) {
    if(!active(t)||!t.ui||!t.availability)return;
    if(t.ui.react){placeReact(t);return;}
    const slot=t.boardSlot||t.slot;
    const {dock,statusBox,controls,shareLink,play,remote,wrap}=t.ui;
    if(t.boardFooter&&dock.parentNode!==t.boardFooter){
      t.boardFooter.append(dock);
      dock.append(statusBox,controls,shareLink);
      controls.insertBefore(play,controls.firstChild);
      t.boardFooter.hidden=false;
    }else if(!t.boardFooter&&controls.parentNode===dock){
      wrap.insertBefore(statusBox,remote);wrap.append(controls,shareLink);
      remote.append(play);dock.remove();
    }
    if(t.ui.wrap.parentNode!==slot){
      if(t.ui.wrap.isConnected&&slot.isConnected&&typeof slot.moveBefore==='function')slot.moveBefore(t.ui.wrap,null);
      else slot.append(t.ui.wrap);
    }
    t.slot.hidden=slot!==t.slot;
    slot.hidden=false;
    if(t.ui.board)t.ui.board.hidden=!!t.boardSlot||t.uiPhase!=='connected'||!!t.closeFence;
  }
  function showBoard(t){
    if(!active(t)||t.uiPhase!=='connected'||t.closeFence||t.boardSlot||typeof openBoard!=='function')return false;
    return openBoard(t.id,(slot,footer)=>{
      if(!active(t))return undefined;
      t.boardSlot=slot;t.boardFooter=footer;place(t);
      return ()=>{
        if(t.boardSlot!==slot)return;
        t.boardSlot=null;t.boardFooter=null;slot.hidden=true;if(footer)footer.hidden=true;place(t);
      };
    });
  }
  async function request(t,method,suffix='',body,includeStatus=false) {
    const token=getToken();
    if(!active(t)||!token)throw new Error();
    const headers={Authorization:'Bearer '+token,Accept:'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    const res=await fetcher(apiOrigin+'/api/v1/'+role+'/lessons/'+t.id+'/video-call'+suffix,{
      method,headers:headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
      cache:'no-store',credentials,referrerPolicy:'no-referrer',signal:AbortSignal.any([t.signal,AbortSignal.timeout(10000)])
    });
    if(!res.ok){const error=new Error();error.status=res.status;throw error;}
    const x=await res.json();if(!active(t))throw new Error();
    return includeStatus?{status:res.status,value:x}:x;
  }
  function detachTracks(t,h) {
    for(const {track,node} of h.tracks.values()){
      try{track.detach(node);}catch{}node.remove();
    }
    h.tracks.clear();
    t.ui.remote.hidden=t.ui.media.childElementCount===0;
    if(!t.ui.media.querySelector('audio'))setPlay(t,false);else publishReact(t);
  }
  async function disconnect(t,h) {
    if(!h)return;
    resetLinkQuality(h);
    if(h.closed)return;
    if(h.closing)return h.closing;
    const job=(async()=>{await h.room.disconnect();h.closed=true;detachTracks(t,h);})();
    h.closing=job;
    try{await job;}finally{h.closing=null;}
  }
  function clearClosedMedia(t) {
    const handle=t.handle||t.connectingHandle;
    t.handle=t.connectingHandle=null;t.camera=t.mic=false;
    if(handle){
      handle.retired=true;detachTracks(t,handle);
      for(const pub of handle.room.localParticipant.trackPublications?.values()||[]){
        try{pub.track?.stop();}catch{}
      }
      void disconnect(t,handle).catch(()=>{});
    }
  }
  function closure(t,session,phase) {
    if(!active(t)||!session)return;
    const prev=t.closeFence;
    if(prev&&(!sameSession(prev.session,session)||prev.phase==='ended'))return;
    if(phase==='endUnknown'&&prev?.phase==='ending'&&prev.accepted)phase='ending';
    t.closeFence={session,phase,accepted:prev?.accepted===true};
    rememberClosure(t,t.closeFence);
    if(phase==='ended')clearClosedMedia(t);
    showClosure(t);
  }
  async function reconcileClosure(t) {
    const fence=t.closeFence;
    if(!active(t)||!fence||fence.phase==='ended'||t.closeReading||t.endWrite)return;
    t.closeReading=true;show(t,fence.phase,endCopy[fence.phase]);
    try {
      const current=videoAvailability(await request(t,'GET'),role);
      if(!active(t)||t.closeFence.phase==='ended')return;
      if(sameSession(current?.session,fence.session)&&['ending','ended'].includes(current.state)){
        if(current.state==='ending')t.closeFence.accepted=true;
        closure(t,fence.session,current.state);
      }else closure(t,fence.session,'endUnknown');
    }catch{closure(t,fence.session,'endUnknown');}
    finally{
      t.closeReading=false;
      if(active(t))showClosure(t);
    }
  }
  async function endForEveryone(t) {
    const expected=t.availability?.session;
    if(role!=='teacher'||!active(t)||!canRemember(t,expected)||!t.availability.canEnd||t.busy||t.closeFence)return;
    t.endWrite=true;closure(t,expected,'ending');
    try{
      const {status,value}=await request(t,'POST','/end',
        {sessionId:expected.id,expectedGeneration:expected.generation},true);
      if(!active(t))return;
      if(!sameSession(sessionOf(value?.session),expected))throw new Error();
      if(status===200&&value.state==='ended')closure(t,expected,'ended');
      else if(status===202&&value.state==='ending'){
        t.closeFence.accepted=true;rememberClosure(t,t.closeFence);
      }
      else throw new Error();
    }catch{closure(t,expected,'endUnknown');}
    finally{
      t.endWrite=false;
      if(active(t))showClosure(t);
    }
    // A write is never replayed. At most one automatic read, then an explicit refresh.
    if(active(t)&&t.closeFence.phase!=='ended')await reconcileClosure(t);
  }
  function showAvailability(t,state) {
    t.recovery=false;t.availability=state;
    if(!t.ui){installStyle(doc);t.ui=typeof mountPresentation==='function'?buildReact(t):build(t);}
    place(t);
    const saved=state.state!==undefined&&state.session&&closureHistory.get(closureKey(t,state.session));
    if(saved)t.closeFence={...saved};
    if(['ending','ended'].includes(state.state)){
      closure(t,state.session,state.state);
      if(state.state==='ending'&&t.closeFence.phase!=='ended'){
        t.closeFence.accepted=true;rememberClosure(t,t.closeFence);
      }
      showClosure(t);return;
    }
    if(t.closeFence){showClosure(t);return;}
    show(t,'ready',joinable(state)?'Можно подключиться к звонку.':
      state.canStart?'Звонок ещё не начался.':
      state.state==='starting'?'Звонок запускается.':
      state.state==='unavailable'||state.state==='active'?'Подключение пока недоступно.':
      'Преподаватель ещё не начал звонок.');
  }
  async function discovery(t) {
    if(!active(t)||t.discovering)return;
    if(t.closeFence){await reconcileClosure(t);return;}
    t.discovering=true;
    const recovering=t.recovery;
    if(recovering)show(t,'checkingRecovery','Проверяем связь со звонком.');
    try{
      const wire=await request(t,'GET');
      if(t.closeFence)return;
      const state=videoAvailability(wire,role);
      if(!state){
        if(!recovering||!observedUnavailable(wire)||!offerRecovery(t))hide(t);
        return;
      }
      showAvailability(t,state);
    }catch(error){if(!t.closeFence&&(!recovering||!offerRecovery(t,error)))hide(t);}
    finally{t.discovering=false;}
  }
  async function availableDevices(name) {
    try{
      const kind=name==='mic'?'audioinput':'videoinput';
      return (await nav?.mediaDevices?.enumerateDevices()||[]).filter(d=>d.kind===kind&&d.deviceId&&d.deviceId!=='default');
    }catch{return [];}
  }
  async function refreshDevices(t) {
    for(const name of ['mic','camera']){
      const devices=await availableDevices(name);
      if(!active(t)||!t.ui)return;
      if(t.ui.react){t.ui.devices[name]=devices.map(d=>({id:d.deviceId,label:d.label}));publishReact(t);continue;}
      const select=t.ui.deviceSelects[name],chosen=prefs[name+'Id'];
      select.replaceChildren();
      const def=element(doc,'option','По умолчанию');def.value='';select.append(def);
      for(const [index,d] of devices.entries()){
        const option=element(doc,'option',d.label||('Устройство '+(index+1)));option.value=d.deviceId;select.append(option);
      }
      select.value=devices.some(d=>d.deviceId===chosen)?chosen:'';
    }
  }
  async function setMedia(t,handle,name,next) {
    const chosen=prefs[name+'Id'];
    const id=next&&chosen&&(await availableDevices(name)).some(d=>d.deviceId===chosen)?chosen:'';
    if(!active(t)||t.handle!==handle||handle.closed||handle.closing||t.closeFence)return false;
    const participant=handle.room.localParticipant;
    const options=id?{deviceId:id}:undefined;
    if(name==='mic')await participant.setMicrophoneEnabled(next,options);
    else await participant.setCameraEnabled(next,options);
    if(active(t)&&t.handle===handle&&!handle.closed&&!handle.closing&&!t.closeFence){
      t[name]=next;return true;
    }
    if(handle.closed||handle.closing)try{await handle.room.disconnect();}catch{}
    return false;
  }
  async function restoreMedia(t,handle) {
    let skipped=false;
    for(const name of ['mic','camera']){
      if(!prefs[name])continue;
      if(!await permissionGranted(nav,name)){skipped=true;continue;}
      if(!active(t)||t.handle!==handle||t.closeFence)return skipped;
      try{if(!await setMedia(t,handle,name,true))skipped=true;}catch{skipped=true;}
    }
    return skipped;
  }
  async function join(t) {
    if(!active(t)||t.busy||t.recovery||t.closeFence||t.handle||(!joinable(t.availability)&&!t.availability?.canStart))return;
    t.busy=true;show(t,'requesting','Проверяем доступ к звонку.');
    let access,handle,needsObservedRefresh=false;
    try {
      // Do not fetch the SDK or create a room until an explicit button press.
      const sdk=await sdkLoader(doc);
      if(!active(t))return;
      let session=t.availability.session;
      try{
        if(!session&&role==='teacher'&&t.availability.canStart){
          session=sessionOf(await request(t,'POST'));
          if(!session)throw new Error();
          needsObservedRefresh=t.availability.state!==undefined;
          t.availability={...t.availability,session};
        }
        if(!session)throw new Error();
        access=credentialOf(await request(t,'POST','/join',{sessionId:session.id,expectedGeneration:session.generation}));
      }catch(error){
        if(!offerRecovery(t,error))hide(t);
        return;
      }
      show(t,'granted','Доступ получен. Устанавливаем связь.');
      const room=new sdk.Room({adaptiveStream:false,dynacast:false});
      handle={room,session,tracks:new Map(),closed:false,closing:null,weakLink:false};
      const qualityEvent=sdk.RoomEvent.ConnectionQualityChanged,qualityLevels=sdk.ConnectionQuality;
      const watchQuality=(privatePilot||production)&&qualityEvent&&qualityLevels&&
        [qualityLevels.Poor,qualityLevels.Lost,qualityLevels.Good,qualityLevels.Excellent].every(x=>typeof x==='string');
      if(watchQuality)room.on(qualityEvent,(quality,participant)=>{
        if(participant===room.localParticipant)observeLinkQuality(t,handle,quality,qualityLevels);
      });
      t.connectingHandle=handle;
      const abort=()=>void disconnect(t,handle).catch(()=>{});
      t.signal.addEventListener('abort',abort,{once:true});
      room.on(sdk.RoomEvent.TrackSubscribed,(track,pub)=>{
        if(!active(t)||handle.retired||handle.closed||handle.closing||!['audio','video'].includes(track.kind))return;
        const previous=handle.tracks.get(pub.trackSid);
        if(previous){previous.track.detach(previous.node);previous.node.remove();}
        const node=track.attach();node.autoplay=true;node.playsInline=true;
        node.dataset.lessonCallTrack=track.kind;
        node.setAttribute('aria-label',track.kind==='video'?'Камера участника':'Звук участника');
        handle.tracks.set(pub.trackSid,{track,node});
        t.ui.media.append(node);t.ui.remote.hidden=false;publishReact(t);
        node.play().catch(()=>{if(active(t)&&!handle.closed&&!handle.closing&&track.kind==='audio')setPlay(t,true);});
      });
      room.on(sdk.RoomEvent.TrackUnsubscribed,(track,pub)=>{
        const item=handle.tracks.get(pub.trackSid);
        if(item){track.detach(item.node);item.node.remove();handle.tracks.delete(pub.trackSid);}
        t.ui.remote.hidden=t.ui.media.childElementCount===0;
        if(!t.ui.media.querySelector('audio'))setPlay(t,false);else publishReact(t);
      });
      if(sdk.RoomEvent.Reconnecting&&sdk.RoomEvent.Reconnected){
        room.on(sdk.RoomEvent.Reconnecting,()=>{
          if(active(t)&&t.handle===handle&&!t.closeFence&&!handle.closing){
            resetLinkQuality(handle);
            show(t,'reconnecting','Восстанавливаем связь. Урок остаётся открыт.');
          }
        });
        room.on(sdk.RoomEvent.Reconnected,()=>{
          if(active(t)&&t.handle===handle&&!t.closeFence&&!handle.closing)show(t,'connected','Связь восстановлена.');
        });
      }
      room.on(sdk.RoomEvent.Disconnected,reason=>{
        const roomDeleted=sdk.DisconnectReason?.ROOM_DELETED;
        const wasDeleted=t.availability?.state!==undefined&&typeof roomDeleted==='number'&&reason===roomDeleted;
        if(!active(t)||handle.retired||(!wasDeleted&&handle.closing)||
           !(t.handle===handle||t.connectingHandle===handle))return;
        handle.closed=true;resetLinkQuality(handle);detachTracks(t,handle);t.handle=t.connectingHandle=null;t.camera=t.mic=false;
        if(wasDeleted){
          closure(t,handle.session,'endUnknown');
          void reconcileClosure(t);
        }else if(t.closeFence)showClosure(t);
        else show(t,'ready','Связь прервалась. Можно подключиться снова.');
      });
      try{await room.connect(access.url,access.token,{autoSubscribe:true});}
      finally{access=null;t.signal.removeEventListener('abort',abort);}
      if(!active(t)){await disconnect(t,handle).catch(()=>{});return;}
      if(t.closeFence)return;
      if(room.state!=='connected')throw new Error();
      t.handle=handle;t.connectingHandle=null;
      const skipped=await restoreMedia(t,handle);
      if(!active(t)||t.handle!==handle||t.closeFence)return;
      show(t,'connected',skipped?'Связь установлена. Для сохранённых устройств требуется разрешение или ручное включение.':
        t.mic||t.camera?'Связь установлена. Настройки устройств восстановлены.':'Связь установлена. Включите микрофон или камеру, когда будете готовы.');
      void refreshDevices(t);
      if(watchQuality)observeLinkQuality(t,handle,room.localParticipant.connectionQuality,qualityLevels);
      if(needsObservedRefresh){
        try {
          const state=videoAvailability(await request(t,'GET'),role);
          if(active(t)&&!t.closeFence&&t.handle===handle&&sameSession(state?.session,session)){
            if(['ending','ended'].includes(state.state))showAvailability(t,state);
            else if(state.state==='active'){
              t.availability=state;
              show(t,t.uiPhase,t.uiText);
            }
          }
        }catch{/* Still allow leaving an established local connection. */}
      }
    }catch(error){
      await disconnect(t,handle).catch(()=>{});
      if(active(t)&&!t.closeFence&&!offerRecovery(t,error))hide(t);
    }finally{if(t.connectingHandle===handle)t.connectingHandle=null;access=null;t.busy=false;}
  }
  async function leave(t) {
    if(!active(t)||!t.handle||t.busy)return;
    t.busy=true;const handle=t.handle;show(t,'leaving','Выходим из звонка.');
    try{
      await disconnect(t,handle);
      if(!active(t))return;
      t.handle=null;t.mic=t.camera=false;
      if(t.closeFence)showClosure(t);
      else show(t,'ready','Вы вышли. Звонок остальных участников и урок продолжаются.');
    }catch{
      if(t.closeFence)showClosure(t);
      else show(t,'leaveFailed','Выход не подтверждён. Можно повторить выход.');
    }finally{t.busy=false;}
  }
  async function device(t,name,next=!t[name],fromWeakLink=false) {
    if(!active(t)||!t.handle||t.uiPhase!=='connected'||t.busy||t.devicePending||t.closeFence||t[name]===next)return;
    const handle=t.handle;t.devicePending=true;t.networkCameraPending=fromWeakLink;
    show(t,'connected',fromWeakLink?'Выключаем камеру.':'Меняем настройку.');
    let message=fromWeakLink?'Камера выключена. Звонок продолжается.':'Связь установлена.';
    try{
      if(await setMedia(t,handle,name,next)){
        savePrefs({[name]:next});void refreshDevices(t);
      }
    }catch{message=fromWeakLink?'Не получилось выключить камеру. Попробуйте ещё раз.':
      'Не получилось изменить настройку. Проверьте разрешения браузера.';}
    finally{
      t.devicePending=false;t.networkCameraPending=false;
      if(active(t)&&t.handle===handle&&t.uiPhase==='connected'&&!t.busy&&!t.closeFence)show(t,'connected',message);
      else if(handle.closed)try{await handle.room.disconnect();}catch{}
    }
  }
  function buildReact(t){
    const wrap=element(doc,'section');wrap.className='card tas-lesson-video';wrap.dataset.tasReactMedia='1';wrap.setAttribute('aria-label','Видеозвонок на занятии');
    const heading=element(doc,'h2','Видеозвонок'),root=element(doc,'div');root.hidden=true;
    const statusBox=element(doc,'div'),settings=element(doc,'div'),empty=element(doc,'div'),controls=element(doc,'div'),shareLink=element(doc,'div'),play=element(doc,'div');
    const remote=element(doc,'div'),media=element(doc,'div');remote.className='tas-lesson-video-remote';remote.hidden=true;remote.append(media,play);
    const dock=element(doc,'div');dock.className='tas-lesson-video-dock';dock.dataset.tasReactMedia='1';const dockControls=element(doc,'div');dockControls.className='tas-react-media-dock-controls';
    wrap.append(root,heading,statusBox,settings,empty,remote,controls,shareLink);
    const disabled={visible:false,disabled:true},initialDevice={enabled:false,preference:false,selectedId:'',devices:[],selectDisabled:true};
    const ui={react:true,wrap,dock,dockControls,statusBox,settings,empty,controls,shareLink,play,remote,media,devices:{mic:[],camera:[]},listeners:new Set(),snapshot:{admitted:false,role,layout:'inline',phase:'ready',message:'',primary:{...disabled,label:'Подключиться'},refresh:{...disabled,label:'Проверить звонок'},mic:{...disabled,state:initialDevice},camera:{...disabled,state:initialDevice},leave:{...disabled,label:'Выйти из звонка'},settingsVisible:false,network:{text:'',action:disabled},play:disabled,board:disabled,end:disabled,share:disabled,shareHref:null,shareRevision:0,roomEmpty:false}};
    const controller={role,getSnapshot:()=>ui.snapshot,subscribe:fn=>{ui.listeners.add(fn);return()=>ui.listeners.delete(fn);},primary:()=>void join(t),discover:()=>void discovery(t),toggleDevice:name=>{if(name==='mic'||name==='camera')void deviceAction(name);},
      selectDevice:(name,id)=>{if(!active(t)||!['mic','camera'].includes(name)||ui.snapshot[name].state.selectDisabled||id&&!ui.devices[name].some(d=>d.id===id))return;savePrefs({[name+'Id']:id});publishReact(t);},
      setPreference:(name,enabled)=>{if(!active(t)||!['mic','camera'].includes(name)||!ui.snapshot.settingsVisible)return;savePrefs({[name]:!!enabled});publishReact(t);},refreshDevices:()=>void refreshDevices(t),leave:()=>void leave(t),disableCameraForNetwork:()=>{if(ui.snapshot.network.action.visible&&!ui.snapshot.network.action.disabled)void deviceAction('camera',false,true);},
      playRemoteAudio:()=>{if(active(t))Promise.all([...media.querySelectorAll('audio')].map(node=>node.play())).then(()=>setPlay(t,false),()=>{});},openBoard:()=>{if(typeof openBoard==='function')showBoard(t);},
      ...(role==='teacher'?{endForEveryone:()=>void endForEveryone(t),showShareLink:()=>{if(!active(t)||t.closeFence||!joinable(t.availability))return;const href=new URL('./student.html',doc.location.href);href.hash='lesson-call='+t.id;t.shareHref=href.href;t.shareRevision=(t.shareRevision||0)+1;publishReact(t);}}:{})};
    function deviceAction(name,next,fromWeakLink){return device(t,name,next,fromWeakLink);}
    ui.dispose=mountPresentation({root,status:statusBox,controls,settings,play,share:shareLink,empty},controller);
    return ui;
  }
  function build(t) {
    const wrap=element(doc,'section');wrap.className='card tas-lesson-video';
    wrap.setAttribute('aria-label','Видеозвонок на занятии');
    const heading=element(doc,'h2','Видеозвонок');
    const statusBox=element(doc,'div');statusBox.className='tas-lesson-video-status';
    const label=element(doc,'p');label.setAttribute('role','status');label.setAttribute('aria-live','polite');
    const networkHint=(privatePilot||production)?element(doc,'p'):null;
    statusBox.append(label);
    if(networkHint){
      networkHint.id='tas-lesson-video-weak-link';
      networkHint.className='tas-lesson-video-network-hint';networkHint.setAttribute('role','status');
      networkHint.setAttribute('aria-live','polite');statusBox.append(networkHint);
    }
    const remote=element(doc,'div'),media=element(doc,'div');remote.className='tas-lesson-video-remote';remote.hidden=true;
    const controls=element(doc,'div');controls.className='tas-lesson-video-actions';
    const dock=element(doc,'div');dock.className='tas-lesson-video-dock';
    const empty=element(doc,'div');empty.className='tas-lesson-video-room-empty';
    empty.append(icon(doc,'camera'),element(doc,'p','Видео собеседника пока нет.'));
    function button(text,kind,handler,control){
      const node=element(doc,'button');node.type='button';node.className=kind;node.title=text;
      if(control){node.dataset.callControl=control;node.append(icon(doc,control));}
      const span=element(doc,'span',text);span.className='tas-call-button-text';node.append(span);
      node.addEventListener('click',handler);return node;
    }
    const primary=button('Подключиться','primary',()=>void join(t));
    const refresh=button('Проверить звонок','secondary',()=>void discovery(t));
    const mic=button('Микрофон','secondary',()=>void device(t,'mic'),'microphone');
    const camera=button('Камера','secondary',()=>void device(t,'camera'),'camera');
    const networkAction=networkHint?button('Выключить камеру','secondary tas-lesson-video-network-action',()=>{
      if(!networkAction.hidden)void device(t,'camera',false,true);
    }):null;
    if(networkAction){
      networkAction.hidden=true;networkAction.setAttribute('aria-describedby',networkHint.id);statusBox.append(networkAction);
    }
    const leaveButton=button('Выйти из звонка','secondary',()=>void leave(t),'leave');
    const play=button('Включить звук собеседника','secondary',()=>{
      Promise.all([...media.querySelectorAll('audio')].map(node=>node.play())).then(()=>{play.hidden=true;},()=>{});
    },'play');
    play.hidden=true;remote.append(media,play);
    const share=button('Ссылка ученику','secondary',()=>{
      if(t.closeFence||!active(t)||!joinable(t.availability))return;
      const href=new URL('./student.html',doc.location.href);href.hash='lesson-call='+t.id;
      shareLink.value=href.href;shareLink.hidden=false;shareLink.focus();shareLink.select();
      // Returning an authorized lesson URL does not copy/send credentials.
    },'link');
    const shareLink=element(doc,'input');shareLink.type='url';shareLink.readOnly=true;shareLink.hidden=true;
    shareLink.setAttribute('aria-label','Ссылка ученику на звонок');
    const board=typeof openBoard==='function'?button('Открыть доску','secondary',()=>showBoard(t)):null;
    controls.append(primary,refresh,mic,camera,leaveButton,share);
    if(board){board.hidden=true;controls.append(board);}
    const end=role==='teacher'?button('Завершить для всех','secondary tas-lesson-video-end',()=>void endForEveryone(t),'end'):null;
    if(end){end.hidden=true;controls.append(end);}
    const settings=element(doc,'details');settings.className='tas-call-preferences';
    settings.append(element(doc,'summary','Настройки камеры и микрофона'));
    const preferenceChecks={},deviceSelects={};
    for(const [name,title] of [['mic','Микрофон'],['camera','Камера']]){
      const row=element(doc,'div');row.className='tas-call-preference-row';
      const label=element(doc,'label'),select=element(doc,'select');select.setAttribute('aria-label',title+' устройства');
      const def=element(doc,'option','По умолчанию');def.value='';select.append(def);
      select.addEventListener('change',()=>{if(active(t)&&!t[name])savePrefs({[name+'Id']:select.value});});
      label.append(element(doc,'span',title),select);
      const autoLabel=element(doc,'label'),check=element(doc,'input');check.type='checkbox';check.checked=prefs[name];
      check.addEventListener('change',()=>{if(active(t))savePrefs({[name]:check.checked});});
      autoLabel.append(check,element(doc,'span','Включать '+(name==='mic'?'микрофон':'камеру')+' при входе'));
      row.append(label,autoLabel);settings.append(row);preferenceChecks[name]=check;deviceSelects[name]=select;
    }
    settings.append(element(doc,'p','Настройки сохраняются в этом браузере. При входе устройства включаются только с уже выданным разрешением браузера.'));
    settings.addEventListener('toggle',()=>{if(settings.open)void refreshDevices(t);});
    wrap.append(heading,statusBox,settings,empty,remote,controls,shareLink);
    return {wrap,dock,statusBox,controls,label,settings,preferenceChecks,deviceSelects,networkHint,networkAction,primary,refresh,mic,camera,leave:leaveButton,share,shareLink,end,board,remote,media,play};
  }
  function clear(){
    const old=target;target=null;
    if(!old)return;
    const fence=old.closeFence;
    if(fence)rememberClosure(old,old.endWrite&&fence.phase==='ending'&&!fence.accepted
      ?{...fence,phase:'endUnknown'}:fence);
    old.controller.abort();
    try{old.ui?.dispose?.();}catch{}
    old.ui?.wrap.remove();old.ui?.dock.remove();old.slot.hidden=true;if(old.boardSlot)old.boardSlot.hidden=true;
    if(old.boardFooter)old.boardFooter.hidden=true;
    if(old.handle)void disconnect(old,old.handle).catch(()=>{});
  }
  function reset(){
    clear();closureHistory.clear();authInstance=undefined;
  }
  function sync(slot,lessonId,instance) {
    if(!getToken()){reset();return;}
    if(!Object.is(authInstance,instance)){reset();authInstance=instance;prefs=readMediaPreferences(storage,preferenceKey);}
    if(!slot||!validId(lessonId)){clear();return;}
    lessonId=lessonId.toLowerCase();
    if(target?.id===lessonId&&Object.is(target.instance,instance)){
      if(target.slot!==slot)target.slot.hidden=true;
      target.slot=slot;slot.hidden=true;place(target);return;
    }
    clear();slot.hidden=true;
    const controller=new AbortController();
    target={id:lessonId,slot,boardSlot:null,boardFooter:null,instance,controller,signal:controller.signal,availability:null,ui:null,
      handle:null,connectingHandle:null,busy:false,discovering:false,devicePending:false,camera:false,mic:false,
      closeFence:null,endWrite:false,closeReading:false,recovery:false,networkCameraPending:false};
    void discovery(target);
  }
  // A direct scheduled-board shortcut may reuse an already-connected call,
  // but must never hide an active/connecting owner behind a separate board.
  function openScheduledWorkspace(lessonId){
    const t=target;if(!t||t.id!==lessonId||!active(t))return 'idle';
    if(t.boardSlot)return 'opened';
    if(t.uiPhase==='connected')return showBoard(t)?'opened':'blocked';
    return t.handle||t.connectingHandle||t.busy||t.closeFence?'blocked':'idle';
  }
  return {sync,clear,reset,openScheduledWorkspace};
}
