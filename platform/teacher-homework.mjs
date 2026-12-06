import {collectionPage,collectionPager} from './tas-collection.mjs';
import {nativeHomeworkDeadlineStatus} from './homework-deadline.mjs';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svg=p=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>';
const icons={search:svg('<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 6 6"/>'),arrow:svg('<path d="M5 19 19 5M9 5h10v10"/>'),plus:svg('<path d="M12 5v14M5 12h14"/>'),dots:svg('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>')};
const fmt=v=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(v)):'—';
const name=(d,id)=>(d.students||[]).find(s=>s.membershipId===id)?.studentName||'Ученик';
const avatar=s=>'<span class="hw-avatar" aria-hidden="true">'+safe(String(s||'?').trim().slice(0,1).toUpperCase())+'</span>';
const count=n=>'<span class="hw-count">'+n+'</span>';
const button=(text,attrs,kind='outline')=>'<button type="button" class="hw-button hw-'+kind+'" '+attrs+'>'+text+'</button>';
const statuses=[['overdue','Просрочено'],['done','Выполнено'],['working','В работе'],['sent','Отправлено']];
export function homeworkCards(d,now=Date.now()){
 const native=(d.nativeAssignments||[]).map(x=>({...x,source:'native',key:'native:'+x.id}));
 const external=(d.assignments||[]).map(x=>({...x,source:'external',key:'external:'+x.id,title:x.name||'Внешнее ДЗ'}));
 // Never guess a group from coincident titles/timestamps. Group only by a real
 // shared context and a real common assignment batch identifier, when present.
 const grouped=new Map(),out=[];
 for(const item of [...native,...external]){
  const batch=item.assignmentBatchId||item.batchId;
  const key=item.groupClassId&&batch?item.source+':'+item.groupClassId+':'+batch:null;
  if(key){if(!grouped.has(key)){const card={...item,key,rows:[]};grouped.set(key,card);out.push(card);}grouped.get(key).rows.push(item);}
  else out.push({...item,rows:[item]});
 }
 return out.map(card=>{
  const rows=card.rows,graded=rows.every(x=>x.source==='native'?x.scorePercent!=null:Boolean(x.submittedAt));
  const pending=rows.filter(x=>!x.submittedAt),submitted=rows.length-pending.length;
  const status=graded?'graded':pending.some(x=>nativeHomeworkDeadlineStatus(x,now).key==='overdue')?'overdue':!pending.length?'done':submitted||pending.some(x=>x.startedAt||x.inProgress===true)?'working':'sent';
  const group=(d.groups||[]).find(g=>g.id===card.groupClassId);
  return {...card,status,submitted,label:rows.length>1&&group?group.title:name(d,card.membershipId)};
 });
}
function homeworkCardModel(card,d,now){
 const first=card.rows[0],group=card.rows.length>1;
 return {key:card.key,label:String(card.label??''),title:String(card.title??''),avatars:(group?card.rows.slice(0,2).map(x=>name(d,x.membershipId)):[card.label]).map(s=>String(s||'?').trim().slice(0,1).toUpperCase()),group,submitted:card.submitted,total:card.rows.length,caption:card.status==='graded'?'Результат':'Дедлайн',value:card.status==='graded'&&first.scorePercent!=null?String(first.scorePercent)+'%':fmt(first.deadlineAt),late:nativeHomeworkDeadlineStatus(first,now).label};
}
function cardMarkup(c){
 const id=safe(c.key),initials=c.avatars.map(a=>'<span class="hw-avatar" aria-hidden="true">'+safe(a)+'</span>').join('');
 return '<article class="hw-card item" data-hw-card="'+id+'"><header><div class="hw-identity">'+(c.group?'<span class="hw-avatar-stack">'+initials+'</span>':initials)+'<div><strong title="'+safe(c.label)+'">'+safe(c.label)+'</strong>'+(c.group?'<small>Сдано '+c.submitted+' / '+c.total+'</small>':'')+'</div></div><button class="hw-icon hw-card-menu" type="button" data-hw-open="'+id+'" aria-label="Подробнее о задании">'+icons.dots+'</button></header><p class="hw-card-title">'+safe(c.title)+'</p><footer><div><strong>'+c.caption+'</strong><small>'+safe(c.value)+'</small><small class="hw-status">'+safe(c.late)+'</small></div><button class="hw-icon" type="button" data-hw-open="'+id+'" aria-label="Открыть '+safe(c.title)+'">'+icons.arrow+'</button></footer></article>';
}
export function homeworkQueueModel(d,panel='queue',pages={},now=Date.now()){
 const cards=homeworkCards(d,now),active=cards.filter(x=>panel==='checked'?x.status==='graded':x.status!=='graded');
 const groups=(panel==='checked'?[['graded','Проверенные']]:statuses).map(([id,label])=>{
  const rows=active.filter(c=>c.status===id),page=collectionPage(rows,pages,'hw-'+id,6);
  const {key,total,pages:pageCount,page:pageNumber,start,size}=page;
  return {id,label,total:rows.length,cards:page.items.map(c=>homeworkCardModel(c,d,now)),page:{key,total,pages:pageCount,page:pageNumber,start,size}};
 });
 return {groups,empty:!active.length,emptyTitle:panel==='checked'?'Пока нет проверенных работ':'Все задания на виду',emptyDetail:panel==='checked'?'Проверенные ответы появятся здесь после оценки.':'Нет текущих заданий. Нажмите «Добавить ДЗ», чтобы назначить первое.'};
}
export function renderHomeworkQueue(d,panel='queue',pages={},capture=null){
 const model=homeworkQueueModel(d,panel,pages);
 if(capture)capture(model);
 const summary=model.groups.map(g=>'<span data-status="'+g.id+'">'+g.label+' <strong>'+g.total+'</strong></span>').join('');
 return '<section class="hw-queue" data-homework-queue aria-label="Домашние задания"><div class="hw-status-summary" aria-label="Сводка статусов">'+summary+'</div>'+(model.empty?'<div class="hw-queue-empty"><span class="hw-empty-icon" aria-hidden="true">✓</span><h2>'+model.emptyTitle+'</h2><p>'+model.emptyDetail+'</p></div>':'')+model.groups.map(g=>'<section class="hw-status-section" data-hw-status="'+g.id+'" '+(!g.total?'hidden':'')+'><h2>'+g.label+' '+count(g.total)+'</h2>'+(g.total?'<div class="hw-grid">'+g.cards.map(cardMarkup).join('')+'</div>'+collectionPager(g.page):'')+'</section>').join('')+'</section>';
}
export function homeworkAudienceOptions(d,kind){
 if(kind==='individual')return (d.classes||[]).filter(c=>!c.isArchived).map(c=>{
  const student=(d.students||[]).find(s=>s.membershipId===c.studentMembershipId);
  return {id:c.id,label:c.title,memberIds:student?[student.membershipId]:[],programId:student?.programId,disabled:!student?.programId};
 });
 if(kind==='group')return (d.groups||[]).filter(g=>!g.isArchived).map(g=>{const members=(g.members||[]).filter(m=>m.isApproved).map(m=>(d.students||[]).find(s=>s.membershipId===m.membershipId)).filter(Boolean);const programs=[...new Set(members.map(s=>s.programId))];return {id:g.id,label:g.title,memberIds:members.map(s=>s.membershipId),programId:programs[0],disabled:!members.length||programs.length!==1,reason:!members.length?'Нет подтверждённых учеников':programs.length!==1?'Разные программы — назначьте отдельно':''};});
 return (d.students||[]).map(s=>({id:s.membershipId,label:s.studentName,memberIds:[s.membershipId],programId:s.programId,disabled:!s.programId}));
}
export function newHomeworkDraft(){return {id:crypto.randomUUID(),step:'audience',kind:'student',query:'',recipientId:'',mode:'new',title:'',tasks:[{prompt:'',links:['']}],deadlineHours:24,taskId:'',catalogItemId:'',createdTaskId:'',error:'',busy:false,dirty:false};}
export function homeworkPrompt(draft){
 return draft.tasks.map((t,i)=>{const prompt=t.prompt.trim(),links=t.links.map(s=>s.trim()).filter(Boolean);if(links.some(s=>{try{const u=new URL(s);return u.protocol!=='https:'&&u.protocol!=='http:';}catch{return true;}}))throw Error('Укажите корректные ссылки HTTP или HTTPS.');return (draft.tasks.length>1?'Задание '+(i+1)+'\n':'')+prompt+(links.length?'\n\nСсылки:\n'+links.join('\n'):'');}).join('\n\n').trim();
}
export function homeworkRecipientModel(d,draft){
 const q=draft.query.trim().toLocaleLowerCase('ru');
 return homeworkAudienceOptions(d,draft.kind).filter(x=>x.label.toLocaleLowerCase('ru').includes(q)).map(x=>({id:x.id,label:String(x.label??''),initial:String(x.label||'?').trim().slice(0,1).toUpperCase(),disabled:Boolean(x.disabled),detail:draft.kind==='group'?x.memberIds.length+' учеников'+(x.reason?' · '+x.reason:''):null}));
}
export function renderHomeworkRecipients(d,draft){
 const rows=homeworkRecipientModel(d,draft);
 return rows.map(x=>'<button type="button" class="hw-recipient" data-hw-recipient="'+safe(x.id)+'" '+(x.disabled?'disabled':'')+'>'+avatar(x.label)+'<span>'+safe(x.label)+(x.detail!==null?'<small>'+safe(x.detail)+'</small>':'')+'</span></button>').join('')||'<p class="hw-empty">Ничего не найдено.</p>';
}
export function homeworkComposeModel(d,draft){
 const recipient=homeworkAudienceOptions(d,draft.kind).find(x=>x.id===draft.recipientId);
 const external=draft.mode==='catalog',field=external?'catalogItemId':'taskId';
 const options=(external?(d.catalog||[]).filter(x=>x.isActive&&x.programId===recipient?.programId):(d.nativeTasks||[]).filter(x=>x.programId===recipient?.programId)).map(x=>({id:x.id,title:String(x.title||x.name||''),prompt:String(x.prompt||'')}));
 const busy=Boolean(draft.busy||draft.gradeBusy),locked=Boolean(draft.createdTaskId||draft.retryLocked);
 return {busy,locked,error:String(draft.error||''),mode:draft.mode,restricted:Boolean(draft.restricted),kind:draft.kind,title:String(draft.title||''),tasks:draft.tasks.map(t=>({prompt:String(t.prompt||''),links:t.links.map(x=>String(x||''))})),deadlineHours:Number(draft.deadlineHours),field,selected:String(draft[field]||''),options,recipient:recipient?{label:String(recipient.label??''),disabled:Boolean(recipient.disabled)}:null};
}
export function homeworkDetailModel(d,draft){
 const card=homeworkCards(d).find(c=>c.key===draft.detailKey);
 return {error:String(draft.error||''),card:card?{title:String(card.title??''),rows:card.rows.map(x=>{const label=name(d,x.membershipId);return {id:x.id,key:x.key,label:String(label),initial:String(label||'?').trim().slice(0,1).toUpperCase(),deadline:'Дедлайн: '+fmt(x.deadlineAt)+' · '+nativeHomeworkDeadlineStatus(x).label,prompt:String(x.prompt||''),answer:String(x.answer||''),native:x.source==='native',submitted:x.submittedAt?String(x.submittedAt):null,graded:x.scorePercent!=null,feedback:String(x.teacherFeedback||''),score:x.scorePercent!=null?String(x.scorePercent)+'%':null,archived:false};})}:null};
}
export function renderHomeworkDrawer(d,draft,gradeControls){
 if(!draft)return '';
 let title='Для кого задание?',body='';
 const busy=draft.busy||draft.gradeBusy,locked=Boolean(draft.createdTaskId||draft.retryLocked),disable=busy||locked?'disabled':'';
 if(draft.step==='audience'){
  body='<div class="hw-switch" role="group" aria-label="Получатель">'+[draft.restricted?'individual':'student','group'].map(k=>button(k==='student'?'Ученик':k==='individual'?'Индивидуальный класс':'Группа','data-hw-kind="'+k+'" aria-pressed="'+(k===draft.kind)+'"')).join('')+'</div><label class="hw-search"><span class="sr-only">Поиск получателя</span><input id="hwRecipientSearch" data-hw-search placeholder="Поиск" value="'+safe(draft.query)+'">'+icons.search+'</label><h3>Выберите '+(draft.kind==='student'?'ученика':draft.kind==='individual'?'индивидуальный класс':'группу')+' из списка ниже</h3><div id="hwRecipients">'+renderHomeworkRecipients(d,draft)+'</div>';
 }else if(draft.step==='detail'){
  title='Домашнее задание';const card=homeworkCards(d).find(c=>c.key===draft.detailKey);
  body=(draft.error?'<p class="hw-error" role="alert">'+safe(draft.error)+'</p>':'')+(card?'<h2>'+safe(card.title)+'</h2>'+card.rows.map(x=>'<section class="hw-detail"><div class="hw-identity">'+avatar(name(d,x.membershipId))+'<strong>'+safe(name(d,x.membershipId))+'</strong></div><p>Дедлайн: '+safe(fmt(x.deadlineAt))+' · '+safe(nativeHomeworkDeadlineStatus(x).label)+'</p>'+(x.prompt?'<h3>Условие</h3><p class="hw-prompt">'+safe(x.prompt)+'</p>':'')+(x.answer?'<h3>Ответ ученика</h3><p class="hw-prompt">'+safe(x.answer)+'</p>':'')+(x.source==='native'?gradeControls(x):'<p>Результаты внешней работы доступны в истории.</p>')+(x.scorePercent!=null?'<strong>'+safe(x.scorePercent)+'%</strong>':'')+'</section>').join(''):'<p class="hw-empty">Задание недоступно. Обновите список.</p>');
 }else{
  title='Новое ДЗ';const recipient=homeworkAudienceOptions(d,draft.kind).find(x=>x.id===draft.recipientId);
  const templateOptions=(d.nativeTasks||[]).filter(x=>x.programId===recipient?.programId);
  const catalogOptions=(d.catalog||[]).filter(x=>x.isActive&&x.programId===recipient?.programId);
  body='<form id="hwComposeForm" class="hw-compose"><p id="hwError" class="hw-error" role="alert" '+(draft.error?'':'hidden')+'>'+safe(draft.error)+'</p><fieldset '+(busy||locked?'disabled':'')+'><legend class="sr-only">Содержание домашнего задания</legend><div class="hw-switch hw-source" role="group" aria-label="Тип задания">'+[['new','Новое'],['template','Из шаблона'],['catalog','Из каталога']].filter(([k])=>!draft.restricted||k!=='catalog').map(([k,l])=>button(l,'data-hw-mode="'+k+'" aria-pressed="'+(draft.mode===k)+'"')).join('')+'</div>';
  if(draft.mode==='new'){
   body+='<label><span class="sr-only">Название задания</span><input name="title" data-hw-field="title" placeholder="Название задания" maxlength="200" required value="'+safe(draft.title)+'"></label>'+draft.tasks.map((t,i)=>'<section class="hw-task"><header><h2>Задание '+(i+1)+'</h2>'+(i?button('×','data-hw-remove-task="'+i+'" aria-label="Удалить задание '+(i+1)+'"'):'')+'</header><label><span class="sr-only">Описание задания '+(i+1)+'</span><textarea data-hw-prompt="'+i+'" placeholder="Описание задания" maxlength="10000" required rows="4">'+safe(t.prompt)+'</textarea></label><div class="hw-task-head"><h3>Ссылки</h3>'+button(icons.plus,'data-hw-add-link="'+i+'" aria-label="Добавить ссылку"','circle')+'</div>'+t.links.map((link,j)=>'<div class="hw-link-row"><span>'+(j+1)+'.</span><label><span class="sr-only">Ссылка '+(j+1)+'</span><input type="url" maxlength="2048" placeholder="Например, на Яндекс.Диск" data-hw-link="'+i+':'+j+'" value="'+safe(link)+'"></label>'+button('×','data-hw-remove-link="'+i+':'+j+'" aria-label="Удалить ссылку '+(j+1)+'"','plain')+'</div>').join('')+'<div class="hw-task-head"><h3>ⓘ Файлы</h3><button type="button" class="hw-button hw-circle" disabled aria-label="Вложения к ДЗ пока недоступны" title="Вложения к ДЗ пока не поддерживаются">'+icons.plus+'</button></div><div class="hw-drop-disabled">Вложения к ДЗ пока не поддерживаются. Добавьте ссылку на файл выше.</div></section>').join('')+button('Добавить задание','data-hw-add-task');
  }else{
   const external=draft.mode==='catalog',list=external?catalogOptions:templateOptions,field=external?'catalogItemId':'taskId';
   body+='<label><span>'+(external?'Работа из каталога':'Шаблон')+'</span><select data-hw-field="'+field+'" required><option value="">Выберите задание</option>'+list.map(x=>'<option value="'+safe(x.id)+'" '+(draft[field]===x.id?'selected':'')+'>'+safe(x.title||x.name)+'</option>').join('')+'</select></label>'+(list.length?'':'<p class="hw-empty">Нет заданий для программы получателя.</p>');
   const item=list.find(x=>x.id===draft[field]);if(item?.prompt)body+='<p class="hw-prompt">'+safe(item.prompt)+'</p>';
  }
  body+='</fieldset><section class="hw-send-box"><h3>Отправить ДЗ '+(draft.kind==='student'?'ученику':draft.kind==='individual'?'индивидуальному классу':'группе')+'</h3><div class="hw-identity">'+avatar(recipient?.label)+'<strong>'+safe(recipient?.label||'Получатель недоступен')+'</strong></div><fieldset '+disable+'><label class="hw-deadline"><span>Дедлайн</span><select data-hw-field="deadlineHours" aria-label="Срок сдачи">'+[24,48,72].map(n=>'<option value="'+n+'" '+(n===Number(draft.deadlineHours)?'selected':'')+'>'+n+' часа</option>').join('')+'</select></label>'+(draft.mode==='new'?'<label class="hw-template-note"><span>Добавить в шаблоны<small>Встроенное ДЗ сохраняется как шаблон платформы.</small></span><input type="checkbox" checked disabled aria-label="Шаблон сохраняется автоматически"></label>':'')+'</fieldset>'+(locked?'<p class="hw-empty">Данные зафиксированы для безопасного повторения отправки.</p>':'')+'<button type="submit" class="hw-button hw-solid" '+(busy||!recipient||recipient.disabled?'disabled':'')+'>'+(busy?'Отправляем…':draft.error&&locked?'Повторить отправку':'Отправить')+'</button></section></form>';
 }
 return '<div class="hw-backdrop" id="hwBackdrop"><section id="hwDrawer" class="hw-drawer '+(draft.step==='audience'?'hw-audience-drawer':'')+'" role="dialog" aria-modal="true" aria-labelledby="hwDrawerTitle" aria-busy="'+Boolean(busy)+'"><header class="hw-drawer-head">'+(draft.step==='compose'?button('‹','data-hw-back aria-label="Назад к получателю" '+disable,'plain'):'')+'<h2 id="hwDrawerTitle">'+title+'</h2>'+button('×','data-hw-close aria-label="Закрыть" '+(busy?'disabled':''),'plain')+'</header><div class="hw-drawer-scroll">'+body+'</div></section></div>';
}
