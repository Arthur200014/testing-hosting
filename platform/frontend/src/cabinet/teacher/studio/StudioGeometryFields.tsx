import {useState,type ComponentType,type CSSProperties} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import type {StudioGeometryConfig,StudioGeometryPreset,StudioGeometryEdge,StudioGeometryVertex} from '../../shared/studio/geometry-model';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

type NumberControl=ComponentType<{label:string;value:number;onChange:(value:number)=>void}>;
const grid:CSSProperties={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 112px),1fr))',gap:10,alignItems:'end',minWidth:0};
const stack:CSSProperties={display:'grid',gap:10,minWidth:0};
const row:CSSProperties={display:'flex',flexWrap:'wrap',gap:10,alignItems:'end'};
function hasPair(edges:readonly StudioGeometryEdge[],a:number,b:number,ignore=-1){
 return edges.some((e,i)=>i!==ignore&&(e.from===a&&e.to===b||e.from===b&&e.to===a));
}
function firstAvailableEdge(config:StudioGeometryConfig):StudioGeometryEdge|undefined{
 for(let from=0;from<config.vertices.length;from++)for(let to=from+1;to<config.vertices.length;to++)
  if(!hasPair(config.edges,from,to))return {from,to};
}
function nextVertex(vertices:readonly StudioGeometryVertex[]):StudioGeometryVertex{
 let n=1;while(vertices.some(v=>v.label==='P'+n))n++;
 let x=0;while(vertices.some(v=>v.x===x&&v.y===0&&v.z===0))x++;
 return {label:'P'+n,x,y:0,z:0};
}
function removeVertex(config:StudioGeometryConfig,index:number):StudioGeometryConfig{
 return {...config,vertices:config.vertices.filter((_,i)=>i!==index),
  edges:config.edges.filter(e=>e.from!==index&&e.to!==index).map(e=>({from:e.from>index?e.from-1:e.from,to:e.to>index?e.to-1:e.to}))};
}
export function StudioGeometryFields({config,onChange,NumberField,shared}:{
 shared:StudioAuthorBridge;
 config:StudioGeometryConfig;onChange:(config:StudioGeometryConfig)=>void;NumberField:NumberControl;
}){
 const {geometry3dLimits:limits,studioGeometryPresets,createStudioGeometryPreset}=shared;
 const [preset,setPreset]=useState<StudioGeometryPreset>('cube');
 const [notice,setNotice]=useState('');
 const patch=(update:Partial<StudioGeometryConfig>)=>{setNotice('');onChange({...config,...update});};
 const vertex=(index:number,update:Partial<StudioGeometryVertex>)=>patch({vertices:config.vertices.map((p,i)=>i===index?{...p,...update}:p)});
 const edge=(index:number,update:Partial<StudioGeometryEdge>)=>patch({edges:config.edges.map((p,i)=>i===index?{...p,...update}:p)});
 const available=firstAvailableEdge(config);
 const vertexOption=(p:StudioGeometryVertex,i:number)=>p.label.trim()||'Вершина '+(i+1);
 return <div data-studio-geometry-fields style={stack}>
  <label>Подпись пространственной фигуры<input required maxLength={120} value={config.label} onChange={event=>patch({label:event.currentTarget.value})}/></label>
  <div style={row}>
   <label style={{flex:'1 1 200px',minWidth:0}}>Готовая фигура<TasSelect value={preset} onChange={event=>setPreset(event.currentTarget.value as StudioGeometryPreset)}>
    {studioGeometryPresets.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
   </TasSelect></label>
   <Button onClick={()=>{onChange(createStudioGeometryPreset(preset));setNotice('Фигура заменена в черновике.');}}>Использовать фигуру</Button>
  </div>
  <p>Выберите готовую фигуру или задайте собственный каркас. Кнопка заменяет вершины и рёбра этого блока в черновике.</p>
  {notice&&<p role="status">{notice}</p>}
  <details className="tas-studio-points">
   <summary>Вершины · {config.vertices.length}/{limits.vertices}</summary>
   <p>Координаты X, Y, Z от −1 000 000 до 1 000 000. Названия вершин должны быть уникальными.</p>
   <div style={stack}>
    {config.vertices.map((p,i)=><fieldset key={i} style={{minWidth:0,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel, 12px)',padding:12}}>
     <legend>Вершина {i+1}</legend>
     <div style={grid}>
      <label>Название<input aria-label={'Название вершины '+(i+1)} required maxLength={limits.vertexLabel} value={p.label} onChange={event=>vertex(i,{label:event.currentTarget.value})}/></label>
      {(['x','y','z'] as const).map(axis=><NumberField key={axis} label={axis.toUpperCase()+' · вершина '+(i+1)} value={p[axis]} onChange={n=>vertex(i,{[axis]:n})}/>)}
      <IconButton icon="trash" tone="danger" label={'Удалить вершину '+(i+1)} disabled={config.vertices.length<=2||!config.edges.some(e=>e.from!==i&&e.to!==i)}
       onClick={()=>{const next=removeVertex(config,i);onChange(next);setNotice('Вершина и примыкающие рёбра удалены из черновика.');}}/>
     </div>
    </fieldset>)}
   </div>
   <Button disabled={config.vertices.length>=limits.vertices} onClick={()=>patch({vertices:[...config.vertices,nextVertex(config.vertices)]})}>Добавить вершину</Button>
  </details>
  <details className="tas-studio-points">
   <summary>Рёбра · {config.edges.length}/{limits.edges}</summary>
   <p>Соедините две разные вершины. Повторять одно ребро нельзя.</p>
   <div style={stack}>
    {config.edges.map((e,i)=><fieldset style={{minWidth:0,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel, 12px)',padding:12}} key={i}>
     <legend>Ребро {i+1}</legend>
     <div style={grid}>
      <label>Начало<TasSelect aria-label={'Начало ребра '+(i+1)} value={String(e.from)} onChange={event=>edge(i,{from:Number(event.currentTarget.value)})}>
       {config.vertices.map((p,n)=><option key={n} value={String(n)} disabled={n===e.to||hasPair(config.edges,n,e.to,i)}>{vertexOption(p,n)}</option>)}
      </TasSelect></label>
      <label>Конец<TasSelect aria-label={'Конец ребра '+(i+1)} value={String(e.to)} onChange={event=>edge(i,{to:Number(event.currentTarget.value)})}>
       {config.vertices.map((p,n)=><option key={n} value={String(n)} disabled={n===e.from||hasPair(config.edges,e.from,n,i)}>{vertexOption(p,n)}</option>)}
      </TasSelect></label>
      <IconButton icon="trash" tone="danger" label={'Удалить ребро '+(i+1)} disabled={config.edges.length<=1} onClick={()=>patch({edges:config.edges.filter((_,n)=>n!==i)})}/>
     </div>
    </fieldset>)}
   </div>
   <Button disabled={!available||config.edges.length>=limits.edges} onClick={()=>{if(available)patch({edges:[...config.edges,available]});}}>Добавить ребро</Button>
  </details>
 </div>;
}
