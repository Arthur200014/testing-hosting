import {useId,useState} from 'react';
import type {FormEvent} from 'react';
import type {
 TeacherLessonView,TeacherPeriodCandidate,TeacherPeriodPlanResponse,TeacherPeriodPreviewRequest,
 TeacherScheduleRuleUpdateRequest,TeacherScheduleRuleView,
} from '../../../../../../contracts/teacher-read.generated';
import {Sheet} from '../Sheet.js';
import type {ClassCard,ClassTarget} from '../types.js';
import type {ClassDetailTransport,ClassDetailWrites,DetailNavigation} from './contract.js';
import {formValue,moscowDay,moscowLabel} from './contract.js';
import {DetailPanel,refresh,useWrite} from './shared.js';
import type {FormControl} from './shared.js';

const weekdays=[['Пн',1],['Вт',2],['Ср',4],['Чт',8],['Пт',16],['Сб',32],['Вс',64]] as const;
const zones=['Europe/Moscow','Europe/Berlin','UTC','Asia/Yekaterinburg','Asia/Novosibirsk','Asia/Omsk','Asia/Krasnoyarsk','Asia/Irkutsk','Asia/Vladivostok'];
const clock=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
const nowStamp=()=>Date.now();
export function ruleLabel(r:TeacherScheduleRuleView){
 const days=weekdays.filter(([,bit])=>r.daysMask&bit).map(([name])=>name).join(' · ');
 return days+' · '+clock(r.startMinute)+'–'+clock(r.startMinute+r.durationMinutes);
}
export function Upcoming({item,lessons,navigation,changeTab}:{item:ClassCard;lessons:readonly TeacherLessonView[];navigation:DetailNavigation;changeTab:()=>void}){
 const now=nowStamp(),next=[...lessons].filter(x=>!x.completedAt&&Date.parse(x.lessonAt)>=now).sort((a,b)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt))[0];
 const target=item.target!;
 return <DetailPanel title="Ближайшее занятие" action={next&&navigation.lesson
  ?<button className="tas-class-primary" type="button" onClick={()=>navigation.lesson?.(next.id,target)}>Открыть занятие</button>
  :!item.archived&&navigation.schedule?<button className="tas-class-primary" type="button" onClick={()=>navigation.schedule?.(planningTarget(item))}>Запланировать</button>:null}>
   <p>{next?moscowLabel(next.lessonAt):'Пока не запланировано.'}</p>
   <button type="button" onClick={changeTab}>Расписание класса ↗</button>
 </DetailPanel>;
}
function planningTarget(item:ClassCard) {
 return {classId:item.target?.id,classKind:item.target?.kind,memberIds:item.members.filter(x=>x.approved).map(x=>x.membershipId)};
}

