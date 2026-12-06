import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {CSSProperties,ReactNode} from 'react';
type Event=Readonly<{id:string;kind:'lesson'|'rule';start:number;title:string;time:string;weekTime:string;detail:string}>;
type WeekEvent=Event&Readonly<{hour:number;offset:number;hours:number;lane:number;lanes:number}>;
type Day=Readonly<{day:string;label:string;allHours:boolean;firstHour:number;empty:boolean;hours:readonly Readonly<{hour:number;entries:readonly Event[]}>[]}>;
type Week=Readonly<{days:readonly Readonly<{date:string;label:string;day:number;weekday:string;today:boolean;selected:boolean;entries:readonly WeekEvent[]}>[]}>;
const clock=(minute:number)=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
function Slot({date,label,minute}:{date:string;label:string;minute:number}){
 return <button type="button" className="calendar-time-slot" data-calendar-slot={date} data-slot-minute={minute} aria-label={'Добавить занятие '+label+', '+clock(minute)} title={clock(minute)}><span>{clock(minute)} ＋</span></button>;
}
function Slots({date,label,hour,week=false}:{date:string;label:string;hour:number;week?:boolean}){
 return <div className={week?'calendar-week-slots':'calendar-day-slots'}><Slot date={date} label={label} minute={hour*60}/><Slot date={date} label={label} minute={hour*60+30}/></div>;
}
function DayEvent({e}:{e:Event}){
 const saved=e.kind==='lesson';
 return <article className={'calendar-event calendar-'+e.kind} data-calendar-lesson={saved?e.id:undefined} data-calendar-rule={!saved?e.id:undefined}>
  <div className="calendar-event-head"><strong>{e.time}</strong><span className="pill">{saved?'Занятие сохранено':'Регулярный слот'}</span></div><h3>{e.title}</h3><p className={saved?undefined:'small'}>{e.detail}</p>
  {!saved?<p className="muted small">Слот сам по себе не создаёт занятие. Совпадающие сохранённые занятия показаны отдельно.</p>:null}
  <button type="button" className="secondary small-button" data-edit-lesson={saved?e.id:undefined} data-plan-rule={!saved?e.id:undefined} data-slot-start={!saved?e.start:undefined}>{saved?'Журнал и посещаемость':'Запланировать занятие'}</button>
 </article>;
}
function DayGrid({model:m}:{model:Day}){
 return <><button className={'secondary small-button '+(m.firstHour===0?'calendar-mobile-only':'')} type="button" data-calendar-all-hours="" aria-pressed={m.allHours}><span className="calendar-desktop-label">{m.allHours?'Скрыть пустые ранние часы':'Показать часы 00:00–'+clock(Math.max(0,m.firstHour-1)*60)}</span><span className="calendar-mobile-label">{m.allHours?'Только занятия':'Показать все часы'}</span></button>
 {m.empty?<p className="calendar-day-empty" data-calendar-empty="">Нет занятий. Выберите время, чтобы добавить урок.</p>:null}
 {m.hours.map(h=><div key={h.hour} className="calendar-hour" data-has-event={String(h.entries.length>0)}><time>{clock(h.hour*60)}</time><div>{h.entries.map(e=><DayEvent key={e.kind+':'+e.id+':'+e.start} e={e}/>)}<Slots date={m.day} label={m.label} hour={h.hour}/></div></div>)}</>;
}
function WeekEventCard({e}:{e:WeekEvent}){
 const saved=e.kind==='lesson',label=(saved?'Сохранённое занятие':'Регулярный слот')+' · '+e.title+' · '+e.weekTime;
 const style={'--slot-top':e.offset+'%','--slot-hours':e.hours,'--lane':e.lane,'--lanes':e.lanes} as CSSProperties;
 return <article className={'calendar-event calendar-week-event calendar-'+e.kind} data-calendar-lesson={saved?e.id:undefined} data-calendar-rule={!saved?e.id:undefined} style={style}><button type="button" data-edit-lesson={saved?e.id:undefined} data-plan-rule={!saved?e.id:undefined} data-slot-start={!saved?e.start:undefined} title={label} aria-label={label}><strong>{e.title}</strong><small>{e.weekTime}</small></button></article>;
}
function WeekGrid({model:m}:{model:Week}){
 return <table className="calendar-week-grid"><caption className="sr-only">Занятия и регулярные слоты по дням недели. Нажмите свободное время для создания занятия.</caption><colgroup><col className="calendar-week-time-col"/>{m.days.map(d=><col key={d.date}/>)}</colgroup><thead><tr><th scope="col"><span className="calendar-zone-label">МСК</span></th>{m.days.map(d=><th key={d.date} scope="col" className={(d.today?'is-today':'')+' '+(d.selected?'is-selected':'')}><button type="button" className="calendar-week-day" data-calendar-open-day={d.date} aria-label={'Открыть '+d.label} aria-current={d.today?'date':undefined}><span>{d.day}</span><small>{d.weekday}</small></button><button type="button" className="calendar-add-day calendar-sr-action" data-calendar-add-day={d.date} aria-label={'Запланировать на '+d.label}>＋ Занятие</button></th>)}</tr></thead>
 <tbody>{Array.from({length:24},(_,hour)=><tr key={hour} data-calendar-hour={hour}><th scope="row"><span>{clock(hour*60)}</span></th>{m.days.map(d=><td key={d.date} data-calendar-cell={d.date}><Slots date={d.date} label={d.label} hour={hour} week/>{d.entries.filter(e=>e.hour===hour).map(e=><WeekEventCard key={e.kind+':'+e.id+':'+e.start} e={e}/>)}</td>)}</tr>)}</tbody></table>;
}
// The existing cabinet clock owns transient DOM decorations. React owns the static
// grid for one cabinet render; it does not rerender asynchronously or own timers.
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);
 try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountDay=(root:HTMLElement,model:Day)=>mount(root,'data-sa06-day',<DayGrid model={model}/>);
export const mountWeek=(root:HTMLElement,model:Week)=>mount(root,'data-sa06-week',<WeekGrid model={model}/>);
