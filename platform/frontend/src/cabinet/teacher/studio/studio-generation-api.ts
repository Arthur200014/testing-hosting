import {createStudioDocument,validateStudioDocument,type StudioDocument} from '../../shared/studio/document';
import {validStudioMediaId} from '../../shared/studio/media-binary';
import type {StudioDraft} from './studio-api';
type Request=<T>(path:string,options?:{method?:'GET'|'POST'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
const endpoint='studio/generations';
export const generationTemplates=['parameter-level','right-triangle','circle-radius','cube','cuboid','square-pyramid','fact-matching'] as const;
export type GenerationTemplate=typeof generationTemplates[number];
export type GenerationSpec={schemaVersion:1;title:string}&(
 {template:'parameter-level';options:{levels:number[]}}|
 {template:'right-triangle';options:{width:number;height:number}}|
 {template:'circle-radius';options:{radius:number}}|
 {template:'cube';options:{side:number}}|
 {template:'cuboid';options:{width:number;depth:number;height:number}}|
 {template:'square-pyramid';options:{side:number;height:number}}|
 {template:'fact-matching';options:{intro:string;pairs:{term:string;definition:string}[]}}
);
export type GenerationCapabilities={available:boolean;templates:{id:GenerationTemplate;label:string}[]};
export type GenerationStatus={id:string;title:string;template:GenerationTemplate;state:'queued'|'running'|'ready'|'failed'|'cancelled';templateVersion:string;provider:string;model:string;inputSha256:string;documentSha256:string|null;document:StudioDocument|null;createdAt:string;completedAt:string|null;promptVersion:string;promptSha256:string;schemaVersion:1;schemaSha256:string;originLessonId:string|null};
const record=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const guid=(x:unknown):x is string=>typeof x==='string'&&validStudioMediaId(x);
const template=(x:unknown):x is GenerationTemplate=>generationTemplates.includes(x as GenerationTemplate);
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const malformed=()=>Error('Сервер не подтвердил данные создания урока.');
const resource=(id:string)=>{if(!guid(id))throw malformed();return endpoint+'/'+id;};
const count=(value:string)=>Array.from(value).length;
export function generationPlain(value:string,limit:number,multiline=false){
 const text=value.trim();
 if(!text||count(text)>limit||/https?:\/\/|www\.|javascript:|data:/i.test(text)||/\p{Cf}|\p{Cs}/u.test(text))return false;
 if(multiline?/[^\S\r\n\t]*[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(text):/[\u0000-\u001f\u007f-\u009f]/.test(text))return false;
 const witness=createStudioDocument('page-1','block-1','Проверка');
 return validateStudioDocument({...witness,pages:[{id:'page-1',blocks:[{id:'block-1',type:'theory',version:1,config:{text}}]}]}).length===0;
}
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=min&&n<=max;
export function validGenerationSpec(spec:GenerationSpec){
 if(!generationPlain(spec.title,140))return false;
 const n=spec.options;
 switch(spec.template){
  case 'parameter-level':return spec.options.levels.length>=1&&spec.options.levels.length<=5&&new Set(spec.options.levels).size===spec.options.levels.length&&spec.options.levels.every(x=>integer(x,-10,10));
  case 'right-triangle':return integer(spec.options.width,1,20)&&integer(spec.options.height,1,20);
  case 'circle-radius':return integer(spec.options.radius,1,20);
  case 'cube':return integer(spec.options.side,1,20);
  case 'cuboid':return integer(spec.options.width,1,20)&&integer(spec.options.depth,1,20)&&integer(spec.options.height,1,20);
  case 'square-pyramid':return integer(spec.options.side,1,20)&&integer(spec.options.height,3,30)&&spec.options.height%3===0;
  case 'fact-matching':{
   const {intro,pairs}=spec.options;return generationPlain(intro,800,true)&&pairs.length>=2&&pairs.length<=6&&
    pairs.every(p=>generationPlain(p.term,120)&&generationPlain(p.definition,160,true))&&new Set(pairs.map(p=>p.term.trim())).size===pairs.length&&new Set(pairs.map(p=>p.definition.trim())).size===pairs.length;
  }
 }
}
function capabilities(value:unknown):GenerationCapabilities{
 const {available,provider,schemaVersion,maxBytes,templates}=record(value);
 if(typeof available!=='boolean'||provider!=='local-deterministic'||schemaVersion!==1||maxBytes!==4096||!Array.isArray(templates)||!templates.length||templates.length>generationTemplates.length)throw malformed();
 const rows=templates.map(x=>{const {id,label}=record(x);if(!template(id)||typeof label!=='string'||!generationPlain(label,140))throw malformed();return {id,label};});
 if(new Set(rows.map(x=>x.id)).size!==rows.length)throw malformed();
 return {available,templates:rows};
}
function content(value:unknown,title:string,allowMedia=false):StudioDocument{
 if(validateStudioDocument(value).length)throw malformed();
 const document=value as StudioDocument;
 if(document.title!==title||!allowMedia&&document.pages.some(page=>page.blocks.some(block=>block.type==='media')))throw malformed();
 return document;
}
function status(value:unknown,detail:boolean,id?:string):GenerationStatus{
 const {id:actual,title,template:kind,state,templateVersion,provider,model,inputSha256,documentSha256,document,createdAt,completedAt,promptVersion,promptSha256,schemaVersion,schemaSha256,originLessonId}=record(value);
 if(!guid(actual)||id!==undefined&&actual!==id||typeof title!=='string'||!generationPlain(title,140)||!template(kind)||
    state!=='queued'&&state!=='running'&&state!=='ready'&&state!=='failed'&&state!=='cancelled'||
    templateVersion!=='studio-template-v1'||provider!=='local-deterministic'||model!=='template-v1'||promptVersion!=='studio-template-spec-v1'||schemaVersion!==1||
    !hash(inputSha256)||!hash(promptSha256)||!hash(schemaSha256)||!date(createdAt)||completedAt!==null&&!date(completedAt)||originLessonId!==null&&!guid(originLessonId)||
    state==='ready'&&!hash(documentSha256)||state!=='ready'&&(documentSha256!==null||originLessonId!==null)||(!detail||state!=='ready')&&document!==null)throw malformed();
 return {id:actual,title,template:kind,state,templateVersion,provider,model,inputSha256,documentSha256:documentSha256 as string|null,document:state==='ready'&&detail?content(document,title):null,createdAt,completedAt:completedAt as string|null,promptVersion,promptSha256,schemaVersion,schemaSha256,originLessonId:originLessonId as string|null};
}
function materialized(value:unknown,id:string):StudioDraft{
 const {id:actual,title,draftRevision,latestVersion,updatedAt,document}=record(value);
 if(actual!==id||typeof title!=='string'||!integer(draftRevision,1,Number.MAX_SAFE_INTEGER)||latestVersion!==null&&!integer(latestVersion,1,40)||!date(updatedAt))throw malformed();
 return {id,title,draftRevision,latestVersion:latestVersion as number|null,updatedAt,document:content(document,title,true)};
}
export function createStudioGenerationApi(request:Request){
 return {
  async capabilities(signal?:AbortSignal){return capabilities(await request<unknown>(endpoint+'/capabilities',{signal}));},
  async list(offset=0,signal?:AbortSignal){
   if(!integer(offset,0,1000))throw malformed();
   const {items,nextOffset}=record(await request<unknown>(endpoint+'?offset='+offset,{signal}));
   if(!Array.isArray(items)||items.length>20||nextOffset!==null&&(nextOffset!==offset+20||!integer(nextOffset,1,1000)))throw malformed();
   const rows=items.map(x=>status(x,false));if(new Set(rows.map(x=>x.id)).size!==rows.length)throw malformed();
   return {items:rows,nextOffset:nextOffset as number|null};
  },
  async enqueue(operationId:string,spec:GenerationSpec,signal?:AbortSignal){
   if(!guid(operationId)||!validGenerationSpec(spec))throw Error('Проверьте параметры шаблона.');
   const body={operationId,spec};if(new TextEncoder().encode(JSON.stringify(body)).length>4096)throw Error('Сократите текст шаблона.');
   const {requestId,code}=record(await request<unknown>(endpoint,{method:'POST',body,signal}));if(!guid(requestId)||code!==null)throw malformed();
   return requestId;
  },
  async read(id:string,signal?:AbortSignal){return status(await request<unknown>(resource(id),{signal}),true,id);},
  async cancel(id:string,signal?:AbortSignal){const value=record(await request<unknown>(resource(id)+'/cancel',{method:'POST',signal}));if(value.id!==id||value.state!=='cancelled')throw malformed();},
  async materialize(id:string,lessonId:string,signal?:AbortSignal){
   if(!guid(lessonId))throw malformed();return materialized(await request<unknown>(resource(id)+'/draft',{method:'PUT',body:{lessonId},signal}),lessonId);
  }
 };
}
export type StudioGenerationApi=ReturnType<typeof createStudioGenerationApi>;
export function generationError(caught:unknown,fallback:string){
 const e=caught as {status?:number;code?:string;message?:string};
 switch(e?.code){
  case 'invalid_spec':case 'invalid_generation_spec':return 'Проверьте параметры выбранного шаблона.';
  case 'generation_quota':case 'ai_quota_exceeded':return 'Достигнут лимит создания уроков. Проверьте незавершённые запросы.';
  case 'generation_materialized':return 'Для этого запроса уже создан урок. Обновите состояние запроса.';
  case 'generation_not_ready':return 'Запрос ещё не завершён или отклонён. Черновик не создан.';
  case 'lesson_limit':return 'В рабочем пространстве уже 100 уроков.';
 }
 switch(e?.status){
  case 400:return 'Проверьте параметры шаблона.';
  case 401:case 403:return 'Действие недоступно в текущем кабинете.';
  case 404:return 'Запрос больше недоступен.';
  case 409:return 'Состояние запроса изменилось. Обновите его.';
  case 413:return 'Сократите текст шаблона.';
  case 429:return 'Достигнут лимит создания уроков. Проверьте незавершённые запросы.';
  case 503:return 'Локальный конструктор сейчас недоступен. Попробуйте позже.';
  default:return fallback;
 }
}
