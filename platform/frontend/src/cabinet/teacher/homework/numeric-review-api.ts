export type NumericRubric={schemaVersion:1;kind:'numeric';expectedAnswer:string;tolerance:string};
export type RubricRow={version:number;createdAt:string;kind:'numeric'};
export type RubricIndex={canPublish:boolean;items:RubricRow[];latestVersion:number};
export type RubricDetail={version:number;createdAt:string;rubric:NumericRubric};
export type GradeReviewContext={assignmentId:string;evaluationId:string;proposedScore:0|100|null;use:'applied'|'rejected'};
export type EvaluationEvidence={evaluatorVersion:'numeric-v1';outcome:'match'|'mismatch'|'manual_review';normalizedAnswer:string|null;suggestedScorePercent:0|100|null;messageCode:'within_tolerance'|'outside_tolerance'|'unrecognized_numeric_answer'};
type JobState='queued'|'running'|'ready'|'failed'|'cancelled';
export type EvaluationJob={id:string;state:JobState;submissionId:string;rubricVersion:number;promptVersion:string;evaluatorVersion:'numeric-v1';provider:'local-deterministic';model:'numeric-v1';inputSha256:string;rubricSha256:string;evidence:EvaluationEvidence|null;createdAt:string;completedAt:string|null};
export type ReviewState='unsubmitted'|'manual_only'|'ready'|'queued'|'running'|'evaluated'|'failed'|'cancelled'|'graded';
export type ReviewDecision={evaluationId:string;decision:'accepted'|'overridden';scorePercent:number;reviewedAt:string};
export type NumericReview={assignmentId:string;submissionId:string|null;rubricVersion:number|null;rubric:NumericRubric|null;status:ReviewState;available:boolean;request:EvaluationJob|null;decision:ReviewDecision|null};
export type AssistantRequest=(path:string,options?:{method?:'GET'|'POST';body?:object;signal?:AbortSignal})=>Promise<unknown>;

const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const guid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const version=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=100;
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const numberText=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=128&&!/[\u0000-\u001f]/.test(x);
const malformed=()=>Error('Сервер не подтвердил данные числовой проверки.');
function rubric(value:unknown):NumericRubric{
 const {schemaVersion,kind,expectedAnswer,tolerance}=obj(value);
 if(schemaVersion!==1||kind!=='numeric'||!numberText(expectedAnswer)||!numberText(tolerance))throw malformed();
 return {schemaVersion,kind,expectedAnswer,tolerance};
}
function rubricRow(value:unknown):RubricRow{
 const {version:n,createdAt,kind}=obj(value);
 if(!version(n)||!date(createdAt)||kind!=='numeric')throw malformed();
 return {version:n,createdAt,kind};
}
function rubricDetail(value:unknown,expected?:number):RubricDetail{
 const {version:n,createdAt,rubric:rule}=obj(value);
 if(!version(n)||expected!==undefined&&expected!==n||!date(createdAt))throw malformed();
 return {version:n,createdAt,rubric:rubric(rule)};
}
function rubricIndex(value:unknown):RubricIndex{
 const {canPublish,items,latestVersion}=obj(value);
 if(typeof canPublish!=='boolean'||!Array.isArray(items)||items.length>100||!version(latestVersion,0))throw malformed();
 const rows=items.map(rubricRow);
 if(new Set(rows.map(r=>r.version)).size!==rows.length||Math.max(0,...rows.map(r=>r.version))!==latestVersion)throw malformed();
 return {canPublish,items:rows,latestVersion};
}
function evidence(value:unknown):EvaluationEvidence{
 const {evaluatorVersion,outcome,normalizedAnswer,suggestedScorePercent,messageCode}=obj(value);
 if(evaluatorVersion!=='numeric-v1')throw malformed();
 if(outcome==='match'&&suggestedScorePercent===100&&messageCode==='within_tolerance'&&numberText(normalizedAnswer)||
    outcome==='mismatch'&&suggestedScorePercent===0&&messageCode==='outside_tolerance'&&numberText(normalizedAnswer)||
    outcome==='manual_review'&&suggestedScorePercent===null&&messageCode==='unrecognized_numeric_answer'&&normalizedAnswer===null)
  return {evaluatorVersion,outcome,normalizedAnswer,suggestedScorePercent,messageCode} as EvaluationEvidence;
 throw malformed();
}
function job(value:unknown,submissionId:string|null,rubricVersion:number|null):EvaluationJob{
 const {id,state,submissionId:source,rubricVersion:n,promptVersion,evaluatorVersion,provider,model,inputSha256,rubricSha256,evidence:answer,createdAt,completedAt}=obj(value);
 if(!guid(id)||!guid(source)||source!==submissionId||!version(n)||n!==rubricVersion||
    !['queued','running','ready','failed','cancelled'].includes(String(state))||typeof promptVersion!=='string'||!promptVersion||promptVersion.length>120||
    evaluatorVersion!=='numeric-v1'||provider!=='local-deterministic'||model!=='numeric-v1'||!digest(inputSha256)||!digest(rubricSha256)||!date(createdAt)||completedAt!==null&&!date(completedAt))throw malformed();
 if(state==='ready'&&(answer===null||completedAt===null)||state!=='ready'&&answer!==null)throw malformed();
 return {id,state:state as JobState,submissionId:source,rubricVersion:n,promptVersion,evaluatorVersion,provider,model,inputSha256,rubricSha256,evidence:state==='ready'?evidence(answer):null,createdAt,completedAt:completedAt as string|null};
}
function review(value:unknown,expected:string):NumericReview{
 const {assignmentId,submissionId,rubricVersion:n,rubric:rule,status,available,request,decision:decisionWire}=obj(value);
 if(assignmentId!==expected||submissionId!==null&&!guid(submissionId)||n!==null&&!version(n)||typeof available!=='boolean'||
    !['unsubmitted','manual_only','ready','queued','running','evaluated','failed','cancelled','graded'].includes(String(status)))throw malformed();
 const parsed=rule===null?null:rubric(rule),current=request===null?null:job(request,submissionId as string|null,n as number|null);
 if((n!==null)!==(parsed!==null)||status==='evaluated'&&current?.state!=='ready'||['queued','running','failed','cancelled'].includes(String(status))&&current?.state!==status||
    status==='ready'&&(!parsed||!submissionId||current!==null)||status==='manual_only'&&(!submissionId||current!==null))throw malformed();
 let decision:ReviewDecision|null=null;
 if(decisionWire!==null){
  const {evaluationId,decision:kind,scorePercent,reviewedAt}=obj(decisionWire);
  if(status!=='graded'||!guid(evaluationId)||current?.id!==evaluationId||current.state!=='ready'||(kind!=='accepted'&&kind!=='overridden')||typeof scorePercent!=='number'||!Number.isInteger(scorePercent)||scorePercent<0||scorePercent>100||!date(reviewedAt)||kind==='accepted'&&current.evidence?.suggestedScorePercent!==scorePercent)throw malformed();
  decision={evaluationId,decision:kind,scorePercent,reviewedAt};
 }
 return {assignmentId:expected,submissionId:submissionId as string|null,rubricVersion:n as number|null,rubric:parsed,status:status as ReviewState,available,request:current,decision};
}
const taskPath=(id:string)=>{if(!guid(id))throw malformed();return 'homework/native/tasks/'+id+'/rubrics';};
const assignmentPath=(id:string)=>{if(!guid(id))throw malformed();return 'homework/native/assignments/'+id;};

