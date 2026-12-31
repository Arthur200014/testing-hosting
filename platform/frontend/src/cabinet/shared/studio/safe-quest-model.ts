/** Native safe quest. Learner's published config contains only the pocket map. */
export type SafeOption={id:string;label:string};
export type SafeQuestionBase={source:'authored';id:string;prompt:string};
export type SafeTask=SafeQuestionBase&({kind:'numeric';correctNumber:number;tolerance:number}|{kind:'choice';options:SafeOption[];correctChoice:string});
export type SafePocket={id:string;label:string};
export type SafePrivatePocket={id:string;primary:SafeTask;remedial:SafeTask;fragment:string};
export type SafeConfig={label:string;pockets:SafePocket[]};
export type VisibleSafeQuest={id:string;type:'safe-quest';version:1;config:SafeConfig};
export type StudioSafeQuest=VisibleSafeQuest&{rubric:{pockets:SafePrivatePocket[]}};
export type SafeCommand={operationId:string;kind:'answer'|'open';lockId?:string;answer:string;challenge?:string};
export type SafeQuestion={challenge:string;prompt:string;kind:'numeric'|'choice';options:SafeOption[]|null};
export type SafePocketState=SafePocket&{phase:'primary'|'remedial'|'earned';question:SafeQuestion|null;fragment:string|null;errors:number};
export type SafeState={label:string;pockets:SafePocketState[];ready:boolean;opened:boolean;steps:number;lastResult:'opened'|'wrong_code'|'clue_earned'|'remedial_solved'|'remedial_required'|'remedial_retry'|null};
export type SafeProgress={history:SafeCommand[];state:SafeState};
export type SafeReader=(blockId:string,signal:AbortSignal)=>Promise<SafeProgress>;
export type SafeChecker=(blockId:string,history:SafeCommand[],signal:AbortSignal)=>Promise<SafeState>;
export const safeMaximumMoves=80;
type Issue={code:string;path:string};
const fail=(path:string):Issue=>({code:'invalid_safe_quest',path});
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v)&&!(/\s/.test(v));
const digit=(v:unknown):v is string=>typeof v==='string'&&v.length===1&&/^[0-9]$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length!==0&&v.length<=max&&!/[\uD800-\uDFFF]/u.test(v)&&!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<\s*(?:\/?[A-Za-z][A-Za-z0-9:-]*(?:\s+[^<>]*)?\s*\/?>|[!?])/.test(v);
const real=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max&&(n===0||Math.abs(n)>=1e-12);
const options=(value:unknown):value is SafeOption[]=>{
 if(!Array.isArray(value)||value.length<2||value.length>6)return false;
 const ids=new Set<string>(),labels=new Set<string>();
 for(const row of value){if(!shape(row,['id','label'])||!id(row.id)||ids.has(row.id)||!text(row.label,200)||labels.has(row.label.trim()))return false;ids.add(row.id);labels.add(row.label.trim());}
 return true;
};
export function validateSafeConfig(value:unknown,path:string):Issue|undefined{
 if(!shape(value,['label','pockets'])||!text(value.label,140)||!Array.isArray(value.pockets)||value.pockets.length<3||value.pockets.length>6)return fail(path);
 const ids=new Set<string>();
 for(const pocket of value.pockets){if(!shape(pocket,['id','label'])||!id(pocket.id)||ids.has(pocket.id)||!text(pocket.label,100))return fail(path+'.pockets');ids.add(pocket.id);}
}
function validTask(value:unknown,ids:Set<string>):value is SafeTask{
 if(!record(value)||!id(value.id)||ids.has(value.id)||value.source!=='authored'||!text(value.prompt,1000))return false;
 if(value.kind==='numeric'){
  if(!shape(value,['source','id','prompt','kind','correctNumber','tolerance'])||!real(value.correctNumber,-1e9,1e9)||!real(value.tolerance,0,1e9))return false;
 }else if(value.kind==='choice'){
  if(!shape(value,['source','id','prompt','kind','options','correctChoice'])||!options(value.options)||!value.options.some(o=>o.id===value.correctChoice))return false;
 }else return false;
 ids.add(value.id);return true;
}
export function validateSafeRubric(value:unknown,config:SafeConfig,path:string):Issue|undefined{
 if(!shape(value,['pockets'])||!Array.isArray(value.pockets)||value.pockets.length!==config.pockets.length)return fail(path);
 const taskIds=new Set<string>(),pockets=new Set<string>();
 for(const p of value.pockets){
  if(!shape(p,['id','primary','remedial','fragment'])||!id(p.id)||pockets.has(p.id)||!config.pockets.some(c=>c.id===p.id)||!digit(p.fragment)||
   !validTask(p.primary,taskIds)||!validTask(p.remedial,taskIds)||p.primary.prompt.trim()===p.remedial.prompt.trim())return fail(path+'.pockets');
  pockets.add(p.id);
 }
}
const numeric=(id:string,prompt:string,correctNumber:number):SafeTask=>({source:'authored',id,prompt,kind:'numeric',correctNumber,tolerance:0});
export function createSafeQuest(id:string):StudioSafeQuest{
 return {id,type:'safe-quest',version:1,config:{label:'Сейф вычислений',pockets:[{id:'fraction',label:'Дроби'},{id:'sign',label:'Знаки'},{id:'equation',label:'Уравнения'}]},rubric:{pockets:[
  {id:'fraction',primary:numeric('fraction-p','Вычислите 3/4 + 1/4.',1),remedial:numeric('fraction-r','Вычислите 1/5 + 2/5.',.6),fragment:'8'},
  {id:'sign',primary:{source:'authored',id:'sign-p',prompt:'Найдите значение −3 × 2.',kind:'choice',options:[{id:'plus',label:'6'},{id:'minus',label:'−6'}],correctChoice:'minus'},remedial:{source:'authored',id:'sign-r',prompt:'Какой знак у произведения двух отрицательных чисел?',kind:'choice',options:[{id:'pos',label:'Плюс'},{id:'neg',label:'Минус'}],correctChoice:'pos'},fragment:'2'},
  {id:'equation',primary:numeric('eq-p','Решите 2x + 5 = 13.',4),remedial:numeric('eq-r','Решите x + 5 = 9.',4),fragment:'7'}
 ]}};
}
const challenge=(lockId:string,phase:string)=>lockId+':'+phase;
const answerShape=(question:unknown,pocket:SafePocketState):question is SafeQuestion=>{
 if(!shape(question,['challenge','prompt','kind','options'])||question.challenge!==challenge(pocket.id,pocket.phase)||!text(question.prompt,1000))return false;
 return question.kind==='numeric'?question.options===null:question.kind==='choice'&&options(question.options);
};
export function readSafeState(value:unknown,config:SafeConfig):SafeState{
 if(!shape(value,['label','pockets','ready','opened','steps','lastResult'])||value.label!==config.label||!Array.isArray(value.pockets)||value.pockets.length!==config.pockets.length||
  typeof value.ready!=='boolean'||typeof value.opened!=='boolean'||typeof value.steps!=='number'||!Number.isInteger(value.steps)||value.steps<0||value.steps>safeMaximumMoves||
  !(value.lastResult===null||['opened','wrong_code','clue_earned','remedial_solved','remedial_required','remedial_retry'].includes(value.lastResult as string)))throw Error('Несовместимый сейф.');
 for(const [i,p] of value.pockets.entries()){
  if(!shape(p,['id','label','phase','question','fragment','errors'])||p.id!==config.pockets[i].id||p.label!==config.pockets[i].label||typeof p.errors!=='number'||!Number.isInteger(p.errors)||p.errors<0||p.errors>value.steps||
   !(p.phase==='earned'?p.question===null&&digit(p.fragment):(p.phase==='primary'||p.phase==='remedial')&&p.fragment===null&&answerShape(p.question,p as SafePocketState)))throw Error('Несовместимый сейф.');
 }
 if(value.ready!==value.pockets.every(p=>p.phase==='earned')||value.opened&&!value.ready)throw Error('Несовместимый сейф.');
 return value as SafeState;
}
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
export function readSafeProgress(value:unknown,config:SafeConfig):SafeProgress{
 if(!shape(value,['commands','state'])||!Array.isArray(value.commands)||value.commands.length>safeMaximumMoves)throw Error('Несовместимый маршрут сейфа.');
 const seen=new Set<string>();const history:SafeCommand[]=[];
 for(const c of value.commands){
  if(!record(c)||!Object.keys(c).every(k=>['operationId','kind','lockId','answer','challenge'].includes(k))||!uuid(c.operationId)||seen.has(c.operationId as string)||typeof c.answer!=='string'||c.answer.length>64||!c.answer.length)throw Error('Несовместимый ход.');
  if(c.kind==='open'){
   if(c.lockId!=null||c.challenge!=null||c.answer.length!==config.pockets.length||!/^\d+$/.test(c.answer))throw Error('Несовместимый ход.');
   history.push({operationId:c.operationId as string,kind:'open',answer:c.answer});
  }else if(c.kind==='answer'&&id(c.lockId)&&config.pockets.some(p=>p.id===c.lockId)&&(c.challenge===challenge(c.lockId,'primary')||c.challenge===challenge(c.lockId,'remedial'))){
   history.push({operationId:c.operationId as string,kind:'answer',lockId:c.lockId,challenge:c.challenge as string,answer:c.answer});
  }else throw Error('Несовместимый ход.');
  seen.add(c.operationId as string);
 }
 const state=readSafeState(value.state,config);if(state.steps!==history.length)throw Error('Несовместимый маршрут сейфа.');return {history,state};
}
/** Local teacher-only preview. Never receives a student checker or writes a grade. */
export function replaySafePreview(block:StudioSafeQuest,history:SafeCommand[],matches:(answer:string,key:{correctAnswer:number;tolerance:number})=>boolean|null):SafeState|null{
 if(history.length>safeMaximumMoves)return null;
 const privatePockets=new Map(block.rubric.pockets.map(p=>[p.id,p]));
 const phase=new Map(block.config.pockets.map(p=>[p.id,'primary' as SafePocketState['phase']]));const errors=new Map(block.config.pockets.map(p=>[p.id,0]));
 let opened=false,lastResult:SafeState['lastResult']=null;
 const seen=new Map<string,SafeCommand>();
 for(const c of history){
  const prior=seen.get(c.operationId);if(prior){if(JSON.stringify(prior)!==JSON.stringify(c))return null;continue;}
  if(opened)return null;
  if(c.kind==='open'){
   if(c.lockId||c.challenge||phase.size!==block.config.pockets.length||[...phase.values()].some(p=>p!=='earned')||c.answer.length!==block.config.pockets.length||!/^\d+$/.test(c.answer))return null;
   opened=c.answer===block.config.pockets.map(p=>privatePockets.get(p.id)!.fragment).join('');lastResult=opened?'opened':'wrong_code';
  }else{
   if(!c.lockId||!c.answer)return null;
   const pocket=privatePockets.get(c.lockId),current=phase.get(c.lockId);if(!pocket||!current||current==='earned'||c.challenge!==challenge(c.lockId,current))return null;
   const task=current==='primary'?pocket.primary:pocket.remedial;
   const correct=task.kind==='numeric'?matches(c.answer,{correctAnswer:task.correctNumber,tolerance:task.tolerance}):task.options.some(o=>o.id===c.answer)?task.correctChoice===c.answer:null;
   if(correct===null)return null;
   if(correct){phase.set(c.lockId,current==='primary'?'earned':'primary');lastResult=current==='primary'?'clue_earned':'remedial_solved';}
   else{phase.set(c.lockId,'remedial');errors.set(c.lockId,errors.get(c.lockId)!+1);lastResult=current==='primary'?'remedial_required':'remedial_retry';}
  }
  seen.set(c.operationId,c);
 }
 const pockets=block.config.pockets.map(p=>{const current=phase.get(p.id)!,key=privatePockets.get(p.id)!,task=current==='primary'?key.primary:key.remedial;return {...p,phase:current,question:current==='earned'?null:{challenge:challenge(p.id,current),prompt:task.prompt,kind:task.kind,options:task.kind==='choice'?task.options:null},fragment:current==='earned'?key.fragment:null,errors:errors.get(p.id)!};});
 return {label:block.config.label,pockets,ready:pockets.every(p=>p.phase==='earned'),opened,steps:seen.size,lastResult};
}
