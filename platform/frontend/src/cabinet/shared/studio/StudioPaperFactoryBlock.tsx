import {renderPracticeMathText as math} from '../practice/math';
import type {StudioNativePlayerRuntime} from './StudioNativePlayerRuntime';
import {useEffect,useRef,useState,type CSSProperties} from 'react';
import type {PaperChecker,PaperCommand,PaperProgress,PaperReader,StudioPaperFactory,VisiblePaperFactory} from './paper-factory-model';

type Props={runtime:StudioNativePlayerRuntime;block:VisiblePaperFactory;author?:StudioPaperFactory;reader?:PaperReader;checker?:PaperChecker;readOnly?:boolean;onAnnotationScene?:(index:number|null)=>void};
const panel:CSSProperties={minWidth:0,padding:'clamp(12px,3vw,20px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',display:'grid',gap:12};
const card:CSSProperties={minWidth:0,padding:12,border:'1px solid var(--tas-line)',borderRadius:12,display:'grid',gap:8};
const text:CSSProperties={margin:0,overflowWrap:'anywhere',whiteSpace:'pre-wrap',lineHeight:1.55};
const quiet:CSSProperties={...text,color:'var(--tas-muted)',fontSize:'.9em'};
export function StudioPaperFactoryBlock({block,author,reader,checker,readOnly,onAnnotationScene,runtime}:Props){
 const {matchesStudioPreviewRubric,parseStudioNumericAnswer,paperStages,paperMaximumMoves,readPaperState,replayPaperPreview,studioFeedback}=runtime;
 const preview=(block:StudioPaperFactory,history:PaperCommand[])=>replayPaperPreview(block,history,(raw,key)=>{const n=parseStudioNumericAnswer(raw);return n===null?null:matchesStudioPreviewRubric(n,key);});
 const [progress,setProgress]=useState<PaperProgress|null>(()=>{const state=author?preview(author,[]):null;return state?{history:[],state}:null;});
 const [conditionOpen,setConditionOpen]=useState(true);
 const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(!!reader),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const pending=useRef<PaperCommand|null>(null),request=useRef<AbortController|null>(null),active=useRef(true),readerRef=useRef(reader),authorRef=useRef(author),sceneRef=useRef(onAnnotationScene);
 readerRef.current=reader;authorRef.current=author;sceneRef.current=onAnnotationScene;
 useEffect(()=>{active.current=true;return()=>{active.current=false;request.current?.abort();};},[]);
 useEffect(()=>{
  const controller=new AbortController();request.current?.abort();request.current=null;pending.current=null;setValue('');setError('');setBusy(false);
  const a=authorRef.current,load=readerRef.current;if(a){const state=preview(a,[]);setProgress(state?{history:[],state}:null);setLoading(false);return;}
  setProgress(null);setLoading(!!load);if(!load)return;
  void load(block.id,controller.signal).then(result=>{if(!controller.signal.aborted)setProgress(result);}).catch(()=>{if(!controller.signal.aborted)setError('Не удалось восстановить смену.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();
 },[block,reload,!!reader]);
 const state=progress?.state,history=progress?.history??[],order=state?.orders.find(o=>o.status==='active');
 const scene=state?.completed?10:state?.stage?2*paperStages.indexOf(state.stage)+(state.phase==='remedial'?1:0):null;
 useEffect(()=>{sceneRef.current?.(scene);return()=>sceneRef.current?.(null);},[scene]);
 const disabled=readOnly||loading||busy||(!checker&&!author)||!progress||history.length>=paperMaximumMoves||!!state?.completed;
 async function move(){
  if(disabled||request.current||!progress||!state?.stage||!state.question)return;
  const answer=value.trim();if(parseStudioNumericAnswer(answer)===null){setError('Введите число без единиц измерения.');return;}
  const prior=pending.current;const command:PaperCommand=prior&&prior.stage===state.stage&&prior.challenge===state.question.challenge&&prior.answer===answer?prior:{operationId:crypto.randomUUID(),kind:'answer',stage:state.stage,challenge:state.question.challenge,answer};
  pending.current=command;const sound=studioFeedback.begin({mechanic:'paper-factory',blockId:block.id,operationId:command.operationId,command:'answer',previousCount:progress.state.steps,server:!!checker});const next=[...history,command],controller=new AbortController();request.current=controller;setBusy(true);setError('');
  try{const result=checker?readPaperState(await checker(block.id,next,controller.signal),block.config):author?preview(author,next):null;
   if(!result||result.steps!==progress.state.steps+1)throw Error('Некорректный результат смены.');if(controller.signal.aborted||!active.current)return;studioFeedback.confirm(sound,result.steps,result.lastResult);setProgress({history:next,state:result});pending.current=null;setValue('');
  }catch{if(!controller.signal.aborted&&active.current)setError('Не удалось проверить действие. Повторите или обновите смену.');}
  finally{studioFeedback.cancel(sound);if(request.current===controller){request.current=null;if(active.current)setBusy(false);}}
 }
 const resource=state?.resources;
 return <section data-studio-block="paper-factory" aria-label={block.config.label} style={panel}>
  <header style={{display:'grid',gap:4}}><h3 style={text}>{math(block.config.label)}</h3><progress aria-label="Выполненные операции" max={5} value={state?.orders.filter(o=>o.status==='done').length??0}/><p style={quiet}>{author?'Предпросмотр, результаты не сохраняются':'Смена — тренировка отдельно от оценки урока'} · {state?.orders.filter(o=>o.status==='done').length??0} из 5 заказов</p></header>
  {resource&&<section aria-label="Склад и касса" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,100px),1fr))',gap:8}}>
   {([['A3 на складе',resource.a3,'a3'],['A4 на складе',resource.a4,'a4'],['Касса, ₽',resource.cashRubles,'cash']] as const).map(([label,n,key])=><div key={key} style={{...card,textAlign:'center',padding:9}}><small>{label}</small><strong data-factory-resource={key} style={{fontSize:'1.4em'}}>{n}</strong></div>)}
  </section>}
  {state&&<div aria-label="Очередь производства" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,110px),1fr))',gap:6}}>{state.orders.map((o,i)=><div key={o.id} aria-current={o.status==='active'?'step':undefined} style={{...card,padding:8,borderColor:o.status==='active'||o.status==='done'?'var(--tas-accent)':'var(--tas-line)',minHeight:62}}><small>{o.status==='done'?'✓ ':o.status==='active'?'● ':''}{i+1}. {math(o.label)}</small><small style={quiet}>{o.status==='done'?'Готово':o.status==='active'?'В работе':'Ожидает'}</small></div>)}</div>}
  {loading?<p role="status" style={quiet}>Восстанавливаем смену…</p>:!state&&!error?<p style={quiet}>Фабрика запускается из назначенного ученику урока.</p>:null}
  {state&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,255px),1fr))',gap:10,alignItems:'start'}}>
   <section aria-label="Общее условие" style={{...card,alignContent:'start'}}><details data-factory-condition open={conditionOpen} onToggle={e=>setConditionOpen(e.currentTarget.open)}><summary style={{...text,fontWeight:650,cursor:'pointer',minHeight:36}}>Условия смены</summary><p style={{...text,marginTop:8}}>{math(state.sharedPrompt)}</p></details></section>
   <div style={{display:'grid',gap:10,alignContent:'start',minWidth:0}}>
    {state.question?<section data-factory-stage={state.stage??undefined} data-factory-phase={state.phase} style={card}><h4 style={text}>{state.phase==='remedial'?'Пробный расчёт':math(order?.label??'')}</h4>
     {state.phase==='remedial'&&<p style={quiet}>Решите новое задание для коррекции. Склад и касса пока не меняются.</p>}
     <p style={text}>{math(state.question.prompt)}</p>{resource&&<p data-factory-current-resources aria-label="Текущие ресурсы" style={{...quiet,padding:'6px 8px',background:'var(--tas-surface-raised,var(--tas-dialog))',borderRadius:8}}>A3: <strong>{resource.a3}</strong> · A4: <strong>{resource.a4}</strong> · Касса: <strong>{resource.cashRubles} ₽</strong></p>}<form style={{display:'grid',gap:8}} onSubmit={e=>{e.preventDefault();void move();}}><label>Ваш ответ · {state.question.unit}<input aria-label="Ваш ответ" type="text" inputMode="decimal" maxLength={64} autoComplete="off" disabled={disabled} value={value} onChange={e=>setValue(e.target.value)}/></label><button type="submit" data-tas-button="primary" disabled={disabled} style={{minHeight:44,whiteSpace:'normal'}}>{state.phase==='remedial'?'Проверить расчёт':'Выполнить операцию'}</button></form></section>:<section style={card}><h4 style={text}>Смена завершена</h4><p role="status" style={text}>Оба заказа выполнены. Касса сверена!</p></section>}
    {resource&&<section style={card} aria-label="Журнал заказов"><h4 style={text}>Журнал смены</h4><p style={quiet}>Библиотека: {resource.libraryDelivered} листов, {resource.libraryPacks} пакетов.</p><p style={quiet}>Офис: {resource.officeDelivered} листов.</p><p style={quiet}>Упаковка: −{resource.packagingSpent} ₽ · закупка: −{resource.supplierSpent} ₽ · выручка офиса: +{resource.officeReceipts} ₽</p></section>}
   </div>
  </div>}
  {state?.lastResult&&state.lastResult!=='factory_completed'&&<p role="status" data-studio-game-outcome={state.lastResult} style={quiet}>{({order_completed:'Операция выполнена. Ресурсы обновлены.',remedial_solved:'Пробный расчёт верный. Повторите основную операцию.',remedial_required:'Ответ неверный. Нужен пробный расчёт.',remedial_retry:'Пробный расчёт пока неверный.'})[state.lastResult]}</p>}
  {error&&<p role="alert" style={text}>{error}</p>}{error&&reader&&<button type="button" data-tas-button="secondary" disabled={loading||busy} onClick={()=>setReload(n=>n+1)}>Обновить смену</button>}
  {busy&&<p role="status" style={quiet}>Проверяем операцию…</p>}
 </section>;
}
