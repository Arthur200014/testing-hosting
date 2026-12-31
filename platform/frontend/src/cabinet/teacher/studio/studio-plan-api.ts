import {validateStudioDocument,type StudioDocument} from '../../shared/studio/document';
import {parseStudioDraft} from './studio-api';
import {generationPlain,validGenerationSpec,type GenerationSpec} from './studio-generation-api';

type Request=<T>(path:string,options?:{method?:'GET'|'POST'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
type StageBase={id:string;minutes:number};
export type PlanStep=StageBase&({kind:'theory';text:string}|{kind:'template';spec:GenerationSpec}|{kind:'private-source';materialId:string;revision:number;fileSha256:string;chunkIndex:number}|{kind:'studio-version';lessonId:string;version:number}|{kind:'practice-task';taskId:string;revision:number}|{kind:'skill-theory';skillId:string;contentDigest:string;blockIndex:number;blockSha256:string});
export type LessonPlan={schemaVersion:1;title:string;minutes:number;steps:PlanStep[]};
export type SourceChunk={index:number;text:string;score:number};
export type SourcePreview={materialId:string;revision:number;fileSha256:string;chunks:SourceChunk[];offset:number;hasMore:boolean};
export type SkillPreview={skillId:string;title:string;exam:string;subject:string;category:string;provider:string;sourceId:string;sourceUrl:string|null;contentDigest:string;reviewStatus:'bank-imported';requiresTeacherReview:true;unsupportedBlocks:number;chunks:{blockIndex:number;text:string;blockSha256:string;score:number}[];offset:number;hasMore:boolean};
export type SourcePin={stepId:string;kind:string;sourceId:string;revision:number|null;sha256:string;chunkIndex?:number|null;grading?:string|null;blockIndex?:number|null;blockSha256?:string|null};
export type PlanPreview={document:StudioDocument;definitionSha256:string;documentSha256:string;minutes:number;sourcePins:SourcePin[]};
export type CompositionReceipt={lessonId:string;draftRevision:number;version:number|null;definition:LessonPlan;definitionSha256:string;documentSha256:string;sourcePins:SourcePin[];reviewedAt:string;reviewedByMembershipId:string};
export type PendingComposition={definition:LessonPlan;definitionSha256:string;documentSha256:string};
const endpoint='studio/compositions';
export function sameStudioDocument(a:StudioDocument,b:StudioDocument):boolean {
 const canonical=(x:unknown):unknown=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical((x as Record<string,unknown>)[k])])):x;
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
}
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const guid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=min&&x<=max;
const record=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const malformed=()=>Error('Сервер не подтвердил структуру урока или источник.');
export function validPlan(plan:LessonPlan){
 if(plan.schemaVersion!==1||!generationPlain(plan.title,140)||!integer(plan.minutes,1,240)||!plan.steps.length||plan.steps.length>16||plan.minutes!==plan.steps.reduce((sum,s)=>sum+s.minutes,0)||new Set(plan.steps.map(s=>s.id)).size!==plan.steps.length)return false;
 return plan.steps.every(s=>{
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(s.id)||!integer(s.minutes,1,240))return false;
  switch(s.kind){
   case 'theory':return generationPlain(s.text,8000,true);
   case 'template':return validGenerationSpec(s.spec);
   case 'private-source':return guid(s.materialId)&&integer(s.revision,1,2147483647)&&hash(s.fileSha256)&&integer(s.chunkIndex,0,79);
   case 'studio-version':return guid(s.lessonId)&&integer(s.version,1,40);
   case 'practice-task':return guid(s.taskId)&&integer(s.revision,1,2147483647);
   case 'skill-theory':return guid(s.skillId)&&hash(s.contentDigest)&&integer(s.blockIndex,0,1023)&&hash(s.blockSha256);
  }
 })&&new TextEncoder().encode(JSON.stringify(plan)).length<=32768;
}
function validatePins(plan:LessonPlan,pins:unknown){
 if(!Array.isArray(pins)||pins.length!==plan.steps.filter(s=>['private-source','studio-version','practice-task','skill-theory'].includes(s.kind)).length)throw malformed();
   const seen=new Set<string>();
   for(const p of pins){
    const pin=record(p),step=plan.steps.find(s=>s.id===pin.stepId);
    if(!step||seen.has(step.id)||pin.kind!==step.kind||!guid(pin.sourceId)||!hash(pin.sha256)||(step?.kind==='skill-theory'?pin.revision!==null:!integer(pin.revision,1,2147483647)))throw malformed();
    seen.add(step.id);
    if(step.kind==='private-source'&&(pin.sourceId!==step.materialId||pin.revision!==step.revision||pin.sha256!==step.fileSha256||pin.chunkIndex!==step.chunkIndex))throw malformed();
    if(step.kind==='studio-version'&&(pin.sourceId!==step.lessonId||pin.revision!==step.version))throw malformed();
    if(step.kind==='practice-task'&&(pin.sourceId!==step.taskId||pin.revision!==step.revision||pin.grading!=='native-practice'))throw malformed();
    if(step.kind==='skill-theory'&&(pin.sourceId!==step.skillId||pin.sha256!==step.contentDigest||pin.blockIndex!==step.blockIndex||pin.blockSha256!==step.blockSha256))throw malformed();
    if(step.kind==='template'||step.kind==='theory')throw malformed();
   }
}
export function createStudioPlanApi(request:Request){
 return {
  async saveReviewed(lessonId:string,expectedRevision:number,composition:PendingComposition,reviewed:boolean,document:StudioDocument){
   if(!reviewed||!guid(lessonId)||!integer(expectedRevision,0,2147483646)||!validPlan(composition.definition)||!hash(composition.definitionSha256)||!hash(composition.documentSha256)||validateStudioDocument(document).length)throw malformed();
   const draft=parseStudioDraft(await request<unknown>(endpoint+'/'+lessonId+'/draft',{method:'PUT',body:{expectedRevision,definition:composition.definition,expectedDocumentSha256:composition.documentSha256,reviewed:true}}),lessonId);
   if(draft.draftRevision!==expectedRevision+1||!sameStudioDocument(draft.document,document))throw malformed();
   return draft;
  },
  async receipt(lessonId:string,kind:'draft'|'versions',revision:number,signal?:AbortSignal):Promise<CompositionReceipt|null>{
   if(!guid(lessonId)||!integer(revision,1,kind==='versions'?40:2147483647))throw malformed();
   let value:unknown;
   try{value=await request<unknown>(endpoint+'/'+lessonId+'/'+kind+'/'+revision,{signal});}
   catch(e){if((e as {status?:number;code?:string})?.status===404&&(e as {code?:string})?.code==='composition_provenance_unavailable')return null;throw e;}
   const v=record(value);
   if(v.lessonId!==lessonId||!integer(v.draftRevision,1,2147483647)||(kind==='draft'?v.draftRevision!==revision||v.version!==null:v.version!==revision)||!hash(v.definitionSha256)||!hash(v.documentSha256)||typeof v.reviewedAt!=='string'||!Number.isFinite(Date.parse(v.reviewedAt))||!guid(v.reviewedByMembershipId)||!v.definition||!validPlan(v.definition as LessonPlan))throw malformed();
   validatePins(v.definition as LessonPlan,v.sourcePins);
   return v as unknown as CompositionReceipt;
  },
  async preview(plan:LessonPlan,signal?:AbortSignal):Promise<PlanPreview>{
   if(!validPlan(plan))throw Error('Проверьте название, время и содержимое каждого этапа.');
   const v=record(await request<unknown>(endpoint+'/preview',{method:'POST',body:plan,signal}));
   if(!v.document||validateStudioDocument(v.document).length||!hash(v.definitionSha256)||!hash(v.documentSha256)||v.minutes!==plan.minutes||!Array.isArray(v.sourcePins)||v.sourcePins.length!==plan.steps.filter(s=>['private-source','studio-version','practice-task','skill-theory'].includes(s.kind)).length)throw malformed();
   validatePins(plan,v.sourcePins);
   return v as unknown as PlanPreview;
  },
  async source(materialId:string,revision:number,query:string,offset=0,signal?:AbortSignal):Promise<SourcePreview>{
   if(!guid(materialId)||!integer(revision,1,2147483647)||Array.from(query).length>200||!integer(offset,0,79))throw malformed();
   const v=record(await request<unknown>(endpoint+'/source-preview',{method:'POST',body:{materialId,revision,query,offset},signal}));
   if(v.materialId!==materialId||v.revision!==revision||!hash(v.fileSha256)||v.offset!==offset||typeof v.hasMore!=='boolean'||!Array.isArray(v.chunks)||v.chunks.length>20)throw malformed();
   const ids=new Set();
   for(const c of v.chunks){const chunk=record(c);if(!integer(chunk.index,0,79)||ids.has(chunk.index)||typeof chunk.text!=='string'||!chunk.text.trim()||chunk.text.length>1202||!integer(chunk.score,0,200))throw malformed();ids.add(chunk.index);}
   return v as unknown as SourcePreview;
  },
  async skill(skillId:string,query:string,offset=0,signal?:AbortSignal):Promise<SkillPreview>{
   if(!guid(skillId)||Array.from(query).length>200||!integer(offset,0,1023))throw malformed();
   const v=record(await request<unknown>(endpoint+'/skill-source-preview',{method:'POST',body:{skillId,query,offset},signal}));
   if(v.skillId!==skillId||!hash(v.contentDigest)||v.reviewStatus!=='bank-imported'||v.requiresTeacherReview!==true||v.offset!==offset||typeof v.hasMore!=='boolean'||!integer(v.unsupportedBlocks,0,1024)||!Array.isArray(v.chunks)||v.chunks.length>20)throw malformed();
   for(const name of ['title','exam','subject','category','provider','sourceId'])if(typeof v[name]!=='string'||!(v[name] as string).trim()||(v[name] as string).length>2048)throw malformed();
   if(v.sourceUrl===null){if(v.provider!=='tas-original')throw malformed();}
   else {if(typeof v.sourceUrl!=='string'||v.sourceUrl.length>2048)throw malformed();const url=new URL(v.sourceUrl);if(url.protocol!=='https:'||url.username||url.password)throw malformed();}
   const ids=new Set();
   for(const c of v.chunks){const chunk=record(c);if(!integer(chunk.blockIndex,0,1023)||ids.has(chunk.blockIndex)||!hash(chunk.blockSha256)||typeof chunk.text!=='string'||!generationPlain(chunk.text,8000,true)||!integer(chunk.score,0,200))throw malformed();ids.add(chunk.blockIndex);}
   return v as unknown as SkillPreview;
  }
 };
}
export type StudioPlanApi=ReturnType<typeof createStudioPlanApi>;
export function planError(error:unknown){
 const e=error as {status?:number;code?:string};
 if(e.code==='composition_receipt_conflict')return 'Квитанцию нельзя добавить к ранее сохранённой вручную редакции. Создайте новый черновик или сохраните без привязки.';
 if(e.code==='composition_changed'||e.code==='document_digest_mismatch')return 'Подтверждённая структура изменилась. Соберите и проверьте её заново.';
 if(e.status===404&&e.code==='source_unavailable')return 'Выбранный источник изменён, недоступен или имеет неподдерживаемый формат. Выберите его заново.';
 if(e.status===404||e.status===503)return 'Структурная сборка сейчас недоступна на сервере.';
 if(e.status===401||e.status===403)return 'Действие недоступно в текущем кабинете.';
 if(e.status===400||e.status===413)return 'Проверьте содержимое, длительность и размер урока.';
 return 'Не удалось подтвердить результат. Проверьте данные и повторите.';
}
