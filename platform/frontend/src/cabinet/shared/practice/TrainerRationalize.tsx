import {useState,type CSSProperties} from 'react';
import {Button} from '../Button';
import {PracticeMath} from './math';
import type {RationalInput} from './trainer-engine';

const line:CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:10};
const stack:CSSProperties={display:'grid',gap:12,minWidth:0};
const btn:CSSProperties={minWidth:44,minHeight:44,borderRadius:'var(--tas-radius-control,12px)',border:'1px solid var(--tas-line)',font:'inherit',fontWeight:600,padding:'8px 12px'};
const on=(active:boolean):CSSProperties=>({...btn,background:active?'var(--tas-selected)':'var(--tas-surface-strong,var(--tas-surface))',color:active?'var(--tas-selected-ink,var(--tas-ink))':'var(--tas-ink)'});
const field:CSSProperties={minHeight:44,minWidth:0,width:96,padding:8,borderRadius:'var(--tas-radius-control,12px)',border:'1px solid var(--tas-line)',background:'var(--tas-field,var(--tas-surface))',color:'var(--tas-ink)',font:'inherit',boxSizing:'border-box'};
type Draft={coefficient:1|-1|null;numerator:string;denominator:string;domain:string};
const initial:Draft={coefficient:null,numerator:'',denominator:'',domain:''};
export function TrainerRationalize({spec,change,disabled}:{spec:RationalInput;change:(encoded:string)=>void;disabled:boolean}){
 const [draft,setDraft]=useState<Draft>(initial),fraction=spec.denominator!==null;
 function update(partial:Partial<Draft>){const next={...draft,...partial};setDraft(next);const valid=/^-?\d+$/.test(next.numerator)&&(!fraction||/^-?\d+$/.test(next.denominator));if(next.coefficient!==null&&valid&&next.domain){change(JSON.stringify({coefficient:next.coefficient,numerator:Number(next.numerator),denominator:fraction?Number(next.denominator):null,domain:next.domain}));}else change('')}
 const linear=(value:string,placeholder:string)=>/^-?\d+$/.test(value)?Number(value)<0?'(x+'+Math.abs(Number(value))+')':'(x-'+Number(value)+')':'(x-'+placeholder+')';
 const domains=[{id:'all',label:'Все действительные x'},{id:'positive',label:'x > 0'},{id:'positive-except',label:'x > 0 и знаменатель не равен нулю'}];
 return <fieldset style={{...stack,border:0,padding:0,margin:0}}><legend>Соберите выражение</legend>
 <div style={line}><strong>Коэффициент</strong>{([1,-1] as const).map(v=><Button key={v} style={on(draft.coefficient===v)} aria-pressed={draft.coefficient===v} disabled={disabled} onClick={()=>update({coefficient:v})}>{v===1?'+1':'−1'}</Button>)}</div>
 <label style={line}>Корень числителя <span>x − </span><input style={field} inputMode="numeric" disabled={disabled} aria-label="Корень числителя" maxLength={5} value={draft.numerator} onChange={e=>update({numerator:e.target.value})}/></label>
 {fraction&&<label style={line}>Корень знаменателя <span>x − </span><input style={field} inputMode="numeric" disabled={disabled} aria-label="Корень знаменателя" maxLength={5} value={draft.denominator} onChange={e=>update({denominator:e.target.value})}/></label>}
 <div style={stack}><strong>Область допустимых значений</strong><div style={line}>{domains.map(d=><Button key={d.id} style={on(draft.domain===d.id)} aria-pressed={draft.domain===d.id} disabled={disabled} onClick={()=>update({domain:d.id})}>{d.label}</Button>)}</div></div>
 <div style={{fontSize:'1.15rem',padding:12,borderRadius:12,background:'var(--tas-surface-soft)'}} aria-label="Собранное выражение"><PracticeMath latex={(draft.coefficient===-1?'-':draft.coefficient===1?'':'k\\cdot')+(fraction?'\\frac{'+linear(draft.numerator,'a')+'}{'+linear(draft.denominator,'b')+'}':linear(draft.numerator,'a'))}/></div>
 </fieldset>;
}
