export function safeRecordingSource(value) {
  try {const u=new URL(String(value || '').trim());return u.href.length<=2048 && u.protocol==='https:' && !u.username && !u.password && (!u.port || u.port==='443') && u.hostname.includes('.') && !u.hostname.includes(':') && !/^\d+(\.\d+){3}$/.test(u.hostname) && !/(^|\.)(localhost|local)\.?$/i.test(u.hostname) ? u.href : null;} catch {return null;}
}
export function recordingSourceLink(value,safe) {
  const url=safeRecordingSource(value);if(!url) throw new Error('Источник не является допустимой HTTPS-ссылкой.');
  return `<a href="${safe(url)}" target="_blank" rel="noopener noreferrer" data-recording-source-link>Открыть источник ↗</a>`;
}
const classes=data=>[...(data.classes || []).map(c=>({...c,key:'individual:'+c.id})),...(data.groups || []).map(c=>({...c,key:'group:'+c.id}))];
const classKey=row=>row.groupClassId?'group:'+row.groupClassId:'individual:'+row.individualClassId;
// Native datetime-local fields have no offset. Use the viewer's device timezone,
// rejecting impossible local dates/times and retaining an unchanged saved instant.
export function recordingLocalValue(value) {
  const d=new Date(value);if(!value||!Number.isFinite(+d))return '';
  const p=n=>String(n).padStart(2,'0');
  return `${String(d.getFullYear()).padStart(4,'0')}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function recordingLocalInstant(wall,previous=null) {
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall))return null;
  if(previous&&recordingLocalValue(previous)===wall)return new Date(previous).toISOString();
  const d=new Date(wall);return Number.isFinite(+d)&&recordingLocalValue(d)===wall?d.toISOString():null;
}
const date=value=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
export function recordingLessonOptions(data) {
  const all=classes(data);
  return (data.lessons || []).map(l=>({...l,owner:all.find(c=>c.key===classKey(l))})).filter(l=>l.owner && !l.owner.isArchived);
}
export function resolveRecordingContext(data,context) {
  if(!context || !['individual','group'].includes(context.classKind)) return null;
  const owner=classes(data).find(c=>c.key===context.classKind+':'+context.classId);
  const lesson=(data.lessons || []).find(l=>l.id===context.lessonId && classKey(l)===owner?.key);
  return owner && lesson?{owner,lesson,canWrite:!owner.isArchived}:null;
}
export function beginLessonRecordings(data,state,item,lessonId,intent='list',recordingId='') {
  const context={classId:item.id,classKind:item.kind,lessonId};
  const resolved=resolveRecordingContext(data,context);
  if(!resolved || !['list','new','edit'].includes(intent)) throw new Error('Занятие больше недоступно в выбранном классе.');
  if(intent!=='list' && !resolved.canWrite) throw new Error('Класс архивирован. Изменение записей недоступно.');
  if(intent==='edit' && !(data.recordings || []).some(r=>r.id===recordingId && r.lessonId===lessonId)) throw new Error('Запись не относится к выбранному занятию.');
  return {...state,section:'recordings',recordingQuery:'',recordingClass:'',recordingLessonId:lessonId,recordingEditor:intent==='new'?'new':intent==='edit'?recordingId:'',recordingContext:context,
    recordingReturnState:{...(state.recordingReturnState || state),recordingContext:null,recordingReturnState:null}};
}
export function leaveLessonRecordings(state) {
  return state.recordingReturnState?{...state.recordingReturnState,recordingContext:null,recordingReturnState:null}:
    {...state,recordingContext:null,recordingReturnState:null,recordingLessonId:'',recordingEditor:''};
}
const accessLabel=r=>!r.isAvailable?'Выдача ссылки закрыта':r.accessUntil && Date.parse(r.accessUntil)<=Date.now()?'Срок истёк':r.accessUntil?'Ссылка до '+date(r.accessUntil):'Для участников занятия · без ограничения по времени';
export function renderLessonRecordings(lesson,item,data,safe) {
  const resolved=resolveRecordingContext(data,{classId:item.id,classKind:item.kind,lessonId:lesson.id});
  if(!Array.isArray(data.recordings)) return '<section class="card stack" data-lesson-recordings><h2>Доступ к записи</h2><p role="status">Загружаем записи занятия…</p><button type="button" class="secondary" data-retry-overview>Повторить загрузку</button></section>';
  const rows=data.recordings.filter(r=>r.lessonId===lesson.id);
  return `<section class="card stack" style="min-width:0;overflow-wrap:anywhere" data-lesson-recordings="${safe(lesson.id)}"><div class="section-head"><h2>Доступ к записи</h2><span class="pill">${rows.length}</span></div>
    ${rows.length?rows.map(r=>`<article class="item" style="flex-wrap:wrap" data-recording-row="${safe(r.id)}"><div style="min-width:0;overflow-wrap:anywhere"><strong>${safe(r.title)}</strong><small>${safe(accessLabel(r))}</small><div data-recording-source></div></div><div class="row"><button type="button" class="secondary small-button" data-recording-open="${safe(r.id)}">Получить ссылку</button>${resolved?.canWrite?`<button type="button" class="secondary small-button" data-lesson-recording-edit="${safe(r.id)}" data-recording-lesson="${safe(lesson.id)}">Изменить доступ</button>`:''}</div></article>`).join(''):'<p class="muted">К занятию пока не добавлены ссылки на записи.</p>'}
    <div class="row">${resolved?.canWrite?`<button type="button" class="primary" data-lesson-recording-new="${safe(lesson.id)}">Добавить запись</button>`:''}${resolved?`<button type="button" class="secondary" data-lesson-recording-library="${safe(lesson.id)}">Записи занятия в библиотеке</button>`:''}</div>
    <p class="muted small">Выдача ссылки зависит от участия в занятии и срока. Просмотр у внешнего источника настраивается отдельно.</p>
    ${!resolved?'<p class="muted small">Добавление записи доступно для занятия, связанного с классом.</p>':!resolved.canWrite?'<p class="muted small">Класс архивирован. Записи доступны преподавателю для просмотра.</p>':''}</section>`;
}
export function recordingWriteAction(editor,values={},context=null) {
  const title=String(values.title || '').trim(),sourceUrl=safeRecordingSource(values.sourceUrl),lessonId=String(values.lessonId || '');
  if(!title || title.length>250 || !sourceUrl || !lessonId) throw new Error('Укажите занятие, название и HTTPS-ссылку на источник.');
  if(context && (lessonId!==context.lessonId || (editor && editor.lessonId!==context.lessonId))) throw new Error('Запись должна относиться к открытому занятию.');
  const expectedRevision=editor?Number(values.revision):0;
  if(editor && (!Number.isInteger(expectedRevision)||expectedRevision<1)) throw new Error('Обновите запись перед изменением.');
  let accessUntil=null;
  if(values.accessUntil) {
    accessUntil=recordingLocalInstant(values.accessUntil,editor?.accessUntil);
    if(!accessUntil) throw new Error('Проверьте срок доступа.');
  }
  return {path:editor?'recordings/'+encodeURIComponent(editor.id)+'/edit':'recordings',body:{lessonId,title,sourceUrl,expectedRevision,accessUntil,isAvailable:values.isAvailable!==false},keys:['recordings']};
}
export function renderRecordingLibrary(data,state,safe,interactiveEnabled=false,capture=null) {
  const all=classes(data),rows=(data.recordings || []).filter(r=>!state.recordingLessonId || r.lessonId===state.recordingLessonId),query=String(state.recordingQuery || '').trim().toLocaleLowerCase('ru');
  const context=resolveRecordingContext(data,state.recordingContext);
  const filtered=rows.filter(r=>(!state.recordingLessonId || r.lessonId===state.recordingLessonId) && (!state.recordingClass || classKey(r)===state.recordingClass) && (!query || [r.title,r.lessonTitle,all.find(c=>c.key===classKey(r))?.title].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(query)));
  const model={total:filtered.length,disabled:Boolean(context&&!context.canWrite),context:Boolean(context),groups:all.filter(c=>filtered.some(r=>classKey(r)===c.key)).map(c=>({id:c.key,title:String(c.title??''),rows:filtered.filter(r=>classKey(r)===c.key).map(r=>({id:String(r.id),title:String(r.title??''),caption:(r.lessonTitle||'Занятие')+' · '+date(r.lessonAt),access:!r.isAvailable?'Выдача ссылки закрыта':r.accessUntil&&Date.parse(r.accessUntil)<=Date.now()?'Срок истёк':r.accessUntil?'Ссылка до '+date(r.accessUntil):'Без ограничения по времени'}))})),classes:[{id:'',label:'Все записи · '+rows.length,active:!state.recordingClass},...all.filter(c=>rows.some(r=>classKey(r)===c.key)).map(c=>({id:c.key,label:String(c.title??'')+' · '+rows.filter(r=>classKey(r)===c.key).length,active:state.recordingClass===c.key}))]};
  if(capture)capture('recordings',model);
  const editor=rows.find(r=>r.id===state.recordingEditor),editing=state.recordingEditor==='new'||editor;
  const options=recordingLessonOptions(data).filter(l=>!context || l.id===context.lesson.id),until=recordingLocalValue(editor?.accessUntil);
  const current=editor && !options.some(l=>l.id===editor.lessonId)?(data.lessons || []).find(l=>l.id===editor.lessonId):null;
  const form=editing&&(!state.recordingContext||context?.canWrite)?{editing:Boolean(editor),lessonId:String(current?.id||editor?.lessonId||context?.lesson.id||''),locked:Boolean(context),options:[...(current?[{id:String(current.id),label:'Архив · '+(current.title||date(current.lessonAt))}]:[]),...options.map(l=>({id:String(l.id),label:l.owner.title+' · '+(l.title||'Занятие')+' · '+date(l.lessonAt)}))],title:String(editor?.title||''),sourceUrl:String(editor?.sourceUrl||''),until,available:!editor||Boolean(editor.isAvailable)}:null;
  if(capture&&form)capture('recordingForm',form);
  return `<section class="stack" data-library data-recording-library><div class="section-head"><p class="muted small">Записи занятий</p><button type="button" class="primary" data-recording-create ${context && !context.canWrite?'disabled':''}>Добавить ссылку на запись</button></div>
    <div class="class-tabs" role="group" aria-label="Раздел библиотеки"><button type="button" data-library-section="materials">Материалы</button><button type="button" class="active" aria-pressed="true" data-library-section="recordings">Записи занятий</button>${interactiveEnabled?'<button type="button" data-library-section="interactives">Интерактивы</button>':''}</div>
    <label>Поиск записей<input type="search" data-recording-search value="${safe(state.recordingQuery || '')}" placeholder="Название, класс или занятие"></label>
    ${state.recordingContext?`<section class="card stack" data-recording-context="${safe(context?.lesson.id || '')}"><strong>${safe(context?context.owner.title+' · '+(context.lesson.title || 'Занятие')+' · '+date(context.lesson.lessonAt):'Занятие больше недоступно')}</strong><div class="row"><button type="button" class="secondary" data-recording-return>К занятию</button><button type="button" class="secondary" data-recording-all>Вся библиотека записей</button></div></section>`:''}
    <p class="muted small">Записи находятся у внешнего источника. Объём видео здесь не хранится и в лимит файлов не входит. Права просмотра у источника настраиваются отдельно.</p>
    ${form?`<form id="recordingForm" class="card stack" data-library-item="recording:${safe(editor?.id || 'new')}" data-recording-id="${safe(editor?.id || '')}" data-revision="${editor?.revision || 0}" data-context-lesson-id="${safe(context?.lesson.id || '')}"><h3>${form.editing?'Изменить запись':'Ссылка на запись'}</h3>
      <label>Занятие<select name="lessonId" required ${context?'disabled':''}><option value="">Выберите занятие</option>${form.options.map(l=>`<option value="${safe(l.id)}" ${form.lessonId===l.id?'selected':''}>${safe(l.label)}</option>`).join('')}</select></label>
      <label>Название<input name="title" required maxlength="250" value="${safe(form.title)}"></label><label>HTTPS-ссылка на запись<input name="sourceUrl" type="url" required maxlength="2048" value="${safe(form.sourceUrl)}" placeholder="https://…"></label>
      <label>Выдавать ссылку до<input name="accessUntil" type="datetime-local" value="${safe(form.until)}"></label><p class="muted small">Пустой срок — без ограничения по времени. Срок ограничивает выдачу ссылки в платформе; уже полученную ссылку внешний сервис может продолжать открывать.</p>
      <label class="row"><input name="isAvailable" type="checkbox" ${form.available?'checked':''}>Доступна ученикам занятия</label><div class="row"><button type="submit" class="primary">Сохранить запись</button><button type="button" class="secondary" data-recording-cancel>Отмена</button></div></form>`:''}
    <div class="library-layout"><section class="card stack" data-recording-results><h3>Записи · ${model.total}</h3>${model.total?model.groups.map(c=>`<section class="stack"><h3>${safe(c.title)} · ${c.rows.length}</h3>${c.rows.map(r=>`<article class="item" data-recording-row="${safe(r.id)}"><div style="min-width:0;overflow-wrap:anywhere"><strong>${safe(r.title)}</strong><small>${safe(r.caption)}</small><small>${safe(r.access)}</small><div data-recording-source></div></div><div class="row"><button type="button" class="secondary small-button" data-recording-open="${safe(r.id)}">Получить ссылку</button><button type="button" class="secondary small-button" data-recording-edit="${safe(r.id)}" ${model.disabled?'disabled':''}>Изменить</button></div></article>`).join('')}</section>`).join(''):'<p class="muted">Записей не найдено. Добавьте ссылку на запись конкретного занятия.</p>'}</section>
    <aside class="card stack"><h3>Классы</h3>${model.classes.map(c=>`<button type="button" class="secondary" ${c.id?'style="white-space:normal;overflow-wrap:anywhere"':''} data-recording-class="${safe(c.id)}" ${model.context?'disabled':''} aria-pressed="${c.active}">${safe(c.label)}</button>`).join('')}<p class="muted small">Учитываются ссылки на записи. Размер видео у внешнего источника неизвестен.</p></aside></div></section>`;
}
export function studentRecordingRowsModel(rows){
 return rows.map(r=>({id:String(r.id),title:String(r.title??''),caption:String(r.classTitle??'')+' · '+date(r.lessonAt),until:r.accessUntil?'Ссылка доступна до '+date(r.accessUntil):''}));
}
export function renderStudentRecordingRows(rows,safe){
 return rows.length?rows.map(r=>'<article class="card" data-recording-row="'+safe(r.id)+'"><strong>'+safe(r.title)+'</strong><p>'+safe(r.caption)+'</p>'+(r.until?'<p>'+safe(r.until)+'</p>':'')+'<button type="button" data-recording-open="'+safe(r.id)+'">Получить ссылку</button><div data-recording-source></div></article>').join(''):'<p class="muted">Доступных записей пока нет.</p>';
}
export function renderStudentRecordings(rows,safe){return renderStudentRecordingRows(studentRecordingRowsModel(rows),safe);}
