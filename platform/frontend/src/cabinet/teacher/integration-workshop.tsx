import {resolveTeacherContext} from './teacher-context';
import {TasSelect} from '../shared/TasSelect';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import type {NativeTaskView,NativeAssignmentView,TeacherClassView,TeacherGroupClassView,TeacherLessonMaterialView,TeacherLessonView,TeacherMaterialView,TeacherStudentView} from '../../../../contracts/teacher-read.generated';
import {StudioModuleGate} from '../shared/StudioModuleGate';
const loadHomework=()=>import('./homework/homework-route');
import {createTeacherHomeworkController} from './homework/homework-data';
import type {HomeworkLessonScope,HomeworkRouteIntent,Intent} from './homework/homework-data';
import {TeacherLessonJournal,type LessonIssueDraft} from './lessons/lesson-journal';
import {createTeacherLessonJournalController} from './lessons/lesson-journal-data';
import type {JournalRecord,LessonNavigation} from './lessons/lesson-journal-data';
import type {AtlasBoardEngine} from './integration-atlas';
import type {TeacherRoutePresenter} from './mount';
import type {TeacherCabinetController,TeacherSnapshot} from './mount-controller';
import {useLeaveGuard} from './leave-guard';

type Selection=Extract<TeacherSnapshot['feature'],{kind:'lesson'}>;
export type WorkshopOptions={
 board?:AtlasBoardEngine;
 renderCallSlot?:(record:JournalRecord)=>ReactNode;
 renderInteractive?:(record:JournalRecord)=>ReactNode;
};
const list=<T,>(value:unknown):T[]=>Array.isArray(value)?value as T[]:[];
const scopeKey=(snapshot:TeacherSnapshot)=>snapshot.scope?
  [snapshot.scope.workspaceId,snapshot.scope.teacherId,snapshot.scope.role,snapshot.scope.restricted].join(':'):'signed-out';
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
function ensureScope(host:TeacherCabinetController,scope:string) {
  if(scopeKey(host.getSnapshot())!==scope||host.getSnapshot().phase!=='ready')throw Error('Сессия или доступ изменились.');
}
function currentLesson(s:TeacherSnapshot,id:string){
  return list<TeacherLessonView>(s.data.lessons).find(x=>x.id===id)??s.calendar.model.lessons.find(x=>x.id===id);
}
function journalRecord(s:TeacherSnapshot,chosen:Selection,lesson:TeacherLessonView,options:WorkshopOptions):JournalRecord|null {
  if(!s.scope||chosen.lessonId!==lesson.id)return null;
  const target=chosen.target;
  const exact=lesson.groupClassId??lesson.individualClassId;
  const exactKind=lesson.groupClassId?'group':lesson.individualClassId?'individual':null;
  if(exact&&(exact!==target?.classId||exactKind!==target.classKind))return null;
  const classes=exactKind==='group'?list<TeacherGroupClassView>(s.data.groups):list<TeacherClassView>(s.data.classes);
  const known=classes.find(c=>c.id===exact);
  if(exact&&!known)return null;
  if(s.scope.restricted&&!known)return null;
  const names=new Map(list<TeacherStudentView>(s.data.students).map(p=>[p.membershipId,p.studentName]));
  const members=lesson.participants.flatMap(p=> {
    const name=names.get(p.membershipId);return name?[{membershipId:p.membershipId,name,canOpenProfile:true}]:[];
  });
  const archived=Boolean(known?.isArchived||target?.isArchived);
  const record:JournalRecord={lesson,members,context:{
    classId:exact,classKind:exactKind,classLabel:known?.title??'',isArchived:archived,
    canNavigateClass:Boolean(known),canEditAttendance:!archived,canEditResults:!archived,
    canNavigateStudent:true,canUseBoard:Boolean(known&&!archived&&options.board?.enabled),
    canUseCall:false,
  }};
  record.context.canUseCall=Boolean(known&&!archived&&!lesson.completedAt&&options.renderCallSlot);
  return record;
}

