/** Native formative maze v1. The published block contains no answer rubric. */
export type MazeQuestion={id:string;kind:'question';prompt:string;answerKind:'numeric'|'choice';options?:{id:string;label:string}[];next:string;wrong:string};
export type MazeCorrection={id:string;kind:'correction';text:string;returnTo:string};
export type MazeFinish={id:string;kind:'finish';text:string};
export type MazeNode=MazeQuestion|MazeCorrection|MazeFinish;
export type MazeConfig={label:string;start:string;nodes:MazeNode[]};
export type MazeAnswer={nodeId:string;kind:'numeric';correctAnswer:number;tolerance:number}|{nodeId:string;kind:'choice';correctChoice:string};
export type MazeRubric={answers:MazeAnswer[]};
export type StudioVisibleMaze={id:string;type:'maze';version:1;config:MazeConfig};
export type StudioMaze=StudioVisibleMaze&{rubric:MazeRubric};
export type MazeCommand={operationId:string;nodeId:string;kind:'answer'|'continue';answer?:string};
export type MazeState={nodeId:string;completed:boolean;solved:string[];steps:number;lastResult:'correct'|'wrong'|'continued'|null};
export type MazeProgress={history:MazeCommand[];state:MazeState};
export type MazeProgressReader=(blockId:string,signal:AbortSignal)=>Promise<MazeProgress>;
export type MazeChecker=(blockId:string,history:MazeCommand[],signal:AbortSignal)=>Promise<MazeState>;
export const mazeMaximumMoves=80;
type Issue={code:string;path:string};
const invalid=(code:string,path:string):Issue=>({code,path});
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v)&&!(/\s/.test(v));
const shape=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length!==0&&[...v].length<=max&&
 !/[\uD800-\uDFFF]/u.test(v)&&!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:\/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?\/?>|[!?])/.test(v);
