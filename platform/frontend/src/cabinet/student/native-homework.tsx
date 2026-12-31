import {LoadingState} from '../shared/ReadState';
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {PracticeMath} from '../shared/practice/math';
import {DataProgress} from '../shared/data-motion';
import {practiceTextBoundary} from '../shared/practice/practice-text';
import {PracticeStatement} from '../shared/practice/practice-statement';
import type {Block} from '../shared/practice/practice-api';
import {OrderedTableAnswer} from '../shared/practice/OrderedTableAnswer';
import {blankOrderedTable,parseOrderedTableSpec,validateOrderedTable,type OrderedTableRows} from '../shared/practice/practice-ordered-table';
import {StudioDrawingPractice} from '../shared/studio/drawing';
import {studioDrawingLimits,validBoundedStudioInkSnapshot,type StudioInkSnapshot} from '../shared/studio/drawing-model';
import {practiceAttachmentKind,practiceAssetAccept,safeAttachmentName} from '../shared/practice/practice-transport';
import {HomeworkAttachmentPicker,useHomeworkAttachmentView,attachmentBlocksSubmit,stagedAttachmentIds} from './HomeworkAttachmentPicker';
import type {StudentSessionAdapter,StudentAssignment,StudentWork} from './contracts';
import {dateLabel,statusOf} from './contracts';
import './native-homework.css';

