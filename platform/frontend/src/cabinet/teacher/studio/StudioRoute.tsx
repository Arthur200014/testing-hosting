import {renderPracticeMathText as math} from '../../shared/practice/math';
import './studio-composition.css';
import './studio-quick.css';
import './studio-editor-redesign.css';
import './studio-library-redesign.css';
import {localZone} from '../../shared/local-time';
import {BackButton} from '../../shared/BackButton';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {FormHeading} from '../../shared/FormPresentation';
import {RouteSearch} from '../route-search';
import {StudioPlanDialog,StudioProvenance,StudioBlockFields,StudioGenerationDialog} from './StudioAuthorLoader';
import {StudioHistory} from './StudioHistory';
import {createStudioPlanApi,planError,sameStudioDocument,type PendingComposition} from './studio-plan-api';
import type {StudioMediaReader} from '../../shared/studio/StudioMediaBlock';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {ErrorState,LoadingState,useReadReveal} from '../../shared/ReadState';
import {useSectionMotion} from '../../shared/motion';
import {TasSelect} from '../../shared/TasSelect';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {createParameterLesson,createStudioBlock,createStudioDocument,validateStudioDocument,type StudioBlock,type StudioBlockType,type StudioDocument} from '../../shared/studio/document';
import {StudioRenderer} from '../../shared/studio/renderer';
import {jsxs} from 'react/jsx-runtime';
// @ts-expect-error Native, stateless preview navigation presentation.
import {studioPreviewNavigation} from '../../../../../lesson-board-ui.mjs';
import {useLeaveGuard} from '../leave-guard';
import type {TeacherCabinetController} from '../mount-controller';
import {createStudioApi,studioError,type StudioApi,type StudioDraft,type StudioLessonRow,type StudioVersion} from './studio-api';
import {blockLabels} from './studio-block-labels';
import {StudioAssign} from './StudioAssign';
import type {StudioContext} from './studio-context';
import {StudioSharedTeacherLauncher} from './StudioSharedTeacherLauncher';
import {TeacherStudioLiveRoute} from './TeacherStudioLiveRoute';
import {studioSessionId} from '../../shared/studio/location';
import {StudioQuickForm} from './StudioQuickForm';
import type {QuickSetup} from './studio-quick-plan';
import {StudioPresetLibrary,StudioSceneList} from './StudioComposition';
import {copyLesson,copyScene,createComposition,createScene,insertScene,mayAppendBlocks,moveScene,sceneName,scenePresetById,slotSummary,type ScenePresetId} from './studio-composition';

type ReadState<T>={status:'loading'}|{status:'ready';value:T}|{status:'error';message:string};
type Draft={id:string;document:StudioDocument;draftRevision:number;latestVersion:number|null;composition?:PendingComposition;initialPageId?:string};
type Selected={kind:'new';draft:Draft}|{kind:'saved'|'copy';id:string};
const moscowDate=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});
const id=()=>crypto.randomUUID();

function StudioDialog({title,children,onClose,busy=false,drawer=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean;drawer?:boolean}){
 const ref=useRef<HTMLDialogElement>(null),label=useId();
 useNativeDialog(ref);
 return <dialog ref={ref} aria-labelledby={label} data-tas-form-drawer={drawer?"":undefined} className="tas-lib-dialog tas-studio-dialog tas-scroll-region" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <header><FormHeading icon="classes" title={title} id={label}/><IconButton icon="close" label="Закрыть" disabled={busy} onClick={onClose}/></header>
  {children}
 </dialog>;
}

