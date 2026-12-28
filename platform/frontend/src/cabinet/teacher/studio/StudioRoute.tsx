import {localZone} from '../../shared/local-time';
import {BackButton} from '../../shared/BackButton';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {FormHeading} from '../../shared/FormPresentation';
import {RouteSearch} from '../route-search';
import {StudioGenerationDialog} from './StudioGenerationDialog';
import type {StudioMediaReader} from '../../shared/studio/StudioMediaBlock';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {ErrorState,LoadingState,useReadReveal} from '../../shared/ReadState';
import {useSectionMotion} from '../../shared/motion';
import {TasSelect} from '../../shared/TasSelect';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {createParameterLesson,createStudioBlock,createStudioDocument,validateStudioDocument,studioMediaLimits,type StudioBlock,type StudioBlockType,type StudioDocument} from '../../shared/studio/document';
import {StudioRenderer} from '../../shared/studio/renderer';
import {useLeaveGuard} from '../leave-guard';
import type {TeacherCabinetController} from '../mount-controller';
import {createStudioApi,studioError,type StudioApi,type StudioDraft,type StudioLessonRow,type StudioVersion} from './studio-api';
import {blockLabels,StudioBlockFields} from './StudioBlocks';
import {StudioAssign} from './StudioAssign';
import type {StudioContext} from './studio-context';
import {StudioHistory} from './StudioHistory';
import {StudioSharedTeacherLauncher} from './StudioSharedTeacherLauncher';
import {TeacherStudioLiveRoute} from './TeacherStudioLiveRoute';
import {studioSessionId} from '../../shared/studio/location';

type ReadState<T>={status:'loading'}|{status:'ready';value:T}|{status:'error';message:string};
type Draft={id:string;document:StudioDocument;draftRevision:number;latestVersion:number|null};
type Selected={kind:'new';draft:Draft}|{kind:'saved';id:string};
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
function StudioCatalogue({api,onOpen,onNew,onGenerate,query,page,onQuery,onPage}:{api:StudioApi;onOpen:(selected:Selected)=>void;onNew:(template:Starter)=>void;onGenerate:()=>void;query:string;page:number;onQuery:(value:string)=>void;onPage:(value:number)=>void}){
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
  <header className="tas-studio-actions tas-studio-panel" data-tas-surface="">
   <div><ChapterTitle icon="edit" tone="library">TAS Studio</ChapterTitle></div>
   {state.status==='ready'&&<div className="tas-studio-actions">
    <section aria-label="Цель урока" className="tas-studio-actions">
     <Button variant="primary" aria-label="Новый урок" onClick={()=>onNew('explain')}>Новый урок</Button>
     <Button aria-label="Сгенерировать урок" onClick={onGenerate}>Сгенерировать урок</Button>
     <Button aria-label="Настроить сопоставление" onClick={()=>onNew('check')}>Проверить понимание</Button>
    </section>
    <section aria-label="Предметные примеры"><Button aria-label="Урок с параметром" onClick={()=>onNew('parameter')}>Урок с параметром</Button></section>
   </div>}
  </header>
  {state.status==='loading'&&<LoadingState variant="cards">Загружаем уроки…</LoadingState>}
  {state.status==='error'&&<ErrorState>{state.message} <Button onClick={()=>setAttempt(a=>a+1)}>Повторить</Button></ErrorState>}
  {state.status==='ready'&&<section data-tas-surface aria-label="Ваши уроки" className="tas-studio-panel">
   <h2>Ваши уроки</h2>
   {state.value.length>0&&<div className="tas-studio-actions">
    <RouteSearch aria-label="Поиск уроков" maxLength={140} value={query} onChange={event=>onQuery(event.target.value)} placeholder="Название урока"/>
    {matching.length>0&&<small role="status">Показано {start+1}–{start+visible.length} из {matching.length}</small>}
   </div>}
   {visible.length?<ul ref={catalogRef} className="tas-studio-rows">{visible.map(lesson=><li key={lesson.id} className="tas-studio-actions">
    <div><strong>{lesson.title}</strong><p>{lesson.latestVersion?'Опубликована версия '+lesson.latestVersion:'Черновик'} · {moscowDate.format(new Date(lesson.updatedAt))}</p></div>
    <Button aria-label={'Открыть: '+lesson.title} onClick={()=>onOpen({kind:'saved',id:lesson.id})}>Открыть</Button>
   </li>)}</ul>:state.value.length?<p>Уроки не найдены. <Button onClick={()=>onQuery('')}>Очистить поиск</Button></p>:<p>Уроков пока нет.</p>}
   {pages>1&&<nav className="tas-studio-actions" aria-label="Страницы каталога Studio">
    <Button disabled={current===0} onClick={()=>onPage(current-1)} aria-label="Предыдущая страница уроков">Предыдущие</Button>
    <Button disabled={current+1>=pages} onClick={()=>onPage(current+1)} aria-label="Следующая страница уроков">Следующие</Button>
   </nav>}
  </section>}
 </>;
}

