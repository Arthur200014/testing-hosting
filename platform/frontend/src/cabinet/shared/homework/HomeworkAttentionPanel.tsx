import type {HomeworkAttention,HomeworkAttentionItem,HomeworkAttentionKind} from './homework-attention';
import './homework-attention.css';

const tone:Record<HomeworkAttentionKind,string>={assigned:'wait','due-soon':'wait',overdue:'late',review:'review','result-unavailable':'review',graded:'ok'};
type Props={model:HomeworkAttention;formatDate:(iso:string)=>string;onOpen:(item:HomeworkAttentionItem)=>void;busy?:boolean;stale?:boolean};
/** A compact continuation panel; source data and navigation remain with the host. */
export function HomeworkAttentionPanel({model,formatDate,onOpen,busy=false,stale=false}:Props){
 if(!model.total)return null;
 return <section className="tas-homework-attention" data-tas-surface aria-label="Актуальные домашние работы">
  <header><h2>Актуальные домашние работы</h2><p>{stale?'Показаны ранее загруженные данные. ':'Из загруженных работ: '}{model.items.length} из {model.total}</p></header>
  <ul>{model.items.map(item=><li key={item.id}>
   <button type="button" disabled={busy} onClick={()=>onOpen(item)} aria-label={'Открыть '+item.title+(item.studentName?' · '+item.studentName:'')+', '+item.label}>
    <span className="tas-homework-attention-copy"><span className="tas-homework-attention-state" data-tone={tone[item.kind]}>{item.label}{item.scorePercent!==null?' · '+item.scorePercent+'%':''}</span>
     <strong>{item.title}</strong>{item.studentName&&<span>{item.studentName}</span>}
     {item.eventAt&&<small>{formatDate(item.eventAt)}</small>}{item.assignedRecently&&item.kind!=='assigned'&&<small>Назначено за последние сутки</small>}
    </span><span aria-hidden="true">→</span>
   </button>
  </li>)}</ul>
 </section>;
}
