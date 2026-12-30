import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
type Requester=(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;
type Taxonomy={exam:string;subject:string;number:number;topic:string;subtopic:string};
type Mapping={from:Taxonomy;to:Taxonomy};
type Assessment={method:string;level:string;scores?:{steps:number;method:number;branching:number;skills:number}|null;sourceDifficulty?:string|null;sourceEvidenceSha256?:string|null;reviewReason:string;reviewer:string};
type Entry={taskId:string;expectedRevision:number;expectedDigest:string;provider:string;sourceId:string;expectedDifficulty?:string|null;assessment?:Assessment|null;mappings?:Mapping[]|null};
type Input={schema:string;entries:Entry[]};
type Change={taskId:string;oldRevision:number;newRevision:number;oldDigest:string;newDigest:string;oldDifficulty:string|null;newDifficulty:string|null;oldPrimary:Taxonomy;newPrimary:Taxonomy;mappings:Mapping[];assessment:Assessment|null};
type Result={schema:string;requestDigest:string;snapshotDigest:string;alreadyCommitted:boolean;changes:Change[];plan?:string;expiresAt?:string};
const schema='tas-reviewed-task-classification-v1',hash=/^[0-9a-f]{64}$/,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const levels=['Лёгкий','Средний','Сложный'];
const maxBody=512*1024,maxPlanBody=maxBody-2048;
const sameTax=(a:Taxonomy|undefined,b:Taxonomy|undefined)=>!!a&&!!b&&a.exam===b.exam&&a.subject===b.subject&&a.number===b.number&&a.topic===b.topic&&a.subtopic===b.subtopic;
function sameAssessment(a:Assessment|null|undefined,b:Assessment|null|undefined){if(!a||!b)return !a&&!b;const x=a.scores,y=b.scores;return a.method===b.method&&a.level===b.level&&(a.sourceDifficulty??null)===(b.sourceDifficulty??null)&&(a.sourceEvidenceSha256??null)===(b.sourceEvidenceSha256??null)&&a.reviewReason===b.reviewReason&&a.reviewer===b.reviewer&&(!x||!y?!x&&!y:x.steps===y.steps&&x.method===y.method&&x.branching===y.branching&&x.skills===y.skills);}
function validChanges(c:Change,e:Entry){const mappings=e.mappings??[];return !!c.oldPrimary&&!!c.newPrimary&&Array.isArray(c.mappings)&&c.mappings.length===mappings.length&&c.mappings.every((m,i)=>sameTax(m.from,mappings[i]?.from)&&sameTax(m.to,mappings[i]?.to))&&sameAssessment(c.assessment,e.assessment)&&c.oldPrimary.exam===c.newPrimary.exam&&c.oldPrimary.subject===c.newPrimary.subject&&c.oldPrimary.number===c.newPrimary.number&&sameTax(c.newPrimary,mappings.find(m=>sameTax(m.from,c.oldPrimary))?.to??c.oldPrimary);}

function validInput(value:unknown):value is Input{const v=value as Input;return !!v&&v.schema===schema&&Array.isArray(v.entries)&&v.entries.length>=1&&v.entries.length<=100&&v.entries.every(e=>!!e&&uuid.test(e.taskId)&&Number.isSafeInteger(e.expectedRevision)&&e.expectedRevision>0&&hash.test(e.expectedDigest)&&typeof e.provider==='string'&&typeof e.sourceId==='string'&&(!e.assessment||levels.includes(e.assessment.level)))&&new Set(v.entries.map(e=>e.taskId.toLowerCase())).size===v.entries.length;}
function parseResult(value:unknown,input:Input):Result{
 const v=value as Result;
 const byId=new Map(input.entries.map(e=>[e.taskId.toLowerCase(),e]));
 if(!v||v.schema!==schema||!hash.test(v.requestDigest)||!hash.test(v.snapshotDigest)||typeof v.alreadyCommitted!=='boolean'||!Array.isArray(v.changes)||
  (v.alreadyCommitted?v.changes.length!==0:v.changes.length!==input.entries.length)||new Set(v.changes.map(c=>c?.taskId?.toLowerCase())).size!==v.changes.length||v.changes.some(c=>{const e=c&&typeof c.taskId==='string'?byId.get(c.taskId.toLowerCase()):null;return !e||c.oldRevision!==e.expectedRevision||c.newRevision!==e.expectedRevision+1||c.oldDigest!==e.expectedDigest||!hash.test(c.newDigest)||c.oldDifficulty!==(e.expectedDifficulty??null)||c.newDifficulty!==(e.assessment?.level??e.expectedDifficulty??null)||!validChanges(c,e);}))throw Error('Сервер не подтвердил точный состав изменений.');
 return v;
}
function PlanRows({changes}:{changes:Change[]}){return <ul style={{display:'grid',gap:8,paddingInlineStart:20,maxHeight:240,overflow:'auto'}}>{changes.map(c=><li key={c.taskId}><strong>№ {c.newPrimary.number}</strong> · {c.newPrimary.topic}{c.newPrimary.subtopic?' / '+c.newPrimary.subtopic:''}<br/><span>{c.oldDifficulty||'Без уровня'} → {c.newDifficulty||'Без уровня'} · редакция {c.oldRevision} → {c.newRevision}</span>{c.mappings.length>0&&<div>{c.mappings.map((m,i)=><div key={i}>{m.from.topic} / {m.from.subtopic} → {m.to.topic} / {m.to.subtopic}</div>)}</div>}</li>)}</ul>}
export function PracticeReviewedClassificationPanel({request,onImported}:{request:Requester;onImported:()=>void}){
 const [input,setInput]=useState<Input|null>(null),[filename,setFilename]=useState(''),[plan,setPlan]=useState<Result|null>(null),[busy,setBusy]=useState<'file'|'plan'|'apply'|null>(null),[message,setMessage]=useState('');
 const active=useRef<AbortController|null>(null),fileVersion=useRef(0);
 useEffect(()=>()=>{active.current?.abort();fileVersion.current++},[]);
 async function select(file:File|null){
  const version=++fileVersion.current;setInput(null);setPlan(null);setMessage('');setFilename('');
  if(!file)return;
  if(!file.size||file.size>maxPlanBody){setMessage('Выберите JSON до 510 КБ.');return;}
  setBusy('file');try{const v:unknown=JSON.parse(await file.text());if(version!==fileVersion.current)return;if(!validInput(v))throw Error('Ожидается пакет проверенных меток: от 1 до 100 заданий.');setInput(v);setFilename(file.name);}catch(e){if(version===fileVersion.current)setMessage(e instanceof Error?e.message:'Не удалось прочитать файл.');}finally{if(version===fileVersion.current)setBusy(null);}
 }
 async function run(apply:boolean){
  if(!input||active.current||apply&&(!plan?.plan||!plan.expiresAt||Date.parse(plan.expiresAt)<=Date.now()))return;
  const controller=new AbortController();active.current=controller;setBusy(apply?'apply':'plan');setMessage('');if(!apply)setPlan(null);
  try{const body=apply?{request:input,plan:plan!.plan}:input;if(new TextEncoder().encode(JSON.stringify(body)).length>(apply?maxBody:maxPlanBody))throw Error('Размер пакета превышает лимит.');const result=parseResult(await request('practice/bank-metadata/classification/'+(apply?'apply':'plan'),{body,signal:controller.signal}),input);if(controller.signal.aborted)return;
   if(result.alreadyCommitted){setPlan(null);setMessage('Пакет уже применён. Повторных редакций не создано.');onImported();return;}
   if(!apply){const parts=result.plan?.split(':');if(!parts||parts.length!==4||!/^\d{9,14}$/.test(parts[0])||parts[1]!==result.requestDigest||parts[2]!==result.snapshotDigest||!hash.test(parts[3])||!result.expiresAt||!Number.isFinite(Date.parse(result.expiresAt))||Date.parse(result.expiresAt)<=Date.now())throw Error('План не подтверждён.');setPlan(result);setMessage('Проверено. Ничего ещё не изменено.');}
   else{if(result.requestDigest!==plan!.requestDigest||result.snapshotDigest!==plan!.snapshotDigest||JSON.stringify(result.changes)!==JSON.stringify(plan!.changes))throw Error('Ответ не соответствует подтверждённому плану.');setPlan(null);setMessage(`Метки обновлены у ${result.changes.length} заданий. Условия, решения, ответы и старые варианты сохранены.`);onImported();}
  }catch(e){if(!controller.signal.aborted)setMessage(e instanceof Error?e.message:'Операция не подтверждена.');}finally{if(active.current===controller){active.current=null;if(!controller.signal.aborted)setBusy(null);}}
 }
 return <details style={{border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,20px)',padding:14,background:'var(--tas-surface)',color:'var(--tas-ink)'}}>
 <summary style={{cursor:'pointer',fontWeight:600}}>Сложность и прототипы заданий</summary><div style={{display:'grid',gap:12,marginTop:12}}>
 <p style={{margin:0,color:'var(--tas-muted)'}}>Загрузите проверенный JSON с метками сложности и едиными темами. До 100 заданий за операцию. Сначала проверка, затем сохранение; исходное содержимое и принадлежность к банкам не изменяются.</p>
 <label style={{display:'grid',gap:6}}>Пакет проверенных меток<input type="file" accept=".json,application/json" disabled={busy!==null} onChange={e=>void select(e.currentTarget.files?.[0]??null)}/></label>
 {input&&<p style={{margin:0}}>{filename} · {input.entries.length} заданий</p>}
 <div style={{display:'flex',flexWrap:'wrap',gap:10}}><Button type="button" disabled={!input||busy!==null} pending={busy==='plan'} pendingLabel="Проверяем…" onClick={()=>void run(false)}>Проверить метки</Button>{plan&&<Button type="button" variant="primary" disabled={busy!==null||!plan.expiresAt||Date.parse(plan.expiresAt)<=Date.now()} pending={busy==='apply'} pendingLabel="Сохраняем…" onClick={()=>void run(true)}>Применить метки</Button>}</div>
 {plan&&<div><strong>Будет обновлено: {plan.changes.length}</strong><PlanRows changes={plan.changes}/></div>}
 {message&&<p role="status" style={{margin:0,color:'var(--tas-muted)'}}>{message}</p>}
 </div></details>;
}
