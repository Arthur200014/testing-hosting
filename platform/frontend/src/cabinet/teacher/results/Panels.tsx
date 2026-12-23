import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useId,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {formatResultDate,homeworkLabels,kindLabels} from './model.js';
import type {HomeworkRow,HomeworkStatus,NumberMark,ResultKind,ResultRow} from './model.js';

export function Pager({page,total,size,onChange,label}:{page:number;total:number;size:number;onChange:(page:number)=>void;label:string}) {
 const last=Math.max(0,Math.ceil(total/size)-1);
 if(last===0)return null;
 return <nav className="tas-results-pager" aria-label={label}>
   <span role="status">{page*size+1}–{Math.min((page+1)*size,total)} из {total}</span>
   <div><button className="tas-action-icon" type="button" disabled={page===0} aria-label="Предыдущая страница" title="Предыдущая страница" onClick={()=>onChange(page-1)}><ActionIcon name="left"/></button>
     <button className="tas-action-icon" type="button" disabled={page===last} aria-label="Следующая страница" title="Следующая страница" onClick={()=>onChange(page+1)}><ActionIcon name="right"/></button></div>
 </nav>;
}

export function ResultSheet({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}) {
 const ref=useRef<HTMLDialogElement>(null), id=useId();
 useEffect(()=>{
   const el=ref.current, returnTo=document.activeElement;
   if(!el)return;
   if(!el.open)el.showModal();
   return()=>{if(el.open)el.close();if(returnTo instanceof HTMLElement&&returnTo.isConnected)returnTo.focus();};
 },[]);
 return <dialog ref={ref} className="tas-results-sheet" aria-labelledby={id} onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h2 id={id}>{title}</h2><button className="tas-action-icon" type="button" aria-label="Закрыть" onClick={onClose} title="Закрыть"><ActionIcon name="close"/></button></header>{children}
 </dialog>;
}

