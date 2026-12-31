import {useEffect,useRef,useState,type CSSProperties,type ReactNode,type DragEvent} from 'react';
import {PracticeMath} from '../practice/math';
import type {StudioNativePlayerRuntime} from './StudioNativePlayerRuntime';
import type {SortCardState,SortChecker,SortCommand,SortProgress,SortReader,StudioMathSort,StudioVisibleMathSort} from './math-sort-model';
const panel:CSSProperties={minWidth:0,padding:'clamp(16px,3vw,24px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',display:'grid',gap:16,overflowWrap:'anywhere'};
const grid:CSSProperties={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,180px),1fr))',gap:10};
const box:CSSProperties={minWidth:0,padding:12,border:'1px solid var(--tas-line)',borderRadius:10,background:'var(--tas-surface-raised,var(--tas-dialog))'};
const buttons:CSSProperties={display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'};
const action:CSSProperties={minHeight:44,maxWidth:'100%',whiteSpace:'normal',overflowWrap:'anywhere',lineHeight:1.45};
const math=(s:string):ReactNode=>s.split(/(\$[^$\n]+\$)/g).map((part,i)=>part.startsWith('$')&&part.endsWith('$')?<PracticeMath key={i} latex={part.slice(1,-1)}/>:part);
const cardText=(s:string)=><span style={{display:'block',minWidth:0,overflowWrap:'break-word',whiteSpace:'normal'}}>{math(s)}</span>;
const cardStyle=(selected=false):CSSProperties=>({...action,display:'block',textAlign:'left',padding:12,border:'2px solid '+(selected?'var(--tas-accent)':'var(--tas-line)'),borderRadius:10,width:'100%',background:selected?'var(--tas-selected)':'var(--tas-surface-raised,var(--tas-surface))',fontSize:'clamp(16px,2.1vw,20px)'});
type Props={runtime:StudioNativePlayerRuntime;block:StudioMathSort|StudioVisibleMathSort;reader?:SortReader;checker?:SortChecker;readOnly?:boolean;onAnnotationScene?:(index:number|null)=>void};
export function StudioMathSortBlock({block,...props}:Props){
 if('rubric' in block)return <section aria-label="Математическая сортировка" data-studio-block="math-sort" style={panel}>
  <header><small>ПРЕДПРОСМОТР ИГРЫ</small><h2 style={{margin:0}}>{block.config.title}</h2></header><div>{math(block.config.instruction)}</div>
  <div data-sort-deck style={grid}>{block.config.cards.map(c=><div style={box} key={c.id}>{math(c.label)}</div>)}</div>
  <div style={grid}>{block.config.buckets.map(b=><div data-sort-bucket={b.id} style={box} key={b.id}><strong>{math(b.label)}</strong><p>{math(b.criterion)}</p></div>)}</div>
  <small>{block.config.mode==='all'?'Выберите все подходящие свойства.':'Достаточно одной разрешённой категории.'} Проверка и сохранение доступны в назначенном уроке.</small>
 </section>;
 return <SortPlayer key={block.id} block={block} {...props}/>;
}
function SortPlayer({block,runtime,reader,checker,readOnly,onAnnotationScene}:Omit<Props,'block'>&{block:StudioVisibleMathSort}){
 const {mathSortLimits:limits,readSortState,studioFeedback}=runtime,{config}=block;
 const [progress,setProgress]=useState<SortProgress|null>(null),[selection,setSelection]=useState<{card:string;buckets:string[]}|null>(null),[compact,setCompact]=useState(false);
 useEffect(()=>{const query=window.matchMedia('(max-width: 560px)'),update=()=>setCompact(query.matches);update();query.addEventListener('change',update);return()=>query.removeEventListener('change',update);},[]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[newlyPlaced,setNewlyPlaced]=useState(''),[limit,setLimit]=useState(false),[pending,setPending]=useState<SortCommand|null>(null),[over,setOver]=useState('');
 const inflight=useRef<AbortController|null>(null),dragging=useRef(''),read=useRef(reader),check=useRef(checker),annotation=useRef(onAnnotationScene);
 read.current=reader;check.current=checker;annotation.current=onAnnotationScene;
 async function reload(){
  if(inflight.current||!read.current)return;
  const controller=new AbortController();inflight.current=controller;setBusy(true);setError('');setLimit(false);
  try{const next=await read.current(block.id,controller.signal);if(!controller.signal.aborted){setProgress(next);setPending(null);setSelection(null);setNewlyPlaced('');}}
  catch{if(!controller.signal.aborted)setError('Не удалось восстановить сортировку.');}
  finally{if(inflight.current===controller){inflight.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 useEffect(()=>{if(reader)void reload();return()=>{inflight.current?.abort();inflight.current=null;dragging.current='';};},[block.id,config.title,config.mode,config.cardCount,config.bucketCount,!!reader]);
 const state=progress?.state,history=progress?.history??[];
 useEffect(()=>{annotation.current?.(state?0:null);},[!!state]);
 const placed=state?.cards.filter(c=>c.phase==='placed').length??0,available=!!checker&&!readOnly&&!!state&&!state.completed&&state.moves<limits.moves,disabled=!available||busy||!!pending;
 const selected=state?.cards.find(c=>c.id===selection?.card&&c.phase==='unplaced'),compactActive=compact&&!!selected;
 async function apply(command:SortCommand){
  if(!available||inflight.current||!progress||!check.current)return;
  const next=[...history,command];if(new TextEncoder().encode(JSON.stringify({commands:next})).length>limits.requestBytes){setLimit(true);return;}
  const ticket=studioFeedback.begin({mechanic:'math-sort',blockId:block.id,operationId:command.operationId,command:command.kind,previousCount:progress.state.moves,server:!!check.current});
  const controller=new AbortController();inflight.current=controller;setPending(command);setBusy(true);setError('');setLimit(false);setNewlyPlaced('');
  try{
   const result=readSortState(await check.current(block.id,next,controller.signal),config);
   if(result.moves!==next.length||result.moves!==progress.state.moves+1)throw Error('Несовместимый ход.');
   if(!controller.signal.aborted){setProgress({history:next,state:result});setPending(null);studioFeedback.confirm(ticket,result.moves,result.lastOutcome);if(command.kind==='place'&&result.lastOutcome==='correct')setNewlyPlaced(command.cardId!);if(command.kind==='place'||command.kind==='finish')setSelection(null);}
  }catch{if(!controller.signal.aborted)setError('Ход не подтверждён. Повтори отправку или обнови сортировку.');}
  finally{studioFeedback.cancel(ticket);if(inflight.current===controller){inflight.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 function move(command:Omit<SortCommand,'operationId'>){if(!disabled&&!inflight.current)void apply({operationId:crypto.randomUUID(),...command});}
 function selectCard(cardId:string){if(!disabled)setSelection(old=>old?.card===cardId?null:{card:cardId,buckets:[]});}
 function chooseBucket(cardId:string,bucketId:string){
  if(disabled||!state?.cards.some(c=>c.id===cardId&&c.phase==='unplaced')||!state.buckets.some(b=>b.id===bucketId))return;
  if(state.mode==='one-of'){move({kind:'place',cardId,bucketIds:[bucketId]});return;}
  setSelection(old=>old?.card===cardId?{card:cardId,buckets:old.buckets.includes(bucketId)?old.buckets.filter(x=>x!==bucketId):[...old.buckets,bucketId]}:{card:cardId,buckets:[bucketId]});
 }
 function startDrag(event:DragEvent<HTMLButtonElement>,cardId:string){
  // Do not insert the selected-card panel during dragstart: that would
  // move every basket under the pointer. Commit selection only on drop.
  if(disabled){event.preventDefault();return;}dragging.current=cardId;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',cardId);
 }
 function drop(event:DragEvent<HTMLElement>,bucketId:string){event.preventDefault();setOver('');const cardId=dragging.current;dragging.current='';if(cardId&&event.dataTransfer.getData('text/plain')===cardId)chooseBucket(cardId,bucketId);}
 const deckCard=(c:SortCardState)=><button type="button" key={c.id} data-sort-card={c.id} data-tas-button="secondary" style={cardStyle(c.id===selected?.id)} disabled={disabled} aria-pressed={c.id===selected?.id} draggable={!disabled} onDragStart={e=>startDrag(e,c.id)} onDragEnd={()=>{dragging.current='';setOver('');}} onClick={()=>selectCard(c.id)}>{cardText(c.label)}</button>;
 return <section data-studio-block="math-sort" data-sort-completed={!!state?.completed} data-sort-compact-active={compactActive} aria-label="Математическая сортировка" style={panel}>
  <header style={{display:'grid',gap:6}}><small style={{color:'var(--tas-muted)'}}>КАРТОЧКИ · {placed}/{config.cardCount}</small><h2 style={{margin:0}}>{config.title}</h2><progress aria-label="Распределённые карточки" value={placed} max={config.cardCount} style={{width:'100%',accentColor:'var(--tas-accent)'}}/></header>
  {!state&&!error&&<p role="status">{reader?'Восстанавливаем карточки…':'Доступно в персональном назначенном уроке.'}</p>}
  {state&&<>
   <div data-sort-instruction>{state.instruction.length>160?<details data-sort-rules><summary>Правила · {state.mode==='all'?'Выбери все подходящие свойства':'Выбери одну подходящую корзину'}</summary><div>{math(state.instruction)}</div></details>:math(state.instruction)}</div>
   {!state.completed&&<>
    <section aria-label="Карточки для распределения" style={{display:'grid',gap:8}}><h3 style={{margin:0}}>{compactActive?'1. Выбранная карточка':'1. Возьми карточку'}</h3>
     <p style={{margin:0,color:'var(--tas-muted)'}}>{compactActive?'Выбери корзины. Другие карточки вернутся после проверки или отмены.':'Перетащи карточку или выбери её, затем корзину.'}</p>
     <div data-sort-deck style={grid}>{state.cards.filter(c=>c.phase==='unplaced'&&(!compactActive||c.id===selected?.id)).map(deckCard)}</div>
     {selected&&<div role="status" style={{...box,borderInlineStart:'4px solid var(--tas-accent)'}}>{!compactActive&&<><strong>Выбрана карточка: </strong>{math(selected.label)}</>}<div style={{...buttons,marginTop:8}}><button type="button" data-tas-button="secondary" style={action} disabled={disabled} onClick={()=>move({kind:'hint',cardId:selected.id})}>Подсказка</button><button type="button" data-tas-button="secondary" style={action} disabled={disabled} onClick={()=>setSelection(null)}>Отменить выбор</button></div></div>}
     {!state.cards.some(c=>c.phase==='unplaced')&&placed<config.cardCount&&<p>Осталось исправить ошибки в карточках ниже.</p>}
    </section>
   </>}
   <section aria-label="Математические корзины" style={{display:'grid',gap:8}}><h3 style={{margin:0}}>{state.completed?'Распределённые карточки':'2. Распредели по корзинам'}</h3>
    {!state.completed&&<p style={{margin:0}}>{state.mode==='all'?'Отметь все подходящие свойства одной карточки, затем проверь полный набор.':'Выбери один подходящий способ или тип. В корзине может быть много карточек.'}</p>}
    <div style={grid}>{state.buckets.map(b=>{const marked=selection?.buckets.includes(b.id)??false,inside=state.cards.filter(c=>c.phase==='placed'&&c.placedBucketIds.includes(b.id));return <section key={b.id} data-sort-bucket={b.id} data-sort-over={over===b.id} aria-label={b.label} style={{...box,border:`2px ${over===b.id?'solid':'dashed'} ${over===b.id||marked?'var(--tas-accent)':'var(--tas-line)'}`,minHeight:155,display:'grid',alignContent:'start',gap:8}}
      onDragOver={e=>{if(!disabled&&dragging.current){e.preventDefault();e.dataTransfer.dropEffect='move';setOver(b.id);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setOver('');}} onDrop={e=>drop(e,b.id)}>
     <header><strong>{math(b.label)}</strong><p style={{margin:'4px 0',color:'var(--tas-muted)'}}>{math(b.criterion)}</p></header>
     {!state.completed&&<button type="button" data-sort-target={b.id} data-tas-button="secondary" style={{...action,width:'100%',border:marked?'2px solid var(--tas-accent)':undefined}} aria-pressed={state.mode==='all'?marked:undefined} disabled={disabled||!selected} onClick={()=>selected&&chooseBucket(selected.id,b.id)}>{state.mode==='all'?(marked?'✓ Выбрано':'Выбрать свойство'):'Положить сюда'}</button>}
     <small>{inside.length?`${inside.length} карточек`:'Пока пусто'}</small><div style={{display:'grid',gap:6}}>{!compactActive&&inside.map(c=><div key={c.id} data-sort-placed={c.id} data-sort-new={c.id===newlyPlaced||undefined} style={{...box,fontSize:16}}>✓ {math(c.label)}</div>)}</div>
    </section>;})}</div>
    {state.mode==='all'&&selected&&<button type="button" data-sort-check="" data-tas-button="primary" disabled={disabled||!selection?.buckets.length} style={{...action,justifySelf:'start'}} onClick={()=>move({kind:'place',cardId:selected.id,bucketIds:[...selection!.buckets]})}>Проверить выбранные свойства · {selection?.buckets.length??0}</button>}
   </section>
   {state.cards.some(c=>c.phase==='remedial')&&<section aria-label="Коррекция ошибок" style={{display:'grid',gap:8}}><h3 style={{margin:0}}>Исправь и верни карточку</h3>{state.cards.filter(c=>c.phase==='remedial'&&c.remediation).map(c=><article key={c.id} data-sort-remedial={c.id} style={{...box,borderInlineStart:'4px solid var(--tas-accent)',display:'grid',gap:8}}><strong>{math(c.label)}</strong><div>{math(c.remediation!.prompt)}</div><div style={grid}>{c.remediation!.choices.map(x=><button type="button" key={x.id} data-sort-correction={x.id} data-tas-button="secondary" disabled={disabled} style={cardStyle()} onClick={()=>move({kind:'correct',cardId:c.id,choiceId:x.id})}>{cardText(x.label)}</button>)}</div>{c.feedback&&<div>{math(c.feedback)}</div>}<button type="button" data-tas-button="secondary" style={{...action,justifySelf:'start'}} disabled={disabled} onClick={()=>move({kind:'hint',cardId:c.id})}>Подсказка к исправлению</button></article>)}</section>}
   {state.feedback&&<div role="status" data-sort-outcome={state.lastOutcome??''} style={{...box,borderInlineStart:'4px solid var(--tas-accent)'}}>{state.lastOutcome==='wrong'&&<strong>Попробуй ещё раз. </strong>}{math(state.feedback)}</div>}
   {!state.completed&&<button type="button" data-tas-button="primary" style={{...action,justifySelf:'start'}} disabled={disabled||placed!==config.cardCount} onClick={()=>move({kind:'finish'})}>Завершить сортировку</button>}
   {state.completed&&<div role="status" style={box}><strong>Все карточки распределены!</strong><p>Ошибки: {state.mistakes} · Подсказки: {state.hintsUsed}. Результат тренировочный.</p></div>}
   {state.moves>=limits.moves&&!state.completed&&<p>Лимит ходов достигнут. Обсуди сортировку с преподавателем.</p>}
  </>}
  {limit&&<p role="status">Достигнут лимит истории. Обсуди следующий шаг с преподавателем.</p>}
  {error&&<div role="alert" style={box}>{error}<div style={{...buttons,marginTop:8}}>{pending&&<button type="button" data-tas-button="secondary" style={action} disabled={busy||!available} onClick={()=>void apply(pending)}>Повторить отправку</button>}<button type="button" data-tas-button="secondary" style={action} disabled={busy||!reader} onClick={()=>void reload()}>Обновить сортировку</button></div></div>}
  {readOnly&&state&&!state.completed&&<p>Только просмотр.</p>}
 </section>;
}
