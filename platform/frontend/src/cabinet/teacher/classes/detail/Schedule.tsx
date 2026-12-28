import {Button} from '../../../shared/Button';
import {useLayoutEffect,useId,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {ScheduleDateField,ScheduleTimeField} from '../../../shared/ScheduleDateTime';
import type {IconName} from '../../../shared/Icon';
import {Icon} from '../../../shared/Icon';
import {localDay,localTime,localZone,localInstant} from '../../../shared/local-time';
// @ts-expect-error Reuse the established DST-safe calendar wall-time projection.
import {localSlotInstant,shiftCalendarDay} from '../../../../../../teacher-calendar.mjs';
import type {TeacherLessonView,TeacherScheduleRuleView} from '../../../../../../contracts/teacher-read.generated';
import type {ClassCard} from '../types.js';
import type {ClassDetailTransport,DetailNavigation} from './contract.js';
import {moscowLabel} from './contract.js';
import {refresh,useWrite} from './shared.js';
import type {FormControl} from './shared.js';

const weekdays=[['Пн','Понедельник',1],['Вт','Вторник',2],['Ср','Среда',4],['Чт','Четверг',8],['Пт','Пятница',16],['Сб','Суббота',32],['Вс','Воскресенье',64]] as const;
const clock=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const minute=(value:string)=>/^\d{2}:\d{2}$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
const dayBit=(date:string)=>1<<((new Date(date+'T12:00:00Z').getUTCDay()+6)%7);
const weekDay=(date:string)=>weekdays.findIndex(row=>row[2]===dayBit(date));
const termDate=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long'});
const dateText=(value:string)=>termDate.format(new Date(value+'T12:00:00Z'));
const safeDay=(value:number,zone:string)=>{try{return localDay(value,zone)}catch{return '';}};
type Rule=TeacherScheduleRuleView&{startsOn?:string|null;endsOn?:string|null};
type Slot={repeatWeekly:boolean;daysMask:number;startMinute:number;durationMinutes:number;timeZoneId:string;startsOn:string;endsOn:string|null};
type DraftRule={key:string;base:Rule;value:Slot};
type Fields={days:number;weekly:boolean;from:string;to:string;until:string;date:string};
type EditRow={key:string;base?:Rule;initial:Fields;fields:Fields};
type ScheduleChange=(Slot&{ruleId?:string;expectedRevision?:number})|{ruleId:string;expectedRevision:number;remove:true};
type ScheduleResponse={rules:Rule[];createdLessonIds:string[];skippedCount:number};

function draftOf(rule:Rule):DraftRule{
 return {key:rule.id,base:rule,value:{repeatWeekly:true,daysMask:rule.daysMask,startMinute:rule.startMinute,durationMinutes:rule.durationMinutes,timeZoneId:rule.timeZoneId,startsOn:rule.startsOn??safeDay(Date.now(),rule.timeZoneId),endsOn:rule.endsOn??null}};
}
function slotProjection(slot:Slot,now=Date.now()){
 const today=safeDay(now,slot.timeZoneId);
 if(!today)return [];
 const anchor=slot.startsOn&&slot.startsOn>today?slot.startsOn:today;
 return weekdays.flatMap(([, ,bit],index)=>{
   if(!(slot.daysMask&bit))return [];
   let day=slot.repeatWeekly?shiftCalendarDay(anchor,(index-weekDay(anchor)+7)%7):slot.startsOn;
   if(!day)return [];
   let start:number|null=null;
   // Show the next matching wall time in the stored IANA zone, not its raw
   // hours as though they belonged to this browser.
   for(let tries=0;tries<(slot.repeatWeekly?3:1);tries++){
     if(slot.endsOn&&day>slot.endsOn)break;
     try {start=localSlotInstant(day,slot.startMinute,slot.timeZoneId);}catch{return [];}
     if(start!==null&&(start>=now||!slot.repeatWeekly))break;
     start=null;day=shiftCalendarDay(day,7);
   }
   if(start===null)return [];
   const local=localDay(start),end=start+slot.durationMinutes*60000,dayIndex=weekDay(local);
   if(dayIndex<0)return [];
   return [{dayIndex,day:weekdays[dayIndex][1],date:local,start:localTime(start),
     interval:localTime(start)+'–'+localTime(end)+(localDay(end)!==local?' (+1 день)':'')}];
 }).sort((a,b)=>a.dayIndex-b.dayIndex||a.start.localeCompare(b.start));
}
function sameDayOverlap(a:Slot,b:Slot){
 if(a.timeZoneId!==b.timeZoneId||!(a.daysMask&b.daysMask))return false;
 const aEnd=a.repeatWeekly?a.endsOn??'9999-12-31':a.startsOn,bEnd=b.repeatWeekly?b.endsOn??'9999-12-31':b.startsOn;
 return a.startsOn<=bEnd&&b.startsOn<=aEnd&&a.startMinute<b.startMinute+b.durationMinutes&&b.startMinute<a.startMinute+a.durationMinutes;
}
function makeRow(duration:number,rule?:Rule):EditRow{
 const today=localDay(Date.now()),projected=rule?slotProjection(draftOf(rule).value):[];
 const initialDays=projected.reduce((mask,row)=>mask|1<<row.dayIndex,0);
 const start=projected[0]?minute(projected[0].start):rule?.startMinute??900;
 const durationHint=rule?.durationMinutes??Math.min(240,Math.max(15,duration));
 const fields:Fields={days:initialDays,weekly:true,from:clock(start),to:clock((start+durationHint)%1440),
  until:rule?.endsOn&&rule.endsOn>=today?rule.endsOn:shiftCalendarDay(today,27),date:''};
 return {key:rule?.id??crypto.randomUUID(),base:rule,initial:fields,fields:{...fields}};
}
const comparable=(value:Fields)=>value.weekly?[true,value.days,value.from,value.to,value.until]:[false,value.from,value.to,value.date];
const editedRow=(row:EditRow)=>JSON.stringify(comparable(row.fields))!==JSON.stringify(comparable(row.initial));
const intendedRow=(row:EditRow)=>!!row.base||editedRow(row);
function toSlot(row:EditRow):Slot|string{
 const {days,weekly,from,to,until,date}=row.fields,today=localDay(Date.now()),maxEnd=shiftCalendarDay(today,365);
 const startMinute=minute(from),endMinute=minute(to),durationMinutes=(endMinute===0?1440:endMinute)-startMinute;
 const startsOn=weekly?today:date,endsOn=weekly?until:null,mask=weekly?days:date?dayBit(date):0;
 if(!mask)return weekly?'Выберите дни недели.':'Выберите дату занятия.';
 if(!Number.isInteger(startMinute)||startMinute<0||startMinute>=1440||startMinute%5||
    !Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>240||durationMinutes%5)
   return 'Выберите время с шагом 5 минут. Продолжительность — от 15 минут до 4 часов.';
 if(!startsOn||startsOn<today||startsOn>maxEnd||weekly&&(!endsOn||endsOn<today||endsOn>maxEnd))
   return 'Выберите дату в течение ближайшего года.';
 if(!weekly){
   try{if(Date.parse(localInstant(date+'T'+clock(startMinute)))<=Date.now())return 'Выберите будущее время.';}
   catch{return 'Это время недоступно. Выберите другое.';}
 }
 // Changing only the recurrence term preserves the original wall clock and
 // IANA zone, including a legacy rule. Explicit clock/day edits use the
 // viewer's current zone and the atomic backend checks displaced lessons.
 const previous=row.base?draftOf(row.base).value:null;
 const unchangedClock=previous&&weekly&&days===row.initial.days&&from===row.initial.from&&to===row.initial.to;
 const slot:Slot=unchangedClock?{...previous,startsOn:previous.endsOn===endsOn?previous.startsOn:safeDay(Date.now(),previous.timeZoneId),endsOn}:
  {repeatWeekly:weekly,daysMask:mask,startMinute,durationMinutes,timeZoneId:localZone,startsOn,endsOn};
 return slotProjection(slot).length?slot:'В выбранном сроке нет будущих занятий.';
}
function RuleRow({row,index,disabled,error,onChange,onRemove,removable}:{
 row:EditRow;index:number;disabled:boolean;error?:string;onChange:(patch:Partial<Fields>)=>void;onRemove:()=>void;removable:boolean;
}){
 const value=row.fields,today=localDay(Date.now()),maxEnd=shiftCalendarDay(today,365);
 return <fieldset className="tcd-slot-edit tcEd tcIn" disabled={disabled} aria-label={'Время занятий '+(index+1)} data-slot-key={row.key}>
   {value.weekly?<div className="tcd-days tcDy" role="group" aria-label="Дни недели">
     {weekdays.map(([day,full,mask])=><button type="button" key={day} aria-label={day+' — '+full} aria-pressed={!!(value.days&mask)} onClick={()=>onChange({days:value.days^mask})}>{day}</button>)}
   </div>:null}
   <div className="tcd-slot-times tcTm">
    <ScheduleTimeField label="Начало" value={value.from} onChange={from=>onChange({from})} required disabled={disabled}/>
    <ScheduleTimeField label="Конец" value={value.to} onChange={to=>onChange({to})} required disabled={disabled}/>
    {removable?<button className="tcd-icon tcIc" type="button" aria-label={'Убрать время '+(index+1)} title="Убрать время" onClick={onRemove}><Icon name="trash"/></button>:null}
   </div>
   <div className="tcd-row tcRw tcd-term tcTr">
    <button className="tcd-repeat tcd-row tcRw" type="button" role="switch" aria-checked={value.weekly} onClick={()=>onChange({weekly:!value.weekly})}>
     <svg width="34" height="20" viewBox="0 0 34 20" aria-hidden="true" focusable="false"><rect x=".5" y=".5" width="33" height="19" rx="9.5" stroke="var(--tas-control-border)" fill={value.weekly?'var(--tas-lesson-accent)':'var(--tas-line)'}/><path data-tas-switch-glint="" d="M6 4h8"/><circle cx={value.weekly?24:10} cy="10" r="7" fill={value.weekly?'var(--tas-surface)':'var(--tas-ink)'}/></svg><strong>Повторять еженедельно</strong>
    </button>
    {value.weekly?<ScheduleDateField label="Повторять до" value={value.until} min={today} max={maxEnd} onChange={until=>onChange({until})} required disabled={disabled}/>:
     <ScheduleDateField label="Дата занятия" value={value.date} min={today} max={maxEnd} onChange={date=>onChange({date})} required disabled={disabled}/>}
   </div>
   {error?<p role="alert">{error}</p>:null}
 </fieldset>;
}
const LESSON_PAGE=6;
type HistoryKind='unfinished'|'completed';
function finalAttendance(lesson:TeacherLessonView,item:ClassCard):'Отменено'|'Перенесено'|'Отмены и переносы'|null{
 const members=item.target?.kind==='individual'&&item.membershipId?
  lesson.participants.filter(p=>p.membershipId===item.membershipId):lesson.participants;
 if(members.length&&members.every(p=>p.attendanceStatus==='Canceled'))return 'Отменено';
 if(members.length&&members.every(p=>p.attendanceStatus==='Rescheduled'))return 'Перенесено';
 if(members.length&&members.every(p=>p.attendanceStatus==='Canceled'||p.attendanceStatus==='Rescheduled'))return 'Отмены и переносы';
 return null;
}
function LessonPages({rows,item,navigation,history=false}:{
 rows:readonly TeacherLessonView[];item:ClassCard;navigation:DetailNavigation;history?:boolean;
}){
 const [page,setPage]=useState(0);
 const last=Math.max(0,Math.ceil(rows.length/LESSON_PAGE)-1),current=Math.min(page,last);
 return <><LessonRows rows={rows.slice(current*LESSON_PAGE,(current+1)*LESSON_PAGE)}
  item={item} navigation={navigation} history={history}/>
  {last>0?<div className="tcd-row tcRw">
    <button type="button" className="tcd-icon tcIc" aria-label="Предыдущая страница" disabled={current===0} onClick={()=>setPage(current-1)}><Icon name="left"/></button>
    <span role="status">Страница {current+1} из {last+1}</span>
    <button type="button" className="tcd-icon tcIc" aria-label="Следующая страница" disabled={current===last} onClick={()=>setPage(current+1)}><Icon name="right"/></button>
  </div>:null}
 </>;
}
const dateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'numeric',month:'long'});
const weekdayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,weekday:'short'});
const dayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'numeric'});
function dateLabel(lesson:TeacherLessonView){return dateFormat.format(new Date(lesson.lessonAt));}
function intervalLabel(lesson:TeacherLessonView){
 const start=Date.parse(lesson.lessonAt),duration=Math.max(0,...lesson.participants.map(p=>Number(p.durationMinutes)||0));
 const end=start+duration*60000;
 return localTime(start)+(duration?'–'+localTime(end)+(localDay(start)!==localDay(end)?' (+1 день)':''):'');
}
function QuickAction({icon,tone,label,onClick}:{
 icon:IconName;tone:'lesson'|'review'|'results';label:string;onClick:()=>void;
}){
 return <li><button type="button" className="tcd-row tcRw tcd-lessons-toolbar tcBr" onClick={onClick}>
  <span className="tcd-row tcRw"><i data-tas-tone={tone}><Icon name={icon}/></i>{label}</span><Icon name="open"/>
 </button></li>;
}
function LessonRows({rows,item,navigation,history=false}:{
 rows:readonly TeacherLessonView[];item:ClassCard;navigation:DetailNavigation;history?:boolean;
}){

 return <ul className="tcd-list tcL tcd-lesson-rows tcLs">{rows.map(x=><li key={x.id} data-lesson-id={x.id}>
   {history?<div><time dateTime={x.lessonAt}>{moscowLabel(x.lessonAt)}</time>
    {x.title&&x.title!==item.title?<strong>{x.title}</strong>:null}
    {history&&finalAttendance(x,item)?<span>{finalAttendance(x,item)}</span>:null}
   </div>:<div className="tcd-row tcRw tcd-next-row tcNR"><strong>{weekdayFormat.format(new Date(x.lessonAt))}, {dateLabel(x)}</strong><time dateTime={x.lessonAt}>{intervalLabel(x)}</time></div>}
   {navigation.lesson?<button type="button" className={history?undefined:'tcd-icon tcIc'} aria-label="Открыть занятие" title={x.title??undefined}
     onClick={()=>navigation.lesson?.(x.id,item.target!)}>{history?'Открыть занятие':<Icon name="open"/>}</button>:null}
  </li>)}</ul>;
}