const cataloguePageSize=12;
type Starter='explain'|'check'|'parameter';
function StudioCatalogue({api,onOpen,onNew,onGenerate,onLibrary,onPlan,onQuick,query,page,onQuery,onPage}:{api:StudioApi;onOpen:(selected:Selected)=>void;onNew:(template:Starter)=>void;onGenerate:()=>void;onLibrary:()=>void;onPlan:()=>void;onQuick:(setup:QuickSetup)=>void;query:string;page:number;onQuery:(value:string)=>void;onPage:(value:number)=>void}){
 const [state,setState]=useState<ReadState<StudioLessonRow[]>>({status:'loading'}),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({status:'loading'});
  void api.list(controller.signal).then(data=>{
   if(!controller.signal.aborted)setState({status:'ready',value:data});
  },error=>{
   if(!controller.signal.aborted)setState({status:'error',message:studioError(error,'Не удалось загрузить список уроков.')});
  });
  return ()=>controller.abort();
 },[api,attempt]);
 const matching=state.status==='ready'?state.value.filter(lesson=>lesson.title.toLocaleLowerCase('ru-RU').includes(query.trim().toLocaleLowerCase('ru-RU'))):[];
 const pages=Math.max(1,Math.ceil(matching.length/cataloguePageSize)),current=Math.min(page,pages-1),start=current*cataloguePageSize,visible=matching.slice(start,start+cataloguePageSize);
 const catalogRef=useRef<HTMLUListElement>(null);useSectionMotion(current,catalogRef);useReadReveal(state.status,catalogRef);
 return <>
  <header className="tas-studio-quick-heading"><ChapterTitle icon="edit" tone="library">TAS Studio</ChapterTitle><p>Тема, игровые блоки и готовый урок в одной студии.</p></header>
  {state.status==='ready'&&<>
   <StudioQuickForm onSubmit={onQuick}/>
   <nav className="tas-studio-quick-secondary" aria-label="Инструменты Studio">
    <Button onClick={onLibrary}>Библиотека сцен</Button><Button onClick={onPlan}>Собрать по плану</Button>
    <details><summary>Другие способы</summary><div>
     <section aria-label="Цель урока" className="tas-studio-actions">
      <Button aria-label="Новый урок" onClick={()=>onNew('explain')}>Новый урок</Button><Button aria-label="Сгенерировать урок" onClick={onGenerate}>Сгенерировать урок</Button><Button aria-label="Настроить сопоставление" onClick={()=>onNew('check')}>Проверить понимание</Button>
     </section>
     <section aria-label="Предметные примеры"><Button aria-label="Урок с параметром" onClick={()=>onNew('parameter')}>Урок с параметром</Button></section>
    </div></details>
   </nav>
  </>}
  {state.status==='loading'&&<LoadingState variant="cards">Загружаем уроки…</LoadingState>}
  {state.status==='error'&&<ErrorState>{state.message} <Button onClick={()=>setAttempt(a=>a+1)}>Повторить</Button></ErrorState>}
  {state.status==='ready'&&<section data-tas-surface aria-label="Ваши уроки" className="tas-studio-panel">
   <h2>Ваши уроки</h2>
   {state.value.length>0&&<div className="tas-studio-actions">
    <RouteSearch aria-label="Поиск уроков" maxLength={140} value={query} onChange={event=>onQuery(event.target.value)} placeholder="Название урока"/>
    {matching.length>0&&<small role="status">Показано {start+1}–{start+visible.length} из {matching.length}</small>}
   </div>}
   {visible.length?<ul ref={catalogRef} className="tas-studio-rows tas-studio-quick-cards">{visible.map(lesson=><li key={lesson.id} className="tas-studio-quick-card">
    <span className="tas-studio-quick-lesson-art" data-published={!!lesson.latestVersion||undefined} aria-hidden="true">▤</span>
    <div><strong id={'studio-lesson-title-'+lesson.id}>{lesson.title}</strong><p>{lesson.latestVersion?'Опубликована версия '+lesson.latestVersion:'Черновик'} · {moscowDate.format(new Date(lesson.updatedAt))}</p></div>
    <div className="tas-studio-compose-catalogue-actions"><Button aria-label={'Открыть: '+lesson.title} onClick={()=>onOpen({kind:'saved',id:lesson.id})}>Открыть</Button><Button aria-label="Использовать как шаблон" aria-describedby={'studio-lesson-title-'+lesson.id} onClick={()=>onOpen({kind:'copy',id:lesson.id})}>Как шаблон</Button></div>
   </li>)}</ul>:state.value.length?<p>Уроки не найдены. <Button onClick={()=>onQuery('')}>Очистить поиск</Button></p>:<p>Уроков пока нет.</p>}
   {pages>1&&<nav className="tas-studio-actions" aria-label="Страницы каталога Studio">
    <Button disabled={current===0} onClick={()=>onPage(current-1)} aria-label="Предыдущая страница уроков">Предыдущие</Button>
    <Button disabled={current+1>=pages} onClick={()=>onPage(current+1)} aria-label="Следующая страница уроков">Следующие</Button>
   </nav>}
  </section>}
 </>;
}

function OpenStudioDraft({api,lessonId,onBack,host,context,copy=false}:{api:StudioApi;lessonId:string;onBack:()=>void;host:TeacherCabinetController;context?:StudioContext|null;copy?:boolean}){
 const [state,setState]=useState<ReadState<StudioDraft>>({status:'loading'}),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({status:'loading'});
  void api.read(lessonId,controller.signal).then(value=>{
   if(controller.signal.aborted)return;
   if(copy){const document=copyLesson(value.document,id);setState({status:'ready',value:{...value,id:id(),document,title:document.title,draftRevision:0,latestVersion:null}});}
   else setState({status:'ready',value});
  },error=>{
   if(!controller.signal.aborted)setState({status:'error',message:studioError(error,'Не удалось открыть урок.')});
  });
  return ()=>controller.abort();
 },[api,lessonId,attempt,copy]);
 if(state.status==='ready')return <StudioEditor api={api} initial={state.value} host={host} onBack={onBack} context={context}/>;
 return <>
  <BackButton label="К списку уроков" onBack={onBack}/>
  {state.status==='loading'?<LoadingState variant="list" rows={3}>Открываем черновик…</LoadingState>:<ErrorState>{state.message} <Button onClick={()=>setAttempt(a=>a+1)}>Повторить</Button></ErrorState>}
 </>;
}

