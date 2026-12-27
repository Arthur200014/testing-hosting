import {useState,type CSSProperties} from 'react';
import {Button} from '../Button';
import type {TrainerQuestion} from './trainer-engine';

const line:CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:8};
const stack:CSSProperties={display:'grid',gap:12,minWidth:0};
const btn:CSSProperties={minWidth:44,minHeight:44,padding:'8px 12px',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',font:'inherit',fontWeight:600};
const selected=(on:boolean):CSSProperties=>({...btn,background:on?'var(--tas-selected)':'var(--tas-surface-strong,var(--tas-surface))',color:on?'var(--tas-selected-ink,var(--tas-ink))':'var(--tas-ink)'});
const quiet:CSSProperties={margin:0,color:'var(--tas-muted)',fontSize:'.93rem',lineHeight:1.55};
export function TrainerIntervals({guide,onReady,disabled}:{guide:NonNullable<TrainerQuestion['intervalGuide']>;onReady:()=>void;disabled:boolean}){
 const [step,setStep]=useState(0),[points,setPoints]=useState<string[]>([]),[signs,setSigns]=useState<Record<string,1|-1>>({}),[poles,setPoles]=useState<string[]>([]),[notice,setNotice]=useState('');
 const exact=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every(v=>b.includes(v));
 const toggle=(x:string,old:string[])=>old.includes(x)?old.filter(v=>v!==x):[...old,x];
 function advance(){
  if(step===0){if(!exact(points,guide.critical.map(p=>p.id))){setNotice('Проверь, при каких x выражение равно нулю или не определено.');return}setStep(1)}
  else if(step===1){if(!exact(poles,guide.critical.filter(p=>p.pole).map(p=>p.id))){setNotice('Выбери только точки, в которых исходное выражение не определено.');return}setStep(2)}
  else if(step===2){if(!guide.intervals.every(i=>signs[i.id]===i.sign)){setNotice('Проверь знак произведения или дроби на каждом интервале.');return}setStep(3);onReady()}
  setNotice('');
 }
 if(disabled)return <div style={stack} aria-label="Разбор метода интервалов"><strong>Критические точки и знаки</strong><p style={quiet}>{guide.critical.map(p=>p.label+(p.pole?' (выколотая)':'')).join('; ')}</p><div style={line}>{guide.intervals.map(i=><span key={i.id} style={{padding:8,borderRadius:10,background:'var(--tas-surface-soft)'}}>{i.label}: <strong>{i.sign===1?'+':'−'}</strong></span>)}</div></div>;
 return <section style={{...stack,padding:12,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)'}} aria-label="Пошаговое решение">
 <div style={line}><strong>Шаг {step===3?4:step+1} из 4</strong></div>
 {step===0?<><strong>Найдите критические точки</strong><p style={quiet}>Отметь все нули множителей и точки, где выражение не определено.</p><div style={line}>{guide.candidates.map(p=><Button key={p.id} style={selected(points.includes(p.id))} aria-pressed={points.includes(p.id)} onClick={()=>{setPoints(old=>toggle(p.id,old));setNotice('')}}>{p.label}</Button>)}</div></>:
 step===1?<><strong>Какие точки выколоты?</strong><p style={quiet}>Точки, где выражение не определено, никогда не входят в ответ.</p><div style={line}>{guide.critical.map(p=><Button key={p.id} style={selected(poles.includes(p.id))} aria-pressed={poles.includes(p.id)} onClick={()=>{setPoles(old=>toggle(p.id,old));setNotice('')}}>{p.label}</Button>)}<Button style={selected(!poles.length)} aria-pressed={!poles.length} onClick={()=>{setPoles([]);setNotice('')}}>Нет выколотых</Button></div></>:
 step===2?<><strong>Расставьте знаки</strong><p style={quiet}>Выбери знак исходного выражения на каждом промежутке.</p><div style={stack}>{guide.intervals.map(i=><div key={i.id} style={{...line,justifyContent:'space-between',padding:8,background:'var(--tas-surface-soft)',borderRadius:10}}><span>{i.label}</span><div style={line}>{([1,-1] as const).map(s=><Button key={s} style={selected(signs[i.id]===s)} aria-label={(s>0?'Плюс':'Минус')+' на '+i.label} aria-pressed={signs[i.id]===s} onClick={()=>{setSigns(old=>({...old,[i.id]:s}));setNotice('')}}>{s>0?'+':'−'}</Button>)}</div></div>)}</div></>:
 <><strong>Выберите решение неравенства</strong><div style={line}>{guide.intervals.map(i=><span key={i.id} style={{padding:6,background:'var(--tas-surface-soft)',borderRadius:8}}>{i.label}: <strong>{i.sign===1?'+':'−'}</strong></span>)}</div><p style={quiet}>Учтите строгий или нестрогий знак и выколотые точки.</p></>}
 {notice&&<p role="status" style={quiet}>{notice}</p>}
 {step<3&&<div style={line}><Button variant="primary" style={btn} disabled={step===0?!points.length:step===2?Object.keys(signs).length!==guide.intervals.length:false} onClick={advance}>Проверить шаг</Button>{step>0&&<Button style={btn} onClick={()=>{setStep(s=>s-1);setNotice('')}}>Назад</Button>}</div>}
 </section>
}
