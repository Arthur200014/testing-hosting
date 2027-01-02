import {bankIdLimit,validPracticeBankId,invalid,integer,id,assetId,safeAttachmentName,practiceStimulusConflict,practiceAssetPath,practiceAttachmentKind,practiceAssetAccept,readPracticeMediaResponse,isPracticeRead,isPracticeWrite,type TaskRef,type AssetRef} from './practice-transport';
export {practiceStimulusConflict,practiceAssetPath,practiceAttachmentKind,practiceAssetAccept,readPracticeMediaResponse,isPracticeRead,isPracticeWrite,type TaskRef,type AssetRef} from './practice-transport';
import {parseOrderedTableSpec,validateOrderedTable,type OrderedTableSpec,type OrderedTableRows} from './practice-ordered-table';

export type PracticeRole='teacher'|'student';
export type Block={type:'text';text:string}|{type:'math';latex:string;display?:boolean}|{type:'image';assetId:string;alt?:string}|{type:'attachment';assetId:string;alt:string};
export type Track={exam:string;subject:string};
export type Topic=Track&{number:number;topic:string;subtopic:string|null;count:number};
export type Bank={id:string;title:string};
export type BankAvailability=Track&{total:number;selectedTotal:number;banks:(Bank&{groupId:string;count:number})[];groups:(Bank&{bankIds:string[];count:number})[];relatedSource:{exam:string;title:string;count:number}|null};
export type Catalog={tracks:Track[];banks:Bank[];topics:Topic[];difficulties:string[];variantCollections:(Track&{bankId:string|null;collectionId:string|null;title:string;count:number})[];skillCategories:(Track&{category:string;count:number})[]};
export type Task=TaskRef&Track&{sourceId:string;number:number;topic:string;subtopic:string|null;familyId:string|null;stimulusId?:string;stimulusPosition?:number;provider?:string;difficulty:string|null;banks:{bankId:string;title:string;sourceRef:string|null;year:number|null}[];statement:Block[];answerKind:'exact'|'choice'|'manual'|'ordered-table';choices:string[];answerSpec?:OrderedTableSpec;maximumPoints?:number};
export function practiceVariantErrorMessage(error:unknown):string{
 const conflict=error!==null&&typeof error==='object'&&'status' in error&&typeof error.status==='number'?practiceStimulusConflict(error.status,error):undefined;
 if(!conflict)return 'Вариант не собран. Для каждого выбранного номера нужны задачи с учётом банка и сложности. Проверьте фильтры и количество или повторите запрос.';
 const n=conflict.numbers;
 const label=n?' (№ '+(n.every((value,i)=>i===0||value===n[i-1]+1)?n[0]+'–'+n[n.length-1]:n.join(', '))+')':'';
 if(conflict.reason==='ambiguous_selections')return 'Не удалось собрать задания с общим условием'+label+'. Для такого блока выберите по одному заданию каждого нужного номера, не повторяя номер через разные темы.';
 if(conflict.reason==='no_compatible_family')return 'Не найден совместимый набор заданий с общим условием'+label+'. Измените банки, тему или сложность либо оставьте один номер для отдельной тренировки.';
 return 'Не удалось собрать задания с общим условием'+label+'. Проверьте выбранные номера, банки, тему и сложность либо оставьте один номер для отдельной тренировки.';
}
export const practiceAnswerLimit=(kind:Task['answerKind'])=>kind==='manual'?8000:1000;
export const practiceAnswerForCheck=(kind:Task['answerKind'],answer:string)=>kind==='manual'?answer:answer.trim();
export type TaskSolution={answer:{kind:'exact'|'choice'|'manual';accepted:string[];choices:string[]}|{kind:'ordered-table';spec:OrderedTableSpec;acceptedTables:OrderedTableRows[]};solutions:{title:string|null;blocks:Block[]}[]};
export type Variant=Track&{id:string;title:string;bankId:string|null;year:number|null;difficulty:string|null;taskCount:number;personal:boolean;minutes:number|null;collectionId:string|null;collectionTitle:string|null;maximumPoints?:number};
export type VariantDetail=Variant&{tasks:TaskRef[]};
export type Skill=Track&{id:string;title:string;category:string;taskCount:number};
export type SkillTrainerId='absolute-logs'|'probability-moments';
export type SkillDetail=Skill&{theory:Block[];tasks:TaskRef[];practiceTasks:TaskRef[];nativeTrainerId:SkillTrainerId|null};
export type Selection={number:number;topic?:string;subtopic?:string;count:number};
export type VariantInput=Track&{id:string;title:string;selections:Selection[];bankId?:string;bankIds?:readonly string[];difficulty?:string;minutes?:number};
export type Page<T>={items:T[];total:number;offset:number;limit:number};
export type AttemptResult={total:number;answered:number;correct:number;incorrect:number;manual:number;unchecked:number};
export type AttemptSummary={id:string;title:string;variantId:string|null;minutes:number|null;index:number;version:number;status:'in_progress'|'completed';createdAt:string;updatedAt:string;completedAt:string|null;result:AttemptResult};
export type AttemptAnswer={position:number;answer?:string;rows?:OrderedTableRows;correct:boolean|null;kind:Task['answerKind']|null;checked:boolean};
export type AttemptDetail=AttemptSummary&{tasks:TaskRef[];answers:AttemptAnswer[]};
export type AttemptInput={id:string;title:string;tasks:TaskRef[];minutes?:number;variantId?:string};
export type AttemptSave={version:number;index:number;position?:number;answer?:string;rows?:OrderedTableRows;check?:boolean};
export type PracticeQuery=Partial<Track>&{number?:number;topic?:string;subtopic?:string;bankId?:string;bankIds?:readonly string[];difficulty?:string;search?:string;category?:string;collectionId?:string;offset?:number;limit?:number;includeRelatedProfile?:boolean};
export type PracticeTransport={request:(path:string,opts:{body?:object;signal?:AbortSignal})=>Promise<unknown>;readAsset:(asset:AssetRef,signal:AbortSignal)=>Promise<Blob>};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:(()=>{throw invalid();})();
const string=(x:unknown,max=300):string=>typeof x==='string'&&x.trim()&&x.length<=max?x:(()=>{throw invalid();})();
const nullable=(x:unknown,max=300):string|null=>x==null||x===''?null:string(x,max);
const maybeInt=(x:unknown,min:number,max:number):number|null=>x==null?null:integer(x,min,max);
const array=<T>(x:unknown,max:number,read:(v:unknown)=>T):T[]=>Array.isArray(x)&&x.length<=max?x.map(read):(()=>{throw invalid();})();
const bool=(x:unknown):boolean=>typeof x==='boolean'?x:(()=>{throw invalid();})();
const difficulty=(x:unknown):string|null=>typeof x==='number'?String(integer(x,1,5)):nullable(x,80);
const track=(x:unknown):Track=>{const o=obj(x);return {exam:string(o.exam,120),subject:string(o.subject,160)};};
const bank=(x:unknown):Bank=>{const o=obj(x);return {id:string(o.id,160),title:string(o.title)};};
const topic=(x:unknown):Topic=>{const o=obj(x);return {...track(x),number:integer(o.number,1,1000),topic:string(o.topic),subtopic:nullable(o.subtopic),count:integer(o.count,0,10_000_000)};};
const ref=(x:unknown):TaskRef=>{const o=obj(x);return {id:id(o.id),revision:integer(o.revision,1,Number.MAX_SAFE_INTEGER),...(o.placementId!=null?{placementId:id(o.placementId)}:{})};};
const answerKind=(x:unknown):Task['answerKind']=>x==='exact'||x==='choice'||x==='manual'||x==='ordered-table'?x:(()=>{throw invalid();})();
function block(x:unknown):Block{const o=obj(x);switch(o.type){case 'text':return {type:'text',text:typeof o.text==='string'&&o.text.length<=100_000?o.text:(()=>{throw invalid();})()};case 'math':return {type:'math',latex:string(o.latex,8000),...(o.display===true?{display:true}:{})};case 'image':return {type:'image',assetId:assetId(o.assetId),...(typeof o.alt==='string'?{alt:o.alt.slice(0,200)}:{})};case 'attachment':return {type:'attachment',assetId:assetId(o.assetId),alt:safeAttachmentName(o.alt)};default:throw invalid();}}
// Match the existing server import admission contract (1024 blocks per section).
const blocks=(x:unknown)=>array(x,1024,block);
const texts=(x:unknown)=>x==null?[]:array(x,100,v=>string(v,3000));
export function parseCatalog(x:unknown):Catalog{const o=obj(x);return {tracks:array(o.tracks,100,track),banks:array(o.banks,300,bank),topics:array(o.topics,30_000,topic),difficulties:o.difficulties==null?[]:array(o.difficulties,100,v=>string(v,80)),variantCollections:o.variantCollections==null?[]:array(o.variantCollections,1000,v=>{const r=obj(v);return {...track(v),bankId:nullable(r.bankId),collectionId:nullable(r.collectionId),title:string(r.title),count:integer(r.count,0,10_000_000)};}),skillCategories:o.skillCategories==null?[]:array(o.skillCategories,1000,v=>{const r=obj(v);return {...track(v),category:string(r.category),count:integer(r.count,0,10_000_000)};})};}
export function parseTask(x:unknown):Task{const o=obj(x),kind=answerKind(o.answerKind);
 // Never admit a solution into the public task shell.
 if('acceptedTables' in o||'accepted' in o||'answer' in o)throw invalid();
 const spec=kind==='ordered-table'?parseOrderedTableSpec(o.answerSpec):undefined;
 if(kind==='ordered-table'?!spec:o.answerSpec!=null)throw invalid();
 const choices=texts(o.choices);if(kind==='ordered-table'&&choices.length)throw invalid();
 const number=integer(o.number,1,1000),maximumPoints=maybeInt(o.maximumPoints,1,2);if(maximumPoints!==null&&(o.exam!=='ОГЭ'||o.subject!=='Математика'||number>25||maximumPoints!==(number<=19?1:2)))throw invalid();
 return {...ref(x),...track(x),sourceId:string(o.sourceId,500),number,topic:string(o.topic),subtopic:nullable(o.subtopic),familyId:nullable(o.familyId,160),...(o.stimulusId!=null?{stimulusId:string(o.stimulusId,300)}:{}),...(o.stimulusPosition!=null?{stimulusPosition:integer(o.stimulusPosition,1,1000)}:{}),...(o.provider!=null?{provider:string(o.provider,160)}:{}),difficulty:difficulty(o.difficulty),banks:array(o.banks,200,x=>{const b=obj(x);return {bankId:string(b.bankId,160),title:string(b.title),sourceRef:nullable(b.sourceRef,1000),year:maybeInt(b.year,1900,2100)};}),statement:blocks(o.statement),answerKind:kind,choices,...(spec?{answerSpec:spec}:{}),...(maximumPoints!==null?{maximumPoints}:{})};}
