import {useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import type {StudioBlock,StudioProofPractice,StudioMatching} from '../../shared/studio/document';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

type Props<B>={block:B;onChange:(block:StudioBlock)=>void;limits:StudioAuthorBridge['studioPracticeLimits']};
export function StudioProofPracticeFields({block,onChange,limits}:Props<StudioProofPractice>){
 const {config}=block,{steps}=config;
 const change=(patch:Partial<typeof config>)=>onChange({...block,config:{...config,...patch}});
 function move(from:number,to:number){
  const next=steps.slice();
  if(to<0||to>=next.length)return;
  next.splice(to,0,next.splice(from,1)[0]!);change({steps:next});
 }
 return <>
  <p>Шаги и подсказки для разбора с учеником. Записи ученика не отправляются, автоматической проверки нет.</p>
  <label>Дано<textarea required rows={3} maxLength={limits.proofText} value={config.given} onChange={e=>change({given:e.target.value})}/></label>
  <label>Доказать<textarea required rows={3} maxLength={limits.proofText} value={config.goal} onChange={e=>change({goal:e.target.value})}/></label>
  <details className="tas-studio-points">
   <summary>План доказательства · {steps.length}</summary>
   {steps.map((step,index)=><section className="tas-studio-block" key={step.id}>
    <div className="tas-studio-actions"><h4>Шаг {index+1}</h4><div className="tas-studio-actions">
     <IconButton icon="left" label={'Переместить шаг '+(index+1)+' раньше'} disabled={index===0} onClick={()=>move(index,index-1)}/>
     <IconButton icon="right" label={'Переместить шаг '+(index+1)+' позже'} disabled={index===steps.length-1} onClick={()=>move(index,index+1)}/>
     <IconButton icon="trash" tone="danger" label={'Удалить шаг '+(index+1)} disabled={steps.length===1} onClick={()=>change({steps:steps.filter(row=>row.id!==step.id)})}/>
    </div></div>
    <label>Действие · шаг {index+1}<textarea required rows={2} maxLength={limits.stepLabel} value={step.label} onChange={e=>{const label=e.target.value;change({steps:steps.map(row=>row.id===step.id?{...row,label}:row)});}}/></label>
    <label>Подсказка · шаг {index+1}<textarea rows={2} maxLength={limits.hint} value={step.hint??''} onChange={e=>{
     const hint=e.target.value;
     change({steps:steps.map(row=>row.id===step.id?hint===''?{id:row.id,label:row.label}:{...row,hint}:row)});
    }}/></label>
   </section>)}
   <Button disabled={steps.length>=limits.steps} onClick={()=>change({steps:[...steps,{id:crypto.randomUUID(),label:'Обоснуйте следующий шаг.'}]})}>Добавить шаг</Button>
  </details>
 </>;
}

export function StudioMatchingFields({block,onChange,limits}:Props<StudioMatching>){
 const {config}=block,{pairs}=config;
 const [initiallyOpen]=useState(()=>pairs.some(pair=>!pair.left.trim()||!pair.right.trim()));
 const change=(patch:Partial<typeof config>)=>onChange({...block,config:{...config,...patch}});
 function add(){
  change({pairs:[...pairs,{id:crypto.randomUUID(),left:'',right:''}]});
 }
 return <>
  <p>Ученик увидит перемешанные варианты. Результат не влияет на оценку.</p>
  <label>Инструкция<textarea required rows={2} maxLength={limits.gamePrompt} value={config.prompt} onChange={e=>change({prompt:e.target.value})}/></label>
  <details className="tas-studio-points" open={initiallyOpen||undefined}>
   <summary>Пары · {pairs.length}</summary>
   {pairs.map((pair,index)=><div className="tas-studio-actions" key={pair.id}>
    <div className="tas-studio-parameter" style={{minWidth:0,flex:1}}>
     <label>Левая часть {index+1}<input required maxLength={limits.pairText} value={pair.left} onChange={e=>{const left=e.target.value;change({pairs:pairs.map(row=>row.id===pair.id?{...row,left}:row)});}}/></label>
     <label>Правая часть {index+1}<input required maxLength={limits.pairText} value={pair.right} onChange={e=>{const right=e.target.value;change({pairs:pairs.map(row=>row.id===pair.id?{...row,right}:row)});}}/></label>
    </div>
    <IconButton icon="trash" tone="danger" label={'Удалить пару '+(index+1)} disabled={pairs.length<=2} onClick={()=>change({pairs:pairs.filter(row=>row.id!==pair.id)})}/>
   </div>)}
   <Button disabled={pairs.length>=limits.pairs} onClick={add}>Добавить пару</Button>
  </details>
 </>;
}
