import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Grade} from './context-homework';
type Row=Readonly<{id:string;key:string;label:string;initial:string;deadline:string;prompt:string;answer:string;native:boolean;submitted:string|null;graded:boolean;feedback:string;score:string|null;archived:boolean}>;
type Detail=Readonly<{error:string;card:Readonly<{title:string;rows:readonly Row[]}>|null}>;
function DetailBody({model:m}:{model:Detail}){
 return <>{m.error?<p className="hw-error" role="alert">{m.error}</p>:null}{m.card?<><h2>{m.card.title}</h2>{m.card.rows.map(x=><section className="hw-detail" key={x.key}><div className="hw-identity"><span className="hw-avatar" aria-hidden="true">{x.initial}</span><strong>{x.label}</strong></div><p>{x.deadline}</p>{x.prompt?<><h3>Условие</h3><p className="hw-prompt">{x.prompt}</p></>:null}{x.answer?<><h3>Ответ ученика</h3><p className="hw-prompt">{x.answer}</p></>:null}{x.native?<Grade row={x}/>:<p>Результаты внешней работы доступны в истории.</p>}{x.score!==null?<strong>{x.score}</strong>:null}</section>)}</>:<p className="hw-empty">Задание недоступно. Обновите список.</p>}</>;
}
export function mountHomeworkDetail(el:HTMLElement,m:Detail){
 const root=createRoot(el);try{flushSync(()=>root.render(<DetailBody model={m}/>));el.dataset.sa06HomeworkDetail='1';}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();delete el.dataset.sa06HomeworkDetail;};
}
