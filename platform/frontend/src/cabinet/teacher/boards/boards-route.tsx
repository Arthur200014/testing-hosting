import {localZone} from '../../shared/local-time';
import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {FormHeading} from '../../shared/FormPresentation';
import {Button,IconButton} from '../../shared/Button';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {useSectionMotion} from '../../shared/motion';
import {LoadingState,useReadReveal} from '../../shared/ReadState';
import {RouteSearch} from '../route-search';
import {boardPage,cleanBoardTitle,getBoardEntries,maxBoardTitle,type BoardEntry} from './boards-model';
import './boards.css';

type CreateBoard=Readonly<{id:string;title:string}>;
type ReadPreview=(id:string,signal:AbortSignal)=>Promise<Blob|null>;
export type TeacherBoardsHost=Readonly<{
 scopeKey:string;enabled:boolean;status:'loading'|'ready'|'error';data:unknown;
 reload:()=>Promise<unknown>;create:(candidate:CreateBoard)=>Promise<BoardEntry>;
 readPreview:ReadPreview;openBoard:(row:BoardEntry,sourceSelector:string,onClosed:(maySaveLater:boolean)=>void)=>boolean;
 registerLeaveGuard:(guard:()=>boolean)=>()=>void;
}>;

function BoardGlyph(){
 return <svg viewBox="0 0 112 72" width="104" height="67" aria-hidden="true">
   <rect x="13" y="12" width="50" height="42" rx="12" fill="currentColor" opacity=".22" transform="rotate(-12 38 33)"/>
   <rect x="38" y="20" width="57" height="39" rx="9" fill="#faf8ff" stroke="currentColor" strokeWidth="2.5" transform="rotate(10 66 40)"/>
   <path d="m49 44 14-9 10 5 10-11" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>;
}
function BoardPreview({row,read}:{row:BoardEntry;read:ReadPreview}){
 const [url,setUrl]=useState<string>();
 useEffect(()=>{
  if(!row.hasPreview)return;
  const abort=new AbortController();let objectUrl='';
  void read(row.id,abort.signal).then(blob=>{
   if(!blob||abort.signal.aborted)return;
   objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
  }).catch(()=>{});
  return()=>{abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[read,row.id,row.hasPreview,row.updatedAt]);
 return <span className="tbc-preview">{url?<img src={url} alt="" draggable={false} onError={()=>setUrl(undefined)}/>:<BoardGlyph/>}</span>;
}
function BoardCreate({host,onCancel,onCreated}:{host:TeacherBoardsHost;onCancel:(mayHaveSaved:boolean)=>void;onCreated:(row:BoardEntry)=>void}){
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),inFlight=useRef(false),mounted=useRef(true);
 const [name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [retry,setRetry]=useState<CreateBoard|null>(null);
 const titleId=useId(),fieldId=useId(),errorId=useId();
 useNativeDialog(dialog);
 useLayoutEffect(()=>{input.current?.focus({preventScroll:true});},[]);
 useEffect(()=>{mounted.current=true;const dispose=host.registerLeaveGuard(()=>!inFlight.current);return()=>{mounted.current=false;dispose();};},[host.registerLeaveGuard]);
 function cancel(){if(!inFlight.current)onCancel(!!retry);}
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(inFlight.current)return;
  const title=cleanBoardTitle(name);
  if(!title||title.length>maxBoardTitle){setError('Введите название доски.');return;}
  const candidate=retry??{id:crypto.randomUUID(),title};
  inFlight.current=true;setBusy(true);setError('');
  try{
   const row=await host.create(candidate);
   if(mounted.current)onCreated(row);
  }catch(failure){
   if(!mounted.current)return;
   const status=(failure as {status?:number})?.status;
   const definite=status===400||status===403||status===404||status===409||status===422;
   setRetry(definite?null:candidate);
   setError(definite?'Не удалось создать доску. Проверьте название и доступ.':'Не удалось проверить сохранение. Можно повторить без создания дубликата.');
  }finally{inFlight.current=false;if(mounted.current)setBusy(false);}
 }
 return <dialog ref={dialog} data-tas-form-drawer="" className="tbc-dialog" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();cancel();}}>
  <header><FormHeading icon="boards" title="Создать доску" id={titleId}/><IconButton icon="close" label="Закрыть" onClick={cancel} disabled={busy}/></header>
  <form noValidate onSubmit={submit} aria-busy={busy}>
   <label htmlFor={fieldId}>Название доски</label>
   <input ref={input} id={fieldId} value={name} onChange={e=>setName(e.currentTarget.value)} maxLength={maxBoardTitle} readOnly={busy||!!retry} aria-describedby={error?errorId:undefined} required/>
   {error&&<p id={errorId} role="alert">{error}</p>}
   <footer><Button onClick={cancel} disabled={busy}>Отмена</Button><Button variant="primary" type="submit" disabled={busy||!cleanBoardTitle(name)} pending={busy} pendingLabel="Создаём…">{retry?'Повторить':'Создать'}</Button></footer>
  </form>
 </dialog>;
}
const modifiedDate=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeStyle:'short',timeZone:localZone});

