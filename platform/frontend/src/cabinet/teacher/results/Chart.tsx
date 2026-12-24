import {useId,useLayoutEffect,useRef,useState} from 'react';
import type {MouseEvent} from 'react';
import {DataLine} from '../../shared/data-motion';
import {ActionIcon} from '../../action-icon';
import {formatResultDate,formatResultMonth,thisChartDay} from './model.js';
import type {ChartPoint} from './model.js';

type Group={key:string,day:number,value:number,points:ChartPoint[]};
function plotGroups(points:readonly ChartPoint[]) {
 const groups=new Map<string,Group>();
 for(const point of points){
   const day=thisChartDay(point.when), key=day+':'+point.value;
   if(!Number.isFinite(day))continue;
   const group=groups.get(key);
   if(group)group.points.push(point);
   else groups.set(key,{key,day,value:point.value,points:[point]});
 }
 return [...groups.values()];
}
export function Chart({points,max,kind,busy=false,error=false,monthly=false,onSelect,motionKey}:
 {points:readonly ChartPoint[];max:number;kind:'mock'|'test';busy?:boolean;error?:boolean;monthly?:boolean;onSelect?:(p:ChartPoint)=>void;motionKey?:string}){
 const plot=useRef<HTMLDivElement>(null),popover=useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement|null>(null);
 const disclosureId=useId(), buttons=useRef(new Map<string,HTMLButtonElement>());
 const [size,setSize]=useState({width:300,height:246}),[activeKey,setActiveKey]=useState('');
 const count=points.length;
 useLayoutEffect(()=>{
   const el=plot.current;
   if(!el)return;
   const update=()=>{
     const width=Math.round(el.clientWidth),height=Math.round(el.clientHeight);
     if(width>0&&height>0)setSize(prev=>prev.width===width&&prev.height===height?prev:{width,height});
   };
   update();
   if(typeof ResizeObserver==='undefined')return;
   const observer=new ResizeObserver(update);observer.observe(el);return()=>observer.disconnect();
 },[]);
 const groups=plotGroups(points),active=groups.find(g=>g.key===activeKey);
 useLayoutEffect(()=>{
   if(activeKey)popover.current?.focus({preventScroll:true});
 },[activeKey]);
 const {width,height:h}=size, narrow=width<530;
 const left=narrow?35:53,right=width-(narrow?29:41),top=26,bottom=h-42;
 const start=groups[0]?.day??0, stop=groups.at(-1)?.day??0, span=stop-start;
 const x=(day:number)=>span?left+(day-start)/span*(right-left):(left+right)/2;
 const y=(value:number)=>bottom-value/Math.max(1,max)*(bottom-top);
 const text=(value:number)=>value+(kind==='test'?'%':'');
 const result=(value:number)=>text(value)+(kind==='mock'?' / '+max:'');
 const series=groups.map(g=>x(g.day)+','+y(g.value)).join(' ');
 const grid=[...new Set((narrow||groups.length===1?[1,.5,0]:[1,.75,.5,.25,0]).map(n=>Math.round(max*n)))].sort((a,b)=>b-a);
 const label=(p:ChartPoint,short=true)=>monthly?formatResultMonth(p.when):formatResultDate(p.when,short);
 const show=[] as Group[];
 for(const g of groups){
   if(show.length&&x(g.day)-x(show[show.length-1].day)<(narrow?63:85))continue;
   if(g.day!==stop&&right-x(g.day)<(narrow?56:76)&&groups.length>1)continue;
   show.push(g);
 }
 if(groups.length&&show.at(-1)?.day!==stop)show.push(groups.at(-1)!);
 const accessible=(p:ChartPoint)=>p.label+' · '+label(p,false)+' · '+result(p.value)+(p.count?' · оценённых попыток: '+p.count:'');
 const groupName=(g:Group)=>g.points.length>1
   ?'Работ: '+g.points.length+' · '+label(g.points[0],false)+' · '+result(g.value)
   :accessible(g.points[0]);
 function dismiss(){
   setActiveKey('');trigger.current?.focus({preventScroll:true});
 }
 function choose(event:MouseEvent<HTMLButtonElement>,g:Group){
   // 44px targets may overlap when distinct values are near. Keep native
   // buttons for the keyboard and resolve a physical tap to its nearest dot.
   let selected=g;
   if(event.detail>0&&plot.current){
     const rect=plot.current.getBoundingClientRect();
     const px=(event.clientX-rect.left)*width/rect.width, py=(event.clientY-rect.top)*h/rect.height;
     let distance=Infinity;
     for(const candidate of groups){
       const dx=px-x(candidate.day),dy=py-y(candidate.value);
       if(Math.abs(dx)>22||Math.abs(dy)>22)continue;
       const next=dx*dx+dy*dy;
       if(next<distance){distance=next;selected=candidate;}
     }
   }
   const button=buttons.current.get(selected.key)??event.currentTarget;
   button.focus({preventScroll:true});
   if(selected.points.length===1&&onSelect){onSelect(selected.points[0]);return;}
   if(activeKey===selected.key){dismiss();return;}
   trigger.current=button;setActiveKey(selected.key);
 }
 return <div className={'tas-results-chart tas-results-chart-'+kind}>
   <div ref={plot} className="tas-results-chart-plot" role={count?'group':undefined}
     aria-label={count?(kind==='mock'?'Динамика первичных баллов':'Динамика результатов тестов'):undefined}>
   {count?<><svg width="100%" height={h} viewBox={'0 0 '+width+' '+h} aria-hidden="true">
     {grid.map(value=><g key={value}><path d={'M '+left+' '+y(value)+' H '+right} vectorEffect="non-scaling-stroke" className={'tas-results-grid-line'+(value===0?' tas-results-grid-zero':'')}/><text x="0" y={y(value)+4} className="tas-results-chart-axis">{text(value)}</text></g>)}
     {groups.length>1?<DataLine motionKey={motionKey} dataRevision={JSON.stringify(points.map(p=>[p.id,p.when,p.value]))+':'+max} points={series} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>:null}
     {show.map(g=><text key={g.key} textAnchor="middle" x={x(g.day)} y={h-13} className="tas-results-chart-axis">{label(g.points[0])}</text>)}
     {show.map(g=><text key={g.key} textAnchor="middle" x={x(g.day)} y={y(g.value)-(g.points.length>1?16:11)} className="tas-results-chart-value">{text(g.value)}</text>)}
   </svg>
   {groups.map(g=>{
     const list=g.points.length>1||!onSelect;
     return <button key={g.key} ref={button=>{if(button)buttons.current.set(g.key,button);else buttons.current.delete(g.key);}} type="button" className="tas-results-dot" aria-label={groupName(g)}
       aria-expanded={list?activeKey===g.key:undefined} aria-controls={list&&activeKey===g.key?disclosureId:undefined}
       style={{left:x(g.day)/width*100+'%',top:y(g.value)/h*100+'%'}} onClick={e=>choose(e,g)}>
       <span aria-hidden="true" data-grouped={g.points.length>1}>{g.points.length>1?g.points.length:null}</span>
     </button>;
   })}</>:<div className="tas-results-chart-empty" role={busy?'status':error?'alert':undefined} data-chart-loading={busy||undefined}>
     {busy?'Загружаем результаты…':error?'Данные этого графика недоступны.':'Нет оценённых работ за этот период.'}
   </div>}
   </div>
   {active?<div ref={popover} className="tas-results-chart-choice" id={disclosureId} tabIndex={-1}
       role="group" aria-label={groupName(active)} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();dismiss();}}}>
       <header><strong>{groupName(active)}</strong><button type="button" className="tas-action-icon" aria-label="Свернуть точку графика" title="Свернуть" onClick={dismiss}><ActionIcon name="close"/></button></header>
       {onSelect?<ul className="tas-results-evidence">{active.points.map(p=><li key={p.id}><button className="tas-results-text-button" type="button" aria-label={p.label} onClick={()=>onSelect(p)}>{p.label}<span aria-hidden="true"> ↗</span></button></li>)}</ul>:null}
   </div>:null}
   <div className="tas-results-chart-foot">
   {count?<details className="tas-results-chart-data"><summary>Данные графика · {count}{count===1?<small>Динамики пока нет</small>:null}</summary><table><thead><tr><th scope="col">Дата</th><th scope="col">{monthly?'Месяц':'Работа'}</th><th scope="col">Результат</th></tr></thead><tbody>{points.map(p=><tr key={p.id}><td>{label(p,false)}</td><td>{onSelect?<button className="tas-results-text-button" type="button" aria-label={p.label} onClick={()=>onSelect(p)}>{p.label}<span aria-hidden="true"> ↗</span></button>:p.label}{p.count?' · оценённых попыток: '+p.count:''}</td><td>{result(p.value)}</td></tr>)}</tbody></table></details>:null}
   </div>
 </div>;
}
