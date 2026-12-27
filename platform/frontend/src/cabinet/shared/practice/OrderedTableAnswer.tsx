import {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {Button} from '../Button';
import {orderedTableCellLimit,validateOrderedTable,type OrderedTableRows,type OrderedTableSpec} from './practice-ordered-table';

const scroller:CSSProperties={minWidth:0,maxWidth:'100%',maxHeight:360,overflow:'auto',overscrollBehavior:'contain',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',background:'var(--tas-surface)'};
const table:CSSProperties={borderCollapse:'separate',borderSpacing:0,width:'100%',tableLayout:'fixed',fontVariantNumeric:'tabular-nums',textAlign:'left',color:'var(--tas-ink)'};
const heading:CSSProperties={padding:'9px 8px',position:'sticky',top:0,zIndex:1,background:'var(--tas-surface-strong,var(--tas-surface))',borderBottom:'1px solid var(--tas-line)',fontWeight:600,whiteSpace:'nowrap',fontSize:'0.92rem',lineHeight:1.35,color:'var(--tas-ink)'};
const rowNumber:CSSProperties={padding:'8px',textAlign:'center',color:'var(--tas-ink)',fontWeight:600,fontSize:'0.92rem',verticalAlign:'middle',width:32};
const cell:CSSProperties={padding:'4px 5px',borderBottom:'1px solid var(--tas-line)',verticalAlign:'middle'};
const field:CSSProperties={minHeight:44,width:'100%',minWidth:84,maxWidth:'100%',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',background:'var(--tas-field,var(--tas-surface))',color:'var(--tas-ink)',padding:'9px 8px',font:'inherit',fontSize:'1rem',boxSizing:'border-box',outlineOffset:2};
const quiet:CSSProperties={margin:0,color:'var(--tas-muted)',lineHeight:1.55,fontSize:'0.92rem'};
const action:CSSProperties={minHeight:44,minWidth:44,borderRadius:'var(--tas-radius-control,12px)',font:'inherit'};
function Heading({columns,remove=false}:{columns:number;remove?:boolean}){
 return <thead><tr><th scope="col" style={{...heading,width:36,textAlign:'center'}}>№</th>{Array.from({length:columns},(_,c)=><th key={c} scope="col" style={heading}>Столбец {c+1}</th>)}{remove&&<th scope="col" style={{...heading,width:44}}><span aria-hidden="true"> </span><span style={{position:'absolute',width:1,height:1,overflow:'hidden',clipPath:'inset(50%)'}}>Действия</span></th>}</tr></thead>;
}
/** Shared answer editor for both cabinets. It receives only the public table spec. */
export function OrderedTableAnswer({spec,rows,onChange,disabled}:{spec:OrderedTableSpec;rows:OrderedTableRows;onChange:(rows:OrderedTableRows)=>void;disabled:boolean}){
 const hint=useId(),inputs=useRef(new Map<string,HTMLInputElement>()),frame=useRef(0),tableRegion=useRef<HTMLDivElement>(null);
 const [overflow,setOverflow]=useState(false);
 useEffect(()=>{const el=tableRegion.current;if(!el)return;const measure=()=>setOverflow(el.scrollWidth>el.clientWidth+1);measure();const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();},[spec.columns]);
 useEffect(()=>()=>cancelAnimationFrame(frame.current),[]);
 const variable=spec.requiredRows===undefined&&spec.maxRows>1,validation=validateOrderedTable(spec,rows);
 const focus=(r:number,c=0)=>{cancelAnimationFrame(frame.current);frame.current=requestAnimationFrame(()=>inputs.current.get(r+'/'+c)?.focus());};
 function edit(r:number,c:number,value:string){onChange(rows.map((item,i)=>i===r?item.map((old,j)=>j===c?value:old):item));}
 function add(){if(disabled||!variable||rows.length>=spec.maxRows)return;onChange([...rows,Array<string>(spec.columns).fill('')]);focus(rows.length);}
 function remove(r:number){if(disabled||!variable||rows.length<=1)return;onChange(rows.filter((_,i)=>i!==r));focus(Math.min(r,rows.length-2));}
 return <fieldset aria-describedby={hint} style={{border:0,padding:0,margin:0,minWidth:0,display:'grid',gap:10}} data-practice-ordered-table="">
  <legend style={{fontWeight:600}}>Ваш ответ</legend>
  <p id={hint} style={quiet}>{variable?'Заполните строки по порядку, без пустых ячеек.':`Заполните все строки таблицы (${spec.requiredRows??1}).`}</p>
  <div ref={tableRegion} role="region" aria-label="Таблица ответа" tabIndex={0} style={{...scroller,maxWidth:`min(100%, ${36+spec.columns*220+(variable?54:0)}px)`}}>
   <table style={{...table,minWidth:36+spec.columns*104+(variable?54:0)}}><Heading columns={spec.columns} remove={variable}/><tbody>
    {rows.map((values,r)=><tr key={r}><th scope="row" style={rowNumber}>{r+1}</th>{values.map((value,c)=><td key={c} style={cell}><input
     ref={node=>{const key=r+'/'+c;if(node)inputs.current.set(key,node);else inputs.current.delete(key);}}
     aria-label={`Строка ${r+1}, столбец ${c+1}`} type="text" autoComplete="off" spellCheck={false} autoCapitalize="off"
     value={value} maxLength={orderedTableCellLimit} disabled={disabled} onChange={e=>edit(r,c,e.target.value)} style={field}
    /></td>)}{variable&&<td style={cell}><Button type="button" variant="secondary" aria-label={`Удалить строку ${r+1}`} title={`Удалить строку ${r+1}`} style={action} disabled={disabled||rows.length===1} onClick={()=>remove(r)}>×</Button></td>}</tr>)}
   </tbody></table>
  </div>
  {overflow&&<p style={quiet}>Прокрутите таблицу вправо, чтобы увидеть остальные столбцы.</p>}
  {variable&&<div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}><Button type="button" variant="secondary" style={action} disabled={disabled||rows.length>=spec.maxRows} onClick={add}>＋ Строка</Button><span style={quiet}>{rows.length} из {spec.maxRows}</span></div>}
  {validation.issue==='cell'&&<p role="alert" style={quiet}>В ячейке недопустимый символ или слишком длинное значение.</p>}
  {validation.issue==='total'&&<p role="alert" style={quiet}>Суммарная длина ответов не должна превышать 8000 символов.</p>}
 </fieldset>;
}
/** Only rendered in the explicitly opened answer/solution section. */
export function OrderedTableReveal({spec,tables}:{spec:OrderedTableSpec;tables:OrderedTableRows[]}){
 return <div style={{display:'grid',gap:12,minWidth:0}}>{tables.map((rows,i)=><div key={i} style={{minWidth:0}}>
  {tables.length>1&&<p style={{...quiet,marginBottom:6}}>Вариант {i+1}</p>}
  <div role="region" tabIndex={0} aria-label={tables.length>1?`Допустимый ответ ${i+1}`:'Таблица ответа'} style={{...scroller,maxWidth:`min(100%, ${36+spec.columns*220}px)`}}><table style={{...table,minWidth:36+spec.columns*104}}>
   <Heading columns={spec.columns}/><tbody>{rows.map((values,r)=><tr key={r}><th scope="row" style={rowNumber}>{r+1}</th>{values.map((value,c)=><td key={c} style={{...cell,padding:'10px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxWidth:180}}>{value}</td>)}</tr>)}</tbody>
  </table></div>
 </div>)}</div>;
}
