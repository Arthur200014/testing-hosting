import {useEffect,useId,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {Button} from '../Button';
import {DataNumber} from '../data-motion';
import {TasSelect} from '../TasSelect';
import {RouteTabs,RouteTabPanel} from '../RouteTabs';
import {LoadingState,ErrorState,useReadReveal} from '../ReadState';
import {PracticeMath} from './math';
import {PracticeStatement} from './practice-statement';
declare const __TAS_TEACHER_BUILD__:boolean;
import {parseTypedProofSelection,readTypedProofResponse,type TypedProofTask,type TypedProofReader} from './practice-typed-proof-export';
import {BankChoices,useBankTopics} from './BankChoices';
import {practiceTextBoundary} from './practice-text';
import {StudioModuleGate} from '../StudioModuleGate';
import {OrderedTableAnswer,OrderedTableReveal} from './OrderedTableAnswer';
import {blankOrderedTable,validateOrderedTable,type OrderedTableRows} from './practice-ordered-table';
import {groupPracticeNumbers,practiceNumberLabel,practicePresetPlan,practiceTaxonomyOptions} from './practice-presets';
import {initialPracticeBank,practiceContextScope,resolvePracticeTrack,type PracticeContext} from './practice-context';
export type {PracticeContext} from './practice-context';
import {createPracticeApi,practiceAttachmentKind,practiceAssetAccept,practiceVariantErrorMessage,practiceAnswerLimit,practiceAnswerForCheck,type AssetRef,type Block,type Catalog,type Page,type PracticeApi,type PracticeRole,type PracticeTransport,type Selection,type Task,type TaskRef,type SkillTrainerId,type Topic,type Track,type VariantDetail,type VariantInput} from './practice-api';

const loadTrainers=()=>import('./PracticeTrainers');
const loadOwnerMaintenance=(typeof __TAS_TEACHER_BUILD__==='undefined'||__TAS_TEACHER_BUILD__)?()=>import('./PracticeOwnerMaintenance'):null;
function DeferredTrainers({accountScope,initialTrainer,onClose}:{accountScope?:string;initialTrainer?:SkillTrainerId;onClose?:()=>void}){return <StudioModuleGate label="тренажёры" load={loadTrainers} render={({PracticeTrainers})=><PracticeTrainers accountScope={accountScope} initialTrainer={initialTrainer} onClose={onClose}/>}/>;}
const tabs=[{id:'constructor',label:'Конструктор'},{id:'variants',label:'Варианты'},{id:'bank',label:'Банк задач'},{id:'skills',label:'Навыки'}] as const;
type Tab=typeof tabs[number]['id'];
const layout:CSSProperties={display:'grid',gap:12,minWidth:0};
const row:CSSProperties={display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',minWidth:0};
const panel:CSSProperties={...layout,gap:12,padding:'clamp(14px, 1.5vw, 20px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,20px)',background:'var(--tas-surface)' ,color:'var(--tas-ink)',overflowWrap:'anywhere'};
const field:CSSProperties={minHeight:44,width:'100%',maxWidth:'100%',minWidth:0,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',background:'var(--tas-field,var(--tas-surface))',color:'var(--tas-ink)',padding:'9px 12px',font:'inherit',boxSizing:'border-box'};
const quiet:CSSProperties={margin:0,color:'var(--tas-muted)',fontSize:'0.92rem',lineHeight:1.55};
const h2:CSSProperties={margin:0,fontSize:'1.28rem',lineHeight:1.3,letterSpacing:'-.015em'};
const cardGrid:CSSProperties={...layout,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))'};
const title=(t:Track)=>[t.exam,t.subject].filter(Boolean).join(' · ');
const trackKey=(t:Track)=>JSON.stringify([t.exam,t.subject]);
const sameTrack=(a:Track,b:Track)=>trackKey(a)===trackKey(b);
const countLabel=(n:number)=>n+' задач';
function Btn({primary=false,selected=false,children,style,...rest}:Omit<React.ComponentProps<typeof Button>,'variant'>&{primary?:boolean;selected?:boolean}){
 return <Button variant={primary?'primary':'secondary'} {...rest} style={{minHeight:44,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',padding:'8px 14px',background:primary?'var(--tas-primary)':selected?'var(--tas-selected)':'var(--tas-surface-strong,var(--tas-surface))',color:primary?'var(--tas-primary-ink)':selected?'var(--tas-selected-ink,var(--tas-ink))':'var(--tas-ink)',font:'inherit',fontWeight:600,whiteSpace:'normal',cursor:rest.disabled?'default':'pointer',opacity:rest.disabled?.55:1,...style}}>{children}</Button>;
}
function Panel({children,style,...rest}:React.HTMLAttributes<HTMLElement>){return <section {...rest} style={{...panel,...style}}>{children}</section>}
function Select({label,value,onChange,options,className=''}:{label:string;value:string;onChange:(value:string)=>void;options:{value:string;label:string}[];className?:string}){return <div className={'practice-select '+className}><TasSelect aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</TasSelect></div>}
function Empty({children}:{children:ReactNode}){return <Panel><p style={quiet}>{children}</p></Panel>}
function Heading({children,action}:{children:ReactNode;action?:ReactNode}){return <div style={{...row,justifyContent:'space-between'}}><h2 style={h2}>{children}</h2>{action}</div>}
type Read<T>={phase:'loading'}|{phase:'error';retry:()=>void}|{phase:'ready';value:T};
function useRead<T>(key:string,read:(signal:AbortSignal)=>Promise<T>):Read<T>{
 const [retry,setRetry]=useState(0),[result,setResult]=useState<{key:string;attempt:number;data:Read<T>}|null>(null);
 const loader=useRef(read);loader.current=read;
 useEffect(()=>{const abort=new AbortController();loader.current(abort.signal).then(value=>{if(!abort.signal.aborted)setResult({key,attempt:retry,data:{phase:'ready',value}})},()=>{if(!abort.signal.aborted)setResult({key,attempt:retry,data:{phase:'error',retry:()=>setRetry(n=>n+1)}})});return()=>abort.abort()},[key,retry]);
 return result?.key===key&&result.attempt===retry?result.data:{phase:'loading'};
}
function ReadView<T>({state,children,variant='compact'}:{state:Read<T>;children:(value:T)=>ReactNode;variant?:'compact'|'list'|'cards'}){
 const container=useRef<HTMLDivElement>(null);useReadReveal(state.phase,container);
 if(state.phase==='loading')return <LoadingState variant={variant}>Загрузка…</LoadingState>;
 if(state.phase==='error')return <Panel><ErrorState>Не удалось загрузить данные. Попробуйте ещё раз.</ErrorState><Btn onClick={state.retry}>Повторить</Btn></Panel>;
 return <div ref={container} style={{display:'contents'}}>{children(state.value)}</div>;
}
function Pager<T>({page,move}:{page:Page<T>;move:(offset:number)=>void}){return page.total>page.limit?<div style={{...row,justifyContent:'space-between'}}><Btn disabled={page.offset===0} onClick={()=>move(Math.max(0,page.offset-page.limit))}>Назад</Btn><span style={quiet}>{page.offset+1}–{Math.min(page.offset+page.limit,page.total)} из {page.total}</span><Btn disabled={page.offset+page.limit>=page.total} onClick={()=>move(page.offset+page.limit)}>Далее</Btn></div>:null}
function Search({label,value,commit}:{label:string;value:string;commit:(q:string)=>void}){
 const [draft,setDraft]=useState(value);useEffect(()=>setDraft(value),[value]);
 return <form className="practice-search" onSubmit={e=>{e.preventDefault();commit(draft.trim())}}><div className="practice-search-field"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 4.1 4.1"/></svg><input aria-label={label} placeholder={label} type="search" value={draft} maxLength={100} onChange={e=>setDraft(e.target.value)}/></div><Btn type="submit" style={{flex:'none'}}>Найти</Btn></form>
}
function FilterPopover({count,reset,children}:{count:number;reset:()=>void;children:ReactNode}){
 const [open,setOpen]=useState(false),id=useId(),anchor=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null);
 function close(restore=false){setOpen(false);if(restore)toggle.current?.focus({preventScroll:true});}
 useEffect(()=>{if(!open)return;const outside=(e:Event)=>{const target=e.target;if(target instanceof Element&&!anchor.current?.contains(target)&&!target.closest('.tas-select-popup'))setOpen(false);};document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true);return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);};},[open]);
 return <div ref={anchor} className="practice-filter-anchor" onKeyDown={e=>{if(e.key==='Escape'&&open&&!e.defaultPrevented){e.preventDefault();e.stopPropagation();close(true);}}}><Button ref={toggle} className="practice-filter-toggle" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>open?close(true):setOpen(true)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>Фильтры{count>0&&<span className="practice-filter-count" aria-label={`${count} активных фильтров`}>{count}</span>}</Button>{open&&<section id={id} role="region" aria-label="Дополнительные фильтры" className="practice-filter-panel"><div className="practice-filter-heading"><strong>Фильтры</strong><Button variant="ghost" disabled={!count} onClick={()=>{toggle.current?.focus({preventScroll:true});reset();}}>Сбросить</Button></div>{children}<Button variant="primary" className="practice-filter-done" onClick={()=>close(true)}>Готово</Button></section>}</div>
}
type BankFilter={bankIds:string[];setBankIds:(ids:string[])=>void};
function FilterFields({catalog,bankIds,difficulty,setBankIds,onDifficulty,disabled}:{catalog:Catalog;difficulty:string;onDifficulty:(v:string)=>void;disabled?:boolean}&BankFilter){
 return <><BankChoices banks={catalog.banks} bankIds={bankIds} onChange={setBankIds} disabled={disabled}/><div className="practice-filter-field"><span>Сложность</span><Select label="Сложность" value={difficulty} onChange={onDifficulty} options={[{value:'',label:'Любая сложность'},...catalog.difficulties.map(v=>({value:v,label:/^\d+$/.test(v)?'Уровень '+v:v}))]}/></div></>
}
function PracticeTabs({prefix,tab,goto}:{prefix:string;tab:Tab;goto:(t:Tab)=>void}){return <RouteTabs prefix={prefix} tabs={tabs} active={tab} select={goto} label="Разделы практики" className="practice-tabs"/>;}
type AssetOwner=Omit<Extract<AssetRef,{kind:'task'}>,'assetId'>|Omit<Extract<AssetRef,{kind:'skill'}>,'assetId'>;
function ImageBlock({api,owner,block}:{api:PracticeApi;owner:AssetOwner;block:Extract<Block,{type:'image'}>}){
 const key=JSON.stringify({...owner,assetId:block.assetId});
 const read=useRead(key,signal=>api.asset({...owner,assetId:block.assetId},signal));
 return <ReadView state={read}>{blob=><BlobImage blob={blob} alt={block.alt||'Рисунок к материалу'}/>}</ReadView>
}
function BlobImage({blob,alt}:{blob:Blob;alt:string}){const [url,setUrl]=useState('');useEffect(()=>{const src=URL.createObjectURL(blob);setUrl(src);return()=>URL.revokeObjectURL(src)},[blob]);return url?<img src={url} alt={alt} style={{display:'block',maxWidth:'100%',maxHeight:420,objectFit:'contain',margin:'12px auto',borderRadius:8}}/>:null;}
function AttachmentBlock({api,owner,block}:{api:PracticeApi;owner:AssetOwner;block:Extract<Block,{type:'attachment'}>}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const active=useRef<AbortController|null>(null),objectUrl=useRef('');
 const dispose=()=>{if(objectUrl.current){URL.revokeObjectURL(objectUrl.current);objectUrl.current='';}};
 const attachment=practiceAttachmentKind(block.alt),expectedMime=practiceAssetAccept(attachment);
 const key=JSON.stringify({...owner,assetId:block.assetId,attachment});useEffect(()=>()=>{active.current?.abort();dispose();},[key]);
 async function download(){if(active.current)return;dispose();const c=new AbortController();active.current=c;setBusy(true);setError('');try{const blob=await api.asset({...owner,assetId:block.assetId,attachment},c.signal);if(c.signal.aborted)return;if(blob.type!==expectedMime||blob.size<1||blob.size>1024*1024)throw Error('Файл недоступен.');const next=URL.createObjectURL(blob);objectUrl.current=next;const link=document.createElement('a');link.href=next;link.download=block.alt;document.body.append(link);link.click();link.remove();setTimeout(()=>{if(objectUrl.current===next)dispose();},1000);}catch{if(!c.signal.aborted)setError('Не удалось скачать файл. Повторите попытку.');}finally{if(active.current===c){active.current=null;if(!c.signal.aborted)setBusy(false);}}}
 return <div style={{...row,margin:'12px 0'}}><Btn disabled={busy} onClick={()=>void download()}>{busy?'Загружаем…':'Скачать '+block.alt}</Btn>{error&&<span role="alert" style={quiet}>{error}</span>}</div>;
}
function Blocks({blocks,api,owner,solution=false}:{blocks:Block[];api:PracticeApi;owner:AssetOwner;solution?:boolean}){
 if(solution)return <PracticeStatement blocks={blocks} solution renderAsset={block=>block.type==='attachment'?<AttachmentBlock api={api} owner={owner} block={block}/>:<ImageBlock api={api} owner={owner} block={block}/>}/>;
 return <div style={{fontSize:'1.04rem',lineHeight:1.68,overflowWrap:'anywhere',minWidth:0}}>{blocks.map((b,i)=>b.type==='text'?<span key={i} style={{whiteSpace:'pre-wrap'}}>{practiceTextBoundary(blocks[i-1],b)+b.text}</span>:b.type==='math'?<span key={i} style={{display:b.display?'block':'inline-block',maxWidth:'100%',overflowX:'auto',verticalAlign:'middle'}}><PracticeMath latex={b.latex} display={b.display}/></span>:b.type==='attachment'?<AttachmentBlock key={i} api={api} owner={owner} block={b}/>:<ImageBlock key={i} api={api} owner={owner} block={b}/>)}</div>
}
function Revealed({api,task,mode}:{api:PracticeApi;task:Task;mode:'answer'|'solution'}){
 const state=useRead(task.id+'/'+task.revision,s=>api.solution(task,s));
 return <ReadView state={state}>{value=><div style={{...layout,gap:10,padding:12,borderRadius:'var(--tas-radius-control,12px)',background:'var(--tas-surface-soft)',minWidth:0}}>{(mode==='answer'||mode==='solution')&&<><strong>Ответ</strong>{value.answer.kind==='ordered-table'?<OrderedTableReveal spec={value.answer.spec} tables={value.answer.acceptedTables}/>:<div>{value.answer.accepted.length?value.answer.accepted.join(' / '):value.answer.kind==='manual'?'Развёрнутый ответ — см. решение.':'Ответ отсутствует в источнике.'}</div>}</>}{mode==='solution'&&<><strong>Решение</strong>{value.solutions.length?value.solutions.map((sol,i)=><div key={i}>{sol.title&&<h3 style={{fontSize:'1rem',margin:'6px 0'}}>{sol.title}</h3>}<Blocks blocks={sol.blocks} solution api={api} owner={{kind:'task',id:task.id,revision:task.revision}}/></div>):<p style={quiet}>Разбор ещё не добавлен.</p>}</>}</div>}</ReadView>
}
function TaskCard({api,task,onSolve,onAdd}:{api:PracticeApi;task:Task;onSolve:()=>void;onAdd:()=>void}){
 const [reveal,setReveal]=useState<'answer'|'solution'|null>(null);
 return <Panel className="practice-task" data-practice-task={task.id}><div className="practice-task-meta"><strong style={{color:'var(--tas-accent)'}}>№ {task.number}</strong><span style={quiet}>{task.subtopic||task.topic}</span>{task.banks.length>0&&<span className="practice-task-source" style={quiet}>{[...new Set(task.banks.map(b=>b.title))].join(' · ')}</span>}</div><PracticeStatement blocks={task.statement} renderAsset={block=>block.type==='attachment'?<AttachmentBlock api={api} owner={{kind:'task',id:task.id,revision:task.revision}} block={block}/>:<ImageBlock api={api} owner={{kind:'task',id:task.id,revision:task.revision}} block={block}/>}/><div style={row}><Btn primary onClick={onSolve}>Решать</Btn><Btn type="button" selected={reveal==='answer'} onClick={()=>setReveal(v=>v==='answer'?null:'answer')}>Ответ</Btn><Btn type="button" selected={reveal==='solution'} onClick={()=>setReveal(v=>v==='solution'?null:'solution')}>Решение</Btn><Btn aria-label="Добавить похожую в конструктор" title="Добавить похожую задачу в конструктор" style={{marginLeft:'auto'}} onClick={onAdd}>＋ В вариант</Btn></div>{reveal&&<Revealed api={api} task={task} mode={reveal}/>}</Panel>
}
type Draft={answer:string;rows?:OrderedTableRows;feedback:string|null};
function SolveTask({api,task,draft,onDraft,position}:{api:PracticeApi;task:Task;draft:Draft;onDraft:(d:Draft)=>void;position?:number}){
 const {answer,feedback}=draft;const spec=task.answerKind==='ordered-table'?task.answerSpec:undefined,rows=spec?(draft.rows??blankOrderedTable(spec)):undefined;
 const setAnswer=(v:string)=>onDraft({answer:v,feedback:null});const setRows=(v:OrderedTableRows)=>onDraft({answer:'',rows:v,feedback:null});const setFeedback=(v:string|null)=>onDraft({...draft,feedback:v});
 const checkedRows=spec&&rows?validateOrderedTable(spec,rows).rows:null;const canCheck=spec?checkedRows!==null:!!answer.trim()&&answer.length<=practiceAnswerLimit(task.answerKind);
 const [busy,setBusy]=useState(false),[reveal,setReveal]=useState<'answer'|'solution'|null>(null);
 const op=useRef<AbortController|null>(null);useEffect(()=>()=>op.current?.abort(),[]);
 async function check(){if(op.current||!canCheck)return;const abort=new AbortController();op.current=abort;setBusy(true);setFeedback(null);try{const result=await api.check(task,spec&&rows?rows:practiceAnswerForCheck(task.answerKind,answer),abort.signal);if(!abort.signal.aborted)setFeedback(result.correct===null?'Нужна ручная проверка — сравните с разбором.':result.correct?'Верно!':'Пока неверно. Можно попробовать ещё раз.')}catch{if(!abort.signal.aborted)setFeedback('Не удалось проверить ответ. Попробуйте ещё раз.')}finally{if(!abort.signal.aborted){op.current=null;setBusy(false)}}}
 return <Panel><div style={row}><strong data-practice-solve-number style={{color:'var(--tas-accent)'}}>№ {position??task.number}</strong><span style={quiet}>{task.topic}{task.subtopic?' · '+task.subtopic:''}</span></div><PracticeStatement blocks={task.statement} renderAsset={block=>block.type==='attachment'?<AttachmentBlock api={api} owner={{kind:'task',id:task.id,revision:task.revision}} block={block}/>:<ImageBlock api={api} owner={{kind:'task',id:task.id,revision:task.revision}} block={block}/>}/><form style={layout} onSubmit={e=>{e.preventDefault();void check()}}>{spec&&rows?<OrderedTableAnswer spec={spec} rows={rows} onChange={setRows} disabled={busy}/>:task.answerKind==='choice'&&task.choices.length?<fieldset style={{border:0,padding:0,margin:0,...layout,gap:6}}><legend>Ваш ответ</legend>{task.choices.map((choice,i)=><label key={i} style={{...row,minHeight:44,padding:'0 10px',background:'var(--tas-surface-soft)',borderRadius:'var(--tas-radius-control,12px)'}}><input type="radio" name="practice-answer" value={choice} checked={answer===choice} disabled={busy} onChange={()=>{setAnswer(choice)}}/><span>{choice}</span></label>)}</fieldset>:task.answerKind==='manual'?<textarea aria-label="Ваше решение" placeholder="Напишите решение" value={answer} disabled={busy} maxLength={practiceAnswerLimit(task.answerKind)} onChange={e=>{setAnswer(e.target.value)}} style={{...field,minHeight:120,resize:'vertical'}}/>:<input aria-label="Ваш ответ" placeholder="Ваш ответ" value={answer} disabled={busy} maxLength={practiceAnswerLimit(task.answerKind)} onChange={e=>{setAnswer(e.target.value)}} style={field}/>}<div style={row}><Btn primary type="submit" disabled={busy||!canCheck}>{busy?'Проверяем…':'Проверить'}</Btn><Btn type="button" selected={reveal==='answer'} onClick={()=>setReveal(v=>v==='answer'?null:'answer')}>Ответ</Btn><Btn type="button" selected={reveal==='solution'} onClick={()=>setReveal(v=>v==='solution'?null:'solution')}>Решение</Btn></div></form>{feedback&&<p role="status" style={{margin:0,fontWeight:600}}>{feedback}</p>}{reveal&&<Revealed api={api} task={task} mode={reveal}/>}</Panel>
}
type Attempt={title:string;tasks:TaskRef[];index:number;returnTo:Tab;deadline?:number;drafts:Record<string,Draft>};
function Solver({api,attempt,setAttempt,close}:{api:PracticeApi;attempt:Attempt;setAttempt:(a:Attempt)=>void;close:()=>void}){
 const ref=attempt.tasks[attempt.index],draftKey=ref.id+'/'+ref.revision,state=useRead(ref.id+'/'+ref.revision,s=>api.task(ref,s));const [now,setNow]=useState(Date.now);
 useEffect(()=>{if(!attempt.deadline)return;const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t)},[attempt.deadline]);
 const seconds=attempt.deadline===undefined?null:Math.max(0,Math.ceil((attempt.deadline-now)/1000));
 return <div style={layout} data-practice-view="solve"><div style={row}><Btn onClick={close}>← Назад</Btn><strong style={{flex:'1 1 140px'}}>{attempt.title}</strong>{seconds!==null&&<span role="timer" style={{fontVariantNumeric:'tabular-nums',fontWeight:700}}>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>}</div>{seconds===0&&<p role="status" style={quiet}>Время истекло. Можно продолжить тренировку.</p>}<ReadView state={state} variant="list">{task=><SolveTask key={task.id+'/'+task.revision} api={api} task={task} position={attempt.returnTo==='variants'?attempt.index+1:undefined} draft={attempt.drafts[draftKey]??{answer:'',feedback:null}} onDraft={d=>setAttempt({...attempt,drafts:{...attempt.drafts,[draftKey]:d}})}/>}</ReadView>{attempt.tasks.length>1&&<div style={{...row,justifyContent:'space-between'}}><Btn disabled={attempt.index===0} onClick={()=>setAttempt({...attempt,index:attempt.index-1})}>← Предыдущая</Btn><span style={quiet}>{attempt.index+1} из {attempt.tasks.length}</span><Btn primary onClick={()=>attempt.index===attempt.tasks.length-1?close():setAttempt({...attempt,index:attempt.index+1})}>{attempt.index===attempt.tasks.length-1?'Завершить':'Следующая →'}</Btn></div>}</div>
}
const selectionKey=(s:Omit<Selection,'count'>)=>JSON.stringify([s.number,s.topic??'',s.subtopic??'']);

