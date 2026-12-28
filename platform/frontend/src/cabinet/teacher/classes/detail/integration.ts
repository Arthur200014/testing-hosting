import type {NativeAssignmentView} from '../../../../../../contracts/teacher-read.generated';
import type {ClassKind,ClassNavigation,ClassTarget} from '../types.js';
import type {ClassDetailTab,DetailNavigation} from './contract.js';
import {classTabs,isId} from './contract.js';

export type ClassPageIntent=Readonly<{
  classId:string;classKind:ClassKind;isArchived:boolean;tab:ClassDetailTab;
}>;
type CalendarIntent=Readonly<{day:string;minute:number;classId?:string;classKind?:ClassKind;memberIds?:readonly string[];repeatWeekly?:boolean}>;
type HomeworkIntent=Readonly<{
  kind:'compose';key:string;recipientKind:ClassKind;recipientId:string;templateId?:string;
}>|Readonly<{kind:'open';key:string;memberId:string;structured?:boolean;readonly?:boolean}>;
type PupilIntent=Readonly<{kind:'card';membershipId:string;tab?:'tasks'|'results'|'profile';classOrigin?:ClassPageIntent}>;
type LessonIntent=Readonly<{kind:'lesson';id:string;classOrigin?:ClassPageIntent}>;
export type ClassHostNavigation=Readonly<{
  // Commands below must bind to the existing, authenticated domain controllers.
  // Readiness and role permission are established by those controllers, never by URL/query state.
  listClasses:()=>void;
  backLabel?:string;
  classPage?:(intent:ClassPageIntent)=>void;
  classStatistics?:()=>void;
  pupil?:(action:PupilIntent)=>void;
  lesson?:(action:LessonIntent)=>void;
  calendar?:(seed:CalendarIntent)=>void;
  calendarSeed?:()=>{day:string;minute:number};
  homework?:(intent:HomeworkIntent)=>void;
  // Global homework intentionally caps its feed; never hand it an old scoped ID it does not contain.
  hasHomeworkAssignment?:(id:string,membershipId:string)=>boolean;
  invoices?:(scope:{membershipId?:string;classId?:string;classKind?:ClassKind})=>void;
  contextRoute?:(route:'practice'|'studio'|'library'|'results',target:ClassPageIntent)=>void;
  openClassBoard?:(id:string,kind:ClassKind,returnLabel:string)=>void;
  downloadProtected?:DetailNavigation['download'];
  renderScopedHomework?:DetailNavigation['renderScopedHomework'];
  lessonTopic?:DetailNavigation['bindTopicLesson'];
  replaceClassTab?:(intent:ClassPageIntent)=>void;
  pupilReport?:(membershipId:string)=>void;
  mockTasks?:(membershipId:string,mockId:string,mockDate:string)=>void;
}>;
const validKind=(value:unknown):value is ClassKind=>value==='individual'||value==='group';
const validDay=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const tabValue=(tab:unknown):ClassDetailTab=>classTabs.find(([name])=>name===tab)?.[0]??'summary';
const validTarget=(x:ClassTarget):boolean=>isId(x.id)&&validKind(x.kind);
function intent(target:ClassTarget,tab?:string):ClassPageIntent {
  if(!validTarget(target))throw new Error('Класс недоступен.');
  return {classId:target.id,classKind:target.kind,isArchived:target.archived,tab:tabValue(tab)};
}
/** Reuse the observed route contracts; this does not create an alternate entry, history or auth. */
export function createClassPageNavigation(host:ClassHostNavigation):{
 catalog:ClassNavigation;
 detail:DetailNavigation;
 results:{pupilResults?:(membershipId:string)=>void;pupilReport?:(membershipId:string)=>void;
   mockTasks?:(membershipId:string,mockId:string,mockDate:string)=>void;homework?:(assignment:{id:string;source:'native'|'imported';membershipId:string;structured?:boolean})=>void;
   canOpenHomework?:(assignment:{id:string;source:'native'|'imported';membershipId:string;structured?:boolean})=>boolean};
}{
 const toPupil:ClassNavigation['student']=host.pupil?(membershipId,origin)=>{
   if(!isId(membershipId)||origin&&!validTarget(origin))return;
   host.pupil?.({kind:'card',membershipId,...(origin?{classOrigin:intent(origin,'summary')}:{})});
 }:undefined;
 const toLesson:ClassNavigation['lesson']=host.lesson?(id,origin)=>{
   if(!isId(id)||origin&&!validTarget(origin))return;
   host.lesson?.({kind:'lesson',id,...(origin?{classOrigin:intent(origin,'summary')}:{})});
 }:undefined;
 const schedule:ClassNavigation['schedule']=host.calendar&&host.calendarSeed?value=>{
   const seed=host.calendarSeed!();
   if(!validDay(seed.day)||!Number.isInteger(seed.minute)||seed.minute<0||seed.minute>=1440)return;
   if(value.classId&&(!isId(value.classId)||!validKind(value.classKind)))return;
   host.calendar?.({...seed,...(value.repeatWeekly===undefined?{}:{repeatWeekly:value.repeatWeekly}),...(value.classId?{classId:value.classId,classKind:value.classKind}:value.memberIds?.length===1&&isId(value.memberIds[0])?{memberIds:[value.memberIds[0]]}:{})});
 }:undefined;
 const board:ClassNavigation['board']=host.openClassBoard?target=>{
   if(validTarget(target)&&!target.archived)host.openClassBoard?.(target.id,target.kind,'Назад к классу');
 }:undefined;
 function openHomework(id:string,membershipId:string,structured=false,readonly=false){
   if(isId(id)&&isId(membershipId)&&(structured||host.hasHomeworkAssignment?.(id,membershipId)))
      host.homework?.({kind:'open',key:id,memberId:membershipId,...(structured?{structured:true,readonly}:{})});
 }
 return {
   catalog:{classDetail:host.classPage?(target,tab)=>host.classPage?.(intent(target,tab)):undefined,
     stats:host.classStatistics,student:toPupil,lesson:toLesson,schedule,board},
   detail:{back:host.listClasses,backLabel:host.backLabel,student:toPupil,lesson:toLesson,schedule,board,
     studentProfile:host.pupil?(membershipId,target)=>{
       if(isId(membershipId)&&validTarget(target))host.pupil?.({kind:'card',membershipId,tab:'profile',classOrigin:intent(target,'summary')});
     }:undefined,
     studentLearning:host.pupil?(membershipId,target,tab,originTab)=>{
       if(isId(membershipId)&&validTarget(target))host.pupil?.({kind:'card',membershipId,tab,classOrigin:intent(target,originTab)});
     }:undefined,
     tabChanged:host.replaceClassTab?(target,tab)=>host.replaceClassTab?.(intent(target,tab)):undefined,
     assign:host.homework?(target,templateId)=>{
       if(!validTarget(target)||target.archived||templateId&&!isId(templateId))return;
       host.homework?.({kind:'compose',key:crypto.randomUUID(),recipientKind:target.kind,recipientId:target.id,...(templateId?{templateId}:{})});
     }:undefined,
     openHomework:host.homework&&host.hasHomeworkAssignment?(target,row:NativeAssignmentView)=>{
       if(!validTarget(target)||(target.kind==='group'?row.groupClassId!==target.id:row.individualClassId!==target.id))return;
       openHomework(row.id,row.membershipId,(row as NativeAssignmentView&{structured?:boolean}).structured===true,target.archived);
     }:undefined,
     canOpenHomework:host.hasHomeworkAssignment?row=>(row as NativeAssignmentView&{structured?:boolean}).structured===true||host.hasHomeworkAssignment!(row.id,row.membershipId):undefined,
     download:host.downloadProtected,
     bindTopicLesson:host.lessonTopic,
     renderScopedHomework:host.renderScopedHomework,
     invoices:host.invoices?(membershipId,target)=>{if((!membershipId||isId(membershipId))&&(!target||validTarget(target)))host.invoices?.({...membershipId?{membershipId}:{},...target?{classId:target.id,classKind:target.kind}:{}});}:undefined,
     contextRoute:host.contextRoute?(route,target)=>{if(validTarget(target)&&!target.archived)host.contextRoute?.(route,intent(target));}:undefined,
   },
   results:{
     pupilResults:host.pupil?membershipId=>{if(isId(membershipId))host.pupil?.({kind:'card',membershipId,tab:'results'});}:undefined,
     pupilReport:host.pupilReport?membershipId=>{if(isId(membershipId))host.pupilReport?.(membershipId);}:undefined,
     mockTasks:host.mockTasks?(membershipId,mockId,mockDate)=>{
       if(isId(membershipId)&&mockId&&mockId.length<=200&&validDay(mockDate))host.mockTasks?.(membershipId,mockId,mockDate);
     }:undefined,
     canOpenHomework:host.hasHomeworkAssignment?assignment=>assignment.source==='native'&&(assignment.structured===true||host.hasHomeworkAssignment!(assignment.id,assignment.membershipId)):undefined,
     homework:host.homework&&host.hasHomeworkAssignment?assignment=>{
       if(assignment.source==='native')openHomework(assignment.id,assignment.membershipId,assignment.structured===true);
     }:undefined,
   },
 };
}
