import {noticeReadState} from '../shared/ReadState';
import {useNativeDialog} from '../shared/useNativeDialog';
import {TasSelect} from '../shared/TasSelect';
import {ActionIcon} from '../action-icon';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {CSSProperties,FormEvent} from 'react';
import type {CalendarModel,CalendarPlanSeed,PlanCommand,PlanDraft} from './calendar-data';
import {calendarOccurrences,calendarInitialMinute,calendarNow,calendarDefaultPlanSeed,occurrenceSeed,clock,classChoices,newPlan,planCommand,planMembers,planTasks,selectPlanClass,setPlanDuration} from './calendar-data';
// @ts-expect-error Existing calendar day shift.
import {shiftCalendarDay} from '../../../../teacher-calendar.mjs';
import {useLeaveGuard,type RegisterLeaveGuard} from './leave-guard';
import './route-base.css';
import './calendar-route.css';

export type CalendarAction={kind:'day';day:string}|{kind:'mode';mode:'week'|'month';day:string}|{kind:'lesson';id:string}|{kind:'retry'};
type Props={model:CalendarModel;onAction:(action:CalendarAction)=>void|Promise<void>;
 // Adapter must use existing performTeacherMutation with current session/state and refresh canonical keys.
 save:(command:PlanCommand)=>Promise<void>; refresh:()=>Promise<void>;
 seed?:CalendarPlanSeed|null; onSeedConsumed?:()=>void;registerLeaveGuard?:RegisterLeaveGuard;
};
const label=(d:string)=>new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Moscow'}).format(new Date(d+'T12:00:00+03:00'));
export function TeacherCalendarDay({model,onAction,save,refresh,seed,onSeedConsumed,registerLeaveGuard}:Props){
 const [editing,setEditing]=useState<CalendarPlanSeed|null>(null);
 const [notice,setNotice]=useState('');
 const [active,setActive]=useState(36);
 const grid=useRef<HTMLDivElement>(null);
 const hours=useRef<HTMLDivElement>(null);
 const consumed=useRef<CalendarPlanSeed|null>(null);
 const initialized=useRef<string|null>(null),scrollTop=useRef(0),scaleHeight=useRef(0);
 const occurrences=model.status==='ready'?calendarOccurrences(model):[];
 const now=calendarNow();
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
 return <div data-tas-react-calendar-day className="tas-day-route">
  <header className="tas-day-header"><div><p>Расписание · МСК</p><h1>{label(model.day)}</h1></div><div className="tas-day-controls"><div role="group" aria-label="Режим календаря"><button type="button" aria-pressed="true">День</button><button type="button" onClick={()=>void fire({kind:'mode',mode:'week',day:model.day})}>Неделя</button><button type="button" onClick={()=>void fire({kind:'mode',mode:'month',day:model.day})}>Месяц</button></div><button type="button" onClick={()=>{const today=calendarNow();if(model.day===today.day)jump(Math.max(0,today.minute-60));else void fire({kind:'day',day:today.day});}}>Сегодня</button><button type="button" className="tas-action-icon" aria-label="Предыдущий день" title="Предыдущий день" onClick={()=>void fire({kind:'day',day:shiftCalendarDay(model.day,-1)})}><ActionIcon name="left"/></button><button type="button" className="tas-action-icon" aria-label="Следующий день" title="Следующий день" onClick={()=>void fire({kind:'day',day:shiftCalendarDay(model.day,1)})}><ActionIcon name="right"/></button><button type="button" disabled={model.status!=='ready'} className="tas-day-primary" onClick={()=>{setNotice('');setEditing(calendarDefaultPlanSeed(model.day));}}>Добавить занятие</button></div></header>
  {notice&&<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
  {model.status==='loading'?<p role="status" data-tas-read-state="loading">Загружаем расписание…</p>:model.status==='error'?<div role="alert" data-tas-read-state="error">Расписание недоступно. <button type="button" onClick={()=>void fire({kind:'retry'})}>Повторить</button></div>:<section className="tas-day-surface" data-tas-surface aria-label="Дневное расписание">
   {!occurrences.length&&<p className="tas-day-hint">Нет занятий. Выберите время в календаре.</p>}
   <span id="tas-day-slot-guide" className="tas-day-sr-only">Стрелки выбирают время с шагом 15 минут. Enter открывает форму занятия.</span>
   <div className="tas-day-scroll" ref={hours} onScroll={e=>{const height=e.currentTarget.querySelector<HTMLElement>('.tas-day-timeline')?.offsetHeight;if(!scaleHeight.current||height===scaleHeight.current)scrollTop.current=e.currentTarget.scrollTop;}} role="region" aria-label="Дневное расписание, доступна прокрутка">
    <div className="tas-day-timeline"><div aria-hidden="true" className="tas-day-axis">{Array.from({length:24},(_,i)=><span key={i}>{clock(i*60)}</span>)}{model.day===now.day&&<span className="tas-day-now-label" style={nowStyle}>{clock(now.minute)}</span>}</div>
    <div className="tas-day-grid" ref={grid} role="group" aria-label="Время занятия, интервалы 15 минут" aria-describedby="tas-day-slot-guide">
     {Array.from({length:96},(_,i)=><button key={i} type="button" className="tas-day-slot" data-slot-minute={i*15} tabIndex={active===i?0:-1} aria-label={'Добавить занятие, '+clock(i*15)} onFocus={()=>setActive(i)} onClick={()=>open(i*15)} onKeyDown={e=>{const delta=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:e.key==='PageDown'?4:e.key==='PageUp'?-4:0;if(!delta&&e.key!=='Home'&&e.key!=='End')return;e.preventDefault();const pos=e.key==='Home'?0:e.key==='End'?95:Math.min(95,Math.max(0,i+delta));setActive(pos);grid.current?.querySelector<HTMLButtonElement>('[data-slot-minute="'+pos*15+'"]')?.focus();}}><span>{clock(i*15)} ＋</span></button>)}
     {model.day===now.day&&<div className="tas-day-now" aria-hidden="true" style={nowStyle}/>}
     {occurrences.map(e=><button type="button" key={e.kind+':'+e.id+':'+e.start} className={'tas-day-event '+(e.kind==='rule'?'tas-day-rule':'')} style={{'--event-top':e.top+'%','--event-height':e.fraction+'%','--event-lane':e.lane,'--event-lanes':e.lanes} as CSSProperties} data-calendar-occurrence={e.id} aria-label={e.name+' · '+e.time+(e.kind==='rule'?' · регулярный слот':' · занятие')} onClick={()=>e.kind==='lesson'?void fire({kind:'lesson',id:e.id}):setEditing(occurrenceSeed(e))}><strong>{e.name}</strong><span>{e.time}{e.kind==='rule'?' · регулярный слот':''}</span></button>)}
    </div></div>
   </div>
  </section>}
  {editing&&model.status==='ready'&&<CalendarPlanner model={model} seed={editing} save={save} onCancel={()=>setEditing(null)} onSaved={completed} registerLeaveGuard={registerLeaveGuard}/>}
 </div>;
}
export function CalendarPlanner({model,seed,save,onSaved,onCancel,onRetry,registerLeaveGuard}:{model:CalendarModel;seed:CalendarPlanSeed;save:(command:PlanCommand)=>Promise<void>;onSaved:()=>void|Promise<void>;onCancel:()=>void;onRetry?:()=>void;registerLeaveGuard?:RegisterLeaveGuard}){
 const [draft,setDraft]=useState<PlanDraft>(()=>newPlan(seed,model));
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const pending=useRef<PlanCommand|null>(null);
 useLeaveGuard(registerLeaveGuard,()=>!busy&&!locked&&(!dirty||window.confirm('Отменить несохранённое занятие?')));
 useNativeDialog(dialog);
 const change=(next:PlanDraft)=>{if(!locked&&!busy){setDraft(next);setDirty(true);setError('');}};
 const patch=(x:Partial<PlanDraft>)=>change({...draft,...x});
 const cancel=()=>{if(busy)return;if(locked){setError('Не удалось подтвердить предыдущую запись. Повторите сохранение с прежними данными.');return;}if(!dirty||window.confirm('Отменить несохранённое занятие?'))onCancel();};
 const submit=async(e:FormEvent)=>{e.preventDefault();if(busy||model.status!=='ready')return;setError('');
  let command:PlanCommand;
  try{command=pending.current??planCommand(draft,model);}catch(err){setError(err instanceof Error?err.message:'Проверьте поля.');return;}
  setBusy(true);
  try{await save(command);pending.current=null;await onSaved();}
  catch(err){const ambiguous=Boolean((err as {retrySameRequest?:boolean})?.retrySameRequest);setLocked(ambiguous);pending.current=ambiguous?command:null;setError(ambiguous?'Не удалось подтвердить сохранение. Повторите с прежними данными — запись не продублируется.':'Не удалось сохранить занятие. Проверьте данные и повторите.');}
  finally{setBusy(false);}
 };
 const classes=classChoices(model),members=planMembers(draft,model),tasks=planTasks(draft,model);
 return <dialog ref={dialog} className="tas-day-dialog" aria-labelledby="tas-day-plan-title" onCancel={e=>{e.preventDefault();cancel();}}>
  <header><h2 id="tas-day-plan-title">Добавить занятие</h2><button type="button" aria-label="Закрыть" disabled={busy||locked} onClick={cancel}>×</button></header>
  {model.status!=='ready'?<div className="tas-day-form-scroll tas-day-planner-state" role={model.status==='error'?'alert':'status'} data-tas-read-state={model.status}>
   <p>{model.status==='error'?'Не удалось загрузить список классов и учеников.':'Загружаем классы и учеников…'}</p>{model.status==='error'&&onRetry&&<button type="button" onClick={onRetry}>Повторить</button>}
  </div>:<form onSubmit={submit}><div className="tas-day-form-scroll"><fieldset disabled={busy||locked}>
   <div role="group" aria-label="Формат занятия" className="tas-day-controls">{!model.restricted&&<button type="button" aria-pressed={draft.mode==='one-time'} onClick={()=>change({...draft,mode:'one-time',classKey:'',memberIds:[],nativeTaskId:''})}>Разовое занятие</button>}<button type="button" aria-pressed={draft.mode==='class'} onClick={()=>change({...draft,mode:'class',classKey:'',memberIds:[],nativeTaskId:''})}>Занятие класса</button></div>
   {draft.mode==='class'&&<label>Класс<TasSelect value={draft.classKey} required onChange={e=>change(selectPlanClass(draft,model,e.target.value))}><option value="">Выберите класс</option>{classes.map(c=><option key={c.kind+':'+c.id} value={c.kind+':'+c.id}>{c.title}</option>)}</TasSelect></label>}
   <label>Название<input value={draft.title} required maxLength={50} onChange={e=>patch({title:e.target.value})}/></label>
   {draft.mode==='one-time'&&<div className="tas-day-controls tas-day-presets" role="group" aria-label="Шаблоны названия">{['Пробное занятие','Разовое занятие','Встреча'].map(t=><button type="button" key={t} onClick={()=>patch({title:t})}>{t}</button>)}</div>}
   <div className="tas-day-when"><p className="tas-day-time-readout"><strong>По Москве</strong> · {draft.day.split('-').reverse().join('.')} · {draft.start}–{draft.end}</p><div className="tas-day-fields"><label>Дата<input aria-label="Дата" type="date" lang="ru" value={draft.day} required onChange={e=>patch({day:e.target.value})}/></label><label>Начало<input aria-label="Начало" type="time" lang="ru" value={draft.start} required onChange={e=>patch({start:e.target.value})}/></label><label>Окончание<input aria-label="Окончание" type="time" lang="ru" value={draft.end} required onChange={e=>patch({end:e.target.value})}/></label></div><small>Поля используют формат устройства. Время сохраняется в МСК.</small></div>
   <div className="tas-day-controls tas-day-durations" aria-label="Продолжительность">{[30,60,90,120].map(n=><button type="button" key={n} onClick={()=>change(setPlanDuration(draft,n))}>{n} мин</button>)}</div>
   
   <label>Описание<textarea rows={2} maxLength={1000} value={draft.description} onChange={e=>patch({description:e.target.value})}/></label>
   <fieldset className="tas-day-members"><legend>Участники</legend>{members.length?members.map(m=><label key={m.membershipId} className="tas-day-member"><input type="checkbox" checked={draft.memberIds.includes(m.membershipId)} onChange={e=>patch({memberIds:e.target.checked?[...draft.memberIds,m.membershipId]:draft.memberIds.filter(id=>id!==m.membershipId)})}/><span>{m.studentName}<small>{m.programName}</small></span></label>):<p>Нет доступных участников.</p>}</fieldset>
   {model.restricted&&draft.mode==='class'&&<><label>Назначить ДЗ вместе с занятием<TasSelect value={draft.nativeTaskId} onChange={e=>patch({nativeTaskId:e.target.value})}><option value="">Без ДЗ</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</TasSelect></label>{draft.nativeTaskId&&<label>Срок сдачи<TasSelect value={draft.deadlineHours} onChange={e=>patch({deadlineHours:Number(e.target.value)})}>{[24,48,72].map(n=><option key={n} value={n}>{n} часа</option>)}</TasSelect></label>}</>}
  </fieldset></div>{error&&<p role="alert">{error}</p>}
  <footer><button type="button" disabled={busy||locked} onClick={cancel}>Отменить</button><button type="submit" className="tas-day-primary" disabled={busy}>{busy?'Сохраняем…':locked?'Повторить сохранение':'Запланировать'}</button></footer></form>}</dialog>;
}
