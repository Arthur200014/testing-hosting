import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import type {TeacherCabinetController} from '../mount-controller';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {StudioHistoryApi,StudioHistoryDetail as Detail,StudioHistoryRow} from './studio-history-api';
import {StudioBankAssessment} from './StudioBankAssessment';
import {FormativeGameSummary} from './StudioGameSummary';
type Read<T>={status:'loading'}|{status:'error';message:string}|{status:'ready';value:T};
export function StudioHistoryDetail({host,api,row,pupilName,onBack,shared,when,formatStatus}:{host:TeacherCabinetController;api:StudioHistoryApi;row:StudioHistoryRow;pupilName:string;onBack:()=>void;shared:StudioAuthorBridge;when:(value:string)=>string;formatStatus:(row:StudioHistoryRow)=>string}){
 const [state,setState]=useState<Read<Detail>>({status:'loading'}),[retry,setRetry]=useState(0);
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus({preventScroll:true});},[]);
 useEffect(()=>{
  const controller=new AbortController();
  setState({status:'loading'});
  void api.detail(row,controller.signal).then(value=>{if(!controller.signal.aborted)setState({status:'ready',value});},
   error=>{if(!controller.signal.aborted)setState({status:'error',message:((error as {status?:number})?.status===404?'Класс, назначение или версия больше недоступны.':shared.studioError(error,'Не удалось загрузить подробности назначения.'))});});
  return()=>controller.abort();
 },[api,row,retry]);
 return <section className="tas-studio-panel" aria-label="Подробности назначения">
  <header className="tas-studio-actions"><h3 tabIndex={-1} ref={heading}>Подробности назначения</h3><shared.BackButton label="К списку назначений" onBack={onBack}/></header>
  {state.status==='loading'&&<LoadingState variant="list" rows={3}>Загружаем результат и сохранённую версию…</LoadingState>}
  {state.status==='error'&&<ErrorState>{state.message} <Button onClick={()=>setRetry(n=>n+1)}>Повторить</Button></ErrorState>}
  {state.status==='ready'&&<>
   <div><h3>{state.value.row.title}</h3><p>{pupilName} · Версия {state.value.row.version}</p></div>
   <div className="tas-studio-block">
    <strong>{formatStatus(state.value.row)}</strong>
    <p>Назначено {when(state.value.row.createdAt)}{state.value.row.submittedAt&&' · Сдано '+when(state.value.row.submittedAt)}</p>
    <p>Показана та версия, которую получил ученик. Редактирование черновика не меняет этот результат.</p>
   </div>
   {state.value.questions.length>0?<><h3>Ответы ученика</h3><ul className="tas-studio-rows">{state.value.questions.map((q,i)=><li key={q.id}>
    <strong>{i+1}. {q.prompt}</strong><p>{q.answer===null?'Ответ не введён':'Ответ: '+String(q.answer).replace('.',',')}</p>
   </li>)}</ul></>:<p>В этом уроке нет числовых вопросов.</p>}
   {state.value.nativeGames?.length?<FormativeGameSummary games={state.value.nativeGames} when={when}/>:null}
   <StudioBankAssessment shared={shared} host={host} row={state.value.row}/>
  </>}
 </section>;
}

