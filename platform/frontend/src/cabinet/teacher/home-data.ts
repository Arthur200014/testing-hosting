import {localInstant} from '../shared/local-time';
import type { DashboardStudentName, TeacherClassView, TeacherGroupClassView, TeacherLessonView, NativeAssignmentView, StudentHomeworkPage } from '../../../../contracts/teacher-read.generated';
// @ts-expect-error Shared legacy module has no declaration; deliberately reuse its read cache.
import {loadTeacherKey, pruneCalendarReads, invalidateTeacherData, invalidateTeacherKeys} from '../../../../teacher-data.mjs';
// @ts-expect-error Shared viewer-local calendar projection.
import {calendarDay, shiftCalendarDay, homeLessonReadKey} from '../../../../teacher-calendar.mjs';
// @ts-expect-error Shared lesson agenda projection.
import {homeAgendaModel} from '../../../../teacher-home.mjs';
// @ts-expect-error Shared homework grouping logic.
import {homeworkCards} from '../../../../teacher-homework.mjs';
// @ts-expect-error Shared deadline semantics.
import {nativeHomeworkDeadlineStatus} from '../../../../homework-deadline.mjs';

export type TeacherHomeAction =
 | {kind:'calendar'|'add-lesson'; day:string}
 | {kind:'lesson'|'lesson-homework'; id:string; day:string}
 | {kind:'lesson-class'; id:string; day:string}
 | {kind:'class'; classId:string; classKind:'individual'|'group'; membershipId?:string}
 | {kind:'homework'|'add-homework'|'add-material'|'create-class'|'students'|'invoices'|'overdue'|'subscriptions'}
 | {kind:'review'; key:string; assignmentId:string};

type ReadStatus='loading'|'ready'|'error';
export type HomeSection<T>={status:ReadStatus; value:T|null};
export type HomeLesson={id:string; day:string; name:string; time:string; completed:boolean; participantCount:number; startsAt:number; durationMinutes:number;classId:string|null;classKind:'individual'|'group'|null;classMembershipId?:string};
export type HomePayment={membershipId:string;name:string;remaining:number;classId:string|null;classKind:'individual'|'group'|null};
export type HomePayments={total:number;unknown:number;items:HomePayment[]};
export type HomeAssignment={key:string; id:string; membershipId:string; title:string; name:string; openable:boolean; deadline:string|null; submitted:string|null; scorePercent:number|null; overdue:boolean};
export type TeacherHomeSnapshot={
 day:string; today:string; now:number; onboarding:HomeSection<boolean>; lessons:HomeSection<HomeLesson[]>; homework:HomeSection<{review:HomeAssignment[]; pending:HomeAssignment[]; all:HomeAssignment[]}>; todayHomework:HomeSection<HomeAssignment[]>;payments:HomeSection<HomePayments>|null;
};
export type TeacherHomeReader={
 getSnapshot:()=>TeacherHomeSnapshot; subscribe:(fn:()=>void)=>()=>void;
 start:()=>void; refresh:()=>Promise<void>; moveDay:(delta:number)=>void; setToday:()=>void;
 invalidate:(keys:string[])=>void; dispose:()=>void;
};
type ReaderOptions={scopeId:string; restricted:boolean; financeRead:boolean; request:(resourcePath:string)=>Promise<unknown>; now?:()=>Date};
type Cache={generation:number; data:Record<string,unknown>; loadedAt:Record<string,number>; inflight:Record<string,Promise<void>>; keyVersions:Record<string,number>; loadErrors:Record<string,unknown>; restrictedPilot:boolean};
type AssignmentCard={key:string;rows:NativeAssignmentView[]};
type LegacyClassTarget={classId:string;classKind:'individual'|'group';classMembershipId:string};
const classlessPupil=(lesson:TeacherLessonView)=>!lesson.groupClassId&&!lesson.individualClassId&&lesson.participants.length===1?lesson.participants[0].membershipId:null;
function uniqueClassByPupil(classes:TeacherClassView[],groups:TeacherGroupClassView[]){
 // Historical single-pupil lessons have no class FK. Link only when both
 // authorized rosters loaded and exactly one active class claims the pupil.
 const index=new Map<string,LegacyClassTarget|null>();
 const add=(member:string,classId:string,classKind:LegacyClassTarget['classKind'])=>{
  const existing=index.get(member);
  if(existing===undefined)index.set(member,{classId,classKind,classMembershipId:member});
  else if(existing&&(existing.classId!==classId||existing.classKind!==classKind))index.set(member,null);
 };
 for(const c of classes)if(c.isArchived===false&&c.studentMembershipId)add(c.studentMembershipId,c.id,'individual');
 for(const g of groups)if(g.isArchived===false)for(const m of g.members)if(m.isApproved)add(m.membershipId,g.id,'group');
 return index;
}