type DrawingPage={strokes:{color:string;width:number;points:{x:number;y:number}[]}[]};
export type NativeDrawing=DrawingPage&{pages?:DrawingPage[]};
type Draft={answer?:string;rows?:OrderedTableRows;drawing?:NativeDrawing};
type SolutionSection={title?:string|null;blocks:Block[]};
type NativeItem={itemId:string;taskId:string;revision:number;number:number;topic:string;subtopic?:string|null;statement:Block[];sharedStatement?:Block[];stimulusId?:string|null;answerKind:'exact'|'choice'|'manual'|'ordered-table';choices?:string[]|null;answerSpec?:unknown;maxPoints?:number;draft?:Draft|null;result?:{correct?:boolean|null;points?:number|null;maxPoints?:number;feedback?:string|null;solution?:Block[]|SolutionSection[]|string|null;teacherAnnotation?:NativeDrawing|null;teacherDrawing?:NativeDrawing|null;answer?:unknown}|null;teacherAnnotation?:NativeDrawing|null};
type NativeWork={id:string;title:string;deadlineAt:string;scorePercent?:number|null;scoreLabel?:string|null;gradedAt?:string|null;prompt?:string|null;policy:{timerMinutes?:number|null;allowLate:boolean;allowResubmission:boolean;reveal:'afterSubmission'|'afterGrading'|'afterDeadline'|'never'};attempt:{id:string;version:number;startedAt?:string|null;submittedAt?:string|null;expiresAt?:string|null};items:NativeItem[];completedCount:number;totalCount:number};
type Operation={operationId:string;version:number;itemId:string}&Draft;
const url=(id:string)=>'homework/native/assignments/'+encodeURIComponent(id);
const readWork=(v:unknown):NativeWork=>{
 if(!v||typeof v!=='object')throw Error('Не удалось открыть задания.');
 const w=v as NativeWork;
 if(typeof w.id!=='string'||typeof w.title!=='string'||typeof w.deadlineAt!=='string'||!w.policy||!w.attempt||typeof w.attempt.id!=='string'||!Number.isSafeInteger(w.attempt.version)||!Array.isArray(w.items)||!w.items.length||w.items.length>100||w.items.some(i=>typeof i.itemId!=='string'||typeof i.taskId!=='string'||!Number.isSafeInteger(i.revision)||!Array.isArray(i.statement)||!['exact','choice','manual','ordered-table'].includes(i.answerKind)))throw Error('Сервер вернул неполную работу.');
 return w;
};
const getVersion=(v:unknown):number=>{if(v&&typeof v==='object'&&'version'in v&&typeof v.version==='number'&&Number.isSafeInteger(v.version))return v.version;if(v&&typeof v==='object'&&'attempt'in v)return getVersion(v.attempt);throw Error('Сервер не подтвердил версию.');};
const getWork=async (session:StudentSessionAdapter,id:string,signal?:AbortSignal)=>{const w=readWork(await session.request(url(id)+'/work',undefined,{signal}));if(w.id!==id)throw Error('Сервер вернул другую работу.');return w;};
const hasDraftEvidence=(d?:Draft|null)=>!!(d?.answer?.trim()||d?.rows?.some(r=>r.some(c=>c.trim()))||d?.drawing?.strokes?.length||d?.drawing?.pages?.some(p=>p.strokes.length));
const isAnswered=(item:NativeItem,d?:Draft|null)=>{
 if(item.answerKind==='manual')return hasDraftEvidence(d);
 if(item.answerKind==='ordered-table'){const spec=parseOrderedTableSpec(item.answerSpec);return !!spec&&validateOrderedTable(spec,d?.rows).issue===null;}
 return !!d?.answer?.trim();
};
// Navigation hints are transient only; all drafts, timers and grade data stay authoritative on the server.
type LessonItemHint={attemptId:string;itemId:string;revision:number};
const lastViewed=new WeakMap<StudentSessionAdapter,{scope:string;items:Map<string,LessonItemHint>}>();
function itemHints(session:StudentSessionAdapter){
 const s=session.getSnapshot(),scope=s.phase==='ready'&&s.account?[s.account.workspaceId,s.account.id,s.sessionVersion].join('/'):'',prior=lastViewed.get(session);
 if(!scope){lastViewed.delete(session);return new Map<string,LessonItemHint>();}
 if(prior?.scope===scope)return prior.items;
 const items=new Map<string,LessonItemHint>();lastViewed.set(session,{scope,items});return items;
}
function resumeItem(session:StudentSessionAdapter,w:NativeWork){
 if(!w.attempt.startedAt||w.attempt.submittedAt)return 0;
 const hint=itemHints(session).get(w.id);
 const found=hint?.attemptId===w.attempt.id?w.items.findIndex(i=>i.itemId===hint.itemId&&i.revision===hint.revision):-1;
 if(found>=0)return found;
 const empty=w.items.findIndex(i=>!isAnswered(i,i.draft));return Math.max(0,empty);
}
function rememberItem(session:StudentSessionAdapter,w:NativeWork,index:number){
 const i=w.items[index];if(w.attempt.startedAt&&!w.attempt.submittedAt&&i){const hints=itemHints(session);hints.delete(w.id);hints.set(w.id,{attemptId:w.attempt.id,itemId:i.itemId,revision:i.revision});if(hints.size>100)hints.delete(hints.keys().next().value!);}
}
const serverInk=(ink:StudioInkSnapshot):DrawingPage=>({strokes:ink.map(stroke=>({color:'#222222',width:2,points:stroke.map(([x,y])=>({x:Number((x/studioDrawingLimits.width).toFixed(3)),y:Number((y/studioDrawingLimits.height).toFixed(3))}))}))});
const localInk=(drawing?:DrawingPage|null):StudioInkSnapshot=>{
 if(!drawing||!Array.isArray(drawing.strokes))return [];
 const s=drawing.strokes.map(stroke=>Array.isArray(stroke.points)?stroke.points.map(p=>[Math.round(p.x*studioDrawingLimits.width),Math.round(p.y*studioDrawingLimits.height)] as const):[]);
 return validBoundedStudioInkSnapshot(s,{strokes:128,totalPoints:4096})?s:[];
};
const deadline=(w:NativeWork)=>{const t=Date.parse(w.attempt.expiresAt??'');return Number.isFinite(t)?t:(!w.policy.allowLate?Date.parse(w.deadlineAt):Infinity);};
const lockedReason=(w:NativeWork,now:number)=>w.attempt.submittedAt?'Работа сдана. Ваше решение сохранено.':now>=deadline(w)?'Время работы закончилось.':'';
function NativeBlocks({blocks,item,session}:{blocks:readonly Block[];item:NativeItem;session:StudentSessionAdapter}){
 return <div className="native-hw-statement">{blocks.map((b,i)=>b.type==='text'?<span key={i} style={{whiteSpace:'pre-wrap'}}>{practiceTextBoundary(blocks[i-1],b)+b.text}</span>:b.type==='math'?<span key={i} className={b.display?'native-hw-math native-hw-math-display':'native-hw-math'}><PracticeMath latex={b.latex} display={b.display}/></span>:b.type==='image'||b.type==='attachment'?<NativeAsset key={i} item={item} session={session} block={b}/>:null)}</div>;
}
function NativeAsset({item,session,block}:{item:NativeItem;session:StudentSessionAdapter;block:Extract<Block,{type:'image'|'attachment'}>}){
 const [src,setSrc]=useState(''),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();let object='';setError(false);setSrc('');const read=session.readPracticeAsset;if(!read){setError(true);return;}
 let attachment:true|'ods'|undefined;try{attachment=block.type==='attachment'?practiceAttachmentKind(block.alt):undefined;}catch{setError(true);return;}
 read({kind:'task',id:item.taskId,revision:item.revision,assetId:block.assetId,...(attachment?{attachment}:{})},c.signal).then(blob=>{if(c.signal.aborted)return;if(block.type==='image'&&!/^image\/(?:png|jpeg)$/i.test(blob.type))throw Error('Неверный тип рисунка.');if(attachment&&blob.type!==practiceAssetAccept(attachment))throw Error('Неверный тип файла.');object=URL.createObjectURL(blob);setSrc(object);}).catch(()=>{if(!c.signal.aborted)setError(true);});return()=>{c.abort();if(object)URL.revokeObjectURL(object);};},[item.taskId,item.revision,block.assetId,block.type,block.alt,session,retry]);
 if(error)return <span role="alert" className="native-hw-asset-state">Не удалось загрузить материал. <button className="tas-student-secondary" type="button" onClick={()=>setRetry(n=>n+1)}>Повторить</button></span>;
 if(!src)return <span role="status" className="native-hw-asset-state">Загружаем материал…</span>;
 return block.type==='image'?<img className="native-hw-figure" src={src} alt={block.alt||'Рисунок к заданию'}/>:<a href={src} download={safeAttachmentName(block.alt)}>Скачать {block.alt}</a>;
}