function OpenStudioDraft({api,lessonId,onBack,host,context}:{api:StudioApi;lessonId:string;onBack:()=>void;host:TeacherCabinetController;context?:StudioContext|null}){
 const [state,setState]=useState<ReadState<StudioDraft>>({status:'loading'}),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({status:'loading'});
  void api.read(lessonId,controller.signal).then(value=>{
   if(!controller.signal.aborted)setState({status:'ready',value});
  },error=>{
   if(!controller.signal.aborted)setState({status:'error',message:studioError(error,'Не удалось открыть урок.')});
  });
  return ()=>controller.abort();
 },[api,lessonId,attempt]);
 if(state.status==='ready')return <StudioEditor api={api} initial={state.value} host={host} onBack={onBack} context={context}/>;
 return <>
  <BackButton label="К списку уроков" onBack={onBack}/>
  {state.status==='loading'?<LoadingState variant="list" rows={3}>Открываем черновик…</LoadingState>:<ErrorState>{state.message} <Button onClick={()=>setAttempt(a=>a+1)}>Повторить</Button></ErrorState>}
 </>;
}

type Modal='preview'|'publish'|'assign'|'shared'|'history'|{version:number}|{removePage:string};
function previewReader(host:TeacherCabinetController,document:StudioDocument):StudioMediaReader{
 return (id,type,signal)=>{
  const block=document.pages.flatMap(page=>page.blocks).find(b=>b.id===id);
  if(block?.type!=='media'||block.config.contentType!==type)throw Error('Материал недоступен.');
  return host.readStudioMedia({kind:'file',fileId:block.config.fileId,sha256:block.config.sha256},type,signal);
 };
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
 return <><p>Опубликовано {moscowDate.format(new Date(state.value.publishedAt))}. Эта версия не меняется вместе с черновиком.</p>
  <StudioRenderer document={state.value.document} mode="teacher-preview" readMedia={previewReader(host,state.value.document)}/>
 </>;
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
 const [doc,setDoc]=useState(initial.document),[saved,setSaved]=useState(initial),[pageId,setPageId]=useState(initial.document.pages[0]!.id);
 const [busy,setBusy]=useState<'save'|'publish'|'reload'|null>(null),[conflict,setConflict]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[issues,setIssues]=useState<readonly {code:string;path:string}[]>([]);
 const [modal,setModal]=useState<Modal|null>(null),[assignBusy,setAssignBusy]=useState(false),[sharedBusy,setSharedBusy]=useState(false),[newType,setNewType]=useState<StudioBlockType>('theory'),[versionGroup,setVersionGroup]=useState(0);
 const [mediaBusy,setMediaBusy]=useState(false),mediaPending=useRef(new Set<string>());
 const mediaState=(id:string,busy:boolean)=>{if(busy)mediaPending.current.add(id);else mediaPending.current.delete(id);setMediaBusy(mediaPending.current.size>0);};
 const inFlight=useRef(false),alive=useRef(false),heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{alive.current=true;heading.current?.focus({preventScroll:true});return ()=>{alive.current=false;};},[]);
 const dirty=saved.draftRevision===0||JSON.stringify(doc)!==JSON.stringify(saved.document);
 const mayLeave=()=>!inFlight.current&&!mediaPending.current.size&&!assignBusy&&!sharedBusy;
 useLeaveGuard(host.registerLeaveGuard,mayLeave);
 const pageIndex=Math.max(0,doc.pages.findIndex(p=>p.id===pageId)),page=doc.pages[pageIndex]!;
 const count=doc.pages.reduce((total,p)=>total+p.blocks.length,0);
 const mayAdd=page.blocks.length<24&&count<128;
 const mayAddType=mayAdd&&(newType!=='media'||doc.pages.flatMap(p=>p.blocks).filter(b=>b.type==='media').length<studioMediaLimits.blocks);
 const latest=saved.latestVersion??0,versionStart=Math.max(0,latest-versionGroup*6);
 const update=(next:StudioDocument)=>{setDoc(next);setIssues([]);setNotice('');if(!conflict)setError('');};
 const setBlocks=(blocks:StudioBlock[])=>update({...doc,pages:doc.pages.map(p=>p.id===page.id?{...p,blocks}:p)});
 const valid=()=>{
  const validation=validateStudioDocument(doc);
  setIssues(validation);
  return validation.length===0;
 };
 function moveBlock(from:number,to:number){
  const blocks=[...page.blocks];const block=blocks[from];if(!block||to<0||to>=blocks.length)return;
  blocks.splice(from,1);blocks.splice(to,0,block);setBlocks(blocks);
 }
 async function write(kind:'save'|'publish'|'reload'){
  if(inFlight.current||mediaPending.current.size)return;
  if(kind==='save'&&(!valid()||conflict))return;
  if(kind==='publish'&&(dirty||conflict||saved.draftRevision===0))return;
  inFlight.current=true;setBusy(kind);setError('');setNotice('');
  try{
   if(kind==='publish'){
    const version=await api.publish(saved.id,saved.draftRevision);
    if(!alive.current)return;
    setSaved({...saved,latestVersion:version.version});setVersionGroup(0);
    setModal(null);setNotice('Опубликована версия '+version.version+'.');
   }else{
    const next=await (kind==='save'?api.save(saved.id,saved.draftRevision,doc):api.read(saved.id));
    if(!alive.current)return;
    setDoc(next.document);setSaved(next);setPageId(p=>next.document.pages.some(page=>page.id===p)?p:next.document.pages[0]!.id);
    setConflict(false);setIssues([]);setNotice(kind==='save'?'Черновик сохранён.':'Загружен сохранённый черновик.');
   }
  }catch(caught){
   if(!alive.current)return;
   if((caught as {code?:string})?.code==='revision_conflict')setConflict(true);
   setModal(null);
   setError(studioError(caught,kind==='publish'?'Не удалось подтвердить публикацию. Повторите попытку.':kind==='reload'?'Не удалось загрузить сохранённый черновик.':'Не удалось подтвердить сохранение. Урок остаётся в редакторе.'));
  }finally{inFlight.current=false;if(alive.current)setBusy(null);}
 }

 return <div data-tas-studio-document-id={saved.id} className="tas-studio-editor">
  <header className="tas-studio-actions">
   <div><BackButton label="К списку уроков" onBack={()=>{if(mayLeave())onBack();}} disabled={!!busy||mediaBusy}/>
    <h1 ref={heading} tabIndex={-1}>Редактор урока</h1><p>{saved.draftRevision===0?'Новый черновик':dirty?'Есть несохранённые изменения':'Черновик сохранён'}{latest?' · Опубликована версия '+latest:''}</p>
   </div>
   <div className="tas-studio-actions">
    <Button disabled={!!busy||mediaBusy} onClick={()=>{if(valid())setModal('preview');}}>Предпросмотр</Button>
    <Button variant="primary" disabled={!!busy||mediaBusy||!dirty||conflict} onClick={()=>void write('save')}>{busy==='save'?'Сохраняем…':'Сохранить черновик'}</Button>
    <Button disabled={!!busy||mediaBusy||dirty||conflict||saved.draftRevision===0} onClick={()=>{setError('');setModal('publish');}}>Опубликовать</Button>
   </div>
  </header>
  {error&&<ErrorState>{error} {conflict&&<>{dirty&&<p>Загрузка с сервера заменит изменения в редакторе.</p>}<Button disabled={!!busy||mediaBusy} onClick={()=>void write('reload')}>Загрузить с сервера</Button></>}</ErrorState>}
  {notice&&<p role="status" data-tas-read-state="success">{notice}</p>}
  {issues.length>0&&<ErrorState><strong>Урок пока не готов.</strong><ul>{[...new Set(issues.map(x=>issueLabel(x.path)+': '+issueText(x.code)))].slice(0,8).map(x=><li key={x}>{x}</li>)}</ul></ErrorState>}
  <section data-tas-surface aria-label="Содержание урока" className="tas-studio-panel">
   <fieldset disabled={!!busy||mediaBusy}>
    <label>Название урока<input required value={doc.title} maxLength={140} onChange={e=>update({...doc,title:e.target.value})}/></label>
    <div className="tas-studio-actions" aria-label="Страницы урока">
     <label><TasSelect aria-label="Страница урока" value={page.id} onChange={e=>setPageId(e.target.value)}>{doc.pages.map((p,i)=><option key={p.id} value={p.id}>Страница {i+1}</option>)}</TasSelect></label>
     <div className="tas-studio-actions">
      <Button disabled={doc.pages.length>=16||count>=128} onClick={()=>{
       const next={id:id(),blocks:[createStudioBlock('theory',id())]};
       update({...doc,pages:[...doc.pages,next]});setPageId(next.id);
      }}>Добавить страницу</Button>
      <IconButton icon="trash" tone="danger" label={'Удалить страницу '+(pageIndex+1)} disabled={doc.pages.length===1} onClick={()=>setModal({removePage:page.id})}/>
     </div>
    </div>
    {page.blocks.map((block,i)=><section key={block.id} className="tas-studio-block" aria-label={blockLabels[block.type]+' · блок '+(i+1)}>
     <div className="tas-studio-actions"><h3>{i+1}. {blockLabels[block.type]}</h3><div className="tas-studio-actions">
      <IconButton icon="left" label={'Переместить блок '+(i+1)+' раньше'} disabled={i===0} onClick={()=>moveBlock(i,i-1)}/>
      <IconButton icon="right" label={'Переместить блок '+(i+1)+' позже'} disabled={i===page.blocks.length-1} onClick={()=>moveBlock(i,i+1)}/>
      <IconButton icon="trash" tone="danger" label={'Удалить блок '+(i+1)} disabled={page.blocks.length<=1} onClick={()=>setBlocks(page.blocks.filter(b=>b.id!==block.id))}/>
     </div></div>
     <StudioBlockFields block={block} host={host} onBusy={value=>mediaState(block.id,value)} onChange={value=>{
      setDoc(current=>({...current,pages:current.pages.map(p=>({...p,blocks:p.blocks.map(b=>b.id===value.id?value:b)}))}));
      setIssues([]);setNotice('');if(!conflict)setError('');
     }}/>
    </section>)}
    <div className="tas-studio-actions">
     <label><TasSelect aria-label="Тип нового блока" value={newType} disabled={!mayAdd} onChange={e=>setNewType(e.target.value as StudioBlockType)}>{Object.entries(blockLabels).map(([type,label])=><option key={type} value={type}>{label}</option>)}</TasSelect></label>
     <Button disabled={!mayAddType} onClick={()=>setBlocks([...page.blocks,createStudioBlock(newType,id())])}>Добавить блок</Button>
    </div>
   </fieldset>
  </section>
  <section data-tas-surface aria-label="Версии" className="tas-studio-panel">
   <div className="tas-studio-actions"><h2>Версии</h2>{latest>0&&<div className="tas-studio-actions"><Button disabled={!!busy||mediaBusy} onClick={()=>setModal('history')}>Назначения и результаты</Button><Button disabled={!!busy||mediaBusy} onClick={()=>setModal('assign')}>Назначить ученику</Button><Button disabled={!!busy||mediaBusy} onClick={()=>setModal('shared')}>Начать совместный урок</Button></div>}</div><p>{latest?'Опубликованные версии сохраняются без изменений.':'После сохранения черновик можно опубликовать. Это ещё не назначает урок ученику.'}</p>
   {latest>0&&<div className="tas-studio-actions">
    <div className="tas-studio-actions">{Array.from({length:Math.min(6,versionStart)},(_,i)=>versionStart-i).map(version=><Button key={version} disabled={!!busy||mediaBusy} onClick={()=>setModal({version})}>Версия {version}</Button>)}</div>
    {latest>6&&<div className="tas-studio-actions">
     <Button disabled={versionGroup===0} onClick={()=>setVersionGroup(g=>g-1)}>Новые версии</Button>
     <Button disabled={versionStart<=6} onClick={()=>setVersionGroup(g=>g+1)}>Ранние версии</Button>
    </div>}
   </div>}
  </section>
  {modal==='preview'&&<StudioDialog title="Предпросмотр урока" onClose={()=>setModal(null)}>
   <p>Так выглядит урок для ученика. Ответы в предпросмотре не сохраняются.</p><StudioRenderer document={doc} mode="teacher-preview" readMedia={previewReader(host,doc)}/>
  </StudioDialog>}
  {modal==='publish'&&<StudioDialog title="Публикация урока" busy={busy==='publish'} onClose={()=>setModal(null)}>
   <p>Будет сохранена неизменяемая версия. Публикация не отправляет урок ученикам.</p>
   <footer><Button disabled={!!busy||mediaBusy} onClick={()=>setModal(null)}>Отмена</Button>
    <Button variant="primary" disabled={!!busy||mediaBusy} onClick={()=>void write('publish')}>{busy==='publish'?'Публикуем…':'Опубликовать версию'}</Button>
   </footer>
  </StudioDialog>}
  {modal==='history'&&latest>0&&<StudioDialog title="Назначения и результаты" onClose={()=>setModal(null)}>
   <StudioHistory host={host} studioLessonId={saved.id}/>
  </StudioDialog>}
  {modal==='assign'&&latest>0&&<StudioDialog drawer title="Назначить урок ученику" busy={assignBusy} onClose={()=>setModal(null)}>
   <StudioAssign host={host} context={context} studioLessonId={saved.id} latestVersion={latest} onBusy={setAssignBusy} onAssigned={version=>{setAssignBusy(false);setModal(null);setNotice('Урок назначен. Версия '+version+'.');setError('');}}/>
  </StudioDialog>}
  {modal==='shared'&&latest>0&&<StudioDialog drawer title="Совместный урок Studio" busy={sharedBusy} onClose={()=>setModal(null)}>
   <StudioSharedTeacherLauncher host={host} context={context} studioLessonId={saved.id} latestVersion={latest} onBusy={setSharedBusy}/>
  </StudioDialog>}
  {modal&&typeof modal==='object'&&'removePage' in modal&&<StudioDialog title="Удалить страницу?" onClose={()=>setModal(null)}>
   <p>Страница и её блоки будут убраны из черновика. Опубликованные версии не изменятся.</p>
   <footer><Button onClick={()=>setModal(null)}>Отмена</Button>
    <Button variant="primary" onClick={()=>{const next=doc.pages.filter(p=>p.id!==modal.removePage);if(next.length&&next.length!==doc.pages.length){
     update({...doc,pages:next});setPageId(next[Math.max(0,pageIndex-1)]!.id);
    }setModal(null);}}>Удалить страницу</Button></footer>
  </StudioDialog>}
  {modal&&typeof modal==='object'&&'version' in modal&&<StudioDialog title={'Опубликованная версия '+modal.version} onClose={()=>setModal(null)}>
   <PublishedPreview api={api} host={host} lessonId={saved.id} number={modal.version}/>
  </StudioDialog>}
 </div>;
}

