import {useEffect,useMemo,useState} from 'react';
import type {Bank,Catalog,PracticeApi,Topic} from './practice-api';
import {bankIdLimit,validPracticeBankId} from './practice-transport';

/** One compact filter. No explicit choices means the entire accessible bank. */
export function BankChoices({banks,bankIds,onChange,disabled=false}:{banks:Bank[];bankIds:readonly string[];onChange:(ids:string[])=>void;disabled?:boolean}){
 const selected=new Set(bankIds),all=!bankIds.length;
 const change=(id:string)=>onChange(selected.has(id)?bankIds.filter(x=>x!==id):[...bankIds,id].sort());
 return <fieldset role="group" aria-label="Банки задач" disabled={disabled} style={{display:'grid',gap:4,minWidth:0,border:0,padding:0,margin:0}}>
  <legend style={{fontSize:'.875rem',color:'var(--tas-muted)',padding:0}}>Банки задач</legend>
  <button type="button" aria-pressed={all} onClick={()=>onChange([])} style={{width:'100%',minHeight:44,textAlign:'left',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-control,12px)',background:all?'var(--tas-selected)':'var(--tas-field)',color:'var(--tas-ink)',padding:'6px 10px',display:'flex',justifyContent:'space-between',gap:6,alignItems:'center'}}>Все банки <small style={{color:'var(--tas-muted)'}}>{all?'✓':`Сбросить · ${bankIds.length}`}</small></button>
  <div style={{maxHeight:'min(176px,26dvh)',overflowY:'auto',overscrollBehavior:'contain',scrollbarWidth:'thin',minWidth:0,borderBottom:'1px solid var(--tas-line)'}}>
   {banks.filter(b=>validPracticeBankId(b.id)).map(b=><label key={b.id} style={{display:'flex',alignItems:'center',gap:9,minHeight:44,margin:0,padding:'3px 4px',overflowWrap:'anywhere',fontSize:'.9rem'}}><input type="checkbox" checked={selected.has(b.id)} disabled={!selected.has(b.id)&&selected.size>=bankIdLimit} onChange={()=>change(b.id)} style={{width:20,minWidth:20,height:20,minHeight:0,flex:'0 0 20px',margin:0,padding:0,accentColor:'var(--tas-accent)'}}/><span>{b.title}</span></label>)}
  </div>
  {selected.size>=bankIdLimit&&<small role="status">Можно выбрать до {bankIdLimit} банков или все сразу.</small>}
 </fieldset>;
}
const topicKey=(t:Topic)=>JSON.stringify([t.exam,t.subject,t.number,t.topic,t.subtopic]);
/** Keep taxonomy labels/draft choices, but use unique union counts from the server. */
export function useBankTopics(api:PracticeApi,catalog:Catalog|null,bankIds:readonly string[]){
 const key=JSON.stringify(bankIds),[result,setResult]=useState<{key:string;topics?:Topic[]}|null>(null);
 useEffect(()=>{if(!bankIds.length||!catalog)return;const ac=new AbortController();void api.catalog(ac.signal,bankIds).then(c=>{if(!ac.signal.aborted)setResult({key,topics:c.topics});}).catch(()=>{if(!ac.signal.aborted)setResult({key});});return()=>ac.abort()},[api,catalog,key]);
 const filtered=bankIds.length&&result?.key===key?result.topics:undefined;
 const topics=useMemo(()=>{const base=catalog?.topics??[];if(!filtered)return base;const counts=new Map(filtered.map(t=>[topicKey(t),t.count]));return base.map(t=>({...t,count:counts.get(topicKey(t))??0}));},[catalog,filtered]);
 return {topics,pending:!!bankIds.length&&result?.key!==key,error:!!bankIds.length&&result?.key===key&&!filtered};
}
