import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
type Page=Readonly<{key:string;total:number;pages:number;page:number;start:number;size:number}>;
type Card=Readonly<{key:string;label:string;title:string;avatars:readonly string[];group:boolean;submitted:number;total:number;caption:string;value:string;late:string}>;
type Group=Readonly<{id:string;label:string;total:number;cards:readonly Card[];page:Page}>;
type Queue=Readonly<{groups:readonly Group[];empty:boolean;emptyTitle:string;emptyDetail:string}>;
type Templates=Readonly<{cards:readonly Readonly<{id:string;title:string;prompt:string}>[];page:Page}>;
const labels:Readonly<Record<string,string>>={'hw-overdue':'Просроченные задания','hw-done':'Выполненные задания','hw-working':'Задания в работе','hw-sent':'Отправленные задания','hw-graded':'Проверенные задания',templates:'Шаблоны ДЗ'};
function Pager({page:p}:{page:Page}){
 if(p.pages<=1||!Object.hasOwn(labels,p.key))return null;
 return <nav className="tas-collection-pager" data-tas-pager={p.key} aria-label={'Страницы: '+labels[p.key]}><span role="status">{p.start+1}–{Math.min(p.start+p.size,p.total)} из {p.total}</span><div><button type="button" data-tas-page={p.key} data-page={p.page-1} data-direction="-1" aria-label="Предыдущая страница" disabled={p.page===1}>‹</button><strong>{p.page} / {p.pages}</strong><button type="button" data-tas-page={p.key} data-page={p.page+1} data-direction="1" aria-label="Следующая страница" disabled={p.page===p.pages}>›</button></div></nav>;
}
function Icon({kind}:{kind:'dots'|'arrow'}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind==='dots'?<><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></>:<path d="M5 19 19 5M9 5h10v10"/>}</svg>;
}
function HomeworkCard({c}:{c:Card}){
 const avatars=c.avatars.map((a,i)=><span key={i} className="hw-avatar" aria-hidden="true">{a}</span>);
 return <article className="hw-card item" data-hw-card={c.key}><header><div className="hw-identity">{c.group?<span className="hw-avatar-stack">{avatars}</span>:avatars}<div><strong title={c.label}>{c.label}</strong>{c.group?<small>Сдано {c.submitted} / {c.total}</small>:null}</div></div><button className="hw-icon hw-card-menu" type="button" data-hw-open={c.key} aria-label="Подробнее о задании"><Icon kind="dots"/></button></header><p className="hw-card-title">{c.title}</p><footer><div><strong>{c.caption}</strong><small>{c.value}</small><small className="hw-status">{c.late}</small></div><button className="hw-icon" type="button" data-hw-open={c.key} aria-label={'Открыть '+c.title}><Icon kind="arrow"/></button></footer></article>;
}
function HomeworkQueue({model:m}:{model:Queue}){
 return <><div className="hw-status-summary" aria-label="Сводка статусов">{m.groups.map(g=><span key={g.id} data-status={g.id}>{g.label} <strong>{g.total}</strong></span>)}</div>{m.empty?<div className="hw-queue-empty"><span className="hw-empty-icon" aria-hidden="true">✓</span><h2>{m.emptyTitle}</h2><p>{m.emptyDetail}</p></div>:null}{m.groups.map(g=><section key={g.id} className="hw-status-section" data-hw-status={g.id} hidden={!g.total}><h2>{g.label} <span className="hw-count">{g.total}</span></h2>{g.total?<><div className="hw-grid">{g.cards.map(c=><HomeworkCard key={c.key} c={c}/>)}</div><Pager page={g.page}/></>:null}</section>)}</>;
}
function HomeworkTemplates({model:m}:{model:Templates}){
 return <><h2>Шаблоны заданий</h2><div className="hw-grid">{m.cards.length?m.cards.map(t=><article key={t.id} className="hw-card item"><header><strong>{t.title}</strong></header><p className="hw-card-title">{t.prompt}</p><button className="hw-button hw-outline" type="button" data-hw-use-template={t.id}>Назначить</button></article>):<p className="hw-empty">Шаблонов пока нет.</p>}</div><Pager page={m.page}/></>;
}
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountHomeworkQueue=(el:HTMLElement,model:Queue)=>mount(el,'data-sa06-homework-queue',<HomeworkQueue model={model}/>);
export const mountHomeworkTemplates=(el:HTMLElement,model:Templates)=>mount(el,'data-sa06-homework-templates',<HomeworkTemplates model={model}/>);
