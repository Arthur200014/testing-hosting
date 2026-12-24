import {useEffect,useRef,useState,type FormEvent} from 'react';
import {TasSelect} from '../../shared/TasSelect';
import {numericReviewError,knownFailure,reviewFeedback,type NumericReviewApi,type NumericReview,type NumericRubric,type RubricIndex,type RubricDetail,type EvaluationJob,type GradeReviewContext} from './numeric-review-api';

const dateLabel=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Moscow'});
const proposed=(job:EvaluationJob)=>job.evidence?.suggestedScorePercent??null;
const stateNames={queued:'В очереди',running:'Ответ проверяется',failed:'Проверка не завершилась',cancelled:'Проверка отменена'} as const;

export function NumericRubricChoice({api,taskId,value,onChange}:{api:NumericReviewApi;taskId:string;value?:number|null;onChange:(version:number|null)=>void}){
 const [index,setIndex]=useState<RubricIndex|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setIndex(null);setError(false);
  void api.rubrics(taskId,controller.signal).then(result=>{if(!controller.signal.aborted)setIndex(result);},()=>{if(!controller.signal.aborted)setError(true);});
  return()=>controller.abort();
 },[api,taskId,retry]);
 const available=!!index?.items.some(row=>row.version===value);
 return <div className="tas-dz-block" aria-label="Критерии назначения">
  <label><span>Проверка по критериям</span><TasSelect value={available?String(value):''} onChange={event=>onChange(event.currentTarget.value?Number(event.currentTarget.value):null)}>
   <option value="">Ручная проверка</option>
   {(index?.items??[]).slice().sort((a,b)=>b.version-a.version).map(row=><option key={row.version} value={String(row.version)}>Версия {row.version} · числовой ответ</option>)}
  </TasSelect></label>
  {!index&&!error&&<p role="status" data-tas-read-state="loading">Загружаем критерии…</p>}
  {error&&<p role="status">Критерии недоступны. <button type="button" onClick={()=>setRetry(n=>n+1)}>Обновить</button></p>}
  {value&&!available&&<div role="alert">Выбранная версия пока не подтверждена. <button type="button" onClick={()=>onChange(null)}>Назначить без критериев</button></div>}
  {index&&index.items.length===0&&<p className="tas-dz-muted">Нет опубликованных критериев. Их можно создать в шаблоне.</p>}
  <p className="tas-dz-muted">Назначение сохраняет выбранную версию. Оценку всегда подтверждает преподаватель.</p>
 </div>;
}