type RuleInput=Omit<TeacherScheduleRuleUpdateRequest,'expectedRevision'>;
function RuleEditor({previous,item,onSave,form}:{previous:TeacherScheduleRuleView|null;item:ClassCard;onSave:(value:RuleInput)=>Promise<TeacherScheduleRuleView>;form:FormControl}){
 const zoneId=useId(), writer=useWrite(form.busy);
 return <form className="tas-class-detail-form" onChange={()=>form.dirty(true)} onSubmit={(e)=>{
   e.preventDefault();
   const draft=new FormData(e.currentTarget), daysMask=draft.getAll('weekday').reduce<number>((sum,value)=>sum|Number(value),0);
   const start=formValue(draft,'time').split(':').map(Number), startMinute=start[0]*60+start[1],durationMinutes=Number(formValue(draft,'duration'));
   const timeZoneId=formValue(draft,'timeZone');
   if(!daysMask||!Number.isInteger(startMinute)||startMinute<0||startMinute>=1440||startMinute%5||
     !Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>240||durationMinutes%5||startMinute+durationMinutes>1440||
     !timeZoneId||timeZoneId.length>64){writer.setError('Отметьте дни. Проверьте начало, длительность и часовой пояс. Слот должен закончиться не позже полуночи.');return;}
   void writer.run(()=>onSave({daysMask,startMinute,durationMinutes,timeZoneId,isActive:draft.has('active')}),()=>form.dirty(false));
 }}>
   <fieldset disabled={writer.busy}>
     <legend>{previous?'Изменить слот':'Добавить слот'}</legend>
     <div className="tas-detail-days" role="group" aria-label="Дни недели">{weekdays.map(([day,mask])=><label key={day}>
       <input type="checkbox" name="weekday" value={mask} defaultChecked={!!((previous?.daysMask??0)&mask)}/>{day}
     </label>)}</div>
     <div className="tas-detail-form-columns">
       <label>Начало<input type="time" name="time" step={300} defaultValue={clock(previous?.startMinute??900)} required/></label>
       <label>Длительность, мин<input type="number" name="duration" min={15} max={240} step={5} defaultValue={previous?.durationMinutes??item.saved?.durationMinutes??60} required/></label>
       <label>Часовой пояс<input name="timeZone" list={zoneId} maxLength={64} defaultValue={previous?.timeZoneId??'Europe/Moscow'} required/>
        <datalist id={zoneId}>{zones.map(zone=><option key={zone} value={zone}/>)}</datalist></label>
     </div>
     <label className="tas-detail-check"><input type="checkbox" name="active" defaultChecked={previous?.isActive??true}/>Активен</label>
     {writer.error?<p role="alert">{writer.error}</p>:null}
     <button className="tas-class-primary" disabled={writer.busy} type="submit">{writer.busy?'Сохраняем…':'Сохранить слот'}</button>
   </fieldset>
 </form>;
}
type PeriodReceipt={requestId:string;period:TeacherPeriodPreviewRequest;candidates:TeacherPeriodCandidate[]};
function Period({target,writes,close,changed,form}:{target:ClassTarget;writes:ClassDetailWrites;close:()=>void;changed:()=>void;form:FormControl}){
 const [mode,setMode]=useState<'period'|'count'>('period');
 const [preview,setPreview]=useState<PeriodReceipt|null>(null),[saved,setSaved]=useState<TeacherPeriodPlanResponse|null>(null);
 const [confirm,setConfirm]=useState(false);
 const writer=useWrite(form.busy);
 const today=moscowDay(), defaultTo=moscowDay(Date.now()+30*86_400_000);
 function request(e:FormEvent<HTMLFormElement>) {
   e.preventDefault();
   const d=new FormData(e.currentTarget), from=mode==='count'?today:formValue(d,'from'), to=mode==='count'?today:formValue(d,'to');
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
   <div role="group" aria-label="Режим планирования" className="tas-detail-row">
     <button type="button" disabled={writer.busy} aria-pressed={mode==='period'} onClick={()=>{setMode('period');setPreview(null);setSaved(null);setConfirm(false);}}>Период</button>
     <button type="button" disabled={writer.busy} aria-pressed={mode==='count'} onClick={()=>{setMode('count');setPreview(null);setSaved(null);setConfirm(false);}}>Количество</button>
   </div>
   <p>Проверьте слоты. Уже созданные занятия будут пропущены. Время в предпросмотре московское.</p>
   <form className="tas-class-detail-form" onSubmit={request} onChange={()=>{setPreview(null);setSaved(null);setConfirm(false);form.dirty(true);}}>
    <fieldset disabled={writer.busy}>
      {mode==='count'?<label>Количество слотов<input type="number" name="count" min={1} max={31} step={1} autoFocus required/></label>:
      <div className="tas-detail-form-columns"><label>С<input name="from" type="date" defaultValue={today} autoFocus required/></label><label>По<input name="to" type="date" defaultValue={defaultTo} required/></label></div>}
      <button type="submit">{writer.busy&&!preview?'Загружаем…':'Показать слоты'}</button>
    </fieldset>
   </form>
   {preview?<><p>Новых слотов: {newCount}. Уже есть: {preview.candidates.length-newCount}.</p>
    {preview.candidates.length?<ul className="tas-detail-list">{preview.candidates.slice(0,100).map((x,i)=><li key={x.ruleId+':'+x.lessonAt+':'+i}>
      <strong>{moscowLabel(x.lessonAt)}</strong><span>{x.durationMinutes} мин · {x.existingLessonIds.length?'Уже есть занятие':'Новый слот'}</span>
    </li>)}</ul>:<p>В этом периоде нет действующих слотов.</p>}
    {preview.candidates.length>100?<p>Показаны первые 100 слотов. Будут обработаны все слоты предпросмотра.</p>:null}
    {saved?<p role="status">Создано занятий: {saved.createdLessonIds.length}. Пропущено: {saved.skippedCount}.</p>:null}
    {!saved&&newCount>0?<>{confirm?<p role="status">Будут созданы занятия из всех новых слотов этого предпросмотра.</p>:null}
      <button type="button" className="tas-class-primary" disabled={writer.busy} onClick={()=>{
        if(!confirm){setConfirm(true);return;}
        void writer.run(()=>writes.saveSchedulePeriod({requestId:preview.requestId,period:preview.period,expectedCandidates:preview.candidates}),
          result=>{setSaved(result);setConfirm(false);form.dirty(false);changed();});
      }}>{writer.busy?'Сохраняем…':confirm?'Подтвердить создание':'Создать занятия'}</button>
    </>:null}
   </>:null}
   {writer.error?<p role="alert">{writer.error}</p>:null}
 </Sheet>;
}

export function ClassSchedule({item,lessons,rules,navigation,transport,writes,allow,rulesStatus,onRefresh,form}:
 {item:ClassCard;lessons:readonly TeacherLessonView[];rules:readonly TeacherScheduleRuleView[];navigation:DetailNavigation;
  transport?:ClassDetailTransport;writes?:ClassDetailWrites;allow:boolean;rulesStatus:'ready'|'loading'|'unavailable';onRefresh?:(keys:readonly string[])=>void|Promise<void>;form:FormControl}) {
 const target=item.target!;
 const [editor,setEditor]=useState<'new'|TeacherScheduleRuleView|null>(null),[newRules,setNewRules]=useState<ReadonlyMap<string,TeacherScheduleRuleView>>(()=>new Map());
 const [periodOpen,setPeriodOpen]=useState(false),[completed,setCompleted]=useState(false),[limit,setLimit]=useState(15),[note,setNote]=useState('');
 const [disable,setDisable]=useState<TeacherScheduleRuleView|null>(null);
 const writer=useWrite(form.busy), writable=rulesStatus==='ready'&&allow&&!item.archived&&!!writes&&!!transport;
 const retained=new Map(rules.map(x=>[x.id,x]));
 for(const [id,value] of newRules)if((retained.get(id)?.revision??0)<value.revision)retained.set(id,value);
 const localRules=[...retained.values()].sort((a,b)=>Number(b.isActive)-Number(a.isActive)||a.startMinute-b.startMinute);
 const filtered=lessons.filter(x=>!completed||x.completedAt).sort((a,b)=>Date.parse(b.lessonAt)-Date.parse(a.lessonAt));
 const update=(value:TeacherScheduleRuleView)=>{
   if(value.classId!==target.id||value.classKind!==target.kind)throw new Error('Сервер вернул слот другого класса.');
   setNewRules(map=>new Map(map).set(value.id,value));setEditor(null);setDisable(null);setNote('Расписание обновлено.');
   refresh(['scheduleRules'],onRefresh);
 };
 return <>
  <DetailPanel title="Регулярное расписание" action={writable&&!editor?<button type="button" onClick={()=>setEditor('new')}>Добавить слот</button>:null}>
   <p>Правила повторения сами по себе не создают занятия.</p>
   {localRules.length?<ul className="tas-detail-list">{localRules.map(rule=><li key={rule.id}>
    <div><strong>{ruleLabel(rule)}</strong><span>{rule.timeZoneId} · {rule.isActive?'Действует':'Отключён'}</span></div>
    {writable?<div className="tas-detail-row"><button type="button" onClick={()=>form.discard()&&setEditor(rule)}>Изменить</button>
     {rule.isActive?<button type="button" onClick={()=>form.discard()&&setDisable(rule)}>Отключить</button>:null}</div>:null}
   </li>)}</ul>:rulesStatus==='ready'?<p>Повторяющихся слотов пока нет.</p>:null}
   {editor&&writable?<Sheet title={editor==='new'?'Новый слот':'Изменить слот'} onClose={()=>form.discard()&&setEditor(null)}>
    <RuleEditor key={editor==='new'?'new':editor.id} previous={editor==='new'?null:editor} item={item} form={form} onSave={async input=>{
      const result=editor==='new'?await transport!.mutation<TeacherScheduleRuleView>('classRule:'+target.id,'schedule-rules',()=>({...input,classId:target.id,classKind:target.kind})):
        await writes!.updateScheduleRule(editor.id,{...input,expectedRevision:editor.revision});
      update(result);return result;
    }}/>
   </Sheet>:null}
   {writable?<button type="button" onClick={()=>form.discard()&&setPeriodOpen(true)}>Запланировать несколько занятий</button>:null}
   {periodOpen&&writable?<Period target={target} writes={writes!} changed={()=>refresh(['lessons','lessonTopicSets'],onRefresh)} form={form}
    close={()=>form.discard()&&setPeriodOpen(false)}/>:null}
   {disable&&writable?<Sheet title="Отключить регулярный слот?" busy={writer.busy} onClose={()=>setDisable(null)}>
    <p>{ruleLabel(disable)}. Уже созданные занятия сохранятся.</p>
    {writer.error?<p role="alert">{writer.error}</p>:null}
    <button className="tas-class-primary" type="button" disabled={writer.busy} onClick={()=>void writer.run(
      ()=>writes!.disableScheduleRule(disable.id,{expectedRevision:disable.revision}),update)}>Отключить</button>
   </Sheet>:null}
   {note?<p role="status">{note}</p>:null}
  </DetailPanel>
  <DetailPanel title="Сохранённые занятия" action={allow&&!item.archived&&navigation.schedule?
   <button type="button" className="tas-class-primary" onClick={()=>navigation.schedule?.(planningTarget(item))}>+ Добавить занятие</button>:null}>
   <div className="tas-detail-row" role="group" aria-label="Фильтр занятий"><button type="button" aria-pressed={!completed} onClick={()=>{setCompleted(false);setLimit(15);}}>Все занятия</button>
    <button type="button" aria-pressed={completed} onClick={()=>{setCompleted(true);setLimit(15);}}>Завершённые</button></div>
   {filtered.length?<ul className="tas-detail-list">{filtered.slice(0,limit).map(x=><li key={x.id}><div>
    <strong>{x.title||'Занятие'} · {moscowLabel(x.lessonAt)}</strong>
    <span>{x.completedAt?'Завершено':Date.parse(x.lessonAt)>Date.now()?'Запланировано':'Дата прошла'}</span></div>
    {navigation.lesson?<button type="button" onClick={()=>navigation.lesson?.(x.id,target)}>Открыть занятие ↗</button>:null}
   </li>)}</ul>:<p>Занятий по этому фильтру пока нет.</p>}
   {filtered.length>limit?<button type="button" onClick={()=>setLimit(n=>n+15)}>Показать ещё</button>:null}
  </DetailPanel>
 </>;
}
