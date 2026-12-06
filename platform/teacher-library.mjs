import {collectionPage,collectionPager} from './tas-collection.mjs';
import {renderRecordingLibrary} from './lesson-recordings.mjs';
import { materialAction, fileSize, renderFileUpload } from './material-file.mjs';
const unique = values => [...new Set(values.filter(Boolean))];
export const newLibraryState = () => ({query:'',kind:'all',programId:'',sort:'newest',selected:'',manageOpen:false,folderId:'',folderEditor:'',section:'materials',recordingEditor:'',recordingQuery:'',recordingClass:''});
const studentsFor = (item,data) => {
  const ids = item.kind==='group' ? (item.members || []).filter(m=>m.isApproved).map(m=>m.membershipId) : [item.studentMembershipId];
  return (data.students || []).filter(s=>ids.includes(s.membershipId) && s.isActive!==false);
};
export function libraryClasses(data) {
  return [...(data.classes || []).map(x=>({...x,kind:'individual'})),...(data.groups || []).map(x=>({...x,kind:'group'}))];
}
const ownerClass = (link,classes) => classes.find(c=>c.id===(link.groupClassId || link.individualClassId) && c.kind===(link.groupClassId?'group':'individual'));
const programsFor = (item,data) => item ? unique(studentsFor(item,data).map(s=>s.programId)) : [];
export function libraryEntries(data) {
  const classes=libraryClasses(data);
  const materials=(data.materials || []).map(m=>{
    const links=[...(data.classMaterialLinks || []).filter(l=>l.materialId===m.id),
      ...(data.topicMaterialLinks || []).filter(l=>l.materialId===m.id).map(l=>(data.classTopics || []).find(t=>t.id===l.topicId)).filter(Boolean)];
    const lessonPrograms=(data.lessonMaterialLinks || []).filter(l=>l.materialId===m.id)
      .flatMap(l=>(data.lessons || []).find(t=>t.id===l.lessonId)?.participants || [])
      .map(p=>p.programId || (data.students || []).find(s=>s.membershipId===p.membershipId)?.programId);
    return {...m,key:'material:'+m.id,kind:'material',programIds:unique([...links.flatMap(l=>programsFor(ownerClass(l,classes),data)),...lessonPrograms])};
  });
  return [...(data.nativeTasks || []).map(t=>({...t,key:'task:'+t.id,kind:'task',programIds:[t.programId]})),...materials];
}
export function filterLibrary(data, filters) {
  const query=String(filters.query || '').normalize('NFKC').toLocaleLowerCase('ru').trim();
  return libraryEntries(data).filter(x=>(!filters.folderId || (x.kind==='material' && (filters.folderId==='unfiled' ? !x.folderId : x.folderId===filters.folderId))) && (filters.kind==='all' || !filters.kind || (filters.kind==='file'?!!x.fileId:filters.kind==='material'?x.kind==='material' && !x.fileId:x.kind===filters.kind)) &&
    (!filters.programId || (filters.programId==='unlinked' ? !x.programIds.length : x.programIds.includes(filters.programId))) &&
    (!query || [x.title,x.prompt,x.url,x.fileName].filter(Boolean).join(' ').normalize('NFKC').toLocaleLowerCase('ru').includes(query)))
    .sort((a,b)=>filters.sort==='title' ? String(a.title).localeCompare(String(b.title),'ru') || a.key.localeCompare(b.key) :
      Date.parse(b.createdAt || 0)-Date.parse(a.createdAt || 0) || a.key.localeCompare(b.key));
}
export function libraryTargets(entry,data,assignment=false) {
  if(entry.kind==='material'&&entry.canReuse===false)return [];
  const classes=libraryClasses(data).filter(c=>!c.isArchived);
  const compatible = item => entry.kind==='material' || programsFor(item,data).includes(entry.programId);
  const result=[];
  if(entry.kind==='material' || assignment) for(const item of classes.filter(compatible)) {
    if(!assignment && (data.classMaterialLinks || []).some(l=>l.materialId===entry.id && ownerClass(l,[item]))) continue;
    result.push({key:'class:'+item.kind+':'+item.id,kind:'class',classId:item.id,classKind:item.kind,label:'Класс · '+item.title});
  }
  if(entry.kind==='material' || assignment) for(const lesson of data.lessons || []) {
    const item=ownerClass(lesson,classes); if(!item || !compatible(item)) continue;
    if(assignment && !studentsFor(item,data).some(s=>s.programId===entry.programId && (lesson.participants || []).some(p=>p.membershipId===s.membershipId))) continue;
    if(!assignment && (data.lessonMaterialLinks || []).some(l=>l.materialId===entry.id && l.lessonId===lesson.id)) continue;
    const instant=Date.parse(lesson.lessonAt);
    const when=Number.isFinite(instant)?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(instant)):'Дата не указана';
    result.push({key:'lesson:'+lesson.id,kind:'lesson',lessonId:lesson.id,classId:item.id,classKind:item.kind,
      label:'Занятие · '+item.title+' · '+(lesson.title || 'Занятие')+' · '+when});
  }
  if(!assignment) for(const topic of data.classTopics || []) {
    const item=ownerClass(topic,classes); if(!item || !compatible(item)) continue;
    const links=entry.kind==='task'?data.topicTaskLinks:data.topicMaterialLinks;
    if((links || []).some(l=>l.topicId===topic.id && (entry.kind==='task'?l.taskId:l.materialId)===entry.id)) continue;
    result.push({key:'topic:'+topic.id,kind:'topic',topicId:topic.id,classId:item.id,classKind:item.kind,label:'Тема · '+item.title+' · '+topic.title});
  }
  return result;
}
export function libraryAttachment(entry,target,data) {
  const allowed=libraryTargets(entry,data).find(t=>t.key===target);
  if(!allowed) throw new Error('Выберите доступное место без существующей привязки.');
  if(entry.kind==='task') return {path:'topic-tasks',body:{topicId:allowed.topicId,taskId:entry.id},keys:['topicTaskLinks']};
  if(allowed.kind==='class') return {path:'class-materials',body:{classId:allowed.classId,classKind:allowed.classKind,materialId:entry.id},keys:['classMaterialLinks']};
  if(allowed.kind==='lesson') return {path:'lesson-materials',body:{lessonId:allowed.lessonId,materialId:entry.id},keys:['lessonMaterialLinks']};
  return {path:'topic-materials',body:{topicId:allowed.topicId,materialId:entry.id},keys:['topicMaterialLinks']};
}
export function materialBindings(entry,data) {
  if(entry.kind!=='material') return [];
  const classes=libraryClasses(data);
  return [
    ...(data.classMaterialLinks || []).filter(x=>x.materialId===entry.id).map(x=>({kind:'class',id:x.id,label:'Класс · '+(ownerClass(x,classes)?.title || 'Класс')})),
    ...(data.topicMaterialLinks || []).filter(x=>x.materialId===entry.id).map(x=>{
      const topic=(data.classTopics || []).find(t=>t.id===x.topicId);
      return {kind:'topic',id:x.id,label:'Тема · '+(ownerClass(topic || {},classes)?.title || 'Класс')+' · '+(topic?.title || 'Тема')};
    }),
    ...(data.lessonMaterialLinks || []).filter(x=>x.materialId===entry.id).map(x=>{
      const lesson=(data.lessons || []).find(l=>l.id===x.lessonId);
      return {kind:'lesson',id:x.id,label:'Занятие · '+(ownerClass(lesson || {},classes)?.title || 'Класс')+' · '+(lesson?.title || String(lesson?.lessonAt || '').slice(0,10))};
    })
  ].map(x=>({...x,key:x.kind+':'+x.id}));
}
export function materialManagementAction(entry,operation,data,values={}) {
  if(entry?.kind!=='material') throw new Error('Выберите файл или материал по ссылке.');
  const root='materials/'+encodeURIComponent(entry.id);
  if(operation==='unlink') {
    const link=materialBindings(entry,data).find(x=>x.key===values.binding);
    if(!link) throw new Error('Привязка изменилась. Обновите библиотеку.');
    return {path:root+'/unlink',body:{linkKind:link.kind,linkId:link.id},keys:[{class:'classMaterialLinks',topic:'topicMaterialLinks',lesson:'lessonMaterialLinks'}[link.kind]]};
  }
  if(entry.canManage===false)throw new Error('Этот материал доступен только для чтения.');
  const expectedRevision=Number(values.revision);
  if(!Number.isInteger(expectedRevision) || expectedRevision<1) throw new Error('Обновите материал перед изменением.');
  if(operation==='move') {
    const folderId=values.folderId || null;
    if(folderId && !(data.libraryFolders || []).some(f=>f.id===folderId)) throw new Error('Выберите существующую папку.');
    return {path:root+'/move',body:{expectedRevision,folderId},keys:['materials']};
  }
  if(operation==='rename') {
    const title=String(values.title || '').trim();
    if(!title || title.length>250) throw new Error('Укажите название длиной 1–250 символов.');
    return {path:root+'/rename',body:{expectedRevision,title},keys:['materials','classMaterialLinks','topicMaterialLinks','lessonMaterialLinks']};
  }
  if(operation!=='delete') throw new Error('Неизвестное действие.');
  if(materialBindings(entry,data).length) throw new Error('Сначала снимите все привязки.');
  return {path:root+'/delete',body:{expectedRevision},keys:['materials']};
}
export function libraryUsedBytes(data) {
  return data.materialCatalog ? data.materialCatalog.totals.reduce((sum,t)=>sum+t.usedBytes,0) :
    (data.materials || []).filter(x=>x.fileId && !x.deletedAt).reduce((sum,x)=>sum+Math.max(0,Number(x.sizeBytes)||0),0);
}
export function materialManagementModel(entry,data) {
  return {key:String(entry.key),id:String(entry.id),title:String(entry.title??''),revision:Number(entry.revision||1),folderId:String(entry.folderId||''),file:Boolean(entry.fileId),manage:entry.canManage!==false,folders:(data.libraryFolders||[]).map(f=>({id:String(f.id),title:String(f.title??'')})),links:materialBindings(entry,data).map(l=>({key:String(l.key),label:String(l.label??'')}))};
}
export function renderMaterialManagement(entry,data,safe,open=false,capture=null) {
  const m=materialManagementModel(entry,data),{links,manage}=m;
  if(capture)capture(m);
  return `<details data-material-menu ${open?'open':''}><summary>Действия с материалом</summary><div class="stack" style="margin-top:16px">
    ${manage?`<form id="libraryRenameForm" class="stack" data-library-item="${safe(m.key)}" data-revision="${m.revision}">
      <label>Название в библиотеке<input name="title" maxlength="250" required value="${safe(m.title)}"></label>
      <p class="muted small">Меняется название в библиотеке, классах и кабинете ученика. Имя и содержимое файла сохраняются.</p>
      <div class="row"><button type="submit" class="primary">Сохранить название</button><button type="button" class="secondary" data-library-management-cancel>Отмена</button></div>
    </form>
    <form id="libraryMoveForm" class="stack" data-library-item="${safe(m.key)}" data-revision="${m.revision}">
      <label>Папка<select name="folderId"><option value="">Без папки</option>${m.folders.map(f=>`<option value="${safe(f.id)}" ${m.folderId===f.id?'selected':''}>${safe(f.title)}</option>`).join('')}</select></label>
      <div class="row"><button type="submit" class="secondary">Переместить</button><button type="button" class="secondary" data-library-management-cancel>Отмена</button></div>
      <p class="muted small">Перемещение сохраняет привязки и доступ учеников.</p>
    </form>`:'<p class="muted small">Материал другого преподавателя: изменять и удалять его нельзя.</p>'}
    <h3>Где используется · ${links.length}</h3>
    ${links.map(link=>`<div class="item" data-material-binding="${safe(link.key)}"><span>${safe(link.label)}</span><button type="button" class="secondary small-button" data-library-unlink="${safe(link.key)}" data-material-id="${safe(m.id)}">Отвязать</button></div>`).join('') || '<p class="muted small">Привязок нет.</p>'}
    <p class="muted small">После отвязки доступ через выбранный класс, тему или занятие прекращается. Общий материал остаётся в библиотеке.</p>
    ${manage?`<form id="libraryDeleteForm" data-library-item="${safe(m.key)}" data-revision="${m.revision}"><button type="submit" class="secondary" ${links.length?'disabled':''}>${m.file?'Удалить неиспользуемый файл':'Удалить ссылку из библиотеки'}</button></form>
    ${links.length?'<p class="muted small">Удаление доступно после снятия всех привязок.</p>':''}`:''}
  </div></details>`;
}
export function libraryFolderAction(folder,values={}) {
  const title=String(values.title || '').trim();
  if(!title || title.length>100) throw new Error('Укажите название папки длиной 1–100 символов.');
  if(!folder) return {path:'library-folders',body:{title},keys:['libraryFolders']};
  const expectedRevision=Number(values.revision);
  if(!Number.isInteger(expectedRevision) || expectedRevision<1) throw new Error('Обновите папку перед изменением.');
  return {path:'library-folders/'+encodeURIComponent(folder.id)+'/rename',body:{expectedRevision,title},keys:['libraryFolders']};
}
export function renderLibraryFolders(data,state,safe,capture=null) {
  const folders=data.libraryFolders || [], current=folders.find(f=>f.id===state.folderId);
  const editor=state.folderEditor==='create'?null:folders.find(f=>f.id===state.folderEditor);
  const count=id=>catalogCount(data,t=>id==='unfiled'?!t.folderId:t.folderId===id) ??
    (data.materials || []).filter(m=>id==='unfiled'?!m.folderId:m.folderId===id).length;
  const model={title:String(current?.title||(state.folderId==='unfiled'?'Без папки':'Вся библиотека')),rename:Boolean(current),editor:state.folderEditor==='create'||editor?{title:String(editor?.title||''),rename:Boolean(editor)}:null,folders:[{id:'',label:'Вся библиотека',active:!state.folderId,custom:false},{id:'unfiled',label:'Без папки · '+count('unfiled'),active:state.folderId==='unfiled',custom:false},...folders.map(f=>({id:f.id,label:String(f.title)+' · '+count(f.id),active:state.folderId===f.id,custom:true}))]};
  if(capture)capture(model);
  return `<section class="work-folder-panel stack" data-library-folders>
    <div class="section-head"><h2>${safe(model.title)}</h2><div class="row"><button type="button" class="secondary small-button" data-library-folder-create>Создать папку</button>${model.rename?'<button type="button" class="secondary small-button" data-library-folder-rename>Переименовать папку</button>':''}</div></div>
    <nav class="row" aria-label="Папки библиотеки" style="flex-wrap:wrap">${model.folders.map(f=>`<button type="button" class="secondary small-button" ${f.custom?'style="max-width:100%;white-space:normal;overflow-wrap:anywhere"':''} data-library-folder="${safe(f.id)}" aria-pressed="${f.active}">${safe(f.label)}</button>`).join('')}</nav>
    ${state.folderEditor==='create' || editor?`<form id="libraryFolderForm" class="stack" data-library-item="folder:${safe(editor?.id || 'new')}" data-folder-id="${safe(editor?.id || '')}" data-revision="${editor?.revision || 0}"><label>${model.editor.rename?'Название папки':'Новая папка'}<input name="title" maxlength="100" required value="${safe(model.editor.title)}"></label><div class="row"><button type="submit" class="primary">Сохранить папку</button><button type="button" class="secondary" data-library-folder-cancel>Отмена</button></div></form>`:''}
  </section>`;
}
export function libraryResultsModel(data,filters,pages={}) {
  const catalog=data.materialCatalog;
  const byKey=catalog?new Map(libraryEntries(data).map(x=>[x.key,x])):null;
  const entries=catalog?.mixedVersion===1?catalog.order.map(key=>byKey.get(key)).filter(Boolean):
    catalog?[...byKey.values()].filter(x=>x.kind==='material'):filterLibrary(data,filters);
  const total=catalogCount(data,t=>(!filters.folderId||(filters.folderId==='unfiled'?!t.folderId:t.folderId===filters.folderId))&&
    (filters.kind==='all'||(filters.kind==='file'?t.isFile:!t.isFile)));
  const totalWithTasks=total===undefined?entries.length:total+(catalog?.mixedVersion===1?catalog.taskCount:0);
  const index=filters.catalogIndex||0;
  const page=catalog?{items:entries}:collectionPage(entries,pages,'library',8);
  const rows=page.items.map(x=>({key:x.key,title:String(x.title??''),kind:x.kind==='task'?'task':x.fileId?'file':'link',caption:(x.kind==='task'?'Шаблон задания':x.fileId?'Файл · '+fileSize(x.sizeBytes):'Материал по ссылке')+' · '+(x.programIds.map(id=>(data.programs||[]).find(p=>p.id===id)?.displayName||'Программа').join(', ')||'Без программы')}));
  return {total:totalWithTasks,rows,cursor:catalog&&(index>0||catalog.nextCursor)?{index,next:Boolean(catalog.nextCursor)}:null,page:catalog?null:((({key,total,pages,page,start,size})=>({key,total,pages,page,start,size}))(page))};
}
const libraryPaths={task:'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',file:'M5 3h9l5 5v13H5zM14 3v6h5',link:'M10 13l4-4M9 15l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0'};
export function renderLibraryResults(data,filters,safe,pages={},capture=null) {
  const model=libraryResultsModel(data,filters,pages);
  if(capture)capture(model);
  const cursor=model.cursor;
  const pager=cursor?`<nav class="tas-collection-pager" data-tas-pager="library" aria-label="Страницы: Материалы"><span role="status">${model.total} материалов</span><div><button type="button" data-library-cursor="-1" aria-label="Предыдущая страница" ${cursor.index===0?'disabled':''}>‹</button><strong>${cursor.index+1}</strong><button type="button" data-library-cursor="1" aria-label="Следующая страница" ${cursor.next?'':'disabled'}>›</button></div></nav>`:model.page?collectionPager(model.page):'';
  return `<p class="muted small" role="status">Найдено: ${model.total}</p>${model.rows.length?model.rows.map(x=>`<article class="item work-library-row" data-library-entry="${safe(x.key)}"><span class="work-file-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${libraryPaths[x.kind]}"/></svg></span><div style="min-width:0;overflow-wrap:anywhere"><strong>${safe(x.title)}</strong><small>${safe(x.caption)}</small></div><button type="button" class="secondary small-button" data-library-preview="${safe(x.key)}">Просмотреть</button></article>`).join(''):'<div class="empty">Ничего не найдено. Измените поиск или фильтры.</div>'}${pager}`;
}
const webUrl = value => { try {const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:null;} catch{return null;} };
export function renderLibrary(data,state,safe,upload=null,pages={},interactiveEnabled=false,capture=null) {
  const interactiveTab=interactiveEnabled?'<button type="button" data-library-section="interactives">Интерактивы</button>':'';
  if(interactiveEnabled&&state.section==='interactives')return '<section class="stack work-library" data-library><header class="work-heading"><div><h1>Библиотека</h1><p>Учебные материалы и занятия.</p></div></header><div class="class-tabs" role="group" aria-label="Раздел библиотеки"><button type="button" data-library-section="materials">Материалы</button><button type="button" data-library-section="recordings">Записи занятий</button><button type="button" class="active" aria-pressed="true" data-library-section="interactives">Интерактивы</button></div><section class="card stack" data-interactive-library></section></section>';
  if(state.section==='recordings') return renderRecordingLibrary(data,state,safe,interactiveEnabled,capture);
  const entry=libraryEntries(data).find(x=>x.key===state.selected);
  const options=targets=>'<option value="">Выберите место</option>'+targets.map(t=>`<option value="${safe(t.key)}">${safe(t.label)}</option>`).join('');
  const targets=entry?libraryTargets(entry,data):[], destinations=entry?.kind==='task'?libraryTargets(entry,data,true):[];
  if(capture&&entry)capture('attachments',{task:entry.kind==='task',targets:targets.map(t=>({key:String(t.key),label:String(t.label)})),destinations:destinations.map(t=>({key:String(t.key),label:String(t.label)}))});
  const url=entry?.kind==='material'?webUrl(entry.url):null;
  const count=entry ? (entry.kind==='task' ? (data.topicTaskLinks || []).filter(l=>l.taskId===entry.id).length :
    [...(data.classMaterialLinks || []),...(data.lessonMaterialLinks || []),...(data.topicMaterialLinks || [])].filter(l=>l.materialId===entry.id).length) : 0;
  return `<section class="stack work-library" data-library><header class="work-heading"><div><h1>Библиотека <span class="work-count">${catalogCount(data)!==undefined?catalogCount(data)+(data.materialCatalog?.taskCount??(data.nativeTasks||[]).length):libraryEntries(data).length}</span></h1><p>Материалы для повторного использования на занятиях.</p></div><div class="work-heading-actions">${upload?'<button type="button" class="secondary" data-work-upload>Загрузить файл</button>':''}<button type="button" class="primary" data-library-create>Создать шаблон ＋</button></div></header>
    <div class="class-tabs" role="group" aria-label="Раздел библиотеки"><button type="button" class="active" aria-pressed="true" data-library-section="materials">Материалы</button><button type="button" data-library-section="recordings">Записи занятий</button>${interactiveTab}</div>
    ${renderLibraryFolders(data,state,safe,capture?m=>capture('folders',m):null)}
    <div class="form-row work-filter-row"><label>Поиск<input id="librarySearch" type="search" value="${safe(state.query)}" placeholder="Название, условие или адрес ссылки"></label><label>Программа<select data-library-program><option value="">Все программы</option>${(data.programs || []).map(p=>`<option value="${safe(p.id)}" ${state.programId===p.id?'selected':''}>${safe(p.displayName)}</option>`).join('')}<option value="unlinked" ${state.programId==='unlinked'?'selected':''}>Без программы</option></select></label><label>Сортировка<select data-library-sort><option value="newest" ${state.sort==='newest'?'selected':''}>Сначала новые</option><option value="title" ${state.sort==='title'?'selected':''}>По названию</option></select></label></div>
    <div class="class-tabs" role="group" aria-label="Тип содержимого">${[['all','Всё'],['task','Шаблоны'],['file','Файлы'],['material','Ссылки']].map(([id,label])=>`<button type="button" class="${state.kind===id?'active':''}" aria-pressed="${state.kind===id}" data-library-type="${id}">${label}</button>`).join('')}</div>

    <div class="library-layout"><section class="stack work-library-list" id="libraryResults">${renderLibraryResults(data,state,safe,pages,capture?m=>capture('results',m):null)}</section>
      <section class="card stack work-library-detail" aria-label="Предпросмотр" data-library-detail ${entry?'':'data-work-detail-empty'} style="min-width:0;overflow-wrap:anywhere">${entry?`
        <div class="section-head"><h2>${safe(entry.title)}</h2><button type="button" class="secondary small-button" data-library-close>Закрыть</button></div>
        <span class="pill">${entry.kind==='task'?'Шаблон задания':entry.fileId?'Файл':'Ссылка'} · Привязок: ${count}</span>
        ${entry.kind==='task'?`<p style="white-space:pre-wrap" data-library-prompt>${safe(entry.prompt)}</p>`:`<p>${safe(entry.fileName || entry.url)}${entry.fileId?' · '+safe(fileSize(entry.sizeBytes)):''}</p>${materialAction(entry,safe)}`}
        ${entry.kind==='material'?renderMaterialManagement(entry,data,safe,state.manageOpen,capture?m=>capture('management',m):null):''}
        ${entry.kind==='material'&&entry.canReuse===false?'<p class="muted small" data-material-readonly>Доступ только через назначенный класс. Повторное использование недоступно.</p>':`<form id="libraryAttachForm" class="stack" data-library-item="${safe(entry.key)}"><h3>Использовать готовое</h3><label>Куда прикрепить<select name="target" required>${options(targets)}</select></label><p class="muted small">Добавляется привязка. Сам ${entry.kind==='task'?'шаблон':'материал'} остаётся в библиотеке.</p><div class="row"><button type="submit" class="primary" ${targets.length?'':'disabled'}>Прикрепить</button><button type="button" class="secondary" data-library-cancel>Отмена</button></div>${targets.length?'':'<p class="muted small">Нет подходящих мест для новой привязки.</p>'}</form>`}
        ${entry.kind==='task'?`<form id="libraryAssignJumpForm" class="stack" data-library-item="${safe(entry.key)}"><h3>Назначить ученикам</h3><label>Класс или занятие<select name="target" required>${options(destinations)}</select></label><button type="submit" class="secondary" ${destinations.length?'':'disabled'}>Перейти к назначению</button><p class="muted small">Получателей и срок выберите на следующем экране.</p></form>`:''}
      `:'<h2>Предпросмотр</h2><p class="muted">Выберите материал в списке, чтобы посмотреть его и прикрепить к классу.</p>'}</section>
    </div>    <section class="stack library-tools" aria-label="Файлы и папки">
    <div class="stack" data-library-used-bytes="${libraryUsedBytes(data)}"><span class="muted small">Файлы: ${safe(fileSize(libraryUsedBytes(data)))} из 100 МБ</span><progress max="104857600" value="${libraryUsedBytes(data)}" aria-label="Занято места файлами" style="width:100%"></progress></div>
    ${upload?renderFileUpload(upload,safe,capture?m=>capture('upload',m):null):''}
    <p class="muted small">Программа ссылки определяется по классам, темам и занятиям, где она используется. Новые ссылки добавляются на вкладке «Материалы» класса.</p>
</section></section>`;
}

