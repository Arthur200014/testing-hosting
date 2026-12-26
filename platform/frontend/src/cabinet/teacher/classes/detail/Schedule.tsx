import {useEffect,useId,useRef,useState} from 'react';
import type {FormEvent,ReactNode,Ref} from 'react';
import type {IconName} from '../../../shared/Icon';
import {Icon} from '../../../shared/Icon';
// @ts-expect-error Share the existing calendar date projection.
import {calendarDay,calendarTime,shiftCalendarDay} from '../../../../../../teacher-calendar.mjs';
import type {
 TeacherLessonView,TeacherPeriodCandidate,TeacherPeriodPlanResponse,TeacherPeriodPreviewRequest,
 TeacherScheduleRuleUpdateRequest,TeacherScheduleRuleView,
} from '../../../../../../contracts/teacher-read.generated';
import {Sheet} from '../Sheet.js';
import type {ClassCard,ClassTarget} from '../types.js';
import type {ClassDetailTransport,ClassDetailWrites,DetailNavigation} from './contract.js';
import {formValue,moscowLabel} from './contract.js';
import {refresh,useWrite} from './shared.js';
import type {FormControl} from './shared.js';

const weekdays=[['Пн',1],['Вт',2],['Ср',4],['Чт',8],['Пт',16],['Сб',32],['Вс',64]] as const;
const MOSCOW='Europe/Moscow';
function validZone(zone:string) {
 try {new Intl.DateTimeFormat('ru-RU',{timeZone:zone});return !!zone&&zone.length<=64;}catch{return false;}
}
const clock=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const minute=(value:string)=>/^\d{2}:\d{2}$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
type RuleInput=Omit<TeacherScheduleRuleUpdateRequest,'expectedRevision'>;
type DraftRule={key:string;base?:TeacherScheduleRuleView;value:RuleInput};
function ruleLabel(rule:RuleInput) {
 const days=weekdays.filter(([,bit])=>rule.daysMask&bit).map(([name])=>name).join(', ');
 return days+' '+clock(rule.startMinute)+'–'+clock(rule.startMinute+rule.durationMinutes);
}
const zoneLabel=(rule:RuleInput)=>rule.timeZoneId===MOSCOW?'МСК':rule.timeZoneId;
function planningTarget(item:ClassCard) {
 return {classId:item.target?.id,classKind:item.target?.kind,memberIds:item.members.filter(x=>x.approved).map(x=>x.membershipId)};
}
const changedRule=({base,value}:DraftRule)=>!base||base.daysMask!==value.daysMask||
 base.startMinute!==value.startMinute||base.durationMinutes!==value.durationMinutes||
 base.isActive!==value.isActive||base.timeZoneId!==value.timeZoneId;
const ruleCompare=(a:RuleInput,b:RuleInput)=>
 weekdays.findIndex(([,bit])=>!!(a.daysMask&bit))-weekdays.findIndex(([,bit])=>!!(b.daysMask&bit))||a.startMinute-b.startMinute;
const draftOf=(rule:TeacherScheduleRuleView):DraftRule=>({key:rule.id,base:rule,value:rule});
const overlap=(a:RuleInput,b:RuleInput)=>a.daysMask&b.daysMask&&
 a.startMinute<b.startMinute+b.durationMinutes&&b.startMinute<a.startMinute+a.durationMinutes;
const conflicting=(a:RuleInput,b:RuleInput)=>a.isActive&&b.isActive&&(a.timeZoneId!==b.timeZoneId||!!overlap(a,b));

