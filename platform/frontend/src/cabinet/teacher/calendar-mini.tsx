import {ActionIcon} from '../action-icon';
import {ChapterTitle} from '../shared/ChapterTitle';
import type {CalendarOccurrence} from './calendar-data';
import {miniShift} from './calendar-period-data';
import './calendar-mini.css';
const weekdays=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const fmt=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',...options}).format(new Date(day+'T12:00:00Z'));
export type CalendarMiniAction={kind:'day'|'mini-date';day:string};
type ToolbarMode='day'|'week'|'month';
export function CalendarToolbar({mode,title,longTitle,onMode,onShift,onToday,onAdd,disabled}:{mode:ToolbarMode;title:string;longTitle?:string;onMode:(mode:ToolbarMode)=>void;onShift:(delta:number)=>void;onToday:()=>void;onAdd:()=>void;disabled:boolean}){
 const day=mode==='day',period=day?'день':'период';
 return <header className={(day?'tdh':'tph')+' tcb'}><div role="group" className="tcbm" aria-label="Режим календаря">{(['month','week','day'] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>onMode(m)}>{m==='day'?'День':m==='week'?'Неделя':'Месяц'}</button>)}</div><div className="tcbd"><button type="button" className="tas-action-icon" aria-label={'Предыдущий '+period} title={'Предыдущий '+period} onClick={()=>onShift(-1)}><ActionIcon name="left"/></button><ChapterTitle icon="calendar" tone="lesson" title={longTitle}>{title}</ChapterTitle><button type="button" className="tas-action-icon" aria-label={'Следующий '+period} title={'Следующий '+period} onClick={()=>onShift(1)}><ActionIcon name="right"/></button><button type="button" onClick={onToday}>Сегодня</button></div><button type="button" className={(day?'tas-day-primary tdpr':'tas-period-primary tpp')+' tcba'} disabled={disabled} onClick={onAdd}>Добавить занятие</button></header>;
}
export function CalendarMini({day,today,miniDay,miniStatus,days,rows,onAction}:{day:string;today:string;miniDay:string;miniStatus:'ready'|'loading'|'error';days:readonly string[];rows:ReadonlyMap<string,readonly CalendarOccurrence[]>;onAction:(a:CalendarMiniAction)=>void}){
 return <section className="tcm" aria-label="Быстрый выбор даты">
  <header className="tcmh"><button type="button" className="tas-action-icon" aria-label="Предыдущий месяц мини-календаря" title="Предыдущий месяц мини-календаря" onClick={()=>onAction({kind:'mini-date',day:miniShift(miniDay,-1)})}><ActionIcon name="left"/></button><strong>{fmt(miniDay,{month:'long',year:'numeric'})}</strong><button type="button" className="tas-action-icon" aria-label="Следующий месяц мини-календаря" title="Следующий месяц мини-календаря" onClick={()=>onAction({kind:'mini-date',day:miniShift(miniDay,1)})}><ActionIcon name="right"/></button></header>
  <div className="tcms" role="region" aria-label="Дни мини-календаря"><div className="tcmg tas-period-mini">{weekdays.map(d=><span key={d}>{d}</span>)}{days.map(d=>{const count=miniStatus==='ready'?(rows.get(d)?.length??0):0;return <button key={d} type="button" data-calendar-mini-day={d} data-other-month={d.slice(0,7)!==miniDay.slice(0,7)} aria-label={fmt(d,{weekday:'long',day:'numeric',month:'long'})} aria-description={count>0?'Количество событий: '+count:undefined} aria-current={d===today?'date':undefined} aria-pressed={d===day} onClick={()=>onAction({kind:'day',day:d})}><span>{Number(d.slice(8))}</span>{count>0&&<b aria-hidden="true" title={String(count)}>{count}</b>}</button>;})}</div></div>
  {miniStatus==='loading'&&<p role="status" data-tas-read-state="loading">Загружаем события…</p>}{miniStatus==='error'&&<p role="alert">События мини-календаря недоступны.</p>}
 </section>;
}
