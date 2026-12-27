import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {PracticeMath} from '../shared/practice/math';
import {practiceTextBoundary} from '../shared/practice/practice-text';
import type {Block} from '../shared/practice/practice-api';
import {OrderedTableAnswer} from '../shared/practice/OrderedTableAnswer';
import {blankOrderedTable,parseOrderedTableSpec,type OrderedTableRows} from '../shared/practice/practice-ordered-table';
import {StudioDrawingPractice} from '../shared/studio/drawing';
import {studioDrawingLimits,validStudioInkSnapshot,type StudioInkSnapshot} from '../shared/studio/drawing-model';
import {practiceAttachmentKind,practiceAssetAccept,safeAttachmentName} from '../shared/practice/practice-transport';
import {HomeworkAttachmentPicker,useHomeworkAttachmentView,attachmentBlocksSubmit,stagedAttachmentIds} from './HomeworkAttachmentPicker';
import type {StudentSessionAdapter,StudentAssignment,StudentWork} from './contracts';
import {dateLabel,statusOf} from './contracts';
import './native-homework.css';

export type NativeDrawing={strokes:{color:string;width:number;points:{x:number;y:number}[]}[]};
type Draft={answer?:string;rows?:OrderedTableRows;drawing?:NativeDrawing};
type NativeItem={itemId:string;taskId:string;revision:number;number:number;topic:string;subtopic?:string|null;statement:Block[];sharedStatement?:Block[];stimulusId?:string|null;answerKind:'exact'|'choice'|'manual'|'ordered-table';choices?:string[];answerSpec?:unknown;draft?:Draft|null;result?:{correct?:boolean|null;feedback?:string|null;solution?:Block[]|string|null;teacherAnnotation?:NativeDrawing|null}|null;teacherAnnotation?:NativeDrawing|null};
type NativeWork={id:string;title:string;deadlineAt:string;prompt?:string|null;policy:{timerMinutes?:number|null;allowLate:boolean;allowResubmission:boolean;reveal:'afterSubmission'|'afterGrading'|'afterDeadline'|'never'};attempt:{id:string;version:number;startedAt?:string|null;submittedAt?:string|null;expiresAt?:string|null};items:NativeItem[];completedCount:number;totalCount:number};
type Operation={operationId:string;version:number;itemId:string}&Draft;
const url=(id:string)=>'homework/native/assignments/'+encodeURIComponent(id);
const readWork=(v:unknown):NativeWork=>{
 if(!v||typeof v!=='object')throw Error('Не удалось открыть задания.');
 const w=v as NativeWork;
 if(typeof w.id!=='string'||typeof w.title!=='string'||typeof w.deadlineAt!=='string'||!w.policy||!w.attempt||typeof w.attempt.id!=='string'||!Number.isSafeInteger(w.attempt.version)||!Array.isArray(w.items)||!w.items.length||w.items.length>100||w.items.some(i=>typeof i.itemId!=='string'||typeof i.taskId!=='string'||!Number.isSafeInteger(i.revision)||!Array.isArray(i.statement)||!['exact','choice','manual','ordered-table'].includes(i.answerKind)))throw Error('Сервер вернул неполную работу.');
 return w;
};
const getVersion=(v:unknown)=>{if(v&&typeof v==='object'&&'version'in v&&typeof v.version==='number'&&Number.isSafeInteger(v.version))return v.version;if(v&&typeof v==='object'&&'attempt'in v)return getVersion(v.attempt);throw Error('Сервер не подтвердил версию.');};
const getWork=async (session:StudentSessionAdapter,id:string,signal?:AbortSignal)=>readWork(await session.request(url(id)+'/work',undefined,{signal}));
const isAnswered=(d?:Draft|null)=>!!(d?.answer?.trim()||d?.rows?.some(r=>r.some(c=>c.trim()))||d?.drawing?.strokes?.length);
const serverInk=(ink:StudioInkSnapshot):NativeDrawing=>({strokes:ink.map(stroke=>({color:'#222222',width:2,points:stroke.map(([x,y])=>({x:x/studioDrawingLimits.width,y:y/studioDrawingLimits.height}))}))});
const localInk=(drawing?:NativeDrawing|null):StudioInkSnapshot=>{
 if(!drawing||!Array.isArray(drawing.strokes))return [];
 const s=drawing.strokes.map(stroke=>Array.isArray(stroke.points)?stroke.points.map(p=>[Math.round(p.x*studioDrawingLimits.width),Math.round(p.y*studioDrawingLimits.height)] as const):[]);
 return validStudioInkSnapshot(s)?s:[];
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

export function NativeHomeworkCard({session,row,assignment,onOpen}:{session:StudentSessionAdapter;row:StudentWork;assignment:StudentAssignment;onOpen:()=>void}){
 const [work,setWork]=useState<NativeWork|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{const c=new AbortController();setFailed(false);getWork(session,row.id,c.signal).then(w=>{if(!c.signal.aborted)setWork(w);}).catch(()=>{if(!c.signal.aborted)setFailed(true);});return()=>c.abort();},[session,row.id,assignment.submittedAt]);
 const done=work?.completedCount??0,total=work?.totalCount??work?.items.length??0;
 return <article className="tas-student-panel tas-student-work native-hw-card" data-testid="native-homework-card" data-assignment-id={row.id} id={'student-work-'+row.id} tabIndex={-1}>
  <header className="tas-student-heading"><h3>{row.title}</h3><span className="tas-student-status">{row.status}</span></header>
  <p className="tas-student-muted">Срок: {row.deadline}</p>
  {work?<><progress max={Math.max(total,1)} value={Math.min(done,total)} aria-label="Решено заданий"/><p className="tas-student-muted">{done} из {total} заданий заполнено{work.policy.timerMinutes?' · '+work.policy.timerMinutes+' мин.':''}</p></>:failed?<p className="tas-student-muted">Прогресс пока недоступен. Откройте работу для обновления.</p>:<p role="status" className="tas-student-muted">Загружаем прогресс…</p>}
  {row.submitted&&assignment.scorePercent!=null&&<strong>Результат: {assignment.scorePercent}%</strong>}
  <div className="tas-student-actions"><button data-testid="native-homework-open" className="tas-student-primary" type="button" onClick={onOpen}>{row.submitted?'Посмотреть работу':done>0?'Продолжить':'Открыть работу'}</button></div>
 </article>;
}

