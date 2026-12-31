import type {PaperReader,PaperChecker} from '../../shared/studio/paper-factory-model';
import type {SortReader,SortChecker} from '../../shared/studio/math-sort-model';
import type {BridgeReader,BridgeChecker} from '../../shared/studio/proof-bridge-model';
import type {SafeReader,SafeChecker} from '../../shared/studio/safe-quest-model';
import type {DetectiveChecker,DetectiveProgressReader} from '../../shared/studio/detective-model';
import type {MazeChecker,MazeProgressReader} from '../../shared/studio/maze-model';
import {BackButton} from '../../shared/BackButton';
import {ChapterTitle} from '../../shared/ChapterTitle';
import type {StudioMediaReader} from '../../shared/studio/StudioMediaBlock';
import {useCallback,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {FormHeading} from '../../shared/FormPresentation';
import {StudioRenderer} from '../../shared/studio/renderer';
import {parseStudioNumericAnswer,type StudioPublishedView} from '../../shared/studio/document';
import {dateLabel,statusOf,studioDraftsFor,type StudentSessionAdapter,type StudioAttemptDrafts} from '../contracts';
import {createStudentStudioApi,questionIds,type SaveStudioAttempt,type StudentStudioApi,type StudentStudioAssignment,type StudentStudioRow} from './student-studio-api';
import {StudentStudioLiveList} from './StudentStudioLiveList';
import {StudentBankAssessment} from './StudentBankAssessment';

type RegisterExitGuard=(guard:()=>boolean)=>()=>void;
/** Shared delivery can supply its synchronized view. This component remains the
 * sole private attempt reader/writer, regardless of lesson presentation mode. */
export type StudioAttemptRenderArgs={readMedia:StudioMediaReader;checkMaze:MazeChecker;readMaze:MazeProgressReader;checkDetective:DetectiveChecker;readDetective:DetectiveProgressReader;readSafe:SafeReader;checkSafe:SafeChecker;readFactory:PaperReader;checkFactory:PaperChecker;readBridge:BridgeReader;checkBridge:BridgeChecker;readSort:SortReader;checkSort:SortChecker;document:StudioPublishedView;version:number;answerValues:Readonly<Record<string,string>>;onAnswerChange:(blockId:string,rawText:string)=>void;readOnly:boolean};
type RenderLesson=(args:StudioAttemptRenderArgs)=>ReactNode;

type Read<T>={phase:'loading'}|{phase:'ready';value:T}|{phase:'error';message:string};
const statusLabel={assigned:'Не начат',draft:'Черновик',submitted:'Сдано'} as const;
const displayAnswers=(item:StudentStudioAssignment)=>Object.fromEntries((item.attempt?.answers??[]).map(row=>[row.blockId,String(row.value)]));
const answerAt=(values:Readonly<Record<string,string>>,id:string)=>Object.hasOwn(values,id)?values[id]!:'';
function StudentList({api,open}:{api:StudentStudioApi;open:(id:string)=>void}){
 const [state,setState]=useState<Read<{items:StudentStudioRow[];nextOffset:number|null}>>({phase:'loading'}),[pages,setPages]=useState([0]),[reload,setReload]=useState(0);
 const offset=pages.at(-1)!;
 useEffect(()=>{
  const controller=new AbortController();
  setState({phase:'loading'});
  void api.list(offset,controller.signal).then(value=>{if(!controller.signal.aborted)setState({phase:'ready',value});},()=>{
   if(!controller.signal.aborted)setState({phase:'error',message:'Не удалось загрузить назначенные уроки.'});
  });
  return ()=>controller.abort();
 },[api,offset,reload]);
 return <>
  {state.phase==='loading'&&<LoadingState variant="cards">Загружаем уроки…</LoadingState>}
  {state.phase==='error'&&<ErrorState>{state.message} <Button onClick={()=>setReload(n=>n+1)}>Повторить</Button></ErrorState>}
  {state.phase==='ready'&&<section data-tas-surface className="tas-studio-panel" aria-label="Назначенные уроки">
   <h2>Назначенные уроки</h2>
   {state.value.items.length?<ul className="tas-studio-rows">{state.value.items.map(row=><li className="tas-studio-actions" key={row.id}>
    <div><strong>{row.title}</strong><p><span className="tas-student-status" data-status-tone={row.status==='submitted'?'ok':row.status==='draft'?'wait':'neutral'}>{statusLabel[row.status]}</span></p></div>
    <Button aria-label={'Открыть: '+row.title} onClick={()=>open(row.id)}>Открыть</Button>
   </li>)}</ul>:<p>Преподаватель ещё не назначил вам уроки Studio.</p>}
   {(pages.length>1||state.value.nextOffset!==null)&&<div className="tas-studio-actions">
    <Button disabled={pages.length===1} onClick={()=>setPages(p=>p.slice(0,-1))}>Предыдущие</Button>
    <p>Страница {pages.length}</p>
    <Button disabled={state.value.nextOffset===null} onClick={()=>setPages(p=>[...p,state.value.nextOffset!])}>Следующие</Button>
   </div>}
  </section>}
 </>;
}

function ConfirmSubmission({busy,onConfirm,onClose}:{busy:boolean;onConfirm:()=>void;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),label=useId();
 useNativeDialog(ref);
 return <dialog ref={ref} aria-labelledby={label} className="tas-lib-dialog tas-studio-dialog" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <header><FormHeading icon="homework" title="Сдать урок?" id={label}/><IconButton icon="close" label="Закрыть" disabled={busy} onClick={onClose}/></header>
  <p>После сдачи ответы сохранятся, изменить их уже нельзя.</p>
  <footer><Button disabled={busy} onClick={onClose}>Отмена</Button><Button variant="primary" disabled={busy} onClick={onConfirm} pending={busy} pendingLabel="Сохраняем…">{'Подтвердить сдачу'}</Button></footer>
 </dialog>;
}

function StudioAttemptEditor({api,initial,back,registerExitGuard,renderLesson,drafts}:{api:StudentStudioApi;initial:StudentStudioAssignment;back:()=>void;registerExitGuard:RegisterExitGuard;renderLesson?:RenderLesson;drafts:StudioAttemptDrafts}){
 const draftKey=initial.id+'/'+initial.version;
 const [resumed]=useState(()=>{const draft=drafts.get(draftKey);return initial.attempt?.status!=='submitted'&&draft?.revision===(initial.attempt?.revision??0)?draft:null;});
 const [item,setItem]=useState(initial),[values,setValues]=useState<Record<string,string>>(()=>resumed?.values??displayAnswers(initial));
 const [busy,setBusy]=useState(false),[error,setError]=useState(resumed?.operation?'Сервер не подтвердил сохранение. Повторите с теми же ответами.':''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState(false),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(!!resumed?.operation);
 const heading=useRef<HTMLHeadingElement>(null),alive=useRef(false),running=useRef(false),operation=useRef<SaveStudioAttempt|null>(resumed?.operation??null);
 useEffect(()=>{alive.current=true;heading.current?.focus({preventScroll:true});return()=>{alive.current=false;};},[]);
 const questions=questionIds(item.document),persisted=displayAnswers(item);
 const dirty=questions.some(id=>answerAt(values,id)!==answerAt(persisted,id));
 const finished=item.attempt?.status==='submitted';
 const guard=useRef<()=>boolean>(()=>true),bankGuard=useRef<()=>boolean>(()=>true);
 const registerBankGuard=useCallback<RegisterExitGuard>(next=>{bankGuard.current=next;return()=>{if(bankGuard.current===next)bankGuard.current=()=>true;};},[]);
 guard.current=()=>!running.current&&bankGuard.current();
 useEffect(()=>registerExitGuard(()=>guard.current()),[registerExitGuard]);
 useLayoutEffect(()=>{
  // Only transient input and a possible exact retry travel between tabs.
  // Never reuse a retry after the server presents a different revision.
  drafts.delete(draftKey);
  if(!finished&&(dirty||uncertain)){
   drafts.set(draftKey,{revision:item.attempt?.revision??0,values,operation:uncertain?operation.current:null});
   if(drafts.size>12)drafts.delete(drafts.keys().next().value!);
  }
 },[drafts,draftKey,finished,dirty,uncertain,item.attempt?.revision,values]);

 function command(submit:boolean){
  const answers:SaveStudioAttempt['answers']=[];
  for(const blockId of questions){
   const raw=answerAt(values,blockId).trim();
   if(!raw&&!submit)continue;
   const value=parseStudioNumericAnswer(raw);
   if(value===null){setError(raw?'Проверьте числовой ответ. Число можно записать через точку или запятую.':'Ответьте на все вопросы, чтобы сдать урок.');return null;}
   answers.push({blockId,value});
  }
  return {operationId:crypto.randomUUID(),expectedRevision:item.attempt?.revision??0,answers,submit};
 }
 function prepare(){setError('');if(command(true))setConfirm(true);}
 async function save(submit:boolean){
  if(running.current||finished||conflict)return;
  const input=operation.current??command(submit);
  if(!input)return;
  operation.current=input;
  running.current=true;setBusy(true);setError('');setNotice('');
  try{
   const attempt=await api.save(item,input);
   if(!alive.current)return;
   setItem({...item,attempt});setValues(displayAnswers({...item,attempt}));
   setNotice(attempt.status==='submitted'?'Урок сдан.':'Ответы сохранены.');
   operation.current=null;setUncertain(false);setConfirm(false);
  }catch(caught){
   if(!alive.current)return;
   const status=statusOf(caught);
   setConfirm(false);
   if(status===409){
    setConflict(true);setUncertain(false);operation.current=null;
    setError('Попытка изменилась на сервере. Обновите урок, чтобы увидеть сохранённые ответы.');
   }else if(!status||status>=500){
    setUncertain(true);setError('Сервер не подтвердил сохранение. Повторите с теми же ответами.');
   }else{
    operation.current=null;setUncertain(false);
    setError(status===404?'Урок больше недоступен.':status===400?'Не удалось сохранить ответ. Проверьте числа и заполнение всех вопросов.':'Не удалось сохранить ответы. Попробуйте ещё раз.');
   }
  }finally{running.current=false;if(alive.current)setBusy(false);}
 }
 async function reload(){
  if(running.current||!guard.current())return;
  running.current=true;setBusy(true);setError('');
  try{
   const updated=await api.assignment(item.id);
   if(!alive.current)return;
   if(updated.version!==item.version)throw Error('Версия урока изменилась.');
   setItem(updated);setValues(displayAnswers(updated));setConflict(false);setNotice('Загружена сохранённая попытка.');
  }catch{if(alive.current)setError('Не удалось обновить сохранённую попытку.');}
  finally{running.current=false;if(alive.current)setBusy(false);}
 }
 const renderArgs:StudioAttemptRenderArgs={readFactory:(blockId,signal)=>api.readFactory(item,blockId,signal),checkFactory:(blockId,history,signal)=>api.checkFactory(item,blockId,history,signal),readSort:(id,signal)=>api.readSort(item,id,signal),checkSort:(id,history,signal)=>api.checkSort(item,id,history,signal),readBridge:(id,signal)=>api.readBridge(item,id,signal),checkBridge:(id,history,signal)=>api.checkBridge(item,id,history,signal),readSafe:(blockId,signal)=>api.readSafe(item,blockId,signal),checkSafe:(blockId,history,signal)=>api.checkSafe(item,blockId,history,signal),readDetective:(blockId,signal)=>api.readDetective(item,blockId,signal),checkDetective:(blockId,history,signal)=>api.checkDetective(item,blockId,history,signal),readMaze:(blockId,signal)=>api.readMaze(item,blockId,signal),checkMaze:(blockId,history,signal)=>api.checkMaze(item,blockId,history,signal),readMedia:(blockId,type,signal)=>api.readMedia(item.id,blockId,type,signal),document:item.document,version:item.version,answerValues:values,readOnly:finished||busy||uncertain||conflict,onAnswerChange:(blockId,raw)=>{
  if(!running.current&&!finished&&!uncertain&&!conflict&&questions.includes(blockId)){setValues(prev=>({...prev,[blockId]:raw}));setError('');setNotice('');}
 }};
 return <div data-tas-studio-assignment-id={item.id} data-tas-nested-page={'studio-attempt:'+item.id} className="tas-studio-editor">
  <header className="tas-studio-actions"><div>
   <BackButton label="К списку уроков" disabled={busy} onBack={()=>{if(guard.current())back();}}/>
   <h1 ref={heading} tabIndex={-1}>{item.title}</h1>
   <p>Версия {item.version} · {finished?'Сдано':item.attempt?'Черновик':'Не начат'}</p>
  </div></header>
  {busy&&<p role="status" data-tas-read-state="loading">Обновляем ответы…</p>}
  {error&&<ErrorState>{error} {conflict&&<Button disabled={busy} onClick={()=>void reload()}>Обновить попытку</Button>}</ErrorState>}
  {notice&&<p role="status" data-tas-read-state="success">{notice}</p>}
  {finished&&<section data-tas-surface className="tas-studio-panel" aria-label="Результат урока">
   <h2>{item.attempt!.maxPoints?'Результат: '+item.attempt!.points+' из '+item.attempt!.maxPoints:'Урок завершён'}</h2>
   <p>Сдано {dateLabel(item.attempt!.submittedAt!)}. Ответы открыты только для просмотра.</p>
  </section>}
  <section data-tas-surface className="tas-studio-panel" aria-label="Материалы урока">
   {renderLesson?renderLesson(renderArgs):<StudioRenderer document={item.document} mode="student" readMedia={renderArgs.readMedia} checkMaze={renderArgs.checkMaze} readMaze={renderArgs.readMaze} readFactory={renderArgs.readFactory} checkFactory={renderArgs.checkFactory} readSafe={renderArgs.readSafe} checkSafe={renderArgs.checkSafe} readSort={renderArgs.readSort} checkSort={renderArgs.checkSort} readBridge={renderArgs.readBridge} checkBridge={renderArgs.checkBridge} readDetective={renderArgs.readDetective} checkDetective={renderArgs.checkDetective} answerValues={renderArgs.answerValues} readOnly={renderArgs.readOnly} onAnswerChange={renderArgs.onAnswerChange}/>}
  </section>
  {!finished&&<div className="tas-studio-actions">
   {uncertain?<Button variant="primary" disabled={busy} onClick={()=>void save(operation.current?.submit??false)}>Повторить сохранение</Button>:<>
    <Button disabled={busy||conflict||!dirty} onClick={()=>void save(false)}>Сохранить ответы</Button>
    <Button variant="primary" disabled={busy||conflict} onClick={prepare}>Сдать урок</Button>
   </>}
  </div>}
  <StudentBankAssessment key={item.id} api={api} assignmentId={item.id} registerExitGuard={registerBankGuard}/>
  {confirm&&<ConfirmSubmission busy={busy} onConfirm={()=>void save(true)} onClose={()=>setConfirm(false)}/>}
 </div>;
}

function OpenStudentStudio({api,id,back,registerExitGuard,renderLesson,expectedVersion,drafts}:{api:StudentStudioApi;id:string;back:()=>void;registerExitGuard:RegisterExitGuard;renderLesson?:RenderLesson;expectedVersion?:number;drafts:StudioAttemptDrafts}){
 const [state,setState]=useState<Read<StudentStudioAssignment>>({phase:'loading'}),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({phase:'loading'});
  void api.assignment(id,controller.signal).then(value=>{
   if(controller.signal.aborted)return;
   if(expectedVersion!==undefined&&value.version!==expectedVersion){setState({phase:'error',message:'Версия задания не совпадает с версией совместного урока.'});return;}
   setState({phase:'ready',value});
  },caught=>{
   if(!controller.signal.aborted)setState({phase:'error',message:statusOf(caught)===404?'В этом кабинете урок недоступен.':'Не удалось открыть урок.'});
  });
  return ()=>controller.abort();
 },[api,id,attempt,expectedVersion]);
 if(state.phase==='ready')return <StudioAttemptEditor api={api} initial={state.value} back={back} registerExitGuard={registerExitGuard} renderLesson={renderLesson} drafts={drafts}/>;
 return <>
  <BackButton label="К списку уроков" onBack={back}/>
  {state.phase==='loading'?<LoadingState variant="list" rows={3}>Открываем урок…</LoadingState>:<ErrorState>{state.message} <Button onClick={()=>setAttempt(n=>n+1)}>Повторить</Button></ErrorState>}
 </>;
}
export function StudentStudioAttemptRoute({session,assignmentId,back,registerExitGuard,renderLesson,expectedVersion}:{session:StudentSessionAdapter;assignmentId:string;back:()=>void;registerExitGuard:RegisterExitGuard;renderLesson?:RenderLesson;expectedVersion?:number}){
 const snapshot=useSyncExternalStore(session.subscribe,session.getSnapshot,session.getSnapshot);
 const api=useMemo(()=>createStudentStudioApi(session),[session]);
 if(snapshot.phase!=='ready'||!snapshot.account)return null;
 return <section className="tas-studio" aria-label="Урок Studio" data-tas-studio-student>
  <OpenStudentStudio api={api} key={snapshot.account.workspaceId+'/'+snapshot.account.id+'/'+snapshot.sessionVersion+'/'+assignmentId+'/'+(expectedVersion??'personal')}
   id={assignmentId} back={back} registerExitGuard={registerExitGuard} renderLesson={renderLesson} expectedVersion={expectedVersion} drafts={studioDraftsFor(session)}/>
 </section>;
}
export function StudentStudioRoute({session,registerExitGuard,initialAssignment,onBackToList,openRoom}:{session:StudentSessionAdapter;registerExitGuard:RegisterExitGuard;initialAssignment?:string;onBackToList:()=>void;openRoom?:(id:string)=>void}){
 const snapshot=useSyncExternalStore(session.subscribe,session.getSnapshot,session.getSnapshot);
 if(snapshot.phase!=='ready'||!snapshot.account)return null;
 return <StudentStudio key={snapshot.account.workspaceId+'/'+snapshot.account.id+'/'+snapshot.sessionVersion+'/'+(initialAssignment??'list')} session={session} registerExitGuard={registerExitGuard} initialAssignment={initialAssignment} onBackToList={onBackToList} openRoom={openRoom}/>;
}
function StudentStudio({session,registerExitGuard,initialAssignment,onBackToList,openRoom}:{session:StudentSessionAdapter;registerExitGuard:RegisterExitGuard;initialAssignment?:string;onBackToList:()=>void;openRoom?:(id:string)=>void}){
 const api=useMemo(()=>createStudentStudioApi(session),[session]),[selected,setSelected]=useState(initialAssignment??'');
 return <section className="tas-studio" aria-label="Уроки Studio" data-tas-studio-student>{selected?
  <OpenStudentStudio api={api} key={selected} id={selected} back={()=>{setSelected('');onBackToList();}} registerExitGuard={registerExitGuard} drafts={studioDraftsFor(session)}/>:
  <><header><ChapterTitle icon="classes" tone="library">Уроки Studio</ChapterTitle></header>
   {openRoom&&<StudentStudioLiveList session={session} open={openRoom}/>}<StudentList api={api} open={setSelected}/></>}
 </section>;
}