function ScopedBoards({host}:{host:TeacherBoardsHost}){
 const [query,setQuery]=useState(''),[page,setPage]=useState(1),[create,setCreate]=useState(false);
 const [created,setCreated]=useState<BoardEntry|null>(null),[pendingOpen,setPendingOpen]=useState<BoardEntry|null>(null);
 const [openingError,setOpeningError]=useState('');
 const head=useRef<HTMLHeadingElement>(null),previous=useRef<HTMLButtonElement>(null),next=useRef<HTMLButtonElement>(null);
 const activeDirection=useRef<-1|0|1>(0),opening=useRef(false),alive=useRef(true),retryTimer=useRef<number>();
 const entries=useMemo(()=>getBoardEntries(host.data,created),[host.data,created]);
 const paging=useMemo(()=>boardPage(entries,query,page),[entries,query,page]);
 const cardsRef=useRef<HTMLUListElement>(null);useSectionMotion(paging.page,cardsRef);
 useReadReveal(host.status,cardsRef);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;window.clearTimeout(retryTimer.current);};},[]);
 useEffect(()=>{if(page!==paging.page)setPage(paging.page);},[page,paging.page]);
 useEffect(()=>{
  const direction=activeDirection.current;if(!direction)return;
  const preferred=direction===1?next.current:previous.current,alternate=direction===1?previous.current:next.current;
  (preferred&&!preferred.disabled?preferred:alternate&&!alternate.disabled?alternate:head.current)?.focus({preventScroll:true});
  activeDirection.current=0;
 },[paging.page]);
 function reload(){return host.reload().catch(()=>{});}
 function open(row:BoardEntry,focus=false){
  if(opening.current||!entries.some(other=>other.id===row.id))return;
  opening.current=true;setOpeningError('');window.clearTimeout(retryTimer.current);
  const selector='[data-tas-board-catalog-open="'+row.id+'"]';
  if(focus)document.querySelector<HTMLElement>(selector)?.focus({preventScroll:true});
  try{
   if(host.openBoard(row,selector,maySaveLater=>{
    if(!alive.current)return;
    void reload();
    // A thumbnail already being saved may complete just after the editor closes.
    if(maySaveLater)retryTimer.current=window.setTimeout(()=>{if(alive.current)void reload();},900);
   }))return;
  }catch{/* The board engine cannot be opened in an expired session. */}
  finally{opening.current=false;}
  setOpeningError('Не удалось открыть доску. Попробуйте ещё раз.');
 }
 useEffect(()=>{
  if(!pendingOpen||create)return;
  setPendingOpen(null);open(pendingOpen,true);
 },[pendingOpen,create]);
 function createdBoard(row:BoardEntry){setCreated(row);setPendingOpen(row);setQuery('');setPage(1);setCreate(false);void reload();}
 function filter(search:string){setOpeningError('');setQuery(search);setPage(1);activeDirection.current=0;}
 function changePage(step:-1|1){const target=paging.page+step;if(target>=1&&target<=paging.pages){activeDirection.current=step;setOpeningError('');setPage(target);}}
 return <section className="tas-board-index" aria-label="Личные доски">
  <header className="tbc-header"><ChapterTitle icon="boards" tone="lesson" headingRef={head} tabIndex={-1}>Доски</ChapterTitle>
   <Button variant="primary" onClick={()=>{setOpeningError('');setCreate(true);}}>Создать доску</Button>
  </header>
  {!!entries.length&&<RouteSearch className="tbc-search" aria-label="Поиск доски" value={query} placeholder="Название доски" onChange={event=>filter(event.target.value)}/>}
  {host.status==='error'&&<div className="tbc-message" role="alert" data-tas-read-state="error">Не удалось загрузить список досок. <Button onClick={()=>void reload()}>Повторить</Button></div>}
  {host.status==='loading'&&!entries.length&&<LoadingState variant="cards">Загружаем доски…</LoadingState>}
  {openingError&&<p className="tbc-message" role="alert">{openingError}</p>}
  {host.status==='ready'&&!entries.length&&<p className="tbc-message">Здесь будут доски, которые вы создадите для себя.</p>}
  {!!entries.length&&!paging.total&&<p className="tbc-message" role="status">Таких досок нет.</p>}
  {!!paging.total&&<ul ref={cardsRef} className="tbc-grid" aria-busy={host.status==='loading'}>{paging.items.map(row=>
   <li className="tbc-card" key={row.id} data-tas-surface>
    <button className="tbc-open" type="button" data-tas-board-catalog-open={row.id} onClick={()=>open(row)} aria-label={'Открыть доску: '+row.title}>
     <BoardPreview key={row.updatedAt+'/'+row.hasPreview} row={row} read={host.readPreview}/>
     <span className="tbc-detail"><span className="tbc-title">{row.title}</span>
      <time dateTime={row.updatedAt}>Изменено {modifiedDate.format(new Date(row.updatedAt))}</time>
     </span>
    </button>
   </li>)}</ul>}
  {paging.pages>1&&<nav className="tbc-pager" aria-label="Страницы досок">
   <p role="status">{paging.start+1}–{Math.min(paging.start+paging.size,paging.total)} из {paging.total}</p>
   <IconButton icon="left" label="Назад" ref={previous} disabled={paging.page===1} onClick={()=>changePage(-1)}/>
   <span aria-label="Номер страницы">{paging.page} / {paging.pages}</span>
   <IconButton icon="right" label="Дальше" ref={next} disabled={paging.page===paging.pages} onClick={()=>changePage(1)}/>
  </nav>}
  {create&&<BoardCreate host={host} onCancel={mayHaveSaved=>{setCreate(false);if(mayHaveSaved)void reload();}} onCreated={createdBoard}/>}
 </section>;
}
export function TeacherBoardsRoute({host}:{host:TeacherBoardsHost}){
 if(!host.enabled||!host.scopeKey)return <section className="tas-board-index" aria-label="Личные доски">
  <ChapterTitle icon="boards" tone="lesson">Доски</ChapterTitle><p>Доски недоступны в этом кабинете.</p>
 </section>;
 return <ScopedBoards key={host.scopeKey} host={host}/>;
}