export function NumericRubricEditor({api,taskId,title,onDirty,onBusy,onUnconfirmed}:{api:NumericReviewApi;taskId:string;title:string;onDirty:(value:boolean)=>void;onBusy:(value:boolean)=>void;onUnconfirmed:(value:boolean)=>void}){
 const [index,setIndex]=useState<RubricIndex|null>(null),[detail,setDetail]=useState<RubricDetail|null>(null),[selected,setSelected]=useState(0);
 const [answer,setAnswer]=useState(''),[tolerance,setTolerance]=useState('0'),[retry,setRetry]=useState(0),[error,setError]=useState(''),[detailError,setDetailError]=useState(''),[notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false),[unconfirmed,setUnconfirmed]=useState(false);
 const pending=useRef<{requestId:string;expectedVersion:number;rubric:NumericRubric}|null>(null),operation=useRef<AbortController|null>(null);
 useEffect(()=>{
  const controller=new AbortController();
  setError('');setIndex(null);
  void api.rubrics(taskId,controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   setIndex(result);setSelected(old=>result.items.some(row=>row.version===old)?old:result.latestVersion);
  },err=>{if(!controller.signal.aborted)setError(numericReviewError(err,'Не удалось загрузить критерии.'));});
  return()=>controller.abort();
 },[api,taskId,retry]);
 const canPublish=index?.canPublish===true;
 useEffect(()=>{
  setDetail(null);setDetailError('');
  if(!canPublish||!selected)return;
  const controller=new AbortController();
  void api.rubric(taskId,selected,controller.signal).then(value=>{if(!controller.signal.aborted)setDetail(value);},err=>{
   if(!controller.signal.aborted)setDetailError(numericReviewError(err,'Не удалось открыть выбранную версию.'));
  });
  return()=>controller.abort();
 },[api,taskId,selected,canPublish,retry]);
 useEffect(()=>()=>operation.current?.abort(),[]);
 function edit(set:(value:string)=>void,value:string){set(value);setNotice('');onDirty(true);}
 async function publish(event:FormEvent){
  event.preventDefault();
  if(!index?.canPublish||operation.current||!answer.trim()||!tolerance.trim())return;
  const body=pending.current??{requestId:crypto.randomUUID(),expectedVersion:index.latestVersion,rubric:{schemaVersion:1,kind:'numeric',expectedAnswer:answer.trim(),tolerance:tolerance.trim()}};
  pending.current=body;const controller=new AbortController();operation.current=controller;setBusy(true);onBusy(true);setError('');
  try{
   const saved=await api.publish(taskId,body,controller.signal);
   if(controller.signal.aborted)return;
   pending.current=null;setUnconfirmed(false);onUnconfirmed(false);
   setNotice('Версия '+saved.version+' сохранена.');setAnswer('');setTolerance('0');onDirty(false);
   setIndex(old=>old?{...old,latestVersion:saved.version,items:[{version:saved.version,createdAt:saved.createdAt,kind:'numeric'},...old.items.filter(row=>row.version!==saved.version)]}:old);
   setSelected(saved.version);setDetail(saved);
  }catch(caught){
   if(controller.signal.aborted)return;
   const status=knownFailure(caught),uncertain=!status||status>=500;
   setUnconfirmed(uncertain);onUnconfirmed(uncertain);
   if(!uncertain)pending.current=null;
   setError(uncertain?'Сервер не подтвердил версию. Повторите с прежними данными.':numericReviewError(caught,'Не удалось сохранить критерии.'));
  }finally{if(operation.current===controller){operation.current=null;if(!controller.signal.aborted){setBusy(false);onBusy(false);}}}
 }
 return <div data-tas-numeric-rubrics className="tas-dz-form">
  <h3>{title}</h3>
  <p>Критерии для одного числового ответа. Новая версия действует только в будущих назначениях, где её выберут.</p>
  {notice&&<p role="status" data-tas-read-state="success">{notice}</p>}
  {error&&<p role="alert" className="tas-dz-message">{error} {!busy&&!unconfirmed&&<button type="button" onClick={()=>setRetry(n=>n+1)}>Обновить версии</button>}</p>}
  {!index&&!error&&<p role="status" data-tas-read-state="loading">Загружаем критерии…</p>}
  {index&&<>
   {index.items.length>0?<div className="tas-dz-block">
    <label><span>Опубликованная версия</span><TasSelect value={String(selected)} disabled={busy||unconfirmed} onChange={event=>setSelected(Number(event.currentTarget.value))}>
     {index.items.slice().sort((a,b)=>b.version-a.version).map(row=><option key={row.version} value={String(row.version)}>Версия {row.version}</option>)}
    </TasSelect></label>
    {detail?<dl className="tas-dz-numeric-facts"><div><dt>Правильный ответ</dt><dd>{detail.rubric.expectedAnswer}</dd></div><div><dt>Допуск</dt><dd>{detail.rubric.tolerance}</dd></div></dl>:canPublish&&<p role={detailError?'alert':'status'}>{detailError||'Открываем версию…'}</p>}
    <p className="tas-dz-muted">Опубликованные версии неизменяемы.</p>
   </div>:<p>Пока нет критериев.</p>}
   {canPublish?<form className="tas-dz-form" onSubmit={event=>void publish(event)}>
    <h4>Новая версия критериев</h4>
    <fieldset disabled={busy||unconfirmed}>
     <label><span>Правильный числовой ответ</span><input aria-label="Правильный числовой ответ" type="text" inputMode="decimal" maxLength={128} required value={answer} onChange={event=>edit(setAnswer,event.target.value)}/></label>
     <label><span>Допуск</span><input aria-label="Допуск" type="text" inputMode="decimal" maxLength={128} required value={tolerance} onChange={event=>edit(setTolerance,event.target.value)}/></label>
     <p className="tas-dz-muted">Допуск 0 — точное совпадение. Для решений, доказательств и нескольких ответов нужна ручная проверка.</p>
    </fieldset>
    <button className="tas-dz-primary" type="submit" disabled={busy||index.latestVersion>=100||!answer.trim()||!tolerance.trim()}>{busy?'Сохраняем…':unconfirmed?'Повторить публикацию':'Сохранить версию критериев'}</button>
   </form>:<p>Вы можете использовать опубликованные версии, но не изменять критерии этого шаблона.</p>}
  </>}
 </div>;
}

