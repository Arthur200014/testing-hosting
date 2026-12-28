import {localZone} from '../../shared/local-time';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import type {TeacherCabinetController} from '../mount-controller';
import {resolveStudioTarget,resolveStudioParticipants,type StudioContext} from './studio-context';

type Member={id:string;name:string};
type ClassTarget={id:string;title:string;kind:'individual'|'group';members:readonly Member[]};
type Destination={id:string;label:string;members:readonly string[]};
type AssignmentInput={studioLessonId:string;version:number;classKind:ClassTarget['kind'];classId:string;recipientMembershipId:string;lessonId?:string};
type Pending={id:string;input:AssignmentInput};
const classKey=(c:ClassTarget)=>c.kind+':'+c.id;
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});

export function StudioAssign({host,studioLessonId,latestVersion,onAssigned,onBusy,context}:{
 host:TeacherCabinetController;studioLessonId:string;latestVersion:number;
 onAssigned:(version:number)=>void;onBusy:(busy:boolean)=>void;context?:StudioContext|null;
}){
 const [classes,setClasses]=useState<ClassTarget[]|null>(null),[error,setError]=useState(''),[loadError,setLoadError]=useState(false),[reload,setReload]=useState(0);
 const [version,setVersion]=useState(latestVersion),[key,setKey]=useState(''),[member,setMember]=useState('');
 const [withLesson,setWithLesson]=useState(!!context?.lessonId),[lessons,setLessons]=useState<Destination[]|null>(null),[lesson,setLesson]=useState(context?.lessonId??'');
 const [editContext,setEditContext]=useState(false),[editVersion,setEditVersion]=useState(false);const applied=useRef(false);
 const [loadingLessons,setLoadingLessons]=useState(false),[lessonError,setLessonError]=useState(''),[lessonReload,setLessonReload]=useState(0);
 const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false);
 const pending=useRef<Pending|null>(null),running=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  const controller=new AbortController();
  setLoadError(false);setClasses(null);
  const api=host.typedReads();
  void Promise.all([api.listClasses(controller.signal),api.listGroups(controller.signal)]).then(([individual,group])=>{
   if(controller.signal.aborted)return;
   const found:ClassTarget[]=[
    ...individual.filter(c=>!c.isArchived).map(c=>({id:c.id,title:c.title,kind:'individual' as const,members:c.studentMembershipId&&c.studentName?[{id:c.studentMembershipId,name:c.studentName}]:[]})),
    ...group.filter(c=>!c.isArchived).map(c=>({id:c.id,title:c.title,kind:'group' as const,members:c.members.filter(m=>m.isApproved).map(m=>({id:m.membershipId,name:m.studentName}))})),
   ].filter(c=>c.members.length);
   setClasses(found);
   if(context&&!applied.current){applied.current=true;const inherited=resolveStudioTarget(found,context);if(inherited){
    setKey(classKey(inherited));setMember(resolveStudioParticipants(inherited,context,1)[0]??'');
   }}
  },()=>{if(!controller.signal.aborted)setLoadError(true);});
  return ()=>controller.abort();
 },[host,reload]);
 const target=classes?.find(c=>classKey(c)===key);
 const targetId=target?.id??'',targetKind=target?.kind??'individual';
 useEffect(()=>{
  if(!withLesson||!targetId)return;
  const controller=new AbortController();
  setLessons(null);setLoadingLessons(true);setLessonError('');
  void host.typedReads().listLessons(controller.signal).then(rows=>{
   if(controller.signal.aborted)return;
   setLessons(rows.filter(row=>targetKind==='individual'?row.individualClassId===targetId:row.groupClassId===targetId).map(row=>({
    id:row.id,label:date.format(new Date(row.lessonAt)),members:row.participants.map(p=>p.membershipId),
   })));
  },()=>{if(!controller.signal.aborted)setLessonError('Не удалось загрузить занятия класса.');}).finally(()=>{if(!controller.signal.aborted)setLoadingLessons(false);});
  return ()=>controller.abort();
 },[host,targetId,targetKind,withLesson,lessonReload]);
 const memberOptions=target?.members??[], availableLessons=lessons?.filter(row=>row.members.includes(member))??[];
 const valid=!!target&&memberOptions.some(m=>m.id===member)&&(!withLesson||availableLessons.some(l=>l.id===lesson));
 const fixedContext=!!context&&!editContext&&!!target;const fixedMember=fixedContext&&memberOptions.some(m=>m.id===member);const fixedLesson=fixedContext&&withLesson&&availableLessons.some(l=>l.id===lesson);

 async function submit(event:FormEvent){
  event.preventDefault();
  if(running.current||!pending.current&&!valid)return;
  if(!pending.current)pending.current={id:crypto.randomUUID(),input:{studioLessonId,version,classKind:target!.kind,classId:target!.id,recipientMembershipId:member,...(withLesson?{lessonId:lesson}:{})}};
  const command=pending.current;
  running.current=true;onBusy(true);setBusy(true);setError('');
  try{
   const result=await host.authorizedRequest<Record<string,unknown>>('studio/assignments/'+command.id,{method:'PUT',body:command.input});
   if(result?.id!==command.id||result.studioLessonId!==command.input.studioLessonId||result.version!==command.input.version||result.classKind!==command.input.classKind||result.classId!==command.input.classId||result.recipientMembershipId!==command.input.recipientMembershipId||(result.lessonId??null)!==(command.input.lessonId??null))throw Error('Не удалось подтвердить назначение.');
   pending.current=null;
   if(alive.current)onAssigned(command.input.version);
  }catch(caught){
   if(!alive.current)return;
   const status=(caught as {status?:number})?.status??0;
   if(status===0||status>=500){setLocked(true);setError('Сервер не подтвердил назначение. Повторите с теми же данными, чтобы не создать дубликат.');}
   else{pending.current=null;setLocked(false);setError((caught as {code?:string})?.code==='attach_class_materials_first'?'Сначала прикрепите материалы урока к выбранному классу в библиотеке.':status===404?'Урок, класс или ученик больше недоступны.':status===409?'Назначение не сохранено: изменились данные класса или урока.':'Не удалось назначить урок. Проверьте доступ и попробуйте снова.');}
  }finally{running.current=false;if(alive.current){setBusy(false);onBusy(false);}}
 }
 if(loadError)return <ErrorState>Не удалось загрузить классы. <Button onClick={()=>setReload(n=>n+1)}>Повторить</Button></ErrorState>;
 if(!classes)return <LoadingState variant="list" rows={2}>Загружаем классы и учеников…</LoadingState>;
 if(!classes.length)return <p>Нет классов с доступными учениками. Пригласите ученика в класс.</p>;
 return <form onSubmit={submit}>
  <p>Ученик получит выбранную выпущенную версию. Новые версии урока не заменят её автоматически.</p>
  <fieldset disabled={busy||locked}>
   {context&&!editVersion?<div className="tas-studio-actions"><strong>Опубликованная версия {version}</strong><Button onClick={()=>setEditVersion(true)}>Изменить версию</Button></div>:<label>Опубликованная версия<TasSelect value={String(version)} onChange={e=>setVersion(Number(e.target.value))}>
    {Array.from({length:latestVersion},(_,i)=>latestVersion-i).map(n=><option key={n} value={String(n)}>Версия {n}</option>)}
   </TasSelect></label>}
   {fixedContext?<div data-studio-inherited><strong>{target.title}</strong><div>{fixedMember?memberOptions.find(m=>m.id===member)?.name:null}{fixedLesson?' · Занятие '+availableLessons.find(l=>l.id===lesson)?.label:null}</div><Button onClick={()=>setEditContext(true)}>Изменить получателя</Button></div>:<label>Класс<TasSelect value={key} required onChange={e=>{setKey(e.target.value);setMember('');setLesson('');setLessonError('');}}>
    <option value="">Выберите класс</option>{classes.map(c=><option key={classKey(c)} value={classKey(c)}>{c.title}</option>)}
   </TasSelect></label>}
   {!fixedMember&&<label>Ученик<TasSelect value={member} disabled={!target} required onChange={e=>{setMember(e.target.value);if(!fixedContext)setLesson('');}}>
    <option value="">Выберите ученика</option>{memberOptions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
   </TasSelect></label>}
   {(!fixedContext||!fixedLesson)&&<label><input type="checkbox" checked={withLesson} disabled={!target} onChange={e=>{setWithLesson(e.target.checked);setLesson('');}}/> Привязать к занятию</label>}
   {withLesson&&!fixedLesson&&<label>Занятие<TasSelect required disabled={!member||loadingLessons||!availableLessons.length} value={lesson} onChange={e=>setLesson(e.target.value)}>
    <option value="">{loadingLessons?'Загружаем…':'Выберите занятие'}</option>{availableLessons.map(l=><option value={l.id} key={l.id}>{l.label}</option>)}
   </TasSelect></label>}
   {context?.lessonId&&withLesson&&lessons&&!fixedLesson&&!availableLessons.some(l=>l.id===lesson)&&<ErrorState>Исходное занятие недоступно выбранному ученику. Уточните получателя или занятие.</ErrorState>}
   {withLesson&&lessonError&&<ErrorState>{lessonError} <Button onClick={()=>setLessonReload(n=>n+1)}>Повторить</Button></ErrorState>}
   {withLesson&&!lessonError&&lessons&&member&&!availableLessons.length&&<p>Для этого ученика нет доступных занятий в выбранном классе.</p>}
  </fieldset>
  {error&&<ErrorState>{error}</ErrorState>}
  <footer><Button variant="primary" type="submit" disabled={busy||!valid&&!locked} pending={busy} pendingLabel="Назначаем…">{locked?'Повторить назначение':'Назначить урок'}</Button></footer>
 </form>;
}
