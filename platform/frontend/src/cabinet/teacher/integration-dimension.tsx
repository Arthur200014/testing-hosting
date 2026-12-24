import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import type {
 NativeAssignmentView,NativeTaskView,ProgramLookup,TeacherHomeworkAssignmentView,TeacherClassMaterialView,TeacherClassTopicView,TeacherClassView,
 TeacherGroupClassView,TeacherLessonView,TeacherMaterialView,TeacherScheduleRuleView,TeacherStudentView,TeacherTopicMaterialView,TeacherTopicTaskView,
} from '../../../../contracts/teacher-read.generated';
import {AppearanceControl,AppearanceProvider} from '../../appearance';
import type {AppearanceAdapter} from '../../appearance';
import {TeacherClassesRoute,createClassCommands} from './classes';
import {LegacyPupil} from './legacy-pupil';
import type {ClassesData,SavedClass} from './classes/types';
import {TeacherClassDetail,createClassPageNavigation} from './classes/detail';
import type {ClassDetailData,ClassDetailReads,ClassDetailTab,ClassDetailTransport,ClassDetailWrites,ClassHostNavigation} from './classes/detail';
import {classTabs,isId} from './classes/detail/contract';
import {TeacherResultsRoute} from './results';
import {ClassForm} from './classes/ClassForm';
import {calendarDefaultPlanSeed} from './calendar-data';
import {Sheet} from './classes/Sheet';
import type {TeacherCabinetController,TeacherSnapshot} from './mount-controller';
import type {TeacherRoutePresenter} from './mount';
import type {Intent as HomeworkIntent} from './homework/homework-data';

