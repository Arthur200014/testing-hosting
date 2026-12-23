import {useEffect,useRef,useState} from 'react';
import {DataLine} from '../../shared/data-motion';
import {formatResultDate,formatResultMonth,resultDate} from './model.js';
import type {ChartPoint} from './model.js';

export function Chart({points,max,kind,busy=false,error=false,monthly=false,onSelect,motionKey}:
 {points:readonly ChartPoint[];max:number;kind:'mock'|'test';busy?:boolean;error?:boolean;monthly?:boolean;onSelect?:(p:ChartPoint)=>void;motionKey?:string}){
 const plot=useRef<HTMLDivElement>(null);
 const [width,setWidth]=useState(300),[focused,setFocused]=useState('');
 const count=points.length;
 useEffect(()=>{
   const el=plot.current;
   if(!el)return;
   const update=()=>{const next=Math.round(el.clientWidth);if(next>0)setWidth(next);};
   update();
   if(typeof ResizeObserver==='undefined')return;
   const observer=new ResizeObserver(update);observer.observe(el);return()=>observer.disconnect();
 },[count>0]);
 if(!count)return <div className="tas-results-chart-empty" role={busy?'status':error?'alert':undefined} data-tas-read-state={busy?'loading':error?'error':undefined}>
   {busy?'Загружаем результаты…':error?'Данные этого графика недоступны.':'Нет оценённых работ за этот период.'}
 </div>;
 const narrow=width<530,h=count===1?145:narrow?245:kind==='mock'?335:310;
 const left=narrow?35:53,right=width-(narrow?29:41),top=26,bottom=h-42;
 const start=resultDate(points[0].when), stop=resultDate(points[count-1].when), span=stop-start;
 const x=(p:ChartPoint)=>span?left+(resultDate(p.when)-start)/span*(right-left):(left+right)/2;
 const y=(value:number)=>bottom-value/max*(bottom-top);
 const text=(value:number)=>value+(kind==='test'?'%':'');
 const series=points.map(p=>x(p)+','+y(p.value)).join(' ');
 const grid=[...new Set((narrow||count===1?[1,.5,0]:[1,.75,.5,.25,0]).map(n=>Math.round(max*n)))].sort((a,b)=>b-a);
 const label=(p:ChartPoint,short=true)=>monthly?formatResultMonth(p.when):formatResultDate(p.when,short);
 const show=[] as ChartPoint[];
 for(const p of points){
   if(show.length&&x(p)-x(show[show.length-1])<(narrow?63:85))continue;
   if(p!==points[count-1]&&right-x(p)<(narrow?56:76)&&count>1)continue;
   show.push(p);
 }
 if(!show.some(p=>p.id===points[count-1].id))show.push(points[count-1]);
 const active=points.find(p=>p.id===focused);
 const choose=(p:ChartPoint)=>{if(onSelect)onSelect(p);else setFocused(p.id===focused?'':p.id);};
 const accessible=(p:ChartPoint)=>p.label+' · '+label(p,false)+' · '+text(p.value)+(kind==='mock'?' из '+max:'')+(p.count?' · оценённых попыток: '+p.count:'');
 return <div ref={plot} className={'tas-results-chart tas-results-chart-'+kind}>
   <svg width="100%" height={h} viewBox={'0 0 '+width+' '+h} role="group" aria-label={kind==='mock'?'Динамика первичных баллов':'Динамика результатов тестов'}>
     {grid.map(value=><g key={value}><path d={'M '+left+' '+y(value)+' H '+right} vectorEffect="non-scaling-stroke" className={'tas-results-grid-line'+(value===0?' tas-results-grid-zero':'')}/><text x="0" y={y(value)+4} className="tas-results-chart-axis">{text(value)}</text></g>)}
     {count>1?<DataLine motionKey={motionKey} dataRevision={JSON.stringify(points.map(p=>[p.id,p.when,p.value]))+':'+max} points={series} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>:null}
     {show.map(p=><text key={p.id} textAnchor="middle" x={x(p)} y={h-13} className="tas-results-chart-axis">{label(p)}</text>)}
     {points.map(p=><g key={p.id} tabIndex={0} role="button" aria-label={accessible(p)} className="tas-results-dot"
       onClick={()=>choose(p)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(p);}}}>
       <title>{accessible(p)}</title>
       <circle className="tas-results-plot-target" cx={x(p)} cy={y(p.value)} r={22}/>
       <circle className="tas-results-plot-point" cx={x(p)} cy={y(p.value)} r={5} fill="currentColor"/>
       {show.includes(p)?<text textAnchor="middle" x={x(p)} y={y(p.value)-11} className="tas-results-chart-value">{text(p.value)}</text>:null}
     </g>)}
   </svg>
   {count===1?<p className="tas-results-muted">Одна точка данных. Динамика появится после следующей оценённой работы.</p>:null}
   {active?<p role="status" className="tas-results-muted">{accessible(active)}</p>:null}
   <details className="tas-results-chart-data"><summary>Данные графика · {count}</summary><table><thead><tr><th scope="col">Дата</th><th scope="col">{monthly?'Месяц':'Работа'}</th><th scope="col">Результат</th></tr></thead><tbody>{points.map(p=><tr key={p.id}><td>{label(p,false)}</td><td>{p.label}{p.count?' · оценённых попыток: '+p.count:''}</td><td>{text(p.value)}{kind==='mock'?' / '+max:''}</td></tr>)}</tbody></table></details>
 </div>;
}
