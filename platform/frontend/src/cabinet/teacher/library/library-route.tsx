import {noticeReadState} from '../../shared/ReadState';
import {useSectionMotion} from '../../shared/motion';
import {DateReadout} from '../../shared/DateReadout';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {Button,IconButton} from '../../shared/Button';
import {Icon} from '../../shared/Icon';
import {RouteTabs,RouteTabPanel} from '../../shared/RouteTabs';
import type {LibrarySection} from '../route-location';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {useFloatingFilters} from '../../shared/useFloatingFilters';
import type {FormEvent,ReactNode} from 'react';
import type {TeacherRecordingView} from '../../../../../contracts/teacher-read.generated';
import type {LibraryData,LibraryAction,Write,Filters,UploadDraft,Folder,Entry,RecordingContext} from './library-data';
import {libraryLinkClasses,catalog,entries,targets,bindings,usedBytes,sizeLabel,actionForMaterial,attachCommand,manageCommand,folderCommand,validateUpload,recordingOptions,recordingCommand,validateRecordingSource,recordingContext} from './library-data';
import {useLeaveGuard,type RegisterLeaveGuard} from '../leave-guard';
import {PdfPreview} from './pdf-preview';
import '../route-base.css';
import './library-route.css';

type Props={data:LibraryData;filters:Filters;page:number;section:LibrarySection;interactives?:ReactNode;uploadRequested?:boolean;onUploadRequestConsumed?:()=>void;status:'ready'|'loading'|'error';interactiveEnabled:boolean;recordingContext?:RecordingContext|null;canCreateTemplate?:boolean;canCreateLink?:boolean;
 onAction:(action:LibraryAction)=>void|Promise<void>;
 // These callbacks remain in authenticated controller. No tokens/URLs with credentials in this route.
 write:(command:Write)=>Promise<unknown>; upload:(draft:UploadDraft)=>Promise<unknown>;
 download:(fileId:string,name:string)=>Promise<void>; readProtectedBlob?:(fileId:string,signal?:AbortSignal)=>Promise<Blob>; recordingSource:(recordingId:string)=>Promise<string>; refresh:()=>Promise<void>;registerLeaveGuard?:RegisterLeaveGuard};
