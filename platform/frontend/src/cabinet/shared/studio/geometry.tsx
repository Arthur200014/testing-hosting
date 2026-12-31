import {renderPracticeMathText as math} from '../practice/math';
import type {StudioGeometryConfig} from './document';

const width=640,height=380,pad=48;
/** Euclidean projection: same units per screen pixel on both axes, including circles. */
export function projectStudioGeometry(config:StudioGeometryConfig){
 const byId=new Map(config.points.map(point=>[point.id,point]));
 const extentX=config.points.map(point=>point.x),extentY=config.points.map(point=>point.y);
 for(const circle of config.circles){
  const center=byId.get(circle.center)!;
  extentX.push(center.x-circle.radius,center.x+circle.radius);
  extentY.push(center.y-circle.radius,center.y+circle.radius);
 }
 const minX=Math.min(...extentX),maxX=Math.max(...extentX),minY=Math.min(...extentY),maxY=Math.max(...extentY);
 const spanX=maxX-minX,spanY=maxY-minY;
 const scale=spanX===0&&spanY===0?96:Math.min(spanX===0?Infinity:(width-2*pad)/spanX,spanY===0?Infinity:(height-2*pad)/spanY);
 const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
 const xy=(x:number,y:number)=>({x:width/2+(x-cx)*scale,y:height/2-(y-cy)*scale});
 return {
  viewBox:`0 0 ${width} ${height}`,scale,
  points:config.points.map(point=>({...point,...xy(point.x,point.y)})),
  lines:config.lines.map(line=>({start:xy(byId.get(line.from)!.x,byId.get(line.from)!.y),end:xy(byId.get(line.to)!.x,byId.get(line.to)!.y)})),
  circles:config.circles.map(circle=>({center:xy(byId.get(circle.center)!.x,byId.get(circle.center)!.y),radius:circle.radius*scale}))
 };
}

export function StudioGeometryFigure({config}:{config:StudioGeometryConfig}){
 const scene=projectStudioGeometry(config);
 return <figure data-studio-block="geometry" style={{margin:0,minWidth:0,padding:'clamp(12px, 3vw, 22px)',display:'grid',gap:12,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel, 16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',overflowWrap:'anywhere'}}>
  <figcaption style={{fontWeight:650}}>{math(config.label)}</figcaption>
  <svg role="img" aria-label={config.label} viewBox={scene.viewBox}
   style={{display:'block',width:'100%',maxHeight:390,borderRadius:12,background:'var(--tas-surface-raised, var(--tas-dialog))'}}>
   {scene.circles.map(({center,radius},i)=><circle key={i} data-studio-geometry-circle cx={center.x} cy={center.y} r={radius}
    fill="none" stroke="var(--tas-muted)" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>)}
   {scene.lines.map(({start,end},i)=><line key={i} data-studio-geometry-line x1={start.x} y1={start.y} x2={end.x} y2={end.y}
    stroke="var(--tas-accent)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>)}
   {scene.points.map(p=><g key={p.id} data-studio-geometry-point={p.id}>
    <circle cx={p.x} cy={p.y} r="3.5" fill="var(--tas-ink)"/>
    { /* Align long labels inward so they don't leave the viewBox. A text title
      and the adjacent plain-text point list remain available on small displays. */ }
    <text x={p.x+(p.x>width/2?-8:8)} y={p.y-9} textAnchor={p.x>width/2?'end':'start'} fontSize="16"
     fontWeight="600" fill="var(--tas-ink)" paintOrder="stroke" stroke="var(--tas-surface-raised, var(--tas-dialog))" strokeWidth="3" strokeLinejoin="round"><title>{p.label}</title>{[...p.label].length>12?[...p.label].slice(0,11).join('')+'…':p.label}</text>
   </g>)}
  </svg>
  <details>
   <summary>Точки и построения</summary>
   <ul style={{margin:'8px 0',paddingInlineStart:20}}>
    {config.points.map(p=><li key={p.id}>{p.label}: ({p.x}; {p.y})</li>)}
    {config.lines.map((l,i)=><li key={'l'+i}>Отрезок {config.points.find(p=>p.id===l.from)!.label} — {config.points.find(p=>p.id===l.to)!.label}</li>)}
    {config.circles.map((c,i)=><li key={'c'+i}>Окружность: центр {config.points.find(p=>p.id===c.center)!.label}, радиус {c.radius}</li>)}
   </ul>
  </details>
 </figure>;
}
