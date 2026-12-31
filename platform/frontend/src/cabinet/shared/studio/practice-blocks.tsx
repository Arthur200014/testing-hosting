import {renderPracticeMathText as math} from '../practice/math';
import {useState,type CSSProperties} from 'react';
import {Button} from '../Button';
import {TasSelect} from '../TasSelect';
import type {StudioMatching,StudioProofPractice} from './document';

export type StudioPrivateValues=ReadonlyMap<string,string>;
export type StudioPrivatePracticeProps=Readonly<{
 values:StudioPrivateValues;
 onChange:(values:StudioPrivateValues)=>void;
 readOnly?:boolean;
 style?:CSSProperties;
}>;
const stack:CSSProperties={display:'grid',gap:12,minWidth:0,overflowWrap:'anywhere'};
const paragraph:CSSProperties={margin:0,whiteSpace:'pre-wrap',lineHeight:1.55};
const note:CSSProperties={...paragraph,color:'var(--tas-muted)',fontSize:'.875em'};
const field:CSSProperties={display:'grid',gap:6,minWidth:0};
const input:CSSProperties={inlineSize:'100%',resize:'vertical',minBlockSize:80,font:'inherit',boxSizing:'border-box',padding:10,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control, 12px)'};
const editValue=(values:StudioPrivateValues,id:string,value:string)=>{
 const updated=new Map(values);
 if(value==='')updated.delete(id);else updated.set(id,value);
 return updated;
};

export function StudioProofPracticeBlock({block,values,onChange,readOnly,style}:StudioPrivatePracticeProps&{block:StudioProofPractice}){
 const {given,goal,steps}=block.config;
 return <section data-studio-block="proof-practice" aria-label="Практика доказательства" style={{...style,...stack}}>
  <h4 style={{margin:0}}>Доказательство</h4>
  <div style={stack}>
   <p style={paragraph}><strong>Дано: </strong>{math(given)}</p>
   <p style={paragraph}><strong>Доказать: </strong>{math(goal)}</p>
  </div>
  <p style={note}>Личные записи без отправки и оценки. При закрытии или обновлении урока они удаляются. Обсудите решение с преподавателем.</p>
  <ol style={{...stack,margin:0,paddingInlineStart:'1.4em'}}>
   {steps.map((step,i)=><li key={step.id} style={{paddingBlockStart:6,minWidth:0}}>
    <div style={stack}>
     <label style={field}><span style={paragraph}>{math(step.label)}</span>
      <textarea aria-label={'Обоснование шага '+(i+1)} value={values.get(step.id)??''} maxLength={700} readOnly={readOnly} rows={3}
       placeholder="Запишите обоснование" style={input} onChange={event=>{if(!readOnly)onChange(editValue(values,step.id,event.currentTarget.value.slice(0,700)));}}/>
     </label>
     {step.hint&&<details><summary>Подсказка к шагу {i+1}</summary><p style={paragraph}>{math(step.hint)}</p></details>}
    </div>
   </li>)}
  </ol>
 </section>;
}

/** All entries are instructional pairs, not hidden official scoring rubrics. */
export function studioMatchingOptionOrder(block:StudioMatching){
 const {pairs}=block.config;
 // A deterministic cyclic permutation, never the teacher's written row order.
 return [...pairs.slice(1),pairs[0]!];
}

export function StudioMatchingBlock({block,values,onChange,readOnly,style}:StudioPrivatePracticeProps&{block:StudioMatching}){
 const {prompt,pairs}=block.config;
 const [checked,setChecked]=useState(false);
 const choices=studioMatchingOptionOrder(block);
 const complete=pairs.every(pair=>pairs.some(choice=>choice.id===values.get(pair.id)));
 const correct=complete&&pairs.every(pair=>values.get(pair.id)===pair.id);
 return <section data-studio-block="matching" aria-label="Сопоставление" style={{...style,...stack}}>
  <h4 style={{margin:0}}>Сопоставление</h4>
  <p style={paragraph}>{math(prompt)}</p>
  <p style={note}>Выберите пары. Самопроверка без баллов и отправки.</p>
  <div style={stack}>
   {pairs.map(pair=><div key={pair.id} style={field}>
    <label style={field}><span style={paragraph}>{math(pair.left)}</span>
     <TasSelect renderLabel={math} aria-label={'Соответствие: '+pair.left} disabled={readOnly} value={values.get(pair.id)??''}
      onChange={event=>{
       if(readOnly)return;
       const next=event.target.value;
       if(next!==''&&(!choices.some(x=>x.id===next)||pairs.some(other=>other.id!==pair.id&&values.get(other.id)===next)))return;
       setChecked(false);onChange(editValue(values,pair.id,next));
      }}>
      <option value="">Выберите пару</option>
      {choices.map(option=><option key={option.id} value={option.id} disabled={pairs.some(other=>other.id!==pair.id&&values.get(other.id)===option.id)}>{option.right}</option>)}
     </TasSelect>
    </label>
    {checked&&<small style={note}>{values.get(pair.id)===pair.id?'Пара совпала':'Попробуйте другую пару'}</small>}
   </div>)}
  </div>
  {!readOnly&&<div className="tas-studio-actions">
   <Button variant="primary" disabled={!complete} onClick={()=>setChecked(true)}>Проверить пары</Button>
   <Button disabled={values.size===0} onClick={()=>{setChecked(false);onChange(new Map());}}>Начать заново</Button>
  </div>}
  {checked&&<p role="status" style={paragraph}>{correct?'Все пары совпали.':'Не все пары совпали.'} Это только самопроверка.</p>}
 </section>;
}
