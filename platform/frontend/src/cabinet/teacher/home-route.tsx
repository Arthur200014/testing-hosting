import {TeacherReminders} from './reminders/TeacherReminders';
import type {ReminderApi} from './reminders/reminders-api';
import {DataNumber} from '../shared/data-motion';
import {LoadingState,ErrorState} from '../shared/ReadState';
import {Button,IconButton} from '../shared/Button';
import {Icon,type IconName} from '../shared/Icon';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import type {TeacherHomeAction,TeacherHomeReader,HomeSection,HomeAssignment,HomeLesson} from './home-data';
import {lessonPhaseAt,lessonPhaseNames} from './lessons/lesson-journal-data';
import './route-base.css';
import './home-route.css';

const moscow='Europe/Moscow';
const formatDay=(day:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,weekday:'long',day:'numeric',month:'long'}).format(new Date(day+'T12:00:00+03:00'));
const formatDate=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(date)):'Срок не указан';
const moscowDay=(date:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:moscow,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date));
const money=(n:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n);
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(n=>n[0]?.toLocaleUpperCase('ru')).join('')||'У';
const PAGE_SIZE=5;
const narrowQuery='(max-width:980px)';
const isNarrow=()=>typeof window!=='undefined'&&window.matchMedia(narrowQuery).matches;
const watchNarrow=(change:()=>void)=>{const media=window.matchMedia(narrowQuery);media.addEventListener('change',change);return ()=>media.removeEventListener('change',change);};
type WorkFilter='all'|'submitted'|'pending';
function TimeRange({row}:{row:HomeLesson}){
 const [start,end]=row.time.split(/\s*[–—-]\s*/);
 return <span className="tas-home-time"><span>{start}</span>{end&&<><span className="th-sr-separator">–</span><small>{end}</small></>}</span>;
}
function ReadState<T>({section,retry,children}:{section:HomeSection<T>;retry:()=>void;children:(value:T)=>ReactNode}){
 if(section.status==='loading')return <LoadingState className="th-message">Загружаем данные…</LoadingState>;
 if(section.status==='error')return <ErrorState className="th-message">Не удалось загрузить данные. <button type="button" className="th-link" onClick={retry}>Повторить</button></ErrorState>;
 return section.value!==null?children(section.value):null;
}
type Props={reader:TeacherHomeReader;teacherName?:string;onAction:(action:TeacherHomeAction)=>void|Promise<void>;reminders?:ReminderApi;onReminderSettings?:()=>void};
export function TeacherHomeRoute({reader,teacherName,onAction,reminders,onReminderSettings}:Props){
 const snapshot=useSyncExternalStore(reader.subscribe,reader.getSnapshot,reader.getSnapshot);
 const narrow=useSyncExternalStore(watchNarrow,isNarrow,()=>false);
 const {day,today,now,lessons,homework,debts,onboarding}=snapshot;
 const [selection,setSelection]=useState<{day:string;id:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const [filter,setFilter]=useState<WorkFilter>('all'),[workPage,setWorkPage]=useState(0);
 useEffect(()=>{reader.start();},[reader]);
 useEffect(()=>{setSelection(null);setError('');setFilter('all');setWorkPage(0);},[reader]);
 const workTitle=useRef<HTMLHeadingElement>(null),mobileNext=useRef<HTMLElement>(null);
 const rows=lessons.value??[];
 const phase=(row:HomeLesson)=>lessonPhaseAt(row.completed,row.startsAt,row.durationMinutes,now);
 const current=rows.find(l=>phase(l)==='scheduledTime');
 const next=rows.find(l=>!l.completed&&l.startsAt>=now)??rows.find(l=>!l.completed);
 const selected=(selection?.day===day?rows.find(l=>l.id===selection.id):undefined)??current??next??rows[0];
 const status=(row:HomeLesson)=>row===next&&day===today&&phase(row)==='planned'?'Ближайший':lessonPhaseNames[phase(row)];
 const lessonButton=(row:HomeLesson)=>row.completed?'История занятия':phase(row)==='awaiting'?'Открыть журнал':'Открыть занятие';
 const invoke=async(action:TeacherHomeAction)=>{
  if(busy)return;
  setBusy(true);setError('');
  try{await onAction(action);}catch{setError('Не удалось открыть раздел. Попробуйте ещё раз.');}finally{setBusy(false);}
 };
 const button=(label:string,action:TeacherHomeAction,primary=false)=><Button disabled={busy} className={primary?'tas-home-primary':'tas-home-secondary'} data-home-action={action.kind} {...(action.kind==='lesson'?{'data-home-lesson':action.id}:{})} onClick={event=>{if(action.kind==='add-lesson')event.currentTarget.focus({preventScroll:true});void invoke(action);}} variant={primary?'primary':'secondary'}>{label}</Button>;
 const quick=(title:string,subtitle:string,icon:IconName,action:TeacherHomeAction|null,kind:string)=><Button className="th-quick" aria-label={title} disabled={busy||!action} data-home-action={kind} onClick={event=>{if(kind==='add-lesson')event.currentTarget.focus({preventScroll:true});if(action)void invoke(action);}}><span className="th-avatar th-quick-icon" data-home-signal={kind==='add-homework'?'review':kind==='mark-lesson'?'ok':kind==='add-material'?'library':undefined}><Icon name={icon}/></span><span><strong>{title}</strong><small>{subtitle}</small></span><Icon name="open"/></Button>;
 const selectLesson=(row:HomeLesson)=>{
  setSelection({day,id:row.id});
  if(narrow)requestAnimationFrame(()=>{mobileNext.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});mobileNext.current?.scrollIntoView({block:'start'});});
 };
 const retry=()=>void reader.refresh();
 const review=homework.value?.review??[],pending=homework.value?.pending??[],assignments=homework.value?.all??[];
 const overdue=pending.filter(row=>row.overdue),dueToday=pending.filter(row=>!row.overdue&&row.deadline&&Number.isFinite(Date.parse(row.deadline))&&moscowDay(row.deadline)===today);
 const submittedCount=assignments.length-pending.length;
 const shown=filter==='all'?assignments:filter==='pending'?pending:assignments.filter(row=>Boolean(row.submitted));
 const actualPage=Math.min(workPage,Math.max(0,Math.ceil(shown.length/PAGE_SIZE)-1));
 const selectFilter=(value:WorkFilter)=>{setFilter(value);setWorkPage(0);};
 const count=(n:number,label:string,tone?:'review')=><span className="th-count" data-home-signal={n>0?tone:undefined} aria-label={label+': '+n}><DataNumber value={n} motionKey={'teacher-home:'+label}/></span>;
 const assignmentAction=(row:HomeAssignment)=>({kind:'review' as const,key:row.key,assignmentId:row.id});
 const assignmentStatus=(row:HomeAssignment)=>row.submitted?row.scorePercent==null?'Сдано':'Проверено · '+row.scorePercent+'%':row.overdue?'Просрочено':'Не сдано';
 const teacherLabel=teacherName?.trim();
 return <div data-tas-react-teacher-home className="tas-home-route">
  <header className="tas-home-hero" data-tas-surface data-tas-tone="lesson">
   <div><p className="th-kicker"><Icon name="calendar"/>{formatDay(today)}</p><h1>Добрый день{teacherLabel?', '+teacherLabel:''}!</h1></div>
   <span className="th-hero-mark" aria-hidden="true"><Icon name="learningPath" kind="nav"/></span>
  </header>
  {error&&<p role="alert" className="th-error">{error}</p>}
  {narrow&&selected&&<section ref={mobileNext} className="th-panel tas-home-mobile-next" data-tas-surface aria-label="Выбранный урок" data-home-mobile-selected={selected.id}><span className="th-mobile-time">{selected.time.split(/[–—-]/)[0]}</span><div><p className="th-kicker">{status(selected)}</p><strong>{selected.name}</strong></div>{button(lessonButton(selected),{kind:'lesson',id:selected.id,day},true)}</section>}
  <section className="th-quick-actions" data-tas-surface aria-label="Быстрые действия">
   {quick('Создать ДЗ','Назначить ученику','homework',{kind:'add-homework'},'add-homework')}
   {quick('Отметить урок','Посещаемость и запись','report',selected?{kind:'lesson',id:selected.id,day}:null,'mark-lesson')}
   {quick('Запланировать урок','Выбрать ученика и время','calendar',{kind:'add-lesson',day},'add-lesson')}
   {quick('Добавить материал','В библиотеку','library',{kind:'add-material'},'add-material')}
  </section>
  {onboarding?.status==='ready'&&onboarding.value&&<section data-tas-surface className="th-panel" aria-label="Начало работы"><h2>Начните с первого ученика</h2><p>Добавьте ученика, настройте класс и запланируйте первый урок.</p>{button('К добавлению ученика',{kind:'students'},true)}</section>}
  <div className="th-main-grid tas-home-agenda-grid">
   <section data-tas-surface className="th-panel tas-home-agenda" aria-label="Расписание">
    <header className="th-panel-head"><div><p className="th-kicker"><Icon name="calendar"/>Расписание</p><h2>{day===today?'Уроки сегодня':formatDay(day)} {lessons.status==='ready'&&count(rows.length,'Уроков')}</h2></div><div className="tas-home-day-nav"><IconButton icon="left" label="Предыдущий день" onClick={()=>reader.moveDay(-1)}/><IconButton icon="right" label="Следующий день" onClick={()=>reader.moveDay(1)}/>{day!==today&&<Button onClick={reader.setToday}>Сегодня</Button>}{button('Календарь',{kind:'calendar',day})}</div></header>
    <ReadState section={lessons} retry={retry}>{items=>items.length===1&&narrow?<p className="th-caption">Выбранный урок показан выше.</p>:items.length?<ul className="tas-home-timeline">{items.filter(row=>!narrow||selected?.id!==row.id).map(row=><li key={row.id} data-selected={selected?.id===row.id}><div className="tas-home-lesson-row" role={selected?.id===row.id?'region':undefined} aria-label={selected?.id===row.id?'Выбранное занятие':undefined}>
     <button type="button" className="tas-home-select" aria-pressed={selected?.id===row.id} data-home-select={row.id} onClick={()=>selectLesson(row)}><TimeRange row={row}/><span className="th-avatar" aria-hidden="true">{row.participantCount>1?<Icon name="students" kind="nav"/>:initials(row.name)}</span><span className="th-lesson-label"><strong>{row.name}</strong><small>{row.durationMinutes?row.durationMinutes+' мин · ':''}{row.participantCount} участн.</small></span></button>
     <span className="tas-home-status" data-phase={row===next&&day===today&&phase(row)==='planned'?'next':phase(row)}>{status(row)}</span>{button(selected?.id===row.id?lessonButton(row):'Открыть',{kind:'lesson',id:row.id,day},selected?.id===row.id&&!row.completed)}
    </div></li>)}</ul>:<div className="th-empty"><strong>Свободный день</strong><p className="th-message">На этот день занятий пока нет.</p></div>}</ReadState>
   </section>
   <section data-tas-surface data-tas-tone="review" className="th-panel th-review" aria-label="Работы на проверку"><header className="th-panel-head"><div><p className="th-kicker"><Icon name="report"/>Очередь</p><h2>На проверку {homework.status==='ready'&&count(review.length,'Ответов на проверку','review')}</h2></div></header>
    <ReadState section={homework} retry={retry}>{()=>review.length?<ul className="th-review-list">{review.slice(0,3).map(row=><li key={row.id}><Button disabled={busy} className="th-review-row" aria-label="Проверить" aria-describedby={'home-review-'+row.id} data-home-action="review" onClick={()=>void invoke(assignmentAction(row))}><span className="th-avatar" data-home-signal="review" aria-hidden="true">{initials(row.name)}</span><span className="th-work-label" id={'home-review-'+row.id}><strong>{row.name}</strong><span>{row.title}</span><small>{formatDate(row.submitted)}</small></span><Icon name="open"/></Button></li>)}</ul>:<p className="th-message">Нет работ на проверку среди последних назначений.</p>}</ReadState>
    <footer>{review.length>0&&button('Открыть первую работу',assignmentAction(review[0]))}{review.length>3&&<small>Показаны 3 из {review.length}</small>}</footer>
   </section>
   <section data-tas-surface className="th-panel th-submissions" aria-label="Кто сдал домашку">
    <header className="th-panel-head"><div><p className="th-kicker"><Icon name="homework"/>Домашние задания</p><h2 ref={workTitle} tabIndex={-1}>Кто сдал домашку</h2></div>{homework.status==='ready'&&<div className="th-filters" aria-label="Фильтр домашних заданий">{([{id:'all',label:'Все',n:assignments.length},{id:'submitted',label:'Сдали',n:submittedCount},{id:'pending',label:'Не сдали',n:pending.length}] as const).map(item=><Button key={item.id} aria-label={item.label+' '+item.n} aria-pressed={filter===item.id} onClick={()=>selectFilter(item.id)}>{item.label} <small>{item.n}</small></Button>)}</div>}</header>
    <ReadState section={homework} retry={retry}>{()=>shown.length?<><table className="th-table"><thead><tr><th>Ученик</th><th>Задание</th><th>Дедлайн</th><th>Статус</th></tr></thead><tbody>{shown.slice(actualPage*PAGE_SIZE,(actualPage+1)*PAGE_SIZE).map(row=><tr key={row.id} data-home-submission={row.id}>
     <td><button className="th-table-open" type="button" disabled={busy} aria-label={'Открыть работу '+row.name+': '+row.title} onClick={()=>void invoke(assignmentAction(row))}><span className="th-avatar" data-home-signal={row.submitted?'ok':row.overdue?'late':'wait'} aria-hidden="true">{initials(row.name)}</span><span><strong>{row.name}</strong>{narrow&&<small className="th-table-mobile-title">{row.title}</small>}</span></button></td><td>{row.title}</td><td>{formatDate(row.deadline)}</td><td><span className="tas-home-status" data-phase={row.submitted?'complete':row.overdue?'late':'pending'}>{assignmentStatus(row)}</span></td>
    </tr>)}</tbody></table>{shown.length>PAGE_SIZE&&<footer className="tas-home-pages"><small>{actualPage*PAGE_SIZE+1}–{Math.min((actualPage+1)*PAGE_SIZE,shown.length)} из {shown.length}</small><IconButton icon="left" label="Предыдущая страница работ" disabled={actualPage===0} onClick={()=>setWorkPage(actualPage-1)}/><IconButton icon="right" label="Следующая страница работ" disabled={(actualPage+1)*PAGE_SIZE>=shown.length} onClick={()=>setWorkPage(actualPage+1)}/></footer>}</>:<p className="th-message">В выбранной группе нет работ.</p>}</ReadState>
    <footer><small className="th-caption">Последние 300 назначений на платформе</small>{button('Все ДЗ',{kind:'homework'})}</footer>
   </section>
   <section data-tas-surface data-tas-tone="wait" className="th-panel tas-home-pending" aria-label="Сроки сдачи"><p className="th-kicker"><Icon name="calendar"/>Контроль сроков</p><ReadState section={homework} retry={retry}>{()=><><p>Просрочено: <strong data-home-signal={overdue.length?'late':undefined}>{overdue.length}</strong>. Ожидается сегодня: <strong data-home-signal={dueToday.length?'wait':undefined}>{dueToday.length}</strong>.</p><Button className="th-link" onClick={()=>{selectFilter('pending');workTitle.current?.focus({preventScroll:true});workTitle.current?.scrollIntoView({block:'start'});}}>Показать несданные <Icon name="open"/></Button></>}</ReadState></section>
  </div>
  {reminders&&onReminderSettings&&<TeacherReminders api={reminders} settings={onReminderSettings} open={async row=>{await onAction(row.kind==='lesson'?{kind:'lesson',id:row.sourceId,day:moscowDay(row.scheduledAt)}:{kind:'overdue'});}}/>}
  <div className="th-more">{button('Ученики',{kind:'students'})}{debts&&<ReadState section={debts} retry={retry}>{value=><><span>Просроченные оплаты: {value.total}</span>{value.items.map(d=><span key={d.membershipId}>{d.name}: {money(d.amount)}</span>)}{button('Оплаты',{kind:'invoices'})}{value.total>0&&button('Просроченные',{kind:'overdue'})}</>}</ReadState>}</div>
 </div>;
}
