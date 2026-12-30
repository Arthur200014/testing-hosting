import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
type Request=(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;
type Snapshot={snapshotDigest:string;tasks:number;revisions:number;officialVariants:number;skills:number;personalVariants:number;personalTeacherVariantsLinked:number;personalStudentVariantsLinked:number;personalVariantPins:number;homeworkTaskPins:number;homeworkAssignmentPins:number;assets:number;assetBytes:number;importReceipts:number;includePersonalVariants:boolean;canApply:boolean};
type Plan={schema:string;snapshot:Snapshot;plan:string|null;expiresAt:string};
const schema='tas-practice-purge-all-v2',hash=/^[a-f0-9]{64}$/;
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
export function PracticeBankPurgePanel({request,onImported}:{request:Request;onImported:()=>void}){
 const [plan,setPlan]=useState<Plan|null>(null),[phrase,setPhrase]=useState(''),[includePersonal,setIncludePersonal]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const confirmation=includePersonal?'УДАЛИТЬ БАНК И СВЯЗАННЫЕ ЛИЧНЫЕ ВАРИАНТЫ':'УДАЛИТЬ БАНК ЗАДАЧ';
 const active=useRef<AbortController|null>(null);useEffect(()=>()=>active.current?.abort(),[]);
 async function run(apply:boolean){
  if(active.current||apply&&(!plan?.plan||!plan.snapshot.canApply||phrase!==confirmation||Date.parse(plan.expiresAt)<=Date.now()))return;
  const abort=new AbortController();active.current=abort;setBusy(true);setMessage('');
  try{
   if(!apply){setPlan(null);setPhrase('');const v=await request('practice/bank-metadata/purge/plan',{body:{includePersonalVariants:includePersonal},signal:abort.signal}) as Plan;const s=v?.snapshot;
    if(v?.schema!==schema||!s||!hash.test(s.snapshotDigest)||typeof s.canApply!=='boolean'||s.includePersonalVariants!==includePersonal||![s.tasks,s.revisions,s.officialVariants,s.skills,s.personalVariants,s.personalTeacherVariantsLinked,s.personalStudentVariantsLinked,s.personalVariantPins,s.homeworkTaskPins,s.homeworkAssignmentPins,s.assets,s.assetBytes,s.importReceipts].every(count)||s.canApply&&(!v.plan||v.plan.split(':')[2]!==s.snapshotDigest||Date.parse(v.expiresAt)<=Date.now()))throw Error('План удаления не подтверждён.');
    if(!abort.signal.aborted){setPlan(v);setMessage('Проверено. Ничего не удалено.');}
   }else{const p=plan!;const v=await request('practice/bank-metadata/purge/apply',{body:{snapshotDigest:p.snapshot.snapshotDigest,plan:p.plan,confirmation:phrase,includePersonalVariants:p.snapshot.includePersonalVariants},signal:abort.signal}) as {schema:string;snapshotDigest:string;deletedTasks:number;deletedVariants:number;deletedPersonalVariants:number;deletedPersonalTeacherVariants:number;deletedPersonalStudentVariants:number;deletedSkills:number;deletedImportReceipts:number;remainingTasks:number;preservedPersonalVariants:number;pendingPracticeAssets:number;pendingPracticeAssetBytes:number;storageObjectsDeleted:number};
    if(v?.schema!==schema||v.snapshotDigest!==p.snapshot.snapshotDigest||v.deletedTasks!==p.snapshot.tasks||v.deletedVariants!==p.snapshot.officialVariants||v.deletedPersonalTeacherVariants!==(includePersonal?p.snapshot.personalTeacherVariantsLinked:0)||v.deletedPersonalStudentVariants!==(includePersonal?p.snapshot.personalStudentVariantsLinked:0)||v.deletedPersonalVariants!==v.deletedPersonalTeacherVariants+v.deletedPersonalStudentVariants||v.deletedSkills!==p.snapshot.skills||v.deletedImportReceipts!==p.snapshot.importReceipts||v.remainingTasks!==0||v.preservedPersonalVariants!==p.snapshot.personalVariants-v.deletedPersonalVariants||!count(v.pendingPracticeAssets)||!count(v.pendingPracticeAssetBytes)||v.storageObjectsDeleted!==0)throw Error('Результат удаления не подтверждён.');
    if(!abort.signal.aborted){setPlan(null);setPhrase('');setMessage(`Удалено задач: ${v.deletedTasks}. Вариантов: ${v.deletedVariants}. Навыков: ${v.deletedSkills}. Связанных личных вариантов удалено: ${v.deletedPersonalVariants}; сохранено: ${v.preservedPersonalVariants}. Файлы в хранилище пока не удалены: ${v.pendingPracticeAssets}.`);onImported();}
   }
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'Удаление не подтверждено.');}
  finally{if(active.current===abort){active.current=null;if(!abort.signal.aborted)setBusy(false);}}
 }
 return <details><summary style={{cursor:'pointer',paddingBlock:10}}>Удаление старого банка задач</summary><div style={{display:'grid',gap:10,minWidth:0}}>
  <p style={{margin:0,color:'var(--tas-muted)'}}>Удаляются задания, общие варианты, навыки и старые записи импорта во всех предметах. Домашние задания и другие данные не изменяются. Связи с ДЗ блокируют удаление. Личные варианты можно удалить только отдельно выбранной опцией.</p>
  <label><input type="checkbox" checked={includePersonal} disabled={busy} onChange={e=>{setIncludePersonal(e.target.checked);setPlan(null);setPhrase('');setMessage('');}}/> Удалить также личные варианты, использующие старый банк (несвязанные останутся)</label>
  <Button type="button" disabled={busy} onClick={()=>void run(false)}>Проверить, что будет удалено</Button>
  {plan&&<div role="status" style={{display:'grid',gap:8}}><p style={{margin:0}}>Задач: {plan.snapshot.tasks} · Общих вариантов: {plan.snapshot.officialVariants} · Навыков: {plan.snapshot.skills}</p><p style={{margin:0}}>Связанных личных вариантов: учитель {plan.snapshot.personalTeacherVariantsLinked}, ученики {plan.snapshot.personalStudentVariantsLinked} ({plan.snapshot.personalVariantPins} заданий) · Связей с заданиями ДЗ: {plan.snapshot.homeworkTaskPins} · Связей с назначениями ДЗ: {plan.snapshot.homeworkAssignmentPins}</p><p style={{margin:0}}>Личных вариантов сохранится: {plan.snapshot.personalVariants-(includePersonal?plan.snapshot.personalTeacherVariantsLinked+plan.snapshot.personalStudentVariantsLinked:0)}</p><p style={{margin:0}}>Файлов в хранилище: {plan.snapshot.assets}. Их удаление пока не входит в эту операцию.</p>
   {plan.snapshot.canApply?<><label>Для подтверждения введите «{confirmation}»<input value={phrase} onChange={e=>setPhrase(e.target.value)} disabled={busy} autoComplete="off" style={{width:'100%',minHeight:44,boxSizing:'border-box'}}/></label><Button type="button" variant="primary" disabled={busy||phrase!==confirmation||Date.parse(plan.expiresAt)<=Date.now()} onClick={()=>void run(true)}>Безвозвратно удалить банк задач</Button></>:<p>Удаление недоступно: банк пуст или есть защищённые связи.</p>}
  </div>}
  {message&&<p role="status" style={{margin:0,color:'var(--tas-muted)'}}>{message}</p>}
 <PracticeOrphanPanel request={request}/>
 </div></details>;
}