function RuleFields({editing,activeZone,canChooseZone,duration,onFill,onCancel,disabled,locked,firstDay}:{
 editing?:DraftRule;activeZone?:string;canChooseZone:boolean;duration:number;onFill:(value:RuleInput)=>string|void;onCancel:()=>void;
 disabled:boolean;locked?:boolean;firstDay:Ref<HTMLButtonElement>;
}) {
 const [days,setDays]=useState(editing?.value.daysMask??0),[error,setError]=useState(''),[chooseZone,setChooseZone]=useState(false);
 const zone=editing?.value.timeZoneId??activeZone??MOSCOW;
 const start=editing?.value.startMinute??900,end=(start+(editing?.value.durationMinutes??Math.min(240,Math.max(15,duration))))%1440;
 return <form className="tcd-rule-fields" onSubmit={e=>{
    e.preventDefault();
    const draft=new FormData(e.currentTarget),startMinute=minute(formValue(draft,'from')),until=minute(formValue(draft,'to'));
    const durationMinutes=(until===0?1440:until)-startMinute;
    if(!days){setError('Выберите день недели.');return;}
    if(!Number.isInteger(startMinute)||startMinute<0||startMinute>=1440||startMinute%5||
        !Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>240||durationMinutes%5){
      setError('Выберите время с шагом 5 минут. Слот должен длиться от 15 минут до 4 часов и закончиться не позже полуночи.');return;
    }
    const timeZoneId=canChooseZone&&chooseZone?formValue(draft,'timeZone'):zone;
    if(!validZone(timeZoneId)&&timeZoneId!==editing?.base?.timeZoneId){setError('Укажите часовой пояс, например Europe/Moscow.');return;}
    const value={daysMask:days,startMinute,durationMinutes,timeZoneId,isActive:editing?.value.isActive??true};
    const issue=onFill(value);setError(issue??'');
    if(!issue&&!editing){setDays(0);setChooseZone(false);}
 }}>
   <fieldset disabled={disabled||locked} className="tcd-rule-inputs tcIn">
    <div className="tcd-row tcRw" role="group" aria-label="Дни недели">
     {weekdays.map(([day,mask],index)=><button type="button" ref={index===0?firstDay:undefined} key={day} aria-pressed={!!(days&mask)} onClick={()=>{setDays(value=>value^mask);setError('');}}>{day}</button>)}
    </div>
    <div className="tcd-row tcRw tcd-rule-time tcK">
     <label>Начало<input type="time" name="from" step={300} defaultValue={clock(start)} required onChange={()=>setError('')}/></label>
     <label>Конец<input type="time" name="to" step={300} defaultValue={clock(end)} required onChange={()=>setError('')}/></label>
     <button type="submit">{editing?'Готово':'Добавить'}</button>
     {editing?<button type="button" className="tcd-icon tcIc" aria-label="Отменить редактирование слота" onClick={onCancel}><Icon name="close"/></button>:null}
    </div>
    <div className="tcd-row tcRw">
     {canChooseZone?<button type="button" aria-expanded={chooseZone} onClick={()=>setChooseZone(x=>!x)}>Время: {zone===MOSCOW?'МСК':zone}</button>:
      <span className="tcd-rule-zone tcTz">Время: {zone===MOSCOW?'МСК':zone}</span>}
     {canChooseZone&&chooseZone?<label>Часовой пояс<input name="timeZone" maxLength={64} defaultValue={zone} required/></label>:null}
    </div>
   </fieldset>
   {error?<p role="alert">{error}</p>:null}
 </form>;
}