export async function openWorkshopHomework(intent:Intent,host:TeacherCabinetController){
  await host.openHomework(intent);
}
export function hasWorkshopHomework(id:string,membershipId:string,host:TeacherCabinetController){
  const s=host.getSnapshot();
  if(!s.scope||s.phase!=='ready'||!validId(id)||!validId(membershipId))return false;
  // A class row can predate the capped overview feed. Expose cross-navigation
  // only when the exact assignment and member are already in that feed.
  return list<NativeAssignmentView>(s.data.nativeAssignments).some(row=>row.id===id&&row.membershipId===membershipId);
}
function useHomework(host:TeacherCabinetController,scope:string,restricted:boolean,lesson?:HomeworkLessonScope){
  const owned=useMemo(()=>createTeacherHomeworkController({scopeId:lesson?scope+':'+lesson.lessonId:scope,restricted,lesson,...{canAssignPupils:host.getSnapshot().scope?.role==='owner'},
    request:async path=>{ensureScope(host,scope);const value=await host.featureRequest(path);ensureScope(host,scope);return value;},
    assistantRequest:async(path,options)=>{ensureScope(host,scope);const value=await host.authorizedRequest<unknown>(path,options);ensureScope(host,scope);return value;},
    bankTransport:{request:async(path,opts)=>{ensureScope(host,scope);const value=await host.authorizedRequest<unknown>(path,{method:opts.body===undefined?'GET':'POST',...opts});ensureScope(host,scope);return value;},readAsset:async(asset,signal)=>{ensureScope(host,scope);const value=await host.readPracticeAsset(asset,signal);ensureScope(host,scope);return value;}},
    attachmentReader:async(assignment,attachment,signal)=>{ensureScope(host,scope);const value=await host.readHomeworkAttachment(assignment,attachment,signal);ensureScope(host,scope);return value;},
    mutate:async (kind,path,build)=>{ensureScope(host,scope);const value=await host.authorizedMutation(kind,path,build);ensureScope(host,scope);return value;},
    invalidate:keys=>{ensureScope(host,scope);host.invalidate(lesson&&keys.includes('nativeAssignments')?[...keys,'lessonHomework:'+lesson.lessonId]:keys);},
  }),[host,scope,restricted,lesson]);
  useEffect(()=>()=>owned.dispose(),[owned]);
  return owned;
}
function Homework({snapshot,host}:{snapshot:TeacherSnapshot;host:TeacherCabinetController}){
  const owned=useHomework(host,scopeKey(snapshot),Boolean(snapshot.scope?.restricted));
  const feature=snapshot.feature?.kind==='homework'?snapshot.feature:null;
  const intent=useMemo<HomeworkRouteIntent|undefined>(()=>{
    if(feature?.action==='detail'&&feature.key)return {kind:'open',key:feature.key,memberId:feature.memberId,structured:feature.structured,readonly:feature.readonly,eventId:crypto.randomUUID()};
    if(feature?.action==='create-template'&&feature.key)return {kind:'create-template',key:feature.key};
    if(feature?.action==='create')return {kind:'compose',key:feature.key||crypto.randomUUID(),recipientId:feature.recipientId,
      recipientKind:feature.recipientKind,templateId:feature.templateId};
    return undefined;
  },[feature]);
  return <StudioModuleGate load={loadHomework} label="домашние задания" render={({TeacherHomeworkRoute})=><TeacherHomeworkRoute controller={owned} intent={intent} {...{context:snapshot.context??null}} registerLeaveGuard={host.registerLeaveGuard} templateOnly={snapshot.routeId==='library'} onTemplateDone={saved=>void host.finishLibraryTemplate(saved)}/>}/>;
}
function LessonHomework({record,host,scope,restricted,template}:{record:JournalRecord;host:TeacherCabinetController;scope:string;restricted:boolean;template?:Selection['homeworkTemplate']}){
  const members=record.lesson.participants.map(x=>x.membershipId).sort().join(':');
  const sc=useMemo<HomeworkLessonScope>(()=>({
    lessonId:record.lesson.id,classId:record.context.classId,classKind:record.context.classKind,
    memberIds:members?members.split(':'):[],writable:record.context.canEditResults&&!record.context.isArchived&&!!record.context.classId,
  }),[record.lesson.id,members,record.context.classId,record.context.classKind,record.context.canEditResults,record.context.isArchived]);
  const owned=useHomework(host,scope,restricted,sc);
  const intent=useMemo<Intent|undefined>(()=>template&&sc.writable&&sc.classId&&sc.classKind?{kind:'compose',key:template.key,recipientId:sc.classId,recipientKind:sc.classKind,templateId:template.id}:undefined,[template,sc]);
  let context=null;try{context=resolveTeacherContext({origin:'lesson',lessonId:record.lesson.id},host.getSnapshot().data,record.lesson);}catch{}
  return <StudioModuleGate load={loadHomework} label="домашние задания" render={({TeacherHomeworkRoute})=><TeacherHomeworkRoute controller={owned} intent={intent} {...{context}} registerLeaveGuard={host.registerLeaveGuard}/>}/>;
}
function LessonMaterials({record,host,scope}:{record:JournalRecord;host:TeacherCabinetController;scope:string}){
 const lessonId=record.lesson.id;
 const [rows,setRows]=useState<TeacherLessonMaterialView[]|null>(null),[catalog,setCatalog]=useState<TeacherMaterialView[]>([]);
 const [selected,setSelected]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const allowed=Boolean(record.context.classId&&!record.context.isArchived&&record.context.canEditResults);
 const life=useRef(false),pending=useRef(false),operation=useRef<string|null>(null);
 useLeaveGuard(host.registerLeaveGuard,()=>!pending.current);
 async function load(){
   try{
    ensureScope(host,scope);const [linked,available]=await Promise.all([host.featureRequest('lesson-materials'),allowed?host.featureRequest('materials'):Promise.resolve([])]);
    ensureScope(host,scope);
    if(!Array.isArray(linked)||!Array.isArray(available))throw Error('Некорректный список');
    if(life.current){
     const latest=list<TeacherLessonMaterialView>(linked).filter(x=>x?.lessonId===lessonId);
     setRows(latest);setCatalog(list<TeacherMaterialView>(available).filter(x=>x?.canReuse===true));
     if(uncertain&&latest.some(row=>row.materialId===selected)){setSelected('');setUncertain(false);operation.current=null;setNotice('Материал прикреплён.');}
     setError('');
    }
   }catch{if(life.current)setError('Не удалось загрузить материалы.')};
 }
 useEffect(()=>{life.current=true;void load();return()=>{life.current=false;};},[host,scope,lessonId,allowed]);
 async function attach(event:FormEvent){
  event.preventDefault();
  if(!allowed||pending.current||!catalog.some(m=>m.id===selected)||rows?.some(row=>row.materialId===selected))return;
  pending.current=true;setBusy(true);setError('');setNotice('');
  try{
   ensureScope(host,scope);
   operation.current??=crypto.randomUUID();
   await host.authorizedMutation('lessonMaterial:'+lessonId+':'+operation.current,'lesson-materials',()=>({lessonId,materialId:selected}));
   ensureScope(host,scope);
   host.invalidate(['lessonMaterialLinks']);
   if(life.current){setSelected('');setUncertain(false);operation.current=null;setNotice('Материал прикреплён.');await load();}
  }catch(cause){if(life.current){const retry=(cause as {retrySameRequest?:boolean}).retrySameRequest===true;setUncertain(retry);setError(retry?'Не удалось подтвердить прикрепление. Обновите список или повторите с тем же материалом.':'Не удалось прикрепить материал.');}}
  finally{pending.current=false;if(life.current)setBusy(false);}
 }
 function safeLink(raw:string){try{const url=new URL(raw);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}}
 return <div className="tas-lj-panel" data-tas-surface><h2>Материалы занятия</h2>{notice&&<p role="status">{notice}</p>}
   {error&&<p role="alert">{error} <button type="button" onClick={()=>void load()} disabled={busy}>Обновить список</button></p>}
   {rows===null&&!error?<p role="status" data-tas-read-state="loading">Загружаем материалы…</p>:rows?.length?
   <ul className="tas-lj-people">{rows.map(item=><li key={item.id}><strong>{item.title}</strong>
    {item.fileId?<button type="button" onClick={()=>void host.download(item.fileId!,item.fileName??item.title).catch(()=>setError('Не удалось скачать материал.'))}>Скачать</button>:
    safeLink(item.url)?<a href={safeLink(item.url)!} target="_blank" rel="noopener noreferrer">Открыть ↗</a>:null}</li>)}</ul>:
   rows&&<p>Пока нет материалов.</p>}
   {allowed&&rows&&<form className="tas-lj-form" onSubmit={attach}><label>Материал из библиотеки<TasSelect value={selected} required disabled={busy||uncertain}
    onChange={event=>{setSelected(event.currentTarget.value);operation.current=null;}}>
    <option value="">Выберите материал</option>{catalog.filter(x=>!rows.some(r=>r.materialId===x.id)).map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</TasSelect></label>
    <div><button type="submit" className="tas-lj-primary" disabled={busy||!selected}>{busy?'Прикрепляем…':uncertain?'Повторить':'Прикрепить'}</button></div></form>}
 </div>;
}
function Journal({snapshot,host,selection,options}:{snapshot:TeacherSnapshot;host:TeacherCabinetController;selection:Selection;options:WorkshopOptions}){
 const scope=scopeKey(snapshot), id=selection.lessonId;
 const live=useRef({selection,options});live.current={selection,options};
 const controller=useMemo(()=>{
   const initial=currentLesson(host.getSnapshot(),id);
   if(initial)host.rememberLesson(initial);
   const record=initial&&journalRecord(host.getSnapshot(),live.current.selection,initial,live.current.options);
   return createTeacherLessonJournalController({scopeId:scope,lessonId:id,initial:record||undefined,
     read:async()=>{ensureScope(host,scope);const row=await host.readLesson(id,undefined,true);ensureScope(host,scope);return row?journalRecord(host.getSnapshot(),live.current.selection,row,live.current.options):null;},
     post:async(path,body)=>{ensureScope(host,scope);const result=await host.authorizedRequest(path,{method:'POST',body});ensureScope(host,scope);return result;},
     invalidate:(keys,saved)=>{ensureScope(host,scope);host.invalidate(keys,saved);},
   });
 },[host,id,scope]);
 useEffect(()=>()=>controller.dispose(),[controller]);
 const onNavigate=async(action:LessonNavigation)=>{
  ensureScope(host,scope);if(action.lessonId!==id)throw Error('Открыто другое занятие.');
  if(action.kind==='back'){await host.returnFromLesson();return;}
  if(action.kind==='class'){await host.showFeature({kind:'class',target:{classId:action.classId,classKind:action.classKind,tab:'schedule'}},'overview');return;}
  const record=controller.getSnapshot().record;
  if(!record)throw Error('Занятие недоступно.');
  const classId=record.context.classId,classKind=record.context.classKind;
  if(action.kind==='student'){
    if(!record.lesson.participants.some(x=>x.membershipId===action.membershipId))throw Error('Ученик не участвует в занятии.');
    if(classId&&classKind)await host.openStudentFromClass(action.membershipId,{classId,classKind,lessonId:id,tab:'schedule'},action.tab??'attendance');
    else await host.studentAction({kind:'card',membershipId:action.membershipId,...(action.tab?{tab:action.tab}:{})});
    return;
  }
  if(!classId||!classKind)throw Error('Сначала откройте доступный класс.');
  if(action.kind==='recordings'){await host.openRecordings({classId,classKind,lessonId:id});return;}
  if(action.kind==='program'){await host.showFeature({kind:'class',target:{classId,classKind,tab:'program'}},'overview');return;}
  if(action.kind==='board'&&record.context.canUseBoard&&options.board?.openClass(classId,classKind,'К занятию','[data-tas-react-lesson-journal] [data-lj-board]'))return;
  throw Error('Действие недоступно.');
 };
 const sections=useMemo(()=>({
  materials:(record:JournalRecord)=><LessonMaterials record={record} host={host} scope={scope}/>,
  homework:(record:JournalRecord)=><LessonHomework record={record} host={host} scope={scope} restricted={Boolean(snapshot.scope?.restricted)} template={selection.homeworkTemplate}/>,
  ...(options.renderInteractive ? {interactive:(record:JournalRecord)=>options.renderInteractive?.(record)} : {}),
 }),[host,scope,snapshot.scope?.restricted,options.renderInteractive,selection.homeworkTemplate]);
 const links:('recordings'|'program')[]=selection.target?['recordings','program']:[];
 return <TeacherLessonJournal controller={controller} registerLeaveGuard={host.registerLeaveGuard} onNavigate={onNavigate} sections={sections} linkedSections={links} initialSection={selection.homeworkTemplate?'homework':selection.initialSection} renderCallSlot={options.renderCallSlot} savedSets={list<NativeTaskView>(snapshot.data.nativeTasks)} onIssueHomework={async(record:JournalRecord,draft:LessonIssueDraft,retry:boolean)=>{
 ensureScope(host,scope);if(record.lesson.id!==id||!record.context.canEditResults||record.context.isArchived||!record.context.classId||!record.context.classKind)throw Error('Назначение недоступно.');
 const members=[...new Set(draft.memberIds)].sort();if(!members.length||members.some(m=>!record.lesson.participants.some(p=>p.membershipId===m)))throw Error('Участники изменились.');
 if(!retry){await Promise.all([host.featureRead('nativeTasks',true),host.featureRead('lessonHomework:'+id,true)]);ensureScope(host,scope);const rows=list<NativeTaskView&{isCurrent?:boolean}>(host.getSnapshot().data.nativeTasks);const task=rows.find(t=>t.id===draft.taskId&&t.structured&&t.isCurrent!==false);if(!task||members.some(m=>record.lesson.participants.find(p=>p.membershipId===m)?.programId!==task.programId))throw Error('Набор или программа больше недоступны. Выберите другой набор в разделе ДЗ.');const existing=list<NativeAssignmentView>(host.getSnapshot().data['lessonHomework:'+id]);if(existing.some(a=>a.taskId===task.id&&members.includes(a.membershipId)&&!a.submittedAt))throw Error('Этот набор уже ожидает сдачи. Повторное назначение не создано.');}
 const exact=draft.deadlineAtLocal?new Date(draft.deadlineAtLocal).toISOString():undefined;
 await host.authorizedMutation('lessonIssue:'+id+':'+draft.key,'homework/native/context-assignments',()=>({taskId:draft.taskId,membershipIds:members,lessonId:id,...record.context.classKind==='group'?{groupClassId:record.context.classId}:{individualClassId:record.context.classId},...exact?{deadlineAt:exact}:{deadlineHours:draft.deadlineHours},variantMode:'same'}));
 ensureScope(host,scope);host.invalidate(['nativeAssignments','lessonHomework:'+id]);
 }} contextAction={(record,route)=>host.navigateWithContext(route,{origin:'lesson',lessonId:record.lesson.id,...record.context.classId&&record.context.classKind?{classId:record.context.classId,classKind:record.context.classKind}:{}}).then(()=>{})}/>;
}

export function workshopPresenters(options:WorkshopOptions={}) {
 const homework:TeacherRoutePresenter=(snapshot,controller)=>snapshot.scope?
   <Homework key={scopeKey(snapshot)} snapshot={snapshot} host={controller}/>:null;
 const lesson:TeacherRoutePresenter=(snapshot,controller)=>{
  if(!snapshot.scope||snapshot.feature?.kind!=='lesson'||!validId(snapshot.feature.lessonId))return null;
  return <Journal key={scopeKey(snapshot)+':'+snapshot.feature.lessonId} snapshot={snapshot}
    host={controller} selection={snapshot.feature} options={options}/>;
 };
 return {homework,lesson};
}
