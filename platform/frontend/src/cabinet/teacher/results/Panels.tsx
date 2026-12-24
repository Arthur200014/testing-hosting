import {DataFill,DataStack} from '../../shared/data-motion';
import {IconButton} from '../../shared/Button';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useId,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {formatResultDate,homeworkLabels,kindLabels} from './model.js';
import type {HomeworkRow,HomeworkStatus,NumberMark,ResultKind,ResultRow} from './model.js';

export function Pager({page,total,size,onChange,label}:{page:number;total:number;size:number;onChange:(page:number)=>void;label:string}) {
 const last=Math.max(0,Math.ceil(total/size)-1);
 if(last===0)return null;
 return <nav className="tas-results-pager" aria-label={label}>
   <span role="status">{page*size+1}–{Math.min((page+1)*size,total)} из {total}</span>
   <div><IconButton icon="left" label="Предыдущая страница" type="button" disabled={page===0} onClick={()=>onChange(page-1)}/>
     <IconButton icon="right" label="Следующая страница" type="button" disabled={page===last} onClick={()=>onChange(page+1)}/></div>
 </nav>;
}

export function ResultSheet({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}) {
 const ref=useRef<HTMLDialogElement>(null), id=useId();
 useNativeDialog(ref);
 return <dialog ref={ref} className="tas-results-sheet" aria-labelledby={id} onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h2 id={id}>{title}</h2><IconButton icon="close" label="Закрыть" type="button" onClick={onClose}/></header>{children}
 </dialog>;
}

