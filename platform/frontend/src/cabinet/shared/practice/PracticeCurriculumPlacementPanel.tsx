import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
type Send=(file:File,plan:string|null,signal:AbortSignal,kind:'placements')=>Promise<unknown>;
type Counts={placements:number;variants:number;alreadyCommitted:boolean;placementManifestSha256:string};
type Plan=Counts&{plan:string|null;archiveSha256:string;expiresAt?:string;canApply:boolean;storageWritable:boolean;assetBudget:{existingBytes:number;newUniqueBytes:number;projectedBytes:number;remainingBytes:number;fits:boolean}};
const sha=/^[a-f0-9]{64}$/;
const int=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>=0;
function counts(value:unknown):Counts{const v=value as Counts;if(!v||!int(v.placements)||!int(v.variants)||!(v.placements||v.variants)||typeof v.alreadyCommitted!=='boolean'||typeof v.placementManifestSha256!=='string'||!sha.test(v.placementManifestSha256))throw Error('Состав пакета не подтверждён.');return v;}
function readPlan(value:unknown,digest:string):Plan{
 const p=value as Plan;counts(value);const b=p.assetBudget;
 if(p.archiveSha256!==digest||typeof p.canApply!=='boolean'||typeof p.storageWritable!=='boolean'||!b||![b.existingBytes,b.newUniqueBytes,b.projectedBytes,b.remainingBytes].every(int)||b.existingBytes+b.newUniqueBytes!==b.projectedBytes||typeof b.fits!=='boolean')throw Error('Проверка пакета не подтверждена.');
 if(p.canApply){const t=p.plan?.split(':'),expires=Date.parse(p.expiresAt??'');if(!t||t.length!==4||!/^\d{9,14}$/.test(t[0])||t[1]!==digest||t[2]!==p.placementManifestSha256||!sha.test(t[3])||!Number.isFinite(expires)||expires<=Date.now()||Number(t[0])!==Math.floor(expires/1000))throw Error('Срок проверки истёк. Проверьте пакет повторно.');}
 else if(p.plan!==null)throw Error('Проверка пакета не подтверждена.');
 return p;
}
export function PracticeCurriculumPlacementPanel({send,onImported}:{send:Send;onImported:()=>void}){
 const [file,setFile]=useState<File|null>(null),[plan,setPlan]=useState<Plan|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 async function run(apply:boolean){if(!file||active.current||apply&&(!plan?.canApply||!plan.plan||Date.parse(plan.expiresAt??'')<=Date.now()))return;const a=new AbortController();active.current=a;setBusy(true);setMessage('');if(!apply)setPlan(null);
  try{const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');a.signal.throwIfAborted();if(apply&&hash!==plan!.archiveSha256)throw Error('Файл изменился. Проверьте пакет повторно.');const result=await send(file,apply?plan!.plan:null,a.signal,'placements');a.signal.throwIfAborted();
   if(apply){const r=counts(result);if(r.placementManifestSha256!==plan!.placementManifestSha256||r.placements!==plan!.placements||r.variants!==plan!.variants||plan!.alreadyCommitted&&!r.alreadyCommitted)throw Error('Состав сохранённого пакета изменился.');setPlan(null);setMessage(r.alreadyCommitted?'Этот пакет уже сохранён.':'Задачи и варианты добавлены в программу 2027.');onImported();}
   else{const p=readPlan(result,hash);setPlan(p);setMessage(p.alreadyCommitted?'Этот пакет уже сохранён.':p.canApply?'Пакет проверен. Изменения ещё не внесены.':'Пакет пока нельзя сохранить.');}
  }catch(e){if(!a.signal.aborted)setMessage(e instanceof Error?e.message:'Операция не подтверждена.');}finally{if(active.current===a){active.current=null;if(!a.signal.aborted)setBusy(false);}}}
 return <details><summary>Задачи и варианты ЕГЭ и ОГЭ 2027</summary><p>Добавить проверенные задания из материалов 2027 года, не меняя существующий банк.</p><label>ZIP с материалами<input type="file" accept=".zip,application/zip" disabled={busy} onChange={e=>{const f=e.currentTarget.files?.[0];setFile(f&&f.size>0&&f.size<=8*1024*1024?f:null);setPlan(null);setMessage(f&&f.size>8*1024*1024?'Файл должен быть не больше 8 МБ.':'');}}/></label><Button disabled={!file||busy} onClick={()=>void run(false)}>Проверить программу</Button>{plan&&<div><p>Заданий: {plan.placements} · Вариантов: {plan.variants}</p>{!plan.assetBudget.fits&&<p role="alert">Недостаточно места в хранилище.</p>}{!plan.storageWritable&&!plan.canApply&&<p role="alert">Хранилище недоступно для записи.</p>}<Button disabled={busy||!plan.canApply||!plan.plan||Date.parse(plan.expiresAt??'')<=Date.now()} onClick={()=>void run(true)}>{plan.alreadyCommitted?'Проверить повторное сохранение':'Добавить в программу 2027'}</Button></div>}{message&&<p role="status">{message}</p>}</details>;
}
