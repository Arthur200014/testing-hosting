import {createInteractiveSessionClient} from './interactive-session-client.mjs';
import {createSandboxedInteractiveFrame} from './interactive-lesson-broker.mjs';
const formulaId='ege-task17-planimetry-kitchen-v1';
const spongeId='ege9-spongebob-guide-current-v1';
const finiteGuideIds=new Set(['ege13-trig-diary-shared-guide-v1','ege07-mud-academy-trig-any-angle-guide','ege06-log-academy-shrek-guide','ege9-algebra-bikini-bottom-guide-v2','ege05-probability-minion-guide-v3','ege10-minecraft-guide-v15-stable-ui-systems','ege13-guide-corporation-equations-v9','ege07-swamp-guide-shrek-scroll-v3','ege-task12-derivatives-guide-v1','ege-task02-vector-worksheets-v1','ege-task16-finance-worksheets-v1','ege16-simpsons-guide-v5-realbank']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const modes=Object.freeze({'teacher-led':'Учитель ведёт','shared':'Общая работа','personal':'Самостоятельная работа'});
const key=c=>c.kind+'/'+c.id;
const validClass=c=>['individual','group'].includes(c.kind)&&uuid.test(c.id);
export function classChoices(data){
 return [...(data.classes||[]).map(c=>({...c,kind:'individual',members:[{membershipId:c.studentMembershipId,studentName:c.studentName,isApproved:true}]})),...(data.groups||[]).map(c=>({...c,kind:'group'}))]
 .filter(c=>validClass(c)&&!c.isArchived&&c.members?.some(m=>m.isApproved&&uuid.test(m.membershipId)));
}
// A lesson shortcut uses only approved participants of this saved lesson.
export function lessonInteractiveClass(data,item,lesson){
 if(!item?.persistent||item.isArchived||!lesson||!validClass(item))return null;
 const belongs=item.kind==='group'?lesson.groupClassId===item.id&&!lesson.individualClassId:lesson.individualClassId===item.id&&!lesson.groupClassId;
 if(!belongs)return null;
 const klass=classChoices(data).find(c=>c.id===item.id&&c.kind===item.kind);
 if(!klass)return null;
 const attendees=new Set((lesson.participants||[]).map(x=>x.membershipId));
 const members=klass.members.filter(m=>m.isApproved&&attendees.has(m.membershipId));
 return members.length?{...klass,members}:null;
}
export function createAssignment({material,klass,mode,participantIds,requestId}){
 if(!material||!klass||!validClass(klass)||!Object.hasOwn(modes,mode)||!uuid.test(requestId))throw new Error('Проверьте параметры занятия.');
 const allowed=new Set(klass.members?.filter(m=>m.isApproved).map(m=>m.membershipId));
 if(!Array.isArray(participantIds)||!participantIds.length||participantIds.length>100||new Set(participantIds).size!==participantIds.length||participantIds.some(x=>!uuid.test(x)||!allowed.has(x)))throw new Error('Выберите доступных учеников.');
 if(material.id==='ege-task17-planimetry-tasks-v1'&&participantIds.length>2)throw new Error('Для задачника выберите одного или двух учеников.');
 if(material.id===spongeId&&participantIds.length>8)throw new Error('Для этого гайда выберите от одного до восьми учеников.');
 if(finiteGuideIds.has(material.id)&&participantIds.length>2)throw new Error('Для этого гайда выберите одного или двух учеников.');
 if(material.id===formulaId&&participantIds.length>2)throw new Error('Для кухни формул выберите одного или двух учеников.');
 return {requestId,materialId:material.id,materialVersion:material.version,mode,classKind:klass.kind,classId:klass.id,participantIds:[...participantIds].sort()};
}
export const interactiveLibraryEnabled=(origin,doc=globalThis.document)=>origin===globalThis.location?.origin&&Boolean(doc?.querySelector('meta[name="tas-interactives"][content="1"]'));
export function createInteractiveLibrary({origin,role,getToken,getClasses,fresh=async()=>{},enabled=interactiveLibraryEnabled(origin),doc=globalThis.document,lessonContext=false,directFormula17=false,presenters=null}){
 const formulaOnly=lessonContext||directFormula17;
 let generation=0,request=0,root=null,catalog=null,rows=[],selection='',materialId='',mode='shared',members=[],pending=null,loading=false,saving=false,notice='',failure=false,dialog=null,frame=null,client=null,launch=0,pdfUrl=null,catalogDispose=null,sessionPresentation=null;
 const classes=()=>getClasses().filter(validClass);
 const chosen=()=>classes().find(c=>key(c)===selection);
 const material=(id,version)=>catalog?.find(m=>m.id===id&&m.version===version);
 const validSession=s=>s&&uuid.test(s.id||'')&&typeof s.materialId==='string'&&Number.isSafeInteger(s.materialVersion)&&s.materialVersion>0&&Object.hasOwn(modes,s.mode)&&validClass({kind:s.classKind,id:s.classId});
 const validMaterial=m=>m&&typeof m.id==='string'&&Number.isSafeInteger(m.version)&&m.version>0&&typeof m.title==='string'&&typeof m.path==='string'&&typeof m.launchReady==='boolean';
 const incompatible=()=>new Error('Версия интерактивного урока несовместима.');
 const api=async(path,body,signal)=>{
  const g=generation;await fresh();if(g!==generation||!getToken()||signal?.aborted)throw new Error('Сессия завершилась.');
  const response=await fetch(origin+'/api/v1/'+role+'/interactive-lessons/'+path,{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+getToken(),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  if(g!==generation||signal?.aborted)throw new Error('Сессия завершилась.');
  if(!response.ok)throw new Error(response.status===404?'Занятие недоступно.':response.status===409?'Параметры предыдущего назначения отличаются.':'Не удалось выполнить запрос. Повторите попытку.');
  const value=await response.json();if(g!==generation||signal?.aborted)throw new Error('Сессия завершилась.');
  if(path==='catalog'&&(!Array.isArray(value)||!value.every(validMaterial)))throw incompatible();
  if(path.startsWith('sessions?')&&(!Array.isArray(value)||!value.every(validSession)))throw incompatible();
  if(path==='sessions'&&body&&(!validSession(value)||value.materialId!==body.materialId||value.materialVersion!==body.materialVersion||value.classId!==body.classId||value.classKind!==body.classKind||value.mode!==body.mode))throw incompatible();
  return value;
 };
 const node=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 function button(text,action,disabled=false,cls='secondary'){
  const b=node('button',text,cls);b.type='button';b.disabled=disabled;b.onclick=action;return b;
 }
 const listeners=new Set();let snapshot=null;
 function publish(){snapshot={role,enabled,generation,directFormula17,lessonContext,classes:classes(),catalog:catalog&&[...catalog],rows:[...rows],selection,materialId,mode,members:[...members],loading,saving,notice,failure};for(const fn of listeners)fn();}
 function announce(text,error=false){notice=text;failure=error;if(presenters){publish();return;}const n=root?.querySelector('[data-interactive-status]');if(n){n.textContent=text;n.setAttribute('role',error?'alert':'status');}}
 async function copyStudentLink(id,report=announce){
  if(role!=='teacher'||!uuid.test(id))return;
  const link=origin+'/board-pilot/cabinet/student.html#interactive='+id;
  try{await navigator.clipboard.writeText(link);report('Ссылка скопирована.');}catch{report(link);}
 }
 function studentLinkButton(id,report=announce){return button('Скопировать ссылку ученику',()=>void copyStudentLink(id,report));}
 function select(label,options,value,onchange,focus){
  const l=node('label',label),s=node('select');s.dataset.intFocus=focus;
  for(const [v,t] of options){const o=node('option',t);o.value=v;s.append(o);}s.value=value;s.disabled=saving;s.onchange=()=>onchange(s.value);l.append(s);return l;
 }
 function resetClass(value){selection=value;members=(chosen()?.members||[]).filter(m=>m.isApproved).map(m=>m.membershipId);if(formulaOnly&&members.length>2)members=[];rows=[];pending=null;}
 function paint(){
  if(presenters){publish();return;}
  if(!root?.isConnected)return;
  const active=doc.activeElement;
  const proxy=directFormula17&&active?.matches('[data-tas-select-trigger]');
  const focus=root.contains(active)?(proxy?active.parentElement.querySelector('select'):active)?.dataset.intFocus:null;
  const wrap=node('div',null,'stack'),head=node('div',null,'section-head');
  const refresh=()=>directFormula17&&!classes().length?doc.location.reload():load(true);
  head.append(node(directFormula17?'h1':'h2',formulaOnly?'Кухня формул · №17':role==='teacher'?'Интерактивные уроки':'Назначенные интерактивы'),button('Обновить',refresh,saving||loading));wrap.append(head);
  const status=node('p',notice);status.dataset.interactiveStatus='';status.setAttribute('role',failure?'alert':'status');wrap.append(status);
  if(!catalog){if(loading)wrap.append(node('p','Загрузка каталога…','muted'));root.replaceChildren(wrap);return;}
  if(directFormula17&&!materialId){wrap.append(node('p','Интерактив №17 недоступен. Повторите позже.'));root.replaceChildren(wrap);return;}
  if(directFormula17&&!classes().length){wrap.append(node('p','Нет доступных классов. Добавьте класс с подтверждённым учеником в TAS и перезагрузите страницу.'));root.replaceChildren(wrap);return;}
  if(lessonContext)wrap.append(node('p','Участники текущего занятия. Запуски сохраняются в классе.','muted small'));else wrap.append(select('Класс',[['','Выберите класс'],...classes().map(c=>[key(c),c.title])],selection,v=>{resetClass(v);void load();},'class'));
  const klass=chosen();
  if(role==='teacher'&&(!directFormula17||klass)){
   const form=node('form',null,'stack');
   if(!formulaOnly)form.append(select('Учебный материал',[['','Выберите интерактив'],...catalog.map(m=>[m.id,m.title])],materialId,v=>{materialId=v;pending=null;paint();},'material'));
   form.append(select('Режим',Object.entries(modes),mode,v=>{mode=v;pending=null;},'mode'));
   const fields=node('fieldset',null,'stack');fields.disabled=saving;fields.append(node('legend',directFormula17?'Участники · 1 или 2 ученика':materialId===spongeId?'Участники · до 8 учеников':'Участники'));
   const limitChoices=()=>{if(directFormula17||finiteGuideIds.has(materialId)||materialId===spongeId)for(const box of fields.querySelectorAll('input'))box.disabled=!box.checked&&members.length>=(materialId===spongeId?8:2);};
   for(const m of klass?.members?.filter(m=>m.isApproved)||[]){
    const label=node('label',null,'row'),box=node('input');box.type='checkbox';box.checked=members.includes(m.membershipId);
    box.onchange=()=>{members=box.checked?[...new Set([...members,m.membershipId])]:members.filter(x=>x!==m.membershipId);pending=null;limitChoices();save.disabled=!klass||!materialId||!members.length||saving||loading;};
    label.append(box,doc.createTextNode(m.studentName||'Ученик'));fields.append(label);
   }
   limitChoices();
   const save=button(saving?'Сохранение…':formulaOnly?'Создать и открыть':'Создать назначение',null,saving||loading||!klass||!materialId||!members.length,'primary');save.type='submit';save.dataset.intFocus='save';
   const hint=rows.length?'Чтобы продолжить занятие, откройте сохранённый запуск ниже.':'После создания занятия скопируйте ссылку для учеников.';
   form.append(fields,node('p',directFormula17?hint:'Назначения хранятся отдельно от ДЗ. Запуск доступен после проверки учебного материала.','muted small'),save);
   form.onsubmit=e=>{e.preventDefault();e.stopPropagation();void submit();};wrap.append(form);
  }
  wrap.append(node(directFormula17?'h2':'h3',formulaOnly?'Сохранённые запуски класса':role==='teacher'?'Сохранённые запуски':'Ваши занятия'));
  if(!klass)wrap.append(node('p','Выберите класс.','muted'));
  else if(loading)wrap.append(node('p','Загрузка занятий…','muted'));
  else if(!rows.length)wrap.append(node('p','Назначений пока нет.','muted'));
  else for(const row of rows){
   const m=material(row.materialId,row.materialVersion),card=node('article',null,'card stack');
   const title=directFormula17?(row===rows[0]?'Последний запуск · ':'Запуск · ')+row.id.slice(0,8):m?.title||row.materialId;
   card.append(node('strong',title),node('small',modes[row.mode]||row.mode));
   if(m?.launchReady){
    const openButton=button('Открыть урок',()=>open(row.id,openButton));card.append(openButton);
    if(role==='teacher')card.append(studentLinkButton(row.id));
   }else card.append(node('small','Назначено · запуск после проверки учебного материала','muted'));
   if(row.materialId===formulaId&&m?.launchReady){
    const summary=node('div',null,'stack');summary.hidden=true;summary.setAttribute('aria-live','polite');
    const resultButton=button('Результаты игры',async()=>{
     if(!summary.hidden){summary.hidden=true;resultButton.setAttribute('aria-expanded','false');return;}
     summary.hidden=false;resultButton.setAttribute('aria-expanded','true');resultButton.disabled=true;
     summary.replaceChildren(node('p','Загрузка результатов…','muted'));
     try{
      const data=await api('sessions/'+row.id+'/formula-results');
      const roster=role==='teacher'?await api('sessions/'+row.id+'/participants'):[];
      if(!summary.isConnected)return;
      summary.replaceChildren();
      if(!data.length){summary.append(node('p','Завершённых раундов пока нет.','muted'));return;}
      const groups=new Map();
      for(const r of data){if(!groups.has(r.roundId))groups.set(r.roundId,[]);groups.get(r.roundId).push(r);}
      let index=0;
      for(const scores of groups.values()){
       summary.append(node('strong','Раунд '+(++index)));
       for(const r of scores){
        const name=role==='teacher'?(roster.find(x=>x.membershipId===r.membershipId)?.displayName||'Ученик'):'Ваш результат';
        summary.append(node('p',name+' · '+r.correctCount+' / '+r.answeredCount+' с первого раза ('+r.percent+'%) · попыток: '+r.attemptCount+' · выполнено: '+r.completedCount));
       }
      }
      summary.append(node('small','Результаты тренажёра хранятся отдельно от отчёта успеваемости.','muted'));
     }catch(e){if(summary.isConnected)summary.replaceChildren(node('p',e.message,'muted'));}
     finally{resultButton.disabled=false;}
    });
    resultButton.setAttribute('aria-expanded','false');card.append(resultButton,summary);
   }
   wrap.append(card);
  }
  root.replaceChildren(wrap);
  if(focus){
   const restore=()=>root?.querySelector('[data-int-focus="'+focus+'"]')?.focus({preventScroll:true});
   // Let the cabinet's select enhancer replace the native field before focusing it.
   if(proxy)requestAnimationFrame(()=>{if(doc.activeElement===doc.body)restore();});
   else restore();
  }
 }
 function closeLesson(){
  if(pdfUrl){URL.revokeObjectURL(pdfUrl);pdfUrl=null;}
  launch++;const f=frame;frame=null;const c=client;client=null;const d=dialog;dialog=null;const presentation=sessionPresentation;sessionPresentation=null;
  try{f?.close();c?.leave();}finally{try{presentation?.dispose();}finally{if(d){if(d.open)d.close();d.remove();}}}
 }
 async function open(id,trigger,inspectMember=null){
  if(!enabled||!uuid.test(id))return;closeLesson();const g=generation,seq=++launch;
  try{
   const session=await api('sessions/'+id);if(g!==generation||seq!==launch)return;
   if(!material(session.materialId,session.materialVersion)?.launchReady)throw new Error('Учебный материал ещё проверяется.');
   const roster=role==='teacher'?await api('sessions/'+id+'/participants'):[];
   if(g!==generation||seq!==launch)return;
   const inspection=role==='teacher'?(roster.find(x=>x.membershipId===inspectMember)|| (session.mode==='personal'?roster[0]:null)):null;
   if(role==='teacher'&&session.mode==='personal'&&!inspection)throw new Error('Нет назначенных учеников.');
   const d=node('dialog',null,'card');dialog=d;d.setAttribute('aria-label','Интерактивный урок');d.style.cssText='width:min(96vw,1600px);max-width:96vw;height:94vh;max-height:94vh;padding:12px;box-sizing:border-box';
   let state,download,back,presentation;
   if(presenters){
    d.style.cssText='';
    presentation=presenters.mountSession({dialog:d,role,mode:session.mode,close:closeLesson,
      ...(role==='teacher'?{directFormula17,inspection:roster,selectedMember:inspection?.membershipId||null,
        selectInspection:member=>void open(id,trigger,member),copyStudentLink:()=>void copyStudentLink(id,message=>{if(dialog===d)presentation?.setCopied(message);})}:{})});
    sessionPresentation=presentation;
   }else{
    const header=node('div',null,'section-head');state=node('span','Подключение…');back=button('Закрыть урок',closeLesson);state.setAttribute('role','status');download=node('a','Скачать готовый PDF','secondary');download.hidden=true;
    header.append(state,download);
    if(role==='teacher'){
     const choices=[...(session.mode==='personal'?[]:[['','Вести урок']]),...roster.map(x=>[x.membershipId,'Работа · '+x.displayName])];
     header.append(select('Просмотр',choices,inspection?.membershipId||'',v=>void open(id,trigger,v||null),'inspection'));
     if(directFormula17){const copied=node('span');copied.setAttribute('role','status');header.append(studentLinkButton(id,message=>{copied.textContent=message;}),copied);}
    }
    header.append(back);d.append(header);
   }
   doc.body.append(d);
   if(directFormula17)d.dataset.formula17Dialog='';
   d.addEventListener('close',()=>{if(dialog===d)closeLesson();if(trigger?.isConnected)trigger.focus();else if(formulaOnly)root?.querySelector('[data-int-focus="save"]')?.focus();},{once:true});d.showModal();if(presentation)presentation.activate();else back.focus();
   const c=createInteractiveSessionClient({origin,sessionId:id,getAccessToken:async()=>{await fresh();return getToken();},onStatus:s=>{if(dialog!==d)return;if(presentation)presentation.setStatus(s.state);else state.textContent=({ready:inspection?'Только просмотр':'Сохранено',syncing:'Восстановление урока…',pending:'Сохранение…',offline:'Нет связи · ожидаем подтверждение',blocked:'Доступ закрыт',conflict:'Изменение не сохранено',closed:'Урок закрыт'})[s.state]||'Подключение…';frame?.status(s);}});client=c;
   const joined=await c.connect();if(g!==generation||seq!==launch||dialog!==d){c.leave();return;}
   if(joined.id!==session.id||joined.materialId!==session.materialId||joined.materialVersion!==session.materialVersion||joined.mode!==session.mode)throw new Error('Параметры урока изменились.');
   frame=createSandboxedInteractiveFrame({document:doc,session:joined,client:c,role,inspection:inspection||null,teacherRoster:role==='teacher'&&!inspection?roster:null,onClose:()=>{if(dialog===d)closeLesson();},onPdf:(blob,mode)=>{
    if(dialog!==d)throw new Error('Lesson closed');
    if(pdfUrl)URL.revokeObjectURL(pdfUrl);
    pdfUrl=URL.createObjectURL(blob);const name=(session.materialId.includes('task17')?'planimetry':'stereometry')+'-'+mode+'.pdf';
    if(presentation)presentation.setPdf({url:pdfUrl,name,mode});else{download.href=pdfUrl;download.download=name;download.hidden=false;state.textContent='PDF готов к скачиванию.';}
   }});if(presentation)presentation.attachFrame(frame.frame);else{frame.frame.style.cssText='display:block;width:100%;height:calc(100% - 50px);border:0';if(directFormula17)frame.frame.style.height='100%';d.append(frame.frame);}
  }catch(e){if(g===generation&&seq===launch){closeLesson();announce(e.message,true);}}
 }
 async function load(reload=false){
  if(!enabled||saving)return;const g=generation,seq=++request;loading=true;notice='';failure=false;paint();
  try{
   if(!catalog||reload){const result=await api('catalog');if(g!==generation||seq!==request)return;catalog=result;if(formulaOnly){catalog=catalog.filter(m=>m.id===formulaId&&m.launchReady);materialId=catalog[0]?.id||'';}}
   if(directFormula17&&!materialId){rows=[];return;}
   const c=chosen();const result=c?await api('sessions?classKind='+encodeURIComponent(c.kind)+'&classId='+encodeURIComponent(c.id)):[];
   if(g!==generation||seq!==request)return;rows=formulaOnly?result.filter(r=>r.materialId===formulaId):result;
  }catch(e){if(g===generation&&seq===request){catalog=null;rows=[];notice=e.message;failure=true;}}
  finally{if(g===generation&&seq===request){loading=false;paint();}}
 }
 async function submit(){
  if(role!=='teacher'||saving||loading)return;const g=generation;
  try{
   pending??=createAssignment({material:catalog?.find(m=>m.id===materialId),klass:chosen(),mode,participantIds:members,requestId:crypto.randomUUID()});
   saving=true;notice='Сохранение назначения…';failure=false;paint();const saved=await api('sessions',pending);if(g!==generation)return;
   pending=null;rows=[saved,...rows.filter(x=>x.id!==saved.id)];notice='Назначение сохранено.';
   if(formulaOnly)void open(saved.id,root?.querySelector('[data-int-focus="save"]'));
  }catch(e){if(g===generation){catalog=null;rows=[];notice=e.message;failure=true;}}
  finally{if(g===generation){saving=false;paint();}}
 }
 const presentationController={role,getSnapshot:()=>snapshot,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
  refresh:()=>directFormula17&&!classes().length?doc.location.reload():void load(true),
  selectClass:value=>{if(saving||value&&!classes().some(c=>key(c)===value))return;resetClass(value);void load();},
  open:(id,trigger)=>{if(rows.some(r=>r.id===id))void open(id,trigger);},
  readFormulaResults:async(id,signal)=>{const g=generation;if(!rows.some(r=>r.id===id&&r.materialId===formulaId))throw new Error('Занятие недоступно.');const data=await api('sessions/'+id+'/formula-results',undefined,signal);const roster=role==='teacher'?await api('sessions/'+id+'/participants',undefined,signal):[];
   if(g!==generation||signal?.aborted||!rows.some(r=>r.id===id)||!Array.isArray(data))throw new Error('Сессия завершилась.');return data.map(r=>({roundId:r.roundId,correctCount:r.correctCount,answeredCount:r.answeredCount,percent:r.percent,attemptCount:r.attemptCount,completedCount:r.completedCount,...(role==='teacher'?{displayName:roster.find(x=>x.membershipId===r.membershipId)?.displayName||'Ученик'}:{})}));},
  ...(role==='teacher'?{selectMaterial:id=>{if(saving||id&&!catalog?.some(m=>m.id===id))return;materialId=id;pending=null;paint();},selectMode:value=>{if(saving||!Object.hasOwn(modes,value))return;mode=value;pending=null;paint();},setParticipant:(id,checked)=>{if(saving||!chosen()?.members?.some(m=>m.membershipId===id&&m.isApproved))return;members=checked?[...new Set([...members,id])]:members.filter(x=>x!==id);pending=null;paint();},submit:()=>void submit(),copyStudentLink:id=>{if(rows.some(r=>r.id===id))void copyStudentLink(id);}}:{})};
 function mount(element){
  if(!enabled||!element)return;
  const old=root;root=element;
  if(selection&&!chosen())resetClass('');
  if(!selection&&classes().length===1)resetClass(key(classes()[0]));
  if(presenters){publish();if(old!==root||!catalogDispose){catalogDispose?.();catalogDispose=presenters.mountCatalog(root,presentationController,role);}}
  else if(old!==root||!root.childNodes.length)paint();
  if(!catalog&&!loading)void load();else if(role==='student'&&!rows.length&&selection&&!loading&&!failure)void load();
 }
 function reset(){generation++;request++;closeLesson();if(catalogDispose){catalogDispose();catalogDispose=null;}else root?.replaceChildren();root=null;catalog=null;rows=[];selection='';materialId='';mode='shared';members=[];pending=null;loading=saving=failure=false;notice='';if(presenters)publish();}
 async function openLink(hash){
  const match=/^#interactive=([0-9a-f-]{36})$/i.exec(hash||'');if(!enabled||role!=='student'||!match||!uuid.test(match[1]))return;
  const g=generation;if(!catalog)try{const result=await api('catalog');if(g!==generation)return;catalog=result;if(presenters)publish();}catch(e){if(g===generation)announce(e.message,true);return;}
  return open(match[1]);
 }
 return {enabled,mount,reset,openLink,refresh:()=>load(true)};
}