type Modal='preview'|'publish'|'assign'|'shared'|'history'|'presets'|'replace'|{version:number}|{removePage:string};
function previewReader(host:TeacherCabinetController,document:StudioDocument):StudioMediaReader{
 return (id,type,signal)=>{
  const block=document.pages.flatMap(page=>page.blocks).find(b=>b.id===id);
  if(block?.type!=='media'||block.config.contentType!==type)throw Error('Материал недоступен.');
  return host.readStudioMedia({kind:'file',fileId:block.config.fileId,sha256:block.config.sha256},type,signal);
 };
}
function PreviewBody({doc,host,initial,children}:{doc:StudioDocument;host:TeacherCabinetController;initial?:string;children?:ReactNode}){
 const [pageId,setPage]=useState(initial);
 return <><section tabIndex={0} aria-label="Содержимое урока">{children}<StudioRenderer document={doc} mode="teacher-preview" pageId={pageId} onPage={setPage} readMedia={previewReader(host,doc)}/></section>{studioPreviewNavigation(jsxs,doc.pages,pageId,setPage,sceneName)}</>;
}
function PublishedPreview({api,host,lessonId,number}:{api:StudioApi;host:TeacherCabinetController;lessonId:string;number:number}){
 const [state,setState]=useState<ReadState<StudioVersion>>({status:'loading'}),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({status:'loading'});
  void api.version(lessonId,number,controller.signal).then(value=>{
   if(!controller.signal.aborted)setState({status:'ready',value});
  },error=>{
   if(!controller.signal.aborted)setState({status:'error',message:studioError(error,'Не удалось загрузить опубликованную версию.')});
  });
  return ()=>controller.abort();
 },[api,lessonId,number,attempt]);
 if(state.status==='loading')return <LoadingState variant="list" rows={3}>Загружаем опубликованную версию…</LoadingState>;
 if(state.status==='error')return <ErrorState>{state.message} <Button onClick={()=>setAttempt(a=>a+1)}>Повторить</Button></ErrorState>;
 return <PreviewBody doc={state.value.document} host={host}><p>Опубликовано {moscowDate.format(new Date(state.value.publishedAt))}. Эта версия не меняется вместе с черновиком.</p>
  <StudioProvenance host={host} lessonId={lessonId} kind="versions" revision={number}/>
 </PreviewBody>;
}