const EMPTY_PAGE:DrawingPage={strokes:[]};
function NativeDrawingBoard({value,onChange,disabled,label,statusLabel}:{value?:NativeDrawing|null;onChange:(drawing:NativeDrawing)=>void;disabled:boolean;label:string;statusLabel:string}){
 const [page,setPage]=useState(0);const sheets=[{strokes:value?.strokes??[]},...(value?.pages??[])].slice(0,8);
 const current=Math.min(page,sheets.length-1),otherPoints=sheets.reduce((n,p,i)=>i===current?n:n+p.strokes.reduce((t,s)=>t+s.points.length,0),0),pointsLeft=Math.max(0,4096-otherPoints);
 function apply(next:DrawingPage[],nextPage=current){if(disabled)return;const [first,...extra]=next;if(next.reduce((n,p)=>n+p.strokes.reduce((t,s)=>t+s.points.length,0),0)>4096)return;onChange({...(first??EMPTY_PAGE),...(extra.length?{pages:extra}:{})});setPage(nextPage);}
 return <section className="native-hw-sheets" aria-label={label}>
  <header className="native-hw-sheet-toolbar"><strong>{label} · лист {current+1} из {sheets.length}</strong><div><button type="button" className="tas-student-secondary" onClick={()=>setPage(current-1)} disabled={current===0} aria-label="Предыдущий лист">‹</button><button type="button" className="tas-student-secondary" onClick={()=>setPage(current+1)} disabled={current===sheets.length-1} aria-label="Следующий лист">›</button>{!disabled&&<button type="button" className="tas-student-secondary" onClick={()=>apply([...sheets,EMPTY_PAGE],sheets.length)} disabled={sheets.length>=8}>+ Лист</button>}</div></header>
  <StudioDrawingPractice key={current} allowStrokeErase inkLimits={{strokes:128,totalPoints:pointsLeft}} config={{label:'Лист '+(current+1),prompt:disabled?'Только просмотр.':'Пишите, чертите и решайте здесь.',grid:true}} disabled={disabled} control={{kind:'local',own:localInk(sheets[current]),commit:ink=>apply(sheets.map((sheet,i)=>i===current?serverInk(ink):sheet))}} statusLabel={statusLabel+' До 8 листов, 4096 точек на задание.'}/>
 </section>;
}
export function NativeHomeworkCard({session,row,assignment,onOpen}:{session:StudentSessionAdapter;row:StudentWork;assignment:StudentAssignment;onOpen:()=>void}){
 const [work,setWork]=useState<NativeWork|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{const c=new AbortController();setFailed(false);getWork(session,row.id,c.signal).then(w=>{if(!c.signal.aborted)setWork(w);}).catch(()=>{if(!c.signal.aborted)setFailed(true);});return()=>c.abort();},[session,row.id,assignment.submittedAt]);
 const done=work?.completedCount??0,total=work?.totalCount??work?.items.length??0;
 const timed=work?.policy.timerMinutes,started=!!work?.attempt.startedAt,submitted=row.submitted||!!work?.attempt.submittedAt;
 const expiresAt=work?.attempt.expiresAt,expired=!!expiresAt&&Number.isFinite(Date.parse(expiresAt))&&Date.parse(expiresAt)<=Date.now();
 const timerCaption=timed?submitted?' · Лимит работы: '+timed+' мин.':started?expired?' · Время работы истекло.':' · Таймер запущен'+(expiresAt?' до '+dateLabel(expiresAt):'')+'.':' · '+timed+' мин. Таймер запустится после подтверждения.':'';
 return <article className="tas-student-panel tas-student-work native-hw-card" data-testid="native-homework-card" data-assignment-id={row.id} id={'student-work-'+row.id} tabIndex={-1}>
  <header className="tas-student-heading"><h3>{row.title}</h3><span className="tas-student-status">{row.status}</span></header>
  <p className="tas-student-muted">Срок: {row.deadline}</p>
  {work?<><DataProgress motionKey={"student-homework-card:"+work.id+":"+work.attempt.id} max={Math.max(total,1)} value={Math.min(done,total)} label="Задания с черновиком"/><p className="tas-student-muted">Черновики: {done} из {total}{timerCaption}</p></>:failed?<p className="tas-student-muted">Прогресс пока недоступен. Откройте работу для обновления.</p>:<p role="status" className="tas-student-muted">Загружаем прогресс…</p>}
  {row.submitted&&assignment.scorePercent!=null&&<strong>Результат: {assignment.scorePercent}%</strong>}
  <div className="tas-student-actions"><button data-testid="native-homework-open" className="tas-student-primary" type="button" onClick={onOpen}>{submitted?'Посмотреть работу':expired?'Открыть сохранённые ответы':started||done>0?'Продолжить':timed?'Начать · '+timed+' мин.':'Открыть работу'}</button></div>
 </article>;
}

