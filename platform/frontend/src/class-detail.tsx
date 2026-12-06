import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {CSSProperties,ReactNode} from 'react';
import type {TeacherClassView,TeacherStudentView} from '../../contracts/teacher-read.generated';
type Tab=Readonly<{id:string;label:string;active:boolean;current:'page'|'false'|null}>;
type Member=Readonly<{id:TeacherStudentView['membershipId'];initial:string;color:string;name:string;program:string;approved:boolean}>;
type Roster=Readonly<{count:number;capacity:number;groupId:string;editable:boolean;members:readonly Member[]}>;
type Nearest=Readonly<{id:TeacherClassView['id'];title:string;detail:string;action:string}>;
function Tabs({model}:{model:readonly Tab[]}){
 return <>{model.map(t=><button key={t.id} type="button" className={t.active?'active':''} data-class-detail-tab={t.id} aria-current={t.current??undefined}>{t.label}</button>)}</>;
}
function GroupRoster({model:m}:{model:Roster}){
 return <><div className="section-head"><h3>Участники</h3><span className="muted">{m.count} из {m.capacity}</span></div>
 {m.members.length?m.members.map(member=><div key={member.id} className="group-roster-member"><span className="group-roster-avatar" style={{'--avatar':member.color} as CSSProperties}>{member.initial}</span>
 <span><button type="button" className="class-text-link" data-open-student={member.id}>{member.name}</button><small>{member.program}</small></span><span className="group-roster-status">{member.approved?'Допущен':'Ожидает подтверждения'}</span>
 {m.editable&&!member.approved?<button className="secondary small-button" type="button" data-approve-group={member.id} data-group-id={m.groupId}>Подтвердить</button>:null}</div>):<p className="muted">В группе пока нет учеников.</p>}
 {m.editable?<button type="button" className="secondary" data-edit-group={m.groupId}>Изменить состав</button>:null}</>;
}
function NearestLesson({model:m}:{model:Nearest}){
 return <><span className="class-nearest-icon">▣</span><div><strong>{m.title}</strong><small>{m.detail}</small></div><button type="button" className="primary" data-schedule-class={m.id}>{m.action}</button></>;
}
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);
 try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountDetailTabs=(el:HTMLElement,model:readonly Tab[])=>mount(el,'data-sa06-detail-tabs',<Tabs model={model}/>);
export const mountGroupRoster=(el:HTMLElement,model:Roster)=>mount(el,'data-sa06-group-roster',<GroupRoster model={model}/>);
export const mountNearest=(el:HTMLElement,model:Nearest)=>mount(el,'data-sa06-nearest',<NearestLesson model={model}/>);

type Rule=Readonly<{id:string;active:boolean;title:string;detail:string}>;
type Rules=Readonly<{writable:boolean;rows:readonly Rule[]}>;
type LessonRows=Readonly<{empty:string;rows:readonly Readonly<{id:string;title:string;detail:string;status:string}>[]}>;
type Hero=Readonly<{date:string;title:string;status:string}>;
type Participants=Readonly<{lessonId:string;completed:boolean;rows:readonly Readonly<{id:string;name:string;detail:string;reaction:string|null;feedback:string|null}>[]}>;
function RulesList({model:m}:{model:Rules}){
 return <>{m.rows.length?m.rows.map(x=><div key={x.id} className={'class-rule-row '+(x.active?'':'is-disabled')}><div><strong>{x.title}</strong><small>{x.detail}</small></div>{m.writable?<><button type="button" className="secondary small-button" data-edit-schedule-rule={x.id}>Изменить</button>{x.active?<button type="button" className="secondary small-button" data-disable-schedule-rule={x.id}>Отключить</button>:null}</>:null}</div>):'У класса нет повторяющихся слотов.'}</>;
}
function ClassLessons({model:m}:{model:LessonRows}){
 return <>{m.rows.length?m.rows.map(x=><div key={x.id} className="item"><div><strong>{x.title}</strong><small>{x.detail}</small></div><span className="pill">{x.status}</span><button type="button" className="secondary" data-open-class-lesson={x.id}>Открыть занятие</button></div>):m.empty}</>;
}
function LessonHero({model:m}:{model:Hero}){
 return <><p>{m.date}</p><h1>{m.title}</h1><div className="lesson-detail-status">{m.status}</div></>;
}
function LessonParticipants({model:m}:{model:Participants}){
 return <><div className="section-head"><h2>Участники</h2></div>{m.rows.map(p=><div key={p.id} className="item" data-lesson-participant={p.id}><div><button type="button" className="class-text-link" data-open-student={p.id}>{p.name}</button><small>{p.detail}</small>{p.reaction?<p data-student-reaction="">{p.reaction}</p>:null}{p.feedback?<p data-student-feedback="">{p.feedback}</p>:null}</div><button type="button" className="class-text-link" data-open-lesson-result={p.id} data-lesson-id={m.lessonId}>Изменить результат</button></div>)}{!m.completed?<p className="small muted">Для завершения занятия откройте результаты и подтвердите завершение при сохранении.</p>:null}</>;
}
export const mountRules=(el:HTMLElement,model:Rules)=>mount(el,'data-sa06-rules',<RulesList model={model}/>);
export const mountClassLessons=(el:HTMLElement,model:LessonRows)=>mount(el,'data-sa06-class-lessons',<ClassLessons model={model}/>);
export const mountLessonHero=(el:HTMLElement,model:Hero)=>mount(el,'data-sa06-lesson-hero',<LessonHero model={model}/>);
export const mountLessonParticipants=(el:HTMLElement,model:Participants)=>mount(el,'data-sa06-lesson-participants',<LessonParticipants model={model}/>);
