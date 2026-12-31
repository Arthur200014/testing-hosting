import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState} from '../../shared/ReadState';
import {bankCode,bankStatus,bankSubmit,sameBankItems,type BankAssessment,type BankSubmit} from '../../shared/studio/bank-assessment';
import type {StudentStudioApi} from './student-studio-api';

type State={kind:'hidden'}|{kind:'known';value:BankAssessment}|{kind:'error';text:string};
export function StudentBankAssessment({api,assignmentId,registerExitGuard}:{api:StudentStudioApi;assignmentId:string;registerExitGuard:(guard:()=>boolean)=>()=>void}){
 const [state,setState]=useState<State>({kind:'hidden'}),[values,setValues]=useState<Record<string,string>>({}),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const running=useRef(false),request=useRef<AbortController|null>(null),operation=useRef<BankSubmit|null>(null),writeEpoch=useRef(0);
 useEffect(()=>registerExitGuard(()=>!running.current),[registerExitGuard]);
 useEffect(()=>{
  const ctrl=new AbortController();request.current=ctrl;let timer:ReturnType<typeof setTimeout>|undefined;
  function schedule(){timer=setTimeout(()=>{if(!ctrl.signal.aborted){if(document.hidden||running.current)schedule();else void load();}},30000);}
  async function load(){
   const epoch=writeEpoch.current;
   try{const assessment=await api.bankAssessment(assignmentId,ctrl.signal);if(!ctrl.signal.aborted){if(epoch!==writeEpoch.current||running.current){schedule();return;}setState({kind:'known',value:assessment});if(assessment.status==='assigned')schedule();else{operation.current=null;setUncertain(false);setConflict(false);setValues({});setReview(false);setError('');}}}
   catch(e){if(ctrl.signal.aborted)return;if(epoch!==writeEpoch.current||running.current){schedule();return;}if(bankStatus(e)===404||bankCode(e)==='lesson_already_submitted'){setState({kind:'hidden'});setValues({});setReview(false);operation.current=null;setUncertain(false);setConflict(false);
    // Only an explicit authorized pending response permits a low-frequency
    // read for live-class activation. Old/default-off/bare 404 stays silent.
    if(bankCode(e)==='bank_assessment_not_activated')schedule();
   }else setState({kind:'error',text:'Не удалось получить отдельную учебную проверку.'});}
  }
  void load();return()=>{ctrl.abort();clearTimeout(timer);if(request.current===ctrl)request.current=null;};
 },[api,assignmentId,refresh]);
 async function submit(){
  if(running.current||state.kind!=='known'||state.value.status!=='assigned'||conflict||!review||!request.current)return;
  let input:BankSubmit;try{input=operation.current??bankSubmit(state.value,values,crypto.randomUUID());}catch(e){setError(e instanceof Error?e.message:'Проверьте ответы.');return;}
  const ctrl=request.current;running.current=true;writeEpoch.current++;operation.current=input;setBusy(true);setError('');
  try{const next=await api.submitBankAssessment(assignmentId,input,ctrl.signal);if(next.status!=='submitted'||!sameBankItems(state.value,next))throw Error('Несовместимая квитанция.');
   if(!ctrl.signal.aborted){setState({kind:'known',value:next});operation.current=null;setValues({});setReview(false);setUncertain(false);setConflict(false);}}
  catch(e){if(!ctrl.signal.aborted){const status=bankStatus(e);if(status===404){setState({kind:'hidden'});setValues({});setReview(false);operation.current=null;setUncertain(false);}
   else if(status===409&&bankCode(e)==='bank_assessment_cancelled'){setState({kind:'hidden'});setValues({});setReview(false);operation.current=null;setUncertain(false);setConflict(false);setBusy(false);setRefresh(s=>s+1);}
   else if(status===409){setConflict(true);setUncertain(false);setError('Состояние проверки изменилось. Обновите результаты, не отправляя ответы заново.');}
   else if(typeof status!=='number'||status>=500){setUncertain(true);setError('Сдача не подтверждена сервером. Повторите с теми же ответами.');}
   else {operation.current=null;setUncertain(false);setReview(false);setError(status===400?'Проверьте длину и формат ответов.':'Сдача пока недоступна. Попробуйте позже.');}}}
  finally{running.current=false;if(!ctrl.signal.aborted)setBusy(false);}
 }
 function reload(){if(running.current)return;operation.current=null;setReview(false);setError('');setConflict(false);setUncertain(false);setState({kind:'hidden'});setRefresh(s=>s+1);}
 if(state.kind==='hidden')return null;
 if(state.kind==='error')return <section className="tas-studio-panel" aria-label="Учебная проверка из банка"><ErrorState>{state.text} <Button onClick={reload}>Обновить</Button></ErrorState></section>;
 if(state.value.status==='cancelled')return <section data-tas-surface className="tas-studio-panel" aria-label="Учебная проверка из банка" data-studio-bank-student><h2>Учебная проверка из банка</h2><p role="status">Преподаватель отозвал проверку. Отправка ответов недоступна. Остальные материалы урока доступны.</p></section>;
 const assessment=state.value,finished=assessment.status==='submitted',locked=busy||uncertain||conflict;
 return <section data-tas-surface className="tas-studio-panel" aria-label="Учебная проверка из банка" data-studio-bank-student>
  <h2>Учебная проверка из банка</h2><p>{assessment.scoreLabel}. Результат не заменяет сдачу урока.</p>
  <p>{finished?'Работа сдана. Изменить ответы нельзя.':'Ответьте на задания. Можно оставить пропуски; доступна одна окончательная сдача.'}</p>
  <ul className="tas-studio-rows">{assessment.items.map(item=><li key={item.itemId}>
   <strong>{item.position}. {item.prompt}</strong>
   {finished?item.result?<><p>Ваш ответ: {item.result.text||'не введён'}</p><p>{item.result.correct===true?'Совпадает с ответом банка':item.result.correct===false?'Не совпадает с ответом банка':item.result.text?'Требуется ручная проверка':'Не проверено'}</p>{item.result.accepted.length>0&&<p>Ответ банка: {item.result.accepted.join(' / ')}</p>}</>:<p>Обратная связь пока недоступна.</p>:
    <label>Ответ {item.position}{item.answerKind==='manual'?<textarea aria-label={'Ответ '+item.position} rows={4} maxLength={8000} disabled={locked} value={values[item.itemId]??''} onChange={e=>{setValues(v=>({...v,[item.itemId]:e.target.value}));setReview(false);}}/>:<input aria-label={'Ответ '+item.position} maxLength={1000} disabled={locked} value={values[item.itemId]??''} onChange={e=>{setValues(v=>({...v,[item.itemId]:e.target.value}));setReview(false);}}/>}</label>}
  </li>)}</ul>
  {error&&<ErrorState>{error}</ErrorState>}
  {!finished&&<><label className="tas-studio-check"><input type="checkbox" checked={review} disabled={locked} onChange={e=>setReview(e.target.checked)}/>Я готов отправить ответы окончательно, включая пропущенные задания</label><div className="tas-studio-actions"><Button variant="primary" disabled={busy||conflict||!review} onClick={()=>void submit()}>{uncertain?'Повторить отправку':'Сдать учебную проверку'}</Button>{conflict&&<Button disabled={busy} onClick={reload}>Обновить проверку</Button>}</div></>}
  {finished&&<Button disabled={busy} onClick={reload}>Обновить проверку</Button>}
 </section>;
}