// The original answer remains above this panel and the official grade form
// stays below it. No provider request on open, no grade mutation here.
function ReviewProvenance({job}:{job:EvaluationJob}){
 return <dl className="tas-dz-numeric-facts">
  <div><dt>Метод</dt><dd>Локальный · {job.model}</dd></div>
  <div><dt>Версия проверки</dt><dd>{job.evaluatorVersion}</dd></div>
  <div><dt>Версия правил</dt><dd>{job.promptVersion}</dd></div>
  <div><dt>Завершено</dt><dd>{job.completedAt?dateLabel.format(new Date(job.completedAt)):'—'}</dd></div>
 </dl>;
}
export function NumericReviewPanel({api,assignmentId,disabled,historical=false,choice,onUse,onReject}:{api:NumericReviewApi;assignmentId:string;disabled:boolean;historical?:boolean;choice:GradeReviewContext|null;onUse:(job:EvaluationJob)=>void;onReject:(job:EvaluationJob)=>void}){
 const [review,setReview]=useState<NumericReview|null>(null),[error,setError]=useState(''),[actionError,setActionError]=useState(''),[refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const launch=useRef<string|null>(null),action=useRef<AbortController|null>(null);
 useEffect(()=>{
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,delay=1500;
  setError('');
  async function load(){
   try{
    const value=await api.review(assignmentId,controller.signal);
    if(controller.signal.aborted)return;
    setReview(value);setError('');
    if(value.request){if(launch.current)setActionError('');launch.current=null;setUncertain(false);}
    if(value.status==='queued'||value.status==='running'){timer=setTimeout(()=>void load(),delay);delay=Math.min(8000,Math.round(delay*1.5));}
   }catch(caught){if(!controller.signal.aborted){setReview(null);setError(numericReviewError(caught,'Не удалось загрузить состояние проверки.'));}}
  }
  void load();return()=>{controller.abort();if(timer!==undefined)clearTimeout(timer);};
 },[api,assignmentId,refresh]);
 useEffect(()=>()=>action.current?.abort(),[]);
 async function request(kind:'enqueue'|'cancel'){
  if(action.current||disabled||!review)return;
  const controller=new AbortController();action.current=controller;setBusy(true);setActionError('');
  try{
   if(kind==='enqueue'){
    if(review.status!=='ready'||!review.available)return;
    launch.current??=crypto.randomUUID();
    await api.enqueue(assignmentId,launch.current,controller.signal);
   }else{
    if(!review.request||!['queued','running'].includes(review.request.state))return;
    await api.cancel(assignmentId,review.request.id,controller.signal);
   }
   if(!controller.signal.aborted){launch.current=null;setUncertain(false);}
  }catch(caught){
   if(controller.signal.aborted)return;
   const status=knownFailure(caught);
   const ambiguous=kind==='enqueue'&&(!status||status>=500);
   if(!ambiguous)launch.current=null;
   setUncertain(ambiguous);
   setActionError(ambiguous?'Сервер не подтвердил запрос. Повторите его с прежним идентификатором.':numericReviewError(caught,'Не удалось выполнить действие. Обновите статус.'));
  }finally{
   if(action.current===controller){action.current=null;if(!controller.signal.aborted){setBusy(false);setReview(null);setRefresh(n=>n+1);}}
  }
 }
 const job=review?.request,answer=job?.evidence,evaluated=review?.status==='evaluated'&&job?.state==='ready'&&answer;
 if(historical){
  if(!review?.decision||!job||!answer)return null;
  return <details data-tas-numeric-history className="tas-dz-block tas-dz-numeric-review">
   <summary>Рекомендация и решение преподавателя</summary>
   <p>{answer.suggestedScorePercent===null?'Нужна была ручная проверка':'Предлагалось '+answer.suggestedScorePercent+'%'} · Проверено преподавателем: {review.decision.scorePercent}%</p>
   <p role="status">{review.decision.decision==='accepted'?'Рекомендация принята':'Рекомендация изменена или отклонена'}</p>
   <p className="tas-dz-muted">Версия критериев: {review.rubricVersion}</p>
   <ReviewProvenance job={job}/>
  </details>;
 }
 return <section data-tas-numeric-review className="tas-dz-block tas-dz-numeric-review" aria-label="Помощник проверки">
  <h4>Помощник проверки</h4>
  <p className="tas-dz-muted">Локальная числовая проверка. Не оценивает ход решения и не выставляет оценки автоматически.</p>
  {error&&<p role="alert" className="tas-dz-message">{error}</p>}
  {actionError&&<p role="alert" className="tas-dz-message">{actionError}</p>}
  {!review&&!error&&<p role="status" data-tas-read-state="loading">Загружаем состояние…</p>}
  {review?.status==='manual_only'&&<p>{review.rubricVersion!==null?'Нет текстового ответа для числовой рекомендации. Проверьте работу вручную.':'Для этого назначения нет закреплённых критериев. Проверьте ответ вручную.'}</p>}
  {review?.status==='unsubmitted'&&<p>Ожидается ответ ученика.</p>}
  {review?.status==='graded'&&<p>Работа уже оценена.</p>}
  {review?.rubric&&<dl className="tas-dz-numeric-facts">
   <div><dt>Версия критериев</dt><dd>{review.rubricVersion}</dd></div>
   <div><dt>Ожидаемый ответ</dt><dd>{review.rubric.expectedAnswer}</dd></div>
   <div><dt>Допуск</dt><dd>{review.rubric.tolerance}</dd></div>
  </dl>}
  {review?.status==='ready'&&(review.available?<button type="button" disabled={busy||disabled} onClick={()=>void request('enqueue')}>{busy?'Запрашиваем…':uncertain?'Повторить запрос':'Получить рекомендацию'}</button>:<p>Локальная проверка пока недоступна. Оцените работу вручную.</p>)}
  {review&&['queued','running','failed','cancelled'].includes(review.status)&&<p role="status">{stateNames[review.status as keyof typeof stateNames]}. {review.status==='queued'||review.status==='running'?'Можно продолжить ручную проверку.':'Проверьте ответ вручную.'}</p>}
  {review&&(review.status==='queued'||review.status==='running')&&<button type="button" disabled={busy||disabled} onClick={()=>void request('cancel')}>Отменить проверку</button>}
  {evaluated&&job&&answer&&<>
   <div role="status"><strong>{answer.suggestedScorePercent===null?'Нужна ручная проверка':'Предложенная оценка: '+answer.suggestedScorePercent+'%'}</strong></div>
   {answer.normalizedAnswer!==null&&<p>Распознанное число: <strong>{answer.normalizedAnswer}</strong></p>}
   <p>{reviewFeedback(answer)}</p>
   <p className="tas-dz-muted">{answer.outcome==='manual_review'?'Ответ неоднозначен или формат не поддерживается. Балл не предложен.':'Сравнивается только число. Проверьте условие и исходный ответ перед сохранением.'}</p>
   <div className="tas-dz-form-actions">
    {proposed(job)!==null&&<button type="button" disabled={disabled||busy} onClick={()=>onUse(job)}>Использовать в оценке</button>}
    <button type="button" disabled={disabled||busy} onClick={()=>onReject(job)}>Отклонить рекомендацию</button>
   </div>
   {choice?.evaluationId===job.id&&<p role="status">{choice.use==='applied'?'Рекомендация перенесена в редактируемую форму.':'Рекомендация отклонена. Оцените работу вручную.'}</p>}
   <details><summary>Источник рекомендации</summary><ReviewProvenance job={job}/></details>
  </>}
  <button type="button" disabled={busy||disabled} onClick={()=>{setReview(null);setRefresh(n=>n+1);}}>Обновить статус</button>
 </section>;
}