function Constructor({api,catalog,track,topics,selections,setSelections,created,bankIds,setBankIds,facetPending,facetError}:{api:PracticeApi;catalog:Catalog;track:Track;topics:Topic[];selections:Selection[];setSelections:(s:Selection[])=>void;created:(v:VariantDetail)=>void;facetPending:boolean;facetError:boolean}&BankFilter){
 const [expanded,setExpanded]=useState<string[]>([]),[difficulty,setDifficulty]=useState(''),[name,setName]=useState('Мой вариант'),[minutes,setMinutes]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const request=useRef<{input:string;id:string}|null>(null),op=useRef<AbortController|null>(null);useEffect(()=>()=>op.current?.abort(),[]);
 const total=selections.reduce((n,s)=>n+s.count,0),groups=groupPracticeNumbers(track,topics),plan=practicePresetPlan(track,topics);
 const first=plan.hasParts?practicePresetPlan(track,topics,1):null,second=plan.hasParts?practicePresetPlan(track,topics,2):null;
 const get=(s:Omit<Selection,'count'>)=>selections.find(v=>selectionKey(v)===selectionKey(s))?.count??0;
 function change(s:Omit<Selection,'count'>,delta:number,max:number){const n=Math.min(max,get(s)+delta);if(n<0||delta>0&&total>=50||busy)return;setSelections([...selections.filter(v=>selectionKey(v)!==selectionKey(s)),...(n?[{...s,count:n}]:[])]);setError('')}
 function preset(next:Selection[]|null){if(busy||!next?.length)return;setSelections(next);setError('')}
 async function create(){if(op.current||!total||!name.trim()||facetPending)return;const payload={...track,title:name.trim(),selections,...(bankIds.length?{bankIds}:{}),...(difficulty?{difficulty}:{}),...(minutes?{minutes:Number(minutes)}:{})};const serial=JSON.stringify(payload);if(!request.current||request.current.input!==serial)request.current={input:serial,id:crypto.randomUUID()};const input:VariantInput={...payload,id:request.current.id};const abort=new AbortController();op.current=abort;setBusy(true);setError('');try{const v=await api.createVariant(input,abort.signal);if(!abort.signal.aborted)created(v)}catch(e){if(!abort.signal.aborted)setError(practiceVariantErrorMessage(e))}finally{if(!abort.signal.aborted){op.current=null;setBusy(false)}}}
 const step=(s:Omit<Selection,'count'>,max:number,label:string)=><div style={{...row,gap:5,flexWrap:'nowrap'}}><Btn aria-label={'Убрать '+label} style={{padding:0,width:44}} disabled={busy||get(s)===0} onClick={()=>change(s,-1,max)}>−</Btn><strong aria-live="polite" style={{minWidth:24,textAlign:'center'}}>{get(s)}</strong><Btn aria-label={'Добавить '+label} style={{padding:0,width:44}} disabled={busy||total>=50||get(s)>=max} onClick={()=>change(s,1,max)}>+</Btn></div>;
 return <div style={layout}><div className="practice-constructor-tools"><div className="practice-presets">{plan.expected&&<Btn onClick={()=>preset(plan.full)} disabled={!plan.full||busy}>{plan.isCollection?'Полный вариант сборника':'Полный вариант'}</Btn>}{first&&second&&<><Btn disabled={!first.full||busy} onClick={()=>preset(first.full)}>Часть 1</Btn><Btn disabled={!second.full||busy} onClick={()=>preset(second.full)}>Часть 2</Btn></>}{!plan.full&&<Btn disabled={!plan.available.length||busy} onClick={()=>preset(plan.available)}>{plan.availableCount>50?'Первые 50 доступных номеров':'Все доступные номера'}</Btn>}<Btn onClick={()=>setSelections([])} disabled={busy||!total}>Очистить</Btn></div><FilterPopover count={[bankIds.length,difficulty].filter(Boolean).length} reset={()=>{setBankIds([]);setDifficulty('')}}><FilterFields catalog={catalog} bankIds={bankIds} difficulty={difficulty} setBankIds={setBankIds} onDifficulty={setDifficulty} disabled={busy}/></FilterPopover></div>{plan.expected&&plan.missing.length>0?<p role="status" style={quiet}>Для полного варианта пока не хватает заданий № {plan.missing.join(", ")}. Можно собрать тренировку из доступных номеров.</p>:!plan.expected?<p style={quiet}>Структура полного экзамена не подтверждена. Соберите тренировочный вариант из доступных номеров.</p>:null}{facetPending?<p role="status" style={quiet}>Уточняем количество задач…</p>:facetError?<p role="status" style={quiet}>Не удалось уточнить количество задач. Наличие проверится при создании.</p>:(bankIds.length||difficulty)&&<p style={quiet}>При создании проверяется наличие задач для каждого выбранного номера с учётом фильтров.</p>}<div className="practice-constructor-layout"><Panel className="practice-constructor-list"><h3 style={h2}>Задания</h3>{!groups.length&&<p style={quiet}>В этом разделе пока нет задач.</p>}{groups.map(g=>{const s={number:g.number},key=selectionKey(s),isOpen=expanded.includes(key),hasDetails=g.groups.length>1||g.groups.some(t=>t.topic!==g.label||t.parts.some(p=>p.subtopic)),label=practiceNumberLabel(g.number,g.label),aria='№ '+g.number+(g.label?' '+g.label:'');return <div key={key} className="practice-number-row" style={{...layout,gap:6}} data-practice-number={g.number}><div style={{...row,justifyContent:'space-between'}}>{hasDetails?<Btn style={{flex:'1 1 120px',minWidth:0,textAlign:'left',border:0,background:'transparent',padding:'8px 0'}} aria-label={label} aria-expanded={isOpen} onClick={()=>setExpanded(old=>isOpen?old.filter(v=>v!==key):[...old,key])}>{label} {!g.label&&<span style={quiet}>· Задач: {g.total} </span>}{isOpen?'⌃':'⌄'}</Btn>:<strong style={{flex:'1 1 120px',minWidth:0,padding:'8px 0'}}>{label}</strong>}{step(s,g.total,aria)}</div>{isOpen&&g.groups.map(topic=><div key={topic.topic} style={{...layout,gap:6,paddingLeft:8}}>{(g.groups.length>1||topic.topic!==g.label)&&<div style={{...row,justifyContent:'space-between'}}><strong style={{flex:'1 1 120px',minWidth:0,overflowWrap:'anywhere'}}>{topic.topic}</strong>{g.groups.length>1&&step({number:g.number,topic:topic.topic},topic.total,'№ '+g.number+' '+topic.topic+' (тема)')}</div>}{topic.parts.filter(t=>t.subtopic).map(t=>{const sub={number:t.number,topic:t.topic,subtopic:t.subtopic!},ambiguous=g.groups.some(other=>other!==topic&&other.parts.some(p=>p.subtopic===t.subtopic));return <div key={selectionKey(sub)} style={{...row,justifyContent:'space-between',paddingLeft:g.groups.length>1?8:0}}><span style={{flex:'1 1 120px',minWidth:0,overflowWrap:'anywhere'}}>{t.subtopic}</span>{step(sub,t.count,t.subtopic!+(ambiguous?' · '+topic.topic:''))}</div>})}</div>)}</div>})}</Panel><Panel className="practice-constructor-summary" style={{alignSelf:'start'}}><h3 style={h2}>Твой вариант</h3><div style={{fontSize:'2rem',fontWeight:700,color:'var(--tas-accent)'}}><DataNumber value={total} motionKey={'practice-constructor:'+trackKey(track)}/><span style={{...quiet,marginLeft:8}}>из 50 задач</span></div>{selections.map(s=><div key={selectionKey(s)} style={{...row,justifyContent:'space-between'}}><span style={{minWidth:0,overflowWrap:'anywhere'}}>№ {s.number}{s.topic?' · '+s.topic:''}{s.subtopic?' · '+s.subtopic:''}</span><strong>{s.count}</strong></div>)}<label>Название<input style={field} value={name} onChange={e=>setName(e.target.value)} maxLength={200} disabled={busy}/></label><Select label="Таймер" value={minutes} onChange={setMinutes} options={[{value:'',label:'Без таймера'},...['30','60','120','180','235'].map(v=>({value:v,label:v+' мин'}))]}/>{error&&<p role="alert" style={quiet}>{error}</p>}<Btn primary disabled={!total||!name.trim()||busy||facetPending} onClick={()=>void create()}>{busy?'Собираем…':'Создать вариант'}</Btn></Panel></div></div>
}
type BankMemory={number:string;scope:string;difficulty:string;search:string};
const routes=new Map<string,{tab?:Tab;bank?:BankMemory;bankIds?:string[]}>();
function remember(key:string,patch:{tab?:Tab;bank?:BankMemory;bankIds?:string[]}){if(!key)return;const next={...routes.get(key),...patch};routes.delete(key);routes.set(key,next);if(routes.size>64)routes.delete(routes.keys().next().value!);}
function Bank({api,catalog,track,topics,solve,add,context,memoryKey,bankIds,setBankIds}:{api:PracticeApi;catalog:Catalog;track:Track;topics:Topic[];solve:(t:TaskRef)=>void;add:(t:Task)=>void;context?:PracticeContext|null;memoryKey:string}&BankFilter){
 const saved=routes.get(memoryKey)?.bank;
 const groups=groupPracticeNumbers(track,topics),[number,setNumber]=useState(()=>saved&&(!saved.number||groupPracticeNumbers(track,topics).some(g=>String(g.number)===saved.number))?saved.number:initialPracticeBank(track,topics,context).number),[scope,setScope]=useState(()=>saved?.scope??initialPracticeBank(track,topics,context).scope),[showNumber,setShowNumber]=useState(false),[difficulty,setDifficulty]=useState(saved?.difficulty??''),[search,setSearch]=useState(saved?.search??''),[offset,setOffset]=useState(0);
 const options=practiceTaxonomyOptions(track,topics,number?Number(number):undefined),chosen=options.find(o=>o.value===scope);
 useEffect(()=>remember(memoryKey,{bank:{number,scope:chosen?.value??'',difficulty,search}}),[memoryKey,number,chosen?.value,difficulty,search]);
 const query={...track,...(number?{number:Number(number)}:{}),...(chosen?{topic:chosen.topic,subtopic:chosen.subtopic}:{}),bankIds,difficulty,search,offset,limit:10};
 const read=useRead(JSON.stringify(query),s=>api.tasks(query,s));
 const scoped=!!context&&!!number&&!showNumber;
 const [topicsOpen,setTopicsOpen]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(min-width:851px)').matches);
 useEffect(()=>{const media=window.matchMedia('(min-width:851px)');const sync=()=>setTopicsOpen(media.matches);media.addEventListener('change',sync);return()=>media.removeEventListener('change',sync)},[]);
 const main=<><div className="practice-toolbar"><Search label="Поиск задачи" value={search} commit={v=>{setSearch(v);setOffset(0)}}/>{!scoped&&<Select className="practice-number-select" label="Номер задачи" value={number} onChange={v=>{setNumber(v);setScope('');setOffset(0)}} options={[{value:'',label:'Все номера'},...groups.map(g=>({value:String(g.number),label:practiceNumberLabel(g.number,g.label)}))]}/>}<FilterPopover count={[!scoped&&chosen?.value,bankIds.length,difficulty].filter(Boolean).length} reset={()=>{if(!scoped)setScope('');setBankIds([]);setDifficulty('');setOffset(0)}}>{!scoped&&<div className="practice-filter-field"><span>Тема и подтема</span><Select label="Тема и подтема" value={chosen?.value??''} onChange={v=>{setScope(v);setOffset(0)}} options={[{value:'',label:'Все темы'},...options]}/></div>}<FilterFields catalog={catalog} bankIds={bankIds} difficulty={difficulty} setBankIds={v=>{setBankIds(v);setOffset(0)}} onDifficulty={v=>{setDifficulty(v);setOffset(0)}}/></FilterPopover></div><ReadView state={read} variant="list">{p=>p.items.length?<><p className="practice-result-count" role="status">Найдено: {p.total.toLocaleString('ru-RU')}</p>{p.items.map(t=><TaskCard key={t.id+'/'+t.revision} api={api} task={t} onSolve={()=>solve(t)} onAdd={()=>add(t)}/>)}<Pager page={p} move={setOffset}/></>:<Empty>По выбранным условиям задач нет.</Empty>}</ReadView></>;
 return <div className="practice-bank" style={layout}>{scoped?<div className="practice-context-split"><aside className="practice-context-side" style={{...panel,gap:12,padding:14}} aria-label="Темы номера"><div data-practice-number-context className="practice-context-number"><strong style={{fontSize:"1.04rem",lineHeight:1.35}}>{practiceNumberLabel(Number(number),groups.find(g=>String(g.number)===number)?.label??null)}</strong><Btn onClick={()=>setShowNumber(true)}>Изменить номер</Btn><Btn onClick={()=>{setShowNumber(true);setNumber('');setScope('');setOffset(0)}}>Все задачи</Btn></div><details className="practice-context-topics" style={{borderTop:"1px solid var(--tas-line)",paddingTop:12,minWidth:0}} open={topicsOpen} onToggle={e=>setTopicsOpen(e.currentTarget.open)}><summary style={{cursor:"pointer",fontWeight:600,minHeight:44,lineHeight:"44px"}}>Темы и подтемы</summary><div role="group" aria-label="Тема и подтема" style={{...layout,gap:4}}><Btn aria-pressed={!scope} selected={!scope} style={{textAlign:"left"}} onClick={()=>{setScope('');setOffset(0)}}>Все темы</Btn>{options.map(o=><Btn key={o.value} aria-pressed={scope===o.value} selected={scope===o.value} style={{textAlign:"left",overflowWrap:"anywhere"}} onClick={()=>{setScope(o.value);setOffset(0)}}>{o.label}</Btn>)}</div></details></aside><div className="practice-context-main" style={layout}>{main}</div></div>:main}</div>
}
function VariantDetailView({api,id,back,begin}:{api:PracticeApi;id:string;back:()=>void;begin:(title:string,tasks:TaskRef[],minutes?:number)=>void}){
 const state=useRead(id,s=>api.variant(id,s));return <div style={layout} data-practice-view="variant"><Btn style={{justifySelf:'start'}} onClick={back}>← К вариантам</Btn><ReadView state={state} variant="list">{v=><Panel><Heading>{v.title}</Heading><p style={quiet}>{countLabel(v.taskCount)}{v.minutes?' · '+v.minutes+' мин':''}</p><div style={row}><Btn primary disabled={!v.tasks.length} onClick={()=>begin(v.title,v.tasks,v.minutes??undefined)}>Начать вариант</Btn></div></Panel>}</ReadView></div>
}
function Variants({api,catalog,track,active,setActive,begin,construct,bankIds,setBankIds}:{api:PracticeApi;catalog:Catalog;track:Track;active:string|null;setActive:(v:string|null)=>void;begin:(title:string,tasks:TaskRef[], minutes?:number)=>void;construct:()=>void}&BankFilter){
 const [collection,setCollection]=useState(''),[difficulty,setDifficulty]=useState(''),[search,setSearch]=useState(''),[offset,setOffset]=useState(0);
 const query={...track,bankIds,collectionId:collection,difficulty,search,offset,limit:20},state=useRead(JSON.stringify(query),s=>api.variants(query,s));const collections=catalog.variantCollections.filter(v=>sameTrack(v,track));
 if(active)return <VariantDetailView api={api} id={active} back={()=>setActive(null)} begin={begin}/>;
 return <div style={layout}><Heading action={<Btn primary onClick={construct}>Создать свой</Btn>}>Готовые варианты</Heading>{collections.length>0&&<div style={cardGrid}>{collections.filter(c=>c.collectionId||c.bankId).map(c=><Panel key={c.collectionId||c.bankId}><h3 style={h2}>{c.title}</h3><p style={quiet}>{c.count} вариантов</p><Btn selected={c.collectionId?collection===c.collectionId:bankIds.length===1&&bankIds[0]===c.bankId} onClick={()=>{setCollection(c.collectionId??'');if(!c.collectionId&&c.bankId)setBankIds([c.bankId]);setOffset(0)}}>Открыть</Btn></Panel>)}</div>}{collection&&<div style={row}><Btn onClick={()=>{setCollection('');setOffset(0)}}>← Все сборники</Btn><strong>{collections.find(c=>c.collectionId===collection)?.title}</strong></div>}<div className="practice-toolbar"><Search label="Поиск варианта" value={search} commit={v=>{setSearch(v);setOffset(0)}}/><FilterPopover count={[bankIds.length,difficulty].filter(Boolean).length} reset={()=>{setBankIds([]);setDifficulty('');setOffset(0)}}><FilterFields catalog={catalog} bankIds={bankIds} difficulty={difficulty} setBankIds={v=>{setBankIds(v);setOffset(0)}} onDifficulty={v=>{setDifficulty(v);setOffset(0)}}/></FilterPopover></div><ReadView state={state} variant="cards">{p=>p.items.length?<>{[false,true].map(personal=>{const items=p.items.filter(v=>v.personal===personal);return items.length?<section key={String(personal)} style={layout}><Heading>{personal?'Мои варианты':'Варианты из банка'}</Heading><div style={cardGrid}>{items.map(v=><Panel key={v.id}><h3 style={h2}>{v.title}</h3><p style={quiet}>{countLabel(v.taskCount)}{v.year?' · '+v.year:''}{v.minutes?' · '+v.minutes+' мин':''}</p><Btn onClick={()=>setActive(v.id)}>Открыть</Btn></Panel>)}</div></section>:null})}<Pager page={p} move={setOffset}/></>:<Empty>Вариантов по выбранным условиям нет.</Empty>}</ReadView></div>
}
function SkillDetailView({api,id,back,begin,accountScope}:{api:PracticeApi;id:string;back:()=>void;begin:(title:string,tasks:TaskRef[])=>void;accountScope?:string}){
 const [trainerOpen,setTrainerOpen]=useState(false),launch=useRef<HTMLButtonElement>(null);const closeTrainer=()=>{setTrainerOpen(false);requestAnimationFrame(()=>launch.current?.focus({preventScroll:true}));};
 const state=useRead(id,s=>api.skill(id,s));return <div style={layout} data-practice-view="skill"><Btn style={{justifySelf:'start'}} onClick={back}>← К навыкам</Btn><ReadView state={state} variant="list">{skill=><><Panel><Heading>{skill.title}</Heading><p style={quiet}>{skill.category}</p><h3 style={h2}>Теория</h3>{skill.theory.length?<Blocks api={api} blocks={skill.theory} owner={{kind:'skill',id:skill.id}}/>:<p style={quiet}>Теория ещё не добавлена.</p>}</Panel>{(skill.tasks.length>0||skill.practiceTasks.length>0||skill.nativeTrainerId)&&<Panel><Heading>Тренировка</Heading>{skill.tasks.length>0&&<div style={{...row,justifyContent:'space-between'}}><span>Задания источника · {countLabel(skill.tasks.length)}</span><Btn primary onClick={()=>begin(skill.title,skill.tasks)}>Начать</Btn></div>}{skill.practiceTasks.length>0&&<div style={{...row,justifyContent:'space-between'}}><span>Практика TAS по навыку · {countLabel(skill.practiceTasks.length)}</span><Btn primary={!skill.tasks.length} onClick={()=>begin(skill.title,skill.practiceTasks)}>Решать задачи</Btn></div>}{skill.nativeTrainerId&&<div style={{...row,justifyContent:'space-between'}}><span>Тренажёр TAS · новые упражнения</span><Button ref={launch} variant="primary" disabled={trainerOpen} onClick={()=>setTrainerOpen(true)}>Начать тренажёр</Button></div>}{skill.nativeTrainerId&&trainerOpen&&<DeferredTrainers accountScope={accountScope} initialTrainer={skill.nativeTrainerId} onClose={closeTrainer}/>}</Panel>}</>}</ReadView></div>
}
function Skills({api,catalog,track,active,setActive,begin,accountScope}:{accountScope?:string;api:PracticeApi;catalog:Catalog;track:Track;active:string|null;setActive:(v:string|null)=>void;begin:(title:string,tasks:TaskRef[])=>void}){
 const [category,setCategory]=useState(''),[search,setSearch]=useState(''),[offset,setOffset]=useState(0),query={...track,category,search,offset,limit:20},state=useRead(JSON.stringify(query),s=>api.skills(query,s));
 if(active)return <SkillDetailView key={active} api={api} id={active} back={()=>setActive(null)} begin={begin} accountScope={accountScope}/>;
 return <div style={layout}><Heading>Навыки</Heading>{/математ|math/i.test(track.subject)&&<DeferredTrainers accountScope={accountScope}/>}<div className="practice-toolbar"><Select label="Категория навыка" value={category} onChange={v=>{setCategory(v);setOffset(0)}} options={[{value:'',label:'Все категории'},...catalog.skillCategories.filter(c=>sameTrack(c,track)).map(c=>({value:c.category,label:c.category}))]}/><Search label="Поиск навыка" value={search} commit={v=>{setSearch(v);setOffset(0)}}/></div><ReadView state={state} variant="cards">{p=>p.items.length?<><div style={cardGrid}>{p.items.map(s=><Panel key={s.id}><p style={quiet}>{s.category}</p><h3 style={h2}>{s.title}</h3>{s.taskCount>0&&<p>{countLabel(s.taskCount)}</p>}<Btn onClick={()=>setActive(s.id)}>Открыть</Btn></Panel>)}</div><Pager page={p} move={setOffset}/></>:<Empty>Навыки по выбранным условиям пока не добавлены.</Empty>}</ReadView></div>
}
function Ready({api,catalog,track,role,accountScope,context,onDirty,memoryKey}:{memoryKey:string;accountScope?:string;api:PracticeApi;catalog:Catalog;track:Track;role:PracticeRole;context?:PracticeContext|null;onDirty:(dirty:boolean)=>void}){
 const [tab,setTab]=useState<Tab>(()=>routes.get(memoryKey)?.tab??context?.mode??(context?.origin||context?.number?'bank':'constructor')),[selections,setSelections]=useState<Selection[]>([]),[variant,setVariant]=useState<string|null>(null),[skill,setSkill]=useState<string|null>(null),[attempt,setAttempt]=useState<Attempt|null>(null);
 const [bankIds,updateBankIds]=useState<string[]>(()=>routes.get(memoryKey)?.bankIds?.filter(id=>catalog.banks.some(b=>b.id===id))??[]);
 function setBankIds(ids:string[]){updateBankIds(ids);remember(memoryKey,{bankIds:ids});}
 const facets=useBankTopics(api,catalog,bankIds),topics=catalog.topics.filter(t=>sameTrack(t,track));
 useEffect(()=>{onDirty(selections.length>0||!!attempt);return()=>onDirty(false)},[selections.length,attempt,onDirty]);
 function goto(t:Tab){setTab(t);remember(memoryKey,{tab:t});setAttempt(null)}
 function begin(title:string,tasks:TaskRef[],minutes?:number){if(tasks.length)setAttempt({title,tasks,index:0,returnTo:tab,drafts:{},...(minutes?{deadline:Date.now()+minutes*60000}:{})})}
 function add(t:Task){const s={number:t.number,topic:t.topic,...(t.subtopic?{subtopic:t.subtopic}:{})},key=selectionKey(s);if(selections.reduce((n,v)=>n+v.count,0)<50)setSelections(old=>{const n=old.find(v=>selectionKey(v)===key)?.count??0;return [...old.filter(v=>selectionKey(v)!==key),{...s,count:n+1}]});goto('constructor')}
 const prefix='practice-'+role;
 return <div className="practice-content" style={layout} data-practice-tab={tab}><PracticeTabs prefix={prefix} tab={tab} goto={goto}/>{tabs.map(t=><RouteTabPanel key={t.id} prefix={prefix} tab={t.id} active={tab===t.id} className="practice-tab-panel">{<div hidden={!!attempt} style={attempt?{display:'none'}:undefined}>{t.id==='constructor'?<Constructor api={api} catalog={catalog} track={track} topics={facets.topics.filter(t=>sameTrack(t,track))} bankIds={bankIds} setBankIds={setBankIds} facetPending={facets.pending} facetError={facets.error} selections={selections} setSelections={setSelections} created={v=>{setVariant(v.id);goto('variants')}}/>:t.id==='bank'?<Bank context={context} memoryKey={memoryKey} bankIds={bankIds} setBankIds={setBankIds} api={api} catalog={catalog} track={track} topics={topics} solve={task=>begin('Решение задачи',[task])} add={add}/>:t.id==='variants'?<Variants api={api} catalog={catalog} track={track} bankIds={bankIds} setBankIds={setBankIds} active={variant} setActive={setVariant} begin={begin} construct={()=>goto('constructor')}/>:<Skills accountScope={accountScope} api={api} catalog={catalog} track={track} active={skill} setActive={setSkill} begin={begin}/>}</div>}{attempt&&<Solver api={api} attempt={attempt} setAttempt={setAttempt} close={()=>setAttempt(null)}/>}</RouteTabPanel>)}</div>
}
function EmptyPractice({role,accountScope}:{role:PracticeRole;accountScope?:string}){const [tab,setTab]=useState<Tab>('constructor');const prefix='practice-'+role;return <div className="practice-content" style={layout} data-practice-tab={tab}><PracticeTabs prefix={prefix} tab={tab} goto={setTab}/>{tabs.map(t=><RouteTabPanel key={t.id} prefix={prefix} tab={t.id} active={tab===t.id} className="practice-tab-panel">{t.id==='skills'&&<DeferredTrainers accountScope={accountScope}/>}<Empty>Материалы для этого раздела пока не загружены.</Empty></RouteTabPanel>)}</div>}
type PackageImport=(file:File,plan:string|null,signal:AbortSignal,kind?:'import'|'metadata')=>Promise<unknown>;
type AuditExport=(signal:AbortSignal,fingerprints?:boolean,quality?:boolean,typed?:{tasks:TypedProofTask[];read:TypedProofReader})=>Promise<Blob>;
type ImportSummary={tasks:number;variants:number;skills:number;assets:number;assetBytes:number;quarantined:number;manual:number;withoutSolutions:number;alreadyCommitted:boolean};
type ImportAssetBudget={existingBytes:number;newUniqueBytes:number;projectedBytes:number;remainingBytes:number;fits:boolean};
type ImportPlan={archiveSha256:string;manifestSha256:string;plan:string;expiresAt:string;summary:ImportSummary;assetsWritable:boolean;assetBudget:ImportAssetBudget;budgetAllowsApply:boolean;exactRetry:boolean;maxTotalPracticeAssetBytes:number;insertOnly?:boolean;insertTaskCount?:number|null};
function importSummary(x:unknown):ImportSummary{
 const o=x as Partial<ImportSummary>|null;if(!o||typeof o!=='object')throw Error('Сервер не подтвердил число материалов.');
 const fields=['tasks','variants','skills','assets','assetBytes','quarantined','manual','withoutSolutions'] as const;
 if(!fields.every(k=>typeof o[k]==='number'&&Number.isSafeInteger(o[k])&&(o[k] as number)>=0)||typeof o.alreadyCommitted!=='boolean')throw Error('Сервер не подтвердил число материалов.');
 return o as ImportSummary;
}
function importDigests(x:unknown){const v=x as Partial<ImportPlan>|null;
 if(!v||typeof v.archiveSha256!=='string'||!/[a-f0-9]{64}/.test(v.archiveSha256)||v.archiveSha256.length!==64||
    typeof v.manifestSha256!=='string'||!/[a-f0-9]{64}/.test(v.manifestSha256)||v.manifestSha256.length!==64)throw Error('Сервер не подтвердил пакет.');
 return {archiveSha256:v.archiveSha256,manifestSha256:v.manifestSha256,summary:importSummary(v.summary)};
}
function readPlan(x:unknown):ImportPlan{
 const v=x as Partial<ImportPlan>,digests=importDigests(x);
 if(typeof v.plan!=='string'||!/^\d{9,14}:[a-f0-9]{64}:[a-f0-9]{64}:[a-f0-9]{64}$/.test(v.plan)||
   typeof v.expiresAt!=='string'||!Number.isFinite(Date.parse(v.expiresAt))||Date.parse(v.expiresAt)<=Date.now()||typeof v.assetsWritable!=='boolean')
   throw Error('Сервер не подтвердил план.');
 const parts=v.plan.split(':');if(parts[1]!==digests.archiveSha256||parts[2]!==digests.manifestSha256)throw Error('Пакет проверки не совпадает.');
 const budget=v.assetBudget,cap=v.maxTotalPracticeAssetBytes;
 const validByteCount=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
 if(!budget||typeof budget!=='object'||!validByteCount(cap)||cap===0||!validByteCount(budget.existingBytes)||
    !validByteCount(budget.newUniqueBytes)||!validByteCount(budget.projectedBytes)||!validByteCount(budget.remainingBytes)||
    budget.newUniqueBytes>digests.summary.assetBytes||budget.existingBytes+budget.newUniqueBytes!==budget.projectedBytes||
    budget.remainingBytes!==Math.max(0,cap-budget.projectedBytes)||budget.fits!==(budget.projectedBytes<=cap)||
    typeof v.budgetAllowsApply!=='boolean'||typeof v.exactRetry!=='boolean'||
    v.budgetAllowsApply!==(v.exactRetry||digests.summary.assetBytes===0||budget.fits))
   throw Error('Сервер не подтвердил доступный объём хранилища.');
 if(v.insertOnly!==undefined&&typeof v.insertOnly!=='boolean'||v.insertOnly===true&&(
   v.insertTaskCount!==(v.exactRetry?0:digests.summary.tasks)||!digests.summary.tasks||digests.summary.variants!==0||digests.summary.skills!==0)||
   v.insertOnly!==true&&v.insertTaskCount!=null)throw Error('Сервер не подтвердил режим добавления задач.');
 return {...digests,plan:v.plan,expiresAt:v.expiresAt,assetsWritable:v.assetsWritable,assetBudget:budget,
   budgetAllowsApply:v.budgetAllowsApply,exactRetry:v.exactRetry,maxTotalPracticeAssetBytes:cap,insertOnly:v.insertOnly,insertTaskCount:v.insertTaskCount};
}
function PracticeImportPanel({send,onImported,audit}:{send:PackageImport;onImported:()=>void;audit?:AuditExport}){
 const [file,setFile]=useState<File|null>(null),[plan,setPlan]=useState<ImportPlan|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState<'plan'|'apply'|'audit'|'quality'|'typed'|null>(null),[selection,setSelection]=useState('');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();},[]);
 async function run(apply:boolean){
  if(!file||active.current||apply&&(!plan||!plan.assetsWritable||!plan.budgetAllowsApply||plan.summary.quarantined!==0))return;
  const abort=new AbortController();active.current=abort;setBusy(apply?'apply':'plan');setMessage('');
  if(!apply)setPlan(null);
  try{
   const result=await send(file,apply?plan!.plan:null,abort.signal);if(abort.signal.aborted)return;
   if(apply){const receipt=importDigests(result);if(receipt.archiveSha256!==plan!.archiveSha256||receipt.manifestSha256!==plan!.manifestSha256)throw Error('Пакет не совпадает с проверенным.');
    if(receipt.summary.quarantined!==0||receipt.summary.tasks!==plan!.summary.tasks||receipt.summary.variants!==plan!.summary.variants||receipt.summary.skills!==plan!.summary.skills||receipt.summary.assets!==plan!.summary.assets||receipt.summary.assetBytes!==plan!.summary.assetBytes)throw Error('Состав пакета изменился.');
    setMessage(receipt.summary.alreadyCommitted?'Этот пакет уже был сохранён.':'Пакет сохранён.');setPlan(null);onImported();}
   else {setPlan(readPlan(result));setMessage('Пакет проверен. Изменения ещё не внесены.');}
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'Операция не подтверждена.');}
  finally{if(active.current===abort){active.current=null;if(!abort.signal.aborted)setBusy(null);}}
 }
 async function runAudit(fingerprints=false,quality=false,typed?:TypedProofTask[]){
  if(!audit||active.current)return;const abort=new AbortController();active.current=abort;setBusy(typed?'typed':quality?'quality':'audit');setMessage('');
  try{const blob=await audit(abort.signal,fingerprints,quality,typed?{tasks:typed,read:readTypedProofResponse}:undefined);if(abort.signal.aborted)return;const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=typed?'tas-current-typed-proof.json':fingerprints?'tas-bank-alias-fingerprints.jsonl':quality?'tas-bank-quality-audit.jsonl':'tas-bank-provenance-audit.jsonl';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);if(typed)setSelection('');setMessage(typed?'Выбранные карточки скачаны. Банк не изменён.':fingerprints?'Отпечатки задач скачаны. Банк не изменён.':quality?'Скачивание аудита качества начато. Банк не изменён.':'Аудит источников скачан. Банк не изменён.');}
  catch(e){if(!abort.signal.aborted)setMessage(typed?'Выборка не подтверждена.':e instanceof Error?e.message:'Аудит не подтверждён.');}
  finally{if(active.current===abort){active.current=null;if(!abort.signal.aborted)setBusy(null);}}
 }
 function runTyped(){
  try{void runAudit(false,false,parseTypedProofSelection(selection));}
  catch{setMessage('Укажите от 1 до 25 строк: ID, ревизия, контрольная сумма.');}
 }
 return <Panel style={{gap:10}}><details><summary style={{cursor:'pointer',fontWeight:600}}>Импорт материалов</summary>
  <div style={{...layout,marginTop:12}}><p style={quiet}>Подготовленный ZIP, до 8 МБ. Сначала проверка, затем сохранение в банк задач. Доступно только владельцу.</p>
   {audit&&<div style={row}><Btn type="button" disabled={busy!==null} onClick={()=>void runAudit()}>{busy==='audit'?'Готовим отчёт…':'Скачать аудит источников'}</Btn><Btn type="button" disabled={busy!==null} onClick={()=>void runAudit(true)}>Скачать отпечатки задач</Btn><Btn type="button" disabled={busy!==null} onClick={()=>void runAudit(false,true)}>{busy==='quality'?'Готовим аудит качества…':'Скачать аудит качества'}</Btn></div>}
   {audit&&<details><summary style={{cursor:'pointer',fontWeight:600}}>Сверка выбранных задач (владелец)</summary>
    <div style={{...layout,gap:8,marginTop:8}}><p style={quiet}>До 25 задач из аудита источников. По одной строке: ID, ревизия, контрольная сумма. Файл содержит закрытые ответы и решения: только для сверки владельцем, не передавайте ученикам.</p>
    <label style={{...layout,gap:6}}>Выбранные задачи<textarea aria-label="ID, ревизия и контрольная сумма" value={selection} maxLength={8192} rows={4} disabled={busy!==null} autoComplete="off" spellCheck={false} onChange={e=>setSelection(e.currentTarget.value)} style={field}/></label>
    <div style={row}><Btn type="button" disabled={busy!==null||!selection.trim()} onClick={runTyped}>{busy==='typed'?'Проверяем выборку…':'Скачать закрытые данные выбранных задач'}</Btn></div></div></details>}
   <label style={{...layout,gap:6}}>ZIP с подготовленным пакетом<input type="file" accept=".zip,application/zip" disabled={busy!==null}
    onChange={e=>{const selected=e.currentTarget.files?.[0]??null;setPlan(null);if(!selected||!selected.size||selected.size>8*1024*1024){setFile(null);setMessage(selected?'Файл должен быть не больше 8 МБ.':'');return;}setFile(selected);setMessage('');}} style={field}/></label>
   <div style={row}><Btn type="button" disabled={!file||busy!==null} onClick={()=>void run(false)}>{busy==='plan'?'Проверяем…':'Проверить пакет'}</Btn>
    {plan&&<Btn type="button" primary disabled={busy!==null||!plan.assetsWritable||!plan.budgetAllowsApply||plan.summary.quarantined!==0||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void run(true)}>{busy==='apply'?'Сохраняем…':'Сохранить проверенный пакет'}</Btn>}</div>
   {plan&&<div role="status" style={layout}><p style={quiet}>Задач: {plan.summary.tasks} · Вариантов: {plan.summary.variants} · Навыков: {plan.summary.skills} · Вложений: {plan.summary.assets}</p>
    {plan.insertOnly&&<p>Только новые задачи: {plan.insertTaskCount}. Существующие задачи не изменятся.</p>}
    <p style={quiet}>Объём вложений: {plan.summary.assetBytes.toLocaleString('ru-RU')} байт. Карантина: {plan.summary.quarantined}.</p>
    <p style={quiet}>Уже в банке: {plan.assetBudget.existingBytes.toLocaleString('ru-RU')} байт · Новых: {plan.assetBudget.newUniqueBytes.toLocaleString('ru-RU')} байт.</p>
    <p style={quiet}>После сохранения: {plan.assetBudget.projectedBytes.toLocaleString('ru-RU')} из {plan.maxTotalPracticeAssetBytes.toLocaleString('ru-RU')} байт. Останется: {plan.assetBudget.remainingBytes.toLocaleString('ru-RU')} байт.</p>
    {!plan.budgetAllowsApply&&<p role="alert" style={quiet}>Пакет превышает доступный объём банка задач. Изменения не будут внесены.</p>}
    {plan.exactRetry&&<p style={quiet}>Пакет уже сохранён. Повторная проверка не создаст новые файлы.</p>}
    {!plan.assetsWritable&&<p role="alert" style={quiet}>Хранилище недоступно для записи.</p>}</div>}
   {message&&<p role="status" style={quiet}>{message}</p>}
  </div></details></Panel>;
}
// Contextual overrides live in memory only. An explicit global teacher choice
// may survive reload within this browser tab, scoped to the current workspace/account.
const choices=new Map<string,string>();
function PracticeEntry({api,catalog,role,accountScope,context,contextScope}:{api:PracticeApi;catalog:Catalog;role:PracticeRole;accountScope?:string;context?:PracticeContext|null;contextScope?:string}){
 const scopeKey=contextScope??accountScope;
 const choiceKey=scopeKey?JSON.stringify([role,scopeKey,practiceContextScope(context)]):'';
 const inherited=resolvePracticeTrack(catalog,context);
 const globalKey=role==='teacher'&&!context&&accountScope?'tas.practice.track:'+accountScope:'';
 const [selected,setSelected]=useState(()=>{if(choiceKey&&choices.has(choiceKey))return choices.get(choiceKey)!;try{return globalKey?sessionStorage.getItem(globalKey)??'':''}catch{return '';}});
 const [editing,setEditing]=useState(false),[pending,setPending]=useState<string|null>(null),[dirty,setDirty]=useState(false);
 const chosen=catalog.tracks.find(t=>trackKey(t)===selected);
 // The global teacher browser is not a class or assignment context: restore
 // its immediately usable default, without guessing a learner's programme.
 const globalDefault=role==='teacher'&&!context?(catalog.tracks.find(t=>t.exam==='ЕГЭ (профильный уровень)'&&t.subject==='Математика')??catalog.tracks[0]):undefined;
 const track=chosen??inherited??globalDefault;
 const isInherited=!!context&&!!track&&!!inherited&&sameTrack(track,inherited)&&!selected;
 function choose(value:string){
  if(!catalog.tracks.some(t=>trackKey(t)===value))return;
  if(track&&trackKey(track)===value){setEditing(false);return;}
  if(dirty){setPending(value);return;}
  commit(value);
 }
 function commit(value:string){
  setSelected(value);setPending(null);setEditing(false);setDirty(false);
  if(choiceKey){choices.delete(choiceKey);choices.set(choiceKey,value);if(choices.size>64)choices.delete(choices.keys().next().value!);}
  if(globalKey)try{sessionStorage.setItem(globalKey,value)}catch{/* storage may be unavailable */}
 }
 const controls=<Select label="Предмет и экзамен" value={track?trackKey(track):''} onChange={choose} options={[{value:'',label:'Выберите предмет и экзамен'},...catalog.tracks.map(t=>({value:trackKey(t),label:title(t)}))]}/>;
 return <><div className="practice-header"><h1>Практика</h1>{catalog.tracks.length>0&&<div className="practice-track">{isInherited&&!editing?<div data-practice-context style={{...row,justifyContent:'flex-end'}}><span style={{color:'var(--tas-ink)',fontWeight:600}}>{title(track!)}</span><Btn onClick={()=>setEditing(true)}>Изменить</Btn></div>:controls}</div>}</div>
 {context?.label&&track&&<p data-practice-origin style={quiet}>{context.label}</p>}
 {pending!==null&&<Panel aria-label="Смена экзамена"><p>Текущий подбор или тренировка будут закрыты при смене экзамена.</p><div style={row}><Btn onClick={()=>setPending(null)}>Остаться</Btn><Btn primary onClick={()=>commit(pending)}>Сменить экзамен</Btn></div></Panel>}
 {track?<Ready memoryKey={choiceKey?choiceKey+'|'+trackKey(track):''} accountScope={accountScope} key={trackKey(track)} api={api} catalog={catalog} track={track} role={role} context={inherited&&sameTrack(track,inherited)?context:undefined} onDirty={setDirty}/>:catalog.tracks.length?<Panel aria-label="Выбор экзамена" data-practice-entry style={{maxWidth:720}}><p style={quiet}>Выберите экзамен, чтобы открыть его задания.</p><div style={row}>{catalog.tracks.map(t=><Btn key={trackKey(t)} onClick={()=>choose(trackKey(t))}>{title(t)}</Btn>)}</div></Panel>:<EmptyPractice role={role} accountScope={accountScope}/>}</>
}
export function PracticeRoute({role,transport,importPackage,auditExport,accountScope,context,contextScope}:{auditExport?:AuditExport;accountScope?:string;contextScope?:string;context?:PracticeContext|null;role:PracticeRole;transport:PracticeTransport;importPackage?:PackageImport}){
 const latest=useRef(transport);latest.current=transport;const api=useMemo(()=>createPracticeApi({request:(p,o)=>latest.current.request(p,o),readAsset:(a,s)=>latest.current.readAsset(a,s)}),[]);
 const [catalogVersion,setCatalogVersion]=useState(0),state=useRead('catalog:'+catalogVersion,s=>api.catalog(s));
 return <section aria-label="Практика" data-practice-role={role} className="practice-route" style={{...layout,color:'var(--tas-ink)',fontFamily:'var(--tas-font)'}}>{role==='teacher'&&importPackage&&<><PracticeImportPanel send={importPackage} audit={auditExport} onImported={()=>setCatalogVersion(v=>v+1)}/>{loadOwnerMaintenance&&<StudioModuleGate label="управление банком" load={loadOwnerMaintenance} render={({default:OwnerMaintenance})=><OwnerMaintenance send={importPackage} request={transport.request} onImported={()=>setCatalogVersion(v=>v+1)}/>}/>}</>}<ReadView state={state} variant="list">{catalog=><PracticeEntry key={JSON.stringify([role,contextScope??accountScope??'',practiceContextScope(context)])} api={api} catalog={catalog} role={role} accountScope={accountScope} contextScope={contextScope} context={context}/>}</ReadView></section>
}
