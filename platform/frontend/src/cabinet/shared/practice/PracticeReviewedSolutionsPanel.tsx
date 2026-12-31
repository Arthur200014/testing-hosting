import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
type Requester=(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;
type Entry={taskId:string;provider:string;sourceId:string;expectedRevision:number;expectedDigest:string;expectedAnswer:object;expectedSolutions:unknown[];replacementSolutions:unknown[];sourceManifestSha256:string;reviewReason:string};
type Input={schema:string;entries:Entry[]};
type Change={taskId:string;oldRevision:number;newRevision:number;oldDigest:string;newDigest:string;newSolutionDigest:string};
type Result={schema:string;requestDigest:string;snapshotDigest:string;alreadyCommitted:boolean;changes:Change[];plan?:string;expiresAt?:string};
const schema='tas-reviewed-task-solutions-v1',digest=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const maxBody=1024*1024,maxPlan=maxBody-2048;
function validInput(x:unknown):x is Input{
 const v=x as Input;
 return !!v&&v.schema===schema&&Array.isArray(v.entries)&&v.entries.length>=1&&v.entries.length<=100&&v.entries.every(e=>!!e&&typeof e.taskId==='string'&&uuid.test(e.taskId)&&e.provider==='fipi-official'&&typeof e.sourceId==='string'&&e.sourceId.startsWith('fipi:')&&Number.isSafeInteger(e.expectedRevision)&&e.expectedRevision>0&&digest.test(e.expectedDigest)&&digest.test(e.sourceManifestSha256)&&!!e.expectedAnswer&&typeof e.expectedAnswer==='object'&&Array.isArray(e.expectedSolutions)&&Array.isArray(e.replacementSolutions)&&e.expectedSolutions.length===1&&e.replacementSolutions.length===1&&typeof e.reviewReason==='string'&&!!e.reviewReason.trim())&&new Set(v.entries.map(e=>e.taskId.toLowerCase())).size===v.entries.length;
}
function checkedResult(x:unknown,input:Input):Result{
 const v=x as Result,ids=new Map(input.entries.map(e=>[e.taskId.toLowerCase(),e]));
 if(!v||v.schema!==schema||!digest.test(v.requestDigest)||!digest.test(v.snapshotDigest)||typeof v.alreadyCommitted!=='boolean'||!Array.isArray(v.changes)||v.changes.length!==(v.alreadyCommitted?0:input.entries.length)||new Set(v.changes.map(c=>c?.taskId?.toLowerCase())).size!==v.changes.length||v.changes.some(c=>{const e=c&&typeof c.taskId==='string'?ids.get(c.taskId.toLowerCase()):null;return !e||c.oldRevision!==e.expectedRevision||c.newRevision!==e.expectedRevision+1||c.oldDigest!==e.expectedDigest||!digest.test(c.newDigest)||c.newDigest===c.oldDigest||!digest.test(c.newSolutionDigest);}))throw Error('Состав обновлений не подтверждён сервером.');
 return v;
}
const currentPlan=(v:Result|null)=>!!v?.plan&&!!v.expiresAt&&Number.isFinite(Date.parse(v.expiresAt))&&Date.parse(v.expiresAt)>Date.now();
export function PracticeReviewedSolutionsPanel({request,onImported}:{request:Requester;onImported:()=>void}){
 const [input,setInput]=useState<Input|null>(null),[file,setFile]=useState(''),[plan,setPlan]=useState<Result|null>(null),[busy,setBusy]=useState<'file'|'plan'|'apply'|null>(null),[message,setMessage]=useState('');
 const active=useRef<AbortController|null>(null),version=useRef(0);
 useEffect(()=>()=>{active.current?.abort();version.current++},[]);
 async function select(f:File|null){
  if(active.current)return;
  const n=++version.current;setInput(null);setPlan(null);setFile('');setMessage('');
  if(!f||!f.size||f.size>maxPlan){setBusy(null);if(f)setMessage('Размер JSON превышает 1022 КБ.');return;}
  setBusy('file');try{const v:unknown=JSON.parse(await f.text());if(n!==version.current)return;if(!validInput(v))throw Error('Нужен проверенный пакет решений: от 1 до 100 заданий.');setInput(v);setFile(f.name);}catch(e){if(n===version.current)setMessage(e instanceof Error?e.message:'Не удалось прочитать файл.');}finally{if(n===version.current)setBusy(null);}
 }
 async function run(apply:boolean){
  if(!input||active.current||apply&&!currentPlan(plan))return;
  const a=new AbortController();active.current=a;setBusy(apply?'apply':'plan');setMessage('');if(!apply)setPlan(null);
  try{
   const body=apply?{request:input,plan:plan!.plan}:input;
   if(new TextEncoder().encode(JSON.stringify(body)).length>(apply?maxBody:maxPlan))throw Error('Размер пакета превышает лимит.');
   const v=checkedResult(await request('practice/bank-metadata/reviewed-solutions/'+(apply?'apply':'plan'),{body,signal:a.signal}),input);if(a.signal.aborted)return;
   if(apply&&(v.requestDigest!==plan!.requestDigest||v.snapshotDigest!==plan!.snapshotDigest||!v.alreadyCommitted&&JSON.stringify(v.changes)!==JSON.stringify(plan!.changes)))throw Error('Ответ не соответствует подтверждённому плану.');
   if(v.alreadyCommitted){setPlan(null);setMessage(`Проверено: все ${input.entries.length} решений уже обновлены, повторных записей нет.`);onImported();return;}
   if(!apply){const parts=v.plan?.split(':');if(!parts||parts.length!==4||!/^\d{9,14}$/.test(parts[0])||parts[1]!==v.requestDigest||parts[2]!==v.snapshotDigest||!digest.test(parts[3])||!currentPlan(v))throw Error('План не подтверждён сервером.');setPlan(v);setMessage('Исходные редакции, ответы и решения совпали. Изменений пока нет.');}
   else{setPlan(null);setMessage(`Обновлено: ${v.changes.length} решений. Условия, ответы, банки и прежние версии сохранены.`);onImported();}
  }catch(e){if(!a.signal.aborted)setMessage(e instanceof Error?e.message:'Операция не подтверждена.');}finally{if(active.current===a){active.current=null;if(!a.signal.aborted)setBusy(null);}}
 }
 return <details><summary>Проверенные решения ФИПИ</summary><div style={{display:'grid',gap:10,marginTop:10}}>
  <p style={{margin:0,color:'var(--tas-muted)'}}>Только текст и формулы решений. ЕГЭ профиль, №7 и №13.</p>
  <label style={{display:'grid',gap:6}}>Пакет решений<input type="file" accept=".json,application/json" disabled={busy!==null} onChange={e=>void select(e.currentTarget.files?.[0]??null)}/></label>
  {input&&<p style={{margin:0}}>{file} · {input.entries.length} задач</p>}
  <div style={{display:'flex',gap:10,flexWrap:'wrap'}}><Button type="button" disabled={!input||busy!==null} pending={busy==='plan'} pendingLabel="Проверяем…" onClick={()=>void run(false)}>Проверить</Button>{plan&&<Button type="button" variant="primary" disabled={busy!==null||!currentPlan(plan)} pending={busy==='apply'} pendingLabel="Сохраняем…" onClick={()=>void run(true)}>Обновить {plan.changes.length}</Button>}</div>
  {message&&<p role="status" style={{margin:0}}>{message}</p>}
 </div></details>;
}