export function parseSolution(x:unknown):TaskSolution{const o=obj(x),a=obj(o.answer),kind=answerKind(a.kind);
 let answer:TaskSolution['answer'];
 if(kind==='ordered-table'){
  const spec=parseOrderedTableSpec(a.spec);if(!spec||a.accepted!=null||a.choices!=null)throw invalid();
  const acceptedTables=array(a.acceptedTables,16,v=>{const result=validateOrderedTable(spec,v);if(!result.rows||!Array.isArray(v)||result.rows.length!==v.length)throw invalid();return result.rows;});
  if(!acceptedTables.length)throw invalid();answer={kind,spec,acceptedTables};
 }else{if(a.spec!=null||a.acceptedTables!=null)throw invalid();answer={kind,accepted:texts(a.accepted),choices:texts(a.choices)};}
 return {answer,solutions:array(o.solutions,100,v=>{const s=obj(v);return {title:nullable(s.title),blocks:blocks(s.blocks)};})};}
const variant=(x:unknown):Variant=>{const o=obj(x),maximumPoints=maybeInt(o.maximumPoints,1,31);if(maximumPoints!==null&&(o.exam!=='ОГЭ'||o.subject!=='Математика'||o.taskCount!==25||o.minutes!==235||maximumPoints!==31))throw invalid();return {...track(x),id:id(o.id),title:string(o.title),bankId:nullable(o.bankId,160),year:maybeInt(o.year,1900,2100),difficulty:difficulty(o.difficulty),taskCount:integer(o.taskCount,0,500),personal:bool(o.personal),minutes:maybeInt(o.minutes,1,600),collectionId:nullable(o.collectionId),collectionTitle:nullable(o.collectionTitle),...(maximumPoints!==null?{maximumPoints}:{})};};
const variantDetail=(x:unknown):VariantDetail=>{const o=obj(x),v=variant(x),tasks=array(o.tasks,500,ref);if(v.taskCount!==tasks.length)throw invalid();return {...v,tasks};};
const skill=(x:unknown):Skill=>{const o=obj(x);return {...track(x),id:id(o.id),title:string(o.title),category:string(o.category),taskCount:integer(o.taskCount,0,10000)};};
const skillDetail=(x:unknown):SkillDetail=>{const o=obj(x),s=skill(x),tasks=array(o.tasks,10000,ref);if(s.taskCount!==tasks.length)throw invalid();const practiceTasks=o.practiceTasks===undefined?[]:array(o.practiceTasks,10,ref);if(new Set(practiceTasks.map(t=>t.id)).size!==practiceTasks.length)throw invalid();const nativeTrainerId=o.nativeTrainerId==='absolute-logs'||o.nativeTrainerId==='probability-moments'?o.nativeTrainerId:null;return {...s,theory:blocks(o.theory),tasks,practiceTasks,nativeTrainerId};};
const page=<T>(x:unknown,read:(v:unknown)=>T):Page<T>=>{const o=obj(x),limit=integer(o.limit,1,500),offset=integer(o.offset,0,10_000_000),total=integer(o.total,0,10_000_000),items=array(o.items,limit,read);if(items.length>Math.max(0,total-offset))throw invalid();return {items,total,offset,limit};};
const attemptDate=(value:unknown)=>{const v=string(value,50);if(!Number.isFinite(Date.parse(v)))throw invalid();return v;};
export function parseAttemptSummary(x:unknown):AttemptSummary{
 const o=obj(x),r=obj(o.result),total=integer(r.total,1,500),result={total,answered:integer(r.answered,0,total),correct:integer(r.correct,0,total),incorrect:integer(r.incorrect,0,total),manual:integer(r.manual,0,total),unchecked:integer(r.unchecked,0,total)};
 if(result.correct+result.incorrect+result.manual+result.unchecked!==result.answered||o.status!=='in_progress'&&o.status!=='completed')throw invalid();
 const createdAt=attemptDate(o.createdAt),updatedAt=attemptDate(o.updatedAt),completedAt=o.completedAt==null?null:attemptDate(o.completedAt);
 if((o.status==='completed')!==!!completedAt)throw invalid();
 return {id:id(o.id),title:string(o.title,300),variantId:o.variantId==null?null:id(o.variantId),minutes:maybeInt(o.minutes,1,1440),index:integer(o.index,0,total-1),version:integer(o.version,0,Number.MAX_SAFE_INTEGER),status:o.status,createdAt,updatedAt,completedAt,result};
}
export function parseAttempt(x:unknown):AttemptDetail{
 const o=obj(x),summary=parseAttemptSummary(x),tasks=array(o.tasks,500,ref);
 if(tasks.length!==summary.result.total)throw invalid();
 const answers=array(o.answers,500,v=>{const a=obj(v),position=integer(a.position,0,tasks.length-1),kind=a.kind==null?null:answerKind(a.kind),checked=bool(a.checked),correct=a.correct==null?null:bool(a.correct);
 const answer=a.answer==null?undefined:typeof a.answer==='string'&&a.answer.length<=8000?a.answer:(()=>{throw invalid();})();
 const rows=a.rows==null?undefined:array(a.rows,50,row=>array(row,8,c=>typeof c==='string'&&c.length<=128?c:(()=>{throw invalid();})()));
 if(answer!==undefined&&rows!==undefined||!checked&&correct!==null||correct!==null&&kind==='manual')throw invalid();
 return {position,kind,checked,correct,...(answer!==undefined?{answer}:{}),...(rows!==undefined?{rows}:{})};});
 if(new Set(answers.map(a=>a.position)).size!==answers.length)throw invalid();
 return {...summary,tasks,answers};
}
function appendBanks(p:URLSearchParams,ids:readonly string[]){if(ids.length>bankIdLimit||ids.some(v=>!validPracticeBankId(v)))throw invalid();for(const id of new Set(ids.map(v=>v.trim()).sort()))p.append('bankIds',id);}
const query=(q:PracticeQuery)=>{const p=new URLSearchParams();for(const [k,v] of Object.entries(q)){if(k==='bankIds'){if(Array.isArray(v))appendBanks(p,v);else if(v!==undefined)throw invalid();}else if(v!==undefined&&v!=='')p.set(k,String(v));}return p.size?'?'+p.toString():'';};
const pinQuery=(t:TaskRef)=>'?revision='+integer(t.revision,1,Number.MAX_SAFE_INTEGER)+(t.placementId!==undefined?'&placementId='+id(t.placementId):'');
export const taskPath=(t:TaskRef)=>'practice/tasks/'+id(t.id)+pinQuery(t);
export const taskRefKey=(t:TaskRef)=>t.id+'/'+t.revision+(t.placementId?'/'+t.placementId:'');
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
  catalog:async(signal:AbortSignal,bankIds?:readonly string[])=>parseCatalog(await get('practice/catalog'+query({bankIds}),signal)),
  tasks:async(q:PracticeQuery,signal:AbortSignal)=>page(await get('practice/tasks'+query(q),signal),parseTask),
  // Teacher constructor only. Student transport deliberately does not admit
  // provider/stimulus query keys. Server authorization remains authoritative.
  linkedFamily:async(anchor:Task,bankFilter:string|readonly string[]|undefined,signal:AbortSignal)=>{
   const bankId=typeof bankFilter==='string'?bankFilter:undefined,bankIds=Array.isArray(bankFilter)?bankFilter:[],selected=bankId?[bankId]:bankIds;
   const provider=anchor.provider,stimulusId=anchor.stimulusId,project=provider==='user-provided-pdf'&&stimulusId==='fipi-oge-project-2027-shared-tyres-175-70-R12';
   const safe=(v:string|undefined,max:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u001f\u007f-\u009f]/.test(v);
   if(anchor.placementId&&!project||anchor.exam!=='ОГЭ'||anchor.subject!=='Математика'||anchor.number<1||anchor.number>5||anchor.stimulusPosition!==anchor.number||!safe(provider,100)||!safe(stimulusId,300)||bankId!==undefined&&!safe(bankId,120))throw invalid();
   const params=new URLSearchParams({exam:'ОГЭ',subject:'Математика',provider:provider!,stimulusId:stimulusId!,offset:'0',limit:'5'});
   if(bankId)params.set('bankId',bankId);else appendBanks(params,bankIds);
   const result=page(await get('practice/tasks?'+params.toString(),signal),parseTask);
   if(result.total!==5||result.items.length!==5||result.offset!==0||result.limit!==5||new Set(result.items.map(t=>t.id)).size!==5||
      result.items.some((t,i)=>!!t.placementId&&!project||t.exam!=='ОГЭ'||t.subject!=='Математика'||t.provider!==provider||t.stimulusId!==stimulusId||t.number!==i+1||t.stimulusPosition!==i+1||Boolean(selected.length&&!t.banks.some(b=>selected.includes(b.bankId))))||
      project&&result.items.some(t=>t.number===4?!!t.placementId:!t.placementId)||
      !result.items.some(t=>taskRefKey(t)===taskRefKey(anchor)))throw invalid();
   return result.items;
  },
  task:async(t:TaskRef,signal:AbortSignal)=>{const result=parseTask(await get(taskPath(t),signal));if(taskRefKey(result)!==taskRefKey(t))throw invalid();return result;},
  solution:async(t:TaskRef,signal:AbortSignal)=>parseSolution(await get('practice/tasks/'+id(t.id)+'/solution'+pinQuery(t),signal)),
  check:async(t:TaskRef&Partial<Pick<Task,'answerKind'|'answerSpec'>>,answer:string|OrderedTableRows,signal:AbortSignal)=>{
   const revision=integer(t.revision,1,Number.MAX_SAFE_INTEGER);
   let body:{revision:number;answer:string}|{revision:number;rows:OrderedTableRows};
   if(t.answerKind==='ordered-table'){
    const spec=parseOrderedTableSpec(t.answerSpec);if(!spec)throw invalid();
    const result=validateOrderedTable(spec,answer);if(!result.rows)throw invalid();body={revision,rows:result.rows};
   }else{if(typeof answer!=='string')throw invalid();body={revision,answer};}
   const o=obj(await post('practice/tasks/'+id(t.id)+'/check',t.placementId!==undefined?{...body,placementId:id(t.placementId)}:body,signal)),kind=answerKind(o.kind);
   if(t.answerKind&&t.answerKind!==kind||(kind==='manual'?o.correct!==null:typeof o.correct!=='boolean')||'acceptedTables' in o)throw invalid();
   return {kind,correct:o.correct as boolean|null};},
  variants:async(q:PracticeQuery,signal:AbortSignal)=>page(await get('practice/variants'+query(q),signal),variant),
  variant:async(key:string,signal:AbortSignal)=>{const v=variantDetail(await get('practice/variants/'+id(key),signal));if(v.id!==key)throw invalid();return v;},
  createVariant:async(input:VariantInput,signal:AbortSignal)=>{const result=variantDetail(await post('practice/variants',input,signal));if(result.id!==input.id||!result.personal||result.tasks.some(t=>t.placementId)&&new Set(result.tasks.map(t=>t.id)).size!==result.tasks.length)throw invalid();return result;},
  skills:async(q:PracticeQuery,signal:AbortSignal)=>page(await get('practice/skills'+query(q),signal),skill),
  skill:async(key:string,signal:AbortSignal)=>{const result=skillDetail(await get('practice/skills/'+id(key),signal));if(result.id!==key)throw invalid();return result;},
  attempts:async(offset:number,signal:AbortSignal)=>page(await get('practice/attempts?offset='+integer(offset,0,10_000_000)+'&limit=30',signal),parseAttemptSummary),
  attempt:async(key:string,signal:AbortSignal)=>{const result=parseAttempt(await get('practice/attempts/'+id(key),signal));if(result.id!==key)throw invalid();return result;},
  createAttempt:async(input:AttemptInput,signal?:AbortSignal)=>{const result=parseAttempt(await post('practice/attempts',input,signal));if(result.id!==input.id||result.tasks.length!==input.tasks.length||result.tasks.some((t,i)=>taskRefKey(t)!==taskRefKey(input.tasks[i])))throw invalid();return result;},
  saveAttempt:async(key:string,input:AttemptSave,signal?:AbortSignal)=>{const result=parseAttempt(await post('practice/attempts/'+id(key)+'/save',input,signal));if(result.id!==key||result.version<input.version)throw invalid();return result;},
  finishAttempt:async(key:string,version:number,signal?:AbortSignal)=>{const result=parseAttempt(await post('practice/attempts/'+id(key)+'/finish',{version},signal));if(result.id!==key||result.status!=='completed')throw invalid();return result;},
  asset:readAsset,
 };
}
export type PracticeApi=ReturnType<typeof createPracticeApi>;
