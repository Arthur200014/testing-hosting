import {useEffect,useMemo,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import type {BankAssessment,BankPin,TeacherBankItem,BankCancelReason,BankCancellation} from '../../shared/studio/bank-assessment';
import type {TeacherCabinetController} from '../mount-controller';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {StudioHistoryRow} from './studio-history-api';
import {StudioReviewedKnowledge} from './StudioReviewedKnowledge';

type Pin=BankPin&{sha256:string;prompt:string;label:string};
type State={kind:'hidden'}|{kind:'loading'}|{kind:'choose';pins:Pin[]}|{kind:'assessment';value:BankAssessment<TeacherBankItem>}|{kind:'error';message:string};
const label=(code:unknown)=>code==='bank_task_already_protected'?'Одна из задач уже защищена другой проверкой этого ученика.':code==='bank_assessment_conflict'?'Для назначения уже настроена другая проверка. Обновите состояние.':code==='lesson_already_submitted'?'Ученик уже сдал урок; активировать проверку нельзя.':code==='reviewed_bank_pins_required'||code==='pinned_bank_unavailable'?'Проверенные редакции банка недоступны. Проверьте опубликованную версию.':'Не удалось подтвердить активацию. Повторите с тем же выбором или обновите состояние.';
export function StudioBankAssessment({host,row,shared}:{host:TeacherCabinetController;row:StudioHistoryRow;shared:StudioAuthorBridge}){
 const {createPracticeApi,createStudioPlanApi,bankCode,bankStatus,readBankAssessment,cancelBankAssessment,bankCancelLabels,validBankPins}=shared;
 const [state,setState]=useState<State>({kind:'loading'}),[selected,setSelected]=useState<string[]>([]),[reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0),[knowledgeBusy,setKnowledgeBusy]=useState(false),[cancel,setCancel]=useState<BankCancelReason|''>('');
 const plan=useMemo(()=>createStudioPlanApi(host.authorizedRequest),[host]),practice=useMemo(()=>createPracticeApi({request:host.authorizedRequest,readAsset:host.readPracticeAsset}),[host]);
 const active=useRef<AbortController|null>(null),running=useRef(false),pending=useRef<BankPin[]|null>(null),cancellation=useRef<BankCancellation|null>(null);
 const endpoint='studio/assignments/'+row.id+'/bank-assessment';
 useEffect(()=>{
  const ctrl=new AbortController();active.current=ctrl;setState({kind:'loading'});setSelected([]);setReviewed(false);setMessage('');setUncertain(false);pending.current=null;cancellation.current=null;setCancel('');
  async function load(){
   try{const assessment=readBankAssessment(await host.authorizedRequest(endpoint,{signal:ctrl.signal}),row.id,'teacher');if(!ctrl.signal.aborted)setState({kind:'assessment',value:assessment});return;}
   catch(e){if(ctrl.signal.aborted)return;if(bankStatus(e)===404&&bankCode(e)!=='bank_assessment_not_activated'||bankCode(e)==='lesson_already_submitted'){setState({kind:'hidden'});return;}
    if(bankCode(e)!=='bank_assessment_not_activated'){setState({kind:'error',message:'Не удалось загрузить учебную проверку.'});return;}}
   if(row.status==='submitted'){setState({kind:'hidden'});return;}
   try{
    const receipt=await plan.receipt(row.studioLessonId,'versions',row.version,ctrl.signal);if(ctrl.signal.aborted)return;
    if(!receipt){setState({kind:'hidden'});return;}
    const unique=new Map<string,typeof receipt.sourcePins[number]>();for(const p of receipt.sourcePins)if(p.kind==='practice-task'&&p.grading==='native-practice'&&p.revision!==null&&!unique.has(p.sourceId))unique.set(p.sourceId,p);
    if(!unique.size){setState({kind:'hidden'});return;}
    const pins:Pin[]=[];
    for(const p of unique.values()){
     const task=await practice.task({id:p.sourceId,revision:p.revision!},ctrl.signal);
     if(task.subject!=='Математика'||task.stimulusId||task.exam==='ОГЭ'&&task.number<=5||!['exact','manual'].includes(task.answerKind)||task.statement.some(b=>b.type!=='text'))continue;
     const prompt=task.statement.map(b=>b.type==='text'?b.text:'').join('\n');if(!prompt.trim()||prompt.length>8000)continue;
     pins.push({taskId:task.id,revision:task.revision,sha256:p.sha256,prompt,label:`№ ${task.number} · ${task.topic} · версия ${task.revision}`});
    }
    if(!ctrl.signal.aborted)setState(pins.length?{kind:'choose',pins}:{kind:'hidden'});
   }catch(e){if(!ctrl.signal.aborted)setState(bankStatus(e)===404?{kind:'hidden'}:{kind:'error',message:'Не удалось сверить опубликованные источники.'});}
  }
  void load();return()=>{ctrl.abort();if(active.current===ctrl)active.current=null;};
 },[host,row.id,row.studioLessonId,row.version,row.status,endpoint,plan,practice,refresh]);
 async function activate(){
  if(running.current||state.kind!=='choose'||!reviewed||!active.current)return;
  const chosen=state.pins.filter(p=>selected.includes(p.taskId)),pins=pending.current??chosen.map(({taskId,revision})=>({taskId,revision}));if(!validBankPins(pins))return;
  const ctrl=active.current;running.current=true;pending.current=pins;setBusy(true);setMessage('');
  try{const response=readBankAssessment(await host.authorizedRequest(endpoint,{method:'PUT',body:{reviewed:true,pins},signal:ctrl.signal}),row.id,'teacher');
   if(response.items.length!==pins.length||response.items.some((p,i)=>p.taskId!==pins[i]!.taskId||p.taskRevision!==pins[i]!.revision||p.statementSha256!==chosen[i]?.sha256||p.prompt!==chosen[i]?.prompt))throw Error('Несовместимая квитанция.');
   if(!ctrl.signal.aborted){setState({kind:'assessment',value:response});pending.current=null;setUncertain(false);}}
  catch(e){if(!ctrl.signal.aborted){const status=bankStatus(e);setUncertain(typeof status!=='number'||status>=500);setMessage(label(bankCode(e)));if(typeof status==='number'&&status<500)pending.current=null;}}
  finally{running.current=false;if(!ctrl.signal.aborted)setBusy(false);}
 }
 async function withdraw(){
  if(running.current||state.kind!=='assessment'||state.value.status!=='assigned'||state.value.canCancel!==true||!cancel||!active.current)return;
  const ctrl=active.current,input=cancellation.current??{operationId:crypto.randomUUID(),reason:cancel};cancellation.current=input;running.current=true;setBusy(true);setMessage('');
  try{const value=await cancelBankAssessment(host.authorizedRequest,row.id,input,ctrl.signal);if(!ctrl.signal.aborted){setState({kind:'assessment',value});setUncertain(false);cancellation.current=null;}}
  catch(e){if(!ctrl.signal.aborted){const status=bankStatus(e);if(status===404||status===409){setBusy(false);setRefresh(n=>n+1);}else{const unknown=typeof status!=='number'||status>=500;setUncertain(unknown);if(!unknown)cancellation.current=null;setMessage('Отзыв не подтверждён сервером. Повторите отправку или обновите состояние.');}}}
  finally{running.current=false;if(!ctrl.signal.aborted)setBusy(false);}
 }
 if(state.kind==='hidden'||state.kind==='loading')return null;
 if(state.kind==='error')return <section className="tas-studio-panel" aria-label="Учебная проверка из банка"><ErrorState>{state.message} <Button onClick={()=>setRefresh(n=>n+1)}>Повторить</Button></ErrorState></section>;
 const locked=busy||uncertain;
 return <section className="tas-studio-panel" aria-label="Учебная проверка из банка" data-studio-bank-teacher>
  <h3>Учебная проверка из банка</h3><p>Отдельно от результатов Studio и домашней работы. Не официальный балл экзамена, не оценка знаний модели.</p>
  {state.kind==='choose'?<><p>Выберите до 10 точных заданий из проверенной опубликованной версии {row.version}. После активации ученик получает отдельную работу с одной окончательной сдачей.</p>
   <ul className="tas-studio-rows">{state.pins.map(p=><li key={p.taskId}><label className="tas-studio-check"><input type="checkbox" checked={selected.includes(p.taskId)} disabled={locked||selected.length>=10&&!selected.includes(p.taskId)} onChange={e=>{setSelected(s=>e.target.checked?[...s,p.taskId]:s.filter(id=>id!==p.taskId));setReviewed(false);}}/>{p.label}</label><p>{p.prompt}</p></li>)}</ul>
   <label className="tas-studio-check"><input type="checkbox" disabled={locked||!selected.length} checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>Я проверил условия и хочу открыть эту отдельную проверку ученику</label>
   <div className="tas-studio-actions"><Button variant="primary" disabled={busy||!reviewed||!selected.length} onClick={()=>void activate()}>{uncertain?'Повторить активацию':'Активировать проверку'}</Button><Button disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Обновить состояние</Button></div>
   {message&&<ErrorState>{message}</ErrorState>}
  </>:state.value.status==='cancelled'?<><p role="status">Проверка отозвана. Ученик не может сдать её.</p>{state.value.cancelReason&&<p>{bankCancelLabels[state.value.cancelReason]} · {new Date(state.value.cancelledAt!).toLocaleString('ru-RU')}</p>}</>:<><p role="status">{state.value.status==='submitted'?'Сдано':'Активировано · ожидает сдачи'}</p><ul className="tas-studio-rows">{state.value.items.map(p=><li key={p.itemId}><strong>{p.position}. {p.prompt}</strong>{p.result&&<><p>{p.result.text||'Ответ не введён'}</p><p>{p.result.correct===true?'Совпадает с ответом банка':p.result.correct===false?'Не совпадает с ответом банка':p.result.text?'Требуется ручная проверка':'Не проверено'}</p></>}</li>)}</ul>{state.value.status==='assigned'&&state.value.canCancel===true&&<details><summary>Отозвать проверку</summary><p>Отзыв окончательный. Сдать проверку будет нельзя.</p><label>Причина отзыва<TasSelect disabled={locked} value={cancel} onChange={e=>setCancel(e.target.value as BankCancelReason)}><option value="">Выберите причину</option>{Object.entries(bankCancelLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</TasSelect></label><Button variant="danger" disabled={busy||!cancel} onClick={()=>void withdraw()}>{uncertain?'Повторить отзыв':'Подтвердить отзыв'}</Button>{message&&<ErrorState>{message}</ErrorState>}</details>}<Button disabled={busy||knowledgeBusy} onClick={()=>setRefresh(n=>n+1)}>Обновить проверку</Button>{state.value.status==='submitted'&&<StudioReviewedKnowledge host={host} assessment={state.value} onBusy={setKnowledgeBusy}/>}</>}
 </section>;
}