const statusOrder:readonly HomeworkStatus[]=['graded','review','submitted','overdue','waiting','unknown'];
export function HomeworkPanel({rows,pending,error,truncated,onOpen,canOpen,motionKey}:
 {rows:readonly HomeworkRow[];pending:boolean;error:boolean;truncated:boolean;onOpen?:(row:HomeworkRow)=>void;canOpen?:(row:HomeworkRow)=>boolean;motionKey?:string}) {
 const [filter,setFilter]=useState<HomeworkStatus|'all'>('all'),[page,setPage]=useState(0);
 const index=rows.reduce((map,value)=>map.set(value.status,(map.get(value.status)??0)+1),new Map<HomeworkStatus,number>());
 const statuses=statusOrder.map(status=>({status,n:index.get(status)??0})).filter(x=>x.n>0);
 const filtered=rows.filter(x=>filter==='all'||x.status===filter);
 const visiblePage=Math.min(page,Math.max(0,Math.ceil(filtered.length/8)-1));
 return <section className="tas-results-panel" data-tas-surface="" id="results-homework" aria-labelledby="results-homework-heading">
  <header className="tas-results-section-heading"><div><h2 id="results-homework-heading" tabIndex={-1}>Домашние задания</h2></div>
    {rows.length>0?<label>Статус<TasSelect value={filter} onChange={e=>{setFilter(e.currentTarget.value as HomeworkStatus|'all');setPage(0);}}>
      <option value="all">Все статусы</option>{statusOrder.map(status=><option key={status} value={status}>{homeworkLabels[status]}</option>)}
    </TasSelect></label>:null}
  </header>
  {truncated?<p className="tas-results-muted" role="status">Показаны до 100 последних заданий. Сводка учитывает только загруженные работы.</p>:null}
  {error?<p className="tas-results-muted" role="status">Часть данных по ДЗ недоступна.</p>:null}
  {statuses.length?<div className="tas-results-hw-summary">
    <DataStack className="tas-results-hw-bar" motionKey={motionKey} revision={JSON.stringify(statuses)}>{statuses.map(({status,n})=><span key={status} data-status={status} style={{flexGrow:n}}/>)}</DataStack>
    <ul className="tas-results-legend">{statuses.map(({status,n})=><li key={status}><span data-status={status} aria-hidden="true"/>{homeworkLabels[status]} <strong>{n}</strong></li>)}</ul>
  </div>:null}
  {!filtered.length?<div className="tas-results-empty"><p data-tas-read-state={pending?'loading':error&&!rows.length?'error':undefined}>{pending?'Загружаем задания…':error&&!rows.length?'Данные ДЗ недоступны.':filter==='all'?'Заданий за выбранный период нет.':'Нет заданий по выбранным условиям.'}</p>{!pending&&!error&&filter!=='all'&&<button type="button" onClick={()=>{setFilter('all');setPage(0);}}>Все статусы</button>}</div>:<div role="table" aria-label="Домашние задания" className="tas-results-hw-table">
    <div role="row" className="tas-results-hw-labels"><span role="columnheader">Задание</span><span role="columnheader">Статус</span><span role="columnheader">Результат</span></div>
    {filtered.slice(visiblePage*8,(visiblePage+1)*8).map(x=><div role="row" className="tas-results-hw-row" key={x.source+':'+x.id}>
      <div role="cell">
        {onOpen&&(canOpen?.(x)??true)?<button type="button" className="tas-results-text-button" onClick={()=>onOpen(x)}>{x.title}<ActionIcon name="open"/></button>:<strong>{x.title}</strong>}
        <small>{formatResultDate(x.when)}{x.source==='imported'?' · внешняя работа':''}</small>
      </div>
      <span role="cell" className="tas-results-status" data-status={x.status}>{homeworkLabels[x.status]}</span>
      <span role="cell" className="tas-results-hw-score" data-ungraded={x.score===null}>{x.score===null?<span aria-label="Нет оценки">—</span>:x.score+'%'}</span>
    </div>)}
  </div>}
  <Pager page={visiblePage} size={8} total={filtered.length} onChange={setPage} label="Страницы домашних заданий"/>
 </section>;
}
export function NumberPanel({marks,onOpen,error,motionKey}:{motionKey?:string;marks:readonly NumberMark[];onOpen:(mark:NumberMark)=>void;error:boolean}) {
 const [filter,set]=useState<'all'|'graded'|'none'>('all'),[page,setPage]=useState(0);
 const has=marks.filter(x=>x.score!==null).length;
 const rows=marks.filter(x=>filter==='all'||(filter==='graded'?x.score!==null:x.score===null));
 const numberPage=Math.min(page,Math.max(0,Math.ceil(rows.length/8)-1));
 return <section className="tas-results-panel tas-results-numbers" data-tas-surface="" id="results-numbers" aria-labelledby="results-numbers-heading">
  <header className="tas-results-section-heading"><div><h2 id="results-numbers-heading" tabIndex={-1}>Результаты по номерам</h2><p>Лучший результат за период</p></div>
    {marks.length?<label>Показать<TasSelect value={filter} onChange={e=>{set(e.currentTarget.value as typeof filter);setPage(0);}}>
      <option value="all">Все номера</option><option value="graded">Есть результат</option><option value="none">Нет данных</option>
    </TasSelect></label>:null}
  </header>
  {error?<p className="tas-results-muted" role="status">Часть результатов тестов недоступна.</p>:null}
  {marks.length?<><p className="tas-results-number-summary"><strong>{has} из {marks.length}</strong> с результатом</p><div className="tas-results-number-axis" aria-hidden="true"><span>Номер и тема</span><span className="tas-results-scale"><span>0%</span><span>50%</span><span>100%</span></span><span>Итог</span></div></>:null}
  {rows.length?<div className="tas-results-number-rows">{rows.slice(numberPage*8,(numberPage+1)*8).map(x=>
    <button type="button" className="tas-results-number" key={x.number} onClick={()=>onOpen(x)}
      aria-label={'Задание №'+x.number+(x.label?', '+x.label:'')+', '+(x.score===null?'нет оценки':x.score+'%, попыток: '+x.count)}>
      <span className="tas-results-number-label"><b>№ {x.number}</b>{x.label?<span>{x.label}</span>:null}</span>
      <span className="tas-results-number-track" data-missing={x.score===null} aria-hidden="true">{x.score===null?null:x.score===0?<em/>:<DataFill motionKey={motionKey?motionKey+':'+x.number:undefined} amount={x.score}/>}</span>
      <strong data-ungraded={x.score===null}>{x.score===null?<span aria-label="Нет результата">—</span>:x.score+'%'}</strong>
    </button>)}</div>:<div className="tas-results-empty"><p>Нет номеров по выбранным условиям.</p>{filter!=='all'&&<button type="button" onClick={()=>{set('all');setPage(0);}}>Все номера</button>}</div>}

  <Pager page={numberPage} total={rows.length} size={8} onChange={setPage} label="Страницы номеров заданий"/>
 </section>;
}
export function Journal({rows,names,learnerSelected=false,busy,partial,practiceStatus,practiceEnabled,practiceTruncated,onOpen}:
 {rows:readonly ResultRow[];names:ReadonlyMap<string,string>;learnerSelected?:boolean;busy:boolean;partial:boolean;practiceStatus:'idle'|'loading'|'ready'|'error';practiceEnabled:boolean;practiceTruncated:boolean;onOpen:(row:ResultRow)=>void}) {
 const [kind,setKind]=useState<ResultKind|'all'>('all'),[page,setPage]=useState(0);
 const filtered=rows.filter(x=>kind==='all'||x.kind===kind);
 const currentPage=Math.min(page,Math.max(0,Math.ceil(filtered.length/10)-1));
 return <section className="tas-results-panel tas-results-history" data-tas-surface="" id="results-history" aria-labelledby="results-history-heading">
  <header className="tas-results-section-heading"><div><h2 id="results-history-heading">История результатов</h2></div>
   <label>Тип записи<TasSelect value={kind} onChange={e=>{setKind(e.currentTarget.value as ResultKind|'all');setPage(0);}}>
    {Object.entries(kindLabels).filter(([id])=>id!=='practice'||practiceEnabled||practiceStatus==='loading'||practiceStatus==='error'||kind==='practice').map(([id,label])=><option key={id} value={id}>{label}</option>)}
   </TasSelect></label>
  </header>
  {kind==='practice'&&practiceTruncated?<p className="tas-results-muted">В источнике доступны 50 последних сессий с завершёнными раундами.</p>:null}
  {partial?<p className="tas-results-muted" role="status">Показаны только записи, которые удалось загрузить.</p>:null}
  {filtered.length?<div className="tas-results-history-rows">
   {filtered.slice(currentPage*10,(currentPage+1)*10).map(row=><article key={row.id} className="tas-results-history-row">
    <div><h3><button type="button" className="tas-results-text-button" onClick={()=>onOpen(row)}>{row.title}<ActionIcon name="open"/></button></h3>
     {!learnerSelected?<span>{names.get(row.membershipId)}</span>:null}</div>
    <span className="tas-results-muted">{formatResultDate(row.when)}<small>{row.source}{row.taskNumber?' · № '+row.taskNumber:''}</small></span>
    <strong className="tas-results-history-score" data-ungraded={row.score==null}>{row.score==null?'Без оценки':row.score+'%'}</strong>
   </article>)}
  </div>:<div className="tas-results-empty"><p data-tas-read-state={busy?'loading':partial?'error':undefined}>{busy?'Загружаем историю…':partial?'Данные истории недоступны.':kind==='all'?'Результатов за выбранный период нет.':'Нет результатов по выбранным условиям.'}</p>{!busy&&!partial&&kind!=='all'&&<button type="button" onClick={()=>{setKind('all');setPage(0);}}>Все записи</button>}</div>}
  <Pager page={currentPage} total={filtered.length} size={10} onChange={setPage} label="Страницы истории результатов"/>
 </section>;
}
