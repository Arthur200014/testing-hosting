// The same SVG ink engine as the theory worksheets. Only the authenticated
// cabinet supplies a live lesson, its role, scope, roster and writable streams.
import {createDrawingTransport,createSvgInkLayer,createInkPointerController} from '../../shared/interactive/v1/drawing-transport.js';
import {acceptTasLessonChannel} from '../../shared/interactive/v1/tas-lesson-channel.mjs';
import {createTasksTasAdapter} from '../../shared/interactive/v1/planimetry-tas-adapter.mjs?tasks=1';

const material='ege-task17-planimetry-tasks-v1';
const inTas=new URLSearchParams(location.search).get('tas')==='1';
// Register the receiver before the parent iframe's load event.
const connection=inTas ? acceptTasLessonChannel().catch(()=>null) : null;

// Erasing many strokes in one gesture must not overflow the cabinet channel
// (32 pending operations; 40 messages/second). Preserve event order, including
// the pen-up immediately preceding a page change.
function createOutbox(channel,active) {
  const waiting=[],sent=[];
  let timer=0,flight=0,closed=false;
  function pump() {
    if(timer||closed||!active())return;
    while(waiting.length&&flight<16) {
      const now=performance.now();
      while(sent.length&&now-sent[0]>=1050)sent.shift();
      if(sent.length>=32) {
        timer=setTimeout(()=>{timer=0;pump();},Math.ceil(1050-now+sent[0]));
        break;
      }
      const {args,resolve,reject}=waiting.shift();
      sent.push(now);flight++;
      channel.send(...args).then(resolve,reject).finally(()=>{flight--;pump();});
    }
  }
  return {
    send(...args) {
      if(closed)return Promise.reject(new Error('Урок закрыт'));
      return new Promise((resolve,reject)=>{waiting.push({args,resolve,reject});pump();});
    },
    pump,
    close() {
      closed=true;clearTimeout(timer);
      for(const entry of waiting.splice(0))entry.reject(new Error('Урок закрыт'));
    }
  };
}

// The same role picker and Atelier styling as formula.html. Do not copy
// the legacy code verifier into the workbook. Only the authenticated lesson
// channel below can grant teacher controls on a shared worksheet.
export function initJointEntry(button) {
  button.hidden=inTas;
  if(inTas)return;
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-controls','lessonModal');
  const dialog=document.createElement('dialog');
  dialog.id='lessonModal';
  dialog.setAttribute('aria-labelledby','lessonTitle');
  dialog.setAttribute('aria-describedby','lessonBody');
  dialog.innerHTML=`
    <div class="lesson-card">
      <button id="lessonClose" type="button" aria-label="Закрыть">×</button>
      <h2 id="lessonTitle">Совместный урок</h2>
      <p id="lessonBody">Учитель выбирает задачник в разделе «Библиотека» → «Интерактивы». Ученик открывает назначенный урок или переходит по ссылке учителя.</p>
      <div class="lesson-actions">
        <a class="ink-btn" target="_blank" rel="noopener noreferrer" href="https://arthur200014-testing-hosting-8c4e.twc1.net/board-pilot/cabinet/teacher.html">Войти как учитель</a>
        <a target="_blank" rel="noopener noreferrer" href="https://arthur200014-testing-hosting-8c4e.twc1.net/board-pilot/cabinet/student.html">Войти как ученик</a>
      </div>
    </div>`;
  document.body.append(dialog);
  button.addEventListener('click',()=>{
    if(dialog.open)return;
    dialog.showModal();
    dialog.querySelector('a').focus({preventScroll:true});
  });
  dialog.addEventListener('click',event=>{
    if(event.target===dialog||event.target.closest('button,a'))dialog.close();
  });
  dialog.addEventListener('close',()=>button.focus({preventScroll:true}));
}

