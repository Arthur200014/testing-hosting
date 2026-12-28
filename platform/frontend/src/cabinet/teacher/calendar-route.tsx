import {Button} from '../shared/Button';
import {FormHeading} from '../shared/FormPresentation';
import {LoadingState,noticeReadState} from '../shared/ReadState';
import {useNativeDialog} from '../shared/useNativeDialog';
import {TasSelect} from '../shared/TasSelect';
import {ScheduleDateField,ScheduleTimeField} from '../shared/ScheduleDateTime';
import {ActionIcon} from '../action-icon';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {CalendarMini,CalendarToolbar,type CalendarMiniAction} from './calendar-mini';
import {buildPeriod,periodDays} from './calendar-period-data';
import type {CSSProperties,FormEvent} from 'react';
import type {CalendarModel,CalendarPlanSeed,PlanCommand,PlanDraft} from './calendar-data';
import {calendarOccurrences,calendarInitialMinute,calendarNow,calendarDefaultPlanSeed,occurrenceSeed,clock,classChoices,newPlan,planCommand,planMembers,planTasks,selectPlanClass,setPlanDay,calendarQuarterOccupied,availableQuarter} from './calendar-data';
// @ts-expect-error Existing calendar day shift.
import {shiftCalendarDay} from '../../../../teacher-calendar.mjs';
import {useLeaveGuard,type RegisterLeaveGuard} from './leave-guard';
import './route-base.css';
import './calendar-route.css';