export function NativeHomeworkWorkspace({session,assignmentId,onBack,onDirty}:{session:StudentSessionAdapter;assignmentId:string;onBack:()=>void;onDirty:(value:boolean)=>void}){
 const [work,setWork]=useState<NativeWork|null>(null),[loaded,setLoaded]=useState(false),[failure,setFailure]=useState(''),[conflict,setConflict]=useState(false),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[index,setIndex]=useState(0),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false),[action,setAction]=useState<'start'|'submit'|null>(null),[refreshing,setRefreshing]=useState(false),[now,setNow]=useState(Date.now()),[training,setTraining]=useState(false),[trainingReveal,setTrainingReveal]=useState(false),[trainingDraft,setTrainingDraft]=useState<Record<string,Draft>>({});
 const pending=useRef(new Map<string,Draft>()),retryOp=useRef<Operation|null>(null),running=useRef<Promise<boolean>|null>(null),version=useRef(0),startOp=useRef<string|null>(null),submitOp=useRef<{submissionId:string;version:number;attachmentIds?:readonly string[]}|null>(null),latest=useRef<Record<string,Draft>>({}),active=useRef(true),scope=useRef(session.getSnapshot()),abort=useRef(new AbortController()),accepted=useRef(false),heading=useRef<HTMLHeadingElement>(null);
 const {controller:attachments,view:attachmentView}=useHomeworkAttachmentView(session,assignmentId);
 const valid=useCallback(()=>{const s=session.getSnapshot(),a=scope.current;return active.current&&s.phase==='ready'&&s.sessionVersion===a.sessionVersion&&s.account?.id===a.account?.id&&s.account?.workspaceId===a.account?.workspaceId;},[session]);
 const syncDirty=useCallback(()=>{const value=!!pending.current.size||!!retryOp.current||!!submitOp.current||!!startOp.current;setDirty(value);onDirty(value||!!running.current);},[onDirty]);
 const install=useCallback((w:NativeWork)=>{version.current=w.attempt.version;const next=Object.fromEntries(w.items.map(i=>[i.itemId,i.draft??{}]));latest.current=next;setDrafts(next);setWork(w);},[]);
 const load=useCallback(async()=>{setLoaded(false);setFailure('');setConflict(false);try{const w=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;install(w);const next=resumeItem(session,w);setIndex(next);rememberItem(session,w,next);}catch{if(valid())setFailure('Не удалось загрузить работу. Повторите попытку.');}finally{if(valid())setLoaded(true);}},[session,assignmentId,valid,install]);
 useEffect(()=>{active.current=true;scope.current=session.getSnapshot();abort.current=new AbortController();void load();const clock=window.setInterval(()=>setNow(Date.now()),1000);return()=>{active.current=false;abort.current.abort();clearInterval(clock);};},[load,session]);
 useLayoutEffect(()=>{onDirty(dirty||saving||!!action||attachmentBlocksSubmit(attachmentView));},[onDirty,dirty,saving,action,attachmentView]);
 useEffect(()=>{if(!dirty&&!saving&&!action)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty,saving,action]);
 const flush=useCallback(()=>{
  if(running.current)return running.current;
  if(!valid())return Promise.resolve(false);
  if(!pending.current.size&&!retryOp.current)return Promise.resolve(true);
  setSaving(true);setFailure('');setConflict(false);onDirty(true);
  const task=(async()=>{try{while(valid()){
   let op=retryOp.current; if(!op){const next=pending.current.entries().next();if(next.done)break;const [itemId,d]=next.value;pending.current.delete(itemId);op={operationId:crypto.randomUUID(),version:version.current,itemId,...d};retryOp.current=op;}
   const response=await session.request(url(assignmentId)+'/draft',op,{signal:abort.current.signal,method:'PUT'});if(!valid())return false;
   version.current=getVersion(response);
   retryOp.current=null;
  }return valid();}catch(e){if(valid()){setConflict(statusOf(e)===409);setFailure(statusOf(e)===409?'Версия работы изменилась. Ваш черновик не перезаписан. Повторите сохранение или обновите страницу после согласования.':'Не удалось сохранить. Черновик остался на этой странице. Повторите сохранение.');}return false;}
  finally{running.current=null;if(valid()){setSaving(false);syncDirty();}}})();
  running.current=task;return task;
 },[assignmentId,onDirty,session,syncDirty,valid]);
 function update(itemId:string,patch:Draft){
  const next={...(latest.current[itemId]??{}),...patch};latest.current={...latest.current,[itemId]:next};setDrafts(latest.current);pending.current.set(itemId,next);setDirty(true);onDirty(true);
 }
 useEffect(()=>{if(!dirty||failure||action)return;const timeout=window.setTimeout(()=>void flush(),700);return()=>clearTimeout(timeout);},[drafts,dirty,failure,action,flush]);
 async function go(next:number){if(!work||action||refreshing||next<0||next>=work.items.length||next===index)return;if(!training&&!await flush())return;if(!valid())return;rememberItem(session,work,next);setIndex(next);setTrainingReveal(false);requestAnimationFrame(()=>{const target=heading.current;target?.focus({preventScroll:true});target?.scrollIntoView({block:'start',behavior:'instant'});});}
 async function back(){if(saving||action||refreshing||attachmentBlocksSubmit(attachmentView)||submitOp.current)return;if(await flush()&&valid()){startOp.current=null;onDirty(false);onBack();}}
 async function discardConflict(){if(saving||action||refreshing)return;setRefreshing(true);try{const saved=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;pending.current.clear();retryOp.current=null;submitOp.current=null;install(saved);setConflict(false);setFailure('');syncDirty();}catch{if(valid())setFailure('Не удалось загрузить сохранённые ответы. Черновик остался на этой странице.');}finally{if(valid())setRefreshing(false);}}
 async function start(){
  if(!work||action)return;setAction('start');setFailure('');startOp.current??=crypto.randomUUID();syncDirty();
  try{await session.request(url(assignmentId)+'/start',{operationId:startOp.current},{signal:abort.current.signal});if(!valid())return;
   const w=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;if(!w.attempt.startedAt)throw Error('Не подтверждено начало.');install(w);startOp.current=null;
  }catch(e){if(valid()){
    // Another tab may already have started this attempt, or the successful response was lost.
    // Read the authoritative attempt; never restart the timer or replace its version blindly.
    try{const saved=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;if(saved.attempt.startedAt||saved.attempt.submittedAt){install(saved);startOp.current=null;setFailure('');return;}}catch{/* keep exact operation ID for an uncertain replay */}
    if(!valid())return;if((statusOf(e)??500)<500)startOp.current=null;setFailure('Не удалось подтвердить начало работы. Таймер мог начаться. Повторите запуск.');
  }}finally{if(valid()){setAction(null);syncDirty();}}
 }
 async function refreshSubmitted(){
  setRefreshing(true);try{const w=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;install(w);if(!w.attempt.submittedAt){setFailure('Работа отправлена, но результат ещё не подтверждён. Обновите.');return;}accepted.current=false;submitOp.current=null;setFailure('');}catch{if(valid())setFailure('Работа отправлена. Не удалось загрузить результат; обновите.');}finally{if(valid()){setRefreshing(false);syncDirty();}}
 }
 async function submit(){
  if(!work||action||attachmentBlocksSubmit(attachmentView)||training||(!work.policy.allowLate&&Date.parse(work.deadlineAt)<=Date.now()&&!submitOp.current))return;
  if(accepted.current){await refreshSubmitted();return;}
  if(work.attempt.submittedAt)return;
  setAction('submit');setFailure('');
  try{
   if(!await flush()||!valid())return;
   const ids=stagedAttachmentIds(attachmentView);submitOp.current??={submissionId:crypto.randomUUID(),version:version.current,...(ids.length?{attachmentIds:ids}:{})};syncDirty();
   const result=await session.request(url(assignmentId)+'/submit',submitOp.current,{signal:abort.current.signal});
   if(!valid())return;
   accepted.current=true;if(ids.length)attachments.confirm(assignmentId);
   let saved:NativeWork|null=null;try{saved=readWork(result);}catch{/* fallback to authoritative read */}
   if(saved?.attempt.submittedAt){install(saved);accepted.current=false;submitOp.current=null;setFailure('');}else await refreshSubmitted();
  }catch(e){if(valid()){const status=statusOf(e);if(status&&status<500){submitOp.current=null;setConflict(status===409);setFailure(status===409?'Работа изменилась. Обновите работу, чтобы проверить отправку.':'Сервер не принял работу. Проверьте срок и повторите.');}else setFailure('Не удалось подтвердить сдачу. Повторите отправку без изменения ответов.');}}
  finally{if(valid()){setAction(null);syncDirty();}}
 }
 // Opening untimed work can prepare its draft. Timed attempts always wait for the explicit Start action.
 useEffect(()=>{if(work&&loaded&&!work.policy.timerMinutes&&!work.attempt.startedAt&&!work.attempt.submittedAt&&!startOp.current&&(work.policy.allowLate||Date.parse(work.deadlineAt)>Date.now()))void start();},[work,loaded]);
 if(!work)return <section className="tas-student-view native-hw-workspace" data-testid="native-homework-workspace"><button type="button" className="tas-student-secondary native-hw-back" onClick={onBack}>‹ К заданиям</button><section className="tas-student-panel">{!loaded?<LoadingState variant="list" rows={3}>Открываем работу…</LoadingState>:<><p role="alert">{failure}</p><button className="tas-student-secondary" onClick={()=>void load()}>Повторить</button></>}</section></section>;
 const item=work.items[index]??work.items[0]!,submitted=!!work.attempt.submittedAt,expires=deadline(work),remaining=Math.max(0,Math.ceil((expires-now)/1000));
 const requiresStart=!work.attempt.startedAt&&!submitted;
 const locked=!training&&(!!lockedReason(work,now)||!!submitOp.current||accepted.current||!!action||refreshing||requiresStart);
 const draft=(training?trainingDraft:drafts)[item.itemId]??{};
 const done=work.items.filter(i=>isAnswered(i,drafts[i.itemId])).length;
 const automatic=work.items.filter(i=>i.answerKind!=='manual'&&typeof i.result?.correct==='boolean');
 const automaticCorrect=automatic.filter(i=>i.result?.correct===true).length;
 const manualPending=work.items.filter(i=>i.answerKind==='manual'&&i.result&&i.result.points==null).length;
 const spec=item.answerKind==='ordered-table'?parseOrderedTableSpec(item.answerSpec):null;
 const rows=draft.rows??(spec?blankOrderedTable(spec):[]);
 const annotate=item.teacherAnnotation??item.result?.teacherDrawing??item.result?.teacherAnnotation;
 const sharedOwner=item.stimulusId?work.items.find(i=>i.stimulusId===item.stimulusId&&!i.sharedStatement?.length)??item:item;
 const hardLate=!work.policy.allowLate&&Date.parse(work.deadlineAt)<=now;
 const frozen=!submitted&&!requiresStart&&now>=expires;
 const frozenUnsaved=frozen&&!hardLate&&(pending.current.size>0||!!retryOp.current)&&!submitOp.current;
 const patch=(value:Draft)=>{if(training){setTrainingDraft(old=>({...old,[item.itemId]:{...(old[item.itemId]??{}),...value}}));}else if(!locked)update(item.itemId,value);};
 function solutionBody(value:NonNullable<NonNullable<NativeItem['result']>['solution']>):ReactNode{
 if(typeof value==='string')return <p className="tas-student-copy">{value}</p>;
 return <>{value.map((part,i)=>'blocks' in part&&Array.isArray(part.blocks)?<section key={i} className="native-hw-solution-section">{part.title&&<h4>{part.title}</h4>}<NativeBlocks blocks={part.blocks} session={session} item={item}/></section>:null)}{value.every(part=>'type' in part)&&<NativeBlocks blocks={value as Block[]} session={session} item={item}/>}</>;
 }
 function expectedAnswer(value:unknown):ReactNode{
 if(typeof value==='string')return <p>Ответ: {value}</p>;
 if(!value||typeof value!=='object')return null;
 const answer=value as {accepted?:unknown;acceptedTables?:unknown};
 if(Array.isArray(answer.accepted)&&answer.accepted.length&&answer.accepted.every(a=>typeof a==='string'))return <p>Ответ: {answer.accepted.join(' / ')}</p>;
 if(Array.isArray(answer.acceptedTables)&&answer.acceptedTables.length&&Array.isArray(answer.acceptedTables[0]))return <div><p>Правильная таблица:</p>{(answer.acceptedTables[0] as unknown[]).map((r,i)=>Array.isArray(r)?<p key={i}>{r.filter(c=>typeof c==='string').join(' · ')}</p>:null)}</div>;
 return null;
 }
 function answerField():ReactNode{
  if(spec)return <OrderedTableAnswer spec={spec} rows={rows} onChange={rows=>patch({rows})} disabled={locked}/>;
  if(item.answerKind==='choice'&&item.choices?.length)return <fieldset className="native-hw-choices"><legend>Ваш ответ</legend>{item.choices.map((choice,i)=><label key={i}><input data-native-choice type="radio" name={'native-answer-'+item.itemId} checked={draft.answer===choice} value={choice} disabled={locked} onChange={()=>patch({answer:choice})}/><span>{choice}</span></label>)}</fieldset>;
  if(item.answerKind==='manual')return <label className="native-hw-label">Ваше решение<textarea data-testid="native-homework-answer" placeholder="Напишите решение" value={draft.answer??''} onChange={e=>patch({answer:e.target.value})} readOnly={locked} maxLength={10000}/></label>;
  return <label className="native-hw-label">Ваш ответ<input data-testid="native-homework-answer" value={draft.answer??''} onChange={e=>patch({answer:e.target.value})} readOnly={locked} maxLength={1000} placeholder="Введите ответ" autoComplete="off"/></label>;
 }
 return <section className="tas-student-view native-hw-workspace" data-testid="native-homework-workspace" aria-label="Домашняя работа">
  <header className="native-hw-header"><button type="button" className="tas-student-secondary native-hw-back" onClick={()=>void back()} disabled={saving||!!action||refreshing||!!submitOp.current}>‹ К заданиям</button><div><h1>{work.title}</h1><p className="tas-student-muted">Срок: {dateLabel(work.deadlineAt)}{training?' · Тренировка':''}</p></div>{Number.isFinite(expires)&&!submitted&&!requiresStart&&<span className="native-hw-timer" aria-label="Оставшееся время">{Math.floor(remaining/3600).toString().padStart(2,'0')}:{Math.floor(remaining%3600/60).toString().padStart(2,'0')}:{(remaining%60).toString().padStart(2,'0')}</span>}</header>
  <section className="tas-student-panel native-hw-progress"><div className="tas-student-heading"><strong>{done} / {work.items.length} заданий заполнено</strong><span data-testid="native-homework-save-state" role="status" className="tas-student-muted">{submitted?'Сдано':requiresStart?'Работа ещё не начата':saving?'Сохраняем…':dirty?'Не сохранено':'Черновик сохранён'}</span></div><DataProgress motionKey={"student-homework:"+work.id+":"+work.attempt.id} max={work.items.length} value={done} label="Прогресс работы"/></section>
  {failure&&<section role="alert" className="tas-student-panel native-hw-message"><p>{failure}</p>{retryOp.current||pending.current.size?<button disabled={saving||refreshing} className="tas-student-secondary" onClick={()=>void flush()}>Повторить сохранение</button>:null}{conflict&&!frozenUnsaved&&<button type="button" className="tas-student-secondary" disabled={saving||!!action||refreshing} onClick={()=>void discardConflict()}>Отбросить неподтверждённый черновик и обновить</button>}{accepted.current&&<button disabled={refreshing} className="tas-student-secondary" onClick={()=>void refreshSubmitted()}>Обновить результат</button>}</section>}
  {requiresStart?<section className="tas-student-panel"><h2>{work.policy.timerMinutes?'Работа на время':'Открываем черновик'}</h2><p>{work.policy.timerMinutes?'После запуска будет доступно '+work.policy.timerMinutes+' мин. Таймер не останавливается при закрытии страницы.':'Сервер откроет ваш личный черновик.'} Можно сдавать не все задания.</p><button className="tas-student-primary" disabled={!!action||hardLate} onClick={()=>void start()}>{action==='start'?'Запускаем…':'Начать работу'}</button></section>:<>
  {submitted&&<section className="tas-student-panel native-hw-message" data-testid="native-homework-result"><strong>Работа сдана{work.scorePercent!=null?' · '+work.scorePercent+'%':''}</strong>{work.scorePercent!=null&&<p className="tas-student-muted">{work.scoreLabel||'Доля баллов по работе, не официальный балл экзамена.'}</p>}{automatic.length>0&&<p>Первая часть: <strong>{automaticCorrect} из {automatic.length}</strong></p>}{manualPending>0&&<p>Развёрнутые задания, ожидающие проверки: {manualPending}</p>}<p>{work.policy.reveal==='never'?'Разбор ответов не предусмотрен.':item.result?'Разбор доступен в каждом задании.':'Разбор ещё не доступен.'}</p>{work.policy.allowResubmission&&<p>Повторную официальную сдачу открывает преподаватель.</p>}{(training||work.policy.allowResubmission&&work.items.some(i=>!!i.result))&&<button type="button" className="tas-student-secondary" onClick={()=>{setTraining(v=>!v);setTrainingReveal(false);setTrainingDraft({});}}>{training?'Вернуться к сданной работе':'Потренироваться отдельно'}</button>}</section>}
  {lockedReason(work,now)&&!training&&!submitted&&<p role="status" className="tas-student-muted">{lockedReason(work,now)} {hardLate?'Срок сдачи истёк.':frozenUnsaved?'Есть неподтверждённые записи. Можно восстановить серверный черновик и сдать его.':'Можно сдать сохранённые ответы.'}</p>}
  {frozenUnsaved&&<section className="tas-student-panel native-hw-message" role="status"><strong>Время вышло до сохранения последних изменений</strong><p>После окончания таймера новые записи не принимаются. Загрузите последний подтверждённый сервером черновик, чтобы сдать сохранённые ответы. Неподтверждённые изменения будут отброшены только после успешной загрузки.</p><button className="tas-student-secondary" type="button" disabled={saving||!!action||refreshing} onClick={()=>void discardConflict()}>{refreshing?'Обновляем…':'Использовать сохранённые ответы'}</button></section>}
  <nav className="native-hw-task-nav" aria-label="Задания">{work.items.map((it,i)=><button type="button" key={it.itemId} data-item-id={it.itemId} aria-current={i===index?'step':undefined} aria-label={'Задание '+(i+1)+' из '+work.items.length+', номер '+it.number+(isAnswered(it,drafts[it.itemId])?', заполнено':', не заполнено')} data-filled={isAnswered(it,drafts[it.itemId])?'true':'false'} className="tas-student-secondary" onClick={()=>void go(i)} disabled={!!action||refreshing}><span aria-hidden="true">{i+1}</span><small aria-hidden="true" className="native-hw-exam-number">· №{it.number}</small></button>)}</nav>
  <div className="native-hw-grid">
    <article className="tas-student-panel native-hw-task"><h2 ref={heading} tabIndex={-1}>Задание {index+1} из {work.items.length} <span className="native-hw-exam-number">· №{item.number}</span></h2><p className="tas-student-muted">{item.topic}{item.subtopic?' · '+item.subtopic:''}</p>{work.prompt&&<p className="tas-student-copy">{work.prompt}</p>}
      {item.sharedStatement?.length?<section className="native-hw-common"><h3>Общее условие и контекст первого задания</h3><PracticeStatement className="native-hw-statement" blocks={item.sharedStatement} renderAsset={block=><NativeAsset item={sharedOwner} session={session} block={block}/>}/></section>:null}
      <PracticeStatement className="native-hw-statement" blocks={item.statement} renderAsset={block=><NativeAsset item={item} session={session} block={block}/>}/>{answerField()}
      {training&&item.result&&<button type="button" className="tas-student-secondary" onClick={()=>setTrainingReveal(v=>!v)}>{trainingReveal?'Скрыть разбор':'Показать разбор для самопроверки'}</button>}
      {submitted&&item.result&&(!training||trainingReveal)&&<section className="native-hw-result" data-testid="native-homework-item-result"><h3>{training?'Разбор исходной сдачи':item.result.correct===true?'Верно':item.result.correct===false?(item.result.points&&item.result.points>0?'Частично верно':'Неверно'):'Проверка преподавателем'}</h3>{item.result.points!=null&&<p>Баллы: {item.result.points} из {item.result.maxPoints??item.maxPoints??1}</p>}{item.result.feedback&&<p>{item.result.feedback}</p>}{expectedAnswer(item.result.answer)}{item.result.solution&&solutionBody(item.result.solution)}</section>}
    </article>
    <div data-testid="native-homework-board" className="native-hw-board" key={item.itemId+'-'+(training?'training':submitted?'submitted':'draft')}>
      <NativeDrawingBoard value={draft.drawing} onChange={drawing=>patch({drawing})} disabled={locked} label="Поле для решения" statusLabel={training?'Тренировка не изменяет сданную работу.':submitted?'Решение зафиксировано при сдаче.':'Записи сохраняются вместе с черновиком задания.'}/>
      {submitted&&!training&&annotate&&<NativeDrawingBoard value={annotate} onChange={()=>{}} disabled label="Пометки преподавателя" statusLabel="Ваше исходное решение не изменено."/>}
    </div>
  </div>
  {!training&&work.items.some(i=>i.answerKind==='manual')&&<section className="tas-student-panel"><h3>Фото решения (необязательно)</h3><p className="tas-student-muted">Можно приложить одно фото развёрнутого решения ко всей работе.</p><HomeworkAttachmentPicker session={session} id={assignmentId} submitted={submitted} locked={locked}/></section>}
  <footer className="native-hw-footer"><div className="tas-student-actions"><button type="button" className="tas-student-secondary" disabled={index===0||!!action||refreshing} onClick={()=>void go(index-1)}>‹ Предыдущее</button><button type="button" className="tas-student-secondary" data-testid="native-homework-next" disabled={index===work.items.length-1||!!action||refreshing} onClick={()=>void go(index+1)}>Следующее ›</button></div>{!submitted&&!training&&<div className="native-hw-submit"><p className="tas-student-muted">{work.items.length-done>0?'Без ответа: '+(work.items.length-done)+'. Можно отправить работу частично.':'Ответы есть во всех заданиях.'}</p><button type="button" data-testid="native-homework-submit" className="tas-student-primary" disabled={!!action||saving||refreshing||attachmentBlocksSubmit(attachmentView)||frozenUnsaved||(hardLate&&!submitOp.current)} onClick={()=>void submit()}>{action==='submit'?'Отправляем…':accepted.current?'Обновить результат':submitOp.current?'Повторить отправку':frozen?'Сдать сохранённые ответы':'Сдать работу'}</button></div>}</footer>
  </>}
 </section>;
}
