import type {StudioNativePlayerRuntime} from './StudioNativePlayerRuntime';
import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {PracticeMath} from '../practice/math';
import type {BridgeChecker,BridgeCommand,BridgeProgress,BridgeReader,StudioProofBridge,StudioVisibleProofBridge} from './proof-bridge-model';
const panel:CSSProperties={minWidth:0,padding:'clamp(16px,3vw,24px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',display:'grid',gap:12,overflowWrap:'anywhere'};
const box:CSSProperties={minWidth:0,padding:12,border:'1px solid var(--tas-line)',borderRadius:10,background:'var(--tas-surface-raised,var(--tas-dialog))'};
const grid:CSSProperties={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,180px),1fr))',gap:8};
const buttons:CSSProperties={display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'};
const action:CSSProperties={minHeight:44,maxWidth:'100%',whiteSpace:'normal',overflowWrap:'anywhere',lineHeight:1.45};
const math=(s:string):ReactNode=>s.split(/(\$[^$\n]+\$)/g).map((part,i)=>part.startsWith('$')&&part.endsWith('$')?<PracticeMath key={i} latex={part.slice(1,-1)}/>:part);
// The cabinet's button is a flex container. One text flow keeps mixed
// MathML and prose together, rather than turning fragments into columns.
const cardText=(s:string)=><span style={{display:'block',minWidth:0,overflowWrap:'break-word',whiteSpace:'normal'}}>{math(s)}</span>;
type Props={runtime:StudioNativePlayerRuntime;block:StudioProofBridge|StudioVisibleProofBridge;reader?:BridgeReader;checker?:BridgeChecker;readOnly?:boolean;onAnnotationScene?:(index:number|null)=>void};

export function StudioProofBridgeBlock({block,...props}:Props){
 if('rubric' in block)return <section data-studio-block="proof-bridge" style={panel} aria-label="Мост доказательств">
  <h3 style={{margin:0}}>{block.config.title}</h3><div style={box}>{math(block.config.statement)}</div>
  <p>Предпросмотр учителя. Ученик выбирает утверждение, уже доказанные предпосылки и математическое основание. Сервер проверяет авторские связи только в назначенном уроке; произвольные письменные доказательства не оцениваются.</p>
  <p><strong>Карточки:</strong> {block.config.claims.length} утверждений · {block.config.reasons.length} оснований · {block.config.goalIds.length} целей</p>
  <ul>{block.config.claims.filter(c=>block.config.goalIds.includes(c.id)).map(c=><li key={c.id}>{math(c.label)}</li>)}</ul>
 </section>;
 return <ProofPlayer key={block.id} block={block} {...props}/>;
}
function ProofPlayer({block,reader,checker,readOnly,onAnnotationScene,runtime}:Omit<Props,'block'>&{block:StudioVisibleProofBridge}){
 const {proofBridgeLimits:limits,readBridgeState,studioFeedback}=runtime;
 const {config}=block,[progress,setProgress]=useState<BridgeProgress|null>(null);
 const [claim,setClaim]=useState(''),[reason,setReason]=useState(''),[premises,setPremises]=useState<string[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[limit,setLimit]=useState(false),[pending,setPending]=useState<BridgeCommand|null>(null);
 const inflight=useRef<AbortController|null>(null),read=useRef(reader),check=useRef(checker),annotation=useRef(onAnnotationScene);
 read.current=reader;check.current=checker;annotation.current=onAnnotationScene;
 const clear=()=>{setClaim('');setReason('');setPremises([]);};
 async function reload(){
  if(inflight.current||!read.current)return;
  const controller=new AbortController();inflight.current=controller;setBusy(true);setError('');setLimit(false);
  try{const next=await read.current(block.id,controller.signal);if(!controller.signal.aborted){setProgress(next);setPending(null);clear();}}
  catch{if(!controller.signal.aborted)setError('Не удалось восстановить мост.');}
  finally{if(inflight.current===controller){inflight.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 useEffect(()=>{if(reader)void reload();return()=>{inflight.current?.abort();inflight.current=null;};},[block.id,config.title,config.claimCount,config.goalCount,!!reader]);
 const state=progress?.state,history=progress?.history??[];
 useEffect(()=>{annotation.current?.(state?0:null);},[!!state]);
 const available=!!checker&&!readOnly&&!!state&&!state.completed&&state.moves<limits.moves,disabled=!available||busy||!!pending;
 const known=new Set(state?.establishedIds??[]),goalsDone=state?.goalIds.filter(x=>known.has(x)).length??0;
 const label=(i:string)=>state?.claims.find(c=>c.id===i)?.label??'';
 const reasonLabel=(i:string)=>state?.reasons.find(c=>c.id===i)?.label??'';
 async function apply(command:BridgeCommand){
  if(!available||inflight.current||!progress||!check.current)return;
  const next=[...history,command];
  if(new TextEncoder().encode(JSON.stringify({commands:next})).length>limits.requestBytes){setLimit(true);return;}
  const sound=studioFeedback.begin({mechanic:'proof-bridge',blockId:block.id,operationId:command.operationId,command:command.kind,previousCount:progress.state.moves,server:!!check.current});
  const controller=new AbortController();inflight.current=controller;setPending(command);setBusy(true);setError('');setLimit(false);
  try{
   const result=readBridgeState(await check.current(block.id,next,controller.signal),config);
   if(result.moves!==next.length||result.moves!==progress.state.moves+1)throw Error('Несовместимый ход.');
   if(!controller.signal.aborted){setProgress({history:next,state:result});setPending(null);studioFeedback.confirm(sound,result.moves,result.lastOutcome);if(command.kind==='prove'&&result.lastOutcome==='correct')clear();}
  }catch{if(!controller.signal.aborted)setError('Ход не подтверждён. Повтори отправку или обнови мост.');}
  finally{studioFeedback.cancel(sound);if(inflight.current===controller){inflight.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 function move(kind:BridgeCommand['kind']){
  if(disabled||inflight.current)return;
  if(kind==='prove'&&(!claim||!reason))return;
  void apply({operationId:crypto.randomUUID(),kind,...(kind==='prove'?{claimId:claim,reasonId:reason,premiseIds:[...premises]}:{})});
 }
 const cardButton=(selected:boolean):CSSProperties=>({...action,display:'block',width:'100%',textAlign:'left',padding:12,borderRadius:10,border:'2px solid '+(selected?'var(--tas-accent)':'var(--tas-line)'),fontWeight:selected?650:400});
 return <section data-studio-block="proof-bridge" data-bridge-completed={!!state?.completed} aria-label="Мост доказательств" style={panel}>
  <header style={{display:'grid',gap:5}}><small style={{color:'var(--tas-muted)'}}>ДОКАЗАТЕЛЬСТВО · {goalsDone}/{config.goalCount} целей</small><h2 style={{margin:0}}>{config.title}</h2><progress aria-label="Доказанные цели" max={config.goalCount} value={goalsDone} style={{width:'100%',accentColor:'var(--tas-accent)'}}/></header>
  {!state&&!error&&<p role="status">{reader?'Восстанавливаем мост…':'Доступно в персональном назначенном уроке.'}</p>}
  {state&&<>
   <div style={{...box,fontSize:'clamp(17px,2.4vw,23px)',fontWeight:650}}>{math(state.statement)}</div>
   <div style={box}><strong>Что требуется доказать</strong><ul>{state.goalIds.map(i=><li key={i} data-bridge-goal={i} data-proven={known.has(i)}>{known.has(i)?'✓ ':''}{math(label(i))}</li>)}</ul></div>
   <div style={box}><strong>Дано</strong><ul>{state.givenIds.map(i=><li key={i}>{math(label(i))}</li>)}</ul></div>
   <section aria-label="Построенный мост" style={{display:'grid',gap:8}}>
    <h3 style={{margin:0}}>Построенный мост · {state.steps.length} шагов</h3>
    {!state.steps.length&&<p style={{margin:0,color:'var(--tas-muted)'}}>Пока есть только исходные опоры. Построй первое обоснование.</p>}
    <ol style={{display:'grid',gap:8,listStyle:'none',padding:0,margin:0}}>{state.steps.map((step,i)=><li data-bridge-step={step.claimId} key={step.claimId} style={{...box,borderInlineStart:'4px solid var(--tas-accent)'}}>
     <small>Шаг {i+1} · {step.premiseIds.map(p=>label(p)).map((s,j)=><span key={j}>{j?' + ':''}{math(s)}</span>)}</small><p style={{margin:'6px 0'}}><strong>{math(label(step.claimId))}</strong></p><span>По основанию: {math(reasonLabel(step.reasonId))}</span>
    </li>)}</ol>
   </section>
   {!state.completed&&<section aria-label="Добавить обоснованный шаг" style={{display:'grid',gap:12}}>
    <div><h3 style={{margin:'0 0 6px'}}>1. Какое утверждение хочешь доказать?</h3>
     {claim?<div style={{...box,display:'grid',gap:8}}><strong>{math(label(claim))}</strong><button type="button" data-tas-button="secondary" style={{...action,justifySelf:'start'}} disabled={disabled} onClick={clear}>Выбрать другое утверждение</button></div>:<div style={grid}>{state.claims.filter(c=>!known.has(c.id)).map(c=><button type="button" key={c.id} data-bridge-claim={c.id} data-tas-button="secondary" disabled={disabled} style={cardButton(false)} onClick={()=>setClaim(c.id)}>{cardText(c.label)}</button>)}</div>}</div>
    {claim&&<><div><h3 style={{margin:'0 0 6px'}}>2. Какие уже доказанные опоры нужны?</h3><div style={grid}>{state.claims.filter(c=>known.has(c.id)).map(c=><button type="button" key={c.id} data-bridge-premise={c.id} data-tas-button="secondary" disabled={disabled||!claim||(!premises.includes(c.id)&&premises.length>=limits.premises)} aria-pressed={premises.includes(c.id)} style={cardButton(premises.includes(c.id))} onClick={()=>setPremises(old=>old.includes(c.id)?old.filter(i=>i!==c.id):[...old,c.id])}>{cardText((premises.includes(c.id)?'✓ ':'')+c.label)}</button>)}</div></div>
    <div><h3 style={{margin:'0 0 6px'}}>3. Какое основание связывает опоры?</h3><div style={grid}>{state.reasons.map(r=><button type="button" key={r.id} data-tas-button="secondary" data-bridge-reason={r.id} disabled={disabled||!claim} aria-pressed={reason===r.id} style={cardButton(reason===r.id)} onClick={()=>setReason(r.id)}>{cardText(r.label)}</button>)}</div></div></>}
    {claim&&<details data-bridge-selection style={{...box,padding:'8px 10px'}}><summary style={{cursor:'pointer',lineHeight:1.55,minHeight:36}}>Проверить выбор · опор: {premises.length} · {reason?'основание выбрано':'основание не выбрано'}</summary><p style={{margin:'8px 0'}}><strong>Утверждение:</strong> {math(label(claim))}</p>{premises.length>0&&<ul style={{margin:'6px 0',paddingInlineStart:20}}>{premises.map(i=><li key={i}>{math(label(i))}</li>)}</ul>}{reason&&<p style={{margin:'8px 0'}}><strong>Основание:</strong> {math(reasonLabel(reason))}</p>}</details>}
    <div style={buttons}><button type="button" data-tas-button="primary" style={action} disabled={disabled||!claim||!reason} onClick={()=>move('prove')}>Проверить связь</button><button type="button" data-tas-button="secondary" style={action} disabled={disabled} onClick={()=>move('hint')}>Подсказка</button>
     <button type="button" data-tas-button="primary" style={action} disabled={disabled||goalsDone!==config.goalCount} onClick={()=>move('finish')}>Завершить мост</button></div>
   </section>}
   {state.feedback&&<div role="status" data-bridge-outcome={state.lastOutcome??''} style={{...box,borderInlineStart:'4px solid var(--tas-accent)'}}>{state.lastOutcome==='wrong'&&<strong>Связь пока не обоснована. </strong>}{math(state.feedback)}</div>}
   {state.completed&&<p role="status" style={box}>Мост построен. Все цели доказаны! Ошибки: {state.mistakes}. Подсказки: {state.hintsUsed}. Результат тренировочный.</p>}
   {state.moves>=limits.moves&&!state.completed&&<p>Лимит ходов достигнут. Обсуди доказательство с преподавателем.</p>}
  </>}
  {limit&&<p role="status">Достигнут лимит истории. Обсуди следующий шаг с преподавателем.</p>}
  {error&&<div role="alert" style={box}>{error}<div style={{...buttons,marginTop:8}}>
   {pending&&<button type="button" data-tas-button="secondary" style={action} disabled={busy||!available} onClick={()=>void apply(pending)}>Повторить отправку</button>}
   <button type="button" data-tas-button="secondary" style={action} disabled={busy||!reader} onClick={()=>void reload()}>Обновить мост</button></div></div>}
  {readOnly&&state&&!state.completed&&<p>Только просмотр.</p>}
 </section>;
}