export type CalendarAction=CalendarMiniAction|{kind:'mode';mode:'week'|'month';day:string}|{kind:'lesson';id:string}|{kind:'retry'};
type Props={model:CalendarModel;onAction:(action:CalendarAction)=>void|Promise<void>;
 // Adapter must use existing performTeacherMutation with current session/state and refresh canonical keys.
 save:(command:PlanCommand)=>Promise<void>; refresh:()=>Promise<void>;
 today?:string;miniDay?:string;miniStatus?:'ready'|'loading'|'error';
 seed?:CalendarPlanSeed|null; onSeedConsumed?:()=>void;registerLeaveGuard?:RegisterLeaveGuard;
};
const label=(d:string)=>new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const shortDay=(d:string)=>new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')).replace(/\.$/,'');
const plural=(n:number,forms:readonly[string,string,string])=>n+' '+forms[new Intl.PluralRules('ru').select(n)==='one'?0:new Intl.PluralRules('ru').select(n)==='few'?1:2];
export function TeacherCalendarDay({model,onAction,save,refresh,seed,onSeedConsumed,registerLeaveGuard,today:todayProp,miniDay:miniDayProp,miniStatus:miniStatusProp}:Props){
 const [editing,setEditing]=useState<CalendarPlanSeed|null>(null);
 const [notice,setNotice]=useState('');
 const [active,setActive]=useState(36);
 const grid=useRef<HTMLDivElement>(null);
 const hours=useRef<HTMLDivElement>(null);
 const consumed=useRef<CalendarPlanSeed|null>(null);
 const initialized=useRef<string|null>(null),scrollTop=useRef(0),scaleHeight=useRef(0);
 const occurrences=model.status==='ready'?calendarOccurrences(model):[];
 const now=calendarNow(),today=todayProp??now.day,miniDay=miniDayProp??model.day,miniStatus=miniStatusProp??model.status;
 const miniDays=useMemo(()=>periodDays(miniDay,'month'),[miniDay]);
 const miniRows=useMemo(()=>miniStatus==='ready'?new Map(buildPeriod(model,miniDays).map(d=>[d.day,d.rows])):new Map(),[model,miniDays,miniStatus]);
 const activeQuarter=availableQuarter(occurrences,active,1)??availableQuarter(occurrences,active,-1);
 const savedCount=occurrences.filter(e=>e.kind==='lesson').length,ruleCount=occurrences.length-savedCount;
 const nowStyle={top:now.minute/1440*100+'%'};
 const jump=(minute:number)=>{const node=hours.current;if(node){node.scrollTop=minute*node.querySelector<HTMLElement>('.tas-day-timeline')!.offsetHeight/1440;scrollTop.current=node.scrollTop;}setActive(Math.min(95,Math.max(0,Math.floor(minute/15))));};
 useLayoutEffect(()=>{if(model.status==='ready'&&hours.current){if(initialized.current!==model.day){initialized.current=model.day;jump(calendarInitialMinute(model.day,occurrences));scrollTop.current=hours.current.scrollTop;}else hours.current.scrollTop=scrollTop.current;}},[model.day,model.status]);
 // Preserve logical time when the responsive quarter-hour density changes.
 useLayoutEffect(()=>{
   const node=hours.current,timeline=node?.querySelector<HTMLElement>('.tas-day-timeline');
   if(!node||!timeline)return;
   scaleHeight.current=timeline.offsetHeight;
   const observer=new ResizeObserver(()=>{
     const height=timeline.offsetHeight,previous=scaleHeight.current;
     if(height&&previous&&height!==previous){
       node.scrollTop=scrollTop.current*height/previous;
       scaleHeight.current=height;scrollTop.current=node.scrollTop;
     }
   });
   observer.observe(timeline);return()=>observer.disconnect();
 },[model.status]);
 useEffect(()=>{if(seed&&seed!==consumed.current){consumed.current=seed;setEditing(seed);onSeedConsumed?.();}},[seed,onSeedConsumed]);
 const fire=async(action:CalendarAction)=>{setNotice('');try{await onAction(action);}catch{setNotice('Не удалось открыть выбранное действие.');}};
 const open=(minute:number)=>{setNotice('');setEditing({day:model.day,minute});};
 const completed=async()=>{setEditing(null);setNotice('Занятие сохранено.');try{await refresh();}catch{setNotice('Занятие сохранено. Не удалось обновить расписание; обновите список.');}};
 return <div data-tas-react-calendar-day className="tas-day-route tcd">
  <CalendarToolbar mode="day" title={shortDay(model.day)} longTitle={label(model.day)} disabled={model.status!=='ready'} onMode={mode=>{if(mode!=='day')void fire({kind:'mode',mode,day:model.day});}} onShift={delta=>void fire({kind:'day',day:shiftCalendarDay(model.day,delta)})} onToday={()=>{const current=calendarNow();if(model.day===current.day)jump(Math.max(0,current.minute-60));else void fire({kind:'day',day:current.day});}} onAdd={()=>{setNotice('');setEditing(calendarDefaultPlanSeed(model.day));}}/>
  {notice&&<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
  {model.status==='loading'?<LoadingState variant="grid" rows={7}>Загружаем расписание…</LoadingState>:model.status==='error'?<div role="alert" data-tas-read-state="error">Расписание недоступно. <button type="button" onClick={()=>void fire({kind:'retry'})}>Повторить</button></div>:<div className="tas-day-layout tdl"><section className="tas-day-surface tdp" data-tas-surface aria-label="Дневное расписание">
   <header className="tdph"><p><strong>{occurrences.length?plural(savedCount,['занятие','занятия','занятий']):'Нет занятий'}</strong>{ruleCount>0&&<> · {plural(ruleCount,['регулярный слот','регулярных слота','регулярных слотов'])}</>}</p><p>Шаг 15 мин</p></header>
   <span id="tas-day-slot-guide" className="tdsr">Стрелки выбирают время с шагом 15 минут. Enter открывает форму занятия.</span>
   <div className="tas-day-scroll tdsc" ref={hours} onScroll={e=>{const height=e.currentTarget.querySelector<HTMLElement>('.tas-day-timeline')?.offsetHeight;if(!scaleHeight.current||height===scaleHeight.current)scrollTop.current=e.currentTarget.scrollTop;}} role="region" aria-label="Дневное расписание, доступна прокрутка">
    <div className="tas-day-timeline tdtl"><div aria-hidden="true" className="tas-day-axis tda">{Array.from({length:24},(_,i)=><span key={i}>{clock(i*60)}</span>)}{model.day===now.day&&<span className="tas-day-now-label tdnl" style={nowStyle}>{clock(now.minute)}</span>}</div>
    <div className="tas-day-grid tdgr" ref={grid} role="group" aria-label="Время занятия, интервалы 15 минут" aria-describedby="tas-day-slot-guide">
     {Array.from({length:96},(_,i)=>{const occupied=calendarQuarterOccupied(occurrences,i);return <button key={i} type="button" disabled={occupied} className="tas-day-slot tds" data-slot-minute={i*15} tabIndex={activeQuarter===i?0:-1} aria-label={(occupied?'Занято, ':'Добавить занятие, ')+clock(i*15)} onFocus={()=>setActive(i)} onClick={()=>open(i*15)} onKeyDown={e=>{const delta=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:e.key==='PageDown'?4:e.key==='PageUp'?-4:0;if(!delta&&e.key!=='Home'&&e.key!=='End')return;e.preventDefault();const want=e.key==='Home'?0:e.key==='End'?95:i+delta,pos=availableQuarter(occurrences,want,e.key==='Home'||delta>0?1:-1);if(pos!==null){setActive(pos);grid.current?.querySelector<HTMLButtonElement>('[data-slot-minute="'+pos*15+'"]')?.focus();}}}><span>{clock(i*15)} ＋</span></button>;})}
     {model.day===now.day&&<div className="tas-day-now tdn" aria-hidden="true" style={nowStyle}/>}
     {occurrences.map(e=>{const rule=e.kind==='rule',status=rule?'Регулярный слот':'Занятие сохранено',minutes=e.fraction*1440/100;return <button type="button" key={e.kind+':'+e.id+':'+e.start} className={'tde '+(rule?'tdr':'')} style={{'--event-top':e.top+'%','--event-height':e.fraction+'%','--event-lane':e.lane,'--event-lanes':e.lanes} as CSSProperties} data-calendar-occurrence={e.id} data-compact={minutes<30?'short':minutes<60?'medium':undefined} aria-label={e.name+' · '+e.time+' · '+status+' · '+e.detail} title={e.name+' · '+e.detail+' · '+e.time+' · '+status} onClick={()=>rule?setEditing(occurrenceSeed(e)):void fire({kind:'lesson',id:e.id})}><span className="tdec"><strong>{e.time}</strong>{rule&&<small>{status}</small>}</span><span className="tden"><strong>{e.name}</strong><small>{e.detail}</small></span><span aria-hidden="true" className="tdeo">{rule?'Запланировать':'Открыть'} <ActionIcon name="open"/></span></button>;})}
    </div></div>
   </div>
  </section><aside className="tas-day-side tdsi" data-tas-surface><CalendarMini day={model.day} today={today} miniDay={miniDay} miniStatus={miniStatus} days={miniDays} rows={miniRows} onAction={a=>void fire(a)}/></aside></div>}
  {editing&&model.status==='ready'&&<CalendarPlanner model={model} seed={editing} save={save} onCancel={()=>setEditing(null)} onSaved={completed} registerLeaveGuard={registerLeaveGuard}/>}
 </div>;
}
export function CalendarPlanner({model,seed,save,onSaved,onCancel,onRetry,registerLeaveGuard}:{model:CalendarModel;seed:CalendarPlanSeed;save:(command:PlanCommand)=>Promise<void>;onSaved:()=>void|Promise<void>;onCancel:()=>void;onRetry?:()=>void;registerLeaveGuard?:RegisterLeaveGuard}){
 const [draft,setDraft]=useState<PlanDraft>(()=>newPlan(seed,model));
 const [changeContext,setChangeContext]=useState(!seed.inherited),[changeMembers,setChangeMembers]=useState(!seed.inherited),[changeDetails,setChangeDetails]=useState(!seed.inherited);
 const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const pending=useRef<PlanCommand|null>(null);
 useLeaveGuard(registerLeaveGuard,()=>!busy&&!locked);
 useNativeDialog(dialog);
 const change=(next:PlanDraft)=>{if(!locked&&!busy){setDraft(next);setError('');}};
 const patch=(x:Partial<PlanDraft>)=>change({...draft,...x});
 const cancel=()=>{if(busy)return;if(locked){setError('Не удалось подтвердить предыдущую запись. Повторите сохранение с прежними данными.');return;}onCancel();};
 const submit=async(e:FormEvent)=>{e.preventDefault();if(busy||model.status!=='ready')return;setError('');
  let command:PlanCommand;
  try{command=pending.current??planCommand(draft,model);}catch(err){setError(err instanceof Error?err.message:'Проверьте поля.');return;}
  setBusy(true);
  try{await save(command);pending.current=null;await onSaved();}
  catch(err){const ambiguous=Boolean((err as {retrySameRequest?:boolean})?.retrySameRequest);setLocked(ambiguous);pending.current=ambiguous?command:null;setError(ambiguous?'Не удалось подтвердить сохранение. Повторите с прежними данными — запись не продублируется.':'Не удалось сохранить занятие. Проверьте данные и повторите.');}
  finally{setBusy(false);}
 };
 const classes=classChoices(model),members=planMembers(draft,model),tasks=planTasks(draft,model);
 const recurring=draft.mode==='class'&&draft.repeatWeekly&&!draft.nativeTaskId;
 return <dialog ref={dialog} data-tas-form-drawer="" className="tas-day-dialog tdg" aria-labelledby="tas-day-plan-title" onCancel={e=>{e.preventDefault();cancel();}}>
  <header><FormHeading icon="calendar" title="Добавить занятие" id="tas-day-plan-title"/><button type="button" aria-label="Закрыть" disabled={busy||locked} onClick={cancel}>×</button></header>
  {model.status!=='ready'?<div className="tas-day-form-scroll tdfs tdps" role={model.status==='error'?'alert':'status'} data-tas-read-state={model.status}>
   <p>{model.status==='error'?'Не удалось загрузить список классов и учеников.':'Загружаем классы и учеников…'}</p>{model.status==='error'&&onRetry&&<button type="button" onClick={onRetry}>Повторить</button>}
  </div>:<form onSubmit={submit}><div className="tas-day-form-scroll tdfs"><fieldset disabled={busy||locked}>
   {seed.inherited&&!changeContext&&<div className="tas-context-plan-summary"><strong>{classes.find(c=>c.kind+':'+c.id===draft.classKey)?.title??'Разовое занятие'}</strong><span>{shortDay(draft.day)} · {draft.start}–{draft.end}</span><button type="button" onClick={()=>setChangeContext(true)}>Изменить</button></div>}<div hidden={!changeContext}><div role="group" aria-label="Формат занятия" className="tdc">{!model.restricted&&<button type="button" aria-pressed={draft.mode==='one-time'} onClick={()=>draft.mode!=='one-time'&&change({...draft,mode:'one-time',classKey:'',memberIds:[],nativeTaskId:''})}>Разовое занятие</button>}<button type="button" aria-pressed={draft.mode==='class'} onClick={()=>draft.mode!=='class'&&change({...draft,mode:'class',classKey:'',memberIds:[],nativeTaskId:''})}>Занятие класса</button></div>
   {draft.mode==='class'&&<label>Класс<TasSelect value={draft.classKey} required onChange={e=>change(selectPlanClass(draft,model,e.target.value))}><option value="">Выберите класс</option>{classes.map(c=><option key={c.kind+':'+c.id} value={c.kind+':'+c.id}>{c.title}</option>)}</TasSelect></label>}
   </div>{!recurring&&<label hidden={!changeDetails}>Название<input value={draft.title} required maxLength={50} onChange={e=>patch({title:e.target.value})}/></label>}

   <div hidden={!changeContext}><ScheduleDateField label="Дата" value={draft.day} required disabled={busy||locked} onChange={day=>change(setPlanDay(draft,day))}/>
   <div className="tdft"><ScheduleTimeField label="Начало" value={draft.start} required disabled={busy||locked} onChange={start=>patch({start})}/><ScheduleTimeField label="Окончание" value={draft.end} required disabled={busy||locked} onChange={end=>patch({end})}/></div>
   </div>{draft.mode==='class'&&<><label className="tdm tdsw"><input type="checkbox" role="switch" checked={recurring} onChange={e=>patch({repeatWeekly:e.target.checked,nativeTaskId:''})}/><svg width="36" height="22" viewBox="0 0 36 22" aria-hidden="true"><rect x=".5" y=".5" width="35" height="21" rx="10.5" stroke="var(--tas-control-border)" fill={recurring?'var(--cp)':'var(--cl)'}/><path data-tas-switch-glint="" d="M7 4.5h8"/><circle cx={recurring?25:11} cy="11" r="8" fill={recurring?'var(--cpi)':'var(--ci)'}/></svg><span>Повторять еженедельно</span></label>{recurring&&<ScheduleDateField label="Повторять до (включительно)" min={draft.day} max={shiftCalendarDay(draft.day,365)} value={draft.repeatUntil} required disabled={busy||locked} onChange={repeatUntil=>patch({repeatUntil})}/>}</>}
   {!recurring&&seed.inherited&&!changeDetails&&<button type="button" onClick={()=>setChangeDetails(true)}>Название и описание</button>}{!recurring&&<label hidden={!changeDetails}>Описание<textarea rows={2} maxLength={1000} value={draft.description} onChange={e=>patch({description:e.target.value})}/></label>}
   {!recurring&&seed.inherited&&!changeMembers&&<div className="tas-context-plan-summary"><strong>Участники · {draft.memberIds.length}</strong><button type="button" onClick={()=>setChangeMembers(true)}>Изменить состав</button></div>}{!recurring&&<fieldset className="tdms" hidden={!changeMembers}><legend>Участники</legend>{members.length?members.map(m=><label key={m.membershipId} className="tdm"><input type="checkbox" checked={draft.memberIds.includes(m.membershipId)} onChange={e=>patch({memberIds:e.target.checked?[...draft.memberIds,m.membershipId]:draft.memberIds.filter(id=>id!==m.membershipId)})}/><span>{m.studentName}<small>{m.programName}</small></span></label>):<p>Нет доступных участников.</p>}</fieldset>}
   {model.restricted&&draft.mode==='class'&&!recurring&&<><label>Назначить ДЗ вместе с занятием<TasSelect value={draft.nativeTaskId} onChange={e=>patch({nativeTaskId:e.target.value})}><option value="">Без ДЗ</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</TasSelect></label>{draft.nativeTaskId&&<label>Срок сдачи<TasSelect value={draft.deadlineHours} onChange={e=>patch({deadlineHours:Number(e.target.value)})}>{[24,48,72].map(n=><option key={n} value={n}>{n} часа</option>)}</TasSelect></label>}</>}
  </fieldset></div>{error&&<p role="alert">{error}</p>}
  <footer><button type="button" disabled={busy||locked} onClick={cancel}>Отменить</button><Button variant="native" type="submit" className="tas-day-primary tdpr" disabled={busy} pending={busy} pendingLabel="Сохраняем…">{locked?'Повторить сохранение':recurring?'Сохранить занятия':'Запланировать'}</Button></footer></form>}</dialog>;
}