type PeriodReceipt={requestId:string;period:TeacherPeriodPreviewRequest;candidates:TeacherPeriodCandidate[]};
const weekDate=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'short'});
const shortDate=(value:string)=>weekDate.format(new Date(value+'T12:00:00Z'));
function Period({target,writes,close,changed,form,timeZone}:{target:ClassTarget;writes:ClassDetailWrites;close:()=>void;changed:()=>void;form:FormControl;timeZone:string}){
 const [mode,setMode]=useState<'week'|'period'|'count'>(()=>validZone(timeZone)?'week':'period');
 const [preview,setPreview]=useState<PeriodReceipt|null>(null),[saved,setSaved]=useState<TeacherPeriodPlanResponse|null>(null);
 const [confirm,setConfirm]=useState(false);
 const writer=useWrite(form.busy);
 const weekly=validZone(timeZone);
 const today=calendarDay(Date.now(),weekly?timeZone:MOSCOW),defaultTo=shiftCalendarDay(today,30);
 const weekday=(new Date(today+'T12:00:00Z').getUTCDay()+6)%7;
 const [week,setWeek]=useState(weekday===6?1:0);
 const weekStart=shiftCalendarDay(today,week*7-weekday),weekEnd=shiftCalendarDay(weekStart,6);
 // Previewing a complete calendar week must not create today's elapsed slots.
 const fromWeek=week===0?shiftCalendarDay(today,1):weekStart;
 function reset(){setPreview(null);setSaved(null);setConfirm(false);writer.setError('');}
 function select(next:typeof mode){setMode(next);reset();}
 function shiftWeek(delta:number){setWeek(value=>value+delta);reset();}
 function request(e:FormEvent<HTMLFormElement>) {
   e.preventDefault();
   const d=new FormData(e.currentTarget);
   const from=mode==='week'?fromWeek:mode==='count'?today:formValue(d,'from');
   const to=mode==='week'?weekEnd:mode==='count'?today:formValue(d,'to');
   const count=mode==='count'?Number(formValue(d,'count')):null;
   const interval=(Date.parse(to)-Date.parse(from))/86_400_000;
   if(!Number.isFinite(interval)||interval<0||interval>30||(count!==null&&(!Number.isInteger(count)||count<1||count>31))){
     writer.setError('Укажите 1–31 слот либо период не длиннее 31 дня.');return;
   }
   const period={classId:target.id,classKind:target.kind,from,to,count};
   setPreview(null);setSaved(null);setConfirm(false);
   void writer.run(()=>writes.previewSchedulePeriod(period),candidates=>{setPreview({requestId:crypto.randomUUID(),period,candidates});form.dirty(false);});
 }
 const newCount=preview?.candidates.filter(x=>!x.existingLessonIds.length).length??0;
 return <Sheet title="Запланировать несколько занятий" busy={writer.busy} onClose={close}>
   <div role="group" aria-label="Режим планирования" className="tcd-row tcRw">
     <button type="button" disabled={writer.busy||!weekly} aria-pressed={mode==='week'} onClick={()=>select('week')}>На неделю</button>
     <button type="button" disabled={writer.busy} aria-pressed={mode==='period'} onClick={()=>select('period')}>Период</button>
     <button type="button" disabled={writer.busy} aria-pressed={mode==='count'} onClick={()=>select('count')}>Количество</button>
   </div>
   <p>{mode==='week'?'Дни и время возьмём из регулярного расписания. ':'Уже созданные занятия будут пропущены.'}</p>
   <form className="tas-class-detail-form tcF" onSubmit={request} onChange={()=>{setPreview(null);setSaved(null);setConfirm(false);form.dirty(true);}}>
    <fieldset disabled={writer.busy}>
      {mode==='week'?<div className="tcd-row tcRw">
       <button className="tcd-icon tcIc" type="button" aria-label="Предыдущая неделя" disabled={week<=(weekday===6?1:0)} onClick={()=>shiftWeek(-1)}><Icon name="left"/></button>
       <strong aria-live="polite">{shortDate(fromWeek)} – {shortDate(weekEnd)}</strong>
       <button className="tcd-icon tcIc" type="button" aria-label="Следующая неделя" onClick={()=>shiftWeek(1)}><Icon name="right"/></button>
      </div>:mode==='count'?<label>Количество слотов<input type="number" name="count" min={1} max={31} step={1} autoFocus required/></label>:
      <div className="tcd-form-columns tcCl"><label>С<input name="from" type="date" defaultValue={today} autoFocus required/></label><label>По<input name="to" type="date" defaultValue={defaultTo} required/></label></div>}
      <button type="submit">{writer.busy&&!preview?'Загружаем…':'Показать слоты'}</button>
    </fieldset>
   </form>
   {preview?<><p>Новых слотов: {newCount}. Уже есть: {preview.candidates.length-newCount}.</p>
    {preview.candidates.length?<ul className="tcd-list tcL">{preview.candidates.slice(0,100).map((x,i)=><li key={x.ruleId+':'+x.lessonAt+':'+i}>
      <strong>{moscowLabel(x.lessonAt)}</strong><span>{x.durationMinutes} мин · {x.existingLessonIds.length?'Уже есть занятие':'Новый слот'}</span>
    </li>)}</ul>:<p>В этом периоде нет действующих слотов.</p>}
    {preview.candidates.length>100?<p>Показаны первые 100 слотов. Будут обработаны все слоты предпросмотра.</p>:null}
    {saved?<p role="status">Создано занятий: {saved.createdLessonIds.length}. Пропущено: {saved.skippedCount}.</p>:null}
    {!saved&&newCount>0?<>{confirm?<p role="status">Будут созданы занятия из всех новых слотов этого предпросмотра.</p>:null}
      <button type="button" className="tas-class-primary tcB" disabled={writer.busy} onClick={()=>{
        if(!confirm){setConfirm(true);return;}
        void writer.run(()=>writes.saveSchedulePeriod({requestId:preview.requestId,period:preview.period,expectedCandidates:preview.candidates}),
          result=>{setSaved(result);setConfirm(false);form.dirty(false);changed();});
      }}>{writer.busy?'Сохраняем…':confirm?'Подтвердить создание':'Создать занятия'}</button>
    </>:null}
   </>:null}
   {writer.error?<p role="alert">{writer.error}</p>:null}
 </Sheet>;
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
const dateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:MOSCOW,day:'numeric',month:'long'});
const weekdayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:MOSCOW,weekday:'short'});
const dayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:MOSCOW,day:'numeric'});
function dateLabel(lesson:TeacherLessonView){return dateFormat.format(new Date(lesson.lessonAt));}
function intervalLabel(lesson:TeacherLessonView){
 const start=Date.parse(lesson.lessonAt),duration=Math.max(0,...lesson.participants.map(p=>Number(p.durationMinutes)||0));
 const end=start+duration*60000;
 return calendarTime(start,MOSCOW)+(duration?'–'+calendarTime(end,MOSCOW)+(calendarDay(start,MOSCOW)!==calendarDay(end,MOSCOW)?' (+1 день)':''):'');
}
function QuickAction({icon,tone,label,accessible,onClick,secondary,disabled=false}:{
 icon:IconName;tone:'lesson'|'review'|'results';label:string;accessible?:string;onClick:()=>void;secondary?:()=>void;disabled?:boolean;
}){
 return <li><button type="button" className="tcd-row tcRw tcd-lessons-toolbar tcBr" aria-label={accessible??label} onClick={onClick} disabled={disabled}>
  <span className="tcd-row tcRw"><i data-tas-tone={tone}><Icon name={icon}/></i>{label}</span><Icon name="open"/>
 </button>{secondary?<button type="button" aria-label="Разовое занятие" onClick={secondary}>Разовое</button>:null}</li>;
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

export function ClassSchedule({item,lessons,rules,navigation,transport,writes,allow,rulesStatus,rulesNotice,onRefresh,form,onAssign,onRepresentatives,roster}:
 {item:ClassCard;lessons:readonly TeacherLessonView[];rules:readonly TeacherScheduleRuleView[];navigation:DetailNavigation;
  transport?:ClassDetailTransport;writes?:ClassDetailWrites;allow:boolean;rulesStatus:'ready'|'loading'|'unavailable';rulesNotice?:ReactNode;
  onRefresh?:(keys:readonly string[])=>void|Promise<void>;form:FormControl;onAssign?:()=>void;onRepresentatives?:()=>void;roster:ReactNode}) {
 const target=item.target!, editorId=useId();
 const trigger=useRef<HTMLButtonElement>(null),firstDay=useRef<HTMLButtonElement>(null),editorHeading=useRef<HTMLHeadingElement>(null);
 const [draft,setDraft]=useState<DraftRule[]|null>(null),[editing,setEditing]=useState<string|null>(null);
 const [overlays,setOverlays]=useState<ReadonlyMap<string,TeacherScheduleRuleView>>(()=>new Map());
 const [periodOpen,setPeriodOpen]=useState(false),[note,setNote]=useState('');
 const [historyOpen,setHistoryOpen]=useState(false),[futureOpen,setFutureOpen]=useState(false);
 const [historyKind,setHistoryKind]=useState<HistoryKind|null>(null);
 const [uncertainCreate,setUncertainCreate]=useState<string|null>(null);
 const writer=useWrite(form.busy), permitted=allow&&!item.archived&&!!writes&&!!transport;
 const retained=new Map(rules.map(x=>[x.id,x]));
 for(const [id,value] of overlays)if((retained.get(id)?.revision??0)<value.revision)retained.set(id,value);
 const localRules=[...retained.values()].sort(ruleCompare),activeRules=localRules.filter(x=>x.isActive);
 const draftActive=draft?.filter(row=>row.value.isActive)??[],selected=draft?.find(row=>row.key===editing);
 const pending=draft?.filter(changedRule)??[];
 const busy=writer.busy;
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
 function closeEditor() {
   if(!form.discard())return;
   setDraft(null);setEditing(null);setUncertainCreate(null);writer.setError('');
   trigger.current?.focus({preventScroll:true});
 }
 function changeDraft(next:DraftRule[]){
   setDraft(next);form.dirty(next.some(changedRule));writer.setError('');
 }
 function queue(value:RuleInput) {
   if(!draft)return;
   if(draft.some(other=>other.key!==editing&&conflicting(other.value,value)))
     return 'Слот пересекается с другим или указан в другом часовом поясе.';
   changeDraft(editing?draft.map(row=>row.key===editing?{...row,value}:row):[...draft,{key:crypto.randomUUID(),value}]);
   setEditing(null);
 }
 function toggle(row:DraftRule) {
   if(!draft)return;
   const value={...row.value,isActive:!row.value.isActive};
   if(draft.some(other=>other.key!==row.key&&conflicting(other.value,value))){
     writer.setError('Этот слот пересекается с другим или указан в другом часовом поясе.');return;
   }
   changeDraft(row.base?draft.map(entry=>entry.key===row.key?{...entry,value}:entry):draft.filter(entry=>entry.key!==row.key));
   if(editing===row.key)setEditing(null);
   firstDay.current?.focus({preventScroll:true});
 }
 function apply(){
   if(!draft||!pending.length||busy||!permitted||editing)return;
   setNote('');
   // Rule endpoints are individually atomic. Process safe changes first, and
   // commit each acknowledgement locally so a retry never repeats them.
   void writer.run(async()=>{
     const live=new Map(localRules.map(rule=>[rule.id,rule]));
     const todo=[...pending];let done=0,retryKey=uncertainCreate;
     try {
       while(todo.length) {
         const index=retryKey?todo.findIndex(row=>row.key===retryKey):todo.findIndex(row=>!row.value.isActive||
           [...live.values()].every(rule=>rule.id===row.base?.id||!conflicting(rule,row.value)));
         if(index<0)throw new Error('Для такого изменения сначала уберите пересекающиеся слоты и примените изменения.');
         const row=todo.splice(index,1)[0],base=row.base;
         let value:TeacherScheduleRuleView;
         if(base) value=row.value.isActive||!base.isActive?
             await writes!.updateScheduleRule(base.id,{...row.value,expectedRevision:base.revision}):
             await writes!.disableScheduleRule(base.id,{expectedRevision:base.revision});
         else {
           try {
             value=await transport!.mutation<TeacherScheduleRuleView>('classRule:'+target.id+':'+row.key,'schedule-rules',()=>({...row.value,classId:target.id,classKind:target.kind}));
           }catch(error){
             // The existing controller keeps its requestId if the result is
             // uncertain. Keep draft key + payload until that request resolves.
             const uncertain=error instanceof Error&&'retrySameRequest' in error&&error.retrySameRequest===true;
             setUncertainCreate(uncertain?row.key:null);
             if(uncertain)throw new Error('Не удалось подтвердить сохранение. Нажмите «Применить» ещё раз или закройте и проверьте расписание.');
             throw error;
           }
           retryKey=null;setUncertainCreate(null);
         }
         if(value.classId!==target.id||value.classKind!==target.kind||base&&value.id!==base.id)
           throw new Error('Сервер вернул слот другого класса.');
         live.set(value.id,value);done++;
         setOverlays(previous=>new Map(previous).set(value.id,value));
         setDraft(previous=>previous?.map(entry=>entry.key===row.key?draftOf(value):entry)??null);
       }
     } catch(error) {
       const conflict=error instanceof Error&&'status' in error&&error.status===409;
       if(done||conflict)refresh(['scheduleRules'],onRefresh);
       throw new Error((done?'Часть изменений сохранена. ':'')+(conflict?'Расписание изменилось. Закройте настройку и проверьте актуальные слоты.':error instanceof Error?error.message:'Не удалось сохранить расписание.'));
     }
     return done;
   },()=>{
     form.dirty(false);setNote('Расписание обновлено.');
     editorHeading.current?.focus({preventScroll:true});refresh(['scheduleRules'],onRefresh);
   });
 }
 const canWeekly=permitted&&activeRules.length>0,canSingle=allow&&!item.archived&&!!navigation.schedule;
 const plan=()=>{if(canWeekly){if(form.discard())setPeriodOpen(true);}else if(canSingle&&form.discard())navigation.schedule?.(planningTarget(item));};
 const single=()=>{if(form.discard())navigation.schedule?.(planningTarget(item));};
 const planName=canWeekly?'+ Запланировать занятия':'+ Запланировать занятие';
 return <>
  <section className="tcd-panel tcP tcd-next tcN tcd-row tcRw tcd-lessons-toolbar tcBr" data-tas-tone="lesson" aria-label="Занятия класса" data-lesson-id={next?.id}>
   {next?<div className="tcd-date tcA" aria-hidden="true"><span>{weekdayFormat.format(new Date(next.lessonAt))}</span><strong>{dayFormat.format(new Date(next.lessonAt))}</strong></div>:null}
   <div>
    <h3>Ближайшее занятие</h3>
    {next?<><time dateTime={next.lessonAt}>{intervalLabel(next)}</time><p>{dateLabel(next)} · МСК</p></>:<p>Нет запланированных занятий</p>}
   </div>
   {next&&navigation.lesson?<button className="tas-class-primary tcB" type="button" aria-label="Открыть занятие" title={next.title??undefined} onClick={()=>navigation.lesson?.(next.id,target)}>К занятию</button>:
    !next&&(canWeekly||canSingle)?<button className="tas-class-primary tcB" type="button" aria-label={planName} onClick={plan} disabled={!!draft&&canWeekly}>Запланировать</button>:null}
  </section>
  {roster}
  <section className="tcd-panel tcP tcd-schedule tcY" data-tas-surface="" aria-labelledby={editorId+'-title'}>
   <div className="tcd-row tcRw tcd-lessons-toolbar tcBr">
    <h3 id={editorId+'-title'}>Расписание</h3>
    {permitted&&(rulesStatus==='ready'||draft)?<button ref={trigger} className="tcd-row tcRw" type="button"
      aria-expanded={!!draft} aria-controls={draft?editorId:undefined} aria-label="Настроить регулярное расписание"
      disabled={busy} onClick={()=>{
        if(draft){closeEditor();return;}
        setNote('');setDraft(localRules.map(draftOf));
      }}><Icon name="settings"/>Настроить</button>:null}
   </div>
   <p>Постоянные занятия</p>
   {activeRules.length?<ul className="tcd-rule-summary tcW">{activeRules.map(rule=><li key={rule.id}><strong>{ruleLabel(rule)}</strong>{rule.timeZoneId!==MOSCOW?<span>{zoneLabel(rule)}</span>:null}</li>)}</ul>:
     rulesStatus==='ready'?<p>Нет регулярных слотов</p>:rulesNotice}
   {activeRules.length&&rulesNotice?<div className="tcd-rule-notice">{rulesNotice}</div>:null}
   {draft&&permitted?<section id={editorId} className="tcd-rule-editor tcE" aria-label="Настройка регулярного расписания" onKeyDown={event=>{
     if(event.key==='Escape'&&!busy){event.stopPropagation();closeEditor();}
   }}>
    <header>
     <h4 ref={editorHeading} tabIndex={-1}>{selected?'Редактировать слот':'Настройка расписания'}</h4>
     <button type="button" className="tcd-icon tcIc" aria-label="Закрыть настройку расписания" onClick={closeEditor} disabled={busy}><Icon name="close"/></button>
    </header>
    <RuleFields key={editing??'new'} editing={selected} activeZone={draftActive[0]?.value.timeZoneId??localRules[0]?.timeZoneId}
      canChooseZone={!draftActive.some(row=>row.key!==editing)} duration={item.saved?.durationMinutes??60}
      onFill={queue} onCancel={()=>setEditing(null)} disabled={busy} locked={!!uncertainCreate} firstDay={firstDay}/>
    {draft.length?<ul className="tcd-list tcL tcd-draft-rules tcDr">{[...draft].sort((a,b)=>ruleCompare(a.value,b.value)).map(row=><li key={row.key}>
     <div><strong>{ruleLabel(row.value)}</strong>
      {!row.value.isActive?<span>{row.base?.isActive?'Будет отключён':'Отключён'}</span>:!row.base?<span>Новый слот</span>:null}</div>
     <div className="tcd-row tcRw">
      {row.value.isActive?<button type="button" className="tcd-icon tcIc" aria-label={'Изменить слот: '+ruleLabel(row.value)} disabled={busy||!!uncertainCreate}
        onClick={()=>setEditing(row.key)}><Icon name="edit"/></button>:null}
      <button type="button" className="tcd-icon tcIc" aria-label={(row.value.isActive?'Убрать слот: ':'Вернуть слот: ')+ruleLabel(row.value)}
        disabled={busy||!!uncertainCreate} onClick={()=>toggle(row)}><Icon name={row.value.isActive?'trash':'refresh'}/></button>
     </div>
    </li>)}</ul>:null}
    {pending.some(row=>row.base?.isActive&&!row.value.isActive)?<p>Уже запланированные занятия сохранятся.</p>:null}
    {writer.error?<p role="alert">{writer.error}</p>:null}
    {pending.length?<button type="button" className="tas-class-primary tcB" disabled={busy||!!editing} onClick={apply}>{busy?'Сохраняем…':'Применить'}</button>:null}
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
  {(next&&(canWeekly||canSingle)||canWeekly&&canSingle||onAssign||onRepresentatives)?<section className="tcd-panel tcP tcd-quick tcQ" data-tas-surface="" aria-label="Быстрые действия">
   <h3>Быстрые действия</h3>
   <ul className="tcd-list tcL">
    {next&&(canWeekly||canSingle)?<QuickAction icon="calendar" tone="lesson" label="Запланировать" accessible={planName} onClick={plan} secondary={canWeekly&&canSingle?single:undefined} disabled={!!draft&&canWeekly}/>:null}
    {!next&&canWeekly&&canSingle?<QuickAction icon="calendar" tone="lesson" label="Разовое занятие" onClick={single}/>:null}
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
   {periodOpen&&permitted?<Period target={target} writes={writes!} timeZone={activeRules[0]?.timeZoneId??MOSCOW} changed={()=>refresh(['lessons','lessonTopicSets'],onRefresh)} form={form}
     close={()=>form.discard()&&setPeriodOpen(false)}/>:null}
 </>;
}
