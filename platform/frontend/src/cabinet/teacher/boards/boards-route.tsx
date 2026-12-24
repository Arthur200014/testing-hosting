import {ChapterTitle} from '../../shared/ChapterTitle';
import {RouteSearch} from '../route-search';
import {ActionIcon} from '../../action-icon';
import {useEffect,useRef,useState} from 'react';
import {boardKey,boardPage,getBoardEntries,type BoardEntry,type ClassKind,type TeacherBoardCatalogData} from './boards-model';
import './boards.css';

export type TeacherBoardsHost=Readonly<{
  /** Real authenticated workspace/teacher scope; do not activate loading outside it. */
  scopeKey:string;
  /** Only the existing hosted board engine's enabled gate may admit the catalog. */
  enabled:boolean;
  status:'loading'|'ready'|'error';
  /** Current teacher controller's scoped 'classes' and 'groups' snapshots. */
  data:TeacherBoardCatalogData|null;
  retry:()=>void;
  openClasses:()=>void;
  /** Wire the same existing lessonBoard.openClass; it retains permit, hash,
      board editor, unsaved confirmation and focus return ownership. */
  openClassBoard:(id:string,kind:ClassKind,returnLabel:string,sourceSelector:string)=>boolean;
}>;

function BoardGlyph(){
  return <svg viewBox="0 0 42 38" width="38" height="34" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="36" height="26" rx="4"/><path d="M15 35h12m-6-6v6M9 21l8-8 7 7m3-4h7m-7-5h7"/>
  </svg>;
}
function participants(count:number){
  const n=Math.max(0,count);
  const label=new Intl.PluralRules('ru').select(n);
  return n+' '+(label==='one'?'участник':label==='few'?'участника':'участников');
}

function ScopedBoards({host}:{host:TeacherBoardsHost}){
  const [query,setQuery]=useState(''),[page,setPage]=useState(1);
  const [openingError,setOpeningError]=useState('');
  const head=useRef<HTMLHeadingElement>(null),previous=useRef<HTMLButtonElement>(null),next=useRef<HTMLButtonElement>(null);
  const activeDirection=useRef<-1|0|1>(0),opening=useRef(false);
  const entries=getBoardEntries(host.data);
  const paging=boardPage(entries,query,page);
  useEffect(()=>{
    if(page!==paging.page)setPage(paging.page);
  },[page,paging.page]);
  useEffect(()=>{
    const direction=activeDirection.current;
    if(!direction)return;
    const preferred=direction===1?next.current:previous.current;
    const alternate=direction===1?previous.current:next.current;
    (preferred&&!preferred.disabled?preferred:alternate&&!alternate.disabled?alternate:head.current)?.focus({preventScroll:true});
    activeDirection.current=0;
  },[paging.page]);
  function filter(search:string){
    setOpeningError('');setQuery(search);setPage(1);activeDirection.current=0;
  }
  function changePage(step:-1|1){
    const target=paging.page+step;
    if(target<1||target>paging.pages)return;
    activeDirection.current=step;setOpeningError('');setPage(target);
  }
  function open(row:BoardEntry){
    if(opening.current||!host.enabled||host.status!=='ready'||
      !entries.some(other=>boardKey(other)===boardKey(row)))return;
    if(typeof host.openClassBoard!=='function')return;
    opening.current=true;setOpeningError('');
    try{
      const selector='[data-tas-board-catalog-open="'+boardKey(row)+'"]';
      if(!host.openClassBoard(row.classId,row.kind,'Назад к доскам',selector))
        setOpeningError('Не удалось открыть доску. Проверьте доступ к классу и попробуйте ещё раз.');
    }catch{setOpeningError('Не удалось открыть доску. Попробуйте ещё раз.');}
    finally{opening.current=false;}
  }
  return <section className="tas-board-index" aria-label="Доски классов">
    <header className="tbc-header"><div><ChapterTitle icon="boards" tone="lesson" headingRef={head} tabIndex={-1}>Доски</ChapterTitle></div>
      <button onClick={host.openClasses}>Мои классы</button>
    </header>
    {(host.status==='ready'||host.data)&&entries.length>0&&<RouteSearch className="tbc-search" aria-label="Поиск" value={query} placeholder="Название класса" onChange={event=>filter(event.target.value)}/>}
    {host.status==='error'&&<div className="tbc-message" role="alert" data-tas-read-state="error">Не удалось загрузить список досок. <button onClick={host.retry}>Повторить загрузку</button></div>}
    {host.status==='loading'&&<p className="tbc-message" role="status" data-tas-read-state="loading">Загружаем доски…</p>}
    {openingError&&<p className="tbc-message" role="alert">{openingError}</p>}
    {host.status==='ready'&&host.data&&!entries.length&&<div className="tbc-message"><p>Доска появится после создания класса.</p><button onClick={host.openClasses}>Мои классы</button></div>}
    {host.status==='ready'&&host.data&&Boolean(entries.length)&&!paging.total&&<p className="tbc-message" role="status">Доски по этим условиям не найдены.</p>}
    {paging.total>0&&<><ul className="tbc-grid" aria-busy={host.status==='loading'}>{paging.items.map(row=>
      <li key={boardKey(row)} className="tbc-card" data-tas-surface>
        <div className="tbc-label"><BoardGlyph/><span>{row.kind==='group'?'Группа':'Индивидуально'}</span></div>
        <div className="tbc-detail"><h2>{row.title}</h2>{row.kind==='group'?<p>{participants(row.count??0)}</p>:row.studentName&&row.studentName!==row.title?<p>{row.studentName}</p>:null}</div>
        <button className="tbc-primary" data-tas-board-catalog-open={boardKey(row)} disabled={host.status!=='ready'}
          onClick={()=>open(row)} aria-label={'Открыть доску: '+row.title}>Открыть доску</button>
      </li>)}</ul>
      {paging.pages>1&&<nav className="tbc-pager" aria-label="Страницы досок">
        <p role="status">{paging.start+1}–{Math.min(paging.start+paging.size,paging.total)} из {paging.total}</p>
        <button className="tas-action-icon" aria-label="Назад" title="Назад" ref={previous} disabled={paging.page===1} onClick={()=>changePage(-1)}><ActionIcon name="left"/></button>
        <span aria-label="Номер страницы">{paging.page} / {paging.pages}</span>
        <button className="tas-action-icon" aria-label="Дальше" title="Дальше" ref={next} disabled={paging.page===paging.pages} onClick={()=>changePage(1)}><ActionIcon name="right"/></button>
      </nav>}</>}
  </section>;
}

export function TeacherBoardsRoute({host}:{host:TeacherBoardsHost}){
  if(!host.enabled||!host.scopeKey)return <section className="tas-board-index" aria-label="Доски классов">
    <header className="tbc-header"><div><ChapterTitle icon="boards" tone="lesson">Доски</ChapterTitle><p>Доски недоступны в этом кабинете.</p></div></header>
  </section>;
  return <ScopedBoards key={host.scopeKey} host={host}/>;
}