const statusOrder:readonly HomeworkStatus[]=['graded','review','submitted','overdue','waiting','unknown'];
export function HomeworkPanel({rows,pending,error,truncated,onOpen,canOpen}:
 {rows:readonly HomeworkRow[];pending:boolean;error:boolean;truncated:boolean;onOpen?:(row:HomeworkRow)=>void;canOpen?:(row:HomeworkRow)=>boolean}) {
 const [filter,setFilter]=useState<HomeworkStatus|'all'>('all'),[page,setPage]=useState(0);
 const index=rows.reduce((map,value)=>map.set(value.status,(map.get(value.status)??0)+1),new Map<HomeworkStatus,number>());
 const statuses=statusOrder.map(status=>({status,n:index.get(status)??0})).filter(x=>x.n>0);
 const filtered=rows.filter(x=>filter==='all'||x.status===filter);
 const visiblePage=Math.min(page,Math.max(0,Math.ceil(filtered.length/8)-1));
 return <section className="tas-results-panel" data-tas-surface="" id="results-homework" aria-labelledby="results-homework-heading">
  <header className="tas-results-section-heading"><div><h2 id="results-homework-heading">Домашние задания</h2><p>Тема работы, статус и результат</p></div>
    {rows.length>0?<label>Статус<TasSelect value={filter} onChange={e=>{setFilter(e.currentTarget.value as HomeworkStatus|'all');setPage(0);}}>
      <option value="all">Все статусы</option>{statusOrder.map(status=><option key={status} value={status}>{homeworkLabels[status]}</option>)}
    </TasSelect></label>:null}
  </header>
  {truncated?<p className="tas-results-muted" role="status">Для встроенных ДЗ показано не более 100 последних назначений. Сводка рассчитана по загруженным работам.</p>:null}
  {error?<p className="tas-results-muted" role="status">Часть данных по ДЗ недоступна.</p>:null}
  {statuses.length?<div className="tas-results-hw-summary">
    <div className="tas-results-hw-bar" aria-hidden="true">{statuses.map(({status,n})=><span key={status} data-status={status} style={{flexGrow:n}}/>)}</div>
    <ul className="tas-results-legend">{statuses.map(({status,n})=><li key={status}><span data-status={status} aria-hidden="true"/>{homeworkLabels[status]} <strong>{n}</strong></li>)}</ul>
  </div>:null}
  {!filtered.length?<p className="tas-results-empty">{pending?'Загружаем задания…':error&&!rows.length?'Данные ДЗ недоступны.':'Нет заданий по выбранным условиям.'}</p>:<div role="table" aria-label="Домашние задания" className="tas-results-hw-table">
    <div role="row" className="tas-results-hw-labels"><span role="columnheader">Задание</span><span role="columnheader">Статус</span><span role="columnheader">Результат</span></div>
    {filtered.slice(visiblePage*8,(visiblePage+1)*8).map(x=><div role="row" className="tas-results-hw-row" key={x.source+':'+x.id}>
      <div role="cell">
        {onOpen&&(canOpen?.(x)??true)?<button type="button" className="tas-results-text-button" onClick={()=>onOpen(x)}>{x.title} ↗</button>:<strong>{x.title}</strong>}
        <small>{formatResultDate(x.when)}{x.source==='imported'?' · внешняя работа':''}</small>
      </div>
      <span role="cell" className="tas-results-status" data-status={x.status}>{homeworkLabels[x.status]}</span>
      <span role="cell" className="tas-results-hw-score" data-ungraded={x.score===null}>{x.score===null?<span aria-label="Нет оценки">—</span>:x.score+'%'}</span>
    </div>)}
  </div>}
  <Pager page={visiblePage} size={8} total={filtered.length} onChange={setPage} label="Страницы домашних заданий"/>
 </section>;
}
export function NumberPanel({marks,onOpen,error}:{marks:readonly NumberMark[];onOpen:(mark:NumberMark)=>void;error:boolean}) {
 const [filter,set]=useState<'all'|'graded'|'none'>('all');
 const has=marks.filter(x=>x.score!==null).length;
 const rows=marks.filter(x=>filter==='all'||(filter==='graded'?x.score!==null:x.score===null));
 return <section className="tas-results-panel tas-results-numbers" data-tas-surface="" id="results-numbers" aria-labelledby="results-numbers-heading">
  <header className="tas-results-section-heading"><div><h2 id="results-numbers-heading">Результаты по номерам</h2><p>Лучший оценённый тест по каждому номеру за выбранный период</p></div>
    {marks.length?<label>Показать<TasSelect value={filter} onChange={e=>{set(e.currentTarget.value as typeof filter);}}>
      <option value="all">Все номера</option><option value="graded">Есть результат</option><option value="none">Нет данных</option>
    </TasSelect></label>:null}
  </header>
  {error?<p className="tas-results-muted" role="status">Часть результатов тестов недоступна.</p>:null}
  {marks.length?<><p className="tas-results-number-summary"><strong>{has} из {marks.length}</strong> номеров в списке с результатом · 0% — оценённый тест, «—» — нет оценённого теста</p><div className="tas-results-number-axis" aria-hidden="true"><span>Номер и тема</span><span className="tas-results-scale"><span>0%</span><span>50%</span><span>100%</span></span><span>Итог</span></div></>:null}
  {rows.length?<div className="tas-results-number-rows">{rows.map(x=>
    <button type="button" className="tas-results-number" key={x.number} onClick={()=>onOpen(x)}
      aria-label={'Задание №'+x.number+(x.label?', '+x.label:'')+', '+(x.score===null?'нет оценки':x.score+'%, попыток: '+x.count)}>
      <span className="tas-results-number-label"><b>№ {x.number}</b>{x.label?<span>{x.label}</span>:null}</span>
      <span className="tas-results-number-track" data-missing={x.score===null} aria-hidden="true">{x.score===null?null:x.score===0?<em/>:<i style={{width:x.score+'%'}}/>}</span>
      <strong data-ungraded={x.score===null}>{x.score===null?<span aria-label="Нет результата">—</span>:x.score+'%'}</strong>
    </button>)}</div>:<p className="tas-results-empty">Нет номеров по выбранным условиям.</p>}

 </section>;
}
export function Journal({rows,names,busy,partial,practiceStatus,practiceEnabled,practiceTruncated,onOpen}:
 {rows:readonly ResultRow[];names:ReadonlyMap<string,string>;busy:boolean;partial:boolean;practiceStatus:'idle'|'loading'|'ready'|'error';practiceEnabled:boolean;practiceTruncated:boolean;onOpen:(row:ResultRow)=>void}) {
 const [kind,setKind]=useState<ResultKind|'all'>('all'),[page,setPage]=useState(0);
 const filtered=rows.filter(x=>kind==='all'||x.kind===kind);
 const currentPage=Math.min(page,Math.max(0,Math.ceil(filtered.length/10)-1));
 return <section className="tas-results-panel tas-results-history" data-tas-surface="" data-tas-tone="results" id="results-history" aria-labelledby="results-history-heading">
  <header className="tas-results-section-heading"><div><h2 id="results-history-heading">История результатов</h2><p>Тесты, пробники и завершённые раунды практики</p></div>
   <label>Тип записи<TasSelect value={kind} onChange={e=>{setKind(e.currentTarget.value as ResultKind|'all');setPage(0);}}>
    {Object.entries(kindLabels).filter(([id])=>id!=='practice'||practiceEnabled||practiceStatus==='loading'||practiceStatus==='error'||kind==='practice').map(([id,label])=><option key={id} value={id}>{label}</option>)}
   </TasSelect></label>
  </header>
  {kind==='practice'&&practiceTruncated?<p className="tas-results-muted">В источнике доступны 50 последних сессий с завершёнными раундами.</p>:null}
  {partial?<p className="tas-results-muted" role="status">Показаны только записи, которые удалось загрузить.</p>:null}
  {filtered.length?<div className="tas-results-history-rows">
   {filtered.slice(currentPage*10,(currentPage+1)*10).map(row=><article key={row.id} className="tas-results-history-row">
    <div><span className="tas-results-muted">{row.source}{row.taskNumber?' · № '+row.taskNumber:''}</span><h3><button type="button" className="tas-results-text-button" onClick={()=>onOpen(row)}>{row.title} ↗</button></h3>
     <span>{names.get(row.membershipId)}</span></div>
    <span className="tas-results-muted">{formatResultDate(row.when)}{row.detail?<small>{row.detail}</small>:null}</span>
    <strong className="tas-results-history-score" data-ungraded={row.score==null}>{row.score==null?'Без оценки':row.score+'%'}</strong>
   </article>)}
  </div>:<p className="tas-results-empty">{busy?'Загружаем историю…':partial?'Данные истории недоступны.':'Нет результатов по выбранным условиям.'}</p>}
  <Pager page={currentPage} total={filtered.length} size={10} onChange={setPage} label="Страницы истории результатов"/>
 </section>;
}
