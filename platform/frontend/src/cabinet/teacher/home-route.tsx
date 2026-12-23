import {useEffect,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import type {TeacherHomeAction,TeacherHomeReader,HomeSection,HomeAssignment} from './home-data';
import './home-route.css';

const moscow='Europe/Moscow';
const formatDay=(day:string)=>new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,weekday:'long',day:'numeric',month:'long'}).format(new Date(day+'T12:00:00+03:00'));
const formatDate=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('ru-RU',{timeZone:moscow,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(date)):'Срок не указан';
const money=(n:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n);
function ReadState<T>({section,retry,children}:{section:HomeSection<T>;retry:()=>void;children:(value:T)=>ReactNode}){
 if(section.status==='loading')return <p role="status" className="tas-home-message">Загружаем данные…</p>;
 if(section.status==='error')return <div className="tas-home-message" role="alert">Не удалось загрузить данные. <button type="button" className="tas-home-link" onClick={retry}>Повторить</button></div>;
 return section.value!==null?children(section.value):null;
}
type Props={reader:TeacherHomeReader;onAction:(action:TeacherHomeAction)=>void|Promise<void>};
export function TeacherHomeRoute({reader,onAction}:Props){
 const snapshot=useSyncExternalStore(reader.subscribe,reader.getSnapshot,reader.getSnapshot);
 const {day,today,lessons,homework,debts}=snapshot;
 const [selection,setSelection]=useState<{day:string;id:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{reader.start();},[reader]);
 useEffect(()=>{setSelection(null);setError('');},[reader]);
 const rows=lessons.value??[];
 const selected=(selection?.day===day?rows.find(l=>l.id===selection.id):undefined)??rows.find(l=>!l.completed)??rows[0];
 const complete=rows.filter(l=>l.completed).length;
 const invoke=async(action:TeacherHomeAction)=>{
  if(busy)return;
  setBusy(true);setError('');
  try{await onAction(action);}catch{setError('Не удалось открыть раздел. Попробуйте ещё раз.');}finally{setBusy(false);}
 };
 const button=(label:string,action:TeacherHomeAction,primary=false)=><button type="button" disabled={busy} className={primary?'tas-home-primary':'tas-home-secondary'} data-home-action={action.kind} {...(action.kind==='lesson'?{'data-home-lesson':action.id}:{})} onClick={()=>void invoke(action)}>{label}</button>;
 const retry=()=>void reader.refresh();
 const assignmentRows=(rows:HomeAssignment[],kind:'review'|'pending')=>rows.length?
  <ul className="tas-home-work-list">{rows.slice(0,3).map(row=><li key={row.id}><div className="tas-home-work-label"><strong>{row.name}</strong><span>{row.title}</span><small>{kind==='review'?'Сдано '+formatDate(row.submitted):row.overdue?'Просрочено · '+formatDate(row.deadline):formatDate(row.deadline)}</small></div>{button(kind==='review'?'Проверить':'Открыть',{kind:'review',key:row.key,assignmentId:row.id})}</li>)}</ul>:
  <p className="tas-home-message">{kind==='review'?'Нет работ на проверку среди последних назначений.':'Нет ожидающих сдачи работ среди последних назначений.'}</p>;
 return <div data-tas-react-teacher-home className="tas-home-route">
  <header className="tas-home-hero">
   <div><p className="tas-home-kicker">{formatDay(today)}</p><h1>День учителя</h1><p className="tas-home-hero-note">Занятия, сроки сдачи и работы на проверку.</p></div>
   <div className="tas-home-actions">{button('Создать ДЗ',{kind:'add-homework'})}{button('Запланировать урок',{kind:'add-lesson',day},true)}</div>
  </header>
  {error&&<p role="alert" className="tas-home-error">{error}</p>}
  <div className="tas-home-agenda-grid">
   <section data-tas-surface className="tas-home-panel tas-home-agenda" aria-label="Расписание">
    <header className="tas-home-panel-head"><div><p className="tas-home-kicker">Расписание</p><h2>{day===today?'Сегодня':formatDay(day)}</h2></div><div className="tas-home-day-nav"><button type="button" aria-label="Предыдущий день" onClick={()=>reader.moveDay(-1)}>‹</button><button type="button" onClick={reader.setToday} disabled={day===today}>Сегодня</button><button type="button" aria-label="Следующий день" onClick={()=>reader.moveDay(1)}>›</button></div></header>
    <ReadState section={lessons} retry={retry}>{items=><>
     {items.length>0?<><div className="tas-home-progress-label"><span>Проведено занятий</span><strong>{complete} из {items.length}</strong></div><progress aria-label="Проведено занятий" value={complete} max={items.length}/><ul className="tas-home-timeline">{items.map(row=><li key={row.id}><button className="tas-home-lesson-row" type="button" aria-pressed={selected?.id===row.id} data-home-select={row.id} onClick={()=>setSelection({day,id:row.id})}><span className="tas-home-time">{row.time}</span><span className="tas-home-line-dot" aria-hidden="true"/><span className="tas-home-lesson-label"><strong>{row.name}</strong><small>{row.completed?'Проведено':'Запланировано'}</small></span><span className="tas-home-arrow" aria-hidden="true">›</span></button></li>)}</ul></>:<p className="tas-home-message">На этот день занятий пока нет.</p>}
    </>}</ReadState>
    <footer>{button('В расписание',{kind:'calendar',day})}</footer>
   </section>
   <section data-tas-surface className="tas-home-panel tas-home-focus" aria-label="Выбранное занятие">
    <p className="tas-home-kicker">Выбранное занятие</p>
    <ReadState section={lessons} retry={retry}>{()=>selected?<><div className="tas-home-focus-time">{selected.time}</div><h2>{selected.name}</h2><p>{selected.completed?'Проведено':'Запланировано'}</p><p className="tas-home-focus-caption">{formatDay(day)} · {selected.participantCount} участн.</p><div className="tas-home-focus-action">{button('Открыть занятие',{kind:'lesson',id:selected.id,day},true)}</div></>:<><h2>Свободное время</h2><p>Запланируйте следующее занятие.</p>{button('Добавить занятие',{kind:'add-lesson',day},true)}</>}</ReadState>
   </section>
  </div>
  <div className="tas-home-work-grid">
   <section data-tas-surface className="tas-home-panel" aria-label="Работы на проверку"><header className="tas-home-panel-head"><div><p className="tas-home-kicker">Домашние задания</p><h2>Проверить ДЗ</h2></div></header><ReadState section={homework} retry={retry}>{value=>assignmentRows(value.review,'review')}</ReadState><footer>{button('Все ДЗ',{kind:'homework'})}<span className="tas-home-caption">Из последних назначений</span></footer></section>
   <section data-tas-surface className="tas-home-panel" aria-label="Сроки сдачи"><header className="tas-home-panel-head"><div><p className="tas-home-kicker">Домашние задания</p><h2>Ожидают сдачи</h2></div></header><ReadState section={homework} retry={retry}>{value=>assignmentRows(value.pending,'pending')}</ReadState><footer>{button('Все ДЗ',{kind:'homework'})}<span className="tas-home-caption">Из последних назначений</span></footer></section>
  </div>
  <div className="tas-home-more">{button('Ученики',{kind:'students'})}{debts&&<ReadState section={debts} retry={retry}>{value=><><span>Просроченные оплаты: {value.total}</span>{value.items.map(d=><span key={d.membershipId}>{d.name}: {money(d.amount)}</span>)}{button('Оплаты',{kind:'invoices'})}{value.total>0&&button('Просроченные',{kind:'overdue'})}</>}</ReadState>}</div>
 </div>;
}
