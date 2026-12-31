import {useEffect,useMemo,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import {scheduledStudioRoom,scheduledStudioRooms,type ScheduledScope} from '../../shared/studio/lesson-composition';
import {studioSessionParticipantLimit,type StudioLaunchRequest,type StudioRoomSummary,type StudioSession} from '../../shared/studio/realtime-document';
import type {StudioLiveMode} from '../../shared/studio/realtime-state';
import type {TeacherEnginePort} from '../engine-bridge';
import type {RegisterCompositionExitGuard} from '../../lesson/composition';
import {TeacherStudioRoom} from './TeacherStudioLiveRoute';
import {createStudioApi,type StudioLessonRow} from './studio-api';

type Props={port:TeacherEnginePort;lessonId:string;valid:()=>boolean;registerExitGuard:RegisterCompositionExitGuard};
type Context=Required<ScheduledScope>&{participants:string[]};
type Pending={id:string;input:StudioLaunchRequest};
export function LessonStudioPane({port,lessonId,valid,registerExitGuard}:Props){
 const [context,setContext]=useState<Context|null>(null),[rows,setRows]=useState<StudioRoomSummary[]>([]),[materials,setMaterials]=useState<StudioLessonRow[]>([]);
 const [room,setRoom]=useState<StudioSession|null>(null),[selected,setSelected]=useState(''),[mode,setMode]=useState<StudioLiveMode>('teacher-led');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0),[uncertain,setUncertain]=useState(false);
 const mounted=useRef(false),running=useRef(false),pending=useRef<Pending|null>(null);
 const host=useMemo(()=>({enginePort:()=>port,authorizedRequest:port.request,registerLeaveGuard:port.registerLeaveGuard,readStudioMedia:port.readStudioMedia}),[port]);
 useEffect(()=>{mounted.current=true;const release=registerExitGuard(()=>!running.current&&!pending.current);return()=>{mounted.current=false;release();};},[registerExitGuard]);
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
 async function open(id:string){
  if(running.current||!context||!current()||!rows.some(r=>r.id===id))return;
  running.current=true;setBusy(true);setError('');
  try{const value=scheduledStudioRoom(await port.request<unknown>('studio/sessions/'+id,{signal:AbortSignal.timeout(10000)}),context,'teacher',id);if(current())setRoom(value);}
  catch{if(current())setError('Интерактив больше недоступен.');}finally{running.current=false;if(current())setBusy(false);}
 }
 async function launch(){
  const item=materials.find(x=>x.id===selected),ctx=context;
  if(running.current||!current()||!ctx||!pending.current&&(!item?.latestVersion||ctx.participants.length<1||ctx.participants.length>studioSessionParticipantLimit))return;
  const command=pending.current??{id:crypto.randomUUID(),input:{studioLessonId:item!.id,version:item!.latestVersion!,mode,classKind:ctx.classKind,classId:ctx.classId,lessonId,participantIds:ctx.participants}};
  pending.current=command;running.current=true;setBusy(true);setError('');
  try{
   const value=scheduledStudioRoom(await port.request<unknown>('studio/sessions/'+command.id,{method:'PUT',body:command.input,signal:AbortSignal.timeout(20000)}),ctx,'teacher',command.id);
   if(value.studioLessonId!==command.input.studioLessonId||value.version!==command.input.version||value.mode!==command.input.mode||value.participantCount!==command.input.participantIds.length||
     !value.participantAssignments?.every(a=>command.input.participantIds.includes(a.membershipId)))throw Error('Несовместимый ответ.');
   pending.current=null;if(current()){setUncertain(false);setRoom(value);}
  }catch(caught){
   if(!current())return;const status=(caught as {status?:number})?.status??0;
   if(status&&status<500){pending.current=null;setUncertain(false);setError(status===404?'Урок или участники больше недоступны.':(caught as {code?:string})?.code==='attach_class_materials_first'?'Сначала прикрепите материалы к классу.':'Не удалось запустить интерактив. Проверьте участников.');}
   else{setUncertain(true);setError('Запуск не подтверждён. Повторите с теми же данными, чтобы не создать дубликат.');}
  }finally{running.current=false;if(current())setBusy(false);}
 }
 const back=()=>{setRoom(null);setReload(n=>n+1);};
 if(!valid())return <ErrorState>Занятие больше недоступно.</ErrorState>;
 if(room)return <section className="tas-studio" aria-label="Интерактив занятия" data-lesson-studio-pane="teacher"><TeacherStudioRoom room={room} host={host} onBack={back} onBusy={value=>{running.current=value;setBusy(value);}} embedded/></section>;
 return <section className="tas-studio" aria-label="Интерактивы занятия" data-lesson-studio-pane="teacher"><div className="tas-studio-actions"><h2>Интерактивы занятия</h2><Button disabled={busy||loading||uncertain} onClick={()=>setReload(n=>n+1)}>Обновить</Button></div>
  {loading&&<LoadingState>Загружаем интерактивы…</LoadingState>}{error&&<ErrorState>{error}</ErrorState>}
  {context&&<><section className="tas-studio-panel" aria-label="Создать совместный интерактив"><h3>Открыть опубликованный материал</h3>
   {materials.length?<><label>Материал<TasSelect disabled={busy||uncertain} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Выберите материал</option>{materials.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</TasSelect></label><label>Режим<TasSelect disabled={busy||uncertain} value={mode} onChange={e=>setMode(e.target.value as StudioLiveMode)}><option value="teacher-led">Учитель ведёт</option><option value="shared">Работаем вместе</option></TasSelect></label>
   <p>{context.participants.length} участн. из текущего занятия.</p>{context.participants.length>studioSessionParticipantLimit&&<p>Для первого запуска доступно не более {studioSessionParticipantLimit} участников.</p>}
   <Button variant="primary" disabled={busy||!uncertain&&(!selected||!context.participants.length||context.participants.length>studioSessionParticipantLimit)} onClick={()=>void launch()}>{busy?'Подключаем…':uncertain?'Повторить запуск':'Открыть интерактив'}</Button></>:<p>Нет опубликованных уроков Studio. Сначала опубликуйте материал в Студии.</p>}
  </section><section className="tas-studio-panel" aria-label="Ранее открытые интерактивы"><h3>Интерактивы этого занятия</h3>{rows.length?<ul className="tas-studio-rows">{rows.map(row=><li className="tas-studio-actions" key={row.id}><div><strong>{row.title}</strong><p>Версия {row.version} · {row.status==='ended'?'Завершён':'Доступен'}</p></div><Button disabled={busy||uncertain} onClick={()=>void open(row.id)}>Открыть</Button></li>)}</ul>:<p>Пока нет открытых интерактивов.</p>}</section></>}
 </section>;
}
