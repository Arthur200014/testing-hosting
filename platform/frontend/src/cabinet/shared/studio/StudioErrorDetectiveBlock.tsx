import type {StudioNativePlayerRuntime} from './StudioNativePlayerRuntime';
import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {PracticeMath} from '../practice/math';
import type {DetectiveChecker,DetectiveCommand,DetectiveProgress,DetectiveProgressReader,StudioDetective,StudioVisibleDetective} from './detective-model';

const card:CSSProperties={minWidth:0,padding:'clamp(16px,4vw,28px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',display:'grid',gap:16,overflowWrap:'anywhere'};
const row:CSSProperties={display:'flex',alignItems:'center',flexWrap:'wrap',gap:8};
const field:CSSProperties={padding:'12px 16px',border:'1px solid var(--tas-line)',borderRadius:12,background:'var(--tas-surface-raised,var(--tas-dialog))',overflowWrap:'anywhere'};
const button:CSSProperties={minHeight:44,maxWidth:'100%',whiteSpace:'normal',overflowWrap:'anywhere',lineHeight:1.45};
const math=(s:string):ReactNode=>s.split(/(\$[^$\n]+\$)/g).map((part,i)=>part.startsWith('$')&&part.endsWith('$')?<PracticeMath key={i} latex={part.slice(1,-1)}/>:part);
const phases=['find','classify','repair','review'] as const;
const names=['Найти','Объяснить','Исправить','Проверить'];
type Props={runtime:StudioNativePlayerRuntime;block:StudioDetective|StudioVisibleDetective;checker?:DetectiveChecker;reader?:DetectiveProgressReader;readOnly?:boolean;onAnnotationScene?:(index:number)=>void};

/** Static teacher author preview does not use or show the private rubric.
 * Only assigned, authenticated students can run the durable reducer. */
