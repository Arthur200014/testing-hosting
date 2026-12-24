import type { DashboardStudentName, DashboardDebts, TeacherLessonView, NativeAssignmentView } from '../../../../contracts/teacher-read.generated';
// @ts-expect-error Shared legacy module has no declaration; deliberately reuse its read cache.
import {loadTeacherKey, homeDebtKey, pruneCalendarReads, pruneHomeDebts, invalidateTeacherData, invalidateTeacherKeys} from '../../../../teacher-data.mjs';
// @ts-expect-error Shared calendar projection (Moscow day).
import {calendarDay, shiftCalendarDay, homeLessonReadKey} from '../../../../teacher-calendar.mjs';
// @ts-expect-error Shared lesson agenda projection.
import {homeAgendaModel} from '../../../../teacher-home.mjs';
// @ts-expect-error Shared homework grouping logic.
import {homeworkCards} from '../../../../teacher-homework.mjs';
// @ts-expect-error Shared deadline semantics.
import {nativeHomeworkDeadlineStatus} from '../../../../homework-deadline.mjs';

export type TeacherHomeAction =
 | {kind:'calendar'|'add-lesson'; day:string}
 | {kind:'lesson'; id:string; day:string}
 | {kind:'homework'|'add-homework'|'add-material'|'students'|'invoices'|'overdue'}
 | {kind:'review'; key:string; assignmentId:string};

type ReadStatus='loading'|'ready'|'error';
export type HomeSection<T>={status:ReadStatus; value:T|null};
export type HomeLesson={id:string; day:string; name:string; time:string; completed:boolean; participantCount:number; startsAt:number; durationMinutes:number};
export type HomeAssignment={key:string; id:string; title:string; name:string; deadline:string|null; submitted:string|null; scorePercent:number|null; overdue:boolean};
export type TeacherHomeSnapshot={
 day:string; today:string; now:number; onboarding:HomeSection<boolean>; lessons:HomeSection<HomeLesson[]>; homework:HomeSection<{review:HomeAssignment[]; pending:HomeAssignment[]; all:HomeAssignment[]}>; debts:HomeSection<DashboardDebts>|null;
};
export type TeacherHomeReader={
 getSnapshot:()=>TeacherHomeSnapshot; subscribe:(fn:()=>void)=>()=>void;
 start:()=>void; refresh:()=>Promise<void>; moveDay:(delta:number)=>void; setToday:()=>void;
 invalidate:(keys:string[])=>void; dispose:()=>void;
};
type ReaderOptions={scopeId:string; restricted:boolean; financeRead:boolean; request:(resourcePath:string)=>Promise<unknown>; now?:()=>Date};
type Cache={generation:number; data:Record<string,unknown>; loadedAt:Record<string,number>; inflight:Record<string,Promise<void>>; keyVersions:Record<string,number>; loadErrors:Record<string,unknown>; restrictedPilot:boolean};
type AssignmentCard={key:string;rows:NativeAssignmentView[]};

export function createTeacherHomeReader(options:ReaderOptions):TeacherHomeReader {
 if(!options.scopeId)throw new Error('Authenticated teacher scope is required');
 const now=options.now??(()=>new Date());
 let day:string=calendarDay(now()), disposed=false, started=false;
 const cache:Cache={generation:0,data:{},loadedAt:{},inflight:{},keyVersions:{},loadErrors:{},restrictedPilot:options.restricted};
 const listeners=new Set<()=>void>();
 let timer:ReturnType<typeof setInterval>|null=null;
 const finance=options.financeRead;
 const keys=()=>['homeStudents',homeLessonReadKey(day),'nativeAssignments',...(finance?[homeDebtKey(day)]:[])];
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
   const model=homeAgendaModel({lessons:all},name,new Date(day+'T12:00:00+03:00')) as {rows:{id:string;time:string}[]};
   return model.rows.map(r=>{
    const row=byId.get(r.id)!;
    const people=row.participants.map(p=>name(p.membershipId));
    return {id:row.id,day,name:people.join(' · ')||(row.groupClassId?'Групповое занятие':'Занятие'),time:r.time,completed:Boolean(row.completedAt),participantCount:people.length,startsAt:Date.parse(row.lessonAt),durationMinutes:row.participants.reduce((max,p)=>Math.max(max,p.durationMinutes),0)};
   });
  });
  const homework=section(['nativeAssignments','homeStudents'],()=>{
   const cards=homeworkCards({nativeAssignments:cache.data.nativeAssignments},now().getTime()) as AssignmentCard[];
   const review:HomeAssignment[]=[],pending:HomeAssignment[]=[],submitted:HomeAssignment[]=[];
   for(const c of cards)for(const r of c.rows){
    const value={key:c.key,id:r.id,title:r.title,name:name(r.membershipId),deadline:r.deadlineAt??null,submitted:r.submittedAt??null,scorePercent:r.scorePercent??null,overdue:nativeHomeworkDeadlineStatus(r,now().getTime()).key==='overdue'};
    if(r.submittedAt){submitted.push(value);if(r.scorePercent==null)review.push(value);}
    else pending.push(value);
   }
   review.sort((a,b)=>Date.parse(a.submitted!) - Date.parse(b.submitted!));
   pending.sort((a,b)=>Number(b.overdue)-Number(a.overdue)||(Date.parse(a.deadline??'')||Infinity)-(Date.parse(b.deadline??'')||Infinity));
   submitted.sort((a,b)=>Date.parse(b.submitted!)-Date.parse(a.submitted!));
   return {review,pending,all:[...pending,...submitted]};
  });
  return {day,today:calendarDay(now()),now:now().getTime(),onboarding:section(['homeStudents'],()=>!options.restricted&&students.length===0),lessons,homework,debts:finance?section([homeDebtKey(day)],()=>cache.data[homeDebtKey(day)] as DashboardDebts):null};
 };
 let snapshot=project();
 const emit=()=>{if(disposed)return;snapshot=project();listeners.forEach(f=>f());};
 const request=async(path:string)=>{
  const data=await options.request(path);
  if(path==='homework/native/assignments'&&(!Array.isArray(data)||data.some(r=>!r||typeof r.id!=='string'||typeof r.membershipId!=='string'||typeof r.title!=='string')))
   throw new Error('Invalid assignment response');
  return data;
 };
 const read=async(force:boolean)=>{
  if(disposed)return;
  const jobs=keys().map(key=>loadTeacherKey(cache,key,request,emit,force,()=>now().getTime()) as Promise<void>);
  emit();
  await Promise.allSettled(jobs);
  emit();
 };
 const changeDay=(next:string)=>{
  if(disposed||day===next)return;
  day=next;
  pruneCalendarReads(cache,[homeLessonReadKey(day)]);
  pruneHomeDebts(cache,finance?homeDebtKey(day):'');
  void read(false);
 };
 return {
  getSnapshot:()=>snapshot,
  subscribe(fn){if(disposed)return ()=>{};listeners.add(fn);if(!timer)timer=setInterval(emit,30000);return ()=>{listeners.delete(fn);if(!listeners.size&&timer){clearInterval(timer);timer=null;}};},
  start(){if(!started&&!disposed){started=true;void read(false);}},
  refresh:()=>read(true),
  moveDay:delta=>changeDay(shiftCalendarDay(day,delta)),
  setToday:()=>changeDay(calendarDay(now())),
  invalidate(affected){if(disposed)return;invalidateTeacherKeys(cache,affected);void read(false);},
  dispose(){if(disposed)return;disposed=true;if(timer){clearInterval(timer);timer=null;}invalidateTeacherData(cache);listeners.clear();snapshot=project();}
 };
}