function issueLabel(path:string){
 const ids=path.match(/pages(?:\[|\.)(\d+)\]?(?:\.blocks(?:\[|\.)(\d+)\]?)?/);
 if(!ids)return path.includes('title')?'Название урока':'Структура урока';
 return 'Страница '+(Number(ids[1])+1)+(ids[2]===undefined?'':', блок '+(Number(ids[2])+1));
}
function issueText(code:string){
 const map:Record<string,string>={
  limit:'Сократите содержимое или число блоков.',
  invalid_text:'Введите непустой текст в пределах ограничения поля.',
  unordered_points:'Координаты X должны идти строго по возрастанию.',
  document_too_large:'Урок слишком большой для сохранения. Сократите текст или число блоков.',
  invalid_file_reference:'Выберите материал из библиотеки.',invalid_digest:'Выберите материал из библиотеки заново.',invalid_media_type:'Выберите PDF, PNG или JPEG.',required:'Заполните обязательные поля.',invalid_number:'Проверьте числовые поля.',
  invalid_parameter:'Проверьте границы, шаг и начальное значение ползунка.',
  unsafe_text:'Используйте обычный текст, без HTML.',invalid_points:'Проверьте точки и возрастание X.',
 };
 return map[code]??'Проверьте текст, числа и обязательные поля.';
}
function StudioEditor({initial,api,host,onBack,context}:{initial:Draft;api:StudioApi;host:TeacherCabinetController;onBack:()=>void;context?:StudioContext|null}){
 const planApi=useMemo(()=>createStudioPlanApi(host.authorizedRequest),[host]);
 const [composition,setComposition]=useState(initial.composition??null),[reviewed,setReviewed]=useState(false),[sourceBound,setSourceBound]=useState(false),[manualSource,setManualSource]=useState(false);
 const firstPage=initial.document.pages.find(p=>p.id===initial.initialPageId)??initial.document.pages[0]!;
 const [doc,setDoc]=useState(initial.document),[saved,setSaved]=useState(initial),[pageId,setPageId]=useState(firstPage.id);
 const [blockId,setBlockId]=useState(firstPage.blocks[0]!.id);
 const [busy,setBusy]=useState<'save'|'publish'|'reload'|null>(null),[conflict,setConflict]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[issues,setIssues]=useState<readonly {code:string;path:string}[]>([]);
 const [modal,setModal]=useState<Modal|null>(null),[assignBusy,setAssignBusy]=useState(false),[sharedBusy,setSharedBusy]=useState(false),[newType,setNewType]=useState<StudioBlockType>('theory'),[versionGroup,setVersionGroup]=useState(0);
 const closeModal=()=>setModal(null);
 // A compiled plan opens as a scene, not a long configuration form.
 const [editing,setEditing]=useState(initial.draftRevision===0&&!initial.composition);
 const [mediaBusy,setMediaBusy]=useState(false),mediaPending=useRef(new Set<string>());
 const mediaState=(id:string,busy:boolean)=>{if(busy)mediaPending.current.add(id);else mediaPending.current.delete(id);setMediaBusy(mediaPending.current.size>0);};
 const inFlight=useRef(false),alive=useRef(false),heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{alive.current=true;heading.current?.focus({preventScroll:true});return ()=>{alive.current=false;};},[]);
 const blocked=!!busy||mediaBusy;
 const dirty=saved.draftRevision===0||JSON.stringify(doc)!==JSON.stringify(saved.document);
 const pinned=composition!==null&&sameStudioDocument(doc,initial.document);
 const mayLeave=()=>!inFlight.current&&!mediaPending.current.size&&!assignBusy&&!sharedBusy;
 useLeaveGuard(host.registerLeaveGuard,mayLeave);
 const pageIndex=Math.max(0,doc.pages.findIndex(p=>p.id===pageId)),page=doc.pages[pageIndex]!;
 const activeBlockId=page.blocks.some(block=>block.id===blockId)?blockId:page.blocks[0]!.id;
 const scenePreview=useMemo(()=>({schemaVersion:doc.schemaVersion,title:doc.title,pages:[page]}),[doc.schemaVersion,doc.title,page]);
 const previewValid=useMemo(()=>validateStudioDocument(scenePreview).length===0,[scenePreview]);
 const mayAdd=page.blocks.length<24&&doc.pages.reduce((total,p)=>total+p.blocks.length,0)<128;
 const mayAddType=mayAppendBlocks(doc,[newType],page.id);
 const selectPage=(nextId:string,nextDoc=doc)=>{if(nextId===page.id&&nextDoc===doc)return;const next=nextDoc.pages.find(p=>p.id===nextId);if(!next)return;setPageId(next.id);setBlockId(next.blocks[0]!.id);};
 const latest=saved.latestVersion??0,versionStart=Math.max(0,latest-versionGroup*6);
 const update=(next:StudioDocument)=>{setReviewed(false);setDoc(next);setIssues([]);setNotice('');if(!conflict)setError('');};
 const setBlocks=(blocks:StudioBlock[])=>update({...doc,pages:doc.pages.map(p=>p.id===page.id?{...p,blocks}:p)});
 const addScene=(newPage:StudioDocument['pages'][number])=>{const next=insertScene(doc,page.id,newPage);if(next===doc)return;update(next);selectPage(newPage.id,next);setEditing(true);};
 const replacementDoc=()=>({...doc,pages:doc.pages.filter(p=>p.id!==page.id)});
 const addPreset=(presetId:ScenePresetId)=>{const preset=scenePresetById(presetId),replace=modal==='replace';if(!preset||!mayAppendBlocks(replace?replacementDoc():doc,preset.slots))return;const scene=createScene(preset,id);
  if(replace){const next={...doc,pages:doc.pages.map(p=>p.id===page.id?{...scene,id:p.id}:p)};update(next);selectPage(page.id,next);setEditing(true);}else addScene(scene);setModal(null);};
 const reorderPage=(source:string,target:string)=>{if(inFlight.current||mediaPending.current.size)return;const from=doc.pages.findIndex(p=>p.id===source),to=doc.pages.findIndex(p=>p.id===target);if(from<0||to<0||from===to)return;const pages=[...doc.pages];pages.splice(to,0,pages.splice(from,1)[0]!);const next={...doc,pages};update(next);if(source!==page.id)selectPage(source,next);};
 const duplicatePage=()=>{const copied=copyScene(doc,page.id,id);if(!copied)return;update(copied.document);selectPage(copied.pageId,copied.document);};
 const valid=()=>{
  const validation=validateStudioDocument(doc);
  setIssues(validation);
  if(validation.length)setEditing(true);
  return validation.length===0;
 };
 function moveBlock(from:number,to:number){
  const blocks=[...page.blocks];const block=blocks[from];if(!block||to<0||to>=blocks.length)return;
  blocks.splice(from,1);blocks.splice(to,0,block);setBlocks(blocks);
 }
 async function write(kind:'save'|'publish'|'reload'){
  if(inFlight.current||mediaPending.current.size)return;
  if(kind==='save'&&(!valid()||conflict||pinned&&!reviewed))return;
  if(kind==='publish'&&(dirty||conflict||saved.draftRevision===0))return;
  inFlight.current=true;setBusy(kind);setError('');setNotice('');
  try{
   if(kind==='publish'){
    const version=await api.publish(saved.id,saved.draftRevision);
    if(!alive.current)return;
    setSaved({...saved,latestVersion:version.version});setVersionGroup(0);
    setModal(null);setNotice('Опубликована версия '+version.version+'.');
   }else{
    const bound=kind==='save'&&pinned&&composition!==null;
    const next=await (kind==='save'?(bound?planApi.saveReviewed(saved.id,saved.draftRevision,composition,reviewed,doc):api.save(saved.id,saved.draftRevision,doc)):api.read(saved.id));
    if(!alive.current)return;
    setDoc(next.document);setSaved(next);setPageId(p=>next.document.pages.some(page=>page.id===p)?p:next.document.pages[0]!.id);
    setConflict(false);setIssues([]);setEditing(false);setNotice(kind==='save'?'Черновик сохранён.':'Загружен сохранённый черновик.');
    if(kind==='save'){setSourceBound(bound);setManualSource(!bound&&(composition!==null||sourceBound||manualSource));}else{setSourceBound(false);setManualSource(false);}
    setComposition(null);setReviewed(false);
   }
  }catch(caught){
   if(!alive.current)return;
   if((caught as {code?:string})?.code==='revision_conflict')setConflict(true);
   setModal(null);
   setError(kind==='save'&&pinned&&(caught as {code?:string})?.code!=='revision_conflict'?planError(caught):studioError(caught,kind==='publish'?'Не удалось подтвердить публикацию. Повторите попытку.':kind==='reload'?'Не удалось загрузить сохранённый черновик.':'Не удалось подтвердить сохранение. Урок остаётся в редакторе.'));
  }finally{inFlight.current=false;if(alive.current)setBusy(null);}
 }

 return <div data-tas-studio-document-id={saved.id} className="tas-studio-editor tas-studio-editor-v2">
  <header className="tas-studio-actions tas-studio-editor-head">
   <div className="tas-studio-editor-name"><BackButton label="К списку уроков" onBack={()=>{if(mayLeave())onBack();}} disabled={blocked}/>
    <h1 ref={heading} tabIndex={-1} className="visually-hidden">Редактор урока</h1>
    <label className="tas-studio-editor-title"><input aria-label="Название урока" required value={doc.title} disabled={blocked} maxLength={140} onChange={e=>update({...doc,title:e.target.value})}/></label><p>{saved.draftRevision===0?'Новый черновик':dirty?'Есть несохранённые изменения':'Черновик сохранён'}{latest?' · Опубликована версия '+latest:''} · Этапов: {doc.pages.length}{pinned&&composition?' · '+composition.definition.minutes+' мин':''}</p>
   </div>
   <div className="tas-studio-actions tas-studio-editor-command">
    <Button disabled={blocked} onClick={()=>{if(valid()){setModal('preview');}}}>Предпросмотр</Button>
    <Button variant="primary" disabled={blocked||!dirty||conflict||pinned&&!reviewed} onClick={()=>void write('save')}>{busy==='save'?'Сохраняем…':pinned?'Проверено, сохранить':'Сохранить черновик'}</Button>
    <Button disabled={blocked||dirty||conflict||saved.draftRevision===0} onClick={()=>{setError('');setModal('publish');}}>Опубликовать</Button>
   </div>
  </header>
  {error&&<ErrorState>{error} {conflict&&<>{dirty&&<p>Правки в редакторе будут заменены.</p>}<Button disabled={blocked} onClick={()=>void write('reload')}>Загрузить с сервера</Button></>}</ErrorState>}
  {composition&&<section aria-label="Связь с планом" className="tas-studio-compose-provenance tas-studio-editor-review">
   {pinned?<><p>Сверьте содержание и источники перед сохранением.</p><label className="tas-studio-check"><input type="checkbox" checked={reviewed} disabled={!!busy} onChange={e=>setReviewed(e.target.checked)}/>Я проверил содержание и выбранные материалы</label></>:<p>Ручные правки сохраняются без квитанции плана.</p>}
   <Button disabled={!!busy} onClick={()=>{setComposition(null);setReviewed(false);setManualSource(true);}}>Перейти к ручному сохранению</Button>
  </section>}
  {manualSource&&!composition&&saved.draftRevision===0&&<p data-tas-composition-manual>Квитанция плана не переносится.</p>}
  {issues.length>0&&<ErrorState><strong>Урок пока не готов.</strong><ul>{[...new Set(issues.map(x=>issueLabel(x.path)+': '+issueText(x.code)))].slice(0,8).map(x=><li key={x}>{x}</li>)}</ul></ErrorState>}
  <section aria-label="Содержание урока" className="tas-studio-compose-workspace">
   <fieldset disabled={blocked}>
    <div className="tas-studio-compose-layout">
     <StudioSceneList document={doc} pageId={page.id} disabled={blocked} onSelect={selectPage} onNew={()=>addScene({id:id(),blocks:[createStudioBlock('theory',id())]})} onPreset={()=>setModal('presets')}
      onMove={offset=>{const next=moveScene(doc,page.id,offset);if(next!==doc)update(next);}} onReorder={reorderPage} onCopy={duplicatePage} onRemove={()=>setModal({removePage:page.id})}/>
     <div className="tas-studio-compose-canvas" aria-label="Рабочая сцена">
      <div className="tas-studio-compose-canvas-heading"><div><small>Этап {pageIndex+1} из {doc.pages.length}</small><h2>{sceneName(page)}</h2></div><Button aria-expanded={editing} aria-controls="studio-stage-settings" onClick={()=>setEditing(value=>!value)}>{editing?'Готово':'Изменить этап'}</Button></div>
      {!editing&&<section className="tas-studio-editor-preview" aria-label="Предпросмотр этапа" data-studio-editor-preview>
       {previewValid&&!modal?<div><StudioRenderer document={scenePreview} mode="teacher-preview" readOnly readOnlyNavigation readMedia={previewReader(host,doc)}/></div>:!previewValid?<p>Заполните обязательные поля.</p>:null}
       <small>Предпросмотр этапа · ответы не сохраняются</small>
       <Button variant="ghost" onClick={()=>setModal('replace')}>Заменить механику</Button>
      </section>}
      <div id="studio-stage-settings" hidden={!editing} className="tas-studio-editor-settings">
      {editing&&page.blocks.map((block,i)=>{
       const expanded=block.id===activeBlockId;
       return <section key={block.id} className="tas-studio-block tas-studio-compose-slot" data-studio-author-block={block.id} data-active={expanded||undefined} aria-label={blockLabels[block.type]+' · блок '+(i+1)}>
        <div className="tas-studio-compose-slot-heading"><h3>{i+1}. {blockLabels[block.type]}</h3><div className="tas-studio-compose-slot-actions">
         <Button aria-label={'Настроить блок '+(i+1)} aria-expanded={expanded} aria-controls={'studio-block-fields-'+block.id} onClick={()=>setBlockId(block.id)} disabled={expanded}>Настроить</Button>
         <IconButton icon="left" label={'Переместить блок '+(i+1)+' раньше'} disabled={i===0} onClick={()=>moveBlock(i,i-1)}/>
         <IconButton icon="right" label={'Переместить блок '+(i+1)+' позже'} disabled={i===page.blocks.length-1} onClick={()=>moveBlock(i,i+1)}/>
         <IconButton icon="trash" tone="danger" label={'Удалить блок '+(i+1)} disabled={page.blocks.length<=1} onClick={()=>{const remaining=page.blocks.filter(b=>b.id!==block.id);if(expanded)setBlockId(remaining[Math.max(0,i-1)]!.id);setBlocks(remaining);}}/>
        </div></div>
        {!expanded&&<p className="tas-studio-compose-slot-summary">{math(slotSummary(block),120)}</p>}
        <div id={'studio-block-fields-'+block.id} hidden={!expanded} className="tas-studio-compose-fields">
         <StudioBlockFields block={block} host={host} onBusy={value=>mediaState(block.id,value)} onChange={value=>{
          setDoc(current=>({...current,pages:current.pages.map(p=>({...p,blocks:p.blocks.map(b=>b.id===value.id?value:b)}))}));
          setReviewed(false);setIssues([]);setNotice('');if(!conflict)setError('');
         }}/>
        </div>
       </section>;
      })}
      <div className="tas-studio-compose-add-block">
       <label><TasSelect aria-label="Тип нового блока" value={newType} disabled={!mayAdd} onChange={e=>setNewType(e.target.value as StudioBlockType)}>{Object.entries(blockLabels).map(([type,label])=><option key={type} value={type}>{label}</option>)}</TasSelect></label>
       <Button disabled={!mayAddType} onClick={()=>{const added=createStudioBlock(newType,id());setBlocks([...page.blocks,added]);setBlockId(added.id);setEditing(true);}}>Добавить блок</Button>
      </div>
      </div>
     </div>
    </div>
   </fieldset>
  </section>
  {notice&&<p role="status" data-tas-read-state="success">{notice}</p>}
  {saved.draftRevision>0&&<StudioProvenance key={saved.id+':'+saved.draftRevision} host={host} lessonId={saved.id} revision={saved.draftRevision} auto={sourceBound} dirty={dirty} manual={manualSource}/>}
  <section data-tas-surface aria-label="Версии" className="tas-studio-panel tas-studio-editor-versions">
   <div className="tas-studio-actions"><h2>Версии</h2>{latest>0&&<div className="tas-studio-actions"><Button disabled={blocked} onClick={()=>setModal('history')}>Назначения и результаты</Button><Button disabled={blocked} onClick={()=>setModal('assign')}>Назначить ученику</Button><Button disabled={blocked} onClick={()=>setModal('shared')}>Начать совместный урок</Button></div>}</div><p>{latest?'Опубликованные версии неизменны.':'Сохраните черновик перед публикацией. Назначение отдельно.'}</p>
   {latest>0&&<div className="tas-studio-actions">
    <div className="tas-studio-actions">{Array.from({length:Math.min(6,versionStart)},(_,i)=>versionStart-i).map(version=><Button key={version} disabled={blocked} onClick={()=>setModal({version})}>Версия {version}</Button>)}</div>
    {latest>6&&<div className="tas-studio-actions">
     <Button disabled={versionGroup===0} onClick={()=>setVersionGroup(g=>g-1)}>Новые версии</Button>
     <Button disabled={versionStart<=6} onClick={()=>setVersionGroup(g=>g+1)}>Ранние версии</Button>
    </div>}
   </div>}
  </section>
  {modal==='preview'&&<StudioDialog title="Предпросмотр урока" onClose={closeModal}>
   <PreviewBody doc={doc} host={host} initial={page.id}/>
  </StudioDialog>}
  {(modal==='presets'||modal==='replace')&&<StudioDialog drawer title={modal==='replace'?'Заменить сцену':'Добавить сцену'} onClose={closeModal}>{modal==='replace'&&<p>Содержимое текущего этапа черновика будет заменено.</p>}<StudioPresetLibrary document={modal==='replace'?replacementDoc():doc} onChoose={addPreset}/></StudioDialog>}
  {modal==='publish'&&<StudioDialog title="Публикация урока" busy={busy==='publish'} onClose={closeModal}>
   <p>Создаётся неизменяемая версия без отправки ученикам.</p>
   <footer><Button disabled={blocked} onClick={()=>setModal(null)}>Отмена</Button>
    <Button variant="primary" disabled={blocked} onClick={()=>void write('publish')}>{busy==='publish'?'Публикуем…':'Опубликовать версию'}</Button>
   </footer>
  </StudioDialog>}
  {modal==='history'&&latest>0&&<StudioDialog title="Назначения и результаты" onClose={closeModal}>
   <StudioHistory host={host} studioLessonId={saved.id}/>
  </StudioDialog>}
  {modal==='assign'&&latest>0&&<StudioDialog drawer title="Назначить урок ученику" busy={assignBusy} onClose={closeModal}>
   <StudioAssign host={host} context={context} studioLessonId={saved.id} latestVersion={latest} onBusy={setAssignBusy} onAssigned={version=>{setAssignBusy(false);setModal(null);setNotice('Урок назначен. Версия '+version+'.');setError('');}}/>
  </StudioDialog>}
  {modal==='shared'&&latest>0&&<StudioDialog drawer title="Совместный урок Studio" busy={sharedBusy} onClose={closeModal}>
   <StudioSharedTeacherLauncher host={host} context={context} studioLessonId={saved.id} latestVersion={latest} onBusy={setSharedBusy}/>
  </StudioDialog>}
  {modal&&typeof modal==='object'&&'removePage' in modal&&<StudioDialog title="Удалить страницу?" onClose={closeModal}>
   <p>Удаление из черновика. Опубликованные версии не изменятся.</p>
   <footer><Button onClick={()=>setModal(null)}>Отмена</Button>
    <Button variant="primary" onClick={()=>{const next=doc.pages.filter(p=>p.id!==modal.removePage);if(next.length&&next.length!==doc.pages.length){
     const revised={...doc,pages:next};update(revised);selectPage(next[Math.max(0,pageIndex-1)]!.id,revised);
    }setModal(null);}}>Удалить страницу</Button></footer>
  </StudioDialog>}
  {modal&&typeof modal==='object'&&'version' in modal&&<StudioDialog title={'Опубликованная версия '+modal.version} onClose={closeModal}>
   <PublishedPreview api={api} host={host} lessonId={saved.id} number={modal.version}/>
  </StudioDialog>}
 </div>;
}

