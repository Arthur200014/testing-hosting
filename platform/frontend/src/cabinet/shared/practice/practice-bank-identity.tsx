import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
type Request=(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;
const hash=/^[a-f0-9]{64}$/;
type IdentitySnapshot={schema:string;aliasBankId:string;canonicalBankId:string;rawLabel:string;legacyMemberships:{taskId:string;provider:string;sourceId:string;sourceRef:string;sourceUrl?:string;revision:number;contentDigest:string;exam:string;subject:string;number:number;isLatest:boolean;year?:number}[];sourceCardUrl?:string;latestTasks:number;historicalMemberships:number;canonicalScope:{latestTasks:number;membershipRows:number;verifiedLatestCards:number};legacyReceipts:{provider:string;digest:string}[];aliasRevision:number;active:boolean;registered:boolean;scopeAdmissible:boolean;snapshotDigest:string;legacyEvidenceDigest:string;canonicalScopeDigest:string;sourceEvidenceSha256?:string};
type IdentityPlan={schema:string;requestDigest:string;snapshotDigest:string;plan:string;expiresAt:string};
export function BankIdentityPanel({request,onImported}:{request:Request;onImported:()=>void}){
 const [snapshot,setSnapshot]=useState<IdentitySnapshot|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[proof,setProof]=useState(''),[reviewer,setReviewer]=useState(''),[independent,setIndependent]=useState(''),[plan,setPlan]=useState<{response:IdentityPlan;body:object;action:string}|null>(null);
 const current=useRef<AbortController|null>(null);useEffect(()=>()=>current.current?.abort(),[]);
 const post=(path:string,body:object,signal:AbortSignal)=>request('practice/bank-metadata/identity/'+path,{body,signal});
 const ready=!!snapshot&&!!reviewer.trim()&&!!independent.trim()&&reviewer.trim()!==independent.trim()&&(snapshot.registered?hash.test(snapshot.sourceEvidenceSha256||''):snapshot.scopeAdmissible&&hash.test(proof));
 function clear(){setPlan(null);}
 async function run(step:'inspect'|'plan'|'apply'){
  if(current.current)return;setBusy(true);setMessage('');const abort=new AbortController();current.current=abort;
  try{
   if(step==='inspect'){
    clear();const v=await post('inspect',{},abort.signal) as IdentitySnapshot;
    if(v?.schema!=='tas-bank-identity-snapshot-v1'||v.aliasBankId!=='profimatika'||v.canonicalBankId!=='bank-zadach-profimatika'||v.rawLabel!=='Профиматика'||!hash.test(v.snapshotDigest)||!hash.test(v.legacyEvidenceDigest)||!hash.test(v.canonicalScopeDigest)||!Number.isSafeInteger(v.aliasRevision)||!Array.isArray(v.legacyMemberships)||v.legacyMemberships.length>1||!Array.isArray(v.legacyReceipts)||v.legacyReceipts.length>16||typeof v.registered!=='boolean'||typeof v.active!=='boolean'||typeof v.scopeAdmissible!=='boolean'||!Number.isSafeInteger(v.canonicalScope?.latestTasks)||!Number.isSafeInteger(v.canonicalScope?.verifiedLatestCards)||v.legacyMemberships.some(r=>!r||typeof r.sourceId!=='string'||typeof r.sourceRef!=='string'||!hash.test(r.contentDigest)))throw Error('Реестр не подтверждён.');
    setSnapshot(v);setProof(v.sourceEvidenceSha256||'');
   }else if(step==='plan'&&snapshot&&ready){
    const action=snapshot.registered?'revoke':'register',legacy=snapshot.legacyMemberships[0];
    const body={action,expectedRevision:snapshot.aliasRevision,expectedSnapshotDigest:snapshot.snapshotDigest,observedSourceId:legacy?.sourceId||'',observedSourceRef:legacy?.sourceRef||'',observedSourceUrl:snapshot.sourceCardUrl||'',rawLabel:snapshot.rawLabel,sourceEvidenceSha256:action==='revoke'?snapshot.sourceEvidenceSha256:proof,reviewer:reviewer.trim(),independentReviewer:independent.trim()};
    const v=await post('plan',body,abort.signal) as IdentityPlan;
    const token=v?.plan?.split(':');
    if(v?.schema!=='tas-bank-identity-plan-v1'||v.snapshotDigest!==snapshot.snapshotDigest||!hash.test(v.requestDigest)||token?.length!==4||token[1]!==v.requestDigest||token[2]!==v.snapshotDigest||!hash.test(token[3])||!Number.isFinite(Date.parse(v.expiresAt))||Date.parse(v.expiresAt)<=Date.now())throw Error('План связи банков не подтверждён.');
    setPlan({response:v,body,action});setMessage('План проверен. Реестр не изменён.');
   }else if(step==='apply'&&plan&&snapshot&&Date.parse(plan.response.expiresAt)>Date.now()){
    const v=await post('apply',{request:plan.body,plan:plan.response.plan},abort.signal) as {schema:string;requestDigest:string;revision:number;active:boolean};
    if(v?.schema!=='tas-bank-identity-result-v1'||v.requestDigest!==plan.response.requestDigest||v.revision!==snapshot.aliasRevision+1||v.active!==(plan.action==='register'))throw Error('Связь банков не подтверждена.');
    setSnapshot(null);clear();setMessage(v.active?'Связь зарегистрирована. Старые задания и редакции сохранены.':'Связь отозвана. Старые задания и редакции сохранены.');onImported();
   }
  }catch(e){if(!abort.signal.aborted)setMessage(e instanceof Error?e.message:'Реестр не подтверждён.');}
  finally{if(current.current===abort){current.current=null;if(!abort.signal.aborted)setBusy(false);}}
 }
 return <details><summary style={{cursor:'pointer',paddingBlock:10}}>Реестр источников: Профиматика</summary>
 <div style={{display:'grid',gap:10,minWidth:0}}>
 <Button type="button" disabled={busy} onClick={()=>void run('inspect')}>Проверить связь банков</Button>
 {snapshot&&<><p style={{margin:0}}>{snapshot.aliasBankId} → {snapshot.canonicalBankId}. {snapshot.registered?snapshot.active?'Связь подтверждена':'Связь требует проверки':'Связь не зарегистрирована'}.</p>
 <p style={{margin:0}}>Старая метка: {snapshot.latestTasks} актуальных, {snapshot.historicalMemberships} исторических записей. Основная метка в том же разделе: {snapshot.canonicalScope.latestTasks} заданий, {snapshot.canonicalScope.verifiedLatestCards} с точной ссылкой на карточку.</p>
 {snapshot.legacyMemberships.map(r=><div key={r.taskId} style={{overflowWrap:'anywhere'}}><strong>{r.exam} · {r.subject} · №{r.number}</strong><div>{r.provider} · редакция {r.revision}{r.isLatest?' (актуальная)':' (историческая)'}</div><div>Задание TAS: {r.taskId}</div><div>Идентификатор источника: {r.sourceId}</div><div>Источник: {r.sourceRef}</div>{r.sourceUrl&&<div>Страница: {r.sourceUrl}</div>}<div>Контрольная сумма: {r.contentDigest}</div></div>)}
 {snapshot.sourceCardUrl&&<div style={{overflowWrap:'anywhere'}}>Карточка для сверки: {snapshot.sourceCardUrl}</div>}
 <details><summary>Контрольные суммы сверки</summary><div style={{overflowWrap:'anywhere'}}>Историческая запись: {snapshot.legacyEvidenceDigest}<br/>Основной банк в этом разделе: {snapshot.canonicalScopeDigest}<br/>Снимок реестра: {snapshot.snapshotDigest}</div></details>
 {snapshot.legacyReceipts.map((r,i)=><div key={i} style={{overflowWrap:'anywhere'}}>Подтверждение {r.provider}: {r.digest}</div>)}
 {!snapshot.scopeAdmissible&&!snapshot.registered?<p>Связь заблокирована до подтверждения источника.</p>:<>
 <p style={{margin:0}}>Только после независимой сверки исходной метки. Условия, ответы, решения и старые связи не меняются.</p>
 {!snapshot.registered&&<label>SHA-256 доказательства источника<input value={proof} maxLength={64} disabled={busy} onChange={e=>{setProof(e.target.value.trim());clear();}} style={{width:'100%',minHeight:44,boxSizing:'border-box'}}/></label>}
 <label>Проверил источник<input value={reviewer} maxLength={120} disabled={busy} onChange={e=>{setReviewer(e.target.value);clear();}} style={{width:'100%',minHeight:44,boxSizing:'border-box'}}/></label>
 <label>Независимая сверка<input value={independent} maxLength={120} disabled={busy} onChange={e=>{setIndependent(e.target.value);clear();}} style={{width:'100%',minHeight:44,boxSizing:'border-box'}}/></label>
 <Button type="button" disabled={busy||!ready} onClick={()=>void run('plan')}>{snapshot.registered?'Проверить отзыв связи':'Подготовить регистрацию связи'}</Button>
 {plan&&<Button type="button" variant="primary" disabled={busy||Date.parse(plan.response.expiresAt)<=Date.now()} onClick={()=>void run('apply')}>{plan.action==='register'?'Подтвердить регистрацию':'Подтвердить отзыв'}</Button>}</>}
 </>}
 {message&&<p role="status" style={{margin:0}}>{message}</p>}
 </div></details>;
}
