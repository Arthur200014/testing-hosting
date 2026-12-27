import {useId,type CSSProperties} from 'react';
import {Button} from '../Button';
import type {SolidFigure,SectionPoint,Point3} from './trainer-engine';

const line:CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:8};
const btn:CSSProperties={minWidth:44,minHeight:44,borderRadius:'var(--tas-radius-control,12px)',border:'1px solid var(--tas-line)',font:'inherit',fontWeight:600,padding:'8px 12px'};
function positions(figure:SolidFigure){
 const raw=([x,y,z]:Point3)=>[x+.62*y,-z-.44*y];
 const coords=figure.vertices.map(p=>raw(p.xyz)),xs=coords.map(p=>p[0]),ys=coords.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),dx=Math.max(...xs)-minX,dy=Math.max(...ys)-minY,scale=Math.min(300/dx,204/dy);
 return (p:Point3)=>{const [x,y]=raw(p);return [180+(x-minX-dx/2)*scale,130+(y-minY-dy/2)*scale] as [number,number]}
}
export function TrainerSolidDiagram({figure,chosen,reveal}:{figure:SolidFigure;chosen:readonly string[];reveal:boolean}){
 const desc=useId(),project=positions(figure),find=(id:string)=>figure.points.find(p=>p.id===id)!,selected=new Set(chosen),given=new Set(figure.given),highlight=new Set(reveal?figure.cut:[]),active=(p:SectionPoint)=>selected.has(p.id)||given.has(p.id)||highlight.has(p.id),polygon=figure.cut.map(id=>project(find(id).xyz).join(',')).join(' ');
 // Reserve disjoint label rectangles in viewBox coordinates. Points can be
 // close together in a foreshortened figure; choose offsets independently.
 const labels=new Map<string,{x:number;y:number;size:number;leader:boolean}>(),rects:{l:number;t:number;r:number;b:number}[]=[];
 const visible=figure.points.filter(p=>!p.edge||active(p)).sort((a,b)=>Number(!!a.edge)-Number(!!b.edge));
 for(const p of visible){
  const [x,y]=project(p.xyz),size=active(p)?12:11,w=Math.max(9,p.label.length*size*.76),h=size+2;
  for(const distance of [12,22,32,43,54,68]){
   if(labels.has(p.id))break;
   for(const [dx,dy] of [[-1,-1],[1,-1],[-1,1],[1,1],[0,-1],[0,1],[-1,0],[1,0]]){
    const lx=x+dx*distance,ly=y+dy*distance+size*.35,rect={l:lx-w/2-2,t:ly-h,r:lx+w/2+2,b:ly+3};
    if(rect.l<2||rect.t<2||rect.r>358||rect.b>258||rects.some(a=>rect.l<a.r&&a.l<rect.r&&rect.t<a.b&&a.t<rect.b))continue;
    rects.push(rect);labels.set(p.id,{x:lx,y:ly,size,leader:distance>22});break;
   }
  }
 }
 // The labels of inactive candidates remain in the grouped controls below rather than
 // covering the spatial drawing. Active points retain distinct shape/stroke indicators.
 return <figure style={{margin:0,display:'grid',gap:8,minWidth:0}}>
  <svg viewBox="0 0 360 260" role="img" aria-label={figure.solidName+': секущая плоскость'} aria-describedby={desc} style={{width:'min(100%,440px)',height:'auto',margin:'0 auto',display:'block'}}>
   <g stroke="var(--tas-ink)" strokeWidth="1.7" fill="none">{figure.edges.map(([a,b])=>{const [x1,y1]=project(find(a).xyz),[x2,y2]=project(find(b).xyz);return <line key={a+b} x1={x1} y1={y1} x2={x2} y2={y2}/>})}</g>
   {reveal&&<polygon points={polygon} stroke="var(--tas-accent)" strokeWidth="3" fill="var(--tas-accent)" fillOpacity=".25" data-section-polygon="true"/>}
   {figure.points.map(p=>{const [x,y]=project(p.xyz),on=active(p),vertex=!p.edge,l=labels.get(p.id);return <g key={p.id} data-section-point={p.id}>{given.has(p.id)?<rect x={x-4} y={y-4} width="8" height="8" rx="1" stroke="var(--tas-accent)" strokeWidth="2" fill="var(--tas-surface-strong,var(--tas-surface))"/>:<circle cx={x} cy={y} r={on?4.7:vertex?3.5:2.4} fill={on?'var(--tas-accent)':'var(--tas-muted)'} stroke={on?'var(--tas-ink)':'none'} strokeWidth=".7"/>}{l?.leader&&<line x1={x} y1={y} x2={l.x} y2={l.y-l.size*.35} stroke="var(--tas-muted)" strokeWidth=".8"/>}{l&&<text x={l.x} y={l.y} textAnchor="middle" fontSize={l.size} fontWeight={on?700:500} fill="var(--tas-ink)" stroke="var(--tas-surface)" strokeWidth=".8" paintOrder="stroke">{p.label}</text>}</g>})}
  </svg>
  <figcaption id={desc} style={{fontSize:'.93rem',color:'var(--tas-muted)',lineHeight:1.55}}>Квадратными метками показаны заданные точки: {figure.given.map(id=>find(id).label).join(', ')}. Остальные точки указаны на рёбрах дробями от первой вершины к второй. Выберите все вершины сечения, включая заданные.</figcaption>
  <details open={figure.relation.kind==='perpendicular-line'?true:undefined} style={{padding:10,border:'1px solid var(--tas-line)',borderRadius:12}}>
   <summary style={{cursor:'pointer',minHeight:32,fontWeight:600}}>Координаты вершин</summary>
   <div style={{...line,marginTop:8}}>{figure.vertices.map(p=><span key={p.id} style={{padding:'6px 9px',background:'var(--tas-surface-soft)',borderRadius:8}}>{p.label} ({p.xyz.join('; ')})</span>)}</div>
   <p style={{margin:'8px 0 0',color:'var(--tas-muted)',fontSize:'.9rem'}}>Значения заданы в одной прямоугольной системе координат; дроби на рёбрах берутся от первой вершины в названии.</p>
  </details>
 </figure>
}
export function TrainerSolidChoices({figure,chosen,toggle,disabled}:{figure:SolidFigure;chosen:readonly string[];toggle:(id:string)=>void;disabled:boolean}){
 const selected=new Set(chosen);const control=(p:SectionPoint)=><Button key={p.id} aria-pressed={selected.has(p.id)} disabled={disabled} onClick={()=>toggle(p.id)} aria-label={p.edge?p.label+' ('+p.edge+', '+p.ratio+')':p.label} style={{...btn,background:selected.has(p.id)?'var(--tas-selected)':'var(--tas-surface-strong,var(--tas-surface))',color:selected.has(p.id)?'var(--tas-selected-ink,var(--tas-ink))':'var(--tas-ink)'}}>{p.label}{p.edge?<span style={{fontWeight:400}}> · {p.ratio}</span>:null}</Button>;
 return <fieldset style={{border:0,padding:0,margin:0,minWidth:0,display:'grid',gap:10}}><legend>Вершины сечения</legend><div style={line}><strong>Вершины тела</strong>{figure.vertices.map(control)}</div><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,220px),1fr))',gap:8}}>{figure.edges.map(edge=>{const pts=figure.points.filter(p=>p.edgeIds?.join(':')===edge.join(':'));return <div key={edge.join(':')} style={{...line,alignItems:'center',padding:8,borderRadius:12,background:'var(--tas-surface-soft)'}}><strong>{pts[0].edge}</strong>{pts.map(control)}</div>})}</div></fieldset>
}
