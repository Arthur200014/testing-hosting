import {TeacherReminders} from './reminders/TeacherReminders';
import type {ReminderApi} from './reminders/reminders-api';
import {DataNumber,DataProgress,DataStack} from '../shared/data-motion';
import {LoadingState,ErrorState} from '../shared/ReadState';
import {Button,IconButton} from '../shared/Button';
import {Icon,type IconName} from '../shared/Icon';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import type {TeacherHomeAction,TeacherHomeReader,HomeSection,HomeAssignment,HomeLesson} from './home-data';
import {lessonPhaseAt} from './lessons/lesson-journal-data';
import './route-base.css';
import './home-route.css';

const moscow='Europe/Moscow';
const longDay=new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,weekday:'long',day:'numeric',month:'long'});
const shortDate=new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const dayIso=new Intl.DateTimeFormat('sv-SE',{timeZone:moscow,year:'numeric',month:'2-digit',day:'2-digit'});
const plural=new Intl.PluralRules('ru');
const currency=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const formatDay=(day:string)=>{const s=longDay.format(new Date(day+'T12:00:00+03:00'));return s.charAt(0).toUpperCase()+s.slice(1);};
const formatDate=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?shortDate.format(new Date(date)):'';
const lessonsWord=(n:number)=>plural.select(n)==='one'?'занятие':plural.select(n)==='few'?'занятия':'занятий';
const initials=(s:string)=>s.trim().split(/\s+/).slice(0,2).map(p=>Array.from(p)[0]??'').join('').toLocaleUpperCase('ru');
const phaseLabel={planned:'По плану',scheduledTime:'Время занятия',awaiting:'Ожидает завершения',complete:'Проведён'} as const;

function ReadState<T>({section,retry,children}:{section:HomeSection<T>;retry:()=>void;children:(value:T)=>ReactNode}){
 if(section.status==='loading')return <LoadingState className="tas-home-message">Загружаем данные…</LoadingState>;
 if(section.status==='error')return <ErrorState className="tas-home-message">Не удалось загрузить данные. <Button type="button" className="tas-home-link" onClick={retry}>Повторить</Button></ErrorState>;
 return section.value!==null?children(section.value):null;
}
function LessonArtwork(){return <svg className="tas-home-art" viewBox="0 0 240 192" fill="none" aria-hidden="true" focusable="false">
 <path d="M5 183C26 156 14 112 47 102 87 90 104 117 134 96c26-18 50-17 73-43 16-18 21-33 25-43" stroke="var(--tas-home-art-ink,#713e31)" strokeWidth="2.3" opacity=".7" strokeLinecap="round" strokeDasharray="4 6"/>
 <g transform="rotate(-17 94 119)"><rect x="33" y="64" width="113" height="115" rx="13" fill="var(--tas-home-art-sage,#d8e5c4)"/><path d="M54 95h61m-61 16h54m-54 16h39" stroke="var(--tas-home-art-ink,#713e31)" strokeOpacity=".56" strokeWidth="3" strokeLinecap="round"/></g>
 <g transform="rotate(9 150 82)"><path d="M101 26h70l27 27v69c0 8-6 14-14 14h-83c-8 0-14-6-14-14V40c0-8 6-14 14-14Z" fill="var(--tas-home-art-paper,#f6b6a8)"/><path d="M171 26v27h27" stroke="var(--tas-home-art-ink,#713e31)" strokeOpacity=".5"/><path d="M106 65h48m-48 15h70m-70 15h52" stroke="var(--tas-home-art-ink,#713e31)" strokeWidth="3" strokeLinecap="round"/></g>
 <g transform="rotate(-10 163 145)"><rect x="124" y="124" width="76" height="49" rx="12" fill="var(--tas-home-art-mark,#b96c4b)"/><path d="m142 147 12 11 25-25" stroke="#fffaf2" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/></g>
 </svg>;}

