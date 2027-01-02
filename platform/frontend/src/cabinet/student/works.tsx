import {localZone} from '../shared/local-time';
import {ChapterTitle} from '../shared/ChapterTitle';
import {HomeworkAttachmentPicker,useHomeworkAttachmentView,attachmentBlocksSubmit,stagedAttachmentIds} from './HomeworkAttachmentPicker';
import {getHomeworkAttachmentController} from './homework-attachments';
import {attachmentMessage} from '../shared/homework/attachments';
import {DataNumber} from '../shared/data-motion';
import {LoadingState,noticeReadState,useReadReveal} from '../shared/ReadState';
import {useSectionMotion} from '../shared/motion';
import {Button,IconButton} from '../shared/Button';
import {useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,lazy,Suspense,type FormEvent,type ReactNode} from 'react';
import type {StudentSessionAdapter,StudentAssignment,StudentWorks,StudentWork} from './contracts';
import {dateLabel,statusOf,errorText} from './contracts';
import {getStudentSubmissionController} from './writer';
// @ts-expect-error The established production legacy module is plain JavaScript.
import {studentWorksModel} from '../../../../student-cabinet-view.mjs';
// @ts-expect-error Presentation-only shared deadline module is plain JavaScript.
import {nativeHomeworkDeadlineStatus} from '../../../../homework-deadline.mjs';
import {projectNativeHomeworkAttention} from '../shared/homework/homework-attention';
import './student.css';
const loadNativeHomework=()=>import('./native-homework');
const NativeHomeworkCard=lazy(()=>loadNativeHomework().then(m=>({default:m.NativeHomeworkCard})));
const NativeHomeworkWorkspace=lazy(()=>loadNativeHomework().then(m=>({default:m.NativeHomeworkWorkspace})));
import {StudentNextLesson,StudentProgress,studentProgressHeading} from './learning';
// Color reinforces the real deadline state but never replaces the visible label.
const workTone=(status:string)=>status.startsWith('Просрочено')||status==='Сдано с опозданием'?'late':status==='Сдано вовремя'||status==='Ответ отправлен'?'ok':status==='Ожидает сдачи'?'wait':'neutral';
const model=(items:readonly StudentAssignment[],historyOpen=true):StudentWorks=>studentWorksModel(items,{date:dateLabel,deadline:nativeHomeworkDeadlineStatus,historyOpen});
function isAssignment(row:unknown):row is StudentAssignment{return !!row&&typeof row==='object'&&'id' in row&&typeof row.id==='string'&&'title' in row&&typeof row.title==='string'&&'deadlineAt' in row&&typeof row.deadlineAt==='string';}
function assignmentRows(value:unknown):readonly StudentAssignment[]{if(!Array.isArray(value)||!value.every(isAssignment))throw new Error('Не удалось прочитать список заданий.');return value;}
export function StudentPanel({children,role,className=''}:{children:ReactNode;role?:'status'|'alert';className?:string}){return <section className={'tas-student-panel '+className} role={role}>{children}</section>;}
export function StudentRetry({message,onRetry,busy}:{message:string;onRetry:()=>void;busy?:boolean}){return <StudentPanel role="alert"><p data-tas-read-state="error">{message}</p><button type="button" className="tas-student-secondary" onClick={onRetry} disabled={busy}>Повторить</button></StudentPanel>;}
export type SubmissionState=Readonly<{kind:'idle'|'sending'|'refresh'|'error';message?:string;locked?:boolean}>;
function Paged({rows,page,onPage,label,children}:{rows:readonly StudentWork[];page:number;onPage:(page:number)=>void;label:string;children:(row:StudentWork)=>ReactNode}){
 const count=Math.max(1,Math.ceil(rows.length/4)),current=Math.min(count,Math.max(1,page)),start=(current-1)*4;
 const list=useRef<HTMLElement>(null);useSectionMotion(current,list);
 function move(next:number,direction:'back'|'next'){onPage(next);requestAnimationFrame(()=>{const root=list.current;const target=root?.querySelector<HTMLButtonElement>(`[data-direction="${direction}"]:not(:disabled)` )||root?.querySelector<HTMLButtonElement>('button[data-direction]:not(:disabled)');target?.focus({preventScroll:true});});}
 return <section ref={list} aria-label={label}>{rows.slice(start,start+4).map(children)}{count>1&&<nav className="tas-student-pager" aria-label={'Страницы: '+label}><span role="status">{start+1}–{Math.min(start+4,rows.length)} из {rows.length}</span><div><button type="button" className="tas-student-secondary" data-direction="back" aria-label="Предыдущая страница" onClick={()=>move(current-1,'back')} disabled={current===1}>‹</button><span>{current} / {count}</span><button type="button" className="tas-student-secondary" data-direction="next" aria-label="Следующая страница" onClick={()=>move(current+1,'next')} disabled={current===count}>›</button></div></nav>}</section>;
}
function WorkCard({session,row,draft,onDraft,state,onSubmit,refreshBusy,retryIds}:{session:StudentSessionAdapter;row:StudentWork;draft:string;onDraft:(value:string)=>void;state:SubmissionState;onSubmit:(ids:readonly string[])=>void;refreshBusy:boolean;retryIds?:readonly string[]}){
 const {view}=useHomeworkAttachmentView(session,row.id),ids=retryIds??stagedAttachmentIds(view),blocked=!retryIds&&attachmentBlocksSubmit(view);
 const busy=state.kind==='sending';const formId='student-answer-'+row.id; const input=useRef<HTMLTextAreaElement>(null);
 const [cleared,setCleared]=useState('');
 function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(blocked&&state.kind!=='refresh')return;if(!draft.trim()&&!ids.length&&state.kind!=='refresh'){input.current?.focus();return;}onSubmit(ids);}
 return <article className="tas-student-panel tas-student-work" id={'student-work-'+row.id} data-work-card={row.id} tabIndex={-1} aria-labelledby={'student-work-title-'+row.id}>
  <div className="tas-student-heading"><h3 id={'student-work-title-'+row.id}>{row.title}</h3><span className="tas-student-status" data-status-tone={workTone(row.status)}>{row.status}</span></div><p className="tas-student-muted">Срок: {row.deadline}</p>
  <p className="tas-student-copy">{row.prompt.map((part,index)=>part.link&&/^https?:\/\//i.test(part.text)?<a key={index} href={part.text} target="_blank" rel="noopener noreferrer">{part.text}</a>:part.text)}</p>
  {row.submitted?<div className="tas-student-response"><p className="tas-student-muted" role={state.kind==='refresh'?'status':undefined}>{row.submittedLabel}</p><p className="tas-student-copy">{row.answer}</p><HomeworkAttachmentPicker session={session} id={row.id} submitted locked/>{row.feedback&&<p className="tas-student-copy">{row.feedback}</p>}{row.graded&&<p className="tas-student-muted">{row.graded}</p>}{state.kind==='refresh'&&<div className="tas-student-actions"><button type="button" className="tas-student-secondary" onClick={()=>onSubmit([])} disabled={refreshBusy}>Обновить результат</button></div>}</div>:<form className="tas-student-form" data-assignment={row.id} onSubmit={submit} aria-busy={busy}>
   <label htmlFor={formId}>Ваш ответ</label><textarea ref={input} id={formId} name="answer" value={draft} onChange={event=>{setCleared('');onDraft(event.currentTarget.value);}} maxLength={10000} required={!ids.length} readOnly={busy||state.kind==='refresh'||state.locked} aria-describedby={state.message?formId+'-status':undefined}/>
   <HomeworkAttachmentPicker session={session} id={row.id} locked={busy||state.kind==='refresh'||!!state.locked}/>
   {state.message&&<p id={formId+'-status'} role={state.kind==='error'?'alert':'status'} className="tas-student-muted">{state.message}</p>}
   <div className="tas-student-actions"><Button variant="native" className="tas-student-primary" type="submit" disabled={busy||state.kind!=='refresh'&&(blocked||!draft.trim()&&!ids.length)} pending={busy} pendingLabel="Отправляем ответ…">{state.kind==='refresh'?'Обновить результат':'Отправить ответ'}</Button>{!state.locked&&state.kind!=='refresh'&&draft&&<button type="button" className="tas-student-secondary" disabled={busy} onClick={()=>{setCleared(draft);onDraft('');input.current?.focus();}}>Очистить черновик</button>}{!state.locked&&state.kind!=='refresh'&&!draft&&cleared&&<button type="button" className="tas-student-secondary" disabled={busy} onClick={()=>{onDraft(cleared);setCleared('');input.current?.focus();}}>Восстановить ответ</button>}</div>
  </form>}
 </article>;
}
type ResourceRoute='files'|'recordings'|'announcements';
type RegisterExitGuard=(guard:()=>boolean)=>()=>void;
export function StudentWorksRoute({session,refreshVersion=0,onNavigate,registerExitGuard,onExitBlocked,registerSyncRefresh}:{session:StudentSessionAdapter;refreshVersion?:number;onNavigate?:(route:ResourceRoute)=>void;registerExitGuard?:RegisterExitGuard;onExitBlocked?:(message:string)=>void;registerSyncRefresh?:(refresh:()=>Promise<boolean>)=>()=>void}){
 const snapshot=useSyncExternalStore(session.subscribe,session.getSnapshot,session.getSnapshot);
 if(snapshot.phase!=='ready'||!snapshot.account)return <StudentPanel role="status"><p data-tas-read-state="loading">Открываем кабинет…</p></StudentPanel>;
 return <StudentWorksContent key={`${snapshot.account.workspaceId}/${snapshot.account.id}/${snapshot.sessionVersion}`} session={session} refreshVersion={refreshVersion} version={snapshot.sessionVersion} accountId={snapshot.account.id} workspaceId={snapshot.account.workspaceId} onNavigate={onNavigate} registerExitGuard={registerExitGuard} onExitBlocked={onExitBlocked} registerSyncRefresh={registerSyncRefresh}/>;
}
function StudentWorksContent({session,refreshVersion,version,accountId,workspaceId,onNavigate,registerExitGuard,onExitBlocked,registerSyncRefresh}:{session:StudentSessionAdapter;refreshVersion:number;version:number;accountId:string;workspaceId:string;onNavigate?:(route:ResourceRoute)=>void;registerExitGuard?:RegisterExitGuard;onExitBlocked?:(message:string)=>void;registerSyncRefresh?:(refresh:()=>Promise<boolean>)=>()=>void}){
 const [learningRefresh,setLearningRefresh]=useState(0),[nativeId,setNativeId]=useState<string|null>(null);
 const nativeDirty=useRef(false),markNativeDirty=useCallback((value:boolean)=>{nativeDirty.current=value;},[]);
 const [items,setItems]=useState<readonly StudentAssignment[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [drafts,setDrafts]=useState<Record<string,string>>({}),[states,setStates]=useState<Record<string,SubmissionState>>({}),[pendingPage,setPendingPage]=useState(1),[submittedPage,setSubmittedPage]=useState(1),[historyOpen,setHistoryOpen]=useState(true);
 const writer=getStudentSubmissionController(session),attachments=getHomeworkAttachmentController(session),active=useRef(true),loadId=useRef(0),readAbort=useRef<AbortController|null>(null);
 // Switching sections keeps drafts mounted. Signing out clears private session
 // state, but must not interrupt an actual submission or attachment request.
 useLayoutEffect(()=>registerExitGuard?.(()=>{
  if(!nativeDirty.current&&!attachments.busy()&&!writer.busy()&&!Object.values(states).some(state=>state.kind==='sending'))return true;
  onExitBlocked?.('Дождитесь сохранения работы или отправки ответа, затем выйдите из кабинета.');
  return false;
 }),[registerExitGuard,onExitBlocked,states,writer,attachments]);
 const valid=useCallback(()=>{const snapshot=session.getSnapshot();return active.current&&snapshot.phase==='ready'&&snapshot.sessionVersion===version&&snapshot.account?.id===accountId&&snapshot.account.workspaceId===workspaceId;},[session,version,accountId,workspaceId]);
 const refresh=useCallback(async()=>{const id=++loadId.current;readAbort.current?.abort();const controller=new AbortController();readAbort.current=controller;setBusy(true);setError('');try{const next=assignmentRows(await session.request('homework/native/assignments',undefined,{signal:controller.signal}));if(!valid()||id!==loadId.current)return false;setItems(next);const submitted=new Set(next.filter(row=>row.submittedAt).map(row=>row.id));for(const key of submitted)writer.confirm(key);const pending=next.filter(row=>!row.submittedAt).map(row=>[row.id,writer.get(row.id)] as const);setDrafts(old=>({...Object.fromEntries(Object.entries(old).filter(([key])=>!submitted.has(key))),...Object.fromEntries(pending.filter(([,row])=>!!row).map(([id,row])=>[id,row!.answer]))}));setStates(old=>({...Object.fromEntries(Object.entries(old).filter(([key])=>!submitted.has(key))),...Object.fromEntries(pending.filter(([,row])=>!!row).map(([id,row])=>[id,row!.accepted?{kind:'refresh',locked:true,message:'Ответ отправлен. Обновите список заданий.'}:row!.sending?{kind:'sending',locked:true,message:'Отправляем ответ…'}:{kind:'error',locked:true,message:'Не удалось подтвердить отправку. Повторите её с тем же ответом.'}]))}));return true;}catch(e){if(valid()&&id===loadId.current&&!controller.signal.aborted)setError(errorText(e,'Не удалось загрузить задания. Повторите попытку.'));return false;}finally{if(valid()&&id===loadId.current)setBusy(false);}},[session,valid,writer]);
 useEffect(()=>{active.current=true;void refresh();return()=>{active.current=false;readAbort.current?.abort();};},[refresh,refreshVersion]);
 // Never interrupt a native editor, local text draft, attachment or pending
 // submission. The revision stays pending until the normal list is safe.
 useLayoutEffect(()=>registerSyncRefresh?.(async()=>{
  if(nativeId||nativeDirty.current||busy||writer.busy()||attachments.busy()||Object.values(drafts).some(v=>v.trim().length>0)||Object.values(states).some(v=>v.kind==='sending')||document.querySelector('dialog[open],textarea:focus,input:focus,[contenteditable="true"]:focus'))return false;
  if(!await refresh())return false;setLearningRefresh(n=>n+1);return true;
 }),[registerSyncRefresh,nativeId,busy,drafts,states,writer,attachments,refresh]);
 function stateFor(id:string,state:SubmissionState){if(valid())setStates(old=>({...old,[id]:state}));}
 async function submit(row:StudentWork,chosen:readonly string[]){const id=row.id,previous=writer.get(id),answer=previous?.answer??(drafts[id]||'').trim(),ids=previous?.attachmentIds??chosen;if((!answer&&!ids.length&&!previous?.accepted)||!valid()||previous?.sending)return;stateFor(id,previous?.accepted?{kind:'refresh',locked:true,message:'Ответ отправлен. Обновляем результат…'}:{kind:'sending',locked:true,message:'Отправляем ответ…'});setNotice('');try{if(!previous?.accepted)await writer.submit(id,answer,ids);if(!valid())return;stateFor(id,{kind:'refresh',locked:true,message:'Ответ отправлен. Обновляем результат…'});setSubmittedPage(1);setHistoryOpen(true);if(!await refresh()){if(valid())stateFor(id,{kind:'refresh',locked:true,message:'Ответ отправлен. Не удалось обновить список заданий.'});return;}if(!valid())return;if(writer.get(id)?.accepted){stateFor(id,{kind:'refresh',locked:true,message:'Ответ отправлен. Обновите список заданий.'});return;}stateFor(id,{kind:'idle'});setNotice('Ответ отправлен.');requestAnimationFrame(()=>{const card=document.getElementById('student-work-'+id);if(card?.getClientRects().length)card.focus({preventScroll:true});});}catch(e){if(!valid())return;const status=statusOf(e),pending=writer.get(id);if(!pending&&status&&status<500){if((e as {code?:string})?.code==='attachment_conflict'){void attachments.load(id,true);stateFor(id,{kind:'error',message:attachmentMessage(e,'Обновите вложение.')});}else stateFor(id,{kind:'error',message:status===409?'Работа уже сдана. Обновите список.':errorText(e,'Проверьте ответ. Повторите попытку.')});}else stateFor(id,{kind:pending?.accepted?'refresh':'error',locked:!!pending,message:pending?.accepted?'Ответ отправлен. Не удалось обновить список заданий.':errorText(e,'Не удалось подтвердить отправку. Повторите её с тем же ответом.')});}}
 // A successful POST is authoritative for local submission, even if the
 // assignments GET is stale or unavailable. Never invent a server timestamp.
 const locallyAccepted=items?.filter(row=>!row.submittedAt&&writer.get(row.id)?.accepted)??[];
 const acceptedIds=new Set(locallyAccepted.map(row=>row.id));
 const saved=items?model(items.filter(row=>!acceptedIds.has(row.id)),historyOpen):null;
 const localCards=model(locallyAccepted,historyOpen).pending.map(row=>({...row,submitted:true,status:'Ответ отправлен',submittedLabel:'Принято сервером. Список заданий ещё не обновлён.',answer:writer.get(row.id)?.answer??''}));
 const work=saved?{...saved,submitted:[...localCards,...saved.submitted]}:null;
 // Complement the existing Today summary, not a second notification feed.
 // Authoritative redaction is preserved; a missing result is not proof that
 // the teacher has not graded it. Exclude accepted-but-stale local receipts.
 const attention=items?projectNativeHomeworkAttention('student',items.filter(row=>!acceptedIds.has(row.id)),Date.now(),100).items:[];
 const priorityAttention=attention.find(item=>item.id===work?.priority?.id);
 const recentAttention=attention.find(item=>item.assignedRecently&&item.id!==work?.priority?.id);
 const waitingResult=attention.find(item=>item.kind==='result-unavailable');
 const priorityLabel=priorityAttention?.label??work?.priority?.label;

 // Only this student's actually saved homework is available here, not the
 // teacher's lesson calendar or results feed. Distinguish missing grades from zero.
 const latest=items?.filter(row=>!!row.submittedAt&&(row.gradedAt||row.scorePercent!=null))
   .sort((a,b)=>(Date.parse(b.gradedAt||b.submittedAt!)||0)-(Date.parse(a.gradedAt||a.submittedAt!)||0))[0];
 function openWork(id:string,history=false){
   const rows=history?work?.submitted:work?.pending,index=rows?.findIndex(row=>row.id===id)??-1;
   if(index<0)return;
   // This shortcut opens only an assignment returned to this student by the authoritative list.
   if(items?.some(row=>row.id===id&&row.structured)){setNativeId(id);return;}
   if(history){setHistoryOpen(true);setSubmittedPage(Math.floor(index/4)+1);}else setPendingPage(Math.floor(index/4)+1);
   requestAnimationFrame(()=>{const node=document.getElementById('student-work-'+id);node?.scrollIntoView({block:'start'});node?.focus({preventScroll:true});});
 }
 const learningScope={session,version,accountId,workspaceId,refreshVersion:refreshVersion+learningRefresh};
 const workReadRef=useRef<HTMLElement>(null);useReadReveal(work?'ready':error?'error':'loading',workReadRef);
 const card=(row:StudentWork)=>{
  const prior=writer.get(row.id),source=items?.find(a=>a.id===row.id);
  if(source?.structured)return <Suspense key={row.id} fallback={<StudentPanel role="status"><p data-tas-read-state="loading">Загружаем задание…</p></StudentPanel>}><NativeHomeworkCard session={session} row={row} assignment={source} onOpen={()=>setNativeId(row.id)}/></Suspense>;
  return <WorkCard key={row.id} session={session} row={row} draft={prior?.answer??drafts[row.id]??''} retryIds={prior?prior.attachmentIds??[]:undefined} onDraft={value=>setDrafts(old=>({...old,[row.id]:value}))}
   state={acceptedIds.has(row.id)?{kind:'refresh',locked:true,message:'Ответ отправлен. Список заданий ещё не обновлён.'}:prior&&!prior.accepted?{kind:prior.sending?'sending':'error',locked:true,message:prior.sending?'Отправляем ответ…':'Повторите отправку с тем же ответом и вложением.'}:states[row.id]||{kind:'idle'}}
   refreshBusy={busy} onSubmit={ids=>void submit(row,ids)}/>;
 };
 if(nativeId)return <Suspense fallback={<StudentPanel role="status"><LoadingState variant="list" rows={3}>Открываем работу…</LoadingState></StudentPanel>}><NativeHomeworkWorkspace key={nativeId} session={session} assignmentId={nativeId} onDirty={markNativeDirty} onBack={()=>{nativeDirty.current=false;setNativeId(null);void refresh();}}/></Suspense>;
 return <section ref={workReadRef} className="tas-student-view tas-student-today" aria-label="Учёба"><header className="tas-student-heading"><div><ChapterTitle icon="learningPath" tone="lesson">Сегодня</ChapterTitle><p className="tas-student-muted">{new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,weekday:'long',day:'numeric',month:'long'}).format(new Date())}</p></div><div className="tas-student-actions"><button type="button" className="tas-student-secondary" onClick={()=>{const target=document.getElementById(studentProgressHeading);target?.scrollIntoView({block:'start'});target?.focus({preventScroll:true});}}>К моему прогрессу</button><IconButton icon="refresh" label={busy?'Обновляем…':'Обновить'} className="tas-student-secondary" onClick={()=>{setLearningRefresh(n=>n+1);void refresh();}} disabled={busy}/></div></header>
  <StudentNextLesson {...learningScope}/>
  {notice&&<p role="status" className="tas-student-notice" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}{error&&<StudentRetry message={error} onRetry={()=>void refresh()} busy={busy}/>}
  {!work&&!error&&<LoadingState variant="list">Загружаем задания…</LoadingState>}
  {work&&<><StudentPanel className="tas-student-summary">{work.priority?<button type="button" className="tas-student-priority" onClick={()=>openWork(work.priority!.id)}><span><small>{priorityLabel}{priorityAttention?.assignedRecently&&priorityAttention.kind!=='assigned'?' · Назначено за последние сутки':''}</small><strong>{work.priority.title}</strong><small>Срок: {work.pending.find(row=>row.id===work.priority!.id)?.deadline}</small></span><span>{items?.some(row=>row.id===work.priority!.id&&row.structured)?'К заданию ↗':'Открыть ↗'}</span></button>:<p className="tas-student-muted">Нет заданий к сдаче.</p>}<dl className="tas-student-metrics"><div><dt>К сдаче</dt><dd><DataNumber value={work.pending.length} motionKey={'student-works:'+workspaceId+':'+accountId+':pending'}/></dd></div><div><dt>Просрочено</dt><dd><DataNumber value={work.overdue} motionKey={'student-works:'+workspaceId+':'+accountId+':overdue'}/></dd></div><div><dt>Проверено</dt><dd><DataNumber value={work.graded} motionKey={'student-works:'+workspaceId+':'+accountId+':graded'}/></dd></div></dl>{recentAttention&&<div className="tas-student-actions"><button type="button" className="tas-student-secondary" data-homework-attention="recent" style={{minWidth:0,overflowWrap:'anywhere'}} disabled={busy} onClick={()=>openWork(recentAttention.id)}>Назначено за последние сутки: {recentAttention.title}</button></div>}</StudentPanel>{(items!.length>=100||error)&&<p className="tas-student-muted">{items!.length>=100?'Показаны до 100 последних заданий. ':''}{error?'Показаны ранее загруженные данные.':''}</p>}
   <StudentPanel className="tas-student-latest"><h2>Последняя проверенная работа</h2>{latest?<><div className="tas-student-heading"><strong>{latest.title}</strong>{latest.scorePercent!=null&&<strong>{latest.scorePercent}%</strong>}</div>{latest.gradedAt&&Number.isFinite(Date.parse(latest.gradedAt))&&<p className="tas-student-muted">Проверено {dateLabel(latest.gradedAt)}</p>}{latest.teacherFeedback?<p className="tas-student-copy">{latest.teacherFeedback.length>240?latest.teacherFeedback.slice(0,240)+'…':latest.teacherFeedback}</p>:<p className="tas-student-muted">Комментария пока нет.</p>}<div className="tas-student-actions"><button className="tas-student-secondary" type="button" onClick={()=>openWork(latest.id,true)}>Открыть проверенную работу</button></div></>:<p className="tas-student-muted">В загруженных заданиях пока нет проверенных работ.</p>}{waitingResult&&<><p className="tas-student-muted" data-homework-attention="result-unavailable">Сдано · итог пока недоступен: {waitingResult.title}</p><div className="tas-student-actions"><button type="button" className="tas-student-secondary" disabled={busy} aria-label={'Открыть сданную работу '+waitingResult.title} onClick={()=>openWork(waitingResult.id,true)}>Открыть сданную работу</button></div></>}</StudentPanel>
   </>}
  <StudentProgress {...learningScope}/>
  {work&&<>{onNavigate&&<section aria-label="Учебные ресурсы"><h2>Учебные ресурсы</h2><div className="tas-student-actions">{([['files','Материалы'],['recordings','Записи занятий'],['announcements','Объявления']] as const).map(([id,label])=><button key={id} type="button" className="tas-student-secondary" onClick={()=>onNavigate(id)}>{label}</button>)}</div></section>}
   {work.pending.length>0&&<><h2>Текущие задания</h2>{work.nearest&&work.overdue>0&&<p className="tas-student-muted">Ближайший срок: {work.nearest.date} · {work.nearest.title}</p>}<Paged rows={work.pending} page={pendingPage} onPage={setPendingPage} label="Текущие задания">{card}</Paged></>}
   <details className="tas-student-history" open={historyOpen} onToggle={event=>setHistoryOpen(event.currentTarget.open)}><summary>Сданные и проверенные задания · {work.submitted.length}</summary>{work.submitted.length?<Paged rows={work.submitted} page={submittedPage} onPage={setSubmittedPage} label="Сданные задания">{card}</Paged>:<StudentPanel><p>Сданных работ пока нет.</p></StudentPanel>}</details></>}
 </section>;
}
