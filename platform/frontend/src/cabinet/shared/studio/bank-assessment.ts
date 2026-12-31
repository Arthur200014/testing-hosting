/** Native formative sidecar: strict role-bound wire projection, not a local scorer. */
export const bankAssessmentLabel='Учебная проверка, не официальный балл экзамена';
export type BankPin={taskId:string;revision:number};
export type BankAnswerKind='exact'|'manual';
export type BankResult={text:string|null;correct:boolean|null;kind:BankAnswerKind;accepted:string[]};
export type BankItem={itemId:string;position:number;prompt:string;answerKind:BankAnswerKind;result:BankResult|null};
export type TeacherBankItem=BankItem&{taskId:string;taskRevision:number;statementSha256:string};
export type BankAssessment<T extends BankItem=BankItem>={assignmentId:string;status:'assigned'|'submitted'|'cancelled';submittedAt:string|null;scoreLabel:typeof bankAssessmentLabel;items:T[];canCancel?:boolean;cancelledAt?:string;cancelReason?:BankCancelReason};
export type BankCancelReason='assignment_withdrawn'|'class_changed'|'duplicate'|'other';
export type BankCancellation={operationId:string;reason:BankCancelReason};
export const bankCancelLabels:Record<BankCancelReason,string>={assignment_withdrawn:'Назначение отозвано',class_changed:'Изменился класс',duplicate:'Дублирующая проверка',other:'Другая причина'};
export type BankSubmit={operationId:string;answers:{itemId:string;answer:string|null}[]};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const guid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const int=(x:unknown,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=max;
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const cancelReason=(v:unknown):v is BankCancelReason=>v==='assignment_withdrawn'||v==='class_changed'||v==='duplicate'||v==='other';
const kind=(v:unknown):v is BankAnswerKind=>v==='exact'||v==='manual';
const bad=()=>Error('Несовместимый ответ проверки из банка.');
export const bankStatus=(e:unknown)=>obj(e).status;
export const bankCode=(e:unknown)=>obj(e).code;
function result(raw:unknown,answerKind:BankAnswerKind):BankResult|null{
 if(raw===null)return null;
 const r=obj(raw),{text,correct,kind:k}=r;
 if(!exact(r,['text','correct','kind','expectedAnswer','solutions'])||k!==answerKind||(text!==null&&(typeof text!=='string'||text.length>8000))||(correct!==null&&typeof correct!=='boolean')||(k==='manual'||!text?.trim())&&correct!==null)throw bad();
 // Display only plain accepted scalar strings. Never interpret solution HTML,
 // asset refs, URLs, source IDs, grading rubrics, or arbitrary JSON in UI.
 const a=obj(r.expectedAnswer);const accepted=k==='exact'&&a.kind==='exact'&&Array.isArray(a.accepted)&&a.accepted.length<=100&&a.accepted.every(v=>typeof v==='string'&&v.length<=1000)?a.accepted as string[]:[];
 return {text:text as string|null,correct:correct as boolean|null,kind:k as BankAnswerKind,accepted};
}
export function readBankAssessment(raw:unknown,id:string,role:'teacher'):BankAssessment<TeacherBankItem>;
export function readBankAssessment(raw:unknown,id:string,role:'student'):BankAssessment;
export function readBankAssessment(raw:unknown,id:string,role:'teacher'|'student'):BankAssessment{
 const o=obj(raw),{assignmentId,status,submittedAt,scoreLabel,items}=o;
 const keys=['assignmentId','status','submittedAt','scoreLabel','items'],hasCancel=role==='teacher'&&Object.hasOwn(o,'canCancel');
 if(status==='cancelled'){
  const terminal=[...keys,'cancelledAt',...(role==='teacher'?['canCancel','operationId','reason','cancelledByMembershipId']:[])];
  if(!guid(id)||!exact(o,terminal)||assignmentId!==id||scoreLabel!==bankAssessmentLabel||submittedAt!==null||typeof o.cancelledAt!=='string'||!Number.isFinite(Date.parse(o.cancelledAt))||!Array.isArray(items)||items.length!==0||role==='teacher'&&(o.canCancel!==false||!guid(o.operationId)||!guid(o.cancelledByMembershipId)||!cancelReason(o.reason)))throw bad();
  return {assignmentId,status,submittedAt:null,scoreLabel,items:[],cancelledAt:o.cancelledAt,...(role==='teacher'?{canCancel:false,cancelReason:o.reason as BankCancelReason}:{})};
 }
 if(hasCancel)keys.push('canCancel');
 if(!guid(id)||!exact(o,keys)||hasCancel&&(typeof o.canCancel!=='boolean'||status==='submitted'&&o.canCancel!==false)||assignmentId!==id||scoreLabel!==bankAssessmentLabel||(status!=='assigned'&&status!=='submitted')||(status==='assigned'?submittedAt!==null:typeof submittedAt!=='string'||!Number.isFinite(Date.parse(submittedAt)))||!Array.isArray(items)||items.length<1||items.length>10)throw bad();
 const seen=new Set<string>(),tasks=new Set<string>();
 const parsed=items.map((raw,i)=>{const a=obj(raw),{itemId,position,prompt,answerKind}=a;
  const keys=['itemId','position','prompt','answerKind','result'];if(role==='teacher')keys.push('taskId','taskRevision','statementSha256');
  if(!exact(a,keys)||!guid(itemId)||seen.has(itemId)||position!==i+1||typeof prompt!=='string'||!prompt.trim()||prompt.length>8000||!kind(answerKind)||(status==='assigned'&&a.result!==null))throw bad();
  seen.add(itemId);const item:BankItem={itemId,position,prompt,answerKind,result:result(a.result,answerKind)};
  if(role==='student')return item;
  if(!guid(a.taskId)||tasks.has(a.taskId)||!int(a.taskRevision,2147483647)||!digest(a.statementSha256))throw bad();tasks.add(a.taskId);
  return {...item,taskId:a.taskId,taskRevision:a.taskRevision,statementSha256:a.statementSha256};
 });
 return {assignmentId,status,submittedAt:submittedAt as string|null,scoreLabel,items:parsed,...(hasCancel?{canCancel:o.canCancel as boolean}:{})};
}
export function readBankCancellation(raw:unknown,id:string,input:BankCancellation){const o=obj(raw),view=readBankAssessment(raw,id,'teacher');if(view.status!=='cancelled'||!guid(input.operationId)||!cancelReason(input.reason)||o.operationId!==input.operationId||o.reason!==input.reason)throw bad();return view;}
export async function cancelBankAssessment(request:(path:string,options:{method:'POST';body:BankCancellation;signal:AbortSignal})=>Promise<unknown>,id:string,input:BankCancellation,signal:AbortSignal){if(!guid(id)||!exact(obj(input),['operationId','reason'])||!guid(input.operationId)||!cancelReason(input.reason))throw bad();return readBankCancellation(await request('studio/assignments/'+id+'/bank-assessment/cancel',{method:'POST',body:input,signal}),id,input);}
export function validBankPins(pins:readonly BankPin[]){return pins.length>0&&pins.length<=10&&pins.every(p=>guid(p.taskId)&&int(p.revision,2147483647))&&new Set(pins.map(p=>p.taskId)).size===pins.length;}
export function bankSubmit(assessment:BankAssessment,values:Readonly<Record<string,string>>,operationId:string):BankSubmit{
 if(assessment.status!=='assigned'||!guid(operationId))throw bad();
 const answers=assessment.items.map(item=>{const answer=values[item.itemId]??'';if(typeof answer!=='string'||answer.length>(item.answerKind==='exact'?1000:8000))throw bad();return {itemId:item.itemId,answer:answer.trim()?answer:null};});
 const request={operationId,answers};if(new TextEncoder().encode(JSON.stringify(request)).length>65536)throw Error('Слишком много текста. Сократите ответы.');return request;
}
export function sameBankItems(a:BankAssessment,b:BankAssessment){return a.assignmentId===b.assignmentId&&a.items.length===b.items.length&&a.items.every((item,i)=>{const other=b.items[i]!;return item.itemId===other.itemId&&item.position===other.position&&item.prompt===other.prompt&&item.answerKind===other.answerKind;});}
