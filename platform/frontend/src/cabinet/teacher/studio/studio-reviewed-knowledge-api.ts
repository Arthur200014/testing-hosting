import type {BankAssessment,TeacherBankItem} from '../../shared/studio/bank-assessment';
export const knowledgeLabel='Учебная модель освоения по подтверждённым самостоятельным ответам; не оценка ЕГЭ/ОГЭ';
const modelRevision='tas-reviewed-exact-bank-bkt-1',calibration='fixed_untrained_prototype' as const;
const reason='teacher_confirmed_unaided' as const,nextReason='lowest_reviewed_skill_mastery_then_existing_skill_order' as const;
export type KnowledgeSkill={id:string;title:string;digest:string;position:number};
export type KnowledgeReviewReceipt={assignmentId:string;itemId:string;taskId:string;taskRevision:number;skillId:string;skillDigest:string;skillPosition:number;reviewOperationId:string;reviewedAt:string;committedSequence:number;confirmedUnaided:true;correct:boolean;reason:typeof reason;label:typeof knowledgeLabel};
export type KnowledgeReviewItem={itemId:string;position:number;taskId:string;taskRevision:number;answerKind:'exact'|'manual';status:'reviewed'|'not_eligible'|'task_already_reviewed'|'skill_unavailable'|'awaiting_review';skills:KnowledgeSkill[]|null;receipt:KnowledgeReviewReceipt|null};
export type KnowledgeReview={assignmentId:string;status:'submitted';items:KnowledgeReviewItem[];label:typeof knowledgeLabel;requiresExplicitUnaidedConfirmation:true};
export type ReviewInput={operationId:string;skillId:string;skillDigest:string;skillPosition:number;confirmedUnaided:true};
export type Mastery={skillId:string;skillTitle:string;skillDigest:string;probability:number;independentAttempts:number};
export type KnowledgeNext={status:'recommended'|'no_reviewed_evidence'|'no_eligible_existing_task'|'bounded_shortlist_unavailable';modelRevision:typeof modelRevision;parameters?:{initial:number;learn:number;guess:number;slip:number};calibration:typeof calibration;label:typeof knowledgeLabel;reviewedEvidence:number;excludedStaleEvidence:number;mastery:Mastery[];recommendation:null|{taskId:string;taskRevision:number;skillId:string;skillDigest:string;mastery:number;reason:typeof nextReason}};
type Request=<T>(path:string,options?:{method?:'GET'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const guid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const probability=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const plain=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=1000;
const bad=()=>Error('Сервер не подтвердил учебную модель или квитанцию.');
export const skillKey=(s:KnowledgeSkill)=>s.id+':'+s.digest+':'+s.position;
const matchesBank=(x:Record<string,unknown>,b:TeacherBankItem)=>x.itemId===b.itemId&&x.taskId===b.taskId&&x.taskRevision===b.taskRevision;
const reviewable=(b:TeacherBankItem)=>b.answerKind==='exact'&&typeof b.result?.correct==='boolean'&&typeof b.result.text==='string'&&!!b.result.text.trim();
function receipt(raw:unknown,assessment:BankAssessment<TeacherBankItem>,item:TeacherBankItem,expected?:ReviewInput):KnowledgeReviewReceipt{
 const o=obj(raw);if(!exact(o,['assignmentId','itemId','taskId','taskRevision','skillId','skillDigest','skillPosition','reviewOperationId','reviewedAt','committedSequence','confirmedUnaided','correct','reason','label'])||o.assignmentId!==assessment.assignmentId||!matchesBank(o,item)||!reviewable(item)||o.correct!==item.result?.correct||!guid(o.skillId)||!digest(o.skillDigest)||!int(o.skillPosition,1,500)||!guid(o.reviewOperationId)||typeof o.reviewedAt!=='string'||!Number.isFinite(Date.parse(o.reviewedAt))||Date.parse(o.reviewedAt)<Date.parse(assessment.submittedAt!)||!int(o.committedSequence,1,10000)||o.confirmedUnaided!==true||o.reason!==reason||o.label!==knowledgeLabel)throw bad();
 if(expected&&(o.skillId!==expected.skillId||o.skillDigest!==expected.skillDigest||o.skillPosition!==expected.skillPosition||o.reviewOperationId!==expected.operationId))throw bad();return o as unknown as KnowledgeReviewReceipt;
}
export function readKnowledgeReview(raw:unknown,assessment:BankAssessment<TeacherBankItem>):KnowledgeReview{
 const o=obj(raw);if(assessment.status!=='submitted'||!guid(assessment.assignmentId)||!exact(o,['assignmentId','status','items','label','requiresExplicitUnaidedConfirmation'])||o.assignmentId!==assessment.assignmentId||o.status!=='submitted'||o.label!==knowledgeLabel||o.requiresExplicitUnaidedConfirmation!==true||!Array.isArray(o.items)||o.items.length!==assessment.items.length)throw bad();
 const items=o.items.map((row,i)=>{const a=obj(row),b=assessment.items[i]!;if(!exact(a,['itemId','position','taskId','taskRevision','answerKind','status','skills','receipt'])||!matchesBank(a,b)||a.position!==b.position||a.answerKind!==b.answerKind||!['reviewed','not_eligible','task_already_reviewed','skill_unavailable','awaiting_review'].includes(String(a.status)))throw bad();
  const skills=a.skills===null?null:Array.isArray(a.skills)&&a.skills.length<=32?a.skills.map(v=>{const s=obj(v);if(!exact(s,['id','title','digest','position'])||!guid(s.id)||!plain(s.title)||!digest(s.digest)||!int(s.position,1,500))throw bad();return s as unknown as KnowledgeSkill;}):(()=>{throw bad();})();
  if(skills&&new Set(skills.map(skillKey)).size!==skills.length)throw bad();
  if(a.status==='awaiting_review'&&(!reviewable(b)||!skills?.length)||a.status!=='awaiting_review'&&skills?.length||a.status==='task_already_reviewed'&&!reviewable(b)||a.status==='skill_unavailable'&&!reviewable(b))throw bad();
  const checked=a.status==='reviewed'?receipt(a.receipt,assessment,b):null;if(a.status!=='reviewed'&&a.receipt!==null)throw bad();
  return {...a,skills,receipt:checked} as unknown as KnowledgeReviewItem;
 });return {...o,items} as unknown as KnowledgeReview;
}
export function readKnowledgeNext(raw:unknown):KnowledgeNext{
 const o=obj(raw),{status,reviewedEvidence,excludedStaleEvidence}=o;const hasParams=Object.hasOwn(o,'parameters');
 if(!exact(o,['status','modelRevision','calibration','label','reviewedEvidence','excludedStaleEvidence','mastery','recommendation',...(hasParams?['parameters']:[])])||!['recommended','no_reviewed_evidence','no_eligible_existing_task','bounded_shortlist_unavailable'].includes(String(status))||o.modelRevision!==modelRevision||o.calibration!==calibration||o.label!==knowledgeLabel||!int(reviewedEvidence,0,128)||!int(excludedStaleEvidence,0,128)||reviewedEvidence+excludedStaleEvidence>128||!Array.isArray(o.mastery)||o.mastery.length>32)throw bad();
 const mastery=o.mastery.map(raw=>{const m=obj(raw);if(!exact(m,['skillId','skillTitle','skillDigest','probability','independentAttempts'])||!guid(m.skillId)||!plain(m.skillTitle)||!digest(m.skillDigest)||!probability(m.probability)||!int(m.independentAttempts,1,128))throw bad();return m as unknown as Mastery;});
 if(new Set(mastery.map(m=>m.skillId+':'+m.skillDigest)).size!==mastery.length||mastery.reduce((n,m)=>n+m.independentAttempts,0)!==reviewedEvidence)throw bad();
 if(!reviewedEvidence){if(status!=='no_reviewed_evidence'||hasParams||o.recommendation!==null||mastery.length)throw bad();}
 else {const p=obj(o.parameters);if(status==='no_reviewed_evidence'||!hasParams||!exact(p,['initial','learn','guess','slip'])||p.initial!==.2||p.learn!==.1||p.guess!==.2||p.slip!==.1||!mastery.length)throw bad();}
 if(status==='recommended'){const r=obj(o.recommendation);if(!exact(r,['taskId','taskRevision','skillId','skillDigest','mastery','reason'])||!guid(r.taskId)||!int(r.taskRevision,1,2147483647)||r.reason!==nextReason||!mastery.some(m=>m.skillId===r.skillId&&m.skillDigest===r.skillDigest&&m.probability===r.mastery))throw bad();}else if(o.recommendation!==null)throw bad();
 return {...o,mastery} as unknown as KnowledgeNext;
}
export function createReviewedKnowledgeApi(request:Request){
 const path=(id:string)=>{if(!guid(id))throw bad();return 'studio/assignments/'+id+'/knowledge-review';};
 return {
  async read(assessment:BankAssessment<TeacherBankItem>,signal:AbortSignal){return readKnowledgeReview(await request(path(assessment.assignmentId),{signal}),assessment);},
  async review(assessment:BankAssessment<TeacherBankItem>,item:KnowledgeReviewItem,input:ReviewInput,signal:AbortSignal){
   const bank=assessment.items.find(b=>b.itemId===item.itemId),key=obj(input);if(assessment.status!=='submitted'||!bank||!matchesBank(item as unknown as Record<string,unknown>,bank)||!reviewable(bank)||item.status!=='awaiting_review'||!exact(key,['operationId','skillId','skillDigest','skillPosition','confirmedUnaided'])||!guid(input.operationId)||input.confirmedUnaided!==true||!item.skills?.some(s=>s.id===input.skillId&&s.digest===input.skillDigest&&s.position===input.skillPosition))throw bad();
   return receipt(await request(path(assessment.assignmentId)+'/'+item.itemId,{method:'PUT',body:input,signal}),assessment,bank,input);
  },
  async next(id:string,signal:AbortSignal){return readKnowledgeNext(await request(path(id)+'/next',{signal}));}
 };
}
