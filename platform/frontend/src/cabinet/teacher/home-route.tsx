import {TeacherReminders} from './reminders/TeacherReminders';
import type {ReminderApi} from './reminders/reminders-api';
import {DataNumber,DataProgress} from '../shared/data-motion';
import {LoadingState,ErrorState} from '../shared/ReadState';
import {Button,IconButton} from '../shared/Button';
import {Icon} from '../shared/Icon';
import {ActionIcon,type ActionIconName} from "../action-icon";
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import type {TeacherHomeAction,TeacherHomeReader,HomeSection,HomeAssignment} from './home-data';
import {lessonPhaseAt,lessonPhaseNames} from './lessons/lesson-journal-data';
import './route-base.css';
import './home-route.css';

const moscow='Europe/Moscow';
const formatDay=(day:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,weekday:'long',day:'numeric',month:'long'}).format(new Date(day+'T12:00:00+03:00'));
const formatDate=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(date)):'Срок не указан';
const money=(n:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n);
function ReadState<T>({section,retry,children}:{section:HomeSection<T>;retry:()=>void;children:(value:T)=>ReactNode}){
 if(section.status==='loading')return <LoadingState className="tas-home-message">Загружаем данные…</LoadingState>;
 if(section.status==='error')return <ErrorState className="tas-home-message">Не удалось загрузить данные. <button type="button" className="tas-home-link" onClick={retry}>Повторить</button></ErrorState>;
 return section.value!==null?children(section.value):null;
}
type Props={reader:TeacherHomeReader;onAction:(action:TeacherHomeAction)=>void|Promise<void>;reminders?:ReminderApi;onReminderSettings?:()=>void};
export function TeacherHomeRoute({reader,onAction,reminders,onReminderSettings}:Props){
 const snapshot=useSyncExternalStore(reader.subscribe,reader.getSnapshot,reader.getSnapshot);
 const {day,today,now,lessons,homework,debts,onboarding}=snapshot;
 const [selection,setSelection]=useState<{day:string;id:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{reader.start();},[reader]);
 useEffect(()=>{setSelection(null);setError('');},[reader]);
 const reviewTitle=useRef<HTMLHeadingElement>(null);
 const rows=lessons.value??[];
 const phase=(row:typeof rows[number])=>lessonPhaseAt(row.completed,row.startsAt,row.durationMinutes,now);
 const current=rows.find(l=>phase(l)==='scheduledTime');
 const next=rows.find(l=>!l.completed&&l.startsAt>=now)??rows.find(l=>!l.completed);
 const selected=(selection?.day===day?rows.find(l=>l.id===selection.id):undefined)??current??next??rows[0];
 const complete=rows.filter(l=>l.completed).length;

 const status=(row:typeof rows[number])=>lessonPhaseNames[phase(row)];
 const lessonButton=(row:typeof rows[number])=>row.completed?'История занятия':phase(row)==='awaiting'?'Открыть журнал':'Открыть занятие';
 const invoke=async(action:TeacherHomeAction)=>{
  if(busy)return;
  setBusy(true);setError('');
  try{await onAction(action);}catch{setError('Не удалось открыть раздел. Попробуйте ещё раз.');}finally{setBusy(false);}
 };
 const button=(label:string,action:TeacherHomeAction,primary=false,icon?:ActionIconName)=>{
  const props={disabled:busy,className:primary?'tas-home-primary':'tas-home-secondary','data-home-action':action.kind,...(action.kind==='lesson'?{'data-home-lesson':action.id}:{}),onClick:(event:React.MouseEvent<HTMLButtonElement>)=>{if(action.kind==='add-lesson')event.currentTarget.focus({preventScroll:true});void invoke(action);}};
  return icon?<IconButton {...props} icon={icon} label={label} variant={primary?'primary':'secondary'}/>:<Button {...props} variant={primary?'primary':'secondary'}>{label}</Button>;
 };
 const retry=()=>void reader.refresh();
 const assignmentRows=(rows:HomeAssignment[],kind:'review'|'pending')=>
  <ul className="tas-home-work-list">{rows.slice(0,3).map(row=><li key={row.id} data-status={kind==='review'?'review':row.overdue?'late':'pending'}><div className="tas-home-work-label"><strong>{row.name}</strong><span>{row.title}</span><small>{kind==='review'?'Сдано '+formatDate(row.submitted):row.overdue?'Срок прошёл · '+formatDate(row.deadline):row.deadline?'Срок · '+formatDate(row.deadline):'Срок не указан'}</small></div>{button(kind==='review'?'Проверить':'Открыть',{kind:'review',key:row.key,assignmentId:row.id},false,kind==='pending'?'open':undefined)}</li>)}</ul>;
 const review=homework.value?.review??[], pending=homework.value?.pending??[];
 const overdue=pending.filter(row=>row.overdue), awaiting=pending.filter(row=>!row.overdue);
 const count=(n:number,label:string,tone:string)=><span className="tas-home-count" data-tone={tone} aria-label={label+': '+n}><DataNumber value={n} motionKey={'teacher-home:'+label}/></span>;
 return <div data-tas-react-teacher-home className="tas-home-route">
  <header className="tas-home-hero">
   <div><p className="tas-home-kicker">{formatDay(today)}</p><h1>День учителя</h1><p className="tas-home-hero-note">Занятия, сроки сдачи и работы на проверку.</p></div>
   <div className="tas-home-actions">{button('Назначить ДЗ',{kind:'add-homework'})}{button('Запланировать урок',{kind:'add-lesson',day},!selected)}{review.length>0&&<Button className="tas-home-review-jump" onClick={()=>{reviewTitle.current?.focus({preventScroll:true});reviewTitle.current?.scrollIntoView({block:'start'});}}>На проверку: {review.length}</Button>}</div>
  </header>
  {error&&<p role="alert" className="tas-home-error">{error}</p>}
  {onboarding?.status==='ready'&&onboarding.value&&<section data-tas-surface className="tas-home-panel" aria-label="Начало работы"><h2>Начните с первого ученика</h2><p>Добавьте ученика, настройте индивидуальный или групповой класс, запланируйте урок и получите ссылку для входа ученика. Приглашение не отправляется автоматически.</p>{button('К добавлению ученика',{kind:'students'},true)}</section>}
  <div className="tas-home-agenda-grid" data-has-selection={Boolean(selected)}>
   <section data-tas-surface className="tas-home-panel tas-home-agenda" aria-label="Расписание">
    <header className="tas-home-panel-head"><div><p className="tas-home-kicker">Расписание</p><h2 style={{fontFamily:"var(--tas-font)"}}>{day===today?'Сегодня':formatDay(day)}</h2></div><div className="tas-home-day-nav"><IconButton icon="left" label="Предыдущий день" type="button" onClick={()=>reader.moveDay(-1)}/><button type="button" onClick={reader.setToday} disabled={day===today}>Сегодня</button><IconButton icon="right" label="Следующий день" type="button" onClick={()=>reader.moveDay(1)}/></div></header>
    <ReadState section={lessons} retry={retry}>{items=><>
     {items.length>0?<><div className="tas-home-progress-label"><span>Проведено занятий</span><strong><DataNumber value={complete} motionKey={'teacher-home:'+day+':completed'}/> из {items.length}</strong></div><DataProgress label="Проведено занятий" motionKey={'teacher-home:'+day+':progress'} value={complete} max={items.length}/><ul className="tas-home-timeline">{items.map(row=><li key={row.id}><button className="tas-home-lesson-row" type="button" aria-pressed={selected?.id===row.id} data-home-select={row.id} data-completed={row.completed} onClick={()=>setSelection({day,id:row.id})}><span className="tas-home-time">{row.time}</span><span className="tas-home-line-dot" aria-hidden="true"/><span className="tas-home-lesson-label"><strong>{row.name}</strong><small>{status(row)}</small></span><span className="tas-home-arrow" aria-hidden="true">›</span></button></li>)}</ul></>:<div className="tas-home-empty"><strong>Свободный день</strong><p className="tas-home-message">На этот день занятий пока нет.</p></div>}
    </>}</ReadState>
    <footer>{button('В расписание',{kind:'calendar',day})}</footer>
   </section>
   {selected&&<section data-tas-surface data-tas-tone="lesson" className="tas-home-panel tas-home-focus" aria-label="Выбранное занятие">
    <p className="tas-home-kicker">{selected===next&&day===today&&selected.startsAt>=now?'Ближайшее занятие':'Выбранное занятие'}<span className="tas-home-path-mark"><Icon name="learningPath" kind="nav"/></span></p>
    <div className="tas-home-focus-identity"><div className="tas-home-focus-time">{selected.time}</div><h2>{selected.name}</h2></div><div className="tas-home-focus-meta"><span className="tas-home-focus-status" data-completed={selected.completed}>{status(selected)}</span><p className="tas-home-focus-caption">{selected.participantCount} участн.</p></div><div className="tas-home-focus-action">{button(lessonButton(selected),{kind:'lesson',id:selected.id,day},true)}</div>
   </section>}
  </div>
  <div className="tas-home-work-heading"><h2>Домашние задания</h2>{button('Все ДЗ',{kind:'homework'})}</div>
  <div className="tas-home-work-grid">
   <section data-tas-surface data-tas-tone="review" className="tas-home-panel tas-home-review" aria-label="Работы на проверку"><header className="tas-home-panel-head"><h2 tabIndex={-1} ref={reviewTitle}>Ответы на проверку</h2>{homework.status==='ready'&&count(review.length,'Ответов на проверку',review.length?'review':'neutral')}</header><ReadState section={homework} retry={retry}>{()=>review.length?assignmentRows(review,'review'):<p className="tas-home-message">Нет работ на проверку среди последних назначений.</p>}</ReadState><footer><span className="tas-home-caption">{review.length>3?'Показаны 3 из '+review.length+' ответов. ':''}По последним 300 назначениям ДЗ на платформе.</span></footer></section>
   <section data-tas-surface data-tas-tone="wait" className="tas-home-panel tas-home-pending" aria-label="Сроки сдачи"><header className="tas-home-panel-head"><h2>Ожидают сдачи</h2>{homework.status==='ready'&&count(pending.length,'Несданных работ учеников',overdue.length?'late':'neutral')}</header><ReadState section={homework} retry={retry}>{()=>pending.length?<>{overdue.length>0&&<div className="tas-home-due-group"><h3 className="tas-home-due-title tas-home-overdue">Просрочено <span>{overdue.length}</span></h3>{assignmentRows(overdue,'pending')}{overdue.length>3&&<span className="tas-home-caption">Первые 3 из {overdue.length}</span>}</div>}{awaiting.length>0&&<div className="tas-home-due-group"><h3 className="tas-home-due-title">Ожидается <span>{awaiting.length}</span></h3>{assignmentRows(awaiting,'pending')}{awaiting.length>3&&<span className="tas-home-caption">Первые 3 из {awaiting.length}</span>}</div>}</>:<p className="tas-home-message">Нет ожидающих сдачи работ среди последних назначений.</p>}</ReadState><footer><span className="tas-home-caption">По последним 300 назначениям ДЗ на платформе. Внешние ДЗ — в разделе ДЗ.</span></footer></section>
  </div>
  {reminders&&onReminderSettings&&<TeacherReminders api={reminders} settings={onReminderSettings} open={async row=>{await onAction(row.kind==='lesson'?{kind:'lesson',id:row.sourceId,day:new Intl.DateTimeFormat('sv-SE',{timeZone:moscow,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.scheduledAt))}:{kind:'overdue'});}}/>}
  <div className="tas-home-more">{button('Ученики',{kind:'students'})}{debts&&<ReadState section={debts} retry={retry}>{value=><><span>Просроченные оплаты: {value.total}</span>{value.items.map(d=><span key={d.membershipId}>{d.name}: {money(d.amount)}</span>)}{button('Оплаты',{kind:'invoices'})}{value.total>0&&button('Просроченные',{kind:'overdue'})}</>}</ReadState>}</div>
 </div>;
}