export function createNumericReviewApi(request:AssistantRequest){
 return {
  async rubrics(taskId:string,signal?:AbortSignal){return rubricIndex(await request(taskPath(taskId),{signal}));},
  async rubric(taskId:string,n:number,signal?:AbortSignal){if(!version(n))throw malformed();return rubricDetail(await request(taskPath(taskId)+'/'+n,{signal}),n);},
  async publish(taskId:string,body:{requestId:string;expectedVersion:number;rubric:NumericRubric},signal?:AbortSignal){
   if(!guid(body.requestId)||!version(body.expectedVersion,0))throw malformed();rubric(body.rubric);
   return rubricDetail(await request(taskPath(taskId),{method:'POST',body,signal}),body.expectedVersion+1);
  },
  async review(assignmentId:string,signal?:AbortSignal){return review(await request(assignmentPath(assignmentId)+'/review',{signal}),assignmentId);},
  async enqueue(assignmentId:string,operationId:string,signal?:AbortSignal){
   if(!guid(operationId))throw malformed();
   const value=obj(await request(assignmentPath(assignmentId)+'/evaluation',{method:'POST',body:{operationId},signal}));
   if(!guid(value.requestId))throw malformed();return value.requestId;
  },
  async cancel(assignmentId:string,requestId:string,signal?:AbortSignal){
   if(!guid(requestId))throw malformed();
   const value=obj(await request(assignmentPath(assignmentId)+'/evaluation/'+requestId+'/cancel',{method:'POST',signal}));
   if(value.id!==requestId||value.state!=='cancelled')throw malformed();
  },
 };
}
export type NumericReviewApi=ReturnType<typeof createNumericReviewApi>;
export const reviewFeedback=(e:EvaluationEvidence)=>e.outcome==='match'?'Числовой ответ совпадает с критерием.':e.outcome==='mismatch'?'Числовой ответ не совпадает с критерием.':'Ответ необходимо проверить вручную.';
export const knownFailure=(caught:unknown)=>(caught as {status?:number})?.status??0;
export function numericReviewError(caught:unknown,fallback:string){
 const e=caught as {status?:number;code?:string};
 switch(e?.code){
  case 'rubric_version_conflict':return 'Критерии уже изменились. Обновите список версий.';
  case 'rubric_request_conflict':return 'Запрос публикации не совпадает с прежним. Обновите список.';
  case 'rubric_version_unavailable':return 'Выбранная версия критериев недоступна.';
  case 'evaluation_unavailable':case 'ai_worker_unavailable':return 'Локальная проверка пока недоступна. Можно оценить вручную.';
  case 'evaluation_quota':case 'ai_quota_exceeded':return 'Достигнут лимит проверок. Попробуйте позже или оцените вручную.';
  case 'evaluation_conflict':case 'ai_request_conflict':return 'Состояние проверки изменилось. Обновите статус.';
  case 'submission_required':return 'Ответ ученика ещё не сдан.';
  case 'already_graded':return 'Ответ уже оценён. Обновите задание.';
  case 'evaluation_not_ready':return 'Рекомендация ещё не готова. Можно оценить вручную.';
  case 'evaluation_decision_invalid':return 'Результат не соответствует выбранной рекомендации. Обновите данные.';
  case 'invalid_request':return 'Проверьте числовой ответ и допуск.';
 }
 switch(e?.status){case 401:return 'Сессия завершилась. Войдите ещё раз.';case 403:case 404:return 'Проверка или критерии недоступны для этого задания.';case 429:return 'Достигнут лимит проверок. Попробуйте позже или оцените вручную.';default:return fallback;}
}
