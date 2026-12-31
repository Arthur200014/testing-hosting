import {renderPracticeMathText as math} from '../practice/math';
import {useId,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {projectStudioGeometry,groupedStudioGeometryLabels,defaultStudioGeometryCamera,studioGeometryViews,type StudioGeometryCamera,type StudioGeometryConfig} from './geometry-model';

const card:CSSProperties={minWidth:0,padding:'clamp(12px, 3vw, 22px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel, 16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',margin:0,display:'grid',gap:12,overflowWrap:'anywhere'};
const row:CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:8};
const muted:CSSProperties={fontSize:'.875em',color:'var(--tas-muted)',lineHeight:1.55,margin:0};
const format=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:6});
type Gesture={id:number;x:number;y:number;initial:StudioGeometryCamera};
const equal=(a:StudioGeometryCamera,b:StudioGeometryCamera)=>a.azimuth===b.azimuth&&a.elevation===b.elevation;
const normalizeAzimuth=(n:number)=>((n+180)%360+360)%360-180;
const labelPresentation=(x:number,width:number,group:readonly string[])=>{
 const label=group[0]!+(group.length>1?' +'+(group.length-1):'');
 const estimate=[...label].length*12+4;
 return {label,x:Math.max(6,Math.min(width-estimate-6,x<width/2?x-estimate-8:x+8))};
};
const viewButtons=[['volume','Объёмный вид'],['top','Вид сверху'],['side','Вид спереди']] as const;

export function GeometryBlock({config}:{config:StudioGeometryConfig}){
 const [camera,setCamera]=useState<StudioGeometryCamera>(defaultStudioGeometryCamera);
 const [showPoints,setShowPoints]=useState(true);
 const azId=useId(),elId=useId(),figId=useId();
 const drag=useRef<Gesture|null>(null);
 let projection;
 try{projection=projectStudioGeometry(config.vertices,camera);}
 catch{return <p role="alert">Не удалось построить пространственную фигуру.</p>;}
 const labels=groupedStudioGeometryLabels(projection);
 const {vertices,width,height}=projection;
 const move=(event:PointerEvent<SVGSVGElement>)=>{
  const started=drag.current;
  if(!started||event.pointerId!==started.id)return;
  // Absolute delta from pointer start prevents accumulated rounding drift.
  const degrees=.6;
  setCamera({azimuth:normalizeAzimuth(Math.round(started.initial.azimuth+(event.clientX-started.x)*degrees)),
   elevation:Math.max(-90,Math.min(90,Math.round(started.initial.elevation-(event.clientY-started.y)*degrees)))});
 };
 const finish=(event:PointerEvent<SVGSVGElement>)=>{if(drag.current?.id===event.pointerId)drag.current=null;};
 const formatted=(p:{x:number;y:number;z:number})=>[p.x,p.y,p.z].map(n=>format.format(n)).join('; ');
 return <figure data-studio-block="geometry-3d" style={card}>
  <figcaption style={{display:'grid',gap:4}} id={figId}>
   <strong style={{fontWeight:650}}>{math(config.label)}</strong>
   <span style={muted}>{config.vertices.length} вершин · {config.edges.length} рёбер</span>
  </figcaption>
  <svg aria-labelledby={figId} role="img" viewBox={`0 0 ${width} ${height}`} data-studio-geometry
   data-studio-geometry-azimuth={camera.azimuth} data-studio-geometry-elevation={camera.elevation}
   style={{display:'block',width:'100%',maxHeight:460,borderRadius:12,background:'var(--tas-surface-raised, var(--tas-dialog))',touchAction:'pan-y',cursor:'grab',userSelect:'none'}}
   onPointerDown={event=>{
    // Touch scrolling is intentionally preserved; accessible range inputs below
    // support rotation on touch without trapping users inside the drawing.
    if(event.pointerType==='touch'||event.button!==0||!event.isPrimary)return;
    drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,initial:camera};
    try{event.currentTarget.setPointerCapture(event.pointerId);}catch{drag.current=null;}
   }} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
   <title>{config.label}. Ортогональная проекция каркаса. Видны все рёбра, в том числе дальние.</title>
   {config.edges.map(({from,to},i)=>{
    const a=vertices[from],b=vertices[to];
    return a&&b?<line key={i} data-studio-geometry-edge={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
     stroke="var(--tas-accent)" strokeWidth="2.25" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>:null;
   })}
   {labels.map(({x,y,labels:group},i)=><g key={i}>
    <circle cx={x} cy={y} r={3.5} fill="var(--tas-ink)"/>
    {showPoints&&<text data-studio-geometry-label={group.join(', ')}
     x={labelPresentation(x,width,group).x} y={Math.max(14,Math.min(height-8,y+(y<height/2?-9:18)))}
     textAnchor="start" fill="var(--tas-ink)" fontWeight="650" fontSize="18"
     paintOrder="stroke" stroke="var(--tas-surface-raised, var(--tas-dialog))" strokeWidth="3" strokeLinejoin="round">
      <title>{group.join(', ')}</title>{labelPresentation(x,width,group).label}
    </text>}
   </g>)}
  </svg>
  <div style={row} role="group" aria-label="Вид фигуры">
   {viewButtons.map(([id,label])=><button type="button" key={id}
    data-tas-button={equal(camera,studioGeometryViews[id])?'primary':'secondary'}
    aria-pressed={equal(camera,studioGeometryViews[id])} onClick={()=>setCamera(studioGeometryViews[id])}>{label}</button>)}
   <label style={{...row,minHeight:44}}><input type="checkbox" checked={showPoints} onChange={event=>setShowPoints(event.currentTarget.checked)}/> Названия вершин</label>
  </div>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 180px),1fr))',gap:'8px 18px'}}>
   <div>
    <div style={{...row,justifyContent:'space-between'}}><label htmlFor={azId}>Поворот вокруг оси Z</label><output htmlFor={azId}>{camera.azimuth}°</output></div>
    <input id={azId} type="range" min={-180} max={180} step={1} value={camera.azimuth} style={{width:'100%',minHeight:44,accentColor:'var(--tas-accent)'}}
     aria-valuetext={camera.azimuth+'°'} onChange={event=>setCamera({...camera,azimuth:event.currentTarget.valueAsNumber})}/>
   </div>
   <div>
    <div style={{...row,justifyContent:'space-between'}}><label htmlFor={elId}>Наклон</label><output htmlFor={elId}>{camera.elevation}°</output></div>
    <input id={elId} type="range" min={-90} max={90} step={1} value={camera.elevation} style={{width:'100%',minHeight:44,accentColor:'var(--tas-accent)'}}
     aria-valuetext={camera.elevation+'°'} onChange={event=>setCamera({...camera,elevation:event.currentTarget.valueAsNumber})}/>
   </div>
  </div>
  <p style={muted}>Поворачивайте мышью или ползунками. Поворот виден только вам; координаты и форма остаются прежними. Каркас показывает все рёбра, включая дальние.</p>
  <details>
   <summary>Координаты вершин и рёбра</summary>
   <ul aria-label="Координаты вершин" style={{margin:'8px 0',paddingInlineStart:20}}>
    {config.vertices.map(p=><li key={p.label}>{p.label}: ({formatted(p)})</li>)}
   </ul>
   <p aria-label="Рёбра" style={{margin:0}}>{config.edges.map(edge=>config.vertices[edge.from]?.label+'–'+config.vertices[edge.to]?.label).join(', ')}</p>
  </details>
 </figure>;
}