type Modal={kind:'upload'}|{kind:'folder';folder:Folder|null}|{kind:'attach'|'assign'|'rename'|'move'|'delete';entry:Entry}|{kind:'recording';row:TeacherRecordingView|null};
const libraryTabs=[
 {id:'materials',label:'Материалы'},
 {id:'recordings',label:'Записи занятий'},
 {id:'interactives',label:'Интерактивы'},
] as const;
const labels={all:'Все материалы',file:'Файлы',material:'Ссылки',task:'Шаблоны ДЗ'} as const;
// File type is derived from server-validated metadata, not its display title.
function typeLabel(entry:Entry|undefined,kind:'file'|'link'|'task'){
 if(kind==='task')return 'Шаблон ДЗ';
 if(kind==='link')return 'Ссылка';
 if(entry?.kind==='material'){
  const type=entry.contentType?.toLowerCase().split(';')[0];
  if(type==='application/pdf')return 'PDF';
  if(type==='image/png')return 'PNG';
  if(type==='image/jpeg')return 'JPEG';
  if(type==='text/plain')return 'TXT';
 }
 return 'Файл';
}
function Glyph({kind}:{kind:'file'|'link'|'task'}){return <Icon name={kind} kind="material"/>;}
function FormModal({title,children,onCancel,canCancel,confirmDanger=false}:{title:string;children:ReactNode;onCancel:()=>void;canCancel:boolean;confirmDanger?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useNativeDialog(ref);
 useLayoutEffect(()=>{if(confirmDanger)ref.current?.querySelector<HTMLButtonElement>('[data-confirm-cancel]')?.focus();},[confirmDanger]);
 return <dialog ref={ref} aria-label={title} className="tas-lib-dialog" onCancel={e=>{e.preventDefault();if(canCancel)onCancel();}}><header><h2>{title}</h2><button className="tas-action-icon" type="button" aria-label="Закрыть" disabled={!canCancel} onClick={onCancel} title="Закрыть"><ActionIcon name="close"/></button></header>{children}</dialog>;
}
export function TeacherLibraryRoute(p:Props){
 const {data,filters,status,section,page}=p;
 const tabPrefix=useId(),availableTabs=libraryTabs.filter(t=>t.id!=='interactives'||p.interactiveEnabled||section==='interactives');
 const [density,setDensity]=useState<'grid'|'list'>('grid');
 const [advanced,setAdvanced]=useState(false),[addExpanded,setAddExpanded]=useState(false);
 const advancedId=useId(),floatingFilters=useFloatingFilters(advanced,setAdvanced,540);
 const addId=useId(),addTrigger=useRef<HTMLButtonElement>(null);
 const closeAdd=()=>{if(addExpanded){setAddExpanded(false);if(addTrigger.current?.offsetWidth)addTrigger.current.focus();}};
 const detailRef=useRef<HTMLElement>(null),sectionRef=useRef<HTMLDivElement>(null),selectionOpener=useRef<HTMLButtonElement|null>(null),previewIntent=useRef('');
 useSectionMotion(section,sectionRef,{kind:'panel'});useSectionMotion(filters.selected,detailRef,{kind:'panel'});
 const [modal,setModal]=useState<Modal|null>(null),[linkPicker,setLinkPicker]=useState(false);
 const uploadTrigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!p.uploadRequested||status!=='ready'||section!=='materials')return;
  if(modal||linkPicker){p.onUploadRequestConsumed?.();return;}
  // Capture a real in-route opener so Escape restores a useful focus target.
  uploadTrigger.current?.focus({preventScroll:true});
  setModal({kind:'upload'});p.onUploadRequestConsumed?.();
 },[p.uploadRequested,p.onUploadRequestConsumed,status,section,modal,linkPicker]);
 const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [recordQuery,setRecordQuery]=useState(''),[recordClass,setRecordClass]=useState('');
 const [source,setSource]=useState<{id:string;url:string}|null>(null);
 useEffect(()=>{setRecordQuery('');setRecordClass('');},[p.recordingContext?.lessonId]);
 useEffect(()=>{setSource(null);},[section,p.recordingContext?.lessonId]);
 const model=status==='ready'?catalog(data,filters,page):null;
 const visibleEntries=entries(data);
 const byKey=new Map(visibleEntries.map(x=>[x.key,x]));
 const selected=status==='ready'&&section==='materials'?byKey.get(filters.selected):undefined;
 useEffect(()=>{if(!selected||previewIntent.current!==selected.key)return;previewIntent.current='';if(window.matchMedia('(max-width: 1100px)').matches){detailRef.current?.focus({preventScroll:true});detailRef.current?.scrollIntoView({block:'start'});}},[selected?.key]);
 const folder=(data.libraryFolders??[]).find(f=>f.id===filters.folderId);
 const selectedAction=selected?actionForMaterial(selected):null;
 const run=async(fn:()=>unknown|Promise<unknown>)=>{if(busy)return;setBusy(true);setNotice('');try{await fn();}catch{setNotice('Не удалось выполнить действие. Повторите попытку.');}finally{setBusy(false);}};
 const dispatch=(action:LibraryAction)=>void run(()=>p.onAction(action));
 const changeSection=(next:LibrarySection)=>{previewIntent.current='';setNotice('');void Promise.resolve(p.onAction({kind:'section',section:next})).catch(()=>setNotice('Не удалось открыть раздел. Повторите попытку.'));};
 const closeDetail=()=>{dispatch({kind:'select',key:''});requestAnimationFrame(()=>{const opener=selectionOpener.current;if(opener?.isConnected)opener.focus();else routeHeading.current?.focus();});};
 const routeHeading=useRef<HTMLHeadingElement>(null);
 const complete=async()=>{const deleting=modal?.kind==='delete';setModal(null);setNotice('Сохранено.');try{await p.refresh();}catch{setNotice('Сохранено. Не удалось обновить библиотеку.');}if(deleting)requestAnimationFrame(()=>{if(document.activeElement===document.body)routeHeading.current?.focus({preventScroll:true});});};
 const unlink=async(entry:Entry,binding:string)=>{if(!window.confirm('Снять эту привязку? Доступ через неё будет закрыт.'))return;await run(async()=>{await p.write(manageCommand(entry,data,'unlink',{binding}));await complete();});};
 const context=recordingContext(data,p.recordingContext);
 const records=data.recordings?.filter(r=>(!p.recordingContext||!!context&&r.lessonId===context.lesson.id)&&(!recordClass||recordClass===(r.groupClassId?'group:'+r.groupClassId:'individual:'+r.individualClassId))&&(!recordQuery||[r.title,r.lessonTitle].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(recordQuery.toLocaleLowerCase('ru'))))??[];
 const folderOperations=<><IconButton icon="folderAdd" label="Создать папку" onClick={()=>setModal({kind:'folder',folder:null})}/>{folder&&<IconButton icon="edit" label={'Переименовать папку: '+folder.title} onClick={()=>setModal({kind:'folder',folder})}/>}</>;
 const openSource=(id:string)=>void run(async()=>{setSource(null);const url=validateRecordingSource(await p.recordingSource(id));if(!url)throw Error('Недопустимый источник');setSource({id,url});});
 return <div data-tas-react-library className="tas-lib-route">
  <header className="tas-lib-header"><div><h1 ref={routeHeading} tabIndex={-1}>Библиотека</h1><p>Учебные материалы и записи занятий.</p></div>{section!=='interactives'&&<div className="tas-lib-controls tas-lib-header-actions">{section==='materials'&&(p.canCreateLink||p.canCreateTemplate)&&<button ref={addTrigger} type="button" className="tas-lib-add-toggle" aria-expanded={addExpanded} aria-controls={addId} onClick={()=>setAddExpanded(v=>!v)} disabled={busy||status!=='ready'}>Добавить <span aria-hidden="true">⌄</span></button>}<div id={addId} className="tas-lib-add-actions" data-expanded={addExpanded} onKeyDown={e=>{if(e.key==='Escape'&&addExpanded){e.preventDefault();closeAdd();}}}>{section==='materials'&&p.canCreateLink&&<Button type="button" disabled={busy||status!=='ready'} onClick={()=>{closeAdd();setLinkPicker(true);}}>Добавить ссылку</Button>}{section==='materials'&&p.canCreateTemplate&&<button type="button" disabled={busy||status!=='ready'} onClick={()=>{closeAdd();dispatch({kind:'create-template'});}}>Создать шаблон</button>}</div><Button ref={uploadTrigger} variant="primary" type="button" className="tas-lib-primary" disabled={status!=='ready'||section==='recordings'&&!!p.recordingContext&&!context?.canWrite} onClick={()=>setModal(section==='materials'?{kind:'upload'}:{kind:'recording',row:null})}>{section==='materials'?'Загрузить файл':'Добавить ссылку на запись'}</Button></div>}</header>
  <RouteTabs prefix={tabPrefix} tabs={availableTabs} active={section} select={changeSection} label="Раздел библиотеки" className="tas-lib-controls tas-lib-tabs"/>
  {notice&&<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
  {availableTabs.map(t=><RouteTabPanel key={t.id} prefix={tabPrefix} tab={t.id} active={t.id===section} className="tas-lib-tabpanel">
  {t.id===section&&<div ref={sectionRef} className="tas-lib-panel-content">
  {section==='materials'&&<section data-tas-surface className={"tas-lib-tools"+(advanced?" show-advanced":"")}><div className="tas-lib-filter-heading"><div className="tas-lib-controls tas-lib-categories" role="group" aria-label="Категории материалов">{Object.entries(labels).map(([id,label])=><button type="button" key={id} aria-pressed={filters.kind===id} onClick={()=>dispatch({kind:'filter',patch:{kind:id as Filters['kind'],selected:''}})}>{label}</button>)}</div><div className="tas-lib-controls tas-lib-folder-actions">{folderOperations}</div></div><div ref={floatingFilters.anchor} onKeyDown={floatingFilters.onKeyDown} className="tas-lib-controls tas-lib-search tas-filter-anchor">
   <label>Поиск<input type="search" value={filters.query} onChange={e=>{void Promise.resolve(p.onAction({kind:'filter',patch:{query:e.target.value,selected:''}})).catch(()=>setNotice('Не удалось выполнить поиск.'));}} placeholder="Название, условие или ссылка"/></label>
   <button ref={floatingFilters.toggle} type="button" className="tas-lib-mobile-filter" aria-controls={advancedId} aria-label={'Дополнительные фильтры'+([filters.folderId,filters.programId,filters.sort!=='newest'].some(Boolean)?' · активны':'')} aria-expanded={advanced} onClick={()=>setAdvanced(v=>!v)}>{advanced?'Скрыть':'Фильтры'+([filters.folderId,filters.programId,filters.sort!=='newest'].filter(Boolean).length?' · активны':'')}</button>
   <div id={advancedId} className="tas-lib-advanced tas-filter-float">
   <label>Папка<TasSelect value={filters.folderId} onChange={e=>dispatch({kind:'filter',patch:{folderId:e.target.value,selected:''}})}><option value="">Все папки</option><option value="unfiled">Без папки</option>{data.libraryFolders?.map(f=><option key={f.id} value={f.id}>{f.title}</option>)}</TasSelect></label>
   <label>Программа<TasSelect value={filters.programId} onChange={e=>dispatch({kind:'filter',patch:{programId:e.target.value,selected:''}})}><option value="">Все программы</option><option value="unlinked">Без программы</option>{data.programs?.map(x=><option key={x.id} value={x.id}>{x.displayName}</option>)}</TasSelect></label>
   <label>Сортировка<TasSelect value={filters.sort} onChange={e=>dispatch({kind:'filter',patch:{sort:e.target.value as Filters['sort']}})}><option value="newest">Сначала новые</option><option value="title">По названию</option></TasSelect></label>
   <div role="group" aria-label="Вид каталога"><IconButton icon="grid" label="Плитки" aria-pressed={density==='grid'} onClick={()=>setDensity('grid')}/><IconButton icon="list" label="Список" aria-pressed={density==='list'} onClick={()=>setDensity('list')}/></div>
   <div className="tas-lib-mobile-folders">{folderOperations}</div></div>
  </div></section>}
  {section==='interactives'?<div className="tas-lib-interactives">{p.interactives??<p role="status">Интерактивы недоступны.</p>}</div>:status==='loading'?<LoadingState>Загружаем библиотеку…</LoadingState>:status==='error'?<ErrorState>Библиотека недоступна. <button type="button" onClick={()=>dispatch({kind:'retry'})}>Повторить</button></ErrorState>:section==='materials'?<>
  <div className={"tas-lib-columns"+(selected?" has-selection":"")}><section className="tas-lib-catalog" aria-label="Каталог материалов"><header className="tas-lib-header tas-lib-catalog-heading"><h2>Каталог</h2><span role="status">Найдено: {model?.total??0}</span></header>
   <div className={'tas-lib-items '+density}>{model?.rows.map(row=><button type="button" data-tas-surface key={row.key} className="tas-lib-item" data-material-kind={row.kind} aria-pressed={row.key===filters.selected} onClick={e=>{selectionOpener.current=e.currentTarget;previewIntent.current=row.key;dispatch({kind:'select',key:row.key});}}><span className="tas-lib-kind"><span className="tas-lib-kind-icon"><Glyph kind={row.kind}/></span><span>{typeLabel(byKey.get(row.key),row.kind)}</span></span><strong>{row.title}</strong><small>{row.caption}</small><span className="tas-lib-item-open" aria-hidden="true">{row.key===filters.selected?'Открыто':null} <ActionIcon name="open"/></span></button>)}</div>
   {!model?.rows.length&&<div className="tas-lib-empty">{filters.query||filters.kind!=='all'||filters.folderId||filters.programId?<><h3>Материалов не найдено</h3><p>Измените поиск или фильтры.</p><button type="button" onClick={()=>dispatch({kind:'filter',patch:{query:'',kind:'all',folderId:'',programId:'',selected:''}})}>Сбросить фильтры</button></>:<><h3>Библиотека пока пуста</h3><p>Добавьте учебный файл или шаблон, чтобы использовать его на занятиях.</p><Button type="button" onClick={()=>setModal({kind:'upload'})}>Добавить первый файл</Button></>}</div>}
   {(model?.cursor||model?.page&&model.page.pages>1)&&<nav className="tas-lib-controls" aria-label="Страницы каталога"><button type="button" disabled={busy||!(model.cursor?model.cursor.index>0:(model.page?.page??1)>1)} onClick={()=>dispatch({kind:'page',direction:-1,cursor:!!model.cursor})}>Назад</button><button type="button" disabled={busy||!(model.cursor?model.cursor.next:(model.page?.page??1)<(model.page?.pages??1))} onClick={()=>dispatch({kind:'page',direction:1,cursor:!!model.cursor})}>Далее</button></nav>}
  </section><aside ref={detailRef} tabIndex={-1} data-tas-surface data-tas-tone="library" className={"tas-lib-preview"+(selected?" is-selected":" is-empty")} aria-label={selected?"Сведения о материале":"Область предпросмотра"}><header className="tas-lib-header tas-lib-preview-heading"><div><small>ПРЕДПРОСМОТР</small><h2>{selected?.kind==='task'?'Шаблон задания':selected?'Сведения о материале':'Материалы'}</h2></div>{selected&&<button className="tas-action-icon" type="button" aria-label="Закрыть сведения" title="Закрыть сведения" onClick={closeDetail}><ActionIcon name="close"/></button>}</header>
   {selected?<><h3>{selected.title}</h3>{selected.kind==='task'?<div className="tas-lib-content"><h4>Условие задания</h4><p className="tas-lib-text">{selected.prompt||'Условие не указано.'}</p></div>:<>{selectedAction?.kind==='file'?<Button variant="primary" className="tas-lib-primary" disabled={busy} type="button" onClick={()=>void run(()=>p.download(selectedAction.id,selectedAction.name))}>Скачать файл</Button>:selectedAction?.kind==='link'?<a href={selectedAction.url} target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a>:<p>Источник недоступен.</p>}{selected.fileId?<div className="tas-lib-content">{typeLabel(selected,'file')==='PDF'&&selectedAction?.kind==='file'&&p.readProtectedBlob?<PdfPreview key={selectedAction.id+':'+selected.revision} fileId={selectedAction.id} read={p.readProtectedBlob}/>:<p>Для просмотра содержимого скачайте файл.</p>}<dl><dt>Формат</dt><dd>{typeLabel(selected,'file')}</dd><dt>Имя файла</dt><dd>{selected.fileName||'Не указано'}</dd><dt>Размер</dt><dd>{selected.sizeBytes===null?'Не указан':sizeLabel(selected.sizeBytes)}</dd></dl></div>:<p>Внешний материал открывается в новой вкладке.</p>}</>}
   {selected.kind==='material'&&!selected.canReuse?<p>Доступ только через назначенный класс. Повторное использование недоступно.</p>:<button type="button" disabled={!targets(selected,data).length} onClick={()=>setModal({kind:'attach',entry:selected})}>Прикрепить</button>}
   {selected.kind==='task'&&<button type="button" disabled={!targets(selected,data,true).length} onClick={()=>setModal({kind:'assign',entry:selected})}>Перейти к назначению</button>}
   {selected.kind==='material'&&<details><summary>Управление материалом</summary>{selected.canManage&&<div className="tas-lib-controls"><button type="button" className="tas-action-icon" aria-label={'Переименовать: '+selected.title} title={'Переименовать: '+selected.title} onClick={()=>setModal({kind:'rename',entry:selected})}><ActionIcon name="edit"/></button><button type="button" onClick={()=>setModal({kind:'move',entry:selected})}>Переместить</button><button type="button" className="tas-action-icon" data-action-tone="danger" aria-label={'Удалить: '+selected.title} title={'Удалить: '+selected.title} disabled={!!bindings(selected,data).length} onClick={()=>setModal({kind:'delete',entry:selected})}><ActionIcon name="trash"/></button></div>}{bindings(selected,data).map(b=><div key={b.key} className="tas-lib-binding"><span>{b.label}</span><button type="button" disabled={busy} onClick={()=>void unlink(selected,b.key)}>Снять привязку</button></div>)}</details>}
   </>:<div className="tas-lib-preview-empty"><h3>Выберите материал</h3><p>Здесь появится предпросмотр и доступные действия.</p></div>}</aside></div><footer className="tas-lib-storage"><span>Хранилище · {sizeLabel(usedBytes(data))} из 100 МБ</span><progress aria-label="Занято места файлами" max={104857600} value={usedBytes(data)}/><small>Новые ссылки можно добавить в материалах класса.</small></footer></>:<section data-tas-surface className="tas-lib-tools">
  {p.recordingContext&&<section><h2>{context?context.owner.title+' · '+(context.lesson.title||'Занятие'):'Занятие больше недоступно'}</h2><div className="tas-lib-controls"><button type="button" onClick={()=>dispatch({kind:'recording-return'})}>К занятию</button><button type="button" onClick={()=>dispatch({kind:'recording-all'})}>Вся библиотека записей</button></div>{context&&!context.canWrite&&<p>Класс архивирован. Записи доступны только для просмотра.</p>}</section>}
  <div className="tas-lib-controls"><label>Поиск записей<input type="search" value={recordQuery} onChange={e=>setRecordQuery(e.target.value)}/></label><label>Класс<TasSelect disabled={!!p.recordingContext} value={recordClass} onChange={e=>setRecordClass(e.target.value)}><option value="">Все классы</option>{data.classes?.map(c=><option key={c.id} value={'individual:'+c.id}>{c.title}</option>)}{data.groups?.map(c=><option key={c.id} value={'group:'+c.id}>{c.title}</option>)}</TasSelect></label></div>
  <p>Записи находятся у внешнего источника. Права просмотра настраиваются отдельно.</p>{records.map(r=><article key={r.id} className="tas-lib-binding"><div><strong>{r.title}</strong><p>{r.isAvailable?(r.accessUntil?'Срок выдачи: '+new Date(r.accessUntil).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}):'Без ограничения по времени'):'Выдача ссылки закрыта'}</p>{source?.id===r.id&&<a href={source.url} target="_blank" rel="noopener noreferrer">Открыть источник ↗</a>}</div><button type="button" disabled={busy} onClick={()=>openSource(r.id)}>Получить ссылку</button><button type="button" disabled={!!p.recordingContext&&!context?.canWrite||!recordingOptions(data,p.recordingContext).some(o=>o.id===r.lessonId)} className="tas-action-icon" aria-label={'Изменить запись: '+r.title} title={'Изменить запись: '+r.title} onClick={()=>setModal({kind:'recording',row:r})}><ActionIcon name="edit"/></button></article>)}{!records.length&&<div><p>{recordQuery||recordClass?'Записей по выбранным условиям нет.':'Записей занятий пока нет.'}</p>{recordQuery||recordClass?<button type="button" onClick={()=>{setRecordQuery('');setRecordClass('');}}>Сбросить фильтры</button>:(!p.recordingContext||context?.canWrite)&&<button type="button" onClick={()=>setModal({kind:'recording',row:null})}>Добавить запись</button>}</div>}</section>}
  </div>}
  </RouteTabPanel>)}
  {linkPicker&&<LinkClassPicker data={data} close={()=>setLinkPicker(false)} onAction={p.onAction}/>}
  {modal&&<LibraryOperation key={modal.kind+('entry'in modal?modal.entry.key:'row'in modal?modal.row?.id??'new':'folder'in modal?modal.folder?.id??'new':'')} modal={modal} data={data} recordingContext={p.recordingContext} write={p.write} upload={p.upload} assign={a=>p.onAction(a)} onCancel={()=>setModal(null)} onSaved={complete} registerLeaveGuard={p.registerLeaveGuard}/>}
 </div>;
}

