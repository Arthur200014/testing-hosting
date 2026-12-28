import {LoadingState,useReadReveal} from '../../shared/ReadState';
import {FormHeading} from '../../shared/FormPresentation';
import {DataFill,DataStack,DataNumber} from '../../shared/data-motion';
import {IconButton} from '../../shared/Button';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useId,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {formatResultDate,homeworkLabels,kindLabels} from './model.js';
import type {HomeworkRow,HomeworkStatus,NumberMark,ResultKind,ResultRow} from './model.js';

export function Pager({page,total,size,onChange,label}:{page:number;total:number;size:number;onChange:(page:number)=>void;label:string}) {
 const last=Math.max(0,Math.ceil(total/size)-1);
 if(last===0)return null;
 return <nav className="tr-pager" aria-label={label}>
   <span role="status">{page*size+1}–{Math.min((page+1)*size,total)} из {total}</span>
   <div><IconButton icon="left" label="Предыдущая страница" type="button" disabled={page===0} onClick={()=>onChange(page-1)}/>
     <IconButton icon="right" label="Следующая страница" type="button" disabled={page===last} onClick={()=>onChange(page+1)}/></div>
 </nav>;
}

export function ResultSheet({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}) {
 const ref=useRef<HTMLDialogElement>(null), id=useId();
 useNativeDialog(ref);
 return <dialog ref={ref} className="tas-results-sheet" aria-labelledby={id} onCancel={e=>{e.preventDefault();onClose();}}>
  <header><FormHeading icon="report" title={title} id={id}/><IconButton icon="close" label="Закрыть" type="button" onClick={onClose}/></header>{children}
 </dialog>;
}

