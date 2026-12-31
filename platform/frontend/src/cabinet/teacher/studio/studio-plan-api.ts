import {validateStudioDocument,type StudioDocument,type StudioBlock} from '../../shared/studio/document';
import {parseStudioDraft} from './studio-api';
import {generationPlain,validGenerationSpec,type GenerationSpec} from './studio-generation-api';

type Request=<T>(path:string,options?:{method?:'GET'|'POST'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
type StageBase={id:string;minutes:number};
export type NativeGameBlock=Extract<StudioBlock,{type:'maze'|'error-detective'|'safe-quest'|'proof-bridge'|'paper-factory'|'math-sort'}>;
export function isNativeGameBlock(block:unknown):block is NativeGameBlock{
 const b=record(block);if(!['maze','error-detective','safe-quest','proof-bridge','paper-factory','math-sort'].includes(b.type as string))return false;
 try{return validateStudioDocument({schemaVersion:1,title:'Игровой этап',pages:[{id:b.id==='native-stage-page'?'native-stage-page-2':'native-stage-page',blocks:[block]}]}).length===0;}catch{return false;}
}
export type PlanStep=StageBase&({kind:'theory';text:string}|{kind:'template';spec:GenerationSpec}|{kind:'private-source';materialId:string;revision:number;fileSha256:string;chunkIndex:number}|{kind:'studio-version';lessonId:string;version:number}|{kind:'practice-task';taskId:string;revision:number}|{kind:'skill-theory';skillId:string;contentDigest:string;blockIndex:number;blockSha256:string}|{kind:'teacher-pdf-transcript';materialId:string;revision:number;fileSha256:string;text:string;transcriptSha256:string;declaredPages:number}|{kind:'native-game';block:NativeGameBlock}|{kind:'native-game-version';lessonId:string;version:number;blockId:string});
export type LessonPlan={schemaVersion:1;title:string;minutes:number;steps:PlanStep[]};
export type SourceChunk={index:number;text:string;score:number};
export const PDF_TRANSCRIPT_MODE='teacher-pdf-transcript' as const;
export const PDF_TRANSCRIPT_STATUS='teacher-transcript-unverified' as const;
export const PDF_SOURCE_MAX_BYTES=5*1024*1024;
export const PDF_TRANSCRIPT_MAX_CHARACTERS=8000;
export type PdfTranscriptMetadata={materialId:string;revision:number;fileSha256:string;contentType:'application/pdf';sizeBytes:number;reviewStatus:typeof PDF_TRANSCRIPT_STATUS;requiresTeacherReview:true};
export type SourcePreview={materialId:string;revision:number;fileSha256:string;chunks:SourceChunk[];offset:number;hasMore:boolean};
export type SkillPreview={skillId:string;title:string;exam:string;subject:string;category:string;provider:string;sourceId:string;sourceUrl:string|null;contentDigest:string;reviewStatus:'bank-imported';requiresTeacherReview:true;unsupportedBlocks:number;chunks:{blockIndex:number;text:string;blockSha256:string;score:number}[];offset:number;hasMore:boolean};
export type SourcePin={stepId:string;kind:string;sourceId:string;revision:number|null;sha256:string;chunkIndex?:number|null;grading?:string|null;blockIndex?:number|null;blockSha256?:string|null;contentType?:string|null;extractionVersion?:string|null;unsupportedBlocks?:number|null;transcriptSha256?:string|null;declaredPages?:number|null;reviewStatus?:string|null};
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
const exact=(value:object,keys:string[])=>Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const nativeBlockId=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)&&!/\s/.test(value);
const malformed=()=>Error('Сервер не подтвердил структуру урока или источник.');
export async function transcriptSha256(text:string):Promise<string>{
 if(!globalThis.crypto?.subtle)throw Error('Проверка SHA-256 недоступна.');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function verifiedPdfBlob(blob:Blob,meta:PdfTranscriptMetadata,signal?:AbortSignal):Promise<Blob>{
 signal?.throwIfAborted();
 if(blob.type!=='application/pdf'||blob.size!==meta.sizeBytes||!integer(blob.size,5,PDF_SOURCE_MAX_BYTES)||!hash(meta.fileSha256)||!globalThis.crypto?.subtle)throw malformed();
 const bytes=await blob.arrayBuffer();signal?.throwIfAborted();
 if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw malformed();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 signal?.throwIfAborted();if(digest!==meta.fileSha256)throw malformed();return blob;
}
const pdfStep=(s:PlanStep):s is Extract<PlanStep,{kind:'teacher-pdf-transcript'}>=>s.kind===PDF_TRANSCRIPT_MODE;
async function verifyTranscripts(plan:LessonPlan){for(const step of plan.steps.filter(pdfStep))if(await transcriptSha256(step.text)!==step.transcriptSha256)throw malformed();}

export function validPlan(plan:LessonPlan){
 if(plan.schemaVersion!==1||!generationPlain(plan.title,140)||!integer(plan.minutes,1,240)||!plan.steps.length||plan.steps.length>16||plan.minutes!==plan.steps.reduce((sum,s)=>sum+s.minutes,0)||new Set(plan.steps.map(s=>s.id)).size!==plan.steps.length)return false;
 const pdfSources=new Set(plan.steps.filter(pdfStep).map(s=>s.materialId+':'+s.revision+':'+s.fileSha256));if(pdfSources.size>2)return false;
 return plan.steps.every(s=>{
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(s.id)||!integer(s.minutes,1,240))return false;
  switch(s.kind){
   case 'theory':return generationPlain(s.text,8000,true);
   case 'template':return validGenerationSpec(s.spec);
   case 'native-game':return exact(s,['id','minutes','kind','block'])&&isNativeGameBlock(s.block);
   case 'native-game-version':return exact(s,['id','minutes','kind','lessonId','version','blockId'])&&guid(s.lessonId)&&s.lessonId!=='00000000-0000-0000-0000-000000000000'&&integer(s.version,1,40)&&nativeBlockId(s.blockId);
   case 'private-source':return guid(s.materialId)&&integer(s.revision,1,2147483647)&&hash(s.fileSha256)&&integer(s.chunkIndex,0,79);
   case 'studio-version':return guid(s.lessonId)&&integer(s.version,1,40);
   case 'practice-task':return guid(s.taskId)&&integer(s.revision,1,2147483647);
   case 'skill-theory':return guid(s.skillId)&&hash(s.contentDigest)&&integer(s.blockIndex,0,1023)&&hash(s.blockSha256);
   case 'teacher-pdf-transcript':return guid(s.materialId)&&integer(s.revision,1,2147483647)&&hash(s.fileSha256)&&typeof s.text==='string'&&s.text.length<=PDF_TRANSCRIPT_MAX_CHARACTERS&&generationPlain(s.text,PDF_TRANSCRIPT_MAX_CHARACTERS,true)&&hash(s.transcriptSha256)&&integer(s.declaredPages,1,8);
  }
 })&&new TextEncoder().encode(JSON.stringify(plan)).length<=32768;
}
function validatePins(plan:LessonPlan,pins:unknown){
 if(!Array.isArray(pins)||pins.length!==plan.steps.filter(s=>['private-source','studio-version','practice-task','skill-theory','teacher-pdf-transcript','native-game-version'].includes(s.kind)).length)throw malformed();
   const seen=new Set<string>();
   for(const p of pins){
    const pin=record(p),step=plan.steps.find(s=>s.id===pin.stepId);
    if(!step||seen.has(step.id)||pin.kind!==step.kind||!guid(pin.sourceId)||!hash(pin.sha256)||(step?.kind==='skill-theory'?pin.revision!==null:!integer(pin.revision,1,2147483647)))throw malformed();
    seen.add(step.id);
    if(step.kind==='private-source'&&(pin.sourceId!==step.materialId||pin.revision!==step.revision||pin.sha256!==step.fileSha256||pin.chunkIndex!==step.chunkIndex))throw malformed();
    if(step.kind==='studio-version'&&(pin.sourceId!==step.lessonId||pin.revision!==step.version))throw malformed();
    if(step.kind==='native-game-version'&&(pin.sourceId!==step.lessonId||pin.revision!==step.version||!integer(pin.blockIndex,0,127)||!hash(pin.blockSha256)||pin.chunkIndex!=null||pin.grading!=null))throw malformed();
    if(step.kind==='practice-task'&&(pin.sourceId!==step.taskId||pin.revision!==step.revision||pin.grading!=='native-practice'))throw malformed();
    if(step.kind==='skill-theory'&&(pin.sourceId!==step.skillId||pin.sha256!==step.contentDigest||pin.blockIndex!==step.blockIndex||pin.blockSha256!==step.blockSha256))throw malformed();
    if(step.kind===PDF_TRANSCRIPT_MODE&&(pin.sourceId!==step.materialId||pin.revision!==step.revision||pin.sha256!==step.fileSha256||pin.contentType!=='application/pdf'||pin.reviewStatus!==PDF_TRANSCRIPT_STATUS||pin.transcriptSha256!==step.transcriptSha256||pin.declaredPages!==step.declaredPages||pin.extractionVersion!=null||pin.unsupportedBlocks!=null||pin.chunkIndex!=null||pin.blockIndex!=null||pin.blockSha256!=null||pin.grading!=null))throw malformed();
    if(step.kind==='template'||step.kind==='theory'||step.kind==='native-game')throw malformed();
   }
}
export function createStudioPlanApi(request:Request){
 return {
  async saveReviewed(lessonId:string,expectedRevision:number,composition:PendingComposition,reviewed:boolean,document:StudioDocument){
   if(!reviewed||!guid(lessonId)||!integer(expectedRevision,0,2147483646)||!validPlan(composition.definition)||!hash(composition.definitionSha256)||!hash(composition.documentSha256)||validateStudioDocument(document).length)throw malformed();
   await verifyTranscripts(composition.definition);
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
   await verifyTranscripts(v.definition as LessonPlan);
   validatePins(v.definition as LessonPlan,v.sourcePins);
   return v as unknown as CompositionReceipt;
  },
  async preview(plan:LessonPlan,signal?:AbortSignal):Promise<PlanPreview>{
   if(!validPlan(plan))throw Error('Проверьте название, время и содержимое каждого этапа.');
   await verifyTranscripts(plan);
   const v=record(await request<unknown>(endpoint+'/preview',{method:'POST',body:plan,signal}));
   if(!v.document||validateStudioDocument(v.document).length||!hash(v.definitionSha256)||!hash(v.documentSha256)||v.minutes!==plan.minutes||!Array.isArray(v.sourcePins)||v.sourcePins.length!==plan.steps.filter(s=>['private-source','studio-version','practice-task','skill-theory','teacher-pdf-transcript','native-game-version'].includes(s.kind)).length)throw malformed();
   validatePins(plan,v.sourcePins);
   return v as unknown as PlanPreview;
  },
  async pdfMetadata(materialId:string,revision:number,signal?:AbortSignal):Promise<PdfTranscriptMetadata>{
   if(!guid(materialId)||!integer(revision,1,2147483647))throw malformed();
   const v=record(await request<unknown>(endpoint+'/source-preview',{method:'POST',body:{materialId,revision,mode:PDF_TRANSCRIPT_MODE},signal}));
   if(v.materialId!==materialId||v.revision!==revision||!hash(v.fileSha256)||v.contentType!=='application/pdf'||!integer(v.sizeBytes,5,PDF_SOURCE_MAX_BYTES)||v.reviewStatus!==PDF_TRANSCRIPT_STATUS||v.requiresTeacherReview!==true)throw malformed();
   return v as unknown as PdfTranscriptMetadata;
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
 if(e.code==='source_format_unsupported')return 'Для этого способа нужен исходный PDF. Текстовые источники TXT подключаются отдельно; OCR не поддерживается.';
 if(e.code==='composition_receipt_conflict')return 'Квитанцию нельзя добавить к ранее сохранённой вручную редакции. Создайте новый черновик или сохраните без привязки.';
 if(e.code==='composition_changed'||e.code==='document_digest_mismatch')return 'Подтверждённая структура изменилась. Соберите и проверьте её заново.';
 if(e.status===404&&e.code==='source_unavailable')return 'Выбранный источник изменён, недоступен или имеет неподдерживаемый формат. Выберите его заново.';
 if(e.status===404||e.status===503)return 'Структурная сборка сейчас недоступна на сервере.';
 if(e.status===401||e.status===403)return 'Действие недоступно в текущем кабинете.';
 if(e.status===400||e.status===413)return 'Проверьте содержимое, длительность и размер урока.';
 return 'Не удалось подтвердить результат. Проверьте данные и повторите.';
}
