import {LoadingState,useReadReveal} from '../../shared/ReadState';
import {useEffect,useRef,useState} from 'react';
import type {HistoryMockTasksPage,TasReadClient} from '../../../../../contracts/teacher-read.generated';
import type {ResultRow} from './model.js';
import {Pager} from './Panels.js';

export type MockTasksReader=Pick<TasReadClient,'getPupilHistoryMockTasks'>;
function taskLabel(answered:boolean,correct:boolean){
 return !answered?'Без ответа':correct?'Верно':'С ошибкой';
}
export function MockTasks({reader,row,programId}:{reader:MockTasksReader;row:ResultRow;programId:string}){
 const [active,setActive]=useState(false),[page,setPage]=useState(0),[attempt,setAttempt]=useState(0);
 const [loaded,setLoaded]=useState<{page:number;value?:HistoryMockTasksPage;failed?:boolean}|null>(null);
 const member=row.membershipId,mockId=row.mockId,mockDate=row.when;
 const valid=row.kind==='mock'&&!!mockId&&mockId.length<=200&&/^\d{4}-\d{2}-\d{2}$/.test(mockDate)
  &&Number.isFinite(Date.parse(mockDate))&&new Date(mockDate).toISOString().slice(0,10)===mockDate;
 useEffect(()=>{
   if(!active||!valid||!mockId||!programId)return;
   const controller=new AbortController();
   setLoaded(null);
   Promise.resolve().then(()=>reader.getPupilHistoryMockTasks(member,{page,results:true,mockId,mockDate},controller.signal))
    .then(value=>{if(!controller.signal.aborted)setLoaded({page,value});},()=>{if(!controller.signal.aborted)setLoaded({page,failed:true});});
   return()=>controller.abort();
 },[reader,page,attempt,active,valid,mockId,mockDate,member,programId]);
 const value=loaded?.page===page?loaded.value:undefined;
 const typed=!!value&&value.items.every(x=>x.membershipId===member&&x.programId===programId&&
   x.details.mockId===mockId&&x.date.slice(0,10)===mockDate);
 const failed=(loaded?.page===page&&loaded.failed)||!!value&&!typed;
 const taskRef=useRef<HTMLUListElement>(null);useReadReveal(!active?'idle':failed?'error':value?'ready':'loading',taskRef,member+':'+mockId+':'+page);
 if(!valid||!programId)return null;
 if(!active)return <button type="button" onClick={()=>setActive(true)}>Показать задания пробника</button>;
 return <section aria-label="Задания пробника">
   <h3>Задания пробника</h3>
   {failed?<><p role="alert" data-tas-read-state="error">Не удалось загрузить задания этого пробника.</p><button type="button" onClick={()=>setAttempt(n=>n+1)}>Повторить</button></>
   :!value?<LoadingState variant="list" rows={3}>Загружаем задания…</LoadingState>
   :typed&&value.items.length?<><ul ref={taskRef} className="tr-evidence">{value.items.map(x=><li key={x.id}><span>
     № {x.details.taskNumber} · {x.title||'Без названия'}
     <small className="tr-muted"> · {taskLabel(x.details.answered,x.details.isCorrect)}</small>
    </span><strong>{x.details.earnedPoints===null||x.details.maxPoints===null?<span aria-label="Баллы не указаны">—</span>
      :x.details.earnedPoints+' / '+x.details.maxPoints+' б.'}</strong></li>)}</ul>
    <Pager page={value.page} total={value.total} size={value.pageSize} onChange={setPage} label="Страницы заданий пробника"/></>
   :<p>Для этого пробника задания не сохранены.</p>}
 </section>;
}
