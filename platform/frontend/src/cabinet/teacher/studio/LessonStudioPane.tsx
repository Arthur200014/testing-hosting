import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import {activationCommand,activationPath,parseLessonActivation,type ActivationCommand} from '../../shared/studio/lesson-activation';
import {useLessonActivation} from '../../shared/studio/useLessonActivation';
import {scheduledStudioRoom,scheduledStudioRooms,type ScheduledScope} from '../../shared/studio/lesson-composition';
import {studioSessionParticipantLimit,type StudioLaunchRequest,type StudioRoomSummary,type StudioSession} from '../../shared/studio/realtime-document';
import type {StudioLiveMode} from '../../shared/studio/realtime-state';
import type {TeacherEnginePort} from '../engine-bridge';
import {LessonMaterialCards,LessonEntryLink,type PickerState,type RegisterCompositionExitGuard,type ShowCompositionView} from '../../lesson/composition';
import {TeacherStudioRoom} from './TeacherStudioLiveRoute';
import {createStudioApi,type StudioLessonRow} from './studio-api';

type Props={port:TeacherEnginePort;lessonId:string;valid:()=>boolean;registerExitGuard:RegisterCompositionExitGuard;showView:ShowCompositionView;picker:PickerState;withCall:boolean};
type Context=Required<ScheduledScope>&{participants:string[]};
type Pending={id:string;input:StudioLaunchRequest};
export function LessonStudioPane({port,lessonId,valid,registerExitGuard,showView,picker,withCall}:Props){
 const picking=useSyncExternalStore(picker.subscribe,picker.getSnapshot);
 const [context,setContext]=useState<Context|null>(null),[rows,setRows]=useState<StudioRoomSummary[]>([]),[materials,setMaterials]=useState<StudioLessonRow[]>([]);
 const [room,setRoom]=useState<StudioSession|null>(null),[selected,setSelected]=useState(''),[mode,setMode]=useState<StudioLiveMode>('teacher-led');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0),[uncertain,setUncertain]=useState(false);
 const mounted=useRef(false),running=useRef(false),pending=useRef<Pending|null>(null);
 const sharedGuard=useRef<()=>boolean>(()=>true),activationRunning=useRef(false),activationPending=useRef<ActivationCommand|null>(null);
 const [showing,setShowing]=useState(false),[showError,setShowError]=useState(''),[showUncertain,setShowUncertain]=useState(false);
 const registerShared=useCallback((guard:()=>boolean)=>{sharedGuard.current=guard;return()=>{if(sharedGuard.current===guard)sharedGuard.current=()=>true;};},[]);
 const pointerPath=activationPath('teacher',lessonId),pointerRead=useCallback((signal:AbortSignal)=>port.request<unknown>(pointerPath,{signal}),[port,pointerPath]);
 const activation=useLessonActivation({lessonId,valid,read:pointerRead});
 const host=useMemo(()=>({enginePort:()=>port,authorizedRequest:port.request,registerLeaveGuard:port.registerLeaveGuard,readStudioMedia:port.readStudioMedia}),[port]);
 useEffect(()=>{mounted.current=true;const release=registerExitGuard(()=>!running.current&&!pending.current&&!activationRunning.current&&!activationPending.current&&sharedGuard.current());return()=>{mounted.current=false;release();};},[registerExitGuard]);
 const current=()=>mounted.current&&valid();
 useEffect(()=>{
  mounted.current=true;const ac=new AbortController();setLoading(true);setError('');
  void (async()=>{
   await port.fresh();if(ac.signal.aborted||!valid())return;
   const record=await port.readLesson(lessonId);
   if(ac.signal.aborted||!valid()||!record||record.id!==lessonId||record.completedAt||!!record.individualClassId===!!record.groupClassId)throw Error('Занятие недоступно.');
   const next:Context={lessonId,classKind:record.groupClassId?'group':'individual',classId:(record.groupClassId||record.individualClassId)!,participants:[...new Set(record.participants.map(p=>p.membershipId))].sort()};
   const query=new URLSearchParams({classKind:next.classKind,classId:next.classId});
   const [wire,list]=await Promise.all([port.request<unknown>('studio/sessions?'+query,{signal:ac.signal}),createStudioApi(port.request).list(ac.signal)]);
   if(!ac.signal.aborted&&valid()){setContext(next);setRows(scheduledStudioRooms(wire,next));setMaterials(list.filter(x=>x.latestVersion!==null));}
  })().catch(()=>{if(!ac.signal.aborted&&valid()){setContext(null);setRows([]);setError('Не удалось загрузить интерактивы занятия.');}}).finally(()=>{if(!ac.signal.aborted)setLoading(false);});
  return()=>ac.abort();
 },[port,lessonId,valid,reload]);
 async function activate(sessionId:string|null){
  if(activationRunning.current||!current())return;
  activationRunning.current=true;setShowing(true);setShowError('');
  let command=activationPending.current;
  try{
   if(!command){
    let state=activation.current();
    if(!state){
     try{state=parseLessonActivation(await pointerRead(AbortSignal.timeout(8000)),lessonId);activation.observe(state);}
     catch(caught){if((caught as {status?:number})?.status===404)return;throw caught;}
    }
    if(!current())return;
    if(state.sessionId===sessionId){if(sessionId===null)showView('board');return;}
    command=activationCommand(state,sessionId);activationPending.current=command;
   }
   if(!current())return;
   const result=parseLessonActivation(await port.request<unknown>(pointerPath,{method:'PUT',body:command,signal:AbortSignal.timeout(10000)}),lessonId);
   if(result.revision<command.expectedRevision+1)throw Error('Показ не подтверждён.');
   activationPending.current=null;
   if(current()){const shown=activation.observe(result);setShowUncertain(false);if(shown.sessionId!==command.sessionId)setShowError('Другой выбор уже изменил общий экран. Обновите состояние.');else if(command.sessionId===null)showView('board');}
  }catch(caught){
   if(!current())return;const status=(caught as {status?:number})?.status??0;
   if(status&&status<500){activationPending.current=null;setShowUncertain(false);activation.reload();setShowError(status===404?'Показ материала недоступен.':'Общий экран изменился. Повторите выбор.');}
   else{setShowUncertain(!!command);setShowError(command?'Показ не подтверждён. Повторите ту же команду.':'Не удалось проверить общий экран.');}
  }finally{activationRunning.current=false;if(current())setShowing(false);}
 }
 async function open(id:string){
  if(running.current||activationRunning.current||!!activationPending.current||!sharedGuard.current()||!context||!current()||!rows.some(r=>r.id===id))return;
  running.current=true;setBusy(true);setError('');
  try{const value=scheduledStudioRoom(await port.request<unknown>('studio/sessions/'+id,{signal:AbortSignal.timeout(10000)}),context,'teacher',id);if(current()){setRoom(value);showView('interactives');if(value.status==='active')void activate(value.id);}}
  catch{if(current())setError('Интерактив больше недоступен.');}finally{running.current=false;if(current())setBusy(false);}
 }
 async function launch(){
  const item=materials.find(x=>x.id===selected),ctx=context;
  if(running.current||activationRunning.current||!!activationPending.current||!sharedGuard.current()||!current()||!ctx||!pending.current&&(!item?.latestVersion||ctx.participants.length<1||ctx.participants.length>studioSessionParticipantLimit))return;
  const command=pending.current??{id:crypto.randomUUID(),input:{studioLessonId:item!.id,version:item!.latestVersion!,mode,classKind:ctx.classKind,classId:ctx.classId,lessonId,participantIds:ctx.participants}};
  pending.current=command;running.current=true;setBusy(true);setError('');
  try{
   const value=scheduledStudioRoom(await port.request<unknown>('studio/sessions/'+command.id,{method:'PUT',body:command.input,signal:AbortSignal.timeout(20000)}),ctx,'teacher',command.id);
   if(value.studioLessonId!==command.input.studioLessonId||value.version!==command.input.version||value.mode!==command.input.mode||value.participantCount!==command.input.participantIds.length||
     !value.participantAssignments?.every(a=>command.input.participantIds.includes(a.membershipId)))throw Error('Несовместимый ответ.');
   pending.current=null;if(current()){setUncertain(false);setRoom(value);showView('interactives');void activate(value.id);}
  }catch(caught){
   if(!current())return;const status=(caught as {status?:number})?.status??0;
   if(status&&status<500){pending.current=null;setUncertain(false);setError(status===404?'Урок или участники больше недоступны.':(caught as {code?:string})?.code==='attach_class_materials_first'?'Сначала прикрепите материалы к классу.':'Не удалось запустить интерактив. Проверьте участников.');}
   else{setUncertain(true);setError('Запуск не подтверждён. Повторите с теми же данными, чтобы не создать дубликат.');}
  }finally{running.current=false;if(current())setBusy(false);}
 }
 const back=()=>{if(activationPending.current||activationRunning.current||!sharedGuard.current()){setShowError('Дождитесь сохранения или подтверждения общего экрана.');return;}setRoom(null);setReload(n=>n+1);};
 const entryLink=activation.available===true&&<LessonEntryLink lessonId={lessonId} withCall={withCall}/>;
 if(!valid()||activation.denied)return <ErrorState>Занятие больше недоступно.</ErrorState>;
 return <>{room&&<section hidden={picking} className="tas-studio" aria-label="Интерактив занятия" data-lesson-studio-pane="teacher">{entryLink}{activation.available===true&&<div className="tas-studio-actions" aria-label="Общий экран"><p role="status">{activation.state?.sessionId===room.id?'Ученикам открыт интерактив':'Интерактив не выбран на общем экране'}</p><Button disabled={showing||room.status==='ended'||showUncertain} onClick={()=>void activate(room.id)}>Показать ученикам</Button><Button disabled={showing||showUncertain} onClick={()=>void activate(null)}>Показать доску всем</Button>{showUncertain&&<Button disabled={showing} onClick={()=>void activate(activationPending.current?.sessionId??null)}>Повторить показ</Button>}</div>}{showError&&<ErrorState>{showError}</ErrorState>}<TeacherStudioRoom room={room} host={host} onBack={back} onBusy={value=>{running.current=value;setBusy(value);}} registerSharedExitGuard={registerShared} hideStudentLink={activation.available===true} annotationEnabled={activation.available===true} embedded/></section>}
 {(!room||picking)&&<section className="tas-studio" aria-label="Интерактивы занятия" data-lesson-studio-pane="teacher"><div className="tas-studio-actions"><h2>Интерактивы занятия</h2><Button disabled={busy||loading||uncertain} onClick={()=>setReload(n=>n+1)}>Обновить</Button></div>
  {loading&&<LoadingState>Загружаем интерактивы…</LoadingState>}{error&&<ErrorState>{error}</ErrorState>}
  {context&&<>{room&&<Button onClick={()=>{showView('interactives');if(room.status==='active')void activate(room.id);}}>Продолжить: {room.document.title}</Button>}{entryLink}<section className="tas-studio-panel" aria-label="Создать совместный интерактив"><h3>Открыть опубликованный материал</h3>
   {materials.length?<>{picking?<LessonMaterialCards items={materials} selected={selected} disabled={busy||uncertain||showing||showUncertain} onSelect={setSelected}/>:<label>Материал<TasSelect disabled={busy||uncertain} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Выберите материал</option>{materials.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</TasSelect></label>}<label>Режим<TasSelect disabled={busy||uncertain} value={mode} onChange={e=>setMode(e.target.value as StudioLiveMode)}><option value="teacher-led">Учитель ведёт</option><option value="shared">Работаем вместе</option></TasSelect></label>
   <p>{context.participants.length} участн. из текущего занятия.</p>{context.participants.length>studioSessionParticipantLimit&&<p>Для первого запуска доступно не более {studioSessionParticipantLimit} участников.</p>}
   <Button variant="primary" disabled={busy||showing||showUncertain||!uncertain&&(!selected||!context.participants.length||context.participants.length>studioSessionParticipantLimit)} onClick={()=>void launch()}>{busy?'Подключаем…':uncertain?'Повторить запуск':'Открыть интерактив'}</Button></>:<p>Нет опубликованных уроков Studio. Сначала опубликуйте материал в Студии.</p>}
  </section><section className="tas-studio-panel" aria-label="Ранее открытые интерактивы"><h3>Интерактивы этого занятия</h3>{rows.length?<ul className="tas-studio-rows">{rows.map(row=><li className="tas-studio-actions" key={row.id}><div><strong>{row.title}</strong><p>Версия {row.version} · {row.status==='ended'?'Завершён':'Доступен'}</p></div><Button disabled={busy||uncertain||showing||showUncertain} onClick={()=>void open(row.id)}>Открыть</Button></li>)}</ul>:<p>Пока нет открытых интерактивов.</p>}</section></>}
 </section>}</>;
}
