import {useEffect,useMemo,useRef,useState} from 'react';
import {Button} from '../../shared/Button';import {TasSelect} from '../../shared/TasSelect';import {ErrorState,LoadingState} from '../../shared/ReadState';
import type {BankAssessment,TeacherBankItem} from '../../shared/studio/bank-assessment';
import {createReviewedKnowledgeApi,skillKey,knowledgeLabel,type KnowledgeNext,type KnowledgeReview,type ReviewInput} from './studio-reviewed-knowledge-api';
import type {TeacherCabinetController} from '../mount-controller';
import {useLeaveGuard} from '../leave-guard';

type State={kind:'hidden'}|{kind:'error';text:string}|{kind:'ready';value:KnowledgeReview};
const labels={reviewed:'Подтверждено',not_eligible:'Не подходит для модели: нет проверенного точного ответа',task_already_reviewed:'Эта редакция задачи уже учтена',skill_unavailable:'Нет доступного проверенного навыка',awaiting_review:'Можно подтвердить'} as const;
const nextLabels={no_reviewed_evidence:'Пока нет подтверждённых самостоятельных ответов.',no_eligible_existing_task:'В банке нет подходящей новой задачи по проверенным навыкам.',bounded_shortlist_unavailable:'Не удалось подтвердить подходящую задачу в ограниченной выборке; рекомендация не выдана.'} as const;
const errorLabel=(code:unknown)=>({review_already_committed:'Ответ уже подтверждён. Обновите состояние.',review_conflict:'Эта редакция задачи уже учтена. Повторно засчитывать её нельзя.',verified_skill_pin_required:'Связь с навыком изменилась. Выберите его после обновления.',exact_answer_required:'Ответ больше не подходит для подтверждения.',completed_bank_submission_required:'Проверка из банка ещё не завершена.',reviewed_evidence_limit:'Достигнут предел учебных наблюдений.',reviewed_receipt_unavailable:'Квитанция недоступна.',knowledge_candidate_limit:'Выборка слишком велика для текущей модели.',knowledge_history_limit:'В истории более 128 подтверждённых наблюдений; модель не сокращает их произвольно.',knowledge_scope_too_large:'Слишком много подтверждённых навыков для текущей модели.',knowledge_history_unavailable:'Не удалось подтвердить целостность истории наблюдений.'} as Record<string,string>)[String(code)]??'Не удалось подтвердить результат. Обновите состояние или повторите ту же отправку.';
const bankCode=(e:unknown)=>e!==null&&typeof e==='object'&&'code' in e?e.code:undefined;
const bankStatus=(e:unknown)=>e!==null&&typeof e==='object'&&'status' in e?e.status:undefined;
const percent=(n:number)=>Math.round(n*100)+'%';
const countLabel=(n:number,forms:readonly[string,string,string])=>n+' '+forms[n%100>=11&&n%100<=14?2:n%10===1?0:n%10>=2&&n%10<=4?1:2];
export function StudioReviewedKnowledge({host,assessment,onBusy}:{host:TeacherCabinetController;assessment:BankAssessment<TeacherBankItem>;onBusy:(busy:boolean)=>void}){
 const api=useMemo(()=>createReviewedKnowledgeApi(host.authorizedRequest),[host]);
 const [state,setState]=useState<State>({kind:'hidden'}),[itemId,setItemId]=useState(''),[skillId,setSkillId]=useState(''),[attested,setAttested]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0);
 const [projection,setProjection]=useState<KnowledgeNext|null>(null),[modelBusy,setModelBusy]=useState(false),[modelError,setModelError]=useState('');
 const scope=useRef<AbortController|null>(null),modelRequest=useRef<AbortController|null>(null),running=useRef(false),pending=useRef<ReviewInput|null>(null);
 useLeaveGuard(host.registerLeaveGuard,()=>!running.current);
 async function next(parent:AbortController){if(parent.signal.aborted)return;modelRequest.current?.abort();const ctrl=new AbortController();modelRequest.current=ctrl;setProjection(null);setModelBusy(true);setModelError('');
  try{const value=await api.next(assessment.assignmentId,AbortSignal.any([ctrl.signal,parent.signal]));if(!ctrl.signal.aborted&&!parent.signal.aborted)setProjection(value);}
  catch(e){if(!ctrl.signal.aborted&&!parent.signal.aborted)setModelError(bankStatus(e)===404?'Модель сейчас недоступна.':errorLabel(bankCode(e)));}
  finally{if(modelRequest.current===ctrl){modelRequest.current=null;if(!parent.signal.aborted)setModelBusy(false);}}
 }
 useEffect(()=>{
  const ctrl=new AbortController();scope.current=ctrl;setState({kind:'hidden'});setItemId('');setSkillId('');setAttested(false);setUncertain(false);setMessage('');setProjection(null);setModelError('');pending.current=null;
  if(assessment.status==='submitted')void api.read(assessment,ctrl.signal).then(result=>{if(!ctrl.signal.aborted){setState({kind:'ready',value:result});if(result.items.some(i=>i.status==='reviewed'))void next(ctrl);}},e=>{if(!ctrl.signal.aborted&&bankStatus(e)!==404)setState({kind:'error',text:'Не удалось загрузить модель подтверждённых ответов.'});});
  return()=>{ctrl.abort();modelRequest.current?.abort();if(scope.current===ctrl)scope.current=null;onBusy(false);};
 },[api,assessment,refresh]);
 const items=state.kind==='ready'?state.value.items:[],eligible=items.filter(i=>i.status==='awaiting_review'),item=eligible.find(i=>i.itemId===itemId),skill=item?.skills?.find(s=>skillKey(s)===skillId),locked=busy||uncertain;
 function chooseItem(id:string){setItemId(id);setSkillId('');setAttested(false);setMessage('');}
 function chooseSkill(id:string){setSkillId(id);setAttested(false);setMessage('');}
 async function review(){
  if(running.current||state.kind!=='ready'||!item||!skill||!attested||!scope.current)return;
  const ctrl=scope.current,input:ReviewInput=pending.current??{operationId:crypto.randomUUID(),skillId:skill.id,skillDigest:skill.digest,skillPosition:skill.position,confirmedUnaided:true};
  pending.current=input;running.current=true;setBusy(true);onBusy(true);setMessage('');
  try{const receipt=await api.review(assessment,item,input,ctrl.signal);if(!ctrl.signal.aborted){setState({kind:'ready',value:{...state.value,items:items.map(i=>i.itemId===receipt.itemId?{...i,status:'reviewed',skills:null,receipt}:i)}});pending.current=null;setUncertain(false);chooseItem('');void next(ctrl);}}
  catch(e){if(!ctrl.signal.aborted){const status=bankStatus(e);if(status===404){setState({kind:'hidden'});pending.current=null;setUncertain(false);}else{setUncertain(typeof status!=='number'||status>=500);setMessage(errorLabel(bankCode(e)));if(typeof status==='number'&&status<500){pending.current=null;setAttested(false);}}}}
  finally{running.current=false;if(!ctrl.signal.aborted){setBusy(false);onBusy(false);}}
 }
 if(state.kind==='hidden')return null;
 if(state.kind==='error')return <div aria-label="Модель освоения"><ErrorState>{state.text} <Button onClick={()=>setRefresh(n=>n+1)}>Обновить</Button></ErrorState></div>;
 const reviewed=items.filter(i=>i.status==='reviewed');
 return <section className="tas-studio-compose-source-part" aria-label="Модель освоения" data-studio-reviewed-knowledge style={{overflowWrap:'anywhere'}}>
  <h4>Модель освоения навыков</h4><p>{knowledgeLabel}. Фиксированный экспериментальный BKT, параметры не обучались на данных ученика.</p>
  <p>{countLabel(eligible.length,['задание','задания','заданий'])} можно подтвердить · {reviewed.length} подтверждено в этой проверке</p>
  {eligible.length>0&&<div className="tas-studio-compose-source"><label>Задание<TasSelect disabled={locked} value={itemId} onChange={e=>chooseItem(e.target.value)}><option value="">Выберите точный ответ ученика</option>{eligible.map(i=><option key={i.itemId} value={i.itemId}>Задание {i.position} · редакция {i.taskRevision}</option>)}</TasSelect></label>
   {item&&<><label>Один проверенный навык<TasSelect disabled={locked} value={skillId} onChange={e=>chooseSkill(e.target.value)}><option value="">Выберите связанный навык</option>{item.skills?.map(s=><option key={skillKey(s)} value={skillKey(s)}>{s.title} · позиция {s.position}</option>)}</TasSelect></label>{skill&&<label className="tas-studio-check"><input type="checkbox" disabled={locked} checked={attested} onChange={e=>setAttested(e.target.checked)}/>Я подтверждаю, что ученик дал этот ответ самостоятельно, без подсказок и чужой помощи</label>}
    <p>Если самостоятельно решить не удалось или вы не уверены, не подтверждайте. Не засчитываются пропуски и ответы, требующие ручной проверки.</p><Button variant="primary" disabled={busy||!attested||!skill} onClick={()=>void review()}>{uncertain?'Повторить подтверждение':'Подтвердить самостоятельный ответ'}</Button></>}
  </div>}
  {message&&<ErrorState>{message}</ErrorState>}
  <details><summary>Статус всех заданий</summary><ul className="tas-studio-rows">{items.map(i=><li key={i.itemId}><strong>Задание {i.position}: {labels[i.status]}</strong>{i.receipt&&<><br/><small>{i.receipt.correct?'Совпадает с точным ответом банка':'Не совпадает с точным ответом банка'} · подтверждено учителем</small><br/><small>Навык: <code>{i.receipt.skillId}</code> · SHA-256 <code>{i.receipt.skillDigest}</code> · запись {i.receipt.committedSequence}</small></>}</li>)}</ul></details>
  <div className="tas-studio-actions"><Button disabled={busy||modelBusy} onClick={()=>{if(scope.current)void next(scope.current);}}>Показать рекомендацию</Button><Button disabled={busy||modelBusy} onClick={()=>setRefresh(n=>n+1)}>Обновить состояние модели</Button></div>
  {modelBusy&&<LoadingState>Проверяем подтверждённые наблюдения…</LoadingState>}{modelError&&<ErrorState>{modelError}</ErrorState>}
  {projection&&<div className="tas-studio-compose-source" aria-label="Следующий учебный шаг" data-studio-knowledge-next>
   <h4>Следующий учебный шаг</h4><p>Учтено самостоятельных ответов: {projection.reviewedEvidence}. Исключено устаревших: {projection.excludedStaleEvidence}.</p>
   {projection.mastery.length>0&&<ul className="tas-studio-rows">{projection.mastery.map(m=><li key={m.skillId+':'+m.skillDigest}><strong>{m.skillTitle}</strong><p>Вероятность освоения по модели: {percent(m.probability)} · {countLabel(m.independentAttempts,['наблюдение','наблюдения','наблюдений'])}</p><progress max={1} value={m.probability} aria-label={'Вероятность освоения: '+m.skillTitle} style={{width:'100%',accentColor:'var(--tas-accent)'}}/></li>)}</ul>}
   {projection.recommendation?<div className="tas-studio-compose-source-part"><strong>Рекомендуемая задача из существующего банка</strong><p>Навык: {projection.mastery.find(m=>m.skillId===projection.recommendation!.skillId&&m.skillDigest===projection.recommendation!.skillDigest)?.skillTitle} · {percent(projection.recommendation.mastery)}</p><p>Выбрана задача по наименее освоенному подтверждённому навыку, с учётом порядка задач в банке. Назначение не создано автоматически.</p><p>Задача <code>{projection.recommendation.taskId}</code><br/>Редакция {projection.recommendation.taskRevision}</p></div>:<p>{projection.status!=='recommended'&&nextLabels[projection.status]}</p>}
   <details><summary>Как рассчитана модель</summary><p>Версия: <code>{projection.modelRevision}</code>. Это вероятностная оценка, а не процент правильных ответов или официальный балл.</p>{projection.parameters&&<p>Начальное освоение: {projection.parameters.initial}; вероятность обучения: {projection.parameters.learn}; угадывание: {projection.parameters.guess}; случайная ошибка: {projection.parameters.slip}. Параметры фиксированные, не калиброваны.</p>}</details>
  </div>}
 </section>;
}
