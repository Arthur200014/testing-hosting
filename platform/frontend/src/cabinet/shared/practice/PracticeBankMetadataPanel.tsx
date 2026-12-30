import {PracticeBankPurgePanel} from './PracticeBankPurgePanel';
import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
import {BankIdentityPanel} from './practice-bank-identity';
import {MathEgeRegistryPanel} from './practice-mathege-registration';
declare const __TAS_TEACHER_BUILD__:boolean;

type Send=(file:File,plan:string|null,signal:AbortSignal,kind:'metadata')=>Promise<unknown>;
type Receipt={taskId:string;oldRevision:number;newRevision:number;oldDigest:string;newDigest:string;removedUnknown:boolean;evidence?:{type:string;attribution?:unknown;privateContentReviewed?:boolean;currentSource?:unknown;historicalImportOriginVerified?:boolean}[];added:{title:string;bankId:string}[]};
type Result={archiveSha256:string;manifestSha256:string;result:{manifestDigest:string;alreadyCommitted:boolean;changes:Receipt[]};plan?:string;expiresAt?:string};
const hash=/^[a-f0-9]{64}$/;
const attribution=(c:Receipt)=>c.evidence?.length===1&&c.evidence[0]?.type==='exact-pdf-source-attribution-v1'&&!!c.evidence[0].attribution&&c.evidence[0].privateContentReviewed===false;
const currentSource=(c:Receipt)=>(typeof __TAS_TEACHER_BUILD__==='undefined'||__TAS_TEACHER_BUILD__)&&c.evidence?.length===1&&c.evidence[0]?.type==='reviewed-current-source-membership-v1'&&!!c.evidence[0].currentSource&&c.evidence[0].privateContentReviewed===false&&c.evidence[0].historicalImportOriginVerified===false;
function parse(value:unknown):Result{
 const v=value as Result;
 if(!v||!hash.test(v.archiveSha256)||!hash.test(v.manifestSha256)||v.result?.manifestDigest!==v.manifestSha256||
    typeof v.result.alreadyCommitted!=='boolean'||!Array.isArray(v.result.changes)||v.result.changes.length>100||
    v.result.changes.length>25&&!v.result.changes.every(c=>c?.removedUnknown&&c.added?.length===1&&attribution(c))||
    v.result.changes.some(c=>!c||typeof c.taskId!=='string'||!Number.isSafeInteger(c.oldRevision)||c.oldRevision<1||
      c.newRevision!==c.oldRevision+1||!hash.test(c.oldDigest)||!hash.test(c.newDigest)||typeof c.removedUnknown!=='boolean'||
      c.evidence?.some(e=>e?.type==='exact-pdf-source-attribution-v1')&&!attribution(c)||
      (typeof __TAS_TEACHER_BUILD__==='undefined'||__TAS_TEACHER_BUILD__)&&c.evidence?.some(e=>e?.type==='reviewed-current-source-membership-v1')&&(!currentSource(c)||!c.removedUnknown||c.added?.length!==1)||
      !Array.isArray(c.added)||c.added.length>16||c.added.some(b=>!b||typeof b.title!=='string'||typeof b.bankId!=='string')))
    throw Error('Сервер не подтвердил точный план исправления.');
 return v;
}
async function sha(bytes:ArrayBuffer){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');}
function PlanRows({changes}:{changes:Receipt[]}){return <ul style={{display:'grid',gap:6,paddingInlineStart:20,maxHeight:240,overflow:'auto'}}>
 {changes.map(c=><li key={c.taskId}>{c.taskId.slice(0,8)} · {c.oldRevision} → {c.newRevision}: {c.added.map(b=>b.title).join(', ')||'банк подтверждён'}{c.removedUnknown?' · снята отметка «не установлен»':''}</li>)}</ul>;}
export function PracticeBankMetadataPanel({send,onImported,identityRequest}:{send:Send;onImported:()=>void;identityRequest?:(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>}){
 const [opened,setOpened]=useState(false),[file,setFile]=useState<File|null>(null),[plan,setPlan]=useState<Result|null>(null),[busy,setBusy]=useState<'plan'|'apply'|null>(null),[message,setMessage]=useState('');
 const current=useRef<AbortController|null>(null);
 useEffect(()=>()=>current.current?.abort(),[]);
 async function run(apply:boolean){
  if(!file||current.current||apply&&(!plan?.plan||!plan.expiresAt||Date.parse(plan.expiresAt)<=Date.now()))return;
  const abort=new AbortController();current.current=abort;setBusy(apply?'apply':'plan');setMessage('');if(!apply)setPlan(null);
  try{
   const actual=await sha(await file.arrayBuffer());if(abort.signal.aborted)return;
   const v=parse(await send(file,apply?plan!.plan!:null,abort.signal,'metadata'));if(abort.signal.aborted)return;
   if(v.archiveSha256!==actual)throw Error('Полученная версия ZIP не совпадает с выбранным файлом.');
   if(!apply){
    const token=v.plan?.split(':'),bound=await sha(new TextEncoder().encode('tas-bank-metadata-plan-v1:'+actual).buffer);
    if(!token||token.length!==4||!/^\d{9,14}$/.test(token[0])||token[1]!==bound||token[2]!==v.manifestSha256||!hash.test(token[3])||
      typeof v.expiresAt!=='string'||!Number.isFinite(Date.parse(v.expiresAt))||Date.parse(v.expiresAt)<=Date.now())throw Error('План не подтверждён.');
    if(abort.signal.aborted)return;
    setPlan(v);setMessage(v.result.alreadyCommitted?'Пакет уже был применён.':'Проверка завершена. Ничего не изменено.');
   }else{
    if(v.manifestSha256!==plan!.manifestSha256||!v.result.alreadyCommitted&&JSON.stringify(v.result.changes)!==JSON.stringify(plan!.result.changes))
     throw Error('Состав изменений не совпадает с подтверждённым.');
    setPlan(null);setMessage(v.result.alreadyCommitted?'Пакет уже был применён.':(typeof __TAS_TEACHER_BUILD__==='undefined'||__TAS_TEACHER_BUILD__)&&plan!.result.changes.every(currentSource)?'Текущий банк подтверждён. Исходный импорт, ответы и решения не проверялись.':plan!.result.changes.every(attribution)?'Источники банков уточнены. Ответы и решения не проверялись и не изменены.':'Банки исправлены. Старые варианты, ответы и решения сохранены.');onImported();
   }
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'Операция не подтверждена.');}
  finally{if(current.current===abort){current.current=null;if(!abort.signal.aborted)setBusy(null);}}
 }
 return <details onToggle={e=>setOpened(e.currentTarget.open)} style={{border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel,20px)',padding:14,background:'var(--tas-surface)'}}>
 <summary style={{cursor:'pointer',fontWeight:600}}>Исправление банков задач</summary>
 {opened&&<div style={{display:'grid',gap:12,marginTop:12}}>
 {(typeof __TAS_TEACHER_BUILD__==='undefined'||__TAS_TEACHER_BUILD__)&&identityRequest&&<><BankIdentityPanel request={identityRequest} onImported={onImported}/><MathEgeRegistryPanel request={identityRequest} onImported={onImported}/><PracticeBankPurgePanel request={identityRequest} onImported={onImported}/></>}
 <p style={{margin:0,color:'var(--tas-muted)'}}>ZIP проверенных источников, до 8 МБ. До 100 заданий при проверке только источника, до 25 при полной сверке. Условия, ответы, решения и старые варианты не меняются.</p>
 <label style={{display:'grid',gap:6}}>Пакет подтверждённых источников<input type="file" accept=".zip,application/zip" disabled={busy!==null} onChange={e=>{
  const selected=e.currentTarget.files?.[0]??null;setPlan(null);setFile(selected&&selected.size>0&&selected.size<=8*1024*1024?selected:null);
  setMessage(selected&&selected.size>8*1024*1024?'Размер ZIP превышен.':'');
 }}/></label>
 <div style={{display:'flex',flexWrap:'wrap',gap:10}}><Button type="button" disabled={!file||busy!==null} pending={busy==='plan'} pendingLabel="Проверяем…" onClick={()=>void run(false)}>Проверить источники</Button>
 {plan&&!plan.result.alreadyCommitted&&<Button type="button" variant="primary" pending={busy==='apply'} pendingLabel="Сохраняем…" disabled={busy!==null||!plan.expiresAt||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void run(true)}>Применить проверенное исправление</Button>}</div>
 {plan&&<div role="status"><p>Будет создано новых редакций: {plan.result.changes.length}</p>{plan.result.changes.length>0&&plan.result.changes.every(attribution)&&<p>Проверен только источник. Ответы и решения не проверялись и не изменятся.</p>}{(typeof __TAS_TEACHER_BUILD__==='undefined'||__TAS_TEACHER_BUILD__)&&plan.result.changes.length>0&&plan.result.changes.every(currentSource)&&<p>Подтверждена текущая принадлежность к банку. Исходное происхождение импорта, ответы и решения не проверялись.</p>}<PlanRows changes={plan.result.changes}/></div>}
 {message&&<p role="status" style={{margin:0,color:'var(--tas-muted)'}}>{message}</p>}
 </div>}</details>;
}
