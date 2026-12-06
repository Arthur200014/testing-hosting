import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
type Row=Readonly<{id:string;status:string;title:string;caption:string;lesson:boolean;summary:string;prompt:string;answer:string;submitted:string|null;graded:boolean;feedback:string;archived:boolean}>;
type Task=Readonly<{id:string;title:string;prompt:string}>;
function Grade({row:x}:{row:Row}){
 if(x.archived)return x.feedback?<p>{x.feedback}</p>:null;
 if(!x.submitted)return null;
 if(x.graded)return x.feedback?<p className="muted small" style={{whiteSpace:'pre-wrap',marginTop:9}}>Комментарий: {x.feedback}</p>:null;
 return <form className="stack" data-native-grade={x.id} style={{marginTop:12}}><div className="form-row"><label><span>Оценка, %</span><input name="scorePercent" type="number" min="0" max="100" required/></label><label><span>Комментарий</span><textarea name="feedback" maxLength={2000} placeholder="Что получилось и что исправить"/></label></div><button className="primary small-button" type="submit">Оценить ответ</button><button className="secondary small-button" type="reset">Отмена</button></form>;
}
function Assignments({rows}:{rows:readonly Row[]}){
 return rows.length?<div className="list">{rows.map(x=><div key={x.id} className="item" data-group-assignment={x.id} data-homework-status={x.status}><div style={{minWidth:0,width:'100%',overflowWrap:'anywhere'}}><strong>{x.title}</strong><small>{x.caption}</small>{x.lesson?<small>Назначено из занятия</small>:null}<p className="small">{x.summary}</p><details data-group-answer=""><summary>Открыть работу</summary><div className="stack" style={{marginTop:12}}><strong>Условие</strong><p style={{whiteSpace:'pre-wrap'}}>{x.prompt}</p><strong>Ответ ученика</strong><p style={{whiteSpace:'pre-wrap'}}>{x.answer}</p>{x.submitted?<small>{x.submitted}</small>:null}<Grade row={x}/></div></details></div></div>)}</div>:<div className="empty">Назначений пока нет.</div>;
}
function Templates({rows}:{rows:readonly Task[]}){
 return rows.length?<div className="list">{rows.map(t=><div key={t.id} className="item"><div><strong>{t.title}</strong><p style={{whiteSpace:'pre-wrap'}}>{t.prompt}</p></div></div>)}</div>:<div className="empty">Шаблонов пока нет.</div>;
}
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountContextAssignments=(el:HTMLElement,rows:readonly Row[])=>mount(el,'data-sa06-context-assignments',<Assignments rows={rows}/>);
export const mountContextTemplates=(el:HTMLElement,rows:readonly Task[])=>mount(el,'data-sa06-context-templates',<Templates rows={rows}/>);