const statusOrder:readonly HomeworkStatus[]=['graded','review','submitted','overdue','waiting','unknown'];
export function HomeworkPanel({rows,pending,error,truncated,onOpen,canOpen,motionKey}:
 {rows:readonly HomeworkRow[];pending:boolean;error:boolean;truncated:boolean;onOpen?:(row:HomeworkRow)=>void;canOpen?:(row:HomeworkRow)=>boolean;motionKey?:string}) {
 const [filter,setFilter]=useState<HomeworkStatus|'all'>('all'),[page,setPage]=useState(0);
 const index=rows.reduce((map,value)=>map.set(value.status,(map.get(value.status)??0)+1),new Map<HomeworkStatus,number>());
 const submitted=rows.filter(x=>['graded','review','submitted'].includes(x.status)).length;
 const graded=rows.filter(x=>x.score!==null);
 const mean=graded.length?Math.round(graded.reduce((sum,x)=>sum+x.score!,0)/graded.length):null;
 const statuses=statusOrder.map(status=>({status,n:index.get(status)??0})).filter(x=>x.n>0);
 const filtered=rows.filter(x=>filter==='all'||x.status===filter);
 const tableRef=useRef<HTMLDivElement>(null);useReadReveal(!rows.length&&pending?'loading':!rows.length&&error?'error':'ready',tableRef,motionKey);
 const visiblePage=Math.min(page,Math.max(0,Math.ceil(filtered.length/8)-1));
 return <section className="tas-results-panel" data-tas-surface="" id="results-homework" aria-labelledby="results-homework-heading">
  <header className="tr-head"><h2 id="results-homework-heading" tabIndex={-1}>Домашние задания</h2></header>
  {truncated?<p className="tr-muted" role="status">Показаны до 100 последних заданий. Сводка учитывает только загруженные работы.</p>:null}
  {error?<p className="tr-muted" role="status">Часть данных по ДЗ недоступна.</p>:null}
  {statuses.length?<div className="tr-hw-summary">
    <div><p className="tr-figure"><strong><DataNumber value={submitted} motionKey={motionKey?motionKey+':submitted':undefined}/></strong><span> / {rows.length}</span></p><p>Сдано{mean===null?'':' · '+mean+'% по проверенным'}</p></div>
    <div><DataStack className="tr-hw-bar" motionKey={motionKey} revision={JSON.stringify(statuses)}>{statuses.map(({status,n})=><span key={status} data-status={status} style={{flexGrow:n}}/>)}</DataStack>
      <div role="group" aria-label="Статусы домашних заданий" className="tr-legend">{statuses.map(({status,n})=><button type="button" key={status} aria-pressed={filter===status} onClick={()=>{setFilter(v=>v===status?'all':status);setPage(0);}}><span data-status={status} aria-hidden="true"/>{homeworkLabels[status]} <strong>{n}</strong></button>)}</div>
    </div>
  </div>:null}
  {rows.length&&filter!=='all'?<div className="tr-head tr-hw-journal"><button type="button" onClick={()=>{setFilter('all');setPage(0);}}>Все задания</button></div>:null}
  {!filtered.length&&!rows.length&&pending?<LoadingState variant="list" rows={4}>Загружаем задания…</LoadingState>:!filtered.length?<div className="tr-empty"><p data-tas-read-state={pending?'loading':error&&!rows.length?'error':undefined}>{pending?'Загружаем задания…':error&&!rows.length?'Данные ДЗ недоступны.':filter==='all'?'Заданий за выбранный период нет.':'Нет заданий по выбранным условиям.'}</p>{!pending&&!error&&filter!=='all'&&<button type="button" onClick={()=>{setFilter('all');setPage(0);}}>Все статусы</button>}</div>:<div ref={tableRef} role="table" aria-label="Домашние задания" className="tas-results-hw-table">
    <div role="row" className="tr-hw-labels"><span role="columnheader">Задание</span><span role="columnheader">Статус</span><span role="columnheader">Результат</span></div>
    {filtered.slice(visiblePage*8,(visiblePage+1)*8).map(x=><div role="row" className="tr-hw-row" key={x.source+':'+x.id}>
      <div role="cell">
        {onOpen&&(canOpen?.(x)??true)?<button type="button" className="tr-link" onClick={()=>onOpen(x)}>{x.title} ↗</button>:<strong>{x.title}</strong>}
        <small>{formatResultDate(x.when)}{x.source==='imported'?' · внешняя работа':''}</small>
      </div>
      <span role="cell" className="tr-status" data-status={x.status}>{homeworkLabels[x.status]}</span>
      <span role="cell" className="tr-hw-score" data-ungraded={x.score===null}>{x.score===null?<span aria-label="Нет оценки">—</span>:x.score+'%'}</span>
    </div>)}
  </div>}
  <Pager page={visiblePage} size={8} total={filtered.length} onChange={setPage} label="Страницы домашних заданий"/>
 </section>;
}
export function NumberPanel({marks,onOpen,error,motionKey}:{motionKey?:string;marks:readonly NumberMark[];onOpen:(mark:NumberMark)=>void;error:boolean}) {
 const measured=marks.filter(x=>x.score!==null),unmeasured=marks.filter(x=>x.score===null);
 const row=(x:NumberMark)=><button type="button" className="tas-results-number" key={x.number} onClick={()=>onOpen(x)}
      aria-label={'Задание №'+x.number+(x.label?', '+x.label:'')+', '+(x.score===null?x.evidence.length?'не проверено':'нет оценки':x.score+'%, попыток: '+x.count)}>
      <span className="tr-num-label"><b>№ {x.number}</b>{x.label?<span>{x.label}</span>:null}</span>
      <span className="tas-results-number-track" data-missing={x.score===null} aria-hidden="true">{x.score===null?null:x.score===0?<em/>:<DataFill motionKey={motionKey?motionKey+':'+x.number:undefined} amount={x.score}/>}</span>
      <strong data-ungraded={x.score===null}>{x.score===null?<span aria-label={x.evidence.length?'Не проверено':'Нет результата'}>{x.evidence.length?'Не проверено':'—'}</span>:x.score+'%'}</strong>
    </button>;
 return <section className="tas-results-panel tas-results-numbers" data-tas-surface="" id="results-numbers" aria-labelledby="results-numbers-heading">
  <header className="tr-head"><div><h2 id="results-numbers-heading" tabIndex={-1}>Результаты по номерам</h2><p>Лучший оценённый тест, не оценка освоения темы</p></div>
  </header>
  {error?<p className="tr-muted" role="status">Часть результатов тестов недоступна.</p>:null}
  <p className="tr-num-summary"><strong>{measured.length} из {marks.length}</strong> номеров с результатом</p>
  <section aria-label="Номера с результатом">
    {measured.length?<><div className="tr-num-axis" aria-hidden="true"><span>Номер и тема</span><span className="tr-scale"><span>0%</span><span>50%</span><span>100%</span></span><span>Итог</span></div>
      <div className="tr-num-rows">{measured.map(row)}</div></>:<p className="tr-empty">Нет оценённых тестов за период.</p>}
  </section>
  {unmeasured.length?<details className="tas-results-number-ungraded">
    <summary>Без оценки · {unmeasured.length}</summary>
    <div className="tr-num-rows">{unmeasured.map(row)}</div>
  </details>:null}
 </section>;
}