export function TeacherStudioRoute({host,context}:{host:TeacherCabinetController;context?:StudioContext|null}){
 const api=useMemo(()=>createStudioApi(host.authorizedRequest),[host]);
 const [catalogueQuery,setCatalogueQuery]=useState(''),[cataloguePage,setCataloguePage]=useState(0);
 const [selected,setSelected]=useState<Selected|null>(null),[generation,setGeneration]=useState(false),[generationBusy,setGenerationBusy]=useState(false),[room,setRoom]=useState(()=>studioSessionId(location.hash));
 useEffect(()=>{
  const sync=()=>setRoom(studioSessionId(location.hash));
  window.addEventListener('hashchange',sync);
  return ()=>window.removeEventListener('hashchange',sync);
 },[]);
 const closeRoom=()=>{if(studioSessionId(location.hash))history.replaceState(history.state,'',location.pathname+location.search);setRoom(null);};
 const back=()=>setSelected(null);
 function start(template:Starter){
  const page=id(),block=id();
  const document=template==='parameter'?createParameterLesson(page,[block,id(),id()]):createStudioDocument(page,block,template==='check'?'Проверка понимания':undefined);
  if(template==='check'){
   // Start with a structure, not prefilled math facts or a pretend answer key.
   document.pages[0]!.blocks=[{id:block,type:'matching',version:1,config:{prompt:'Соотнесите понятия и определения.',pairs:[{id:id(),left:'',right:''},{id:id(),left:'',right:''}]}}];
  }
  setSelected({kind:'new',draft:{id:id(),document,draftRevision:0,latestVersion:null}});
 }
 return <div data-tas-studio data-tas-nested-page={room?'studio-live:'+room:selected?'studio:'+(selected.kind==='new'?selected.draft.id:selected.id):undefined} className="tas-studio">
  {room?<TeacherStudioLiveRoute host={host} sessionId={room} onBack={closeRoom}/>:!selected?<StudioCatalogue api={api} onOpen={setSelected} onNew={start} onGenerate={()=>setGeneration(true)} query={catalogueQuery} page={cataloguePage} onQuery={value=>{setCatalogueQuery(value);setCataloguePage(0);}} onPage={setCataloguePage}/>:selected.kind==='new'?
   <StudioEditor key={selected.draft.id} api={api} initial={selected.draft} host={host} onBack={back} context={context}/>:
   <OpenStudioDraft key={selected.id} api={api} lessonId={selected.id} host={host} onBack={back} context={context}/>}
  {generation&&!room&&!selected&&<StudioDialog drawer title="Создание по шаблону" busy={generationBusy} onClose={()=>setGeneration(false)}><StudioGenerationDialog host={host} onBusy={setGenerationBusy} onOpen={id=>{setGeneration(false);setSelected({kind:'saved',id});}}/></StudioDialog>}
 </div>;
}
