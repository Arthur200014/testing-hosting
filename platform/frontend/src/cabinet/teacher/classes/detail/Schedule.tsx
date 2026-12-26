import {useEffect,useId,useRef,useState} from 'react';
import type {ReactNode,Ref} from 'react';
import type {IconName} from '../../../shared/Icon';
import {Icon} from '../../../shared/Icon';
import {localDay,localTime,localZone,localInstant} from '../../../shared/local-time';
// @ts-expect-error Reuse the established DST-safe calendar wall-time projection.
import {localSlotInstant,shiftCalendarDay} from '../../../../../../teacher-calendar.mjs';
import type {TeacherLessonView,TeacherScheduleRuleView} from '../../../../../../contracts/teacher-read.generated';
import type {ClassCard} from '../types.js';
import type {ClassDetailTransport,DetailNavigation} from './contract.js';
import {formValue,moscowLabel} from './contract.js';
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
type DraftRule={key:string;base?:Rule;value:Slot;edited:boolean};
type ScheduleChange=(Slot&{ruleId?:string;expectedRevision?:number})|{ruleId:string;expectedRevision:number;remove:true};
type ScheduleResponse={rules:Rule[];createdLessonIds:string[];skippedCount:number};

function draftOf(rule:Rule):DraftRule{
 return {key:rule.id,base:rule,edited:false,value:{repeatWeekly:true,daysMask:rule.daysMask,startMinute:rule.startMinute,durationMinutes:rule.durationMinutes,timeZoneId:rule.timeZoneId,startsOn:rule.startsOn??safeDay(Date.now(),rule.timeZoneId),endsOn:rule.endsOn??null}};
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
function slotLabel(slot:Slot){
 const rows=slotProjection(slot);
 return rows.length?rows.map(row=>row.day+' '+row.interval).join(', '):'Нет будущих слотов';
}
function sameDayOverlap(a:Slot,b:Slot){
 if(a.timeZoneId!==b.timeZoneId||!(a.daysMask&b.daysMask))return false;
 const aEnd=a.repeatWeekly?a.endsOn??'9999-12-31':a.startsOn,bEnd=b.repeatWeekly?b.endsOn??'9999-12-31':b.startsOn;
 return a.startsOn<=bEnd&&b.startsOn<=aEnd&&a.startMinute<b.startMinute+b.durationMinutes&&b.startMinute<a.startMinute+a.durationMinutes;
}
function RuleFields({editing,duration,onFill,onApply,onIntent,onCancel,disabled,firstDay,formId}:{
 editing?:DraftRule;duration:number;onFill:(value:Slot)=>string|void;onApply:(value?:Slot)=>string|void;onIntent:(value:boolean)=>void;onCancel:()=>void;
 disabled:boolean;firstDay:Ref<HTMLButtonElement>;formId:string;
}){
 const today=localDay(Date.now()),maxEnd=shiftCalendarDay(today,365),defaultEnd=shiftCalendarDay(today,27);
 const projected=editing?slotProjection(editing.value):[];
 const initialDays=projected.reduce((mask,row)=>mask|1<<row.dayIndex,0);
 const start=projected[0]?minute(projected[0].start):editing?.value.startMinute??900;
 const durationHint=editing?.value.durationMinutes??Math.min(240,Math.max(15,duration));
 const end=(start+durationHint)%1440;
 const [days,setDays]=useState(initialDays),[weekly,setWeekly]=useState(editing?.value.repeatWeekly??true),[error,setError]=useState('');
 const [until,setUntil]=useState(editing?.value.endsOn&&editing.value.endsOn>=today?editing.value.endsOn:defaultEnd);
 const initialDate=projected[0]?.date;
 const [date,setDate]=useState(editing&&!editing.value.repeatWeekly&&initialDate&&initialDate>=today?initialDate:'');
 const [timeTouched,setTimeTouched]=useState(false);
 const intended=!!editing|| (weekly?!!days:!!date||timeTouched);
 useEffect(()=>onIntent(intended),[intended,onIntent]);
 return <form id={formId} className="tcd-rule-fields" noValidate onSubmit={e=>{
   e.preventDefault();
   const save=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='save';
   if(save&&!intended){onApply();return;}
   const draft=new FormData(e.currentTarget),startMinute=minute(formValue(draft,'from')),untilMinute=minute(formValue(draft,'to'));
   const durationMinutes=(untilMinute===0?1440:untilMinute)-startMinute;
   const startsOn=weekly?today:date,endsOn=weekly?until:null;
   const mask=weekly?days:date?dayBit(date):0;
   if(!mask){setError(weekly?'Выберите день недели.':'Выберите дату занятия.');return;}
   if(!Number.isInteger(startMinute)||startMinute<0||startMinute>=1440||startMinute%5||
    !Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>240||durationMinutes%5){
     setError('Выберите время с шагом 5 минут. Продолжительность — от 15 минут до 4 часов.');return;
   }
   if(!startsOn||startsOn<today||startsOn>maxEnd||weekly&&(!endsOn||endsOn<today||endsOn>maxEnd)){
     setError('Выберите дату в течение ближайшего года.');return;
   }
   if(!weekly){
     try {if(Date.parse(localInstant(date+'T'+clock(startMinute)))<=Date.now()){setError('Выберите будущее время.');return;}}
     catch{setError('Это время недоступно. Выберите другое.');return;}
   }
   // An explicit change of local wall time belongs to this viewer's zone.
   // Editing just a legacy rule's end date must keep its original zone and
   // clock fields, so no existing rule is silently reinterpreted.
   const unchangedClock=editing&&weekly&&editing.value.repeatWeekly&&days===initialDays&&startMinute===start&&durationMinutes===durationHint;
   const value:Slot=unchangedClock?{...editing.value,startsOn:editing.value.endsOn===endsOn?editing.value.startsOn:safeDay(Date.now(),editing.value.timeZoneId),endsOn}:
    {repeatWeekly:weekly,daysMask:mask,startMinute,durationMinutes,timeZoneId:localZone,startsOn,endsOn};
   const issue=save?onApply(value):onFill(value);
   setError(issue??'');
   if(!issue&&!save&&!editing){setDays(0);setWeekly(true);setUntil(defaultEnd);setDate('');setTimeTouched(false);}
 }}>
   <fieldset disabled={disabled} className="tcd-rule-inputs tcIn">
    <div className="tcd-row tcRw">
     <button className="tcd-repeat tcd-row tcRw" type="button" role="switch" aria-checked={weekly} onClick={()=>{setWeekly(value=>!value);setError('');}}>
      <svg width="34" height="20" viewBox="0 0 34 20" aria-hidden="true" focusable="false"><rect x=".5" y=".5" width="33" height="19" rx="9.5" stroke="var(--tas-control-border)" fill={weekly?'var(--tas-lesson-accent)':'var(--tas-line)'}/><circle cx={weekly?24:10} cy="10" r="7" fill={weekly?'var(--tas-surface)':'var(--tas-ink)'}/></svg><strong>Повторять еженедельно</strong>
     </button>
     {weekly?<label>Повторять до<input type="date" min={today} max={maxEnd} value={until} onChange={e=>{setUntil(e.target.value);setError('');}} required/></label>:
      <label>Дата занятия<input type="date" min={today} max={maxEnd} value={date} onChange={e=>{setDate(e.target.value);setError('');}} required/></label>}
    </div>
    {weekly?<div className="tcd-row tcRw" role="group" aria-label="Дни недели">
     {weekdays.map(([day,,mask],index)=><button type="button" ref={index===0?firstDay:undefined} key={day} aria-pressed={!!(days&mask)} onClick={()=>{setDays(value=>value^mask);setError('');}}>{day}</button>)}
    </div>:null}
    <div className="tcd-row tcRw tcd-rule-time tcK">
     <label>Начало<input type="time" lang="ru" name="from" step={300} defaultValue={clock(start)} required onChange={()=>{setTimeTouched(true);setError('');}}/></label>
     <label>Конец<input type="time" lang="ru" name="to" step={300} defaultValue={clock(end)} required onChange={()=>{setTimeTouched(true);setError('');}}/></label>
     <button type="submit" value="add">{editing?'Готово':'Добавить слот'}</button>
     {editing?<button type="button" className="tcd-icon tcIc" aria-label="Отменить редактирование слота" onClick={onCancel}><Icon name="close"/></button>:null}
    </div>
   </fieldset>
   {error?<p role="alert">{error}</p>:null}
 </form>;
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
 const trigger=useRef<HTMLButtonElement>(null),firstDay=useRef<HTMLButtonElement>(null),editorHeading=useRef<HTMLHeadingElement>(null);
 const original=useRef<Rule[]>([]);
 const [draft,setDraft]=useState<DraftRule[]|null>(null),[editing,setEditing]=useState<string|null>(null);
 const [overlays,setOverlays]=useState<ReadonlyMap<string,Rule>>(()=>new Map());
 const [note,setNote]=useState(''),[uncertain,setUncertain]=useState(false);
 const [currentIntent,setCurrentIntent]=useState(false),[formVersion,setFormVersion]=useState(0);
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
 const selected=draft?.find(row=>row.key===editing);
 const removed=draft?original.current.filter(rule=>!draft.some(row=>row.base?.id===rule.id)):[];
 const changed=draft?.filter(row=>!row.base||row.edited)??[];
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
 useEffect(()=>{if(draft)firstDay.current?.focus({preventScroll:true});},[!!draft,editing]);
 function closeEditor(){
   if(!form.discard())return;
   if(uncertain){writer.setError('Сначала повторите сохранение: результат ещё не подтверждён.');return;}
   setDraft(null);setEditing(null);setCurrentIntent(false);writer.setError('');
   trigger.current?.focus({preventScroll:true});
 }
 function openEditor(){
   if(draft){closeEditor();return;}
   original.current=activeRules;setDraft(activeRules.map(draftOf));setEditing(null);setNote('');writer.setError('');
 }
 function changeDraft(next:DraftRule[]){
   setDraft(next);form.dirty(next.some(row=>!row.base||row.edited)||original.current.some(rule=>!next.some(row=>row.base?.id===rule.id)));writer.setError('');
 }
 function withSlot(value:Slot):DraftRule[]|string{
   if(!draft)return 'Откройте настройку расписания.';
   if(!slotProjection(value).length)return 'В выбранном сроке нет будущих занятий.';
   if(draft.some(other=>other.key!==editing&&other.value.startsOn===value.startsOn&&other.value.endsOn===value.endsOn&&sameDayOverlap(other.value,value)))
     return 'Занятия пересекаются по времени.';
   return editing?draft.map(row=>row.key===editing?{...row,value,edited:!row.base||JSON.stringify(value)!==JSON.stringify(draftOf(row.base).value)}:row):[...draft,{key:crypto.randomUUID(),value,edited:true}];
 }
 function queue(value:Slot){
   const next=withSlot(value);if(typeof next==='string')return next;
   changeDraft(next);setEditing(null);setCurrentIntent(false);
 }
 function remove(row:DraftRule){
   if(!draft)return;
   changeDraft(draft.filter(entry=>entry.key!==row.key));
   if(editing===row.key)setEditing(null);
   firstDay.current?.focus({preventScroll:true});
 }
 function apply(current?:Slot){
   if(!draft||busy||!permitted)return;
   const next=current?withSlot(current):draft;
   if(typeof next==='string')return next;
   if(editing&&!current)return 'Проверьте время редактируемого слота.';
   const changes:ScheduleChange[]=[
     ...original.current.filter(rule=>!next.some(row=>row.base?.id===rule.id)).map(rule=>({ruleId:rule.id,expectedRevision:rule.revision,remove:true as const})),
     ...next.filter(row=>!row.base||row.edited).map(row=>({...row.value,...(row.base?{ruleId:row.base.id,expectedRevision:row.base.revision}:{})})),
   ];
   if(!changes.length){closeEditor();return;}
   // A valid current row is staged exactly once before the request. The
   // form resets so a lost acknowledgement resubmits that same draft.
   if(current){changeDraft(next);setEditing(null);setCurrentIntent(false);setFormVersion(n=>n+1);}
   setNote('');
   void writer.run(async()=>{
     try{return await transport!.mutation<ScheduleResponse>('classSchedule:'+target.id,'schedule-rules/apply',()=>({classId:target.id,classKind:target.kind,changes}));}
     catch(error){
       const retry=error instanceof Error&&'retrySameRequest' in error&&error.retrySameRequest===true;
       setUncertain(retry);
       if(retry)throw new Error('Не удалось подтвердить сохранение. Повторите с теми же данными.');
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
     form.dirty(false);setUncertain(false);setDraft(null);setEditing(null);
     setNote('Расписание сохранено.');
     trigger.current?.focus({preventScroll:true});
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
   {next&&navigation.lesson?<button className="tas-class-primary tcB" type="button" aria-label="Открыть занятие" title={next.title??undefined} onClick={()=>navigation.lesson?.(next.id,target)}>К занятию</button>:
    !next&&writable&&!draft?<button className="tas-class-primary tcB" type="button" onClick={openEditor}>Настроить расписание</button>:null}
  </section>
  {roster}
  <section className="tcd-panel tcP tcd-schedule tcY" data-tas-surface="" aria-labelledby={editorId+'-title'}>
   <div className="tcd-row tcRw tcd-lessons-toolbar tcBr">
    <h3 id={editorId+'-title'}>Расписание</h3>
    {(writable||draft)&&permitted?<button ref={trigger} className="tcd-row tcRw" type="button"
      aria-expanded={!!draft} aria-controls={draft?editorId:undefined} aria-label="Настроить регулярное расписание"
      disabled={busy} onClick={openEditor}><Icon name="settings"/>Настроить</button>:null}
   </div>
   <div className="tcd-row tcRw tcd-lessons-toolbar tcBr"><p>Постоянные занятия</p>{commonEnd?<p>До {dateText(commonEnd)}</p>:null}</div>
   {!draft&&(groupedDays.length?<ul className="tcd-rule-summary tcW">{groupedDays.map(group=><li key={group.dayIndex}>
    <strong>{group.day}</strong>{group.rows.map(row=><div key={row.ruleId+':'+row.start}>
     <time>{row.interval}</time>{!commonEnd&&row.endsOn?<small>До {dateText(row.endsOn)}</small>:null}
    </div>)}</li>)}</ul>:
     rulesStatus==='ready'?<p>Нет регулярных слотов</p>:rulesNotice)}
   {!draft&&activeRows.length>0&&rulesNotice?<div className="tcd-rule-notice">{rulesNotice}</div>:null}
   {draft&&permitted?<section id={editorId} className="tcd-rule-editor tcE" aria-label="Настройка регулярного расписания" onKeyDown={event=>{
     if(event.key==='Escape'&&!busy){event.stopPropagation();closeEditor();}
   }}>
    <header>
     <h4 ref={editorHeading} tabIndex={-1}>{selected?'Редактировать слот':'Настройка расписания'}</h4>
     <button type="button" className="tcd-icon tcIc" aria-label="Закрыть настройку расписания" onClick={closeEditor} disabled={busy}><Icon name="close"/></button>
    </header>
    <RuleFields key={(editing??'new')+':'+formVersion} formId={editorId+'-fields'} editing={selected} duration={item.saved?.durationMinutes??60}
      onFill={queue} onApply={apply} onIntent={setCurrentIntent} onCancel={()=>{setEditing(null);setCurrentIntent(false);}} disabled={busy||uncertain} firstDay={firstDay}/>
    {draft.length?<ul className="tcd-list tcL tcd-draft-rules tcDr">{draft.map(row=><li key={row.key}>
     <div><strong>{slotLabel(row.value)}</strong>
      {row.value.repeatWeekly?row.value.endsOn?<span>До {dateText(row.value.endsOn)}</span>:null:<span>{dateText(row.value.startsOn)}</span>}</div>
     <div className="tcd-row tcRw">
      <button type="button" className="tcd-icon tcIc" aria-label={'Изменить слот: '+slotLabel(row.value)} disabled={busy||uncertain}
        onClick={()=>setEditing(row.key)}><Icon name="edit"/></button>
      <button type="button" className="tcd-icon tcIc" aria-label={'Убрать слот: '+slotLabel(row.value)} disabled={busy||uncertain}
        onClick={()=>remove(row)}><Icon name="trash"/></button>
     </div>
    </li>)}</ul>:null}
    {removed.length>0?<p>Уже созданные занятия сохранятся.</p>:null}
    {writer.error?<p role="alert">{writer.error}</p>:null}
    <button type="submit" form={editorId+'-fields'} value="save" className="tas-class-primary tcB" disabled={busy||!currentIntent&&!changed.length&&!removed.length}>{busy?'Сохраняем…':'Сохранить'}</button>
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
  {onAssign||onRepresentatives?<section className="tcd-panel tcP tcd-quick tcQ" data-tas-surface="" aria-label="Быстрые действия">
   <h3>Быстрые действия</h3>
   <ul className="tcd-list tcL">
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