export function createTeacherHomeReader(options:ReaderOptions):TeacherHomeReader {
 if(!options.scopeId)throw new Error('Authenticated teacher scope is required');
 const now=options.now??(()=>new Date());
 let currentToday:string=calendarDay(now()),day=currentToday,disposed=false,started=false;
 const cache:Cache={generation:0,data:{},loadedAt:{},inflight:{},keyVersions:{},loadErrors:{},restrictedPilot:options.restricted};
 const listeners=new Set<()=>void>();
 let timer:ReturnType<typeof setInterval>|null=null;
 const finance=options.financeRead;
 const todayKey=()=>homeLessonReadKey(calendarDay(now()));
 const keys=()=>[...new Set(['homeStudents',homeLessonReadKey(day),todayKey(),'nativeAssignments',...(finance?['homeSubscriptionSummary']:[])])];
 const pupilKey=(id:string,page:number)=>'studentHomework:'+id+':tasks:'+page;
 const todayMembers=()=>[...new Set(((cache.data[todayKey()] as TeacherLessonView[]|undefined)??[]).flatMap(l=>l.participants.map(p=>p.membershipId)))];
 const fullFeed=()=>Array.isArray(cache.data.nativeAssignments)&&cache.data.nativeAssignments.length>=300;
 const pupilPages=(id:string)=>{
  const first=cache.data[pupilKey(id,0)] as StudentHomeworkPage|undefined;
  return Array.from({length:Math.max(1,Math.ceil((first?.total??0)/(first?.pageSize??20)))},(_,i)=>pupilKey(id,i));
 };
 const section=<T>(ids:string[], project:()=>T):HomeSection<T>=>{
  if(ids.some(k=>cache.loadErrors[k]))return {status:'error',value:null};
  if(ids.some(k=>cache.data[k]===undefined))return {status:'loading',value:null};
  try{return {status:'ready',value:project()};}catch{return {status:'error',value:null};}
 };
 const project=():TeacherHomeSnapshot=>{
  const students=(cache.data.homeStudents??[]) as DashboardStudentName[];
  const byName=new Map(students.map(s=>[s.membershipId,s.studentName]));
  const name=(id:string)=>byName.get(id)||'Ученик';
  const lessonKey=homeLessonReadKey(day);
  const lessons=section([lessonKey,'homeStudents'],()=>{
   const all=cache.data[lessonKey] as TeacherLessonView[];
   const byId=new Map(all.map(l=>[l.id,l]));
   const fallback=Array.isArray(cache.data.classes)&&Array.isArray(cache.data.groups)&&!cache.loadErrors.classes&&!cache.loadErrors.groups?uniqueClassByPupil(cache.data.classes as TeacherClassView[],cache.data.groups as TeacherGroupClassView[]):null;
   const model=homeAgendaModel({lessons:all},name,new Date(localInstant(day+'T12:00:00'))) as {rows:{id:string;time:string}[]};
   return model.rows.map(r=>{
    const row=byId.get(r.id)!;
    const people=row.participants.map(p=>name(p.membershipId));
    const member=classlessPupil(row),target=member?fallback?.get(member):null;
    return {id:row.id,day,name:people.join(' · ')||(row.groupClassId?'Групповое занятие':'Занятие'),time:r.time,completed:Boolean(row.completedAt),participantCount:people.length,startsAt:Date.parse(row.lessonAt),durationMinutes:row.participants.reduce((max,p)=>Math.max(max,p.durationMinutes),0),classId:row.groupClassId??row.individualClassId??null,classKind:row.groupClassId?'group' as const:row.individualClassId?'individual' as const:null,...target};
   });
  });
  const toAssignment=(r:NativeAssignmentView,key:string,openable=true):HomeAssignment=>({key,id:r.id,membershipId:r.membershipId,title:r.title,name:name(r.membershipId),openable,deadline:r.deadlineAt??null,submitted:r.submittedAt??null,scorePercent:r.scorePercent??null,overdue:nativeHomeworkDeadlineStatus(r,now().getTime()).key==='overdue'});
  const homework=section(['nativeAssignments','homeStudents'],()=>{
   const cards=homeworkCards({nativeAssignments:cache.data.nativeAssignments},now().getTime()) as AssignmentCard[];
   const review:HomeAssignment[]=[],pending:HomeAssignment[]=[],submitted:HomeAssignment[]=[];
   for(const c of cards)for(const r of c.rows){
    const value=toAssignment(r,c.key);
    if(r.submittedAt){submitted.push(value);if(r.scorePercent==null)review.push(value);}
    else pending.push(value);
   }
   review.sort((a,b)=>Date.parse(a.submitted!) - Date.parse(b.submitted!));
   pending.sort((a,b)=>Number(b.overdue)-Number(a.overdue)||(Date.parse(a.deadline??'')||Infinity)-(Date.parse(b.deadline??'')||Infinity));
   submitted.sort((a,b)=>Date.parse(b.submitted!)-Date.parse(a.submitted!));
   return {review,pending,all:[...pending,...submitted]};
  });
  const ids=new Set(todayMembers());
  const todayHomework=section([todayKey(),'homeStudents','nativeAssignments',...(fullFeed()?[...ids].flatMap(pupilPages):[])],()=>{
   if(!homework.value)throw Error('Missing homework');
   const known=homework.value.all.filter(row=>ids.has(row.membershipId));
   if(!fullFeed())return known;
   const byId=new Map(known.map(row=>[row.id,row]));const all:HomeAssignment[]=[];
   for(const member of ids){
    const pages=pupilPages(member).map(k=>cache.data[k] as StudentHomeworkPage);
    const count=pages[0].total, rows=pages.flatMap(p=>p.items);
    if(pages.some(p=>p.total!==count)||rows.length!==count||new Set(rows.map(r=>r.id)).size!==count)throw Error('Changed pupil page total');
    for(const row of rows){const knownRow=byId.get(row.id);all.push(toAssignment(row,knownRow?.key??'native:'+row.id,Boolean(knownRow)));}
   }
   return all.sort((a,b)=>a.name.localeCompare(b.name,'ru')||Number(Boolean(a.submitted))-Number(Boolean(b.submitted))||Number(b.overdue)-Number(a.overdue)||(Date.parse(b.deadline??'')||0)-(Date.parse(a.deadline??'')||0));
  });
  return {day,today:calendarDay(now()),now:now().getTime(),onboarding:section(['homeStudents'],()=>!options.restricted&&students.length===0),lessons,homework,todayHomework,payments:finance?section(['homeSubscriptionSummary'],()=>cache.data.homeSubscriptionSummary as HomePayments):null};
 };
 let snapshot=project();
 const emit=()=>{if(disposed)return;snapshot=project();listeners.forEach(f=>f());};
 const request=async(path:string)=>{
  const data=await options.request(path);
  if(path==='classes'&&(!Array.isArray(data)||data.some(r=>!r||typeof r.id!=='string'||typeof r.isArchived!=='boolean'||(r.studentMembershipId!==null&&typeof r.studentMembershipId!=='string'))))throw Error('Invalid individual classes');
  if(path==='groups'&&(!Array.isArray(data)||data.some(r=>!r||typeof r.id!=='string'||typeof r.isArchived!=='boolean'||!Array.isArray(r.members)||r.members.some((m:unknown)=>!m||typeof (m as {membershipId?:unknown}).membershipId!=='string'||typeof (m as {isApproved?:unknown}).isApproved!=='boolean'))))throw Error('Invalid group classes');
  if(path==='homework/native/assignments'&&(!Array.isArray(data)||data.some(r=>!r||typeof r.id!=='string'||typeof r.membershipId!=='string'||typeof r.title!=='string')))
   throw new Error('Invalid assignment response');
  if(path.startsWith('lessons?')&&(!Array.isArray(data)||data.some(r=>!r||!Array.isArray(r.participants)||r.participants.some((p:unknown)=>!p||typeof (p as {membershipId?:unknown}).membershipId!=='string'))))throw Error('Invalid calendar response');
  const pupil=/^students\/([^/]+)\/homework\?/.exec(path);
  if(pupil){
   const value=data as StudentHomeworkPage;
   const requested=Number(new URLSearchParams(path.split('?')[1]).get('page')??0);
   if(!value||!Array.isArray(value.items)||!Number.isSafeInteger(value.total)||value.total<0||value.pageSize!==20||value.page!==requested||value.items.length>20||value.items.some(r=>!r||typeof r.id!=='string'||r.membershipId!==pupil[1]||typeof r.title!=='string'))throw Error('Invalid pupil homework response');
  }
  if(path==='subscriptions?summary=dashboard'){
   const v=data as HomePayments;
   if(!v||!Number.isSafeInteger(v.total)||v.total<0||!Number.isSafeInteger(v.unknown)||v.unknown<0||!Array.isArray(v.items)||v.items.length!==Math.min(v.total,3)||v.items.some(r=>!r||typeof r.membershipId!=='string'||typeof r.name!=='string'||(r.remaining!==0&&r.remaining!==1)||!((r.classId===null&&r.classKind===null)||(typeof r.classId==='string'&&(r.classKind==='individual'||r.classKind==='group')))))throw Error('Invalid subscription summary');
  }
  return data;
 };
 const read=async(force:boolean)=>{
  if(disposed)return;
  const scopedDay=day,lessonKey=homeLessonReadKey(scopedDay);
  const load=(key:string)=>loadTeacherKey(cache,key,request,emit,force,()=>now().getTime()) as Promise<void>;
  const jobs=keys().map(load);
  emit();
  await Promise.allSettled(jobs);
  const dayLessons=cache.data[lessonKey] as TeacherLessonView[]|undefined;
  const fallbackLoad=!disposed&&scopedDay===day&&dayLessons?.some(row=>classlessPupil(row)&&Number.isFinite(Date.parse(row.lessonAt))&&calendarDay(new Date(row.lessonAt))===scopedDay)?Promise.allSettled(['classes','groups'].map(load)):null;
  if(!disposed&&fullFeed()&&Array.isArray(cache.data[todayKey()])){
   const ids=todayMembers(), prefix=new Set(ids.map(id=>'studentHomework:'+id+':tasks:'));
   const known=[...new Set([...Object.keys(cache.data),...Object.keys(cache.inflight),...Object.keys(cache.loadErrors)])];
   const stale=known.filter(k=>k.startsWith('studentHomework:')&&![...prefix].some(p=>k.startsWith(p)));if(stale.length)invalidateTeacherKeys(cache,stale);
   const scopedDay=todayKey();const load=async(keys:string[])=>{
    for(let i=0;i<keys.length;i+=6){
     if(disposed||scopedDay!==todayKey())return;
     await Promise.allSettled(keys.slice(i,i+6).map(key=>loadTeacherKey(cache,key,request,emit,force,()=>now().getTime())));
    }
   };
   await load(ids.map(id=>pupilKey(id,0)));
   if(!disposed&&scopedDay===todayKey())await load(ids.flatMap(id=>pupilPages(id).slice(1)));
  }
  if(fallbackLoad)await fallbackLoad;
  emit();
 };
 const changeDay=(next:string)=>{
  if(disposed||day===next)return;
  day=next;
  pruneCalendarReads(cache,[homeLessonReadKey(day),todayKey()]);
  void read(false);
 };
 const refreshClock=()=>{const actual=calendarDay(now());if(actual!==currentToday){if(day===currentToday)day=actual;currentToday=actual;pruneCalendarReads(cache,[homeLessonReadKey(day),todayKey()]);void read(false);}else emit();};
 return {
  getSnapshot:()=>snapshot,
  subscribe(fn){if(disposed)return ()=>{};listeners.add(fn);if(calendarDay(now())!==currentToday)refreshClock();if(!timer)timer=setInterval(refreshClock,30000);return ()=>{listeners.delete(fn);if(!listeners.size&&timer){clearInterval(timer);timer=null;}};},
  start(){if(!started&&!disposed){started=true;void read(false);}},
  refresh:()=>read(true),
  moveDay:delta=>changeDay(shiftCalendarDay(day,delta)),
  setToday:()=>changeDay(calendarDay(now())),
  invalidate(affected){if(disposed)return;const pupil=affected.some(k=>['nativeAssignments','students','classes','groups'].includes(k))?[...new Set([...Object.keys(cache.data),...Object.keys(cache.inflight),...Object.keys(cache.loadErrors)])].filter(k=>k.startsWith('studentHomework:')):[];invalidateTeacherKeys(cache,[...affected,...pupil]);void read(false);},
  dispose(){if(disposed)return;disposed=true;if(timer){clearInterval(timer);timer=null;}invalidateTeacherData(cache);listeners.clear();snapshot=project();}
 };
}
