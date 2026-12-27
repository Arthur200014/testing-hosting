import {useRef,useState,type KeyboardEvent,type CSSProperties} from 'react';
import {Button} from '../Button';
import {PracticeMath} from './math';
import {angle,type TrainerQuestion} from './trainer-engine';

const line:CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:8};
const btn:CSSProperties={minWidth:44,minHeight:44,border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',font:'inherit',fontWeight:600,padding:'8px 12px'};
function mathText(n:number){return angle(n).replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g,'$1/$2').replace(/\\pi/g,'π')}
export function TrainerCircle({question,chosen,toggle,disabled}:{question:TrainerQuestion;chosen:readonly string[];toggle:(id:string)=>void;disabled:boolean}){
 const domain=question.circle!,minTurn=Math.floor((domain.left-2)/12),maxTurn=Math.floor((domain.right+2)/12);
 const [turn,setTurn]=useState(Math.floor(domain.left/12));
 const refs=useRef<Array<HTMLButtonElement|null>>([]);
 const choices=new Map(question.choices?.map(c=>[c.id,c])??[]);
 const choose=(n:number)=>toggle(String(n));
 const selectStyle=(selected:boolean):CSSProperties=>({background:selected?'var(--tas-selected)':'var(--tas-surface-strong,var(--tas-surface))',color:selected?'var(--tas-selected-ink,var(--tas-ink))':'var(--tas-ink)'});
 const visible=(j:number)=>choices.has(String(12*turn+j));
 function arrow(e:KeyboardEvent<HTMLButtonElement>,i:number){const step=['ArrowLeft','ArrowDown'].includes(e.key)?-1:['ArrowRight','ArrowUp'].includes(e.key)?1:0;if(!step)return;e.preventDefault();for(let j=1;j<=12;j++){const next=(i+step*j+12*2)%12;if(visible(next)){refs.current[next]?.focus();break;}}}
 return <fieldset style={{border:0,padding:0,margin:0,minWidth:0,display:'grid',gap:12}}><legend>Тригонометрическая окружность</legend>
 <p style={{margin:0,color:'var(--tas-muted)',fontSize:'.93rem'}}>Выберите корни на окружности. Переключайте обороты, чтобы отметить углы вне диапазона от 0 до 2π. На клавиатуре — стрелки и пробел.</p>
 <div style={{...line,justifyContent:'center'}}><Button style={btn} aria-label="Предыдущий оборот" disabled={turn<=minTurn} onClick={()=>setTurn(t=>t-1)}>←</Button><strong aria-live="polite"><PracticeMath latex={angle(12*turn)+'\\leq x<'+angle(12*(turn+1))}/></strong><Button style={btn} aria-label="Следующий оборот" disabled={turn>=maxTurn} onClick={()=>setTurn(t=>t+1)}>→</Button></div>
 <div style={{position:'relative',width:'min(100%,340px)',aspectRatio:'1',margin:'0 auto'}} data-training-circle={turn}>
 <svg viewBox="0 0 100 100" aria-hidden="true" style={{width:'100%',height:'100%',position:'absolute',inset:0}}><circle cx="50" cy="50" r="36" stroke="var(--tas-ink)" strokeWidth=".6" fill="var(--tas-surface-soft)" fillOpacity=".42"/><path d="M8 50 H92 M50 92 V8" stroke="var(--tas-muted)" strokeWidth=".45"/><path d="M92 50 l-3 -1.5 m3 1.5 l-3 1.5 M50 8 l-1.5 3 m1.5 -3 l1.5 3" stroke="var(--tas-muted)" strokeWidth=".45"/><circle cx="50" cy="50" r="1" fill="var(--tas-muted)"/></svg>
 {Array.from({length:12},(_,i)=>i).map(i=>{const n=12*turn+i,id=String(n),on=chosen.includes(id),avail=visible(i),theta=i*Math.PI/6;return <Button key={i} ref={node=>{refs.current[i]=node}} variant="secondary" style={{...btn,...selectStyle(on),borderRadius:'50%',position:'absolute',left:(50+36*Math.cos(theta))+'%',top:(50-36*Math.sin(theta))+'%',transform:'translate(-50%,-50%)',width:44,height:44,padding:0,fontSize:'.79rem',opacity:avail?1:.36}} aria-label={'Угол '+mathText(n)} aria-pressed={on} disabled={disabled||!avail} onKeyDown={e=>arrow(e,i)} onClick={()=>choose(n)}>{mathText(i)}</Button>})}
 </div>
 <div style={line}><strong>Выбранные корни:</strong>{chosen.filter(id=>id!=='empty').sort((a,b)=>Number(a)-Number(b)).map(id=><Button key={id} style={{...btn,...selectStyle(true)}} disabled={disabled} onClick={()=>toggle(id)} aria-label={'Убрать угол '+mathText(Number(id))}><PracticeMath latex={angle(Number(id))}/> ×</Button>)}{chosen.includes('empty')&&<span>Корней нет</span>}{!chosen.length&&<span style={{color:'var(--tas-muted)'}}>Пока не выбраны</span>}</div>
 <div style={line}><Button style={{...btn,...selectStyle(chosen.includes('empty'))}} disabled={disabled} aria-pressed={chosen.includes('empty')} onClick={()=>toggle('empty')}>Корней нет</Button></div>
 </fieldset>
}
