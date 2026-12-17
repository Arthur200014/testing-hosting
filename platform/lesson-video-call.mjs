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
  return {session:sessionOf(x.session),canStart:role==='teacher'&&x.canStart===true};
}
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
export function createLessonVideoMount({role,getToken,doc=document,fetcher=fetch,sdkLoader=loadLiveKit}) {
  if(!['teacher','student'].includes(role))throw new TypeError('Unknown cabinet role');
  // Only the dedicated HTTPS pilot host may opt in; never fall back to the cabinet's public API.
  const page=doc.location;
  if(page.protocol!=='https:'||page.pathname!=='/video-pilot/cabinet/'+role+'.html'||
     new URL(import.meta.url).origin!==page.origin||
     doc.head.querySelector('meta[name="tas-video-call-preview"]')?.content!=='1')
    return {sync(){},clear(){}};
  const apiOrigin=page.origin;
  let target=null;
  const active=t=>target===t&&!t.signal.aborted;
  function show(t,phase,message) {
    if(!active(t))return;
    const {wrap,label,primary,mic,camera,leave,refresh,share}=t.ui;
    wrap.dataset.callState=phase;label.textContent=message;
    const connected=phase==='connected', busy=['requesting','granted','reconnecting','leaving'].includes(phase);
    primary.hidden=busy||connected||phase==='leaveFailed'||!(t.availability?.session||t.availability?.canStart);
    primary.textContent=t.availability?.session?'Подключиться':'Начать звонок';
    refresh.hidden=busy||connected||!!t.availability?.session||!!t.availability?.canStart;
    mic.hidden=camera.hidden=!connected;
    mic.disabled=camera.disabled=t.devicePending;
    mic.setAttribute('aria-pressed',String(t.mic));camera.setAttribute('aria-pressed',String(t.camera));
    leave.hidden=!connected&&phase!=='leaveFailed'&&phase!=='reconnecting';
    leave.textContent=phase==='leaveFailed'?'Повторить выход':'Выйти из звонка';
    share.hidden=role!=='teacher'||!t.availability?.session;
  }
  function hide(t) {
    if(!active(t))return;
    t.ui?.wrap.remove();t.slot.hidden=true;t.availability=null;
  }
  function place(t) {
    if(!active(t)||!t.ui||!t.availability)return;
    if(t.ui.wrap.parentNode!==t.slot)t.slot.append(t.ui.wrap);
    t.slot.hidden=false;
  }
  async function request(t,method,suffix='',body) {
    const token=getToken();
    if(!active(t)||!token)throw new Error();
    const headers={Authorization:'Bearer '+token,Accept:'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    const res=await fetcher(apiOrigin+'/api/v1/'+role+'/lessons/'+t.id+'/video-call'+suffix,{
      method,headers:headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
      cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.any([t.signal,AbortSignal.timeout(10000)])
    });
    if(!res.ok){const error=new Error();error.status=res.status;throw error;}
    const x=await res.json();if(!active(t))throw new Error();
    return x;
  }
  function detachTracks(t,h) {
    for(const {track,node} of h.tracks.values()){
      try{track.detach(node);}catch{}node.remove();
    }
    h.tracks.clear();
    t.ui.remote.hidden=t.ui.media.childElementCount===0;
    if(!t.ui.media.querySelector('audio'))t.ui.play.hidden=true;
  }
  async function disconnect(t,h) {
    if(!h||h.closed)return;
    if(h.closing)return h.closing;
    const job=(async()=>{await h.room.disconnect();h.closed=true;detachTracks(t,h);})();
    h.closing=job;
    try{await job;}finally{h.closing=null;}
  }
  async function discovery(t) {
    if(!active(t)||t.discovering)return;
    t.discovering=true;
    try{
      const state=videoAvailability(await request(t,'GET'),role);
      if(!state){hide(t);return;}
      t.availability=state;
      if(!t.ui){installStyle(doc);t.ui=build(t);}
      place(t);
      show(t,'ready',state.session?'Можно подключиться к звонку.':
        state.canStart?'Звонок ещё не начался.':'Преподаватель ещё не начал звонок.');
    }catch{hide(t);}
    finally{t.discovering=false;}
  }
  async function join(t) {
    if(!active(t)||t.busy||t.handle||!t.availability||(!t.availability.session&&!t.availability.canStart))return;
    t.busy=true;show(t,'requesting','Проверяем доступ к звонку.');
    let access,handle;
    try {
      // Do not fetch the SDK or create a room until an explicit button press.
      const sdk=await sdkLoader(doc);
      if(!active(t))return;
      let session=t.availability.session;
      try{
        if(!session&&role==='teacher'&&t.availability.canStart){
          session=sessionOf(await request(t,'POST'));
          if(!session)throw new Error();
          t.availability={...t.availability,session};
        }
        if(!session)throw new Error();
        access=credentialOf(await request(t,'POST','/join',{sessionId:session.id,expectedGeneration:session.generation}));
      }catch{
        // An older/disabled/unhealthy backend must not expose a partially working panel.
        hide(t);return;
      }
      show(t,'granted','Доступ получен. Устанавливаем связь.');
      const room=new sdk.Room({adaptiveStream:false,dynacast:false});
      handle={room,tracks:new Map(),closed:false,closing:null};
      const abort=()=>void disconnect(t,handle).catch(()=>{});
      t.signal.addEventListener('abort',abort,{once:true});
      room.on(sdk.RoomEvent.TrackSubscribed,(track,pub)=>{
        if(!active(t)||handle.closed||handle.closing||!['audio','video'].includes(track.kind))return;
        const previous=handle.tracks.get(pub.trackSid);
        if(previous){previous.track.detach(previous.node);previous.node.remove();}
        const node=track.attach();node.autoplay=true;node.playsInline=true;
        node.dataset.lessonCallTrack=track.kind;
        node.setAttribute('aria-label',track.kind==='video'?'Камера участника':'Звук участника');
        handle.tracks.set(pub.trackSid,{track,node});
        t.ui.media.append(node);t.ui.remote.hidden=false;
        node.play().catch(()=>{if(active(t)&&!handle.closed&&!handle.closing&&track.kind==='audio')t.ui.play.hidden=false;});
      });
      room.on(sdk.RoomEvent.TrackUnsubscribed,(track,pub)=>{
        const item=handle.tracks.get(pub.trackSid);
        if(item){track.detach(item.node);item.node.remove();handle.tracks.delete(pub.trackSid);}
        t.ui.remote.hidden=t.ui.media.childElementCount===0;
        if(!t.ui.media.querySelector('audio'))t.ui.play.hidden=true;
      });
      if(sdk.RoomEvent.Reconnecting&&sdk.RoomEvent.Reconnected){
        room.on(sdk.RoomEvent.Reconnecting,()=>{
          if(active(t)&&t.handle===handle&&!handle.closing)show(t,'reconnecting','Восстанавливаем связь. Урок остаётся открыт.');
        });
        room.on(sdk.RoomEvent.Reconnected,()=>{
          if(active(t)&&t.handle===handle&&!handle.closing)show(t,'connected','Связь восстановлена.');
        });
      }
      room.on(sdk.RoomEvent.Disconnected,()=>{
        if(!active(t)||handle.closing||t.handle!==handle)return;
        handle.closed=true;detachTracks(t,handle);t.handle=null;t.camera=t.mic=false;
        show(t,'ready','Связь прервалась. Можно подключиться снова.');
      });
      try{await room.connect(access.url,access.token,{autoSubscribe:true});}
      finally{access=null;t.signal.removeEventListener('abort',abort);}
      if(!active(t)){await disconnect(t,handle).catch(()=>{});return;}
      if(room.state!=='connected')throw new Error();
      t.handle=handle;show(t,'connected','Связь установлена. Включите микрофон или камеру, когда будете готовы.');
    }catch{
      await disconnect(t,handle).catch(()=>{});
      if(active(t))hide(t);
    }finally{access=null;t.busy=false;}
  }
  async function leave(t) {
    if(!active(t)||!t.handle||t.busy)return;
    t.busy=true;const handle=t.handle;show(t,'leaving','Выходим из звонка.');
    try{
      await disconnect(t,handle);
      if(!active(t))return;
      t.handle=null;t.mic=t.camera=false;
      show(t,'ready','Вы вышли. Звонок остальных участников и урок продолжаются.');
    }catch{show(t,'leaveFailed','Выход не подтверждён. Можно повторить выход.');}
    finally{t.busy=false;}
  }
  async function device(t,name) {
    if(!active(t)||!t.handle||t.busy||t.devicePending)return;
    const handle=t.handle,next=!t[name];t.devicePending=true;
    show(t,'connected','Меняем настройку.');
    let message='Связь установлена.';
    try{
      if(name==='mic')await handle.room.localParticipant.setMicrophoneEnabled(next);
      else await handle.room.localParticipant.setCameraEnabled(next);
      if(active(t)&&t.handle===handle)t[name]=next;
    }catch{message='Не получилось изменить настройку. Проверьте разрешения браузера.';}
    finally{
      t.devicePending=false;
      if(active(t)&&t.handle===handle&&!t.busy)show(t,'connected',message);
      else if(handle.closed)try{await handle.room.disconnect();}catch{}
    }
  }
  function build(t) {
    const wrap=element(doc,'section');wrap.className='card tas-lesson-video';
    wrap.setAttribute('aria-label','Видеозвонок на занятии');
    const heading=element(doc,'h2','Видеозвонок');
    const label=element(doc,'p');label.className='tas-lesson-video-status';label.setAttribute('role','status');label.setAttribute('aria-live','polite');
    const remote=element(doc,'div'),media=element(doc,'div');remote.className='tas-lesson-video-remote';remote.hidden=true;
    const controls=element(doc,'div');controls.className='tas-lesson-video-actions';
    function button(text,kind,handler){
      const node=element(doc,'button',text);node.type='button';node.className=kind;
      node.addEventListener('click',handler);return node;
    }
    const primary=button('Подключиться','primary',()=>void join(t));
    const refresh=button('Проверить звонок','secondary',()=>void discovery(t));
    const mic=button('Микрофон','secondary',()=>void device(t,'mic'));
    const camera=button('Камера','secondary',()=>void device(t,'camera'));
    const leaveButton=button('Выйти из звонка','secondary',()=>void leave(t));
    const play=button('Включить звук собеседника','secondary',()=>{
      Promise.all([...media.querySelectorAll('audio')].map(node=>node.play())).then(()=>{play.hidden=true;},()=>{});
    });
    play.hidden=true;remote.append(media,play);
    const share=button('Ссылка ученику','secondary',()=>{
      const href=new URL('./student.html',doc.location.href);href.hash='lesson-call='+t.id;
      shareLink.value=href.href;shareLink.hidden=false;shareLink.focus();shareLink.select();
      // Returning an authorized lesson URL does not copy/send credentials.
    });
    const shareLink=element(doc,'input');shareLink.type='url';shareLink.readOnly=true;shareLink.hidden=true;
    shareLink.setAttribute('aria-label','Ссылка ученику на звонок');
    controls.append(primary,refresh,mic,camera,leaveButton,share);
    wrap.append(heading,label,remote,controls,shareLink);
    return {wrap,label,primary,refresh,mic,camera,leave:leaveButton,share,remote,media,play};
  }
  function clear(){
    const old=target;target=null;
    if(!old)return;
    old.controller.abort();
    old.ui?.wrap.remove();old.slot.hidden=true;
    if(old.handle)void disconnect(old,old.handle).catch(()=>{});
  }
  function sync(slot,lessonId,instance) {
    if(!slot||!validId(lessonId)||!getToken()) {clear();return;}
    if(target?.id===lessonId&&target.instance===instance){
      if(target.slot!==slot)target.slot.hidden=true;
      target.slot=slot;slot.hidden=true;place(target);return;
    }
    clear();slot.hidden=true;
    const controller=new AbortController();
    target={id:lessonId,slot,instance,controller,signal:controller.signal,availability:null,ui:null,
      handle:null,busy:false,discovering:false,devicePending:false,camera:false,mic:false};
    void discovery(target);
  }
  return {sync,clear};
}
