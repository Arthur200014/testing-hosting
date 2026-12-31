import {renderPracticeMathText as math} from '../practice/math';
import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import type {StudioNativePlayerRuntime} from './StudioNativePlayerRuntime';
import type {SafeChecker,SafeCommand,SafeProgress,SafeReader,StudioSafeQuest,VisibleSafeQuest} from './safe-quest-model';

type Props={runtime:StudioNativePlayerRuntime;block:VisibleSafeQuest;author?:StudioSafeQuest;reader?:SafeReader;checker?:SafeChecker;readOnly?:boolean;onAnnotationScene?:(index:number|null)=>void};
const panel:CSSProperties={minWidth:0,padding:'clamp(12px,3vw,20px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',display:'grid',gap:12};
const text:CSSProperties={margin:0,whiteSpace:'pre-wrap',overflowWrap:'anywhere',lineHeight:1.55};
const quiet:CSSProperties={...text,color:'var(--tas-muted)',fontSize:'.9em'};
const button:CSSProperties={minHeight:44,whiteSpace:'normal',overflowWrap:'anywhere'};
export function StudioSafeQuestBlock({block,author,reader,checker,readOnly,onAnnotationScene,runtime}:Props){
 const {studioFeedback,matchesStudioPreviewRubric,parseStudioNumericAnswer,readSafeState,replaySafePreview,safeMaximumMoves}=runtime;
 const preview=(block:StudioSafeQuest,history:SafeCommand[])=>replaySafePreview(block,history,(raw,key)=>{const n=parseStudioNumericAnswer(raw);return n===null?null:matchesStudioPreviewRubric(n,key);});
 const [progress,setProgress]=useState<SafeProgress|null>(()=>{const state=author?preview(author,[]):null;return state?{history:[],state}:null;});
 const [selected,setSelected]=useState<string|undefined>(block.config.pockets[0]?.id),[value,setValue]=useState(''),[code,setCode]=useState('');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(!!reader),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const pending=useRef<SafeCommand|null>(null),request=useRef<AbortController|null>(null),active=useRef(true),readerRef=useRef(reader),authorRef=useRef(author);
 readerRef.current=reader;authorRef.current=author;
 useEffect(()=>{active.current=true;return()=>{active.current=false;request.current?.abort();};},[]);
 useEffect(()=>{
  const controller=new AbortController();request.current?.abort();request.current=null;pending.current=null;setError('');setBusy(false);setValue('');setCode('');setSelected(block.config.pockets[0]?.id);
  const author=authorRef.current,load=readerRef.current;
  if(author){const state=preview(author,[]);setProgress(state?{history:[],state}:null);setLoading(false);return;}
  setProgress(null);setLoading(!!load);if(!load)return;
  void load(block.id,controller.signal).then(result=>{if(!controller.signal.aborted)setProgress(result);}).catch(()=>{if(!controller.signal.aborted)setError('Не удалось восстановить сейф.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[block,reload,!!reader]);
 const state=progress?.state,history=progress?.history??[],pocket=state?.pockets.find(p=>p.id===selected),question=pocket?.question;
 const sceneRef=useRef(onAnnotationScene);sceneRef.current=onAnnotationScene;
 const scene=state?.opened?block.config.pockets.length*3:pocket?block.config.pockets.findIndex(p=>p.id===pocket.id)*3+({primary:0,remedial:1,earned:2}[pocket.phase]):null;
 useLayoutEffect(()=>{sceneRef.current?.(scene);},[scene]);
 const disabled=readOnly||loading||busy||(!checker&&!author)||!progress||history.length>=safeMaximumMoves||!!state?.opened;
 async function move(kind:SafeCommand['kind'],answer:string){
  if(disabled||request.current||!progress)return;
  if(kind==='answer'&&(!pocket||!question))return;
  if(kind==='answer'&&question?.kind==='numeric'&&parseStudioNumericAnswer(answer)===null){setError('Введите число без единиц измерения.');return;}
  if(kind==='open'&&(!state?.ready||answer.length!==block.config.pockets.length||!/^\d+$/.test(answer))){setError('Введите полный код из цифр.');return;}
  const normalized=kind==='answer'?answer.trim():answer;
  const nextFields=kind==='answer'?{kind,answer:normalized,lockId:pocket!.id,challenge:question!.challenge}:{kind,answer:normalized};
  const prior=pending.current;
  const command:SafeCommand=prior&&prior.kind===nextFields.kind&&prior.answer===nextFields.answer&&prior.lockId===nextFields.lockId&&prior.challenge===nextFields.challenge?prior:{operationId:crypto.randomUUID(),...nextFields};
  pending.current=command;const sound=studioFeedback.begin({mechanic:'safe-quest',blockId:block.id,operationId:command.operationId,command:kind,previousCount:progress.state.steps,server:!!checker});const next=[...history,command],controller=new AbortController();request.current=controller;setBusy(true);setError('');
  try{
   const result=checker?readSafeState(await checker(block.id,next,controller.signal),block.config):author?preview(author,next):null;
   if(!result||result.steps!==progress.state.steps+1)throw Error('Некорректный результат.');
   if(controller.signal.aborted||!active.current)return;setProgress({history:next,state:result});pending.current=null;setValue('');
   studioFeedback.confirm(sound,result.steps,result.lastResult);
   if(kind==='answer'&&result.pockets.find(p=>p.id===pocket?.id)?.phase==='earned')setSelected(result.pockets.find(p=>p.phase!=='earned')?.id??pocket?.id);
  }catch{if(!controller.signal.aborted&&active.current)setError('Не удалось проверить действие. Повторите или обновите сейф.');}
  finally{studioFeedback.cancel(sound);if(request.current===controller){request.current=null;if(active.current)setBusy(false);}}
 }
 const computed=state?.pockets.filter(p=>p.phase==='earned').length??0;
 return <section data-studio-block="safe-quest" aria-label={block.config.label} style={panel}>
  <header style={{display:'grid',gap:5}}><h3 style={text}>{math(block.config.label)}</h3><progress aria-label="Найденные цифры" max={block.config.pockets.length} value={computed}/><p style={quiet}>{author?'Предпросмотр, результаты не сохраняются':'Сейф — тренировка отдельно от оценки урока'} · Открыто {computed} из {block.config.pockets.length}</p></header>
  <div role="group" aria-label="Отсеки сейфа, решайте в любом порядке" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,112px),1fr))',gap:8}}>
   {block.config.pockets.map((p,i)=>{const item=state?.pockets[i],active=selected===p.id;return <button key={p.id} type="button" data-tas-button="secondary" data-safe-pocket={p.id} aria-pressed={active} disabled={loading||busy} style={{...button,minHeight:86,display:'grid',gap:3,border:'2px solid '+(active||item?.phase==='earned'?'var(--tas-accent)':'var(--tas-line)'),borderRadius:12}} onClick={()=>{setSelected(p.id);setValue('');setError('');}}><span aria-hidden="true" data-safe-pocket-mark>{item?.phase==='earned'?'✓':item?.phase==='remedial'?'↶':'🔒'}</span><strong>{i+1}. {math(p.label)}</strong><small>{item?.phase==='earned'?'Цифра найдена':item?.phase==='remedial'?'Нужна коррекция':'Задание'}</small></button>;})}
  </div>
  {loading?<p role="status" style={quiet}>Восстанавливаем сейф…</p>:!state&&!error?<p style={quiet}>Сейф запускается только из назначенного ученику урока.</p>:null}
  {state&&!state.opened&&pocket&&question&&<div data-safe-phase={pocket.phase} style={{display:'grid',gap:10,padding:12,border:'1px solid var(--tas-line)',borderRadius:12}}>
   <h4 style={text}>{pocket.phase==='remedial'?'Корректирующее задание':math(pocket.label)}</h4>
   {pocket.phase==='remedial'&&<p style={quiet}>Решите новое задание, чтобы вернуться к основному. Цифра пока закрыта.</p>}
   <p style={text}>{math(question.prompt)}</p>
   {question.kind==='numeric'?<form style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}} onSubmit={e=>{e.preventDefault();void move('answer',value);}}><label>Ваш ответ<input aria-label="Ваш ответ" type="text" inputMode="decimal" autoComplete="off" maxLength={64} disabled={disabled} value={value} onChange={e=>setValue(e.target.value)}/></label><button type="submit" data-tas-button="primary" disabled={disabled} style={button}>Проверить ход</button></form>:<div role="group" aria-label="Варианты ответа" style={{display:'grid',gap:8}}>{question.options?.map(o=><button type="button" data-tas-button="secondary" key={o.id} disabled={disabled} style={button} onClick={()=>void move('answer',o.id)}>{math(o.label)}</button>)}</div>}
  </div>}
  <div style={{display:'grid',gap:8,border:'1px solid var(--tas-line)',borderRadius:12,padding:12}}>
   <strong>Код сейфа</strong><div aria-label="Цифры кода в порядке отсеков" style={{display:'grid',gridTemplateColumns:`repeat(${block.config.pockets.length},minmax(0,1fr))`,gap:6}}>{block.config.pockets.map((p,i)=><div key={p.id} style={{display:'grid',placeItems:'center',gap:3,minHeight:64,border:'1px solid var(--tas-line)',borderRadius:10,background:'var(--tas-surface-raised,var(--tas-dialog))'}}><small>{i+1}</small><strong data-safe-fragment={p.id}>{state?.pockets[i]?.fragment??'?'}</strong></div>)}</div>
   {state?.opened?<p role="status" style={{...text,fontWeight:700}}>Сейф открыт! Все задания освоены.</p>:<form onSubmit={e=>{e.preventDefault();void move('open',code);}} style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}><label>Введите собранный код<input aria-label="Код сейфа" type="text" inputMode="numeric" autoComplete="off" maxLength={block.config.pockets.length} value={code} disabled={!state?.ready||disabled} onChange={e=>setCode(e.target.value)}/></label><button type="submit" data-tas-button="primary" style={button} disabled={!state?.ready||disabled}>Открыть сейф</button></form>}
   {!state?.ready&&<p style={quiet}>Сначала найдите цифру в каждом отсеке.</p>}
  </div>
  {state?.lastResult&&state.lastResult!=='opened'&&<p role="status" data-studio-game-outcome={state.lastResult} style={quiet}>{({wrong_code:'Код неверный, проверьте порядок цифр.',clue_earned:'Цифра найдена!',remedial_solved:'Коррекция пройдена. Повторите основное задание.',remedial_required:'Ответ неверный. Решите корректирующее задание.',remedial_retry:'Коррекция пока неверна, попробуйте ещё раз.'})[state.lastResult]}</p>}
  {error&&<p role="alert" style={text}>{error}</p>}{error&&reader&&<button type="button" data-tas-button="secondary" disabled={loading||busy} onClick={()=>setReload(n=>n+1)}>Обновить сейф</button>}
  {busy&&<p role="status" style={quiet}>Проверяем действие…</p>}
 </section>;
}
