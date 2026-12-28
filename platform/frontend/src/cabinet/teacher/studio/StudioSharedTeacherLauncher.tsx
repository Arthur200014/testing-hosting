import {localZone} from '../../shared/local-time';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import {parseStudioRoomSummaries,parseStudioSession,studioSessionParticipantLimit,type StudioLaunchRequest,type StudioRoomSummary,type StudioSession} from '../../shared/studio/realtime-document';
import type {StudioLiveMode} from '../../shared/studio/realtime-state';
import type {TeacherCabinetController} from '../mount-controller';
import {resolveStudioTarget,resolveStudioParticipants,type StudioContext} from './studio-context';
import {TeacherStudioLiveRoute,TeacherStudioRoom} from './TeacherStudioLiveRoute';

type Member=Readonly<{id:string;name:string}>;
type Target=Readonly<{id:string;title:string;kind:StudioLaunchRequest['classKind'];members:readonly Member[]}>;
type Scheduled=Readonly<{id:string;label:string;members:readonly string[]}>;
type Pending=Readonly<{id:string;input:StudioLaunchRequest}>;
type Read<T>={phase:'loading'}|{phase:'error'}|{phase:'ready';value:T};
const keyOf=(target:Target)=>target.kind+':'+target.id;
const dates=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});

export function StudioSharedTeacherLauncher({host,studioLessonId,latestVersion,onBusy,context}:{
 host:TeacherCabinetController;studioLessonId:string;latestVersion:number;onBusy:(busy:boolean)=>void;context?:StudioContext|null;
}){
 const [classes,setClasses]=useState<Read<Target[]>>({phase:'loading'}),[reloadClasses,setReloadClasses]=useState(0);
 const [rooms,setRooms]=useState<Read<StudioRoomSummary[]>>({phase:'loading'}),[reloadRooms,setReloadRooms]=useState(0);
 const [lessons,setLessons]=useState<Read<Scheduled[]>>({phase:'loading'}),[reloadLessons,setReloadLessons]=useState(0);
 const [room,setRoom]=useState<StudioSession|null>(null),[opening,setOpening]=useState('');
 const [targetKey,setTargetKey]=useState(''),[selected,setSelected]=useState<string[]>([]),[version,setVersion]=useState(latestVersion);
 const [mode,setMode]=useState<StudioLiveMode>('teacher-led'),[linked,setLinked]=useState(!!context?.lessonId),[lessonId,setLessonId]=useState(context?.lessonId??'');
 const [editContext,setEditContext]=useState(false),[editOptions,setEditOptions]=useState(false);const applied=useRef(false);
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState('');
 const alive=useRef(false),running=useRef(false),pending=useRef<Pending|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  const controller=new AbortController();
  setClasses({phase:'loading'});
  void Promise.resolve().then(async()=>{
   const api=host.typedReads();
   const [individual,group]=await Promise.all([api.listClasses(controller.signal),api.listGroups(controller.signal)]);
   const targets:Target[]=[
    ...individual.filter(row=>!row.isArchived).map(row=>({id:row.id,title:row.title,kind:'individual' as const,members:row.studentMembershipId&&row.studentName?[{id:row.studentMembershipId,name:row.studentName}]:[]})),
    ...group.filter(row=>!row.isArchived).map(row=>({id:row.id,title:row.title,kind:'group' as const,members:row.members.filter(member=>member.isApproved).map(member=>({id:member.membershipId,name:member.studentName}))})),
   ].filter(target=>target.members.length>0);
   if(!controller.signal.aborted){setClasses({phase:'ready',value:targets});if(context&&!applied.current){applied.current=true;const inherited=resolveStudioTarget(targets,context);if(inherited){setTargetKey(keyOf(inherited));setSelected(resolveStudioParticipants(inherited,context,studioSessionParticipantLimit));}}}
  }).catch(()=>{if(!controller.signal.aborted)setClasses({phase:'error'});});
  return ()=>controller.abort();
 },[host,reloadClasses]);
 const target=classes.phase==='ready'?classes.value.find(target=>keyOf(target)===targetKey):undefined;
 const classId=target?.id,classKind=target?.kind;
 useEffect(()=>{
  if(!classId||!classKind)return;
  const controller=new AbortController();setRooms({phase:'loading'});
  const query=new URLSearchParams({classKind,classId});
  void host.authorizedRequest<unknown>('studio/sessions?'+query,{signal:controller.signal}).then(value=>{
   const data=parseStudioRoomSummaries(value).filter(row=>row.studioLessonId===studioLessonId&&row.classId===classId&&row.classKind===classKind);
   if(!controller.signal.aborted)setRooms({phase:'ready',value:data});
  }).catch(()=>{if(!controller.signal.aborted)setRooms({phase:'error'});});
  return ()=>controller.abort();
 },[host,classId,classKind,studioLessonId,reloadRooms]);
 useEffect(()=>{
  if(!linked||!classId||!classKind)return;
  const controller=new AbortController();setLessons({phase:'loading'});
  void Promise.resolve().then(()=>host.typedReads().listLessons(controller.signal)).then(value=>{
   const rows=value.filter(row=>classKind==='individual'?row.individualClassId===classId:row.groupClassId===classId)
    .map(row=>({id:row.id,label:dates.format(new Date(row.lessonAt)),members:row.participants.map(participant=>participant.membershipId)}));
   if(!controller.signal.aborted)setLessons({phase:'ready',value:rows});
  }).catch(()=>{if(!controller.signal.aborted)setLessons({phase:'error'});});
  return ()=>controller.abort();
 },[host,classId,classKind,linked,reloadLessons]);

 const eligibleLessons=lessons.phase==='ready'?lessons.value.filter(row=>selected.length>0&&selected.every(id=>row.members.includes(id))):[];
 const valid=!!target&&selected.length>0&&selected.length<=studioSessionParticipantLimit&&selected.every(id=>target.members.some(member=>member.id===id))&&
  (!linked||eligibleLessons.some(row=>row.id===lessonId));
 const fixedContext=!!context&&!editContext&&!!target;const fixedPeople=fixedContext&&selected.length>0&&selected.every(id=>target.members.some(m=>m.id===id));const fixedLesson=fixedContext&&linked&&eligibleLessons.some(l=>l.id===lessonId);
 const back=()=>{setRoom(null);setOpening('');setReloadRooms(x=>x+1);};
 async function launch(event:FormEvent){
  event.preventDefault();
  if(running.current||!pending.current&&!valid)return;
  const command=pending.current??{id:crypto.randomUUID(),input:{
   studioLessonId,version,mode,classKind:target!.kind,classId:target!.id,
   participantIds:[...selected].sort(),...(linked?{lessonId}:{}),
  }};
  pending.current=command;running.current=true;setBusy(true);onBusy(true);setError('');
  try{
   const value=await host.authorizedRequest<unknown>('studio/sessions/'+command.id,
    {method:'PUT',body:command.input,signal:AbortSignal.timeout(20000)});
   const result=parseStudioSession(value,'teacher',command.id),request=command.input;
   if(result.studioLessonId!==request.studioLessonId||result.version!==request.version||result.mode!==request.mode||
     result.classKind!==request.classKind||result.classId!==request.classId||result.lessonId!==(request.lessonId??null)||
     result.participantCount!==request.participantIds.length||
     !result.participantAssignments?.every(a=>request.participantIds.includes(a.membershipId)))throw Error('Невозможно подтвердить параметры созданного урока.');
   pending.current=null;
   if(alive.current){setUncertain(false);setRoom(result);}
  }catch(caught){
   if(!alive.current)return;
   const code=(caught as {status?:number})?.status??0;
   if(!code||code>=500){
    setUncertain(true);setError('Сервер не подтвердил запуск. Повторите с теми же данными, чтобы не создать дубликат.');
   }else{
    pending.current=null;setUncertain(false);
    setError((caught as {code?:string})?.code==='attach_class_materials_first'?'Сначала прикрепите материалы урока к выбранному классу в библиотеке.':code===404?'Урок, класс или выбранный ученик больше недоступны.':code===409?'Параметры изменились. Проверьте класс, урок и выбранных учеников.':'Не удалось запустить совместный урок.');
   }
  }finally{running.current=false;if(alive.current){setBusy(false);onBusy(false);}}
 }
 if(room)return <TeacherStudioRoom host={host} room={room} onBack={back} onBusy={onBusy}/>;
 if(opening)return <TeacherStudioLiveRoute host={host} sessionId={opening} onBack={back} onBusy={onBusy}/>;
 if(classes.phase==='loading')return <LoadingState variant="list" rows={2}>Загружаем классы и учеников…</LoadingState>;
 if(classes.phase==='error')return <ErrorState>Не удалось загрузить классы. <Button onClick={()=>setReloadClasses(x=>x+1)}>Повторить</Button></ErrorState>;
 if(!classes.value.length)return <p>Нет доступных классов с учениками.</p>;
 return <div className="tas-studio-editor" data-tas-studio-live-launch>
  <form onSubmit={launch}>
   <fieldset disabled={busy||uncertain}>
    {context&&!editOptions?<div className="tas-studio-actions"><strong>Версия {version} · {mode==='teacher-led'?'Учитель ведёт':'Работаем вместе'}</strong><Button onClick={()=>setEditOptions(true)}>Дополнительные настройки</Button></div>:<><label>Опубликованная версия<TasSelect value={String(version)} onChange={e=>setVersion(Number(e.target.value))}>
     {Array.from({length:latestVersion},(_,i)=>latestVersion-i).map(n=><option key={n} value={String(n)}>Версия {n}</option>)}
    </TasSelect></label>
    <label>Режим урока<TasSelect value={mode} onChange={e=>setMode(e.target.value as StudioLiveMode)}>
     <option value="teacher-led">Учитель ведёт</option><option value="shared">Работаем вместе</option>
    </TasSelect></label>
    <p>{mode==='teacher-led'?'Страницы и общий график меняет преподаватель.':'Ученики могут менять общий график, страницы переключает преподаватель.'} Ответы ученика сохраняются отдельно.</p></>}
    {fixedContext?<div data-studio-inherited><strong>{target.title}</strong>{fixedPeople&&<p>{target.members.filter(m=>selected.includes(m.id)).map(m=>m.name).join(', ')}</p>}{fixedLesson&&<p>Занятие · {eligibleLessons.find(l=>l.id===lessonId)?.label}</p>}<Button onClick={()=>setEditContext(true)}>Изменить участников и занятие</Button></div>:<label>Класс<TasSelect value={targetKey} required onChange={e=>{setTargetKey(e.target.value);setSelected([]);setLessonId('');setRooms({phase:'loading'});setLessons({phase:'loading'});}}>
     <option value="">Выберите класс</option>{classes.value.map(c=><option value={keyOf(c)} key={keyOf(c)}>{c.title}</option>)}
    </TasSelect></label>}
    {target&&!fixedPeople&&<fieldset>
     <legend>Ученики</legend>
     {target.members.length>studioSessionParticipantLimit&&<p>Выберите до {studioSessionParticipantLimit} учеников.</p>}
     {target.members.map(member=><label key={member.id} className="tas-studio-check">
      <input type="checkbox" checked={selected.includes(member.id)}
       disabled={!selected.includes(member.id)&&selected.length>=studioSessionParticipantLimit} onChange={e=>{const checked=e.target.checked;setSelected(current=>checked?[...current,member.id]:current.filter(id=>id!==member.id));if(!fixedContext)setLessonId('');}}/>{member.name}
     </label>)}
    </fieldset>}
    {(!fixedContext||!fixedLesson)&&<label className="tas-studio-check"><input type="checkbox" checked={linked} disabled={!target}
     onChange={e=>{setLinked(e.target.checked);setLessonId('');}}/>Привязать к занятию</label>}
    {linked&&!fixedLesson&&<label>Занятие<TasSelect value={lessonId} onChange={e=>setLessonId(e.target.value)} required disabled={!eligibleLessons.length}>
     <option value="">{lessons.phase==='loading'?'Загружаем…':'Выберите занятие'}</option>
     {eligibleLessons.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
    </TasSelect></label>}
    {context?.lessonId&&linked&&lessons.phase==='ready'&&!fixedLesson&&!eligibleLessons.some(l=>l.id===lessonId)&&<ErrorState>Исходное занятие недоступно выбранным участникам. Уточните состав.</ErrorState>}
    {linked&&lessons.phase==='error'&&<ErrorState>Не удалось загрузить занятия. <Button onClick={()=>setReloadLessons(x=>x+1)}>Повторить</Button></ErrorState>}
    {linked&&lessons.phase==='ready'&&selected.length>0&&!eligibleLessons.length&&<p>Для выбранных учеников нет подходящего занятия.</p>}
   </fieldset>
   {error&&<ErrorState>{error}</ErrorState>}
   <footer><Button variant="primary" type="submit" disabled={busy||!valid&&!uncertain}>
    {busy?'Открываем…':uncertain?'Повторить запуск':'Открыть совместный урок'}
   </Button></footer>
  </form>
  {target&&<section aria-label="Ранее открытые уроки" data-tas-surface className="tas-studio-panel">
   <h3>Сохранённые комнаты этого класса</h3>
   {rooms.phase==='loading'&&<LoadingState variant="list" rows={2}>Загружаем комнаты…</LoadingState>}
   {rooms.phase==='error'&&<ErrorState>Не удалось загрузить комнаты. <Button onClick={()=>setReloadRooms(x=>x+1)}>Повторить</Button></ErrorState>}
   {rooms.phase==='ready'&&(rooms.value.length?<ul className="tas-studio-rows">{rooms.value.map((row,index)=><li className="tas-studio-actions" key={row.id}>
    <div><strong>{row.title}</strong><p>Комната {index+1} · Версия {row.version} · {row.mode==='teacher-led'?'Учитель ведёт':'Работаем вместе'} · {row.status==='ended'?'Завершён':'Доступен'}</p></div>
    <Button disabled={busy||uncertain} onClick={()=>setOpening(row.id)} aria-label={(row.status==='ended'?'Просмотреть завершённую комнату ':'Открыть комнату ')+(index+1)}>{row.status==='ended'?'Просмотреть':'Открыть снова'}</Button>
   </li>)}</ul>:<p>Для этого урока и класса ещё нет сохранённых комнат.</p>)}
  </section>}
 </div>;
}
