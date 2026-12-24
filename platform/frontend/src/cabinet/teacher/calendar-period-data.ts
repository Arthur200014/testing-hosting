import type {CalendarModel,CalendarOccurrence,CalendarClass} from './calendar-data';
import {calendarOccurrenceView} from './calendar-data';
import type {TeacherLessonView} from '../../../../contracts/teacher-read.generated';
// @ts-expect-error Existing bounded period projection and timezone.
import {createCalendarProjection,calendarWeekDays,referenceMonthDays,calendarWeekLayout,shiftCalendarDay,shiftCalendarMonth} from '../../../../teacher-calendar.mjs';
type Entry={id:string;kind:'lesson'|'rule';lesson?:TeacherLessonView;item?:CalendarClass;start:number;end:number;hour:number;offset:number;hours:number;lane:number;lanes:number};
export function periodDays(day:string,mode:'week'|'month'):string[]{return mode==='week'?calendarWeekDays(day):referenceMonthDays(day);}
export function periodShift(day:string,mode:'week'|'month',delta:number):string{return mode==='week'?shiftCalendarDay(day,delta*7):shiftCalendarMonth(day,delta);}
export function miniShift(day:string,delta:number):string{return shiftCalendarMonth(day,delta);}
export function buildPeriod(model:CalendarModel,days:readonly string[]):{day:string;rows:CalendarOccurrence[]}[]{
 const classes=model.classes.map(c=>({...c,persistent:true}));
 const students=new Map(model.students.map(s=>[s.membershipId,s.studentName]));
 const projection=createCalendarProjection(model.lessons,model.rules,classes);
 return days.map(day=>({day,rows:(calendarWeekLayout(day,projection(day)) as Entry[]).map(e=>calendarOccurrenceView(e,classes,students))}));
}