export async function initLesson({svg,pageCount,pageIds,wirePages,wireAliases,getPage,showPage,onStatus=()=>{},tool='pen',color='#26364b',width=3}) {
  let channel,adapter,outbox,unsubscribe,pointer,stream,layer;
  let state=inTas?'syncing':'local',joined=false,disposed=false,storageError=false,lastStatus='';
  const active=()=>!disposed&&joined&&(state==='ready'||state==='pending');
  const writable=(stream,kind)=>channel?.capabilities.writable?.[stream]?.includes(kind)===true;
  const sharedTeacher=()=>active()&&adapter?.teacher===true&&
    ['shared','teacher-led'].includes(channel.session.mode)&&channel.session.participantSlot===0&&
    !channel.capabilities.readOnly&&writable('shared','page')&&writable('shared','ink');
  const personal=()=>!!adapter?.personal;
  const canWrite=()=>!disposed&&(!inTas||active()&&!channel.capabilities.readOnly);
  const canDraw=()=>canWrite()&&(!inTas||writable(adapter.teacher||channel.session.mode==='shared'?'shared':'personal','ink'));
  const canNavigate=()=>canWrite()&&(!inTas||sharedTeacher()||personal()&&writable('personal','page'));
  const canClear=()=>canDraw()&&(!inTas||sharedTeacher()||personal());
  const canExport=()=>!disposed&&(!inTas||sharedTeacher()&&channel.capabilities.pdf===true);
  // Prior worksheets used surfaces p1..p157. New ink follows the original
  // MathM number (which skips 58), not the position in the chapter list.
  // Never migrate, clear or overwrite previous lessons or local worksheets.
  const numbers=pageIds.map(Number);
  if(numbers.length!==pageCount||new Set(numbers).size!==pageCount||
     !numbers.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=83&&n!==58))
    throw new Error('Неверные номера задач');
  // Keep the 82 historical wire sheet numbers, independent of the order of
  // the curated workbook. An omitted analogue can redirect navigation only:
  // its ink remains attached to its own surface and must never be copied.
  const wireCount=82, localPage=new Map();
  if(!Array.isArray(wirePages)||wirePages.length!==pageCount||
     !Array.isArray(wireAliases)||wireAliases.length!==pageCount)
    throw new Error('Нет карты листов');
  wirePages.forEach((wire,i)=>{
    if(!Array.isArray(wireAliases[i]))throw new Error('Неверные соответствия листов');
    for(const n of [wire,...wireAliases[i]]){
      if(!Number.isSafeInteger(n)||n<1||n>wireCount||localPage.has(n))
        throw new Error('Неверный номер листа');
      localPage.set(n,i+1);
    }
  });
  if(localPage.size!==wireCount)throw new Error('Неполная карта листов');
  const wirePage=n=>wirePages[n-1];
  // The generic adapter starts at 1 even when no page event has ever arrived.
  // Such a new lesson starts at our first local exercise. A replayed sheet:1,
  // by contrast, must show the original first exercise (or its replacement).
  let lessonPage=1;
  const soloScope=material+'-mathm-solo';
  const surface=n=>'p'+(200+numbers[n-1]);
  const getSurface=()=>surface(getPage());
  const getAuthor=()=>adapter?.member||'solo';
  const validPage=n=>Number.isSafeInteger(n)&&n>=1&&n<=pageCount;
  function publish() {
    const role=channel?.capabilities.readOnly?'Только просмотр':sharedTeacher()?'Учитель':
      personal()?'Самостоятельная работа':channel?.session.mode==='teacher-led'?'Учитель ведёт · личные записи':'Общая работа';
    // The cabinet shows write progress. Keep the role width stable while drawing.
    const message=({
      local:storageError?'Записи только до закрытия страницы':'Самостоятельная работа',
      syncing:'Подключение к уроку…',ready:role,pending:role,offline:'Нет связи с уроком',
      blocked:'Откройте урок из списка назначенных занятий',closed:'Урок закрыт',conflict:'Изменения не сохранены. Откройте урок заново.'
    })[state]||'Урок недоступен';
    const status={inTas,teacher:sharedTeacher(),student:!!adapter&&!adapter.teacher,personal:personal(),
      connected:active(),readOnly:!canWrite(),canDraw:canDraw(),canClear:canClear(),
      canNavigate:canNavigate(),canExport:canExport(),message};
    const key=JSON.stringify(status);
    if(key!==lastStatus){lastStatus=key;onStatus(status);}
  }
  function display(n) {
    if(!validPage(n)||n===getPage())return;
    pointer?.flush();showPage(n);layer?.setSurface(surface(n));
  }
  function dispose() {
    if(disposed)return;
    disposed=true;state='closed';unsubscribe?.();
    pointer?.dispose();stream?.dispose();layer?.dispose();
    outbox?.close();adapter?.dispose();channel?.close();publish();
  }
  function failed() {
    if(disposed)return;
    if(inTas)state='conflict';else storageError=true;
    publish();
  }
  function attachInk() {
    layer=createSvgInkLayer({svg,surface:getSurface()});
    const options={scope:adapter?.scope||soloScope,onError:failed,
      onChange:(stroke,flags)=>layer.apply(stroke,flags)};
    if(inTas) {
      stream=createDrawingTransport({...options,mode:'live-v2',transport:adapter.ink,interval:40});
    } else {
      let storage;
      try{storage=window.localStorage;}catch{storageError=true;}
      stream=createDrawingTransport({...options,mode:'solo',storage,storageKey:soloScope+':ink'});
    }
    pointer=createInkPointerController({svg,stream,canDraw:()=>canDraw()&&!document.querySelector('dialog[open]'),getSurface,getAuthor,
      canErase:stroke=>sharedTeacher()||stroke.author===getAuthor(),
      getMetadata:()=>({kind:'page',page:wirePage(getPage())}),initialTool:tool,color,width});
  }
  const api={
    inTas:()=>inTas,isTeacher:sharedTeacher,
    setTool:value=>pointer?.setTool(value),setColor:value=>pointer?.setColor(value),
    setWidth:value=>pointer?.setWidth(value),undo:()=>pointer?.undo()??false,
    clear() {
      if(!canClear())return;
      pointer.flush();
      for(const r of stream.getRecords(getSurface()))stream.erase(r.id);
    },
    async navigate(n) {
      if(!canNavigate()||!validPage(n)||n===getPage())return;
      pointer.flush();
      if(inTas) {
        try{await adapter.navigate(wirePage(n));lessonPage=n;}catch{failed();return;}
        if(!active())return;
      }
      display(n);
    },
    exportPdf(blob) {
      if(!inTas||!canExport())return Promise.reject(new Error('Экспорт недоступен'));
      return channel.exportPdf(blob,'all');
    },
    dispose
  };
  if(inTas) {
    publish();
    channel=await connection;
    try {
      if(!channel||channel.session.materialVersion!==1||channel.session.materialId!==material)throw new Error('Материал недоступен');
      outbox=createOutbox(channel,active);
      adapter=createTasksTasAdapter({channel:{...channel,send:outbox.send},pageCount:wireCount,onError:failed,
        onChange:({page})=>{
          lessonPage=localPage.get(page);
          if(active())display(lessonPage);
        }});
      attachInk();
      unsubscribe=channel.onStatus(({state:next})=>{
        if(disposed)return;
        if(next==='closed'||next==='blocked'){dispose();return;}
        const wasActive=active();
        state=next;
        if(next==='ready')joined=true;
        if(!wasActive&&active()){display(lessonPage);outbox.pump();}
        publish();
      });
    } catch {
      outbox?.close();adapter?.dispose();channel?.close();state='blocked';
    }
  } else attachInk();
  publish();
  window.addEventListener('pagehide',event=>{
    if(event.persisted&&!inTas)pointer?.flush();
    else dispose();
  });
  return api;
}
