// Read-model projection for the existing native homework lists. No notification
// delivery, polling, acknowledgement, storage or new permissions are implied.
// @ts-expect-error The same presentation-only deadline contract is used by existing routes.
import {nativeHomeworkDeadlineStatus} from '../../../../../homework-deadline.mjs';

const hour=3_600_000, day=24*hour, recentGrade=7*day;
export type AttentionRole='teacher'|'student';
export type NativeHomeworkAttentionInput=Readonly<{
 id:string;title:string;assignedAt?:string|null;deadlineAt?:string|null;submittedAt?:string|null;gradedAt?:string|null;
 scorePercent?:number|null;studentName?:string|null;
}>;
export type HomeworkAttentionKind='assigned'|'due-soon'|'overdue'|'review'|'result-unavailable'|'graded';
export type HomeworkAttentionItem=Readonly<{
 id:string;title:string;studentName:string|null;kind:HomeworkAttentionKind;label:string;
 eventAt:string|null;assignedRecently:boolean;scorePercent:number|null;history:boolean;
}>;
export type HomeworkAttention=Readonly<{items:readonly HomeworkAttentionItem[];total:number}>;
const labels:Record<HomeworkAttentionKind,string>={
 assigned:'Назначено за последние сутки','due-soon':'Срок сдачи в течение суток',overdue:'Просрочено',
 review:'На проверку','result-unavailable':'Сдано · итог пока недоступен',graded:'Результат доступен',
};
function epoch(value:unknown):number|null{
 if(typeof value!=='string'||!value.trim())return null;
 const n=Date.parse(value);return Number.isFinite(n)?n:null;
}
function score(value:unknown):number|null{
 return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100?value:null;
}
const priorities:Record<AttentionRole,Record<HomeworkAttentionKind,number>>={
 student:{overdue:0,'due-soon':1,assigned:2,graded:3,'result-unavailable':4,review:5},
 teacher:{review:0,overdue:1,'due-soon':2,assigned:3,graded:4,'result-unavailable':5},
};
export function projectNativeHomeworkAttention(
 role:AttentionRole,rows:readonly NativeHomeworkAttentionInput[],asOf:number,limit=4
):HomeworkAttention{
 if(!Number.isFinite(asOf)||!Number.isSafeInteger(limit)||limit<1||limit>100)return {items:[],total:0};
 // IDs come from an already authorized list, never a global feed. Conflicting
 // duplicates are omitted rather than generating two apparent notifications.
 const counts=new Map<string,number>();
 for(const row of rows)if(typeof row?.id==='string'&&row.id.trim())counts.set(row.id,(counts.get(row.id)??0)+1);
 const items:HomeworkAttentionItem[]=[];
 for(const row of rows){
  if(typeof row?.id!=='string'||counts.get(row.id)!==1||typeof row.title!=='string'||!row.title.trim())continue;
  const assigned=epoch(row.assignedAt),due=epoch(row.deadlineAt),submitted=epoch(row.submittedAt),graded=epoch(row.gradedAt),percent=score(row.scorePercent);
  const assignedRecently=assigned!==null&&assigned<=asOf&&asOf-assigned<day;
  // Do not turn malformed nonempty server timestamps into an unfinished task.
  if(row.submittedAt&&submitted===null)continue;
  let kind:HomeworkAttentionKind,eventAt:string|null;
  if(submitted!==null){
   if(submitted>asOf)continue;
   if(percent!==null||graded!==null){
    const occurrence=graded??submitted;
    if(occurrence>asOf||asOf-occurrence>=recentGrade)continue;
    kind='graded';eventAt=graded!==null?row.gradedAt??null:row.submittedAt??null;
   }else{
    // A student's reveal policy may hide a completed grade. Only a teacher
    // receives the authoritative pending-check state; a hidden grade is not
    // an assertion that the teacher has not reviewed it.
    kind=role==='teacher'?'review':'result-unavailable';eventAt=row.submittedAt??null;
   }
  }else{
   if(nativeHomeworkDeadlineStatus(row,asOf).key==='overdue'){
    kind='overdue';eventAt=row.deadlineAt??null;
   }else if(due!==null&&due>=asOf&&due-asOf<=day){
    kind='due-soon';eventAt=row.deadlineAt??null;
   }else if(assignedRecently){
    kind='assigned';eventAt=row.assignedAt??null;
   }else continue;
  }
  items.push({id:row.id,title:row.title,studentName:role==='teacher'&&typeof row.studentName==='string'&&row.studentName.trim()?row.studentName:null,
   kind,label:labels[kind],eventAt,assignedRecently:submitted===null&&assignedRecently,scorePercent:kind==='graded'?percent:null,history:submitted!==null});
 }
 items.sort((a,b)=>{
  const priority=priorities[role][a.kind]-priorities[role][b.kind];if(priority)return priority;
  const left=epoch(a.eventAt)??0,right=epoch(b.eventAt)??0;
  // Deadlines and waiting reviews are oldest/soonest first; recent assignment
  // and result availability are newest first.
  return (a.kind==='assigned'||a.kind==='graded'?right-left:left-right)||a.id.localeCompare(b.id,'en');
 });
 return {items:items.slice(0,limit),total:items.length};
}