type OrphanPlan={schema:string;snapshot:{digest:string;totalCount:number;totalBytes:number;batchCount:number;batchBytes:number};storageConfigured:boolean;plan:string|null;expiresAt:string};
const orphanConfirmation='УДАЛИТЬ НЕИСПОЛЬЗУЕМЫЕ ФАЙЛЫ БАНКА';
function PracticeOrphanPanel({request}:{request:Request}){
 const [p,setP]=useState<OrphanPlan|null>(null),[phrase,setPhrase]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const ref=useRef<AbortController|null>(null);useEffect(()=>()=>ref.current?.abort(),[]);
 async function run(apply:boolean){
  if(ref.current||apply&&(!p?.plan||phrase!==orphanConfirmation||Date.parse(p.expiresAt)<=Date.now()))return;
  const abort=new AbortController();ref.current=abort;setBusy(true);setMessage('');
  try{
   if(!apply){setP(null);setPhrase('');const v=await request('practice/bank-metadata/purge-assets/plan',{body:{},signal:abort.signal}) as OrphanPlan;const s=v?.snapshot;
    if(v?.schema!=='tas-practice-purge-orphans-v1'||!s||!hash.test(s.digest)||![s.totalCount,s.totalBytes,s.batchCount,s.batchBytes].every(count)||s.batchCount>s.totalCount||s.batchBytes>s.totalBytes||v.plan&&v.plan.split(':')[2]!==s.digest)throw Error('План очистки не подтверждён.');
    if(!abort.signal.aborted)setP(v);
   }else{const old=p!;const v=await request('practice/bank-metadata/purge-assets/apply',{body:{snapshotDigest:old.snapshot.digest,plan:old.plan,confirmation:phrase},signal:abort.signal}) as {schema:string;snapshotDigest:string;deletedAssets:number;deletedBytes:number;remainingAssets:number;remainingBytes:number;failure:string|null};
    if(v?.schema!=='tas-practice-purge-orphans-v1'||v.snapshotDigest!==old.snapshot.digest||![v.deletedAssets,v.deletedBytes,v.remainingAssets,v.remainingBytes].every(count)||v.deletedAssets+v.remainingAssets!==old.snapshot.totalCount||v.deletedBytes+v.remainingBytes!==old.snapshot.totalBytes)throw Error('Результат очистки не подтверждён.');
    if(!abort.signal.aborted){setP(null);setPhrase('');setMessage(`Удалено файлов: ${v.deletedAssets}; осталось: ${v.remainingAssets}.${v.failure?' Остановлено: '+v.failure+'.':''}`);}
   }
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'Очистка не подтверждена.');}
  finally{if(ref.current===abort){ref.current=null;if(!abort.signal.aborted)setBusy(false);}}
 }
 return <div style={{display:'grid',gap:8}}><strong>Файлы старого банка без связей</strong>
  <Button disabled={busy} onClick={()=>void run(false)}>Проверить неиспользуемые файлы</Button>
  {p&&<><p>Осталось без связей: {p.snapshot.totalCount}, {p.snapshot.totalBytes.toLocaleString('ru-RU')} байт. В этой партии: {p.snapshot.batchCount}.</p>
   {p.plan&&<><label>Введите «{orphanConfirmation}»<input value={phrase} onChange={e=>setPhrase(e.target.value)} disabled={busy} autoComplete="off" style={{width:'100%'}}/></label><Button variant="danger" disabled={busy||phrase!==orphanConfirmation||Date.parse(p.expiresAt)<=Date.now()} onClick={()=>void run(true)}>Удалить проверенную партию файлов</Button></>}
   {!p.storageConfigured&&<p>Запись в хранилище недоступна.</p>}</>}
  {message&&<p role="status">{message}</p>}
 </div>;
}