export function NativeHomeworkWorkspace({session,assignmentId,onBack,onDirty}:{session:StudentSessionAdapter;assignmentId:string;onBack:()=>void;onDirty:(value:boolean)=>void}){
 const [work,setWork]=useState<NativeWork|null>(null),[loaded,setLoaded]=useState(false),[failure,setFailure]=useState(''),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[index,setIndex]=useState(0),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false),[action,setAction]=useState<'start'|'submit'|null>(null),[refreshing,setRefreshing]=useState(false),[now,setNow]=useState(Date.now()),[training,setTraining]=useState(false),[trainingDraft,setTrainingDraft]=useState<Record<string,Draft>>({});
 const pending=useRef(new Map<string,Draft>()),retryOp=useRef<Operation|null>(null),running=useRef<Promise<boolean>|null>(null),version=useRef(0),startOp=useRef<string|null>(null),submitOp=useRef<{submissionId:string;version:number;attachmentIds?:readonly string[]}|null>(null),latest=useRef<Record<string,Draft>>({}),active=useRef(true),scope=useRef(session.getSnapshot()),abort=useRef(new AbortController()),accepted=useRef(false),heading=useRef<HTMLHeadingElement>(null);
 const {controller:attachments,view:attachmentView}=useHomeworkAttachmentView(session,assignmentId);
 const valid=useCallback(()=>{const s=session.getSnapshot(),a=scope.current;return active.current&&s.phase==='ready'&&s.sessionVersion===a.sessionVersion&&s.account?.id===a.account?.id&&s.account?.workspaceId===a.account?.workspaceId;},[session]);
 const syncDirty=useCallback(()=>{const value=!!pending.current.size||!!retryOp.current||!!submitOp.current||!!startOp.current;setDirty(value);onDirty(value||!!running.current);},[onDirty]);
 const install=useCallback((w:NativeWork)=>{version.current=w.attempt.version;const next=Object.fromEntries(w.items.map(i=>[i.itemId,i.draft??{}]));latest.current=next;setDrafts(next);setWork(w);},[]);
 const load=useCallback(async()=>{setLoaded(false);setFailure('');try{const w=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;install(w);setIndex(0);}catch{if(valid())setFailure('Не удалось загрузить работу. Повторите попытку.');}finally{if(valid())setLoaded(true);}},[session,assignmentId,valid,install]);
 useEffect(()=>{active.current=true;scope.current=session.getSnapshot();abort.current=new AbortController();void load();const clock=window.setInterval(()=>setNow(Date.now()),1000);return()=>{active.current=false;abort.current.abort();clearInterval(clock);};},[load,session]);
 useLayoutEffect(()=>{onDirty(dirty||saving||!!action||attachmentBlocksSubmit(attachmentView));},[onDirty,dirty,saving,action,attachmentView]);
 useEffect(()=>{if(!dirty&&!saving&&!action)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty,saving,action]);
 const flush=useCallback(()=>{
  if(running.current)return running.current;
  if(!valid())return Promise.resolve(false);
  if(!pending.current.size&&!retryOp.current)return Promise.resolve(true);
  setSaving(true);setFailure('');onDirty(true);
  const task=(async()=>{try{while(valid()){
   let op=retryOp.current; if(!op){const next=pending.current.entries().next();if(next.done)break;const [itemId,d]=next.value;pending.current.delete(itemId);op={operationId:crypto.randomUUID(),version:version.current,itemId,...d};retryOp.current=op;}
   const response=await session.request(url(assignmentId)+'/draft',op,{signal:abort.current.signal,method:'PUT'});if(!valid())return false;
   version.current=getVersion(response);
   retryOp.current=null;
  }return valid();}catch(e){if(valid())setFailure(statusOf(e)===409?'Версия работы изменилась. Ваш черновик не перезаписан. Повторите сохранение или обновите страницу после согласования.':'Не удалось сохранить. Черновик остался на этой странице. Повторите сохранение.');return false;}
  finally{running.current=null;if(valid()){setSaving(false);syncDirty();}}})();
  running.current=task;return task;
 },[assignmentId,onDirty,session,syncDirty,valid]);
 function update(itemId:string,patch:Draft){
  const next={...(latest.current[itemId]??{}),...patch};latest.current={...latest.current,[itemId]:next};setDrafts(latest.current);pending.current.set(itemId,next);setDirty(true);onDirty(true);
 }
 useEffect(()=>{if(!dirty||failure||action)return;const timeout=window.setTimeout(()=>void flush(),700);return()=>clearTimeout(timeout);},[drafts,dirty,failure,action,flush]);
 async function go(next:number){if(!work||next<0||next>=work.items.length||next===index)return;if(!training&&!await flush())return;if(!valid())return;setIndex(next);requestAnimationFrame(()=>heading.current?.focus({preventScroll:true}));}
 async function back(){if(saving||action||attachmentBlocksSubmit(attachmentView)||submitOp.current||startOp.current)return;if(await flush()&&valid()){onDirty(false);onBack();}}
 async function start(){
  if(!work||action)return;setAction('start');setFailure('');startOp.current??=crypto.randomUUID();syncDirty();
  try{await session.request(url(assignmentId)+'/start',{operationId:startOp.current},{signal:abort.current.signal});if(!valid())return;
   const w=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;install(w);startOp.current=null;
  }catch{if(valid())setFailure('Не удалось подтвердить начало работы. Повторите запуск.');}finally{if(valid()){setAction(null);syncDirty();}}
 }
 async function refreshSubmitted(){
  setRefreshing(true);try{const w=await getWork(session,assignmentId,abort.current.signal);if(!valid())return;install(w);if(!w.attempt.submittedAt){setFailure('Работа отправлена, но результат ещё не подтверждён. Обновите.');return;}accepted.current=false;submitOp.current=null;setFailure('');}catch{if(valid())setFailure('Работа отправлена. Не удалось загрузить результат; обновите.');}finally{if(valid()){setRefreshing(false);syncDirty();}}
 }
 async function submit(){
  if(!work||action||attachmentBlocksSubmit(attachmentView)||training)return;
  if(accepted.current){await refreshSubmitted();return;}
  if(work.attempt.submittedAt)return;
  setAction('submit');setFailure('');
  try{
   if(!await flush()||!valid())return;
   const ids=stagedAttachmentIds(attachmentView);submitOp.current??={submissionId:crypto.randomUUID(),version:version.current,...(ids.length?{attachmentIds:ids}:{})};syncDirty();
   await session.request(url(assignmentId)+'/submit',submitOp.current,{signal:abort.current.signal});
   if(!valid())return;
   accepted.current=true;if(ids.length)attachments.confirm(assignmentId);
   await refreshSubmitted();
  }catch(e){if(valid()){const status=statusOf(e);if(status&&status<500){submitOp.current=null;setFailure(status===409?'Работа изменилась. Обновите работу, чтобы проверить отправку.':'Сервер не принял работу. Проверьте срок и повторите.');}else setFailure('Не удалось подтвердить сдачу. Повторите отправку без изменения ответов.');}}
  finally{if(valid()){setAction(null);syncDirty();}}
 }
 if(!work)return <section className="tas-student-view native-hw-workspace" data-testid="native-homework-workspace"><button type="button" className="tas-student-secondary native-hw-back" onClick={onBack}>‹ К заданиям</button><section className="tas-student-panel">{!loaded?<p role="status" data-tas-read-state="loading">Открываем работу…</p>:<><p role="alert">{failure}</p><button className="tas-student-secondary" onClick={()=>void load()}>Повторить</button></>}</section></section>;
 const item=work.items[index]??work.items[0]!,submitted=!!work.attempt.submittedAt,expires=deadline(work),remaining=Math.max(0,Math.ceil((expires-now)/1000));
 const requiresStart=!!work.policy.timerMinutes&&!work.attempt.startedAt&&!submitted;
 const locked=!training&&(!!lockedReason(work,now)||!!submitOp.current||accepted.current||!!action||requiresStart);
 const draft=(training?trainingDraft:drafts)[item.itemId]??{};
 const done=work.items.filter(i=>isAnswered(drafts[i.itemId])).length;
 const spec=item.answerKind==='ordered-table'?parseOrderedTableSpec(item.answerSpec):null;
 const rows=draft.rows??(spec?blankOrderedTable(spec):[]);
 const annotate=item.teacherAnnotation??item.result?.teacherAnnotation;
 const patch=(value:Draft)=>{if(training){setTrainingDraft(old=>({...old,[item.itemId]:{...(old[item.itemId]??{}),...value}}));}else if(!locked)update(item.itemId,value);};
 function answerField():ReactNode{
  if(spec)return <OrderedTableAnswer spec={spec} rows={rows} onChange={rows=>patch({rows})} disabled={locked}/>;
  if(item.answerKind==='choice'&&item.choices?.length)return <fieldset className="native-hw-choices"><legend>Ваш ответ</legend>{item.choices.map((choice,i)=><label key={i}><input data-native-choice type="radio" name={'native-answer-'+item.itemId} checked={draft.answer===choice} value={choice} disabled={locked} onChange={()=>patch({answer:choice})}/><span>{choice}</span></label>)}</fieldset>;
  if(item.answerKind==='manual')return <label className="native-hw-label">Ваше решение<textarea data-testid="native-homework-answer" placeholder="Напишите решение" value={draft.answer??''} onChange={e=>patch({answer:e.target.value})} readOnly={locked} maxLength={10000}/></label>;
  return <label className="native-hw-label">Ваш ответ<input data-testid="native-homework-answer" value={draft.answer??''} onChange={e=>patch({answer:e.target.value})} readOnly={locked} maxLength={1000} placeholder="Введите ответ" autoComplete="off"/></label>;
 }
 return <section className="tas-student-view native-hw-workspace" data-testid="native-homework-workspace" aria-label="Домашняя работа">
  <header className="native-hw-header"><button type="button" className="tas-student-secondary native-hw-back" onClick={()=>void back()} disabled={saving||!!action||!!submitOp.current||!!startOp.current}>‹ К заданиям</button><div><h1>{work.title}</h1><p className="tas-student-muted">Срок: {dateLabel(work.deadlineAt)}{training?' · Тренировка':''}</p></div>{Number.isFinite(expires)&&!submitted&&!requiresStart&&<span className="native-hw-timer" aria-label="Оставшееся время">{Math.floor(remaining/3600).toString().padStart(2,'0')}:{Math.floor(remaining%3600/60).toString().padStart(2,'0')}:{(remaining%60).toString().padStart(2,'0')}</span>}</header>
  <section className="tas-student-panel native-hw-progress"><div className="tas-student-heading"><strong>{done} / {work.items.length} заданий заполнено</strong><span data-testid="native-homework-save-state" role="status" className="tas-student-muted">{submitted?'Сдано':saving?'Сохраняем…':dirty?'Не сохранено':'Черновик сохранён'}</span></div><progress max={work.items.length} value={done} aria-label="Прогресс работы"/></section>
  {failure&&<section role="alert" className="tas-student-panel native-hw-message"><p>{failure}</p>{retryOp.current||pending.current.size?<button disabled={saving} className="tas-student-secondary" onClick={()=>void flush()}>Повторить сохранение</button>:null}{accepted.current&&<button disabled={refreshing} className="tas-student-secondary" onClick={()=>void refreshSubmitted()}>Обновить результат</button>}</section>}
  {requiresStart?<section className="tas-student-panel"><h2>Работа на время</h2><p>После запуска будет доступно {work.policy.timerMinutes} мин. Таймер не останавливается при закрытии страницы. Можно сдавать не все задания.</p><button className="tas-student-primary" disabled={!!action} onClick={()=>void start()}>{action==='start'?'Запускаем…':'Начать работу'}</button></section>:<>
  {submitted&&<section className="tas-student-panel native-hw-message" data-testid="native-homework-result"><strong>Работа сдана</strong><p>{work.policy.reveal==='never'?'Разбор ответов не предусмотрен.':item.result?'Разбор доступен в каждом задании.':'Разбор ещё не доступен.'}</p>{work.policy.allowResubmission&&<p>Повторную официальную сдачу открывает преподаватель.</p>}<button type="button" className="tas-student-secondary" onClick={()=>{setTraining(v=>!v);setTrainingDraft({});}}>{training?'Вернуться к сданной работе':'Потренироваться отдельно'}</button></section>}
  {lockedReason(work,now)&&!training&&!submitted&&<p role="status" className="tas-student-muted">{lockedReason(work,now)} Сохранённые ответы доступны для сдачи.</p>}
  <nav className="native-hw-task-nav" aria-label="Задания">{work.items.map((it,i)=><button type="button" key={it.itemId} data-item-id={it.itemId} aria-current={i===index?'step':undefined} aria-label={'Задание '+it.number+(isAnswered(drafts[it.itemId])?', заполнено':', не заполнено')} data-filled={isAnswered(drafts[it.itemId])?'true':'false'} className="tas-student-secondary" onClick={()=>void go(i)} disabled={!!action}>{it.number}</button>)}</nav>
  <div className="native-hw-grid">
    <article className="tas-student-panel native-hw-task"><h2 ref={heading} tabIndex={-1}>Задание {item.number}</h2><p className="tas-student-muted">{item.topic}{item.subtopic?' · '+item.subtopic:''}</p>{work.prompt&&<p className="tas-student-copy">{work.prompt}</p>}
      {item.sharedStatement?.length?<section className="native-hw-common"><h3>Общее условие</h3><NativeBlocks blocks={item.sharedStatement} session={session} item={item}/></section>:null}
      <NativeBlocks blocks={item.statement} session={session} item={item}/>{answerField()}
      {submitted&&!training&&item.result&&<section className="native-hw-result" data-testid="native-homework-item-result"><h3>{item.result.correct===true?'Верно':item.result.correct===false?'Неверно':'Проверка преподавателем'}</h3>{item.result.feedback&&<p>{item.result.feedback}</p>}{item.result.solution&&(Array.isArray(item.result.solution)?<NativeBlocks blocks={item.result.solution} session={session} item={item}/>:<p className="tas-student-copy">{item.result.solution}</p>)}</section>}
    </article>
    <div data-testid="native-homework-board" className="native-hw-board" key={item.itemId}>
      <StudioDrawingPractice config={{label:'Поле для решения',prompt:'Пишите, чертите и решайте здесь.',grid:true}} disabled={locked} control={{kind:'local',own:localInk(draft.drawing),commit:ink=>patch({drawing:serverInk(ink)})}} statusLabel={training?'Тренировка не изменяет сданную работу.':submitted?'Решение зафиксировано при сдаче.':'Записи сохраняются вместе с черновиком задания.'}/>
      {submitted&&!training&&annotate&&<StudioDrawingPractice config={{label:'Пометки преподавателя',prompt:'Ваше исходное решение не изменено.',grid:true}} disabled control={{kind:'local',own:localInk(annotate),commit:()=>{}}} statusLabel="Пометки преподавателя. Только просмотр."/>}
    </div>
  </div>
  {!training&&work.items.some(i=>i.answerKind==='manual')&&<section className="tas-student-panel"><h3>Фото решения (необязательно)</h3><p className="tas-student-muted">Можно приложить одно фото развёрнутого решения ко всей работе.</p><HomeworkAttachmentPicker session={session} id={assignmentId} submitted={submitted} locked={locked}/></section>}
  <footer className="native-hw-footer"><div className="tas-student-actions"><button type="button" className="tas-student-secondary" disabled={index===0||!!action} onClick={()=>void go(index-1)}>‹ Предыдущее</button><button type="button" className="tas-student-secondary" data-testid="native-homework-next" disabled={index===work.items.length-1||!!action} onClick={()=>void go(index+1)}>Следующее ›</button></div>{!submitted&&!training&&<div className="native-hw-submit"><p className="tas-student-muted">{work.items.length-done>0?'Не заполнено: '+(work.items.length-done)+'. Можно отправить работу частично.':'Все задания заполнены.'}</p><button type="button" data-testid="native-homework-submit" className="tas-student-primary" disabled={!!action||saving||refreshing||attachmentBlocksSubmit(attachmentView)} onClick={()=>void submit()}>{action==='submit'?'Отправляем…':accepted.current?'Обновить результат':submitOp.current?'Повторить отправку':'Сдать работу'}</button></div>}</footer>
  </>}
 </section>;
}