export function StudioErrorDetectiveBlock({block,checker,reader,readOnly,onAnnotationScene,runtime}:Props){
 if('rubric' in block)return <section data-studio-block="error-detective" aria-label="Детектив ошибок" style={card}>
  <header><h2 style={{margin:0}}>{block.config.title}</h2><p>Предпросмотр учителя · {block.config.cases.length} дел</p></header>
  <p>Ученик последовательно находит неверную строку, определяет причину и собирает исправление. Проверка доступна в персональном назначении.</p>
  {block.config.cases.map(item=><details key={item.id} style={field}><summary>{math(item.statement)}</summary><ol>{item.steps.map(step=><li key={step.id}>{math(step.label)}</li>)}</ol><p>{math(item.repairPrompt)}</p></details>)}
 </section>;
 return <DetectivePlayer key={block.id} block={block} reader={reader} checker={checker} readOnly={readOnly} onAnnotationScene={onAnnotationScene} runtime={runtime}/>;
}
function DetectivePlayer({block,reader,checker,readOnly,onAnnotationScene,runtime}:Omit<Props,'block'>&{block:StudioVisibleDetective}){
 const {studioFeedback,detectiveMaximumMoves,detectiveRequestBytes,readDetectiveState}=runtime;
 const {config}=block;
 const [progress,setProgress]=useState<DetectiveProgress|null>(null);
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [historyLimit,setHistoryLimit]=useState(false);
 const [pending,setPending]=useState<DetectiveCommand|null>(null);
 const active=useRef<AbortController|null>(null),read=useRef(reader),check=useRef(checker),annotation=useRef(onAnnotationScene);read.current=reader;check.current=checker;annotation.current=onAnnotationScene;
 const loading=useRef(false);
 async function reload(){
  if(loading.current||!read.current)return;
  loading.current=true;const c=new AbortController();active.current=c;setBusy(true);setError('');
  try{
   const next=await read.current(block.id,c.signal);
   if(!c.signal.aborted){setProgress(next);setPending(null);setSelected([]);setHistoryLimit(false);}
  }catch{if(!c.signal.aborted)setError('Не удалось получить состояние расследования.');}
  finally{if(!c.signal.aborted){loading.current=false;active.current=null;setBusy(false);}}
 }
 useEffect(()=>{
  if(reader)void reload();
  return()=>{active.current?.abort();loading.current=false;};
 },[block.id,config.title,config.caseCount,!!reader]);
 const state=progress?.state;
 const canPlay=!!checker&&!readOnly&&!!state&&!state.completed&&state.moves<detectiveMaximumMoves;
 async function apply(command:DetectiveCommand){
  if(loading.current||!canPlay||!progress||!check.current||state?.caseId!==command.caseId)return;
  const history=[...progress.history,command];
  if(new TextEncoder().encode(JSON.stringify({commands:history})).length>detectiveRequestBytes){setHistoryLimit(true);return;}
  setHistoryLimit(false);
  const sound=studioFeedback.begin({mechanic:'detective',blockId:block.id,operationId:command.operationId,command:command.kind,previousCount:state.moves,server:!!check.current});
  loading.current=true;const c=new AbortController();active.current=c;setPending(command);setBusy(true);setError('');
  try{
   const next=readDetectiveState(await check.current(block.id,history,c.signal),config);
   if(next.moves!==history.length)throw Error('Несовместимый ход.');
   if(!c.signal.aborted){
    setProgress({history,state:next});setPending(null);studioFeedback.confirm(sound,next.moves,next.lastOutcome);
    if(next.phase!==state.phase||next.caseId!==state.caseId)setSelected([]);
   }
  }catch{if(!c.signal.aborted)setError('Не удалось подтвердить ход. Повтори отправку или обнови состояние.');}
  finally{studioFeedback.cancel(sound);if(!c.signal.aborted){loading.current=false;active.current=null;setBusy(false);}}
 }
 function move(kind:DetectiveCommand['kind'],data:Pick<DetectiveCommand,'choice'|'tokenIds'>={}){
  if(!state?.caseId||pending||loading.current)return;
  void apply({operationId:crypto.randomUUID(),caseId:state.caseId,kind,...data});
 }
 const disabled=!canPlay||busy||!!pending;
 const phaseIndex=state?.completed?4:state?phases.indexOf(state.phase as typeof phases[number]):0;
 const caseNumber=Math.min(config.caseCount,(state?.completedCases.length??0)+(state?.phase==='review'||state?.completed?0:1));
 useEffect(()=>{if(state)annotation.current?.(Math.max(0,caseNumber-1));},[!!state,caseNumber]);
 const selectedToken=(id:string)=>state?.tokens.find(t=>t.id===id);
 return <section data-studio-block="error-detective" data-detective-phase={state?.phase??'loading'} aria-label="Детектив ошибок" style={card}>
  <header style={{display:'grid',gap:6}}>
   <div style={{...row,justifyContent:'space-between',color:'var(--tas-muted)',fontSize:'.875em'}}><span>ДЕЛО {caseNumber} / {config.caseCount}</span><span>{state?.completedCases.length??0} раскрыто</span></div>
   <h2 style={{margin:0}}>{config.title}</h2>
   <progress aria-label="Дела раскрыты" max={config.caseCount} value={state?.completedCases.length??0} style={{width:'100%',accentColor:'var(--tas-accent)'}}/>
  </header>
  {state&&!state.completed&&<ol aria-label="Этапы расследования" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(110px,1fr))',gap:6,listStyle:'none',padding:0,margin:0}}>
   {names.map((name,i)=><li key={name} aria-current={i===phaseIndex?'step':undefined} style={{...field,padding:'8px 10px',borderColor:i===phaseIndex?'var(--tas-accent)':'var(--tas-line)',fontWeight:i===phaseIndex?700:400}}>{i<phaseIndex?'✓':i+1} {name}</li>)}
  </ol>}
  {!state&&!error&&<p role="status">{reader?'Загружаем дело…':'Расследование доступно после назначения ученику.'}</p>}
  {state?.statement&&<div style={{...field,fontSize:'clamp(18px,2.4vw,24px)',fontWeight:650}}>{math(state.statement)}</div>}
  {state?.identifiedStep&&<div style={field}><small>Найдена неверная строка</small><p style={{margin:'6px 0 0'}}>{math(state.identifiedStep)}</p>{state.diagnosedError&&<strong>Причина: {math(state.diagnosedError)}</strong>}</div>}
  {state&&<h3 style={{fontSize:'clamp(17px,2vw,20px)',margin:0}}>{math(state.prompt)}</h3>}
  {(state?.phase==='find'||state?.phase==='classify')&&<div style={{display:'grid',gap:8}}>
   {state.choices.map((item,index)=><button type="button" key={item.id} data-detective-choice={item.id} data-tas-button="secondary" disabled={disabled} onClick={()=>move(state.phase==='find'?'find':'classify',{choice:item.id})}
    style={{...button,textAlign:'left',display:'flex',alignItems:'center',gap:12,padding:'12px 16px',fontSize:'clamp(16px,2vw,21px)'}}><span aria-hidden="true" style={{color:'var(--tas-muted)',fontVariantNumeric:'tabular-nums'}}>{String(index+1).padStart(2,'0')}</span><span>{math(item.label)}</span></button>)}
  </div>}
  {state?.phase==='repair'&&<>
   <div style={{...field,display:'grid',gap:8}} aria-label="Собранное исправление">
    <strong>Собранная строка</strong>
    {selected.length===0&&<span style={{color:'var(--tas-muted)'}}>Выбирай карточки снизу в нужном порядке.</span>}
    <ol style={{...row,margin:0,padding:0,listStyle:'none'}}>
     {selected.map((id,i)=><li key={id}><button type="button" data-tas-button="secondary" data-detective-remove={id} style={button} disabled={disabled} aria-label={'Убрать карточку '+(i+1)+': '+selectedToken(id)?.label} onClick={()=>setSelected(old=>old.filter(t=>t!==id))}>{math(selectedToken(id)?.label??'')} ×</button></li>)}
    </ol>
   </div>
   <div style={row} aria-label="Карточки для исправления">{state.tokens.map(token=><button type="button" key={token.id} data-tas-button="secondary" data-detective-token={token.id} disabled={disabled||selected.includes(token.id)||selected.length>=12} style={{...button,fontSize:'clamp(17px,2.5vw,25px)',padding:'12px 16px'}} onClick={()=>setSelected(old=>[...old,token.id])}>{math(token.label)}</button>)}</div>
   <div style={row}><button type="button" data-tas-button="primary" style={button} disabled={disabled||selected.length<2} onClick={()=>move('repair',{tokenIds:[...selected]})}>Проверить исправление</button><button type="button" data-tas-button="secondary" disabled={disabled||selected.length===0} style={button} onClick={()=>setSelected([])}>Очистить строку</button></div>
  </>}
  {state?.feedback&&<div role="status" data-detective-outcome={state.lastOutcome??''} style={{...field,borderInlineStart:'4px solid var(--tas-accent)'}}>{state.lastOutcome==='wrong'&&<strong>Пока не получилось. </strong>}{math(state.feedback)}</div>}
  {state?.phase==='review'&&<button type="button" data-tas-button="primary" disabled={disabled} style={button} onClick={()=>move('continue')}>{state.completedCases.length===config.caseCount?'Завершить расследование':'Открыть следующее дело'}</button>}
  {state&&!state.completed&&state.phase!=='review'&&<button type="button" data-tas-button="secondary" disabled={disabled} style={{...button,justifySelf:'start'}} onClick={()=>move('hint')}>Подсказка</button>}
  {state?.completed&&<p role="status" style={field}>Все дела раскрыты! Ошибки: {state.mistakes}. Подсказки: {state.hintsUsed}. Результат тренировочный, не влияет на оценку.</p>}
  {state&&!state.completed&&state.moves>=detectiveMaximumMoves&&<p role="status">Лимит ходов достигнут. Обсуди решение с преподавателем.</p>}
  {historyLimit&&<p role="status">Достигнут лимит размера истории. Попробуй более короткое исправление или обсуди дальнейшие шаги с преподавателем.</p>}
  {error&&<div role="alert" style={field}>{error}<div style={{...row,marginTop:8}}>
   {pending&&<button type="button" data-tas-button="secondary" disabled={busy||!canPlay} style={button} onClick={()=>void apply(pending)}>Повторить отправку</button>}
   <button type="button" data-tas-button="secondary" disabled={busy||!reader} style={button} onClick={()=>void reload()}>Обновить состояние</button>
  </div></div>}
  {state&&!state.completed&&readOnly&&<p style={{color:'var(--tas-muted)'}}>Только просмотр.</p>}
 </section>;
}
