import type {TeacherStudentView,TeacherClassView,TeacherGroupClassView,TeacherLessonView,TeacherScheduleRuleView,NativeTaskView} from '../../../../contracts/teacher-read.generated';
// @ts-expect-error Share the viewer-local calendar projection.
import {calendarEntries,calendarWeekLayout,calendarZone,localSlotInstant,localSlotCandidates,shiftCalendarDay,calendarDay,calendarTime} from '../../../../teacher-calendar.mjs';
export const clock=(minute:number)=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
export type CalendarStudent=Pick<TeacherStudentView,'membershipId'|'studentName'|'programId'|'programName'>;
export type CalendarClass=Pick<TeacherClassView,'id'|'title'|'isArchived'|'durationMinutes'|'studentMembershipId'> & {kind:'individual'} | Pick<TeacherGroupClassView,'id'|'title'|'isArchived'|'durationMinutes'|'members'> & {kind:'group'};
export type CalendarModel={day:string;status:'loading'|'ready'|'error';restricted:boolean;students:readonly CalendarStudent[];classes:readonly CalendarClass[];lessons:readonly TeacherLessonView[];rules:readonly TeacherScheduleRuleView[];nativeTasks:readonly Pick<NativeTaskView,'id'|'programId'|'title'>[]};
export type CalendarOccurrence={id:string;kind:'lesson'|'rule';name:string;monthName:string;detail:string;time:string;start:number;end:number;top:number;fraction:number;lane:number;lanes:number;classId?:string;classKind?:'individual'|'group'};
type LegacyOccurrence={id:string;kind:'lesson'|'rule';lesson?:TeacherLessonView;item?:CalendarClass;start:number;end:number;hour:number;offset:number;hours:number;lane:number;lanes:number};
export function calendarOccurrenceView(r:LegacyOccurrence,classes:readonly CalendarClass[],names:ReadonlyMap<string,string>):CalendarOccurrence{
 const item=r.item??classes.find(c=>c.id===(r.lesson?.individualClassId??r.lesson?.groupClassId));
 const ids=r.lesson?.participants.map(p=>p.membershipId)??classMembers(item);
 const members=ids.map(id=>names.get(id)||'Ученик').join(' · ');
 const name=item?.title||members||'Занятие';
 const detail=members&&members!==name?members:item?.kind==='individual'?'Индивидуальное занятие':item?.kind==='group'?'Групповое занятие':'Разовое занятие';
 const monthName=item?.kind==='group'?name:ids.map(id=>names.get(id)).filter(Boolean).join(' · ')||name;
 return {id:r.id,kind:r.kind,start:r.start,end:r.end,name,monthName,detail,time:calendarTime(r.start)+'–'+calendarTime(r.end),top:(r.hour+r.offset/100)*100/24,fraction:r.hours*100/24,lane:r.lane,lanes:r.lanes,classId:r.item?.id,classKind:r.item?.kind};
}
export function calendarOccurrences(model:CalendarModel):CalendarOccurrence[]{
 const byName=new Map(model.students.map(s=>[s.membershipId,s.studentName]));
 const classes=model.classes.map(c=>({...c,persistent:true}));
 const entries=calendarEntries(model.day,model.lessons,model.rules,classes);
 return (calendarWeekLayout(model.day,entries) as LegacyOccurrence[]).map(r=>calendarOccurrenceView(r,classes,byName));
}
// Occupied intervals cannot start a second event by clicking a partly hidden grid cell.
// This does not forbid planning intentional overlaps through the explicit Add action.
export function calendarQuarterOccupied(rows:readonly CalendarOccurrence[],index:number):boolean{
 const first=index*15,last=first+15;
 return rows.some(row=>row.top*1440/100<last-0.001&&(row.top+row.fraction)*1440/100>first+0.001);
}
export function availableQuarter(rows:readonly CalendarOccurrence[],index:number,direction:1|-1):number|null{
 for(let i=Math.min(95,Math.max(0,index));i>=0&&i<96;i+=direction)if(!calendarQuarterOccupied(rows,i))return i;
 return null;
}
// Use the viewer-local clock/calendar for canonical projection.
export function calendarNow(now=Date.now()):{day:string;minute:number}{
 const [hour,minute]=String(calendarTime(now)).split(':').map(Number);
 return {day:calendarDay(now),minute:hour*60+minute};
}
export function calendarInitialMinute(day:string,rows:readonly CalendarOccurrence[],now=Date.now()):number{
 const current=calendarNow(now),ordered=[...rows].sort((a,b)=>a.start-b.start);
 const target=day===current.day?ordered.find(e=>e.end>now)??ordered[0]:ordered[0];
 // Leave an hour of context above the next occurrence. Today's empty/finished
 // calendar uses the current time, other empty days open at 08:00 local.
 const minute=target?Math.floor(target.top*24*60/100+0.001)-60:day===current.day?current.minute-60:480;
 return Math.max(0,minute);
}
// Generic add actions choose a future local time. A deliberate grid slot is never changed.
export function calendarDefaultPlanSeed(day:string,now=Date.now()):CalendarPlanSeed{
 const current=calendarNow(now);
 if(day>current.day)return {day,minute:540};
 const next=Math.max(540,(Math.floor(current.minute/15)+1)*15);
 return next+60<1440?{day:current.day,minute:next}:{day:shiftCalendarDay(current.day,1),minute:540};
}
export type CalendarPlanSeed={day:string;minute:number;classId?:string;classKind?:'individual'|'group';durationMinutes?:number;memberIds?:readonly string[];repeatWeekly?:boolean;inherited?:boolean};
export function occurrenceSeed(e:CalendarOccurrence):CalendarPlanSeed{
 const [hour,minute]=String(calendarTime(e.start)).split(':').map(Number);
 return {day:calendarDay(e.start),minute:hour*60+minute,classId:e.classId,classKind:e.classKind,durationMinutes:(e.end-e.start)/60000,repeatWeekly:false,inherited:true};
}
export type PlanDraft={mode:'one-time'|'class';classKey:string;title:string;description:string;day:string;start:string;end:string;memberIds:string[];nativeTaskId:string;deadlineHours:number;repeatWeekly:boolean;repeatUntil:string};
export type PlannedLesson={title:string;description:string|null;lessonAt:string;individualClassId:string|null;groupClassId:string|null;participants:{membershipId:string;durationMinutes:number;attendanceStatus:'Unknown';taskNumbers:null;topicComment:null}[]};
export type ScheduleApplyCandidate={classId:string;classKind:'individual'|'group';changes:[{repeatWeekly:true;daysMask:number;startMinute:number;durationMinutes:number;timeZoneId:string;startsOn:string;endsOn:string}]};
export type PlanCommand={kind:'scheduleApply';path:'schedule-rules/apply';candidate:ScheduleApplyCandidate}|{kind:'plannedLesson';path:'lessons';candidate:PlannedLesson}|{kind:'lesson';path:'lessons-with-homework';candidate:{lesson:PlannedLesson;nativeTaskId:string;deadlineHours:number}};
export function classChoices(model:CalendarModel){return model.classes.filter(c=>!c.isArchived);}
export function classMembers(item:CalendarClass|undefined):string[]{return !item?[]:item.kind==='individual'?(item.studentMembershipId?[item.studentMembershipId]:[]):item.members.filter(m=>m.isApproved).map(m=>m.membershipId);}
export function findPlanClass(draft:PlanDraft,model:CalendarModel){return classChoices(model).find(c=>c.kind+':'+c.id===draft.classKey);}
export function planMembers(draft:PlanDraft,model:CalendarModel){
 const ids=draft.mode==='class'?classMembers(findPlanClass(draft,model)):null;
 return model.students.filter(s=>ids===null||ids.includes(s.membershipId));
}
export function planTasks(draft:PlanDraft,model:CalendarModel){
 if(!model.restricted||draft.mode!=='class')return [];
 const ids=classMembers(findPlanClass(draft,model));
 const programs=new Set(model.students.filter(s=>ids.includes(s.membershipId)).map(s=>s.programId));
 return programs.size===1?model.nativeTasks.filter(t=>programs.has(t.programId)):[];
}
export function newPlan(seed:CalendarPlanSeed,model:CalendarModel):PlanDraft{
 const item=classChoices(model).find(c=>c.id===seed.classId&&c.kind===seed.classKind);
 const start=Math.min(1439,Math.max(0,seed.minute));
 const memberIds=item?classMembers(item).filter(id=>seed.memberIds===undefined||seed.memberIds.includes(id)):!model.restricted?model.students.filter(p=>seed.memberIds?.includes(p.membershipId)).map(p=>p.membershipId):[];
 const duration=seed.durationMinutes??item?.durationMinutes??60;
 return {mode:model.restricted||item||(!seed.memberIds?.length&&classChoices(model).length)?'class':'one-time',classKey:item?item.kind+':'+item.id:'',title:item||seed.inherited&&seed.memberIds?.length?'Занятие':'',description:'',day:seed.day,start:clock(start),end:clock((start+duration)%1440),memberIds,nativeTaskId:'',deadlineHours:24,repeatWeekly:seed.repeatWeekly??true,repeatUntil:shiftCalendarDay(seed.day,27)};
}
function minutes(time:string){if(!/^\d{2}:\d{2}$/.test(time))return NaN;const [h,m]=time.split(':').map(Number);return h<24&&m<60?h*60+m:NaN;}
export function selectPlanClass(draft:PlanDraft,model:CalendarModel,classKey:string):PlanDraft{
 const item=classChoices(model).find(c=>c.kind+':'+c.id===classKey);
 const start=minutes(draft.start);
 return {...draft,classKey:item?classKey:'',memberIds:classMembers(item),nativeTaskId:'',title:draft.title||(item?'Занятие':''),end:item&&Number.isFinite(start)?clock((start+(item.durationMinutes??60))%1440):draft.end};
}
export function setPlanDuration(draft:PlanDraft,duration:number):PlanDraft{
 const start=minutes(draft.start);
 return Number.isFinite(start)?{...draft,end:clock((start+duration)%1440)}:draft;
}
export function setPlanDay(draft:PlanDraft,day:string):PlanDraft{
 const auto=draft.repeatUntil===shiftCalendarDay(draft.day,27);
 return {...draft,day,repeatUntil:day&&(auto||draft.repeatUntil<day)?shiftCalendarDay(day,27):draft.repeatUntil};
}
export function planCommand(draft:PlanDraft,model:CalendarModel):PlanCommand{
 const recurring=draft.mode==='class'&&draft.repeatWeekly&&!draft.nativeTaskId;
 const title=draft.title.trim(),description=draft.description.trim();
 if(!recurring&&(!title||title.length>50))throw Error('Введите название (до 50 символов).');
 if(!recurring&&description.length>1000)throw Error('Описание не должно превышать 1000 символов.');
 const item=draft.mode==='class'?findPlanClass(draft,model):undefined;
 if((model.restricted||draft.mode==='class')&&!item)throw Error('Выберите доступный класс.');
 const members=planMembers(draft,model).filter(s=>draft.memberIds.includes(s.membershipId));
 if(!recurring&&(!members.length||members.length!==new Set(draft.memberIds).size))throw Error('Выберите доступных участников.');
 if(!item&&new Set(members.map(s=>s.programId)).size!==1)throw Error('Для разового занятия выберите учеников одной программы.');
 const startMinute=minutes(draft.start),endMinute=minutes(draft.end);
 if(!shiftCalendarDay(draft.day,0)||!Number.isFinite(startMinute)||!Number.isFinite(endMinute))throw Error('Выберите корректную дату и время.');
 const start=localSlotInstant(draft.day,startMinute,calendarZone) as number|null;
 const end=localSlotInstant(endMinute<=startMinute?shiftCalendarDay(draft.day,1):draft.day,endMinute,calendarZone) as number|null;
 if(start===null||end===null)throw Error('Выбранное местное время недоступно.');
 const duration=Math.round((end-start)/60000);
 if(duration<15||duration>240)throw Error('Длительность занятия: 15–240 минут.');
 if(recurring&&item){
  if(!shiftCalendarDay(draft.repeatUntil,0)||draft.repeatUntil<draft.day||draft.repeatUntil>shiftCalendarDay(draft.day,365))throw Error('Укажите срок повторения от даты первого занятия до одного года.');
  for(let day=draft.day;day<=draft.repeatUntil;day=shiftCalendarDay(day,7)){
   if(localSlotCandidates(day,startMinute,calendarZone).length!==1)
    throw Error('В один из дней повторения выбранное местное время неоднозначно или недоступно. Укажите другое время занятия.');
  }
  const weekday=new Date(draft.day+'T12:00:00Z').getUTCDay();
  return {kind:'scheduleApply',path:'schedule-rules/apply',candidate:{classId:item.id,classKind:item.kind,changes:[{repeatWeekly:true,daysMask:1<<((weekday+6)%7),startMinute,durationMinutes:duration,timeZoneId:calendarZone,startsOn:draft.day,endsOn:draft.repeatUntil}]}};
 }
 const lesson:PlannedLesson={title,description:description||null,lessonAt:new Date(start).toISOString(),individualClassId:item?.kind==='individual'?item.id:null,groupClassId:item?.kind==='group'?item.id:null,participants:members.map(s=>({membershipId:s.membershipId,durationMinutes:duration,attendanceStatus:'Unknown',taskNumbers:null,topicComment:null}))};
 if(draft.nativeTaskId){
  if(!planTasks(draft,model).some(t=>t.id===draft.nativeTaskId)||![24,48,72].includes(draft.deadlineHours))throw Error('Выберите доступное домашнее задание и срок.');
  return {kind:'lesson',path:'lessons-with-homework',candidate:{lesson,nativeTaskId:draft.nativeTaskId,deadlineHours:draft.deadlineHours}};
 }
 return {kind:'plannedLesson',path:'lessons',candidate:lesson};
}