export function TeacherStudioRoute({host,context}:{host:TeacherCabinetController;context?:StudioContext|null}){
 const api=useMemo(()=>createStudioApi(host.authorizedRequest),[host]);
 const [catalogueQuery,setCatalogueQuery]=useState(''),[cataloguePage,setCataloguePage]=useState(0);
 const [quickSetup,setQuickSetup]=useState<QuickSetup|null>(null);
 const [selected,setSelected]=useState<Selected|null>(null),[generation,setGeneration]=useState(false),[planOpen,setPlanOpen]=useState(false),[planBusy,setPlanBusy]=useState(false),[presetsOpen,setPresetsOpen]=useState(false),[generationBusy,setGenerationBusy]=useState(false),[room,setRoom]=useState(()=>studioSessionId(location.hash));
 useEffect(()=>{
  const sync=()=>setRoom(studioSessionId(location.hash));
  window.addEventListener('hashchange',sync);
  return ()=>window.removeEventListener('hashchange',sync);
 },[]);
 const closeRoom=()=>{if(studioSessionId(location.hash))history.replaceState(history.state,'',location.pathname+location.search);setRoom(null);};
 const back=()=>setSelected(null);
 function start(template:Starter|ScenePresetId){
  const preset=template==='explain'||template==='check'||template==='parameter'?undefined:scenePresetById(template);
  if(preset){const document=createComposition(preset,id);setPresetsOpen(false);setSelected({kind:'new',draft:{id:id(),document,draftRevision:0,latestVersion:null}});return;}
  if(template!=='explain'&&template!=='check'&&template!=='parameter')return;
  setPresetsOpen(false);
  const page=id(),block=id();
  const document=template==='parameter'?createParameterLesson(page,[block,id(),id()]):createStudioDocument(page,block,template==='check'?'Проверка понимания':undefined);
  if(template==='check'){
   // Start with a structure, not prefilled math facts or a pretend answer key.
   document.pages[0]!.blocks=[{id:block,type:'matching',version:1,config:{prompt:'Соотнесите понятия и определения.',pairs:[{id:id(),left:'',right:''},{id:id(),left:'',right:''}]}}];
  }
  setSelected({kind:'new',draft:{id:id(),document,draftRevision:0,latestVersion:null}});
 }
 return <div data-tas-studio data-tas-nested-page={room?'studio-live:'+room:selected?'studio:'+(selected.kind==='new'?selected.draft.id:selected.id):undefined} className="tas-studio">
  {room?<TeacherStudioLiveRoute host={host} sessionId={room} onBack={closeRoom}/>:!selected?<StudioCatalogue api={api} onOpen={setSelected} onNew={start} onGenerate={()=>setGeneration(true)} onLibrary={()=>setPresetsOpen(true)} onPlan={()=>{setQuickSetup(null);setPlanOpen(true);}} onQuick={setup=>{setQuickSetup(setup);setPlanOpen(true);}} query={catalogueQuery} page={cataloguePage} onQuery={value=>{setCatalogueQuery(value);setCataloguePage(0);}} onPage={setCataloguePage}/>:selected.kind==='new'?
   <StudioEditor key={selected.draft.id} api={api} initial={selected.draft} host={host} onBack={back} context={context}/>:
   <OpenStudioDraft key={selected.kind+':'+selected.id} api={api} lessonId={selected.id} copy={selected.kind==='copy'} host={host} onBack={back} context={context}/>}
  {presetsOpen&&!room&&!selected&&<StudioDialog drawer title="Библиотека сцен" onClose={()=>setPresetsOpen(false)}><StudioPresetLibrary onChoose={start}/></StudioDialog>}
  {planOpen&&!room&&!selected&&<StudioDialog drawer title="Сборка по плану" busy={planBusy} onClose={()=>setPlanOpen(false)}><StudioPlanDialog host={host} quick={quickSetup} onBusy={setPlanBusy} onOpen={(document,composition)=>{setPlanOpen(false);setSelected({kind:'new',draft:{id:id(),document,draftRevision:0,latestVersion:null,composition,...(quickSetup?{initialPageId:document.pages.find(p=>p.blocks.some(b=>b.type==='math-sort'))?.id}:{})}});}}/></StudioDialog>}
  {generation&&!room&&!selected&&<StudioDialog drawer title="Создание по шаблону" busy={generationBusy} onClose={()=>setGeneration(false)}><StudioGenerationDialog host={host} onBusy={setGenerationBusy} onOpen={id=>{setGeneration(false);setSelected({kind:'saved',id});}}/></StudioDialog>}
 </div>;
}

export {LessonStudioPane} from './LessonStudioPane';
