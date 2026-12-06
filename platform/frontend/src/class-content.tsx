import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
type Action=Readonly<{kind:'file';id:string;name:string}|{kind:'link';url:string}>;
type Material=Readonly<{title:string;url:string;action:Action|null}>;
type Task=Readonly<{title:string;prompt:string}>;
type Topic=Readonly<{id:string;title:string;plan:string;completed:boolean;materials:readonly Material[];tasks:readonly Task[]}>;
type ProgramTopic=Topic&Readonly<{index:number;revision:number;first:boolean;last:boolean;writable:boolean;lessons:readonly Readonly<{id:string;title:string}>[]}>;
function MaterialAction({action}:{action:Action|null}){
 if(!action)return null;
 if(action.kind==='file')return <button type="button" className="secondary small-button" data-file-download={action.id} data-file-name={action.name}>Скачать файл</button>;
 try{if(!['http:','https:'].includes(new URL(action.url).protocol))return null;}catch{return null;}
 return <a className="link" href={action.url} target="_blank" rel="noopener noreferrer">Открыть</a>;
}
function List({children,empty,count}:{children:ReactNode;empty:string;count:number}){return count?<div className="list">{children}</div>:<div className="empty">{empty}</div>;}
function Materials({rows,empty,showUrl=false}:{rows:readonly Material[];empty:string;showUrl?:boolean}){
 return <List count={rows.length} empty={empty}>{rows.map((m,i)=><div className="item" key={i}>{showUrl?<div><strong>{m.title}</strong><small>{m.url}</small></div>:<strong>{m.title}</strong>}<MaterialAction action={m.action}/></div>)}</List>;
}
function Tasks({rows,lesson=false}:{rows:readonly Task[];lesson?:boolean}){
 return <List count={rows.length} empty={lesson?'Заданий темы пока нет.':'Задание не прикреплено.'}>{rows.map((t,i)=><div key={i} className="item"><div><strong>{t.title}</strong><p style={{whiteSpace:'pre-wrap'}}>{t.prompt}</p><small className="muted">{lesson?'Шаблон задания · назначается ученикам отдельно':'Шаблон задания'}</small></div></div>)}</List>;
}
function ProgramCard({t}:{t:ProgramTopic}){
 return <article className="card stack" data-class-topic={t.id}>
 <div className="section-head"><div><small className="muted">Тема {t.index}</small><h3>{t.title}</h3><span className="pill">{t.completed?'Пройдена':'В работе'}</span></div>{t.writable?<div className="row"><button type="button" className="secondary small-button" data-complete-topic={t.id} data-completed={String(!t.completed)} data-revision={t.revision}>{t.completed?'Вернуть в работу':'Отметить пройденной'}</button><button type="button" className="secondary small-button" data-move-topic={t.id} data-direction="up" disabled={t.first} aria-label="Поднять тему">↑</button><button type="button" className="secondary small-button" data-move-topic={t.id} data-direction="down" disabled={t.last} aria-label="Опустить тему">↓</button></div>:null}</div>
 {t.plan?<p>{t.plan}</p>:<p className="muted small">План пока не указан.</p>}
 <div className="stack" data-topic-lessons={t.id}><strong>Занятия темы · {t.lessons.length}</strong><List count={t.lessons.length} empty="Занятия пока не связаны с темой.">{t.lessons.map(l=><div key={l.id} className="item"><strong>{l.title}</strong><div className="row"><button type="button" className="secondary small-button" data-open-class-lesson={l.id}>Открыть занятие</button>{t.writable?<button type="button" className="secondary small-button" data-unlink-lesson-topic={t.id} data-lesson-id={l.id}>Убрать связь</button>:null}</div></div>)}</List></div>
 <div className="stack" data-topic-tasks={t.id}><strong>Задания темы · {t.tasks.length}</strong><Tasks rows={t.tasks}/></div><Materials rows={t.materials} empty="Материалы не прикреплены."/>
 </article>;
}
function LessonTopic({t}:{t:Topic}){
 return <article className="card stack" data-lesson-topic={t.id}><div className="section-head"><h3>{t.title}</h3><span className="pill">{t.completed?'Пройдена':'В работе'}</span></div>{t.plan?<p>{t.plan}</p>:null}<strong>Материалы темы</strong><Materials rows={t.materials} empty="Материалов темы пока нет."/><strong>Задания темы</strong><Tasks rows={t.tasks} lesson/></article>;
}
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountMaterialRows=(el:HTMLElement,m:Readonly<{rows:readonly Material[];empty:string}>)=>mount(el,'data-sa06-materials',<Materials rows={m.rows} empty={m.empty} showUrl/>);
export const mountProgramRows=(el:HTMLElement,m:Readonly<{rows:readonly ProgramTopic[];empty:string}>)=>mount(el,'data-sa06-program',m.rows.length?<>{m.rows.map(t=><ProgramCard key={t.id} t={t}/>)}</>:<p className="muted">{m.empty}</p>);
export const mountLessonTopics=(el:HTMLElement,m:Readonly<{rows:readonly Topic[]}>)=>mount(el,'data-sa06-lesson-topics',<List count={m.rows.length} empty="Темы к занятию пока не добавлены.">{m.rows.map(t=><LessonTopic key={t.id} t={t}/>)}</List>);