// Cursor mode deliberately applies only where the server can preserve the old
// selection semantics. Search/program/title and selected management retain full reads.
export function libraryCatalogKey(state) {
  if(!state||state.section!=='materials'||state.selected||state.query?.trim()||state.programId||state.sort!=='newest'||state.kind==='task')return null;
  const folder=state.folderId||'',kind=!folder&&state.kind==='all'?'mixed':state.kind||'all';
  if(folder&&folder!=='unfiled'&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(folder))return null;
  const index=state.catalogIndex||0,cursor=state.catalogCursors?.[index]||'';
  return 'libraryCatalog:'+folder+':'+kind+':'+cursor;
}
export function libraryCatalogData(data,state) {
  const key=libraryCatalogKey(state),result=key&&data[key];
  if(!result)return data;
  // Older API ignores the added query and returns its legacy complete array.
  if(Array.isArray(result))return {...data,materials:result};
  if(result.legacyMixed)return {...data,materials:result.materials,nativeTasks:result.tasks};
  return {...data,materials:result.items,...(result.mixedVersion===1?{nativeTasks:result.tasks}:{}),materialCatalog:result};
}
export function resetLibraryCatalog(state) {state.catalogIndex=0;state.catalogCursors=[''];}
export function advanceLibraryCatalog(state,result,direction) {
  const index=state.catalogIndex||0;
  if(direction===1&&result?.nextCursor){state.catalogCursors=[...(state.catalogCursors||['']).slice(0,index+1),result.nextCursor];state.catalogIndex=index+1;return true;}
  if(direction===-1&&index>0){state.catalogIndex=index-1;return true;}
  return false;
}
function catalogCount(data,filter=()=>true) {return data.materialCatalog?.totals.filter(filter).reduce((n,t)=>n+t.count,0);}