type Props={reader:TeacherHomeReader;onAction:(action:TeacherHomeAction)=>void|Promise<void>;reminders?:ReminderApi;onReminderSettings?:()=>void};
export function TeacherHomeRoute({reader,onAction,reminders,onReminderSettings}:Props){
 const {day,today,now,lessons,homework,debts,onboarding}=useSyncExternalStore(reader.subscribe,reader.getSnapshot,reader.getSnapshot);
 const [selection,setSelection]=useState<{day:string;id:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const reviewTitle=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{reader.start();},[reader]);
 useEffect(()=>{setSelection(null);setError('');},[reader]);
 const rows=lessons.value??[];
 const phase=(row:HomeLesson)=>lessonPhaseAt(row.completed,row.startsAt,row.durationMinutes,now);
 const upcoming=rows.find(l=>phase(l)==='planned');
 const current=rows.find(l=>phase(l)==='scheduledTime');
 const selected=(selection?.day===day?rows.find(l=>l.id===selection.id):undefined)??current??upcoming??rows.find(l=>!l.completed)??rows[0];
 const complete=rows.filter(l=>l.completed).length;
 const selectedPhase=selected?phase(selected):null;
 const phaseText=(row:HomeLesson)=>phase(row)==='planned'&&row===upcoming&&day===today?'Следующий':phaseLabel[phase(row)];
 const selectedTitle=selectedPhase==='scheduledTime'?'Время занятия':selectedPhase==='awaiting'?'Ожидает завершения':selectedPhase==='complete'?'Проведённое занятие':selected===upcoming&&day===today?'Следующий урок':'Выбранное занятие';
 const review=homework.value?.review??[],pending=homework.value?.pending??[];
 const overdue=pending.filter(row=>row.overdue);
 const nextCount=rows.filter(l=>phase(l)==='planned').length;
 const unclosed=rows.length-complete-nextCount;
 const retry=()=>void reader.refresh();
 const invoke=async(action:TeacherHomeAction)=>{
  if(busy)return;
  setBusy(true);setError('');
  try{await onAction(action);}catch{setError('Не удалось открыть раздел. Попробуйте ещё раз.');}finally{setBusy(false);}
 };
 const button=(label:string,action:TeacherHomeAction,variant:'primary'|'secondary'|'ghost'='secondary',icon?:IconName)=>
  <Button disabled={busy} className={'tas-home-'+variant} data-home-action={action.kind} data-home-lesson={action.kind==='lesson'?action.id:undefined} onClick={event=>{if(action.kind==='add-lesson')event.currentTarget.focus({preventScroll:true});void invoke(action);}} variant={variant}>{icon&&<Icon name={icon}/>}<span>{label}</span></Button>;
 const goToReview=()=>{const title=reviewTitle.current;title?.focus({preventScroll:true});title?.scrollIntoView({block:'start'});};
 const assignmentRows=(items:HomeAssignment[],kind:'review'|'pending')=>
  <ul className="tas-home-work-list">{items.slice(0,3).map((row,i)=><li key={row.id} data-status={kind==='review'?'review':row.overdue?'late':'pending'}>
   <span className="tas-home-avatar" data-alt={i%2===1} aria-hidden="true">{initials(row.name)}</span><div className="tas-home-work-label"><strong>{row.name}</strong><span>{row.title}</span>{kind==='pending'&&row.deadline&&<small>{row.overdue?'Просрочено · ':''}{formatDate(row.deadline)}</small>}</div>
   {kind==='review'?button('Проверить',{kind:'review',key:row.key,assignmentId:row.id},'ghost'):<IconButton disabled={busy} icon="open" label={'Открыть ДЗ: '+row.name} data-home-action="review" onClick={()=>void invoke({kind:'review',key:row.key,assignmentId:row.id})} variant="ghost"/>}
  </li>)}</ul>;
 const count=(n:number,label:string)=><span className="tas-home-count" aria-label={label+': '+n}><DataNumber value={n} motionKey={'teacher-home:'+label}/></span>;
 return <div data-tas-react-teacher-home className="tas-home-route">
  <header className="tas-home-hero">
   <div><p className="tas-home-kicker"><Icon name="calendar"/>{formatDay(today)}</p><h1>День учителя</h1><p className="tas-home-hero-note">Занятия, сроки сдачи и работы на проверку.</p></div>
   <div className="tas-home-actions">{button('Назначить ДЗ',{kind:'add-homework'},'secondary','task')}{button('Запланировать урок',{kind:'add-lesson',day},'primary','calendar')}{review.length>0&&<Button variant="ghost" className="tas-home-review-jump" onClick={goToReview}><Icon name="report"/>На проверку: {review.length}</Button>}</div>
  </header>
  {error&&<p role="alert" className="tas-home-error">{error}</p>}
  {onboarding?.status==='ready'&&onboarding.value&&<section data-tas-surface className="tas-home-panel tas-home-onboarding" aria-label="Начало работы"><h2>Начните с первого ученика</h2><p>Добавьте ученика, чтобы запланировать первое занятие.</p>{button('К добавлению ученика',{kind:'students'},'primary')}</section>}
  <div className="tas-home-agenda-grid">
   {selected?<section data-tas-surface data-tas-tone="lesson" data-phase={selectedPhase} className="tas-home-panel tas-home-focus" aria-label="Выбранное занятие">
    <div className="tas-home-focus-identity"><p className="tas-home-kicker"><span className="tas-home-focus-dot" aria-hidden="true"/>{selectedTitle}{selected.kind?' · '+selected.kind:''}</p>
     <div className="tas-home-focus-time">{selected.time.split('–')[0]}{selected.time.includes('–')&&<span>–{selected.time.split('–')[1]}</span>}</div><h2>{selected.name}</h2>
     {selected.participantCount>1&&<p className="tas-home-focus-caption">Участников: {selected.participantCount}</p>}
     <div className="tas-home-focus-action">{button(selectedPhase==='complete'?'История занятия':selectedPhase==='awaiting'?'Открыть журнал':'Открыть занятие',{kind:'lesson',id:selected.id,day},'primary',selectedPhase==='planned'||selectedPhase==='scheduledTime'?'calendar':'report')}</div>
    </div><LessonArtwork/>
   </section>:<section data-tas-surface className="tas-home-panel tas-home-free" aria-label="Занятие"><ReadState section={lessons} retry={retry}>{()=> <><h2>Свободный день</h2><p>Занятий пока нет.</p></>}</ReadState></section>}
   <section data-tas-surface className="tas-home-panel tas-home-plan" aria-label="План дня">
    <h2>{day===today?'План на сегодня':'План дня'}<Icon name="calendar"/></h2>
    <ReadState section={lessons} retry={retry}>{items=><><div className="tas-home-plan-total"><DataNumber value={items.length} motionKey={'teacher-home:'+day+':planned'}/><span>{lessonsWord(items.length)}</span></div>
     <div className="tas-home-plan-progress">{items.length>0&&(items.length<=8?<><DataStack className="tas-home-plan-segments" motionKey={'teacher-home:'+day+':progress'} revision={complete+':'+items.length}>{items.map((_,i)=><span key={i} data-completed={i<complete}/>)}</DataStack></>:<DataProgress label="Проведено занятий" motionKey={'teacher-home:'+day+':progress'} value={complete} max={items.length}/>)}
      {items.length>0&&<div className="tas-home-plan-caption"><span><b>{complete}</b> проведено</span>{unclosed>0&&<span><b>{unclosed}</b> не завершено</span>}<span><b>{nextCount}</b> впереди</span></div>}
     </div></>}</ReadState>
   </section>
  </div>
  <div className="tas-home-body-grid">
   <section data-tas-surface className="tas-home-panel tas-home-agenda" aria-label="Расписание">
    <header className="tas-home-panel-head"><div><h2>Расписание</h2><p className="tas-home-caption">{day===today?'Сегодня':formatDay(day)}{lessons.status==='ready'?', '+rows.length+' '+lessonsWord(rows.length):''}</p></div>{button('Всё расписание',{kind:'calendar',day},'ghost','open')}</header>
    <div className="tas-home-day-nav" aria-label="Дата расписания"><IconButton icon="left" label="Предыдущий день" onClick={()=>reader.moveDay(-1)}/>{day!==today?<Button variant="ghost" onClick={reader.setToday}>Сегодня</Button>:<span aria-current="date">Сегодня</span>}<IconButton icon="right" label="Следующий день" onClick={()=>reader.moveDay(1)}/></div>
    <ReadState section={lessons} retry={retry}>{items=>items.length>0?<ul className="tas-home-timeline">{items.map(row=><li key={row.id}><button className="tas-home-lesson-row" type="button" aria-pressed={selected?.id===row.id} data-home-select={row.id} data-completed={row.completed} onClick={()=>setSelection({day,id:row.id})}>
     <span className="tas-home-time"><b>{row.time.split('–')[0]}</b>{row.durationMinutes>0&&<small>{row.durationMinutes} мин</small>}</span><span className="tas-home-line-dot" aria-hidden="true"/><span className="tas-home-lesson-label"><strong>{row.name}</strong>{row.kind&&<small>{row.kind}</small>}</span><span className="tas-home-phase" data-phase={phase(row)}>{phaseText(row)}</span><Icon name="open"/>
    </button></li>)}</ul>:<p className="tas-home-message">На этот день занятий пока нет.</p>}</ReadState>
   </section>
   <div className="tas-home-work-grid">
    <section data-tas-surface data-tas-tone="review" className="tas-home-panel tas-home-review" aria-label="Работы на проверку"><header className="tas-home-panel-head"><Icon name="report"/><div><h2 tabIndex={-1} ref={reviewTitle}>На проверку</h2>{homework.status==='ready'&&<small>Работы на платформе</small>}</div>{homework.status==='ready'&&count(review.length,'Ответов на проверку')}</header><ReadState section={homework} retry={retry}>{()=>review.length?assignmentRows(review,'review'):<p className="tas-home-message">Нет работ на проверку.</p>}</ReadState>{review.length>0&&<footer>{button('Все ДЗ',{kind:'homework'},'ghost','open')}{review.length>3&&<small>Показаны 3 из {review.length}</small>}</footer>}</section>
    <section data-tas-surface data-tas-tone="wait" className="tas-home-panel tas-home-pending" aria-label="Сроки сдачи"><header className="tas-home-panel-head"><Icon name="calendar"/><div><h2>Ждут сдачи</h2>{homework.status==='ready'&&overdue.length>0&&<small>{overdue.length} просрочено</small>}</div>{homework.status==='ready'&&count(pending.length,'Несданных работ учеников')}</header><ReadState section={homework} retry={retry}>{()=>pending.length?assignmentRows(pending,'pending'):<p className="tas-home-message">Нет работ, ожидающих сдачи.</p>}</ReadState>{pending.length>3&&<footer>{button('Все ДЗ',{kind:'homework'},'ghost','open')}<small>Показаны 3 из {pending.length}</small></footer>}</section>
    {homework.status==='ready'&&<small className="tas-home-scope">По последним 300 назначениям на платформе. Внешние работы — в разделе ДЗ.</small>}
   </div>
  </div>
  {reminders&&onReminderSettings&&<TeacherReminders api={reminders} settings={onReminderSettings} open={async row=>{await onAction(row.kind==='lesson'?{kind:'lesson',id:row.sourceId,day:dayIso.format(new Date(row.scheduledAt))}:{kind:'overdue'});}}/>}
  {debts&&<section data-tas-surface className="tas-home-panel tas-home-debts" aria-label="Просроченные оплаты"><ReadState section={debts} retry={retry}>{value=><><div>{value.total>0?<details key={day} className="tas-home-debt-details"><summary>Просроченные оплаты: <b>{value.total}</b></summary><ul>{value.items.map(d=><li key={d.membershipId}><span>{d.name}</span><b>{currency.format(d.amount)}</b></li>)}</ul>{value.total>value.items.length&&<small>Показаны {value.items.length} из {value.total}</small>}{button('Все просроченные',{kind:'overdue'},'ghost','open')}</details>:<p className="tas-home-debt-zero">Просроченных оплат нет</p>}</div>{button('Оплаты',{kind:'invoices'},'ghost','invoices')}</>}</ReadState></section>}
 </div>;
}
