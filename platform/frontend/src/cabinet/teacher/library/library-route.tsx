import {localZone,localDateTime} from '../../shared/local-time';
import {BackButton} from '../../shared/BackButton';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {DataProgress} from '../../shared/data-motion';
import {RouteSearch} from '../route-search';
import {FormHeading} from '../../shared/FormPresentation';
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

type LibraryContext={classId?:string;classKind?:'individual'|'group';lessonId?:string;programId?:string;label?:string};
type Props={context?:LibraryContext|null;data:LibraryData;filters:Filters;page:number;section:LibrarySection;interactives?:ReactNode;uploadRequested?:boolean;onUploadRequestConsumed?:()=>void;status:'ready'|'loading'|'error';interactiveEnabled:boolean;recordingContext?:RecordingContext|null;canCreateTemplate?:boolean;canCreateLink?:boolean;
 onAction:(action:LibraryAction)=>void|Promise<void>;
 // These callbacks remain in authenticated controller. No tokens/URLs with credentials in this route.
 write:(command:Write)=>Promise<unknown>; upload:(draft:UploadDraft)=>Promise<unknown>;
 download:(fileId:string,name:string)=>Promise<void>; readProtectedBlob?:(fileId:string,signal?:AbortSignal)=>Promise<Blob>; recordingSource:(recordingId:string)=>Promise<string>; refresh:()=>Promise<void>;registerLeaveGuard?:RegisterLeaveGuard};
