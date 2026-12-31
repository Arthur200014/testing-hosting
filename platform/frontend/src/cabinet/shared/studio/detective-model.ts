/** Error Detective v1. Student delivery contains only a title and case count;
 * stage content and all progression come from the authorized durable game API. */
export type DetectiveChoice={id:string;label:string};
export type DetectiveCase={id:string;statement:string;steps:DetectiveChoice[];errorTypes:DetectiveChoice[];repairPrompt:string;repairTokens:DetectiveChoice[]};
export type DetectiveRubric={caseId:string;errorStepId:string;errorTypeId:string;acceptedRepairs:string[][];findHint:string;classifyHint:string;repairHint:string;explanation:string};
export type DetectiveConfig={title:string;cases:DetectiveCase[]};
export type DetectivePublicConfig={title:string;caseCount:number};
export type StudioDetective={id:string;type:'error-detective';version:1;config:DetectiveConfig;rubric:{cases:DetectiveRubric[]}};
export type StudioVisibleDetective={id:string;type:'error-detective';version:1;config:DetectivePublicConfig};
export type DetectiveCommand={operationId:string;caseId:string;kind:'find'|'classify'|'repair'|'hint'|'continue';choice?:string;tokenIds?:string[]};
export type DetectiveState={title:string;caseId:string|null;phase:'find'|'classify'|'repair'|'review'|'finished';prompt:string;statement:string|null;identifiedStep:string|null;diagnosedError:string|null;choices:DetectiveChoice[];tokens:DetectiveChoice[];completedCases:string[];moves:number;mistakes:number;hintsUsed:number;lastOutcome:'correct'|'wrong'|'hint'|'continued'|null;feedback:string|null;completed:boolean};
export type DetectiveProgress={history:DetectiveCommand[];state:DetectiveState};
export type DetectiveProgressReader=(blockId:string,signal:AbortSignal)=>Promise<DetectiveProgress>;
export type DetectiveChecker=(blockId:string,history:DetectiveCommand[],signal:AbortSignal)=>Promise<DetectiveState>;
export const detectiveMaximumMoves=80;
export const detectiveRequestBytes=16*1024;
type Issue={code:string;path:string};
const invalid=(code:string,path:string):Issue=>({code,path});
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v)&&!(/\s/.test(v));
const unsafe=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:\/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?\/?>|[!?])/;
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length!==0&&v.length<=max&&!/[\uD800-\uDFFF]/u.test(v)&&!unsafe.test(v);
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=min&&n<=max;
const array=(v:unknown,min:number,max:number):v is unknown[]=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const uniqueIds=(v:unknown,min:number,max:number):v is string[]=>array(v,min,max)&&v.every(id)&&new Set(v).size===v.length;
const choices=(v:unknown,min:number,max:number,length:number):v is DetectiveChoice[]=>{
 if(!array(v,min,max))return false;
 const seen=new Set<string>(),labels=new Set<string>();
 for(const c of v){if(!shape(c,['id','label'])||!id(c.id)||!text(c.label,length)||seen.has(c.id)||labels.has(c.label.trim()))return false;seen.add(c.id);labels.add(c.label.trim());}
 return true;
};
export function createStudioDetective(id:string):StudioDetective{
 // Editable illustrative author template. It contains no answer for any
 // assigned student-specific game; student validation rejects this shape.
 return {id,type:'error-detective',version:1,config:{title:'Детектив ошибок',cases:[{
  id:'example',statement:'Вычислите: $-4+7$.',
  steps:[{id:'one',label:'$|-4|=4$'},{id:'two',label:'$7>4$'},{id:'three',label:'$-4+7=-3$'}],
  errorTypes:[{id:'sign',label:'Знак суммы'},{id:'modulus',label:'Модуль числа'},{id:'multiply',label:'Правило умножения'}],
  repairPrompt:'Собери исправленное равенство из карточек в правильном порядке.',
  repairTokens:[{id:'a',label:'$-4+7$'},{id:'b',label:'$=$'},{id:'c',label:'$-3$'},{id:'d',label:'$3$'}]
 }]},rubric:{cases:[{caseId:'example',errorStepId:'three',errorTypeId:'sign',acceptedRepairs:[['a','b','d']],
  findHint:'Сравни модули слагаемых и проверь знак результата.',classifyHint:'Сами модули найдены верно. Проверь знак суммы.',repairHint:'Из большего модуля вычти меньший, знак возьми у числа с большим модулем.',explanation:'При сложении чисел с разными знаками вычитаем меньший модуль из большего и сохраняем знак большего по модулю числа. $-4+7=3$.'}]}};
}
export function validateDetectiveConfig(v:unknown,path:string):Issue|undefined{
 if(!shape(v,['title','cases'])||!text(v.title,140)||!array(v.cases,1,8))return invalid('invalid_detective_definition',path);
 const ids=new Set<string>();
 for(const [index,c] of v.cases.entries()){
  if(!shape(c,['id','statement','steps','errorTypes','repairPrompt','repairTokens'])||!id(c.id)||ids.has(c.id)||!text(c.statement,1600)||!text(c.repairPrompt,800)||!choices(c.steps,2,6,480)||!choices(c.errorTypes,2,6,200)||!choices(c.repairTokens,3,16,100))return invalid('invalid_detective_case',path+'.cases['+index+']');
  ids.add(c.id);
 }
}
export function validateDetectivePublicConfig(v:unknown,path:string):Issue|undefined{
 if(!shape(v,['title','caseCount'])||!text(v.title,140)||!integer(v.caseCount,1,8))return invalid('invalid_detective_definition',path);
}
export function validateDetectiveRubric(c:DetectiveConfig,v:unknown,path:string):Issue|undefined{
 if(!shape(v,['cases'])||!array(v.cases,c.cases.length,c.cases.length))return invalid('invalid_detective_rubric',path);
 const pending=new Map(c.cases.map(item=>[item.id,item]));
 for(const [index,r] of v.cases.entries()){
  const p=path+'.cases['+index+']';
  if(!shape(r,['caseId','errorStepId','errorTypeId','acceptedRepairs','findHint','classifyHint','repairHint','explanation'])||!id(r.caseId)||!array(r.acceptedRepairs,1,3)||!text(r.findHint,500)||!text(r.classifyHint,500)||!text(r.repairHint,500)||!text(r.explanation,1200))return invalid('invalid_detective_rubric',p);
  const item=pending.get(r.caseId);if(!item||!item.steps.some(s=>s.id===r.errorStepId)||!item.errorTypes.some(t=>t.id===r.errorTypeId))return invalid('invalid_detective_rubric',p);
  pending.delete(r.caseId);
  const accepted=new Set<string>();
  for(const tokens of r.acceptedRepairs){
   if(!uniqueIds(tokens,2,12)||!tokens.every(i=>item.repairTokens.some(t=>t.id===i))||accepted.has(tokens.join('|')))return invalid('invalid_detective_repair',p+'.acceptedRepairs');
   accepted.add(tokens.join('|'));
  }
 }
}
const malformed=()=>Error('Несовместимый ход расследования.');
const keys=['title','caseId','phase','prompt','statement','identifiedStep','diagnosedError','choices','tokens','completedCases','moves','mistakes','hintsUsed','lastOutcome','feedback','completed'];
export function readDetectiveState(v:unknown,c:DetectivePublicConfig):DetectiveState{
 if(!shape(v,keys)||v.title!==c.title||!text(v.prompt,800)||!integer(v.moves,0,detectiveMaximumMoves)||!integer(v.mistakes,0,v.moves)||!integer(v.hintsUsed,0,v.moves-v.mistakes)||!uniqueIds(v.completedCases,0,c.caseCount)||typeof v.phase!=='string'||!['find','classify','repair','review','finished'].includes(v.phase)||typeof v.completed!=='boolean'||(v.phase==='finished')!==v.completed||![null,'correct','wrong','hint','continued'].includes(v.lastOutcome as string|null)||!(v.feedback===null||text(v.feedback,1200)))throw malformed();
 if(v.completed){
  if(v.caseId!==null||v.statement!==null||v.identifiedStep!==null||v.diagnosedError!==null||!array(v.choices,0,0)||!array(v.tokens,0,0)||v.completedCases.length!==c.caseCount)throw malformed();
 }else{
  if(!id(v.caseId)||!text(v.statement,1600)||v.completedCases.length>c.caseCount||(v.phase==='review'?v.completedCases.at(-1)!==v.caseId:v.completedCases.includes(v.caseId)||v.completedCases.length>=c.caseCount))throw malformed();
  if(v.phase==='find'){
   if(v.identifiedStep!==null||v.diagnosedError!==null||!choices(v.choices,2,6,480)||!array(v.tokens,0,0))throw malformed();
  }else if(v.phase==='classify'){
   if(!text(v.identifiedStep,480)||v.diagnosedError!==null||!choices(v.choices,2,6,200)||!array(v.tokens,0,0))throw malformed();
  }else if(v.phase==='repair'){
   if(!text(v.identifiedStep,480)||!text(v.diagnosedError,200)||!array(v.choices,0,0)||!choices(v.tokens,3,16,100))throw malformed();
  }else if(!text(v.identifiedStep,480)||!text(v.diagnosedError,200)||!array(v.choices,0,0)||!array(v.tokens,0,0))throw malformed();
 }
 const minimum=v.completedCases.length*4+(v.phase==='review'?-1:v.phase==='classify'?1:v.phase==='repair'?2:0);
 if(v.moves<minimum+v.mistakes+v.hintsUsed||v.moves===0&&(v.phase!=='find'||v.lastOutcome!==null||v.completedCases.length!==0)||v.moves>0&&v.lastOutcome===null)throw malformed();
 return v as DetectiveState;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
export function readDetectiveProgress(v:unknown,c:DetectivePublicConfig):DetectiveProgress{
 if(!shape(v,['commands','state'])||!array(v.commands,0,detectiveMaximumMoves))throw malformed();
 const operationIds=new Set<string>(),history:DetectiveCommand[]=[];
 for(const raw of v.commands){
  if(!record(raw)||Object.keys(raw).some(k=>!['operationId','caseId','kind','choice','tokenIds'].includes(k))||!uuid(raw.operationId)||!id(raw.caseId)||operationIds.has(raw.operationId.toLowerCase()))throw malformed();
  const base={operationId:raw.operationId,caseId:raw.caseId};
  if(raw.kind==='find'||raw.kind==='classify'){
   if(!id(raw.choice)||raw.tokenIds!=null)throw malformed();
   history.push({...base,kind:raw.kind,choice:raw.choice});
  }else if(raw.kind==='repair'){
   if(raw.choice!=null||!uniqueIds(raw.tokenIds,2,12))throw malformed();
   history.push({...base,kind:raw.kind,tokenIds:raw.tokenIds});
  }else if(raw.kind==='hint'||raw.kind==='continue'){
   if(raw.choice!=null||raw.tokenIds!=null)throw malformed();
   history.push({...base,kind:raw.kind});
  }else throw malformed();
  operationIds.add(raw.operationId.toLowerCase());
 }
 const state=readDetectiveState(v.state,c);
 if(state.moves!==history.length)throw malformed();
 return {history,state};
}
