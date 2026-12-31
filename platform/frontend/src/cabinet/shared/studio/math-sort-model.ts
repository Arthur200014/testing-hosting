/** Version 1 mathematical sorting. Author keys never appear in student state. */
export type SortMode='all'|'one-of';
export type SortCard={id:string;label:string};
export type SortBucket=SortCard&{criterion:string};
export type SortCorrection={prompt:string;choices:SortCard[];correctChoiceId:string;hint:string;explanation:string};
export type SortRule={cardId:string;acceptedPlacements:string[][];hint:string;explanation:string;correction:SortCorrection};
export type SortConfig={title:string;instruction:string;mode:SortMode;buckets:SortBucket[];cards:SortCard[]};
export type SortRubric={rules:SortRule[];explanation:string};
export type SortPublicConfig={title:string;mode:SortMode;cardCount:number;bucketCount:number};
export type StudioMathSort={id:string;type:'math-sort';version:1;config:SortConfig;rubric:SortRubric};
export type StudioVisibleMathSort={id:string;type:'math-sort';version:1;config:SortPublicConfig};
export type SortCommand={operationId:string;kind:'place'|'correct'|'hint'|'finish';cardId?:string;bucketIds?:string[];choiceId?:string};
export type SortRemediation={prompt:string;choices:SortCard[]};
export type SortCardState=SortCard&{phase:'unplaced'|'remedial'|'placed';placedBucketIds:string[];remediation:SortRemediation|null;mistakes:number;feedback:string|null};
export type SortState=Omit<SortConfig,'cards'>&{cards:SortCardState[];moves:number;mistakes:number;hintsUsed:number;lastOutcome:'correct'|'wrong'|'hint'|'finished'|null;feedback:string|null;completed:boolean};
export type SortProgress={history:SortCommand[];state:SortState};
export type SortReader=(blockId:string,signal:AbortSignal)=>Promise<SortProgress>;
export type SortChecker=(blockId:string,history:SortCommand[],signal:AbortSignal)=>Promise<SortState>;
export const mathSortLimits={cards:16,buckets:6,alternatives:6,choices:6,title:140,instruction:1000,criterion:400,label:600,choiceLabel:200,hint:500,correctionExplanation:800,explanation:1600,moves:80,requestBytes:16*1024} as const;
type Issue={code:string;path:string};
const invalid=(code:string,path:string):Issue=>({code,path});
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v)&&!(/\s/.test(v));
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length!==0&&v.length<=max&&!/[\uD800-\uDFFF]/u.test(v)&&!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:\/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?\/?>|[!?])/.test(v);
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=min&&n<=max;
const array=(v:unknown,min:number,max:number):v is unknown[]=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const ids=(v:unknown,min:number,max:number):v is string[]=>array(v,min,max)&&v.every(id)&&new Set(v).size===v.length;
const mode=(v:unknown):v is SortMode=>v==='all'||v==='one-of';
const key=(set:string[])=>[...set].sort().join('|');
function cardList(v:unknown,min:number,max:number,labelLimit:number):v is SortCard[]{
 return array(v,min,max)&&v.every(c=>shape(c,['id','label'])&&id(c.id)&&text(c.label,labelLimit))&&unique(v as SortCard[]);
}
function unique(v:SortCard[]):boolean{return new Set(v.map(c=>c.id)).size===v.length&&new Set(v.map(c=>c.label.trim())).size===v.length;}
function buckets(v:unknown):v is SortBucket[]{return array(v,2,mathSortLimits.buckets)&&v.every(b=>shape(b,['id','label','criterion'])&&id(b.id)&&text(b.label,140)&&text(b.criterion,400))&&unique(v as SortBucket[]);}
const configKeys=['title','instruction','mode','buckets','cards'];
function core(v:Record<string,unknown>):v is Record<string,unknown>&Omit<SortConfig,'cards'>{return text(v.title,140)&&text(v.instruction,1000)&&mode(v.mode)&&buckets(v.buckets);}
export function validateSortConfig(v:unknown,path:string):Issue|undefined{
 if(!shape(v,configKeys)||!core(v)||!cardList(v.cards,4,mathSortLimits.cards,600))return invalid('invalid_sort_definition',path);
}
export function validateSortPublicConfig(v:unknown,path:string):Issue|undefined{
 if(!shape(v,['title','mode','cardCount','bucketCount'])||!text(v.title,140)||!mode(v.mode)||!integer(v.cardCount,4,mathSortLimits.cards)||!integer(v.bucketCount,2,mathSortLimits.buckets))return invalid('invalid_sort_definition',path);
}
export function validateSortRubric(c:SortConfig,v:unknown,path:string):Issue|undefined{
 if(!shape(v,['rules','explanation'])||!text(v.explanation,1600)||!array(v.rules,c.cards.length,c.cards.length))return invalid('invalid_sort_definition',path);
 const cards=new Map(c.cards.map(x=>[x.id,x])),seen=new Set<string>(),use=new Map(c.buckets.map(b=>[b.id,new Set<string>()])),patterns=new Set<string>();
 for(const r of v.rules){
  if(!shape(r,['cardId','acceptedPlacements','hint','explanation','correction'])||!id(r.cardId)||!cards.has(r.cardId)||seen.has(r.cardId)||!text(r.hint,500)||!text(r.explanation,800)||!array(r.acceptedPlacements,1,c.mode==='all'?1:6))return invalid('invalid_sort_rule',path);
  seen.add(r.cardId);const sets=new Set<string>();
  for(const set of r.acceptedPlacements){
   if(!ids(set,1,c.mode==='one-of'?1:6)||!set.every(b=>use.has(b))||sets.has(key(set)))return invalid('invalid_sort_placement',path);
   sets.add(key(set));for(const b of set)use.get(b)!.add(r.cardId);
  }
  patterns.add([...sets].sort().join(';'));const x=r.correction;
  if(!shape(x,['prompt','choices','correctChoiceId','hint','explanation'])||!text(x.prompt,600)||x.prompt.trim()===cards.get(r.cardId)!.label.trim()||!cardList(x.choices,2,6,200)||!id(x.correctChoiceId)||!x.choices.some(k=>k.id===x.correctChoiceId)||!text(x.hint,500)||!text(x.explanation,800))return invalid('invalid_sort_correction',path);
 }
 const usage=[...use.values()];if(usage.some(x=>x.size===0)||!usage.some(x=>x.size>1)||patterns.size<2)return invalid('degenerate_sort',path);
}
/** An explicitly authored tiny algebra demonstration; no live bank IDs or keys. */
export function createStudioMathSort(id:string):StudioMathSort{
 const cards:SortCard[]=[{id:'linear1',label:'$2x+6=0$'},{id:'square1',label:'$x^2-9=0$'},{id:'square2',label:'$x^2+4x+3=0$'},{id:'linear2',label:'$7x-14=0$'}];
 const examples=[['linear','После раскрытия скобок степень неизвестного равна 1.','Реши $3x+9=0$.',['$-3$','$3$','$-9$'],'0','Раздели обе части на 3.','$3x=-9$, значит $x=-3$.'],['quadratic','Старшая степень неизвестного равна 2.','Чему равен $x^2$, если $x^2-16=0$?',['$4$','$16$','$-16$'],'1','Перенеси 16 вправо.','$x^2=16$.'],['quadratic','Уравнение содержит ненулевой член второй степени.','Каков коэффициент при $x^2$ в $x^2+4x+3=0$?',['$3$','$4$','$1$'],'2','Коэффициент перед $x^2$ не написан.','Он равен 1.'],['linear','Степень неизвестного равна 1.','Реши $5x-10=0$.',['$10$','$2$','$-2$'],'1','Перенеси 10 вправо и раздели на 5.','$x=2$.']] as const;
 const rules:SortRule[]=cards.map((c,i)=>{const [bucket,explanation,prompt,labels,correct,hint,answer]=examples[i]!;return {cardId:c.id,acceptedPlacements:[[bucket]],hint:'Определи наибольшую степень неизвестного.',explanation,correction:{prompt,choices:labels.map((label,j)=>({id:String(j),label})),correctChoiceId:correct,hint,explanation:answer}};});
 return {id,type:'math-sort',version:1,config:{title:'Сортировка уравнений',instruction:'Распредели уравнения по старшей степени неизвестного. В одной корзине может быть несколько карточек.',mode:'one-of',cards,buckets:[{id:'linear',label:'Линейные',criterion:'Старшая степень неизвестного 1.'},{id:'quadratic',label:'Квадратные',criterion:'Старшая степень неизвестного 2.'}]},rubric:{rules,explanation:'Линейные уравнения сводятся к $ax+b=0$, квадратные — к $ax^2+bx+c=0$, где в обоих случаях $a\\ne0$.'}};
}
const malformed=()=>Error('Несовместимое состояние математической сортировки.');
const nullableText=(v:unknown,max:number)=>v===null||text(v,max);
const stateKeys=[...configKeys,'moves','mistakes','hintsUsed','lastOutcome','feedback','completed'];
export function readSortState(v:unknown,c:SortPublicConfig):SortState{
 if(!shape(v,stateKeys)||!core(v)||v.title!==c.title||v.mode!==c.mode||v.buckets.length!==c.bucketCount||!array(v.cards,c.cardCount,c.cardCount)||!integer(v.moves,0,mathSortLimits.moves)||!integer(v.mistakes,0,v.moves)||!integer(v.hintsUsed,0,v.moves-v.mistakes)||![null,'correct','wrong','hint','finished'].includes(v.lastOutcome as string|null)||!nullableText(v.feedback,1800)||typeof v.completed!=='boolean')throw malformed();
 const bucketOrder=v.buckets.map(b=>b.id),bucketIds=new Set(bucketOrder),cards:SortCardState[]=[];
 for(const x of v.cards){
  if(!shape(x,['id','label','phase','placedBucketIds','remediation','mistakes','feedback'])||!id(x.id)||!text(x.label,600)||!['unplaced','remedial','placed'].includes(x.phase as string)||!integer(x.mistakes,0,v.mistakes)||!nullableText(x.feedback,1800)||!ids(x.placedBucketIds,x.phase==='placed'?1:0,x.phase==='placed'?(v.mode==='one-of'?1:6):0)||!x.placedBucketIds.every(b=>bucketIds.has(b))||x.placedBucketIds.join('|')!==bucketOrder.filter(b=>(x.placedBucketIds as string[]).includes(b)).join('|'))throw malformed();
  if(x.phase==='remedial'){
   if(x.mistakes<1||!shape(x.remediation,['prompt','choices'])||!text(x.remediation.prompt,600)||x.remediation.prompt.trim()===x.label.trim()||!cardList(x.remediation.choices,2,6,200))throw malformed();
  }else if(x.remediation!==null)throw malformed();
  cards.push(x as SortCardState);
 }
 const placed=cards.filter(x=>x.phase==='placed').length,cardMistakes=cards.reduce((n,x)=>n+x.mistakes,0);
 if(!unique(cards)||cardMistakes>v.mistakes||placed+v.mistakes+v.hintsUsed+(v.completed?1:0)>v.moves||v.completed!==(v.lastOutcome==='finished')||v.completed&&placed!==c.cardCount||(v.moves===0)!==(v.lastOutcome===null)||(v.moves===0)!==(v.feedback===null)||v.moves===0&&cards.some(x=>x.phase!=='unplaced'||x.mistakes!==0||x.feedback!==null))throw malformed();
 return v as SortState;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
export function readSortProgress(v:unknown,c:SortPublicConfig):SortProgress{
 if(!shape(v,['commands','state'])||!array(v.commands,0,mathSortLimits.moves))throw malformed();
 const state=readSortState(v.state,c),cardIds=new Set(state.cards.map(x=>x.id)),bucketIds=new Set(state.buckets.map(x=>x.id)),seen=new Set<string>(),history:SortCommand[]=[];
 for(const raw of v.commands){
  if(!record(raw)||Object.keys(raw).some(k=>!['operationId','kind','cardId','bucketIds','choiceId'].includes(k))||!uuid(raw.operationId)||seen.has(raw.operationId.toLowerCase()))throw malformed();
  if(raw.kind==='place'){
   if(!id(raw.cardId)||!cardIds.has(raw.cardId)||!ids(raw.bucketIds,1,state.mode==='one-of'?1:6)||!raw.bucketIds.every(b=>bucketIds.has(b))||raw.choiceId!=null)throw malformed();
   history.push({operationId:raw.operationId,kind:raw.kind,cardId:raw.cardId,bucketIds:raw.bucketIds});
  }else if(raw.kind==='correct'||raw.kind==='hint'){
   if(!id(raw.cardId)||!cardIds.has(raw.cardId)||raw.bucketIds!=null||(raw.kind==='correct'?!id(raw.choiceId):raw.choiceId!=null))throw malformed();
   history.push({operationId:raw.operationId,kind:raw.kind,cardId:raw.cardId,...(raw.kind==='correct'?{choiceId:raw.choiceId as string}:{})});
  }else if(raw.kind==='finish'){
   if(raw.cardId!=null||raw.bucketIds!=null||raw.choiceId!=null)throw malformed();history.push({operationId:raw.operationId,kind:raw.kind});
  }else throw malformed();
  seen.add(raw.operationId.toLowerCase());
 }
 if(history.length!==state.moves||history.filter(x=>x.kind==='hint').length!==state.hintsUsed)throw malformed();
 return {history,state};
}
