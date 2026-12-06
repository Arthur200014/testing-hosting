import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
import type {TeacherStudentView,TeacherClassView} from '../../contracts/teacher-read.generated';

type Card=Readonly<{id:TeacherStudentView['membershipId'];name:string;initial:string;program:string;inviteClassId:TeacherClassView['id']|null;balance:string;subscription:string}>;
type Page=Readonly<{page:number;pages:number;start:number;size:number;total:number}>;
type RosterModel=Readonly<{cards:readonly Card[];page:Page}>;
type ProfileModel=Readonly<{program:string;details:readonly Readonly<{label:string;value:string}>[]}>;
function Icon({name}:{name:'plus'|'arrow'|'bell'}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name==='bell'?1.6:1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={name==='plus'?'M12 4v16M4 12h16':name==='arrow'?'M6 18 18 6M7 6h11v11':'M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 21h4'}/></svg>;
}
function Pager({page:p}:{page:Page}){
 if(p.pages<=1)return null;
 return <nav className="tas-collection-pager" data-tas-pager="students" aria-label="Страницы: Ученики"><span role="status">{p.start+1}–{Math.min(p.start+p.size,p.total)} из {p.total}</span><div><button type="button" data-tas-page="students" data-page={p.page-1} data-direction="-1" aria-label="Предыдущая страница" disabled={p.page===1}>‹</button><strong>{p.page} / {p.pages}</strong><button type="button" data-tas-page="students" data-page={p.page+1} data-direction="1" aria-label="Следующая страница" disabled={p.page===p.pages}>›</button></div></nav>;
}
function Roster({model}:{model:RosterModel}){
 return <>{model.cards.length?model.cards.map(s=><article key={s.id} className="roster-student item" data-roster-student={s.id}>
  <div className="roster-person"><span className="roster-avatar">{s.initial}</span><div><button className="roster-name" type="button" data-open-student={s.id}>{s.name}</button>{s.inviteClassId?<button type="button" className="roster-button roster-link" data-roster-class={s.inviteClassId} data-roster-tab="information">Пригласить в TAS</button>:<button type="button" className="roster-button roster-link" data-roster-open={s.id}>{s.program}</button>}</div></div>
  <div className="roster-meters"><button type="button" className="roster-meter" data-roster-invoice={s.id} aria-label={'Счета: '+s.name}><strong>{s.balance}</strong><Icon name="plus"/></button><button type="button" className="roster-meter" data-roster-sub={s.id} aria-label={'Абонемент: '+s.name}><span>{s.subscription}</span><Icon name="plus"/></button></div>
  <div className="roster-card-actions"><button type="button" className="roster-circle" disabled aria-label="Напоминания пока недоступны" title="Напоминания пока недоступны"><Icon name="bell"/></button><button type="button" className="roster-button roster-outline" data-roster-homework={s.id} aria-label={'Домашние задания: '+s.name}>ДЗ</button><button type="button" className="roster-circle" data-roster-open={s.id} aria-label={'Открыть карточку: '+s.name}><Icon name="arrow"/></button></div>
  <div className="roster-extra"><button type="button" data-edit-student={s.id}>Изменить</button><button type="button" data-report={s.id}>Отчёт</button></div>
 </article>):<p className="roster-empty">Ученики не найдены.</p>}<Pager page={model.page}/></>;
}
function Profile({model}:{model:ProfileModel}){
 return <><h3>Профиль · {model.program}</h3><dl className="student-card-details">{model.details.map(d=><div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}</dl></>;
}
function mount(rootElement:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(rootElement);
 try{flushSync(()=>root.render(node));rootElement.setAttribute(marker,'1');}
 catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();rootElement.removeAttribute(marker);};
}
export const mountRoster=(root:HTMLElement,model:RosterModel)=>mount(root,'data-sa06-roster',<Roster model={model}/>);
export const mountProfile=(root:HTMLElement,model:ProfileModel)=>mount(root,'data-sa06-profile',<Profile model={model}/>);
