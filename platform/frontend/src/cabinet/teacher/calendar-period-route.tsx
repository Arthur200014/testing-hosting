import {noticeReadState} from '../shared/ReadState';
import {ActionIcon} from '../action-icon';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CSSProperties} from 'react';
import type {CalendarModel,CalendarOccurrence,CalendarPlanSeed,PlanCommand} from './calendar-data';
import {calendarInitialMinute,calendarNow,calendarDefaultPlanSeed,clock,occurrenceSeed} from './calendar-data';
import {CalendarPlanner} from './calendar-route';
import {buildPeriod,periodDays,periodShift,miniShift} from './calendar-period-data';
import type {RegisterLeaveGuard} from './leave-guard';
import './route-base.css';
import './calendar-period-route.css';
export type PeriodAction={kind:'day';day:string}|{kind:'mode';mode:'day'|'week'|'month';day:string}|{kind:'mini-date';day:string}|{kind:'lesson';id:string}|{kind:'retry'};
type Props={model:CalendarModel;mode:'week'|'month';today:string;miniDay:string;miniStatus:'ready'|'loading'|'error';onAction:(a:PeriodAction)=>void|Promise<void>;save:(c:PlanCommand)=>Promise<void>;refresh:()=>Promise<void>;registerLeaveGuard?:RegisterLeaveGuard};
const weekday=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const fmt=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',...options}).format(new Date(day+'T12:00:00Z'));
const longDay=(day:string)=>fmt(day,{weekday:'long',day:'numeric',month:'long'});
export function TeacherCalendarPeriod({model,mode,today,miniDay,miniStatus,onAction,save,refresh,registerLeaveGuard}:Props){
 const [editing,setEditing]=useState<CalendarPlanSeed|null>(null),[notice,setNotice]=useState('');
 const [active,setActive]=useState(9*2);
 const scroll=useRef<HTMLDivElement>(null),weekGrid=useRef<HTMLDivElement>(null),monthScroll=useRef<HTMLDivElement>(null);
 const days=useMemo(()=>periodDays(model.day,mode),[model.day,mode]);
 const miniDays=useMemo(()=>periodDays(miniDay,'month'),[miniDay]);
 const combined=useMemo(()=>model.status==='ready'||miniStatus==='ready'?new Map(buildPeriod(model,[...new Set([...days,...miniDays,model.day])]).map(d=>[d.day,d.rows])):new Map<string,CalendarOccurrence[]>(),[model,days,miniDays,miniStatus]);
 const initialized=useRef<string|null>(null),scrollTop=useRef(0),scrollLeft=useRef(0);
 const jump=(minute:number)=>{const node=scroll.current,grid=weekGrid.current;if(node&&grid)node.scrollTop=minute*grid.offsetHeight/1440;};
 const showWeekDay=(day:string)=>{const node=scroll.current,grid=weekGrid.current;if(!node||!grid)return;const column=grid.querySelector<HTMLElement>('[data-week-day="'+day+'"]');const axis=grid.querySelector<HTMLElement>('.tas-period-axis');if(!column||!axis)return;node.scrollLeft=Math.max(0,column.offsetLeft-axis.offsetWidth);scrollLeft.current=node.scrollLeft;};
 const showMonthDay=(day:string)=>{
  const node=monthScroll.current,cell=node?.querySelector<HTMLElement>('[data-month-day="'+day+'"]');
  if(!node||!cell)return;
  const viewport=node.getBoundingClientRect(),target=cell.getBoundingClientRect();
  const head=node.querySelector<HTMLElement>('.tas-period-weekday')?.offsetHeight??0;
  if(node.scrollWidth>node.clientWidth)node.scrollLeft+=target.left-viewport.left-(node.clientWidth-target.width)/2;
  if(node.scrollHeight>node.clientHeight)node.scrollTop+=target.top-viewport.top-head-4;
 };
 useLayoutEffect(()=>{if(mode==='week'&&model.status==='ready'&&scroll.current){const key=mode+':'+model.day;if(initialized.current!==key){initialized.current=key;jump(calendarInitialMinute(model.day,combined.get(model.day)??[]));showWeekDay(model.day);scrollTop.current=scroll.current.scrollTop;}else {scroll.current.scrollTop=scrollTop.current;scroll.current.scrollLeft=scrollLeft.current;}}else if(mode==='month')initialized.current=null;},[mode,model.status,model.day]);
 // Only reposition on a mode/day change (not on refreshed lesson data).
 // Scroll the calendar itself, never the outer page or the user's keyboard focus.
 useLayoutEffect(()=>{
  const node=monthScroll.current;
  if(mode!=='month'||model.status!=='ready'||!node)return;
  showMonthDay(model.day);
  let width=node.clientWidth;
  const observer=new ResizeObserver(()=>{if(width!==node.clientWidth){width=node.clientWidth;showMonthDay(model.day);}});
  observer.observe(node);return()=>observer.disconnect();
 },[mode,model.status,model.day]);
 const fire=async(a:PeriodAction)=>{setNotice('');try{await onAction(a);}catch{setNotice('Не удалось открыть выбранное действие.');}};
 const open=(day:string,minute?:number)=>setEditing(minute===undefined?calendarDefaultPlanSeed(day):{day,minute});
 const event=(e:CalendarOccurrence)=>e.kind==='lesson'?void fire({kind:'lesson',id:e.id}):setEditing(occurrenceSeed(e));
 const saved=async()=>{setEditing(null);setNotice('Занятие сохранено.');try{await refresh();}catch{setNotice('Занятие сохранено, но расписание не обновилось. Повторите загрузку.');}};
 const title=mode==='week'?fmt(days[0]??model.day,{day:'numeric',month:'short'})+' – '+fmt(days.at(-1)??model.day,{day:'numeric',month:'short',year:'numeric'}):fmt(model.day,{month:'long',year:'numeric'});
 return <div data-tas-react-calendar-period={mode} className="tas-period-route">
  <header className="tas-period-header"><div><p>Расписание · МСК</p><h1>{title}</h1></div><div className="tas-period-controls"><div role="group" aria-label="Режим календаря">{(['day','week','month'] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>void fire({kind:'mode',mode:m,day:model.day})}>{m==='day'?'День':m==='week'?'Неделя':'Месяц'}</button>)}</div><button type="button" onClick={()=>{if(model.day!==today){void fire({kind:'day',day:today});return;}if(mode==='week'){jump(Math.max(0,calendarNow().minute-60));showWeekDay(today);}else showMonthDay(today);}}>Сегодня</button><button type="button" className="tas-action-icon" aria-label="Предыдущий период" title="Предыдущий период" onClick={()=>void fire({kind:'day',day:periodShift(model.day,mode,-1)})}><ActionIcon name="left"/></button><button type="button" className="tas-action-icon" aria-label="Следующий период" title="Следующий период" onClick={()=>void fire({kind:'day',day:periodShift(model.day,mode,1)})}><ActionIcon name="right"/></button><button type="button" className="tas-period-primary" disabled={model.status!=='ready'} onClick={()=>open(model.day)}>Добавить занятие</button></div></header>
  {notice&&<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
  {model.status==='loading'?<p role="status" data-tas-read-state="loading">Загружаем расписание…</p>:model.status==='error'?<div role="alert" data-tas-read-state="error">Расписание недоступно. <button type="button" onClick={()=>void fire({kind:'retry'})}>Повторить</button></div>:<div className="tas-period-layout"><section data-tas-surface className="tas-period-surface" aria-label={mode==='week'?'Неделя':'Месяц'}>
   {mode==='week'?<><div className="tas-period-week-nav"><p>К нужному дню · листайте расписание влево или вправо</p><div role="group" aria-label="Прокрутить неделю к дню">{days.map(d=><button key={d} type="button" aria-current={d===today?'date':undefined} aria-label={'Показать '+longDay(d)} onClick={()=>showWeekDay(d)}>{fmt(d,{weekday:'short',day:'numeric'})}</button>)}</div></div><div ref={scroll} onScroll={e=>{scrollTop.current=e.currentTarget.scrollTop;scrollLeft.current=e.currentTarget.scrollLeft;}} className="tas-period-week-scroll" role="region" aria-label="Недельное расписание, доступна прокрутка">
    <div className="tas-period-week-head"><span>МСК</span>{days.map(d=><div key={d} className={d===today?'is-today':d===model.day?'is-selected':undefined}><button type="button" aria-current={d===today?'date':undefined} onClick={()=>void fire({kind:'mode',mode:'day',day:d})}>{fmt(d,{weekday:'short',day:'numeric'})}</button><button type="button" className="tas-period-week-add" aria-label={'Добавить занятие '+longDay(d)} onClick={()=>open(d)}>＋</button></div>)}</div>
    <div className="tas-period-week-grid" ref={weekGrid}><div className="tas-period-axis" aria-hidden="true">{Array.from({length:24},(_,i)=><span key={i}>{clock(i*60)}</span>)}</div>{days.map((d,column)=><div className={'tas-period-column'+(d===today?' is-today':d===model.day?' is-selected':'')} data-week-day={d} key={d} role="group" aria-label={longDay(d)}>
      {Array.from({length:48},(_,i)=><button type="button" className="tas-period-slot" key={i} data-period-cell={column*48+i} tabIndex={active===column*48+i?0:-1} aria-label={'Добавить занятие '+longDay(d)+', '+clock(i*30)} onFocus={()=>setActive(column*48+i)} onClick={()=>open(d,i*30)} onKeyDown={e=>{const delta=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:e.key==='ArrowRight'?48:e.key==='ArrowLeft'?-48:0;if(!delta)return;e.preventDefault();const n=Math.min(335,Math.max(0,column*48+i+delta));setActive(n);weekGrid.current?.querySelector<HTMLButtonElement>('[data-period-cell="'+n+'"]')?.focus();}}><span>{clock(i*30)} ＋</span></button>)}
      {(combined.get(d)??[]).map(e=><button key={e.kind+':'+e.id+':'+e.start} type="button" className={'tas-period-event '+(e.kind==='rule'?'is-rule':'')} data-period-event={e.id} aria-label={e.name+' · '+e.time+(e.kind==='rule'?' · регулярный слот':' · занятие')} style={{'--event-top':e.top+'%','--event-fraction':e.fraction+'%','--event-lane':e.lane,'--event-lanes':e.lanes} as CSSProperties} onClick={()=>event(e)}><strong>{e.name}</strong><small>{e.time}</small></button>)}
    </div>)}</div></div></>:<><p className="tas-period-scroll-hint">Прокрутите календарь, чтобы увидеть другие дни.</p><div ref={monthScroll} className="tas-period-month-scroll" role="region" aria-label="Месячное расписание, доступна прокрутка"><div className="tas-period-month-grid" role="group" aria-label="Календарь на месяц">{weekday.map(d=><span className="tas-period-weekday" key={d}>{d}</span>)}{days.map(d=>{const rows=combined.get(d)??[];return <div className={'tas-period-month-cell'+(d===model.day?' is-selected':'')+(d===today?' is-today':'')} key={d} data-month-day={d}><div><button type="button" aria-label={'Выбрать '+longDay(d)} aria-current={d===today?'date':undefined} aria-pressed={d===model.day} onClick={()=>void fire({kind:'day',day:d})}>{Number(d.slice(8))}</button><button type="button" className="tas-period-month-add" aria-label={'Добавить занятие '+longDay(d)} onClick={()=>open(d)}>＋</button></div>{rows.slice(0,2).map(e=><button type="button" key={e.kind+':'+e.id+':'+e.start} className={'tas-period-preview '+(e.kind==='rule'?'is-rule':'')} aria-label={e.name+' · '+e.time} onClick={()=>void fire({kind:'mode',mode:'day',day:d})}><small>{e.time}</small><strong>{e.name}</strong></button>)}{rows.length>2&&<button type="button" onClick={()=>void fire({kind:'mode',mode:'day',day:d})}>Ещё {rows.length-2}</button>}</div>;})}</div></div></>}
  </section><aside data-tas-surface className="tas-period-side">{mode==='week'&&<section aria-label="Быстрый выбор даты"><header className="tas-period-header"><button type="button" className="tas-action-icon" aria-label="Предыдущий месяц мини-календаря" title="Предыдущий месяц мини-календаря" onClick={()=>void fire({kind:'mini-date',day:miniShift(miniDay,-1)})}><ActionIcon name="left"/></button><strong>{fmt(miniDay,{month:'long',year:'numeric'})}</strong><button type="button" className="tas-action-icon" aria-label="Следующий месяц мини-календаря" title="Следующий месяц мини-календаря" onClick={()=>void fire({kind:'mini-date',day:miniShift(miniDay,1)})}><ActionIcon name="right"/></button></header><div className="tas-period-mini">{weekday.map(d=><span key={d}>{d}</span>)}{miniDays.map(d=><button key={d} type="button" aria-label={longDay(d)} aria-current={d===today?'date':undefined} aria-pressed={d===model.day} onClick={()=>void fire({kind:'day',day:d})}>{Number(d.slice(8))}{miniStatus==='ready'&&!!combined.get(d)?.length&&<i aria-hidden="true"/>}</button>)}</div>{miniStatus==='loading'&&<p role="status" data-tas-read-state="loading">Загружаем события…</p>}{miniStatus==='error'&&<p role="alert">События мини-календаря недоступны.</p>}</section>}
  <section aria-label="Занятия выбранного дня"><h2>{longDay(model.day)}</h2>{(combined.get(model.day)??[]).map(e=><button type="button" key={e.kind+':'+e.id+':'+e.start} className="tas-period-side-event" onClick={()=>event(e)}><strong>{e.name}</strong><small>{e.time}{e.kind==='rule'?' · регулярный слот':''}</small></button>)}{!combined.get(model.day)?.length&&<p>Занятий нет.</p>}<button type="button" onClick={()=>void fire({kind:'mode',mode:'day',day:model.day})}>Открыть день</button></section>
  </aside></div>}
  {editing&&model.status==='ready'&&<CalendarPlanner model={model} seed={editing} save={save} onCancel={()=>setEditing(null)} onSaved={saved} registerLeaveGuard={registerLeaveGuard}/>}
 </div>;
}
