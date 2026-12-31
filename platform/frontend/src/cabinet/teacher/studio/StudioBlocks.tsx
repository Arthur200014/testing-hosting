import {StudioPaperFactoryFields} from './StudioPaperFactoryFields';
import {StudioMathSortFields} from './StudioMathSortFields';
import {StudioProofBridgeFields} from './StudioProofBridgeFields';
import {StudioSafeQuestFields} from './StudioSafeQuestFields';
import {StudioDetectiveFields} from './StudioDetectiveFields';
import {StudioMediaFields} from './StudioMediaFields';
import type {TeacherCabinetController} from '../mount-controller';
import {useEffect,useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import {StudioProofPracticeFields,StudioMatchingFields} from './StudioPracticeFields';
import {StudioGeometryFields} from './StudioGeometryFields';
import {StudioMazeFields} from './StudioMazeFields';
import type {MazeAuthorBlock} from './studio-maze-author';
import type {StudioBlock,StudioGeometry} from '../../shared/studio/document';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

function readNumber(value:string){
 const v=value.trim().replace(',','.');
 return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(v)?Number(v):NaN;
}
export function NumberField({label,value,onChange}:{label:string;value:number;onChange:(n:number)=>void}){
 const format=(n:number)=>Number.isFinite(n)?String(n):'';
 const [raw,setRaw]=useState(()=>format(value));
 useEffect(()=>{setRaw(s=>Object.is(readNumber(s),value)?s:format(value));},[value]);
 return <label>{label}<input type="text" inputMode="decimal" maxLength={24} value={raw} onChange={e=>{const next=e.target.value;setRaw(next);onChange(readNumber(next));}}/></label>;
}
function GraphForm({block,onChange}:{block:Extract<StudioBlock,{type:'graph'}>;onChange:(block:StudioBlock)=>void}){
 const {config}=block,{points,parameter}=config;
 const change=(patch:Partial<typeof config>)=>onChange({...block,config:{...config,...patch}});
 return <>
  <label>Подпись графика<input required maxLength={140} value={config.label} onChange={e=>change({label:e.target.value})}/></label>
  <details className="tas-studio-points">
   <summary>Точки графика · {points.length}</summary>
   <p>Точки в порядке возрастания X</p>
   {points.map((point,index)=><div className="tas-studio-point" key={index}>
    <NumberField label={'X · точка '+(index+1)} value={point.x} onChange={x=>change({points:points.map((p,i)=>i===index?{...p,x}:p)})}/>
    <NumberField label={'Y · точка '+(index+1)} value={point.y} onChange={y=>change({points:points.map((p,i)=>i===index?{...p,y}:p)})}/>
    <IconButton icon="trash" tone="danger" label={'Удалить точку '+(index+1)} disabled={points.length<=2} onClick={()=>change({points:points.filter((_,i)=>i!==index)})}/>
   </div>)}
   <Button disabled={points.length>=64} onClick={()=>{const last=points.at(-1)!;change({points:[...points,{x:last.x+1,y:last.y}]});}}>Добавить точку</Button>
  </details>
  <label className="tas-studio-check"><input type="checkbox" checked={!!parameter} onChange={e=>{
   if(e.target.checked)change({parameter:{label:'a',min:-2,max:8,step:.25,initial:2}});
   else {const {parameter:_,...fixed}=config;onChange({...block,config:fixed});}
  }}/> Ползунок прямой y = a</label>
  {parameter&&<div className="tas-studio-parameter">
   <label>Название параметра<input required maxLength={40} value={parameter.label} onChange={e=>change({parameter:{...parameter,label:e.target.value}})}/></label>
   {([['min','Минимум'],['max','Максимум'],['step','Шаг'],['initial','Начальное значение']] as const).map(([field,label])=><NumberField key={field} label={label} value={parameter[field]} onChange={value=>change({parameter:{...parameter,[field]:value}})}/>)}
  </div>}
 </>;
}

function GeometryForm({block,onChange,limit}:{block:StudioGeometry;onChange:(block:StudioBlock)=>void;limit:StudioAuthorBridge['geometry2dLimits']}){
 const {config}=block,{points,lines,circles}=config;
 const change=(patch:Partial<typeof config>)=>onChange({...block,config:{...config,...patch}});
 function addPoint(){
  const taken=new Set(points.map(p=>p.x+'|'+p.y)),labels=new Set(points.map(p=>p.label));
  let pos:{x:number;y:number}|undefined;
  for(let y=-4;y<=4&&!pos;y++)for(let x=-4;x<=4;x++)if(!taken.has(x+'|'+y)){pos={x,y};break;}
  let n=1;while(labels.has('P'+n))n++;
  if(pos&&points.length<limit.points)change({points:[...points,{id:crypto.randomUUID(),label:'P'+n,...pos}]});
 }
 const lineKeys=new Set(lines.map(l=>[l.from,l.to].sort().join('|')));
 const availableLine=points.flatMap((p,i)=>points.slice(i+1).map(q=>({from:p.id,to:q.id}))).find(l=>!lineKeys.has([l.from,l.to].sort().join('|')));
 function addCircle(){
  const center=points[0]?.id;
  if(!center||circles.length>=limit.circles)return;
  let radius=1;while(circles.some(c=>c.center===center&&c.radius===radius))radius++;
  change({circles:[...circles,{center,radius}]});
 }
 function removePoint(id:string){
  if(points.length<=1)return;
  change({points:points.filter(p=>p.id!==id),lines:lines.filter(l=>l.from!==id&&l.to!==id),circles:circles.filter(c=>c.center!==id)});
 }
 const pointOptions=()=>points.map(p=><option key={p.id} value={p.id}>{p.label}</option>);
 return <>
  <label>Подпись чертежа<input required maxLength={140} value={config.label} onChange={e=>change({label:e.target.value})}/></label>
  <details className="tas-studio-points">
   <summary>Точки · {points.length}</summary>
   <p>Положение точки задаётся двумя координатами; её удаление также удаляет связанные отрезки и окружности.</p>
   {points.map((point,index)=><div key={point.id} className="tas-studio-actions">
    <div className="tas-studio-parameter" style={{minWidth:0,flex:1}}>
     <label>Имя точки {index+1}<input required maxLength={limit.label} value={point.label} onChange={e=>{const label=e.target.value;change({points:points.map(p=>p.id===point.id?{...p,label}:p)});}}/></label>
     <NumberField label={'X · точка '+(index+1)} value={point.x} onChange={x=>change({points:points.map(p=>p.id===point.id?{...p,x}:p)})}/>
     <NumberField label={'Y · точка '+(index+1)} value={point.y} onChange={y=>change({points:points.map(p=>p.id===point.id?{...p,y}:p)})}/>
    </div>
    <IconButton icon="trash" tone="danger" label={'Удалить точку '+(index+1)} disabled={points.length<=1} onClick={()=>removePoint(point.id)}/>
   </div>)}
   <Button disabled={points.length>=limit.points} onClick={addPoint}>Добавить точку</Button>
  </details>
  <details className="tas-studio-points">
   <summary>Отрезки · {lines.length}</summary>
   {lines.map((l,i)=><div className="tas-studio-actions" key={i}>
    <div className="tas-studio-parameter" style={{minWidth:0,flex:1}}>
     <label>Начало отрезка {i+1}<TasSelect value={l.from} aria-label={'Начало отрезка '+(i+1)} onChange={e=>{const from=e.target.value;change({lines:lines.map((line,j)=>j===i?{...line,from}:line)});}}>{pointOptions()}</TasSelect></label>
     <label>Конец отрезка {i+1}<TasSelect value={l.to} aria-label={'Конец отрезка '+(i+1)} onChange={e=>{const to=e.target.value;change({lines:lines.map((line,j)=>j===i?{...line,to}:line)});}}>{pointOptions()}</TasSelect></label>
    </div>
    <IconButton icon="trash" tone="danger" label={'Удалить отрезок '+(i+1)} onClick={()=>change({lines:lines.filter((_,j)=>i!==j)})}/>
   </div>)}
   <Button disabled={lines.length>=limit.lines||!availableLine} onClick={()=>{if(availableLine)change({lines:[...lines,availableLine]});}}>Добавить отрезок</Button>
  </details>
  <details className="tas-studio-points">
   <summary>Окружности · {circles.length}</summary>
   {circles.map((c,i)=><div className="tas-studio-actions" key={i}>
    <div className="tas-studio-parameter" style={{minWidth:0,flex:1}}>
     <label>Центр окружности {i+1}<TasSelect value={c.center} aria-label={'Центр окружности '+(i+1)} onChange={e=>{const center=e.target.value;change({circles:circles.map((circle,j)=>j===i?{...circle,center}:circle)});}}>{pointOptions()}</TasSelect></label>
     <NumberField label={'Радиус окружности '+(i+1)} value={c.radius} onChange={radius=>change({circles:circles.map((circle,j)=>j===i?{...circle,radius}:circle)})}/>
    </div>
    <IconButton icon="trash" tone="danger" label={'Удалить окружность '+(i+1)} onClick={()=>change({circles:circles.filter((_,j)=>j!==i)})}/>
   </div>)}
   <Button disabled={circles.length>=limit.circles} onClick={addCircle}>Добавить окружность</Button>
  </details>
 </>;
}

export function StudioBlockFields({block,onChange,host,onBusy,shared}:{shared:StudioAuthorBridge;block:StudioBlock;onChange:(value:StudioBlock)=>void;host?:TeacherCabinetController;onBusy?:(busy:boolean)=>void}){
 // Keep this author-only branch independent until the native maze contract is merged.
 if(block.type==='paper-factory')return <StudioPaperFactoryFields block={block} NumberField={NumberField} onChange={onChange} shared={shared}/>;
 if(block.type==='safe-quest')return <StudioSafeQuestFields block={block} NumberField={NumberField} onChange={onChange}/>;
 if((block as {type:string}).type==='maze')return <StudioMazeFields shared={shared} block={block as unknown as MazeAuthorBlock} NumberField={NumberField} onChange={value=>onChange(value as unknown as StudioBlock)}/>;
 switch(block.type){
  case 'math-sort':return <StudioMathSortFields shared={shared} block={block} onChange={onChange}/>;
  case 'proof-bridge':return <StudioProofBridgeFields shared={shared} block={block} onChange={onChange}/>;
  case 'error-detective':return <StudioDetectiveFields shared={shared} block={block} onChange={onChange}/>;
  case 'media':return <StudioMediaFields shared={shared} block={block} onChange={onChange} host={host} onBusy={onBusy}/>;
  case 'theory':return <label>Текст объяснения<textarea required maxLength={8000} rows={4} value={block.config.text} onChange={e=>onChange({...block,config:{text:e.target.value}})}/></label>;
  case 'graph':return <GraphForm block={block} onChange={onChange}/>;
  case 'geometry':return <GeometryForm limit={shared.geometry2dLimits} block={block} onChange={onChange}/>;
  case 'drawing':return <>
   <label>Подпись поля<input required maxLength={140} value={block.config.label} onChange={e=>onChange({...block,config:{...block.config,label:e.target.value}})}/></label>
   <label>Инструкция<textarea required maxLength={1000} rows={3} value={block.config.prompt} onChange={e=>onChange({...block,config:{...block.config,prompt:e.target.value}})}/></label>
   <label className="tas-studio-check"><input type="checkbox" checked={block.config.grid} onChange={e=>onChange({...block,config:{...block.config,grid:e.target.checked}})}/> Сетка</label>
  </>;
  case 'geometry-3d':return <StudioGeometryFields shared={shared} config={block.config} NumberField={NumberField} onChange={config=>onChange({...block,config})}/>;
  case 'proof-practice':return <StudioProofPracticeFields limits={shared.studioPracticeLimits} block={block} onChange={onChange}/>;
  case 'matching':return <StudioMatchingFields limits={shared.studioPracticeLimits} block={block} onChange={onChange}/>;
  case 'numeric-question':return <>
   <label>Вопрос<textarea required maxLength={2000} rows={3} value={block.config.prompt} onChange={e=>onChange({...block,config:{prompt:e.target.value}})}/></label>
   <div className="tas-studio-parameter">
    <NumberField label="Правильный ответ" value={block.rubric.correctAnswer} onChange={correctAnswer=>onChange({...block,rubric:{...block.rubric,correctAnswer}})}/>
    <NumberField label="Допуск" value={block.rubric.tolerance} onChange={tolerance=>onChange({...block,rubric:{...block.rubric,tolerance}})}/>
   </div>
   <p>Ответ и допуск видны только в редакторе и используются для проверки.</p>
  </>;
 }
}