type DimensionController=TeacherCabinetController & Partial<{
 canOpenClassHomework(assignmentId:string,membershipId:string):boolean;
}>;
export type DimensionOptions=Readonly<{
 openHomework?:(intent:HomeworkIntent,controller:TeacherCabinetController)=>void|Promise<void>;
 hasHomework?:(assignmentId:string,membershipId:string,controller:TeacherCabinetController)=>boolean;
 openClassBoard?:(id:string,kind:'individual'|'group',returnLabel:string)=>void|Promise<void>;
 onNavigationError?:(error:unknown)=>void;
}>;
const noOptions:DimensionOptions=Object.freeze({});
function scopeKey(s:TeacherSnapshot){
 const k=s.scope;
 return k?[k.workspaceId,k.teacherId,k.role,k.restricted,k.financeRead,k.financeWrite].join(':'):'signed-out';
}
const rows=<T,>(d:TeacherSnapshot['data'],key:string):T[]|undefined=>Array.isArray(d[key])?d[key] as T[]:undefined;
const tabValue=(value:unknown):ClassDetailTab=>classTabs.find(([id])=>id===value)?.[0]??'summary';
const array=<T,>(value:unknown):T[]=>{
 if(!Array.isArray(value)||!value.every(x=>typeof x==='object'&&x!==null))throw Error('Сервер вернул несовместимый список.');
 return value as T[];
};
const controls=new WeakMap<TeacherCabinetController,ReturnType<typeof controllerPorts>>();
function ensureActive(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Aborted','AbortError');}
function affected(path:string){
 const key=path.split('/')[0];
 if(key==='class-materials')return ['classMaterialLinks','materials'];
 if(key==='topic-materials')return ['topicMaterialLinks'];
 if(key==='topic-tasks')return ['topicTaskLinks'];
 if(key==='class-topics')return ['classTopics'];
 if(key==='homework')return ['nativeAssignments'];
 if(key==='schedule-rules')return path.endsWith('period-preview')?[]:path.endsWith('period-plan')?['lessons','lessonTopicSets']:['scheduleRules'];
 if(['students','classes','groups'].includes(key)&&!path.includes('/invitation'))return [key];
 return [];
}
function controllerPorts(controller:TeacherCabinetController){
 async function cachedRows<T>(key:string,signal?:AbortSignal){
  ensureActive(signal);await controller.featureRead(key);ensureActive(signal);return array<T>(controller.getSnapshot().data[key]);
 }
 function invalidate(path:string){
  const keys=affected(path);
  if(keys.length)controller.invalidate(keys);
 }
 const transport:ClassDetailTransport={
   homeworkAttachments:controller.homeworkAttachments,
   read:(path,signal)=>controller.authorizedRequest(path,{signal}),
   mutation:async<T,>(kind:string,path:string,build:()=>object)=>{
     const data=await controller.authorizedMutation<T>(kind,path,build);
     invalidate(path);return data;
   },
   api:async<T,>(path:string,request:{method:'POST'|'PATCH';body:object})=>{
     const data=await controller.authorizedRequest<T>(path,request);
     invalidate(path.replace(/^teacher\//,''));return data;
   },
   postEmpty:async path=>{await controller.authorizedRequest(path,{method:'POST'});},
 };
 const detailReads:ClassDetailReads={
  listScheduleRules:signal=>cachedRows<TeacherScheduleRuleView>('scheduleRules',signal),
  listMaterials:signal=>cachedRows<TeacherMaterialView>('materials',signal),
  listClassMaterials:signal=>cachedRows<TeacherClassMaterialView>('classMaterialLinks',signal),
  listClassTopics:signal=>cachedRows<TeacherClassTopicView>('classTopics',signal),
  listTopicMaterials:signal=>cachedRows<TeacherTopicMaterialView>('topicMaterialLinks',signal),
  listTopicTasks:signal=>cachedRows<TeacherTopicTaskView>('topicTaskLinks',signal),
  listNativeTasks:signal=>cachedRows<NativeTaskView>('nativeTasks',signal),
  listClassHomework:(id,signal)=>cachedRows<NativeAssignmentView>('classHomework:'+id,signal),
  listGroupHomework:(id,signal)=>cachedRows<NativeAssignmentView>('groupHomework:'+id,signal),
  listClassAnnouncements:(kind,id,signal)=>controller.typedReads().listClassAnnouncements(kind,id,signal),
 };
 const detailWrites:ClassDetailWrites={
  updateScheduleRule:async(id,body,signal)=>{
    const data=await controller.typedWrites().updateScheduleRule(id,body,signal);invalidate('schedule-rules');return data;
  },
  disableScheduleRule:async(id,body,signal)=>{
    const data=await controller.typedWrites().disableScheduleRule(id,body,signal);invalidate('schedule-rules');return data;
  },
  previewSchedulePeriod:(body,signal)=>controller.typedWrites().previewSchedulePeriod(body,signal),
  saveSchedulePeriod:async(body,signal)=>{
    const data=await controller.typedWrites().saveSchedulePeriod(body,signal);invalidate('schedule-rules/period-plan');return data;
  },
 };
 const appearance:AppearanceAdapter={load:async(id,signal)=>{
  const s=controller.getSnapshot();if(s.scope?.teacherId!==id||s.phase!=='ready')throw Error('Оформление недоступно.');
  const value=await controller.authorizedRequest('profile/appearance',{signal});
  if(controller.getSnapshot().scope?.teacherId!==id)throw Error('Сессия изменилась.');
  return value;
 }};
 async function readClassStatisticsHomework(force:boolean){
  // Both are existing operational reads. Restricted sessions are filtered server-side.
  const results=await Promise.allSettled(['assignments','nativeAssignments'].map(key=>controller.featureRead(key,force)));
  if(results.some(result=>result.status==='rejected'))throw Error('Данные ДЗ недоступны.');
 }
 return {transport,detailReads,detailWrites,appearance,readClassStatisticsHomework,commands:createClassCommands(transport)};
}
function ports(controller:TeacherCabinetController){
 let value=controls.get(controller);
 if(!value){value=controllerPorts(controller);controls.set(controller,value);}
 return value;
}
function afterNavigation(fn:()=>unknown,error?:(reason:unknown)=>void){
 void Promise.resolve().then(fn).catch(reason=>error?.(reason));
}
function makeNavigation(s:TeacherSnapshot,c:DimensionController,options:DimensionOptions){
 const ready=(id:string)=>Boolean(s.navigation.some(item=>item.id===id&&!item.disabled));
 const homework=(intent:HomeworkIntent)=>{
  const selected=intent.kind==='open'?{...intent,memberId:intent.key}:intent;
  return options.openHomework?options.openHomework(selected,c):c.openHomework(selected);
 };
 const match=options.hasHomework?(id:string,member:string)=>options.hasHomework!(id,member,c):c.canOpenClassHomework;
 const go=(fn:()=>unknown)=>afterNavigation(fn,options.onNavigationError);
 const host:ClassHostNavigation={
  listClasses:()=>go(()=>c.navigate('overview')),
  classPage:target=>go(()=>c.showFeature({kind:'class',target},'overview')),
  replaceClassTab:target=>go(()=>c.showFeature({kind:'class',target},'overview')),
  lesson:action=>go(()=>{
   const selected=c.getSnapshot(),lesson=rows<TeacherLessonView>(selected.data,'lessons')?.find(x=>x.id===action.id);
   const from=action.classOrigin?{route:'overview' as const,feature:{kind:'class' as const,target:action.classOrigin},studentCard:null}:undefined;
   const day=lesson?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(lesson.lessonAt)):undefined;
   return c.openLesson(action.id,day,from);
  }),
  pupil:action=>go(()=>action.classOrigin?c.openStudentFromClass(action.membershipId,action.classOrigin,action.tab??'attendance'):
    c.studentAction({kind:'card',membershipId:action.membershipId,...(action.tab?{tab:action.tab}:{})})),
  calendar:seed=>go(()=>seed.classId?c.scheduleClass(seed):seed.memberIds?.length===1?c.scheduleLegacyPupil(seed.memberIds[0],seed):c.homeAction({kind:'add-lesson',day:seed.day})),
  calendarSeed:()=>calendarDefaultPlanSeed(c.getSnapshot().today),
  homework:ready('homework')?intent=>go(()=>homework(intent)):undefined,
  hasHomeworkAssignment:match,
  invoices:ready('invoices')?({membershipId})=>go(()=>membershipId?c.studentAction({kind:'invoices',membershipId}):c.navigate('invoices')):undefined,
  openClassBoard:ready('boards')&&options.openClassBoard?(id,kind,label)=>go(()=>options.openClassBoard!(id,kind,label)):undefined,
  downloadProtected:c.download,
  pupilReport:ready('report')?id=>go(()=>c.studentAction({kind:'report',membershipId:id})):undefined,
 };
 return createClassPageNavigation(host);
}
function getClasses(s:TeacherSnapshot):ClassesData{
 const d=s.data;
 return {classes:rows<TeacherClassView>(d,'classes')??[],groups:rows<TeacherGroupClassView>(d,'groups')??[],
  students:rows<TeacherStudentView>(d,'students')??[],programs:rows<ProgramLookup>(d,'programs')??[],
  lessons:rows<TeacherLessonView>(d,'lessons')??[]};
}
function cachedDetails(s:TeacherSnapshot,target:{classId:string;classKind:'group'|'individual'}):ClassDetailData {
 const d=s.data, homework=rows<NativeAssignmentView>(d,(target.classKind==='group'?'groupHomework:':'classHomework:')+target.classId);
 return {rules:rows<TeacherScheduleRuleView>(d,'scheduleRules'),materials:rows<TeacherMaterialView>(d,'materials'),
  attachments:rows<TeacherClassMaterialView>(d,'classMaterialLinks'),topics:rows<TeacherClassTopicView>(d,'classTopics'),
  topicMaterials:rows<TeacherTopicMaterialView>(d,'topicMaterialLinks'),topicTasks:rows<TeacherTopicTaskView>(d,'topicTaskLinks'),
  templates:rows<NativeTaskView>(d,'nativeTasks'),
  homework:homework?{key:target.classKind+':'+target.classId,rows:homework}:undefined};
}
function useCanonicalGuard(c:TeacherCabinetController){
 const busy=useRef(false),dirty=useRef(false);
 useEffect(()=>{
  return c.registerLeaveGuard(()=>!busy.current&&(!dirty.current||window.confirm('Выйти без сохранения изменений класса?')));
 },[c]);
 return {onBusyChange:(value:boolean)=>{busy.current=value;},onDirtyChange:(value:boolean)=>{dirty.current=value;}};
}
function ClassCreation({s,c,data,preselect,onSaved}:{s:TeacherSnapshot;c:TeacherCabinetController;data:ClassesData;preselect?:string;onSaved:(r:SavedClass)=>void}){
 const [kind,setKind]=useState<'individual'|'group'|null>(preselect?'individual':null);
 const close=()=>void c.navigate('overview').catch(()=>{});
 if(s.status!=='ready')return s.status==='loading'?<p role="status" data-tas-read-state="loading">Загружаем данные класса…</p>:<p role="alert" data-tas-read-state="error">Данные класса недоступны. <button type="button" onClick={()=>void c.refresh(true)}>Повторить</button></p>;
 return kind?<ClassForm kind={kind} data={data} commands={ports(c).commands} initialMembershipId={preselect}
   onClose={close} onStudentCreated={()=>void c.featureRead('students',true).catch(()=>{})} onSaved={onSaved}/>
  :<Sheet title="Создать класс" onClose={close}><div className="tas-class-choice">
    <button type="button" onClick={()=>setKind('individual')}>Индивидуальный</button>
    <button type="button" onClick={()=>setKind('group')}>Групповой</button>
  </div></Sheet>;
}
function ClassesPresenter({s,c,options}:{s:TeacherSnapshot;c:DimensionController;options:DimensionOptions}){
 const guard=useCanonicalGuard(c);
 if(!s.scope)return null;
 const access=s.scope, optimisticOwner=!access.restricted;
 const data=getClasses(s), current=ports(c), navigation=makeNavigation(s,c,options), key=scopeKey(s);
 const refresh=async(keys:readonly string[])=>{
  const direct=keys.filter(k=>k!=='libraryCatalog');
  if(direct.length)await Promise.all(direct.map(k=>c.featureRead(k,true)));
  else await c.refresh(true);
 };
 if(s.feature?.kind==='create-class'||s.feature?.kind==='create-class-for-student'){
  if(!optimisticOwner)return <p role="status">Создание класса недоступно.</p>;
  const preselect=s.feature.kind==='create-class-for-student'?s.feature.membershipId:undefined;
  return <ClassCreation s={s} c={c} data={data} preselect={preselect} onSaved={r=>afterNavigation(async()=>{
   await refresh(['members' in r?'groups':'classes']);await c.navigate('overview');
  },options.onNavigationError)}/>;
 }
 if(s.feature?.kind==='class'&&!s.feature.target.legacy){
  const target=s.feature.target;
  const policy={manage:optimisticOwner,invite:optimisticOwner,board:Boolean(navigation.detail.board),planning:true,
   curriculum:true,materials:true,homework:true,finance:access.financeRead,announcements:true,representatives:access.role==='owner'&&!access.restricted};
  return <TeacherClassDetail scopeKey={key} target={{id:target.classId,kind:target.classKind}} data={data} cached={cachedDetails(s,target)}
   policy={policy} reads={current.detailReads} writes={current.detailWrites} transport={current.transport} commands={current.commands}
   status={s.status} navigation={navigation.detail} initialTab={tabValue(target.tab)} onRefresh={refresh} {...guard}/>;
 }
 if(s.feature?.kind==='class'&&s.feature.target.legacy){
   const id=s.feature.target.classId;
   return <LegacyPupil key={key+':'+id} s={s} c={c} id={id}/>;
 }
 const openLegacy=optimisticOwner?(id:string)=>{if(isId(id))afterNavigation(()=>c.studentAction({kind:'class',target:{
  classId:id,classKind:'individual',isArchived:false,legacy:true,tab:'summary',
 },membershipId:id}),options.onNavigationError);}:undefined;
 return <TeacherClassesRoute scopeKey={key} data={data} status={s.status} policy={{
    includeLegacy:optimisticOwner,create:optimisticOwner,invite:optimisticOwner,manage:optimisticOwner,board:Boolean(navigation.catalog.board),
 }} commands={current.commands} navigation={{...navigation.catalog,legacyPupil:openLegacy}} statistics={{
   today:s.today,assignments:rows<TeacherHomeworkAssignmentView>(s.data,'assignments'),
   nativeAssignments:rows<NativeAssignmentView>(s.data,'nativeAssignments'),readHomework:current.readClassStatisticsHomework,
   openLegacy,
 }} onRefresh={()=>c.refresh(true)} onRetry={()=>void c.refresh(true)}/>;
}
export function dimensionFeatures(options:DimensionOptions=noOptions):{overview:TeacherRoutePresenter;results:TeacherRoutePresenter}{
 return {
  overview:(s,c)=><ClassesPresenter key={scopeKey(s)} s={s} c={c} options={options}/>,
  results:(s,c)=>{
    if(!s.scope)return null;
    const restricted=s.scope.restricted;
    return <TeacherResultsRoute scopeKey={scopeKey(s)} data={getClasses(s)} status={s.status} readClient={c.typedReads()}
      policy={{workspaceJournal:!restricted,practice:!restricted}}
      navigation={makeNavigation(s,c,options).results} onRetryRoster={()=>void c.refresh(true)}/>;
  },
 };
}
export function renderDimensionAppearance(s:TeacherSnapshot) {return s.scope&&s.phase==='ready'?<AppearanceControl/>:null;}
function DimensionAppearanceBoundary({content,s,c}:{content:ReactNode;s:TeacherSnapshot;c:TeacherCabinetController}){
 const teacher=s.phase==='ready'?s.scope?.teacherId??null:null;
 const [legacyBoard,setLegacyBoard]=useState(false);
 useEffect(()=>{
   // The existing board engine appends/removes one native dialog directly
   // under body. Observe this ownership boundary only, not the route DOM.
   const modes=['Доска класса','Доска','Пространство занятия'];
   const scan=()=>setLegacyBoard(Array.from(document.body.children).some(node=>node instanceof HTMLDialogElement&&node.open&&modes.includes(node.getAttribute('aria-label')??'')));
   const observer=new MutationObserver(scan);
   observer.observe(document.body,{childList:true});
   scan();
   return()=>observer.disconnect();
 },[]);
 return <AppearanceProvider accountId={teacher} adapter={ports(c).appearance} mirrorPortalTheme
  backgroundActive={!legacyBoard&&s.routeId!=='formula17'&&s.feature?.kind!=='lesson'}>{content}</AppearanceProvider>;
}
export function wrapDimensionAppearance(content:ReactNode,s:TeacherSnapshot,c:TeacherCabinetController){
 return <DimensionAppearanceBoundary content={content} s={s} c={c}/>;
}