type Modal={kind:'upload'}|{kind:'folder';folder:Folder|null}|{kind:'attach'|'assign'|'rename'|'move'|'delete';entry:Entry}|{kind:'unlink';entry:Entry;binding:string;label:string}|{kind:'recording';row:TeacherRecordingView|null};
const libraryTabs=[
 {id:'materials',label:'Материалы',icon:<Icon name="library"/>},
 {id:'recordings',label:'Записи занятий',icon:<Icon name="boards"/>},
 {id:'interactives',label:'Интерактивы',icon:<Icon name="learningPath"/>},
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
 return <dialog ref={ref} aria-label={title} data-tas-form-drawer={confirmDanger?undefined:""} className="tas-lib-dialog" onCancel={e=>{e.preventDefault();if(canCancel)onCancel();}}><header><FormHeading icon={confirmDanger?"trash":"library"} title={title}/><IconButton icon="close" label="Закрыть" disabled={!canCancel} onClick={onCancel}/></header>{children}</dialog>;
}
export function TeacherLibraryRoute(p:Props){
 const {data,filters,status,section,page}=p;
 const tabPrefix=useId(),availableTabs=libraryTabs.filter(t=>t.id!=='interactives'||p.interactiveEnabled||section==='interactives');
 const [density,setDensity]=useState<'grid'|'list'>('grid');
 const [advanced,setAdvanced]=useState(false),[addExpanded,setAddExpanded]=useState(false);
 const advancedId=useId(),floatingFilters=useFloatingFilters(advanced,setAdvanced);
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
 const itemsRef=useRef<HTMLDivElement>(null);useSectionMotion(model?.cursor?.index??model?.page?.page??0,itemsRef);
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
 const complete=async()=>{const deleting=modal?.kind==='delete',unlinking=modal?.kind==='unlink';setModal(null);setNotice('Сохранено.');try{await p.refresh();}catch{setNotice('Сохранено. Не удалось обновить библиотеку.');}if(deleting||unlinking)requestAnimationFrame(()=>{if(document.activeElement===document.body)(unlinking?detailRef.current:routeHeading.current)?.focus({preventScroll:true});});};
 const context=recordingContext(data,p.recordingContext);
 const records=data.recordings?.filter(r=>(!p.recordingContext||!!context&&r.lessonId===context.lesson.id)&&(!recordClass||recordClass===(r.groupClassId?'group:'+r.groupClassId:'individual:'+r.individualClassId))&&(!recordQuery||[r.title,r.lessonTitle].filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(recordQuery.toLocaleLowerCase('ru'))))??[];
 const folderOperations=<><IconButton icon="folderAdd" label="Создать папку" onClick={()=>setModal({kind:'folder',folder:null})}/>{folder&&<IconButton icon="edit" label={'Переименовать папку: '+folder.title} onClick={()=>setModal({kind:'folder',folder})}/>}</>;
 const openSource=(id:string)=>void run(async()=>{setSource(null);const url=validateRecordingSource(await p.recordingSource(id));if(!url)throw Error('Недопустимый источник');setSource({id,url});});
 return <div data-tas-react-library data-tas-nested-page={p.recordingContext?'recordings:'+p.recordingContext.lessonId:undefined} className="tas-lib-route">
  {p.recordingContext&&<BackButton label="К занятию" disabled={busy} onBack={()=>dispatch({kind:'recording-return'})}/>}
  <header className="tlib-head"><div><ChapterTitle icon="library" tone="library" headingRef={routeHeading} tabIndex={-1}>Библиотека</ChapterTitle></div>{section!=='interactives'&&<div className="tlib-ctl tlib-head-actions">{section==='materials'&&(p.canCreateLink||p.canCreateTemplate)&&<button ref={addTrigger} type="button" className="tlib-add-toggle" aria-expanded={addExpanded} aria-controls={addId} onClick={()=>setAddExpanded(v=>!v)} disabled={busy||status!=='ready'}>Добавить <span aria-hidden="true">⌄</span></button>}<div id={addId} className="tlib-add-actions" data-expanded={addExpanded} onKeyDown={e=>{if(e.key==='Escape'&&addExpanded){e.preventDefault();closeAdd();}}}>{section==='materials'&&p.canCreateLink&&<Button type="button" disabled={busy||status!=='ready'} onClick={()=>{closeAdd();setLinkPicker(true);}}>Добавить ссылку</Button>}{section==='materials'&&p.canCreateTemplate&&<button type="button" disabled={busy||status!=='ready'} onClick={()=>{closeAdd();dispatch({kind:'create-template'});}}>Создать шаблон</button>}</div><Button ref={uploadTrigger} variant="primary" type="button" className="tas-lib-primary" disabled={status!=='ready'||section==='recordings'&&!!p.recordingContext&&!context?.canWrite} onClick={()=>setModal(section==='materials'?{kind:'upload'}:{kind:'recording',row:null})}>{section==='materials'?'Загрузить файл':'Добавить ссылку на запись'}</Button></div>}</header>
  {p.context?.label&&section==='materials'&&<p data-library-context>{p.context.label}</p>}
  <RouteTabs prefix={tabPrefix} tabs={availableTabs} active={section} select={changeSection} label="Раздел библиотеки" className="tlib-ctl tlib-tabs"/>
  {notice&&<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
  {availableTabs.map(t=><RouteTabPanel key={t.id} prefix={tabPrefix} tab={t.id} active={t.id===section} className="tlib-panel">
  {t.id===section&&<div ref={sectionRef} className="tlib-body">
  {section==='materials'&&<section aria-label="Поиск и категории материалов" className={"tas-lib-tools"+(advanced?" show-advanced":"")}><div ref={floatingFilters.anchor} onKeyDown={floatingFilters.onKeyDown} className="tlib-ctl tas-lib-search tas-filter-anchor">
   <RouteSearch aria-label="Поиск" value={filters.query} onChange={e=>{void Promise.resolve(p.onAction({kind:'filter',patch:{query:e.target.value,selected:''}})).catch(()=>setNotice('Не удалось выполнить поиск.'));}} placeholder="Поиск материалов"/>
   <button ref={floatingFilters.toggle} type="button" className="tlib-filter" aria-controls={advancedId} aria-label={'Дополнительные фильтры'+([filters.folderId,filters.programId,filters.sort!=='newest'].some(Boolean)?' · активны':'')} aria-expanded={advanced} onClick={()=>setAdvanced(v=>!v)}>{advanced?'Скрыть':'Фильтры'+([filters.folderId,filters.programId,filters.sort!=='newest'].filter(Boolean).length?' · активны':'')}</button>
   <div id={advancedId} className="tlib-adv tas-filter-float">
   <label>Папка<TasSelect value={filters.folderId} onChange={e=>dispatch({kind:'filter',patch:{folderId:e.target.value,selected:''}})}><option value="">Все папки</option><option value="unfiled">Без папки</option>{data.libraryFolders?.map(f=><option key={f.id} value={f.id}>{f.title}</option>)}</TasSelect></label>
   <label>Программа<TasSelect value={filters.programId} onChange={e=>dispatch({kind:'filter',patch:{programId:e.target.value,selected:''}})}><option value="">Все программы</option><option value="unlinked">Без программы</option>{data.programs?.map(x=><option key={x.id} value={x.id}>{x.displayName}</option>)}</TasSelect></label>
   <label>Сортировка<TasSelect value={filters.sort} onChange={e=>dispatch({kind:'filter',patch:{sort:e.target.value as Filters['sort']}})}><option value="newest">Сначала новые</option><option value="title">По названию</option></TasSelect></label>
   <div role="group" aria-label="Вид каталога"><IconButton icon="grid" label="Плитки" aria-pressed={density==='grid'} onClick={()=>setDensity('grid')}/><IconButton icon="list" label="Список" aria-pressed={density==='list'} onClick={()=>setDensity('list')}/></div>
   <div className="tlib-folders-mobile">{folderOperations}</div></div>
  </div><div className="tlib-category-row"><div className="tlib-ctl tlib-categories" role="group" aria-label="Категории материалов">{Object.entries(labels).map(([id,label])=><button type="button" key={id} aria-pressed={filters.kind===id} onClick={()=>dispatch({kind:'filter',patch:{kind:id as Filters['kind'],selected:''}})}>{label}</button>)}</div><div className="tlib-ctl tlib-folder-actions">{folderOperations}</div></div></section>}
  {section==='interactives'?<div className="tlib-ics">{p.interactives??<p role="status">Интерактивы недоступны.</p>}</div>:status==='loading'?<LoadingState variant={density==='grid'?'cards':'list'}>Загружаем библиотеку…</LoadingState>:status==='error'?<ErrorState>Библиотека недоступна. <button type="button" onClick={()=>dispatch({kind:'retry'})}>Повторить</button></ErrorState>:section==='materials'?<>
  <div className={"tlib-cols"+(selected?" has-selection":"")}><section className="tlib-catalog" aria-label="Каталог материалов"><header className="tlib-head tlib-catalog-head"><span role="status">Найдено: {model?.total??0}</span></header>
   <div ref={itemsRef} className={'tlib-items '+density}>{model?.rows.map(row=><button type="button" data-tas-surface key={row.key} className="tas-lib-item" data-material-kind={row.kind} data-material-type={typeLabel(byKey.get(row.key),row.kind)} aria-pressed={row.key===filters.selected} onClick={e=>{selectionOpener.current=e.currentTarget;previewIntent.current=row.key;dispatch({kind:'select',key:row.key});}}><span className="tlib-kind"><span className="tlib-icon"><Glyph kind={row.kind}/></span><span className="tlib-badge">{typeLabel(byKey.get(row.key),row.kind)}</span></span><strong>{row.title}</strong>{row.caption&&<small>{row.caption.replace(/^(?:Шаблон задания|Файл|Материал по ссылке) · /,'')}</small>}<span className="tas-lib-item-open" aria-hidden="true"><ActionIcon name="open"/></span></button>)}</div>
   {!model?.rows.length&&<div className="tlib-empty">{filters.query||filters.kind!=='all'||filters.folderId||filters.programId?<><h3>Материалов не найдено</h3><button type="button" onClick={()=>dispatch({kind:'filter',patch:{query:'',kind:'all',folderId:'',programId:'',selected:''}})}>Сбросить фильтры</button></>:<><h3>Библиотека пока пуста</h3><Button type="button" onClick={()=>setModal({kind:'upload'})}>Добавить первый файл</Button></>}</div>}
   {(model?.cursor||model?.page&&model.page.pages>1)&&<nav className="tlib-ctl" aria-label="Страницы каталога"><button type="button" disabled={busy||!(model.cursor?model.cursor.index>0:(model.page?.page??1)>1)} onClick={()=>dispatch({kind:'page',direction:-1,cursor:!!model.cursor})}>Назад</button><button type="button" disabled={busy||!(model.cursor?model.cursor.next:(model.page?.page??1)<(model.page?.pages??1))} onClick={()=>dispatch({kind:'page',direction:1,cursor:!!model.cursor})}>Далее</button></nav>}
  </section><aside ref={detailRef} tabIndex={-1} data-tas-surface data-tas-tone="library" className={"tas-lib-preview"+(selected?" is-selected":" is-empty")} aria-label={selected?"Сведения о материале":"Область предпросмотра"}><header className="tlib-head tlib-preview-head"><div><h2>{selected?.title??'Выберите материал'}</h2>{selected&&<p>{selected.kind==='task'?'Шаблон ДЗ':typeLabel(selected,selected.fileId?'file':'link')}</p>}</div>{selected&&<IconButton icon="close" label="Закрыть сведения" onClick={closeDetail}/>}</header>
   {selected?<>{selected.kind==='task'?<div className="tas-lib-content"><h4>Условие задания</h4><p className="tas-lib-text">{selected.prompt||'Условие не указано.'}</p></div>:<>{selected.fileId?<div className="tas-lib-content">{typeLabel(selected,'file')==='PDF'&&selectedAction?.kind==='file'&&p.readProtectedBlob?<PdfPreview key={selectedAction.id+':'+selected.revision} fileId={selectedAction.id} read={p.readProtectedBlob}/>:<p>Для просмотра содержимого скачайте файл.</p>}<dl>{selected.fileName&&selected.fileName!==selected.title&&<><dt>Имя файла</dt><dd>{selected.fileName}</dd></>}<dt>Размер</dt><dd>{selected.sizeBytes===null?'Не указан':sizeLabel(selected.sizeBytes)}</dd></dl></div>:null}{selectedAction?.kind==='file'?<Button variant="primary" className="tas-lib-primary" disabled={busy} type="button" onClick={()=>void run(()=>p.download(selectedAction.id,selectedAction.name))}><Icon name="download"/>Скачать файл</Button>:selectedAction?.kind==='link'?<a href={selectedAction.url} target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a>:<p>Источник недоступен.</p>}</>}
   {selected.kind==='material'&&!selected.canReuse?<p>Доступ только через назначенный класс. Повторное использование недоступно.</p>:<button type="button" disabled={!targets(selected,data).length} onClick={()=>setModal({kind:'attach',entry:selected})}>Прикрепить</button>}
   {selected.kind==='task'&&<button type="button" disabled={!targets(selected,data,true).length} onClick={()=>setModal({kind:'assign',entry:selected})}>Перейти к назначению</button>}
   {selected.kind==='material'&&<details><summary>Управление материалом</summary>{selected.canManage&&<div className="tlib-ctl"><IconButton icon="edit" label={'Переименовать: '+selected.title} onClick={()=>setModal({kind:'rename',entry:selected})}/><button type="button" onClick={()=>setModal({kind:'move',entry:selected})}>Переместить</button><IconButton icon="trash" tone="danger" label={'Удалить: '+selected.title} disabled={!!bindings(selected,data).length} onClick={()=>setModal({kind:'delete',entry:selected})}/></div>}{bindings(selected,data).map(b=><div key={b.key} className="tlib-bind"><span>{b.label}</span><button type="button" disabled={busy} onClick={()=>setModal({kind:'unlink',entry:selected,binding:b.key,label:b.label})}>Снять привязку</button></div>)}</details>}
   </>:null}</aside></div><footer className="tlib-storage"><span>Хранилище · {sizeLabel(usedBytes(data))} из 100 МБ</span><DataProgress motionKey="teacher-library:storage" label="Занято места файлами" max={104857600} value={usedBytes(data)}/></footer></>:<section data-tas-surface className="tas-lib-tools">
  {p.recordingContext&&<section><h2>{context?context.owner.title+' · '+(context.lesson.title||'Занятие'):'Занятие больше недоступно'}</h2><div className="tlib-ctl"><button type="button" onClick={()=>dispatch({kind:'recording-all'})}>Вся библиотека записей</button></div>{context&&!context.canWrite&&<p>Класс архивирован. Записи доступны только для просмотра.</p>}</section>}
  <div className="tlib-ctl"><RouteSearch aria-label="Поиск записей" placeholder="Поиск записей" value={recordQuery} onChange={e=>setRecordQuery(e.target.value)}/>{!p.recordingContext&&<label><TasSelect aria-label="Класс" value={recordClass} onChange={e=>setRecordClass(e.target.value)}><option value="">Все классы</option>{data.classes?.map(c=><option key={c.id} value={'individual:'+c.id}>{c.title}</option>)}{data.groups?.map(c=><option key={c.id} value={'group:'+c.id}>{c.title}</option>)}</TasSelect></label>}</div>
  <p>Записи находятся у внешнего источника. Права просмотра настраиваются отдельно.</p>{records.map(r=><article key={r.id} className="tlib-bind"><div><strong>{r.title}</strong><p>{r.isAvailable?(r.accessUntil?'Срок выдачи: '+new Date(r.accessUntil).toLocaleString('ru-RU',{timeZone:localZone}):'Без ограничения по времени'):'Выдача ссылки закрыта'}</p>{source?.id===r.id&&<a href={source.url} target="_blank" rel="noopener noreferrer">Открыть источник ↗</a>}</div><button type="button" disabled={busy} onClick={()=>openSource(r.id)}>Получить ссылку</button><IconButton icon="edit" label={'Изменить запись: '+r.title} disabled={!!p.recordingContext&&!context?.canWrite||!recordingOptions(data,p.recordingContext).some(o=>o.id===r.lessonId)} onClick={()=>setModal({kind:'recording',row:r})}/></article>)}{!records.length&&<div><p>{recordQuery||recordClass?'Записей по выбранным условиям нет.':'Записей занятий пока нет.'}</p>{recordQuery||recordClass?<button type="button" onClick={()=>{setRecordQuery('');setRecordClass('');}}>Сбросить фильтры</button>:(!p.recordingContext||context?.canWrite)&&<button type="button" onClick={()=>setModal({kind:'recording',row:null})}>Добавить запись</button>}</div>}</section>}
  </div>}
  </RouteTabPanel>)}
  {linkPicker&&<LinkClassPicker context={p.context} data={data} close={()=>setLinkPicker(false)} onAction={p.onAction}/>}
  {modal&&<LibraryOperation key={modal.kind+('entry'in modal?modal.entry.key:'row'in modal?modal.row?.id??'new':'folder'in modal?modal.folder?.id??'new':'')} modal={modal} context={p.context} data={data} recordingContext={p.recordingContext} write={p.write} upload={p.upload} assign={a=>p.onAction(a)} onCancel={()=>setModal(null)} onSaved={complete} registerLeaveGuard={p.registerLeaveGuard}/>}
 </div>;
}

function LinkClassPicker({data,close,onAction,context}:{context?:LibraryContext|null;data:LibraryData;close:()=>void;onAction:Props['onAction']}){
 const choices=libraryLinkClasses(data),inherited=choices.find(c=>c.id===context?.classId&&c.kind===context?.classKind),[editing,setEditing]=useState(false),[selected,setSelected]=useState(inherited?inherited.kind+':'+inherited.id:''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const target=choices.find(c=>c.kind+':'+c.id===selected);
 const choose=async(e:FormEvent)=>{e.preventDefault();if(busy||choices.length&&!target)return;setBusy(true);setError('');try{await onAction({kind:'link-class',...(target?{target:{id:target.id,kind:target.kind}}:{})});close();}catch(e){setError(e instanceof Error?e.message:'Не удалось открыть класс.');}finally{setBusy(false);}};
 return <FormModal title="Добавить ссылку" canCancel={!busy} onCancel={close}><form onSubmit={choose}><p>{choices.length?'Выберите класс — ссылка добавляется в его материалах.':'Нет активных классов. Создайте класс перед добавлением ссылки.'}</p>{inherited&&!editing?<p><strong>{inherited.title}</strong> <button type="button" onClick={()=>setEditing(true)}>Изменить</button></p>:choices.length>0&&<label>Класс<TasSelect value={selected} required disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Выберите класс</option>{choices.map(c=><option key={c.kind+':'+c.id} value={c.kind+':'+c.id}>{c.title} · {c.kind==='individual'?'индивидуальный':'группа'}</option>)}</TasSelect></label>}{error&&<p role="alert">{error}</p>}<footer><button type="button" disabled={busy} onClick={close}>Отмена</button><Button variant="primary" type="submit" disabled={busy||choices.length>0&&!target}>{choices.length?'Открыть материалы класса':'Перейти к классам'}</Button></footer></form></FormModal>;
}
function LibraryOperation({modal,data,context,recordingContext,write,upload,assign,onCancel,onSaved,registerLeaveGuard}:{modal:Modal;data:LibraryData;context?:LibraryContext|null;recordingContext?:RecordingContext|null;write:Props['write'];upload:Props['upload'];assign:(a:LibraryAction)=>void|Promise<void>;onCancel:()=>void;onSaved:()=>void|Promise<void>;registerLeaveGuard?:RegisterLeaveGuard}){
 const row=modal.kind==='recording'?modal.row:null;
 const entry='entry'in modal?modal.entry:null;
 const [title,setTitle]=useState(modal.kind==='folder'?modal.folder?.title??'':row?.title??(modal.kind==='rename'&&entry?entry.title:''));
 const [file,setFile]=useState<File|null>(null),[folderId,setFolderId]=useState(entry?.kind==='material'?entry.folderId??'':'');
 const destinations=entry?targets(entry,data,modal.kind==='assign'):[];
 const inherited=destinations.find(t=>t.classId===context?.classId&&t.classKind===context?.classKind&&(context?.lessonId?t.kind==='lesson'&&t.lessonId===context.lessonId:t.kind==='class'));
 const [editing,setEditing]=useState(false),[target,setTarget]=useState(inherited?.key??''),[lessonId,setLessonId]=useState(row?.lessonId??recordingContext?.lessonId??''),[url,setUrl]=useState(row?.sourceUrl??'');
 const [until,setUntil]=useState(row?.accessUntil?localDateTime(row.accessUntil).slice(0,16):''),[available,setAvailable]=useState(row?.isAvailable??true);
 const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[error,setError]=useState('');
 const pending=useRef<Write|UploadDraft|null>(null),navigating=useRef(false);
 useLeaveGuard(registerLeaveGuard,()=>navigating.current||!busy&&!locked);
 const cancel=()=>{if(!busy&&!locked)onCancel();};
 const submit=async(e:FormEvent)=>{e.preventDefault();if(busy)return;setError('');
  if(modal.kind==='assign'&&entry){const destination=targets(entry,data,true).find(t=>t.key===target);if(!destination){setError('Выберите доступный класс или занятие.');return;}setBusy(true);navigating.current=true;try{await assign({kind:'assign',taskId:entry.id,target:destination});onCancel();}catch{setError('Не удалось перейти к назначению.');}finally{navigating.current=false;setBusy(false);}return;}
  let command:Write|UploadDraft;
  try{
   if(pending.current)command=pending.current;
   else if(modal.kind==='upload')command={...validateUpload(file,title),requestId:crypto.randomUUID()};
   else if(modal.kind==='folder')command=folderCommand(modal.folder,title);
   else if(modal.kind==='recording')command=recordingCommand(row,data,{lessonId,title,sourceUrl:url,accessUntil:until,isAvailable:available},recordingContext);
   else if(modal.kind==='attach'&&entry)command=attachCommand(entry,data,target);
   else if(modal.kind==='unlink')command=manageCommand(modal.entry,data,'unlink',{binding:modal.binding});
   else if(entry&&['rename','move','delete'].includes(modal.kind))command=manageCommand(entry,data,modal.kind as 'rename'|'move'|'delete',{title,folderId,revision:entry.kind==='material'?entry.revision:0});
   else throw Error('Действие недоступно.');
  }catch(err){setError(err instanceof Error?err.message:'Проверьте поля.');return;}
  setBusy(true);
  try{if('file'in command)await upload(command);else await write(command);pending.current=null;await onSaved();}
  catch(err){const retry=Boolean((err as {retrySameRequest?:boolean})?.retrySameRequest);pending.current=retry||'file'in command?command:null;setLocked(retry);setError(retry?'Не удалось подтвердить сохранение. Повторите с прежними данными.':'Не удалось сохранить. Проверьте данные и повторите.');}
  finally{setBusy(false);}
 };
 const heading={upload:'Загрузить файл',folder:modal.kind==='folder'&&modal.folder?'Переименовать папку':'Создать папку',attach:'Прикрепить материал',assign:'Назначить шаблон',rename:'Переименовать материал',move:'Переместить материал',delete:'Удалить материал?',unlink:'Снять привязку?',recording:row?'Изменить запись':'Ссылка на запись'}[modal.kind];
 const confirmDanger=modal.kind==='delete'||modal.kind==='unlink';
 return <FormModal title={heading} onCancel={cancel} canCancel={!busy&&!locked} confirmDanger={confirmDanger}><form onSubmit={submit} onChange={()=>{if(modal.kind==='upload'&&!locked)pending.current=null;}}><fieldset disabled={busy||locked}>
 {modal.kind==='upload'&&<><p>PDF, PNG, JPEG, TXT. До 5 МБ.</p><label>Файл<input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" required onChange={e=>{const f=e.target.files?.[0]??null;setFile(f);if(f&&!title)setTitle(f.name);}}/></label></>}
 {['folder','upload','rename','recording'].includes(modal.kind)&&<label>Название<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={modal.kind==='folder'?100:250} required/></label>}
 {modal.kind==='move'&&<label>Папка<TasSelect value={folderId} onChange={e=>setFolderId(e.target.value)}><option value="">Без папки</option>{data.libraryFolders?.map(f=><option key={f.id} value={f.id}>{f.title}</option>)}</TasSelect></label>}
 {entry&&(modal.kind==='attach'||modal.kind==='assign')&&(inherited&&!editing&&destinations.some(t=>t.key===target)?<p>Куда: <strong>{inherited.label}</strong> <button type="button" onClick={()=>setEditing(true)}>Изменить</button></p>:<label>Куда<TasSelect value={target} onChange={e=>setTarget(e.target.value)} required><option value="">Выберите место</option>{destinations.map(t=><option key={t.key} value={t.key}>{t.label}</option>)}</TasSelect></label>)}
 {modal.kind==='delete'&&<p><strong>{entry?.title}</strong><br/>Материал будет удалён без возможности восстановления.</p>}
 {modal.kind==='unlink'&&<p><strong>{modal.label}</strong><br/>Доступ к материалу через эту привязку будет закрыт.</p>}
 {modal.kind==='recording'&&<>{recordingContext&&recordingOptions(data,recordingContext).some(l=>l.id===lessonId)?<p>Занятие: <strong>{recordingOptions(data,recordingContext).find(l=>l.id===lessonId)?.label}</strong></p>:<label>Занятие<TasSelect disabled={!!recordingContext} value={lessonId} onChange={e=>setLessonId(e.target.value)} required><option value="">Выберите занятие</option>{recordingOptions(data,recordingContext).map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</TasSelect></label>}<label>HTTPS-ссылка<input type="url" required maxLength={2048} value={url} onChange={e=>setUrl(e.target.value)}/></label><label>Выдавать ссылку до<input type="datetime-local" aria-label="Выдавать ссылку до" value={until} onChange={e=>setUntil(e.target.value)}/><DateReadout value={until} mode="local"/></label><label><input type="checkbox" checked={available} onChange={e=>setAvailable(e.target.checked)}/> Доступна ученикам занятия</label><p>Пустой срок — без ограничения. Права просмотра у внешнего источника настраиваются отдельно.</p></>}
 </fieldset>{error&&<p role="alert">{error}</p>}<footer><button type="button" data-confirm-cancel={confirmDanger||undefined} disabled={busy||locked} onClick={cancel}>Отмена</button><Button variant={confirmDanger?'danger':'primary'} className="tas-lib-primary" data-confirm-danger={confirmDanger||undefined} type="submit" disabled={busy} pending={busy} pendingLabel="Сохраняем…">{locked?'Повторить':modal.kind==='assign'?'Перейти к назначению':modal.kind==='delete'?'Удалить':modal.kind==='unlink'?'Снять привязку':'Сохранить'}</Button></footer></form></FormModal>;
}