const real=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max&&(n===0||Math.abs(n)>=1e-12);
export function createStudioMaze(id:string):StudioMaze{
 return {id,type:'maze',version:1,config:{label:'Лабиринт вычислений',start:'q-1',nodes:[
  {id:'q-1',kind:'question',prompt:'Вычислите: 2 + 4.',answerKind:'numeric',next:'q-2',wrong:'c-1'},
  {id:'c-1',kind:'correction',text:'При сложении увеличиваем первое число на второе. Попробуйте ещё раз.',returnTo:'q-1'},
  {id:'q-2',kind:'question',prompt:'Чему равно −2 × 3?',answerKind:'choice',options:[{id:'a',label:'6'},{id:'b',label:'−6'},{id:'c',label:'−5'}],next:'exit',wrong:'c-2'},
  {id:'c-2',kind:'correction',text:'При умножении чисел с разными знаками результат отрицательный.',returnTo:'q-2'},
  {id:'exit',kind:'finish',text:'Путь пройден!' }
 ]},rubric:{answers:[{nodeId:'q-1',kind:'numeric',correctAnswer:6,tolerance:0},{nodeId:'q-2',kind:'choice',correctChoice:'b'}]}};
}
export function validateMazeConfig(value:unknown,path:string):Issue|undefined{
 if(!shape(value,['label','start','nodes']))return invalid('shape',path);
 if(!text(value.label,140)||!id(value.start)||!Array.isArray(value.nodes)||value.nodes.length<3||value.nodes.length>17)return invalid('invalid_maze_graph',path);
 const ids=new Set<string>(),questions=new Map<string,MazeQuestion>(),corrections=new Map<string,MazeCorrection>();
 let finish:string|null=null;
 for(const [index,n] of value.nodes.entries()){
  const p=path+'.nodes['+index+']';
  if(!record(n)||!id(n.id)||ids.has(n.id))return invalid('invalid_id',p);
  ids.add(n.id);
  if(n.kind==='question'){
   const choice=n.answerKind==='choice';
   if((!choice&&n.answerKind!=='numeric')||!shape(n,choice?['id','kind','prompt','answerKind','next','wrong','options']:['id','kind','prompt','answerKind','next','wrong'])||
      !text(n.prompt,1000)||!id(n.next)||!id(n.wrong))return invalid('invalid_maze_node',p);
   if(choice){
    if(!Array.isArray(n.options)||n.options.length<2||n.options.length>6)return invalid('limit',p+'.options');
    const optionIds=new Set<string>(),labels=new Set<string>();
    for(const o of n.options){
     if(!shape(o,['id','label'])||!id(o.id)||!text(o.label,200)||optionIds.has(o.id)||labels.has(o.label.trim()))return invalid('invalid_maze_option',p+'.options');
     optionIds.add(o.id);labels.add(o.label.trim());
    }
   }
   questions.set(n.id,n as MazeQuestion);
  }else if(n.kind==='correction'){
   if(!shape(n,['id','kind','text','returnTo'])||!text(n.text,600)||!id(n.returnTo))return invalid('invalid_maze_node',p);
   corrections.set(n.id,n as MazeCorrection);
  }else if(n.kind==='finish'){
   if(!shape(n,['id','kind','text'])||!text(n.text,600)||finish!==null)return invalid('invalid_maze_graph',p);
   finish=n.id;
  }else return invalid('invalid_maze_node',p);
 }
 if(questions.size<1||questions.size>8||questions.size!==corrections.size||finish===null)return invalid('invalid_maze_graph',path);
 let current=value.start;const walked=new Set<string>(),remedies=new Set<string>();
 while(questions.has(current)){
  const q=questions.get(current)!;
  if(walked.has(current)||remedies.has(q.wrong)||corrections.get(q.wrong)?.returnTo!==current)return invalid('invalid_maze_graph',path);
  walked.add(current);remedies.add(q.wrong);current=q.next;
 }
 if(current!==finish||walked.size!==questions.size||remedies.size!==corrections.size)return invalid('invalid_maze_graph',path);
}
export function validateMazeRubric(config:MazeConfig,value:unknown,path:string):Issue|undefined{
 const questions=new Map(config.nodes.filter((n):n is MazeQuestion=>n.kind==='question').map(n=>[n.id,n]));
 if(!shape(value,['answers'])||!Array.isArray(value.answers)||value.answers.length!==questions.size)return invalid('invalid_maze_rubric',path);
 for(const a of value.answers){
  if(!record(a)||typeof a.nodeId!=='string')return invalid('invalid_maze_rubric',path);
  const q=questions.get(a.nodeId);if(!q)return invalid('invalid_maze_rubric',path);questions.delete(a.nodeId);
  if(q.answerKind==='numeric'){
   if(!shape(a,['nodeId','kind','correctAnswer','tolerance'])||a.kind!=='numeric'||!real(a.correctAnswer,-1e9,1e9)||!real(a.tolerance,0,1e9))return invalid('invalid_maze_rubric',path);
  }else if(!shape(a,['nodeId','kind','correctChoice'])||a.kind!=='choice'||!q.options?.some(o=>o.id===a.correctChoice))return invalid('invalid_maze_rubric',path);
 }
}
export const initialMazeState=(config:MazeConfig):MazeState=>({nodeId:config.start,completed:false,solved:[],steps:0,lastResult:null});
/** Teacher preview only; learner must use the authorized server endpoint. */
export function replayMazePreview(block:StudioMaze,commands:MazeCommand[],numeric:(answer:string,rubric:{correctAnswer:number;tolerance:number})=>boolean|null):MazeState|null{
 if(commands.length>mazeMaximumMoves)return null;
 const nodes=new Map(block.config.nodes.map(n=>[n.id,n])),answers=new Map(block.rubric.answers.map(a=>[a.nodeId,a]));
 const seen=new Map<string,MazeCommand>();
 let state=initialMazeState(block.config);
 for(const command of commands){
  const prior=seen.get(command.operationId);
  if(prior){if(prior.nodeId!==command.nodeId||prior.kind!==command.kind||prior.answer!==command.answer)return null;continue;}
  if(!command.operationId||state.nodeId!==command.nodeId||state.completed)return null;
  const node=nodes.get(command.nodeId);if(!node)return null;
  if(node.kind==='question'){
   const rubric=answers.get(node.id);if(!rubric||command.kind!=='answer'||typeof command.answer!=='string'||command.answer.length<1||command.answer.length>64)return null;
   let correct:boolean|null;
   if(rubric.kind==='numeric'){correct=numeric(command.answer,rubric);}
   else{if(!node.options?.some(o=>o.id===command.answer))return null;correct=command.answer===rubric.correctChoice;}
   if(correct===null)return null;
   state={nodeId:correct?node.next:node.wrong,completed:false,solved:correct?[...state.solved,node.id]:state.solved,steps:state.steps+1,lastResult:correct?'correct':'wrong'};
  }else if(node.kind==='correction'){
   if(command.kind!=='continue'||command.answer!==undefined)return null;
   state={...state,nodeId:node.returnTo,steps:state.steps+1,lastResult:'continued'};
  }else return null;
  state={...state,completed:nodes.get(state.nodeId)?.kind==='finish'};seen.set(command.operationId,command);
 }
 return state;
}
export function readMazeState(value:unknown,config?:MazeConfig):MazeState{
 if(!shape(value,['nodeId','completed','solved','steps','lastResult'])||!id(value.nodeId)||typeof value.completed!=='boolean'||
    !Array.isArray(value.solved)||value.solved.length>8||!value.solved.every(id)||new Set(value.solved).size!==value.solved.length||
    typeof value.steps!=='number'||!Number.isInteger(value.steps)||value.steps<0||value.steps>mazeMaximumMoves||
    !(value.lastResult===null||value.lastResult==='correct'||value.lastResult==='wrong'||value.lastResult==='continued'))
  throw Error('Несовместимый результат лабиринта.');
 if(config){
  const node=config.nodes.find(n=>n.id===value.nodeId);
  if(!node||value.completed!==(node.kind==='finish')||!value.solved.every(key=>config.nodes.some(n=>n.id===key&&n.kind==='question')))
   throw Error('Несовместимый результат лабиринта.');
 }
 return value as MazeState;
}

/** Load the student's own raw moves only. Never accept or render persisted keys. */
export function readMazeProgress(value:unknown,config:MazeConfig):MazeProgress{
 if(!shape(value,['commands','state'])||!Array.isArray(value.commands)||value.commands.length>mazeMaximumMoves)throw Error('Несовместимый маршрут.');
 const seen=new Set<string>();const history:MazeCommand[]=[];
 for(const c of value.commands){
  if(!record(c)||!Object.keys(c).every(k=>['operationId','nodeId','kind','answer'].includes(k))||
    typeof c.operationId!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(c.operationId)||seen.has(c.operationId)||!id(c.nodeId)||
    !config.nodes.some(n=>n.id===c.nodeId)||!(c.kind==='answer'&&typeof c.answer==='string'&&c.answer.trim().length>0&&c.answer.length<=64||
      c.kind==='continue'&&(c.answer===null||c.answer===undefined)))throw Error('Несовместимый маршрут.');
  seen.add(c.operationId);history.push({operationId:c.operationId,nodeId:c.nodeId,kind:c.kind,...(c.kind==='answer'?{answer:c.answer as string}:{})});
 }
 const state=readMazeState(value.state,config);if(state.steps!==history.length)throw Error('Несовместимый маршрут.');
 return {history,state};
}
