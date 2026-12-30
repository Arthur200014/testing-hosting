import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
type Request=(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;
type Snapshot={snapshotDigest:string;tasks:number;revisions:number;officialVariants:number;skills:number;personalVariants:number;personalVariantPins:number;homeworkTaskPins:number;homeworkAssignmentPins:number;assets:number;assetBytes:number;importReceipts:number;canApply:boolean};
type Plan={schema:string;snapshot:Snapshot;plan:string|null;expiresAt:string};
const schema='tas-practice-purge-all-v1',confirmation='УДАЛИТЬ БАНК ЗАДАЧ',hash=/^[a-f0-9]{64}$/;
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
export function PracticeBankPurgePanel({request,onImported}:{request:Request;onImported:()=>void}){
 const [plan,setPlan]=useState<Plan|null>(null),[phrase,setPhrase]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const active=useRef<AbortController|null>(null);useEffect(()=>()=>active.current?.abort(),[]);
 async function run(apply:boolean){
  if(active.current||apply&&(!plan?.plan||!plan.snapshot.canApply||phrase!==confirmation||Date.parse(plan.expiresAt)<=Date.now()))return;
  const abort=new AbortController();active.current=abort;setBusy(true);setMessage('');
  try{
   if(!apply){setPlan(null);setPhrase('');const v=await request('practice/bank-metadata/purge/plan',{body:{},signal:abort.signal}) as Plan;const s=v?.snapshot;
    if(v?.schema!==schema||!s||!hash.test(s.snapshotDigest)||typeof s.canApply!=='boolean'||![s.tasks,s.revisions,s.officialVariants,s.skills,s.personalVariants,s.personalVariantPins,s.homeworkTaskPins,s.homeworkAssignmentPins,s.assets,s.assetBytes,s.importReceipts].every(count)||s.canApply&&(!v.plan||v.plan.split(':')[2]!==s.snapshotDigest||Date.parse(v.expiresAt)<=Date.now()))throw Error('План удаления не подтверждён.');
    if(!abort.signal.aborted){setPlan(v);setMessage('Проверено. Ничего не удалено.');}
   }else{const p=plan!;const v=await request('practice/bank-metadata/purge/apply',{body:{snapshotDigest:p.snapshot.snapshotDigest,plan:p.plan,confirmation:phrase},signal:abort.signal}) as {schema:string;snapshotDigest:string;deletedTasks:number;deletedVariants:number;deletedSkills:number;deletedImportReceipts:number;remainingTasks:number;preservedPersonalVariants:number;pendingPracticeAssets:number;pendingPracticeAssetBytes:number;storageObjectsDeleted:number};
    if(v?.schema!==schema||v.snapshotDigest!==p.snapshot.snapshotDigest||v.deletedTasks!==p.snapshot.tasks||v.deletedVariants!==p.snapshot.officialVariants||v.deletedSkills!==p.snapshot.skills||v.deletedImportReceipts!==p.snapshot.importReceipts||v.remainingTasks!==0||v.preservedPersonalVariants!==p.snapshot.personalVariants||!count(v.pendingPracticeAssets)||!count(v.pendingPracticeAssetBytes)||v.storageObjectsDeleted!==0)throw Error('Результат удаления не подтверждён.');
    if(!abort.signal.aborted){setPlan(null);setPhrase('');setMessage(`Удалено задач: ${v.deletedTasks}. Вариантов: ${v.deletedVariants}. Навыков: ${v.deletedSkills}. Личные варианты сохранены. Файлы в хранилище пока не удалены: ${v.pendingPracticeAssets}.`);onImported();}
   }
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'Удаление не подтверждено.');}
  finally{if(active.current===abort){active.current=null;if(!abort.signal.aborted)setBusy(false);}}
 }
 return <details><summary style={{cursor:'pointer',paddingBlock:10}}>Удаление старого банка задач</summary><div style={{display:'grid',gap:10,minWidth:0}}>
  <p style={{margin:0,color:'var(--tas-muted)'}}>Удаляются задания, общие варианты, навыки и старые записи импорта во всех предметах. Ученические данные, домашние задания и личные варианты не изменяются. Если они используют задания банка, удаление будет заблокировано.</p>
  <Button type="button" disabled={busy} onClick={()=>void run(false)}>Проверить, что будет удалено</Button>
  {plan&&<div role="status" style={{display:'grid',gap:8}}><p style={{margin:0}}>Задач: {plan.snapshot.tasks} · Общих вариантов: {plan.snapshot.officialVariants} · Навыков: {plan.snapshot.skills}</p><p style={{margin:0}}>Личных связей: {plan.snapshot.personalVariantPins} · Связей с заданиями ДЗ: {plan.snapshot.homeworkTaskPins} · Связей с назначениями ДЗ: {plan.snapshot.homeworkAssignmentPins}</p><p style={{margin:0}}>Файлов в хранилище: {plan.snapshot.assets}. Их удаление пока не входит в эту операцию.</p>
   {plan.snapshot.canApply?<><label>Для подтверждения введите «{confirmation}»<input value={phrase} onChange={e=>setPhrase(e.target.value)} disabled={busy} autoComplete="off" style={{width:'100%',minHeight:44,boxSizing:'border-box'}}/></label><Button type="button" variant="primary" disabled={busy||phrase!==confirmation||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void run(true)}>Безвозвратно удалить банк задач</Button></>:<p>Удаление недоступно: банк пуст или есть защищённые связи.</p>}
  </div>}
  {message&&<p role="status" style={{margin:0,color:'var(--tas-muted)'}}>{message}</p>}
 </div></details>;
}