function LinkClassPicker({data,close,onAction}:{data:LibraryData;close:()=>void;onAction:Props['onAction']}){
 const choices=libraryLinkClasses(data),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const target=choices.find(c=>c.kind+':'+c.id===selected);
 const choose=async(e:FormEvent)=>{e.preventDefault();if(busy||choices.length&&!target)return;setBusy(true);setError('');try{await onAction({kind:'link-class',...(target?{target:{id:target.id,kind:target.kind}}:{})});close();}catch(e){setError(e instanceof Error?e.message:'Не удалось открыть класс.');}finally{setBusy(false);}};
 return <FormModal title="Добавить ссылку" canCancel={!busy} onCancel={close}><form onSubmit={choose}><p>{choices.length?'Ссылки добавляются в материалы конкретного класса. Выберите класс, затем нажмите «Добавить ссылку» в его материалах.':'Нет активных классов. Откройте список классов, чтобы выбрать или создать класс.'}</p>{choices.length>0&&<label>Класс<TasSelect value={selected} required disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Выберите класс</option>{choices.map(c=><option key={c.kind+':'+c.id} value={c.kind+':'+c.id}>{c.title} · {c.kind==='individual'?'индивидуальный':'группа'}</option>)}</TasSelect></label>}{error&&<p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={close}>Отмена</button><Button variant="primary" type="submit" disabled={busy||choices.length>0&&!target}>{choices.length?'Открыть материалы класса':'Перейти к классам'}</Button></footer></form></FormModal>;
}
function LibraryOperation({modal,data,recordingContext,write,upload,assign,onCancel,onSaved,registerLeaveGuard}:{modal:Modal;data:LibraryData;recordingContext?:RecordingContext|null;write:Props['write'];upload:Props['upload'];assign:(a:LibraryAction)=>void|Promise<void>;onCancel:()=>void;onSaved:()=>void|Promise<void>;registerLeaveGuard?:RegisterLeaveGuard}){
 const row=modal.kind==='recording'?modal.row:null;
 const entry='entry'in modal?modal.entry:null;
 const [title,setTitle]=useState(modal.kind==='folder'?modal.folder?.title??'':row?.title??(modal.kind==='rename'&&entry?entry.title:''));
 const [file,setFile]=useState<File|null>(null),[folderId,setFolderId]=useState(entry?.kind==='material'?entry.folderId??'':'');
 const [target,setTarget]=useState(''),[lessonId,setLessonId]=useState(row?.lessonId??recordingContext?.lessonId??''),[url,setUrl]=useState(row?.sourceUrl??'');
 const [until,setUntil]=useState(row?.accessUntil?new Date(Date.parse(row.accessUntil)+3*3600000).toISOString().slice(0,16):''),[available,setAvailable]=useState(row?.isAvailable??true);
 const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 const pending=useRef<Write|UploadDraft|null>(null),navigating=useRef(false);
 useLeaveGuard(registerLeaveGuard,()=>navigating.current||!busy&&!locked&&(!dirty||window.confirm('Отменить несохранённые изменения?')));
 const cancel=()=>{if(!busy&&(!dirty||window.confirm('Отменить несохранённые изменения?')))onCancel();};
 const submit=async(e:FormEvent)=>{e.preventDefault();if(busy)return;setError('');
  if(modal.kind==='assign'&&entry){const destination=targets(entry,data,true).find(t=>t.key===target);if(!destination){setError('Выберите доступный класс или занятие.');return;}setBusy(true);navigating.current=true;try{await assign({kind:'assign',taskId:entry.id,target:destination});onCancel();}catch{setError('Не удалось перейти к назначению.');}finally{navigating.current=false;setBusy(false);}return;}
  let command:Write|UploadDraft;
  try{
   if(pending.current)command=pending.current;
   else if(modal.kind==='upload')command={...validateUpload(file,title),requestId:crypto.randomUUID()};
   else if(modal.kind==='folder')command=folderCommand(modal.folder,title);
   else if(modal.kind==='recording')command=recordingCommand(row,data,{lessonId,title,sourceUrl:url,accessUntil:until,isAvailable:available},recordingContext);
   else if(modal.kind==='attach'&&entry)command=attachCommand(entry,data,target);
   else if(entry&&['rename','move','delete'].includes(modal.kind))command=manageCommand(entry,data,modal.kind as 'rename'|'move'|'delete',{title,folderId,revision:entry.kind==='material'?entry.revision:0});
   else throw Error('Действие недоступно.');
  }catch(err){setError(err instanceof Error?err.message:'Проверьте поля.');return;}
  setBusy(true);
  try{if('file'in command)await upload(command);else await write(command);pending.current=null;await onSaved();}
  catch(err){const retry=Boolean((err as {retrySameRequest?:boolean})?.retrySameRequest);pending.current=retry||'file'in command?command:null;setLocked(retry);setError(retry?'Не удалось подтвердить сохранение. Повторите с прежними данными.':'Не удалось сохранить. Проверьте данные и повторите.');}
  finally{setBusy(false);}
 };
 const heading={upload:'Загрузить файл',folder:modal.kind==='folder'&&modal.folder?'Переименовать папку':'Создать папку',attach:'Прикрепить материал',assign:'Назначить шаблон',rename:'Переименовать материал',move:'Переместить материал',delete:'Удалить материал?',recording:row?'Изменить запись':'Ссылка на запись'}[modal.kind];
 return <FormModal title={heading} onCancel={cancel} canCancel={!busy&&!locked} confirmDanger={modal.kind==='delete'}><form onSubmit={submit} onChange={()=>{setDirty(true);if(modal.kind==='upload'&&!locked)pending.current=null;}}><fieldset disabled={busy||locked}>
 {modal.kind==='upload'&&<><p>PDF, PNG, JPEG, TXT. До 5 МБ.</p><label>Файл<input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" required onChange={e=>{const f=e.target.files?.[0]??null;setFile(f);if(f&&!title)setTitle(f.name);}}/></label></>}
 {['folder','upload','rename','recording'].includes(modal.kind)&&<label>Название<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={modal.kind==='folder'?100:250} required/></label>}
 {modal.kind==='move'&&<label>Папка<TasSelect value={folderId} onChange={e=>setFolderId(e.target.value)}><option value="">Без папки</option>{data.libraryFolders?.map(f=><option key={f.id} value={f.id}>{f.title}</option>)}</TasSelect></label>}
 {entry&&(modal.kind==='attach'||modal.kind==='assign')&&<label>Куда<TasSelect value={target} onChange={e=>setTarget(e.target.value)} required><option value="">Выберите место</option>{targets(entry,data,modal.kind==='assign').map(t=><option key={t.key} value={t.key}>{t.label}</option>)}</TasSelect></label>}
 {modal.kind==='delete'&&<p><strong>{entry?.title}</strong><br/>Материал будет удалён без возможности восстановления.</p>}
 {modal.kind==='recording'&&<><label>Занятие<TasSelect disabled={!!recordingContext} value={lessonId} onChange={e=>setLessonId(e.target.value)} required><option value="">Выберите занятие</option>{recordingOptions(data,recordingContext).map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</TasSelect></label><label>HTTPS-ссылка<input type="url" required maxLength={2048} value={url} onChange={e=>setUrl(e.target.value)}/></label><label>Выдавать ссылку до (МСК)<input type="datetime-local" aria-label="Выдавать ссылку до (МСК)" value={until} onChange={e=>setUntil(e.target.value)}/><DateReadout value={until} mode="moscow"/></label><label><input type="checkbox" checked={available} onChange={e=>setAvailable(e.target.checked)}/> Доступна ученикам занятия</label><p>Пустой срок — без ограничения. Права просмотра у внешнего источника настраиваются отдельно.</p></>}
 </fieldset>{error&&<p role="alert">{error}</p>}<footer><button type="button" data-confirm-cancel={modal.kind==='delete'||undefined} disabled={busy||locked} onClick={cancel}>Отмена</button><Button variant={modal.kind==='delete'?'danger':'primary'} className="tas-lib-primary" data-confirm-danger={modal.kind==='delete'||undefined} type="submit" disabled={busy}>{busy?'Сохраняем…':locked?'Повторить':modal.kind==='assign'?'Перейти к назначению':modal.kind==='delete'?'Удалить':'Сохранить'}</Button></footer></form></FormModal>;
}
