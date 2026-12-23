import {useEffect,useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {studioRegistry,type StudioBlock,type StudioBlockType} from '../../shared/studio/document';

export const blockLabels:Record<StudioBlockType,string>={theory:studioRegistry.theory.label,graph:studioRegistry.graph.label,'numeric-question':studioRegistry['numeric-question'].label};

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

export function StudioBlockFields({block,onChange}:{block:StudioBlock;onChange:(value:StudioBlock)=>void}){
 switch(block.type){
  case 'theory':return <label>Текст объяснения<textarea required maxLength={8000} rows={4} value={block.config.text} onChange={e=>onChange({...block,config:{text:e.target.value}})}/></label>;
  case 'graph':return <GraphForm block={block} onChange={onChange}/>;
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