export function Journal({rows,names,showMember=true,busy,partial,practiceStatus,practiceEnabled,practiceTruncated,onOpen}:
 {rows:readonly ResultRow[];names:ReadonlyMap<string,string>;showMember?:boolean;busy:boolean;partial:boolean;practiceStatus:'idle'|'loading'|'ready'|'error';practiceEnabled:boolean;practiceTruncated:boolean;onOpen:(row:ResultRow)=>void}) {
 const [kind,setKind]=useState<ResultKind|'all'>('all'),[page,setPage]=useState(0);
 const filtered=rows.filter(x=>kind==='all'||x.kind===kind);
 const historyRef=useRef<HTMLDivElement>(null);useReadReveal(!rows.length&&busy?'loading':!rows.length&&partial?'error':'ready',historyRef,kind);
 const currentPage=Math.min(page,Math.max(0,Math.ceil(filtered.length/10)-1));
 return <section className="tas-results-panel tas-results-history" data-tas-surface="" data-tas-tone="results" id="results-history" aria-labelledby="results-history-heading">
  <header className="tr-head"><div><h2 id="results-history-heading">История результатов</h2></div>
   <label>Тип записи<TasSelect value={kind} onChange={e=>{setKind(e.currentTarget.value as ResultKind|'all');setPage(0);}}>
    {Object.entries(kindLabels).filter(([id])=>id!=='practice'||practiceEnabled||practiceStatus==='loading'||practiceStatus==='error'||kind==='practice').map(([id,label])=><option key={id} value={id}>{label}</option>)}
   </TasSelect></label>
  </header>
  {kind==='practice'&&practiceTruncated?<p className="tr-muted">В источнике доступны 50 последних сессий с завершёнными раундами.</p>:null}
  {partial?<p className="tr-muted" role="status">Показаны только записи, которые удалось загрузить.</p>:null}
  {filtered.length?<div ref={historyRef} className="tas-results-history-rows">
   {filtered.slice(currentPage*10,(currentPage+1)*10).map(row=><article key={row.id} className="tas-results-history-row">
    <div><span className="tr-muted">{row.source}{row.taskNumber?' · № '+row.taskNumber:''}</span><h3><button type="button" className="tr-link" onClick={()=>onOpen(row)}>{row.title} ↗</button></h3>
     {showMember?<span>{names.get(row.membershipId)}</span>:null}</div>
    <span className="tr-muted">{formatResultDate(row.when)}{row.detail?<small>{row.detail}</small>:null}</span>
    <strong className="tr-score" data-ungraded={row.score==null}>{row.score==null?'Без оценки':row.score+'%'}</strong>
   </article>)}
  </div>:!rows.length&&busy?<LoadingState variant="list" rows={4}>Загружаем историю…</LoadingState>:<div className="tr-empty"><p data-tas-read-state={busy?'loading':partial?'error':undefined}>{busy?'Загружаем историю…':partial?'Данные истории недоступны.':kind==='all'?'Результатов за выбранный период нет.':'Нет результатов по выбранным условиям.'}</p>{!busy&&!partial&&kind!=='all'&&<button type="button" onClick={()=>{setKind('all');setPage(0);}}>Все записи</button>}</div>}
  <Pager page={currentPage} total={filtered.length} size={10} onChange={setPage} label="Страницы истории результатов"/>
 </section>;
}