export function ClassSchedule({item,lessons,rules,navigation,transport,allow,rulesStatus,rulesNotice,onRefresh,form,onAssign,onRepresentatives,roster}:
 {item:ClassCard;lessons:readonly TeacherLessonView[];rules:readonly Rule[];navigation:DetailNavigation;
  transport?:ClassDetailTransport;allow:boolean;rulesStatus:'ready'|'loading'|'unavailable';rulesNotice?:ReactNode;
  onRefresh?:(keys:readonly string[])=>void|Promise<void>;form:FormControl;onAssign?:()=>void;onRepresentatives?:()=>void;roster:ReactNode}) {
 const target=item.target!,editorId=useId();
 const trigger=useRef<HTMLButtonElement>(null),editorRef=useRef<HTMLElement>(null),pending=useRef<ScheduleChange[]|null>(null);
 const original=useRef<Rule[]>([]),focusPending=useRef<string|null>(null);
 const [draft,setDraft]=useState<EditRow[]|null>(null),[errors,setErrors]=useState<Record<string,string>>({});
 const [overlays,setOverlays]=useState<ReadonlyMap<string,Rule>>(()=>new Map());
 const [note,setNote]=useState(''),[uncertain,setUncertain]=useState(false);

 const [historyOpen,setHistoryOpen]=useState(false),[futureOpen,setFutureOpen]=useState(false);
 const [historyKind,setHistoryKind]=useState<HistoryKind|null>(null);
 const writer=useWrite(form.busy),permitted=allow&&!item.archived&&!!transport;
 const retained=new Map(rules.map(x=>[x.id,x]));
 for(const [id,value] of overlays)if((retained.get(id)?.revision??0)<value.revision)retained.set(id,value);
 const activeRules=[...retained.values()].filter(x=>x.isActive&&(!x.endsOn||x.endsOn>=safeDay(Date.now(),x.timeZoneId)&&slotProjection(draftOf(x).value).length>0));
 const activeRows=activeRules.flatMap(rule=>slotProjection(draftOf(rule).value).map(row=>({...row,ruleId:rule.id,endsOn:rule.endsOn})))
   .sort((a,b)=>a.dayIndex-b.dayIndex||a.start.localeCompare(b.start));
 const groupedDays=weekdays.map(([,day],dayIndex)=>({day,dayIndex,rows:activeRows.filter(row=>row.dayIndex===dayIndex)})).filter(group=>group.rows.length);
 const commonEnd=activeRules.length&&activeRules.every(rule=>rule.endsOn&&rule.endsOn===activeRules[0].endsOn)?activeRules[0].endsOn:null;
 const removed=draft?original.current.filter(rule=>!draft.some(row=>row.base?.id===rule.id)):[];
 const changed=draft?.filter(editedRow)??[];
 const duration=item.saved?.durationMinutes??60;
 const hasBlank=draft?.some(row=>!row.base&&!intendedRow(row));
 const busy=writer.busy,writable=permitted&&(rulesStatus==='ready'||overlays.size>0);
 const now=Date.now();
 const chronological=(a:TeacherLessonView,b:TeacherLessonView)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt)||a.id.localeCompare(b.id);
 const future=lessons.filter(lesson=>{
   if(lesson.completedAt||!(Date.parse(lesson.lessonAt)>=now))return false;
   const participants=target.kind==='individual'&&item.membershipId?
    lesson.participants.filter(p=>p.membershipId===item.membershipId):lesson.participants;
   return !participants.length||participants.some(p=>p.attendanceStatus==='Unknown');
 }).sort(chronological);
 const futureIds=new Set(future.map(x=>x.id));
 const completed=lessons.filter(x=>!!x.completedAt).sort((a,b)=>chronological(b,a));
 const unfinished=lessons.filter(x=>!x.completedAt&&!futureIds.has(x.id)).sort((a,b)=>chronological(b,a));
 const warnings=unfinished.filter(x=>Date.parse(x.lessonAt)<now&&!finalAttendance(x,item)).length;
 const activeHistory=historyKind??(unfinished.length?'unfinished':'completed');
 const historyRows=activeHistory==='unfinished'?unfinished:completed;
 const next=future[0];
 useLayoutEffect(()=>{
   if(draft&&focusPending.current){
     editorRef.current?.querySelector<HTMLElement>('[data-slot-key="'+focusPending.current+'"] button')?.focus();
     focusPending.current=null;
   }
 },[draft]);
 function focusRow(key:string){
   const control=editorRef.current?.querySelector<HTMLElement>('[data-slot-key="'+key+'"] button');
   if(control)control.focus();
   else {
     focusPending.current=key;
     // Keep focus inside the editor while React replaces a removed row.
     editorRef.current?.querySelector<HTMLElement>('button[aria-label="Закрыть настройку расписания"]')?.focus({preventScroll:true});
   }
 }
 function closeEditor(){
   if(!form.discard())return;
   if(uncertain){writer.setError('Сначала повторите сохранение: результат ещё не подтверждён.');return;}
   pending.current=null;setDraft(null);setErrors({});writer.setError('');
   requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
 }
 function openEditor(){
   if(draft)return;
   original.current=activeRules;
   const rows=activeRules.length?activeRules.map(rule=>makeRow(duration,rule)):[makeRow(duration)];
   focusPending.current=rows[0].key;setDraft(rows);
   setErrors({});setNote('');writer.setError('');pending.current=null;
 }
 function changeDraft(next:EditRow[]){
   setDraft(next);form.dirty(next.some(editedRow)||original.current.some(rule=>!next.some(row=>row.base?.id===rule.id)));
   writer.setError('');
 }
 function patchRow(key:string,patch:Partial<Fields>){
   if(!draft||busy||uncertain)return;
   changeDraft(draft.map(row=>row.key===key?{...row,fields:{...row.fields,...patch}}:row));
   setErrors(previous=>({...previous,[key]:''}));
 }
 function addRow(){
   if(!draft||busy||uncertain)return;
   const blank=draft.find(row=>!row.base&&!intendedRow(row));
   if(blank){focusRow(blank.key);return;}
   const row=makeRow(duration);changeDraft([...draft,row]);focusRow(row.key);
 }
 function remove(row:EditRow){
   if(!draft||busy||uncertain)return;
   const next=draft.filter(entry=>entry.key!==row.key);
   if(!next.length)next.push(makeRow(duration));
   focusRow(next[0].key);changeDraft(next);setErrors(previous=>({...previous,[row.key]:''}));
 }
 function apply(){
   if(!draft||busy||!permitted)return;
   let changes=pending.current;
   if(!changes){
     const errs:Record<string,string>={},slots:{id:string;slot:Slot}[]=[];
     const next:ScheduleChange[]=[...removed.map(rule=>({ruleId:rule.id,expectedRevision:rule.revision,remove:true as const}))];
     for(const row of draft){
       if(!editedRow(row))continue;
       const slot=toSlot(row);
       if(typeof slot==='string'){errs[row.key]=slot;continue;}
       if(slots.some(other=>other.slot.startsOn===slot.startsOn&&other.slot.endsOn===slot.endsOn&&sameDayOverlap(other.slot,slot))){
         errs[row.key]='Занятия пересекаются по времени.';continue;
       }
       slots.push({id:row.key,slot});next.push({...slot,...(row.base?{ruleId:row.base.id,expectedRevision:row.base.revision}:{})});
     }
     setErrors(errs);
     if(Object.keys(errs).length){focusRow(Object.keys(errs)[0]);return;}
     if(!next.length){closeEditor();return;}
     changes=next;pending.current=next;
   }
   setNote('');
   void writer.run(async()=>{
     try{return await transport!.mutation<ScheduleResponse>('classSchedule:'+target.id,'schedule-rules/apply',()=>({classId:target.id,classKind:target.kind,changes}));}
     catch(error){
       const retry=error instanceof Error&&'retrySameRequest' in error&&error.retrySameRequest===true;
       setUncertain(retry);
       if(retry)throw new Error('Не удалось подтвердить сохранение. Повторите с теми же данными.');
       pending.current=null;
       if(error instanceof Error&&'status' in error&&error.status===409){
         refresh(['scheduleRules','lessons'],onRefresh);
         throw new Error('Расписание конфликтует с существующими занятиями или изменилось. Проверьте календарь и слоты, затем повторите настройку.');
       }
       throw error;
     }
   },result=>{
     if(!Array.isArray(result.rules)||result.rules.some(row=>row.classId!==target.id||row.classKind!==target.kind))throw new Error('Сервер вернул расписание другого класса.');
     setOverlays(previous=>{
       const next=new Map(previous);for(const row of result.rules)next.set(row.id,row);return next;
     });
     form.dirty(false);setUncertain(false);setDraft(null);setErrors({});pending.current=null;
     setNote('Расписание сохранено.');
     requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
     refresh(['scheduleRules','lessons','lessonTopicSets'],onRefresh,()=>setNote('Расписание сохранено. Не удалось обновить занятия.'));
   });
 }
 return <>
  <section className="tcd-panel tcP tcd-next tcN tcd-row tcRw tcd-lessons-toolbar tcBr" data-tas-tone="lesson" aria-label="Занятия класса" data-lesson-id={next?.id}>
   {next?<div className="tcd-date tcA" aria-hidden="true"><span>{weekdayFormat.format(new Date(next.lessonAt))}</span><strong>{dayFormat.format(new Date(next.lessonAt))}</strong></div>:null}
   <div>
    <h3>Ближайшее занятие</h3>
    {next?<><time dateTime={next.lessonAt}>{intervalLabel(next)}</time><p>{dateLabel(next)}</p></>:<p>Нет запланированных занятий</p>}
   </div>
   {next&&navigation.lesson?<button className="tas-class-primary tcB" type="button" aria-label="Открыть занятие" title={next.title??undefined} onClick={()=>navigation.lesson?.(next.id,target)}>К занятию</button>:null}
  </section>
  {roster}
  <section className="tcd-panel tcP tcd-schedule tcY" data-tas-surface="" aria-labelledby={editorId+'-title'}>
   <div className="tcd-row tcRw tcd-lessons-toolbar tcBr">
    <h3 id={editorId+'-title'}>Расписание</h3>
    {!draft&&writable&&permitted?<button ref={trigger} className={"tcd-row tcRw"+(!next?" tas-class-primary tcB":"")} type="button"
      aria-expanded={!!draft} aria-controls={draft?editorId:undefined} aria-label="Настроить регулярное расписание"
      disabled={busy} onClick={openEditor}><Icon name="settings"/>Настроить</button>:null}
   </div>
   {!draft?<div className="tcd-row tcRw tcd-lessons-toolbar tcBr"><p>Постоянные занятия</p>{commonEnd?<p>До {dateText(commonEnd)}</p>:null}</div>:null}
   {!draft&&(groupedDays.length?<ul className="tcd-rule-summary tcW">{groupedDays.map(group=><li key={group.dayIndex}>
    <strong>{group.day}</strong>{group.rows.map(row=><div key={row.ruleId+':'+row.start}>
     <time>{row.interval}</time>{!commonEnd&&row.endsOn?<small>До {dateText(row.endsOn)}</small>:null}
    </div>)}</li>)}</ul>:
     rulesStatus==='ready'?<p>Нет регулярных слотов</p>:rulesNotice)}
   {!draft&&activeRows.length>0&&rulesNotice?<div className="tcd-rule-notice">{rulesNotice}</div>:null}
   {draft&&permitted?<section ref={editorRef} id={editorId} className="tcd-rule-editor tcE" aria-label="Настройка регулярного расписания" onKeyDown={event=>{
     if(event.key==='Escape'&&!busy){event.stopPropagation();closeEditor();}
   }}>
    <form className="tcd-edit-form tcEf" onInvalid={event=>{
      event.preventDefault();
      const input=event.target as HTMLInputElement,row=input.closest<HTMLElement>('[data-slot-key]');
      if(row?.dataset.slotKey)setErrors(previous=>({...previous,[row.dataset.slotKey!]:'Проверьте время в формате ЧЧ:ММ.'}));
      requestAnimationFrame(()=>editorRef.current?.querySelector<HTMLElement>('input:invalid')?.focus());
     }} onSubmit={event=>{event.preventDefault();apply();}}>
     <div className="tcd-row tcRw tcd-lessons-toolbar tcBr">
      <h4>Время занятий</h4>
      <button type="button" className="tcd-icon tcIc" aria-label="Закрыть настройку расписания" onClick={closeEditor} disabled={busy}><Icon name="close"/></button>
     </div>
     {draft.map((row,index)=><RuleRow key={row.key} row={row} index={index} disabled={busy||uncertain} error={errors[row.key]} removable={!!row.base||draft.length>1||intendedRow(row)}
       onChange={patch=>patchRow(row.key,patch)} onRemove={()=>remove(row)}/>)}
     {!hasBlank?<button type="button" className="tcd-text tcTx" onClick={addRow} disabled={busy||uncertain}>+ Ещё время</button>:null}
     {removed.length>0?<p>Уже созданные занятия сохранятся.</p>:null}
     {writer.error?<p role="alert">{writer.error}</p>:null}
     <Button variant="native" type="submit" className="tas-class-primary tcB" disabled={busy||!changed.length&&!removed.length&&!uncertain} pending={busy} pendingLabel="Сохраняем…">{'Сохранить'}</Button>
    </form>
   </section>:null}
   {note?<p role="status">{note}</p>:null}
   <div className="tcd-topic tcG">
    <h3>Следующие занятия</h3>
    {future.length>1?<LessonRows rows={future.slice(1,3)} item={item} navigation={navigation}/>:<p>Других занятий пока нет</p>}
   {future.length>3?<details className="tcd-history tcZ" onToggle={e=>setFutureOpen(e.currentTarget.open)}>
    <summary>Ещё {future.length-3} запланировано</summary>
    {futureOpen?<LessonPages rows={future.slice(3)} item={item} navigation={navigation}/>:null}
   </details>:null}
   </div>
  </section>
  {onAssign||onRepresentatives||allow&&navigation.schedule?<section className="tcd-panel tcP tcd-quick tcQ" data-tas-surface="" aria-label="Быстрые действия">
   <h3>Быстрые действия</h3>
   <ul className="tcd-list tcL">
    {allow&&!item.archived&&navigation.schedule&&item.target?<QuickAction icon="calendar" tone="lesson" label="Разовое занятие" onClick={()=>{if(form.discard())navigation.schedule?.({classId:item.target!.id,classKind:item.target!.kind,repeatWeekly:false});}}/>:null}
    {onAssign?<QuickAction icon="homework" tone="review" label="Назначить ДЗ" onClick={onAssign}/>:null}
    {onRepresentatives?<QuickAction icon="students" tone="results" label="Представители" onClick={onRepresentatives}/>:null}
   </ul>
  </section>:null}
   {unfinished.length+completed.length>0?<details className="tcd-panel tcP tcd-history tcZ tcd-wide tcV" data-tas-surface="" onToggle={e=>setHistoryOpen(e.currentTarget.open)}>
    <summary><span><strong>История занятий ({unfinished.length+completed.length})</strong>
     {warnings?<span className="tcd-warning tcWa"> · {warnings} без отметки</span>:null}</span><span className="tas-appearance-control tcd-row tcRw">{historyOpen?'Скрыть':'Открыть журнал'} <Icon name="open"/></span></summary>
    {historyOpen?<div className="tcd-topic tcG">
     <div className="tcd-row tcRw" role="group" aria-label="Фильтр истории занятий">
      <button type="button" aria-pressed={activeHistory==='unfinished'} onClick={()=>setHistoryKind('unfinished')}>
       <span className="tcd-warning tcWa">Без отметки завершения ({unfinished.length})</span></button>
      <button type="button" aria-pressed={activeHistory==='completed'} onClick={()=>setHistoryKind('completed')}>
       <span className="tcd-ok tcOk">Завершённые ({completed.length})</span></button>
     </div>
     {historyRows.length?<LessonPages key={activeHistory} rows={historyRows} item={item} navigation={navigation} history/>:
      <p>{activeHistory==='completed'?'Завершённых занятий нет.':'Все занятия с отметкой завершения.'}</p>}
    </div>:null}
   </details>:null}

 </>;
}
