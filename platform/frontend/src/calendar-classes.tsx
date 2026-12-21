import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
import type {TeacherClassView,TeacherLessonView} from '../../contracts/teacher-read.generated';

type ClassCard=Readonly<{id:TeacherClassView['id'];group:boolean;title:string;initial:string;student:string;label:string;next:string;scheduled:boolean;board:boolean}>;
type Preview=Readonly<{id:TeacherLessonView['id'];focusKey:string;kind:'lesson'|'rule';time:string;title:string}>;
type Day=Readonly<{date:string;day:number;label:string;classes:string;today:boolean;selected:boolean;count:number;previews:readonly Preview[]}>;
type Month=Readonly<{days:readonly Day[];weekdays:readonly string[]}>;
function Classes({cards}:{cards:readonly ClassCard[]}){
 return <>{cards.map(c=><article key={c.id} className="class-card work-class-card">
  <div className="work-class-identity"><span className={'work-avatar '+(c.group?'lavender':'neutral')}>{c.initial}</span><div><h2>{c.title}</h2><p>{c.student}</p><span className="work-tag">{c.label}</span></div></div>
  <div className="work-class-next"><div><small>Следующее занятие · МСК</small><strong>{c.next}</strong></div><button className="secondary" type="button" data-schedule-class={c.id} aria-label={'Запланировать занятие: '+c.title}>{c.scheduled?'К расписанию':'Запланировать'}</button></div>
  <footer className="work-class-actions">{c.board?<button className="secondary" type="button" data-open-class-board={c.id} data-class-kind={c.group?'group':'individual'} aria-label={'Доска: '+c.title}>Доска</button>:null}<button className="class-open primary" type="button" data-open-class={c.id} aria-label={'Открыть: '+c.title}>Открыть класс <span aria-hidden="true">↗</span></button></footer>
 </article>)}</>;
}
function MonthGrid({model}:{model:Month}){
 return <table className="calendar-month-grid"><caption>Сохранённые занятия и регулярные слоты</caption><thead><tr>{model.weekdays.map(d=><th key={d} scope="col">{d}</th>)}</tr></thead><tbody>
 {Array.from({length:model.days.length/7},(_,week)=><tr key={week}>{model.days.slice(week*7,week*7+7).map(d=><td key={d.date} data-calendar-month-day={d.date} className={d.classes}><div className="calendar-month-cell">
  <button type="button" className="calendar-month-pick" data-calendar-select-day={d.date} aria-label={'Выбрать '+d.label} aria-pressed={d.selected} aria-current={d.today?'date':undefined}><span>{d.day}</span>{d.count?<b className="calendar-count">{d.count}</b>:null}</button>
  <div className="calendar-month-previews">{d.previews.map(e=><button key={e.focusKey} type="button" className={'calendar-month-event '+(e.kind==='lesson'?'is-saved':'is-rule')} data-calendar-open-day={d.date} data-calendar-event-key={e.focusKey} title={(e.kind==='lesson'?'Сохранённое занятие':'Регулярный слот')+' · '+e.title}><strong>{e.time}</strong> {e.title}</button>)}{d.count>2?<button type="button" className="calendar-more" data-calendar-more="" data-calendar-open-day={d.date}>ещё {d.count-2}</button>:null}</div>
 </div></td>)}</tr>)}
 </tbody></table>;
}
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);
 try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountClasses=(root:HTMLElement,model:readonly ClassCard[])=>mount(root,'data-sa06-classes',<Classes cards={model}/>);
export const mountMonth=(root:HTMLElement,model:Month)=>mount(root,'data-sa06-month',<MonthGrid model={model}/>);
