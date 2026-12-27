import {readVerifiedMediaResponse,validStudioMediaId} from '../studio/media-binary';
import {practiceOdsMime,readPracticeOdsResponse} from './practice-ods';

export type PracticeRole='teacher'|'student';
export type Block={type:'text';text:string}|{type:'math';latex:string;display?:boolean}|{type:'image';assetId:string;alt?:string}|{type:'attachment';assetId:string;alt:string};
export type Track={exam:string;subject:string};
export type Topic=Track&{number:number;topic:string;subtopic:string|null;count:number};
export type Bank={id:string;title:string};
export type Catalog={tracks:Track[];banks:Bank[];topics:Topic[];difficulties:string[];variantCollections:(Track&{bankId:string|null;collectionId:string|null;title:string;count:number})[];skillCategories:(Track&{category:string;count:number})[]};
export type TaskRef={id:string;revision:number};
export type Task=TaskRef&Track&{sourceId:string;number:number;topic:string;subtopic:string|null;familyId:string|null;difficulty:string|null;banks:{bankId:string;title:string;sourceRef:string|null;year:number|null}[];statement:Block[];answerKind:'exact'|'choice'|'manual';choices:string[]};
type StimulusConflict={code:'insufficient_stimulus_group';reason?:'ambiguous_selections'|'no_compatible_family';numbers?:number[]};
/** Only the deliberate HTTP 409 conflict is admitted. Raw server text is never shown. */
export function practiceStimulusConflict(status:number,data:unknown):StimulusConflict|undefined{
 if(status!==409||!data||typeof data!=='object'||!('code' in data)||data.code!=='insufficient_stimulus_group')return;
 const result:StimulusConflict={code:'insufficient_stimulus_group'};
 if('reason' in data&&(data.reason==='ambiguous_selections'||data.reason==='no_compatible_family'))result.reason=data.reason;
 if('numbers' in data&&Array.isArray(data.numbers)&&data.numbers.length>=2&&data.numbers.length<=50&&
    data.numbers.every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=1000)&&new Set(data.numbers).size===data.numbers.length)
  result.numbers=[...data.numbers].sort((a,b)=>a-b);
 return result;
}
export function practiceVariantErrorMessage(error:unknown):string{
 const conflict=error!==null&&typeof error==='object'&&'status' in error&&typeof error.status==='number'?practiceStimulusConflict(error.status,error):undefined;
 if(!conflict)return 'Вариант не собран. Для каждого выбранного номера нужны задачи с учётом банка и сложности. Проверьте фильтры и количество или повторите запрос.';
 const n=conflict.numbers;
 const label=n?' (№ '+(n.every((value,i)=>i===0||value===n[i-1]+1)?n[0]+'–'+n[n.length-1]:n.join(', '))+')':'';
 if(conflict.reason==='ambiguous_selections')return 'Не удалось собрать задания с общим условием'+label+'. Для такого блока выберите по одному заданию каждого нужного номера, не повторяя номер через разные темы.';
 if(conflict.reason==='no_compatible_family')return 'Не найден совместимый набор заданий с общим условием'+label+'. Измените банк, тему или сложность либо оставьте один номер для отдельной тренировки.';
 return 'Не удалось собрать задания с общим условием'+label+'. Проверьте выбранные номера, банк, тему и сложность либо оставьте один номер для отдельной тренировки.';
}
export const practiceAnswerLimit=(kind:Task['answerKind'])=>kind==='manual'?8000:1000;
export const practiceAnswerForCheck=(kind:Task['answerKind'],answer:string)=>kind==='manual'?answer:answer.trim();
export type TaskSolution={answer:{kind:Task['answerKind'];accepted:string[];choices:string[]};solutions:{title:string|null;blocks:Block[]}[]};
export type Variant=Track&{id:string;title:string;bankId:string|null;year:number|null;difficulty:string|null;taskCount:number;personal:boolean;minutes:number|null;collectionId:string|null;collectionTitle:string|null};
export type VariantDetail=Variant&{tasks:TaskRef[]};
export type Skill=Track&{id:string;title:string;category:string;taskCount:number};
export type SkillDetail=Skill&{theory:Block[];tasks:TaskRef[];practiceTasks:TaskRef[]};
export type Selection={number:number;topic?:string;subtopic?:string;count:number};
export type VariantInput=Track&{id:string;title:string;selections:Selection[];bankId?:string;difficulty?:string;minutes?:number};
export type Page<T>={items:T[];total:number;offset:number;limit:number};
export type PracticeQuery=Partial<Track>&{number?:number;topic?:string;subtopic?:string;bankId?:string;difficulty?:string;search?:string;category?:string;collectionId?:string;offset?:number;limit?:number};
export type AssetRef=({kind:'task';id:string;revision:number;assetId:string}|{kind:'skill';id:string;assetId:string})&{attachment?:true|'ods'};
export type PracticeTransport={request:(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;readAsset:(asset:AssetRef,signal:AbortSignal)=>Promise<Blob>};
const invalid=()=>new Error('Сервер вернул несовместимые данные банка задач.');
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:(()=>{throw invalid();})();
const string=(x:unknown,max=300):string=>typeof x==='string'&&x.trim()&&x.length<=max?x:(()=>{throw invalid();})();
const nullable=(x:unknown,max=300):string|null=>x==null||x===''?null:string(x,max);
const integer=(x:unknown,min:number,max:number):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max?x:(()=>{throw invalid();})();
const maybeInt=(x:unknown,min:number,max:number):number|null=>x==null?null:integer(x,min,max);
const id=(x:unknown):string=>typeof x==='string'&&validStudioMediaId(x)?x:(()=>{throw invalid();})();
const safeAttachmentName=(x:unknown):string=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}\.(?:txt|ods)$/.test(x)&&!x.includes('..')&&!x.slice(0,-4).endsWith(' ')?x:(()=>{throw invalid();})();
const assetId=(x:unknown):string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x:(()=>{throw invalid();})();
const array=<T>(x:unknown,max:number,read:(v:unknown)=>T):T[]=>Array.isArray(x)&&x.length<=max?x.map(read):(()=>{throw invalid();})();
const bool=(x:unknown):boolean=>typeof x==='boolean'?x:(()=>{throw invalid();})();
const difficulty=(x:unknown):string|null=>typeof x==='number'?String(integer(x,1,5)):nullable(x,80);
const track=(x:unknown):Track=>{const o=obj(x);return {exam:string(o.exam,120),subject:string(o.subject,160)};};
const bank=(x:unknown):Bank=>{const o=obj(x);return {id:string(o.id,160),title:string(o.title)};};
const topic=(x:unknown):Topic=>{const o=obj(x);return {...track(x),number:integer(o.number,1,1000),topic:string(o.topic),subtopic:nullable(o.subtopic),count:integer(o.count,0,10_000_000)};};
const ref=(x:unknown):TaskRef=>{const o=obj(x);return {id:id(o.id),revision:integer(o.revision,1,Number.MAX_SAFE_INTEGER)};};
const answerKind=(x:unknown):Task['answerKind']=>x==='exact'||x==='choice'||x==='manual'?x:(()=>{throw invalid();})();
function block(x:unknown):Block{const o=obj(x);switch(o.type){case 'text':return {type:'text',text:typeof o.text==='string'&&o.text.length<=100_000?o.text:(()=>{throw invalid();})()};case 'math':return {type:'math',latex:string(o.latex,8000),...(o.display===true?{display:true}:{})};case 'image':return {type:'image',assetId:assetId(o.assetId),...(typeof o.alt==='string'?{alt:o.alt.slice(0,200)}:{})};case 'attachment':return {type:'attachment',assetId:assetId(o.assetId),alt:safeAttachmentName(o.alt)};default:throw invalid();}}
// Match the existing server import admission contract (1024 blocks per section).
const blocks=(x:unknown)=>array(x,1024,block);
const texts=(x:unknown)=>x==null?[]:array(x,100,v=>string(v,3000));
export function parseCatalog(x:unknown):Catalog{const o=obj(x);return {tracks:array(o.tracks,100,track),banks:array(o.banks,300,bank),topics:array(o.topics,30_000,topic),difficulties:o.difficulties==null?[]:array(o.difficulties,100,v=>string(v,80)),variantCollections:o.variantCollections==null?[]:array(o.variantCollections,1000,v=>{const r=obj(v);return {...track(v),bankId:nullable(r.bankId),collectionId:nullable(r.collectionId),title:string(r.title),count:integer(r.count,0,10_000_000)};}),skillCategories:o.skillCategories==null?[]:array(o.skillCategories,1000,v=>{const r=obj(v);return {...track(v),category:string(r.category),count:integer(r.count,0,10_000_000)};})};}
export function parseTask(x:unknown):Task{const o=obj(x);return {...ref(x),...track(x),sourceId:string(o.sourceId,500),number:integer(o.number,1,1000),topic:string(o.topic),subtopic:nullable(o.subtopic),familyId:nullable(o.familyId,160),difficulty:difficulty(o.difficulty),banks:array(o.banks,200,x=>{const b=obj(x);return {bankId:string(b.bankId,160),title:string(b.title),sourceRef:nullable(b.sourceRef,1000),year:maybeInt(b.year,1900,2100)};}),statement:blocks(o.statement),answerKind:answerKind(o.answerKind),choices:texts(o.choices)};}
export function parseSolution(x:unknown):TaskSolution{const o=obj(x),a=obj(o.answer);return {answer:{kind:answerKind(a.kind),accepted:texts(a.accepted),choices:texts(a.choices)},solutions:array(o.solutions,100,v=>{const s=obj(v);return {title:nullable(s.title),blocks:blocks(s.blocks)};})};}
const variant=(x:unknown):Variant=>{const o=obj(x);return {...track(x),id:id(o.id),title:string(o.title),bankId:nullable(o.bankId,160),year:maybeInt(o.year,1900,2100),difficulty:difficulty(o.difficulty),taskCount:integer(o.taskCount,0,500),personal:bool(o.personal),minutes:maybeInt(o.minutes,1,600),collectionId:nullable(o.collectionId),collectionTitle:nullable(o.collectionTitle)};};
const variantDetail=(x:unknown):VariantDetail=>{const o=obj(x),v=variant(x),tasks=array(o.tasks,500,ref);if(v.taskCount!==tasks.length)throw invalid();return {...v,tasks};};
const skill=(x:unknown):Skill=>{const o=obj(x);return {...track(x),id:id(o.id),title:string(o.title),category:string(o.category),taskCount:integer(o.taskCount,0,10000)};};
const skillDetail=(x:unknown):SkillDetail=>{const o=obj(x),s=skill(x),tasks=array(o.tasks,10000,ref);if(s.taskCount!==tasks.length)throw invalid();const practiceTasks=o.practiceTasks===undefined?[]:array(o.practiceTasks,10,ref);if(new Set(practiceTasks.map(t=>t.id)).size!==practiceTasks.length)throw invalid();return {...s,theory:blocks(o.theory),tasks,practiceTasks};};
const page=<T>(x:unknown,read:(v:unknown)=>T):Page<T>=>{const o=obj(x),limit=integer(o.limit,1,500),offset=integer(o.offset,0,10_000_000),total=integer(o.total,0,10_000_000),items=array(o.items,limit,read);if(items.length>Math.max(0,total-offset))throw invalid();return {items,total,offset,limit};};
const query=(q:PracticeQuery)=>{const p=new URLSearchParams();for(const [k,v] of Object.entries(q)){if(v!==undefined&&v!=='')p.set(k,String(v));}return p.size?'?'+p.toString():'';};
export const practiceAttachmentKind=(name:string):true|'ods'=>safeAttachmentName(name).endsWith('.ods')?'ods':true;
export const practiceAssetAccept=(attachment?:true|'ods')=>attachment==='ods'?practiceOdsMime:attachment===true?'text/plain':'image/png,image/jpeg';
export const taskPath=(t:TaskRef)=>'practice/tasks/'+id(t.id)+'?revision='+integer(t.revision,1,Number.MAX_SAFE_INTEGER);
/** Exact revision only; never consume a URL provided by external task content. */
export function practiceAssetPath(asset:AssetRef){return asset.kind==='task'?'practice/tasks/'+id(asset.id)+'/assets/'+assetId(asset.assetId)+'?revision='+integer(asset.revision,1,Number.MAX_SAFE_INTEGER):'practice/skills/'+id(asset.id)+'/assets/'+assetId(asset.assetId);}
// Keep a single cabinet's image reads below the server's four-request
// concurrency limit; leave capacity for other sessions and ordinary file reads.
// Queued and in-flight work retain the same authenticated transport and signal.
function boundedPracticeAssets(read:PracticeTransport['readAsset']){
 const waiting:(()=>void)[]=[];let active=0;
 const pump=()=>{while(active<2&&waiting.length)waiting.shift()!();};
 return (asset:AssetRef,signal:AbortSignal):Promise<Blob>=>new Promise((resolve,reject)=>{
  const abortReason=()=>signal.reason??new DOMException('Aborted','AbortError');
  if(signal.aborted){reject(abortReason());return;}
  let pending=true;
  const cancel=()=>{if(!pending)return;pending=false;const index=waiting.indexOf(start);if(index>=0)waiting.splice(index,1);reject(abortReason());};
  const start=()=>{if(!pending)return;pending=false;signal.removeEventListener('abort',cancel);
   if(signal.aborted){reject(abortReason());return;}
   active++;Promise.resolve().then(()=>{signal.throwIfAborted();return read(asset,signal);}).then(resolve,reject).finally(()=>{active--;pump();});
  };
  signal.addEventListener('abort',cancel,{once:true});waiting.push(start);pump();
 });
}
export function createPracticeApi(transport:PracticeTransport){
 const readAsset=boundedPracticeAssets((asset,signal)=>transport.readAsset(asset,signal));
 const get=(path:string,signal:AbortSignal)=>transport.request(path,{signal});
 const post=(path:string,body:object,signal?:AbortSignal)=>transport.request(path,{body,signal});
 return {
  catalog:async(signal:AbortSignal)=>parseCatalog(await get('practice/catalog',signal)),
  tasks:async(q:PracticeQuery,signal:AbortSignal)=>page(await get('practice/tasks'+query(q),signal),parseTask),
  task:async(t:TaskRef,signal:AbortSignal)=>{const result=parseTask(await get(taskPath(t),signal));if(result.id!==t.id||result.revision!==t.revision)throw invalid();return result;},
  solution:async(t:TaskRef,signal:AbortSignal)=>parseSolution(await get('practice/tasks/'+id(t.id)+'/solution?revision='+integer(t.revision,1,Number.MAX_SAFE_INTEGER),signal)),
  check:async(t:TaskRef,answer:string,signal:AbortSignal)=>{const o=obj(await post('practice/tasks/'+id(t.id)+'/check',{revision:integer(t.revision,1,Number.MAX_SAFE_INTEGER),answer},signal));const kind=answerKind(o.kind);if(kind==='manual'?o.correct!==null:typeof o.correct!=='boolean')throw invalid();return {kind,correct:o.correct as boolean|null};},
  variants:async(q:PracticeQuery,signal:AbortSignal)=>page(await get('practice/variants'+query(q),signal),variant),
  variant:async(key:string,signal:AbortSignal)=>{const v=variantDetail(await get('practice/variants/'+id(key),signal));if(v.id!==key)throw invalid();return v;},
  createVariant:async(input:VariantInput,signal:AbortSignal)=>{const result=variantDetail(await post('practice/variants',input,signal));if(result.id!==input.id||!result.personal)throw invalid();return result;},
  skills:async(q:PracticeQuery,signal:AbortSignal)=>page(await get('practice/skills'+query(q),signal),skill),
  skill:async(key:string,signal:AbortSignal)=>{const result=skillDetail(await get('practice/skills/'+id(key),signal));if(result.id!==key)throw invalid();return result;},
  asset:readAsset,
 };
}
export type PracticeApi=ReturnType<typeof createPracticeApi>;
// A narrow allow-list for the existing student session owner. Reject malformed or duplicate query keys.
export function isPracticeRead(path:string){if(path.length>2500||path.includes('#')||path.includes('\\'))return false;const [p,q,...rest]=path.split('?');if(rest.length)return false;
 const params=new URLSearchParams(q);if(new Set(params.keys()).size!==[...params.keys()].length)return false;
 const validKeys=(keys:string[])=>[...params].every(([k,v])=>keys.includes(k)&&v.length<=500);
 const revision=()=>params.size<=1&&validKeys(['revision'])&&(params.size===0||/^[1-9]\d{0,14}$/.test(params.get('revision')??''));
 if(p==='practice/catalog')return !q;
 if(p==='practice/tasks')return validKeys(['exam','subject','number','topic','subtopic','bankId','difficulty','search','offset','limit']);
 if(p==='practice/variants')return validKeys(['exam','subject','bankId','difficulty','search','offset','limit','collectionId']);
 if(p==='practice/skills')return validKeys(['exam','subject','category','search','offset','limit']);
 const m=p.match(/^practice\/(tasks|variants|skills)\/([a-f0-9-]{36})(\/solution)?$/i);
 return !!m&&validStudioMediaId(m[2])&&(m[1]==='tasks'?revision():!m[3]&&!q);
}
export function isPracticeWrite(path:string){if(path==='practice/variants')return true;const m=path.match(/^practice\/tasks\/([a-f0-9-]{36})\/check$/i);return !!m&&validStudioMediaId(m[1]);}
/** The requested block fixes its media class; text is always a download. */
export function readPracticeMediaResponse(response:Response,signal:AbortSignal,hash:string,attachment:boolean|'ods'=false):Promise<Blob>{
 if(attachment==='ods')return readPracticeOdsResponse(response,signal,assetId(hash));
 const type=response.headers.get('content-type')?.split(';')[0].trim();
 if(attachment?type!=='text/plain':type!=='image/png'&&type!=='image/jpeg'){void response.body?.cancel().catch(()=>{});return Promise.reject(Error('Формат материала недоступен.'));}
 return readVerifiedMediaResponse(response,type as 'image/png'|'image/jpeg'|'text/plain',signal,assetId(hash));
}
