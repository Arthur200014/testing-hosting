/** Authored proof DAG v1. Only a scoped server replay can establish a step. */
export type BridgeCard={id:string;label:string};
export type BridgeRule={id:string;claimId:string;reasonId:string;premiseIds:string[];hint:string};
export type BridgeConfig={title:string;statement:string;claims:BridgeCard[];reasons:BridgeCard[];givenIds:string[];goalIds:string[]};
export type BridgeRubric={rules:BridgeRule[];explanation:string};
export type BridgePublicConfig={title:string;claimCount:number;goalCount:number};
export type StudioProofBridge={id:string;type:'proof-bridge';version:1;config:BridgeConfig;rubric:BridgeRubric};
export type StudioVisibleProofBridge={id:string;type:'proof-bridge';version:1;config:BridgePublicConfig};
export type BridgeCommand={operationId:string;kind:'prove'|'hint'|'finish';claimId?:string;reasonId?:string;premiseIds?:string[]};
export type BridgeStep={claimId:string;reasonId:string;premiseIds:string[]};
export type BridgeState=BridgeConfig&{steps:BridgeStep[];establishedIds:string[];moves:number;mistakes:number;hintsUsed:number;lastOutcome:'correct'|'wrong'|'hint'|'finished'|null;feedback:string|null;completed:boolean};
export type BridgeProgress={history:BridgeCommand[];state:BridgeState};
export type BridgeReader=(blockId:string,signal:AbortSignal)=>Promise<BridgeProgress>;
export type BridgeChecker=(blockId:string,history:BridgeCommand[],signal:AbortSignal)=>Promise<BridgeState>;
export const proofBridgeLimits={claims:32,reasons:24,rules:48,premises:6,givens:8,goals:4,title:140,statement:1600,label:300,hint:500,explanation:1600,moves:80,requestBytes:16*1024} as const;
type Issue={code:string;path:string};
const invalid=(code:string,path:string):Issue=>({code,path});
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v)&&!(/\s/.test(v));
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length!==0&&v.length<=max&&!/[\uD800-\uDFFF]/u.test(v)&&!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:\/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?\/?>|[!?])/.test(v);
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=min&&n<=max;
const array=(v:unknown,min:number,max:number):v is unknown[]=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const ids=(v:unknown,min:number,max:number):v is string[]=>array(v,min,max)&&v.every(id)&&new Set(v).size===v.length;
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const cards=(v:unknown,min:number,max:number):v is BridgeCard[]=>{
 if(!array(v,min,max))return false;
 const seen=new Set<string>(),labels=new Set<string>();
 for(const c of v){if(!shape(c,['id','label'])||!id(c.id)||!text(c.label,proofBridgeLimits.label)||seen.has(c.id)||labels.has(c.label.trim()))return false;seen.add(c.id);labels.add(c.label.trim());}
 return true;
};
export function createStudioProofBridge(id:string):StudioProofBridge{
 return {id,type:'proof-bridge',version:1,config:{title:'Мост доказательств',statement:'В треугольнике ABC стороны $AB=AC$. Докажите, что углы при основании равны.',
  claims:[{id:'given',label:'$AB=AC$.'},{id:'iso',label:'Треугольник ABC равнобедренный с основанием BC.'},{id:'goal',label:'$\\angle ABC=\\angle ACB$.'}],
  reasons:[{id:'definition',label:'Определение равнобедренного треугольника.'},{id:'property',label:'Углы при основании равнобедренного треугольника равны.'},{id:'pythagoras',label:'Теорема Пифагора.'}],givenIds:['given'],goalIds:['goal']},
  rubric:{rules:[{id:'one',claimId:'iso',reasonId:'definition',premiseIds:['given'],hint:'Сравни две боковые стороны.'},{id:'two',claimId:'goal',reasonId:'property',premiseIds:['iso'],hint:'Примени свойство углов при основании.'}],explanation:'Из $AB=AC$ следует, что треугольник равнобедренный. В таком треугольнике углы при основании равны.'}};
}
function core(v:Record<string,unknown>):v is Record<string,unknown>&BridgeConfig{
 if(!text(v.title,proofBridgeLimits.title)||!text(v.statement,proofBridgeLimits.statement)||!cards(v.claims,3,proofBridgeLimits.claims)||!cards(v.reasons,2,proofBridgeLimits.reasons)||!ids(v.givenIds,1,proofBridgeLimits.givens)||!ids(v.goalIds,1,proofBridgeLimits.goals))return false;
 const all=new Set(v.claims.map(c=>c.id)),given=new Set(v.givenIds);
 return v.givenIds.every(i=>all.has(i))&&v.goalIds.every(i=>all.has(i)&&!given.has(i));
}
const configKeys=['title','statement','claims','reasons','givenIds','goalIds'];
export function validateBridgeConfig(v:unknown,path:string):Issue|undefined{
 if(!shape(v,configKeys)||!core(v))return invalid('invalid_bridge_definition',path);
}
export function validateBridgePublicConfig(v:unknown,path:string):Issue|undefined{
 if(!shape(v,['title','claimCount','goalCount'])||!text(v.title,proofBridgeLimits.title)||!integer(v.claimCount,3,proofBridgeLimits.claims)||!integer(v.goalCount,1,Math.min(proofBridgeLimits.goals,v.claimCount-1)))return invalid('invalid_bridge_definition',path);
}
export function validateBridgeRubric(c:BridgeConfig,v:unknown,path:string):Issue|undefined{
 if(!shape(v,['rules','explanation'])||!text(v.explanation,proofBridgeLimits.explanation)||!array(v.rules,1,proofBridgeLimits.rules))return invalid('invalid_bridge_definition',path);
 const claims=new Set(c.claims.map(x=>x.id)),given=new Set(c.givenIds),reasons=new Set(c.reasons.map(x=>x.id)),ruleIds=new Set<string>(),semantic=new Set<string>();
 const incoming=new Map([...claims].map(i=>[i,new Set<string>()])),outgoing=new Map([...claims].map(i=>[i,new Set<string>()]));
 const edges:BridgeRule[]=[];
 for(const raw of v.rules){
  if(!shape(raw,['id','claimId','reasonId','premiseIds','hint'])||!id(raw.id)||ruleIds.has(raw.id)||!id(raw.claimId)||!claims.has(raw.claimId)||given.has(raw.claimId)||!id(raw.reasonId)||!reasons.has(raw.reasonId)||!text(raw.hint,proofBridgeLimits.hint)||!ids(raw.premiseIds,1,proofBridgeLimits.premises)||!raw.premiseIds.every(p=>p!==raw.claimId&&claims.has(p)))return invalid('invalid_bridge_rule',path);
  const r=raw as BridgeRule,key=[r.claimId,r.reasonId,...[...r.premiseIds].sort()].join('|');
  if(semantic.has(key))return invalid('duplicate_bridge_rule',path);
  semantic.add(key);ruleIds.add(r.id);edges.push(r);
  for(const p of r.premiseIds){incoming.get(r.claimId)!.add(p);outgoing.get(p)!.add(r.claimId);}
 }
 const indegree=new Map([...incoming].map(([i,p])=>[i,p.size])),queue=[...claims].filter(i=>indegree.get(i)===0);
 for(let i=0;i<queue.length;i++)for(const child of outgoing.get(queue[i])!){const next=indegree.get(child)!-1;indegree.set(child,next);if(next===0)queue.push(child);}
 if(queue.length!==claims.size)return invalid('cyclic_bridge',path);
 const reachable=new Set(given);let changed:boolean;
 do{changed=false;for(const r of edges)if(!reachable.has(r.claimId)&&r.premiseIds.every(p=>reachable.has(p))){reachable.add(r.claimId);changed=true;}}while(changed);
 if(reachable.size!==claims.size)return invalid('unreachable_bridge_claim',path);
 const relevant=new Set(c.goalIds),stack=[...relevant];
 for(let i=0;i<stack.length;i++)for(const p of incoming.get(stack[i])!)if(!relevant.has(p)){relevant.add(p);stack.push(p);}
 if([...claims].some(i=>!given.has(i)&&!relevant.has(i)))return invalid('irrelevant_bridge_claim',path);
}
const malformed=()=>Error('Несовместимое состояние моста доказательств.');
const stateKeys=[...configKeys,'steps','establishedIds','moves','mistakes','hintsUsed','lastOutcome','feedback','completed'];
export function readBridgeState(v:unknown,c:BridgePublicConfig):BridgeState{
 if(!shape(v,stateKeys)||!core(v)||v.title!==c.title||v.claims.length!==c.claimCount||v.goalIds.length!==c.goalCount||
  !array(v.steps,0,v.claims.length-v.givenIds.length)||!ids(v.establishedIds,v.givenIds.length,v.claims.length)||
  !integer(v.moves,0,proofBridgeLimits.moves)||!integer(v.mistakes,0,v.moves)||!integer(v.hintsUsed,0,v.moves-v.mistakes)||
  ![null,'correct','wrong','hint','finished'].includes(v.lastOutcome as string|null)||!(v.feedback===null||text(v.feedback,4600))||typeof v.completed!=='boolean')throw malformed();
 const known=new Set(v.givenIds),claims=new Set(v.claims.map(x=>x.id)),reasons=new Set(v.reasons.map(x=>x.id));
 for(const s of v.steps){
  if(!shape(s,['claimId','reasonId','premiseIds'])||!id(s.claimId)||!claims.has(s.claimId)||known.has(s.claimId)||!id(s.reasonId)||!reasons.has(s.reasonId)||!ids(s.premiseIds,1,proofBridgeLimits.premises)||!s.premiseIds.every(p=>known.has(p)))throw malformed();
  known.add(s.claimId);
 }
 if(!same(v.establishedIds,v.claims.filter(c=>known.has(c.id)).map(c=>c.id))||v.moves!==v.steps.length+v.mistakes+v.hintsUsed+(v.completed?1:0)||
  v.completed!==(v.lastOutcome==='finished')||v.completed&&!v.goalIds.every(i=>known.has(i))||(v.moves===0)!==(v.lastOutcome===null)||(v.moves===0)!==(v.feedback===null))throw malformed();
 return v as BridgeState;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
export function readBridgeProgress(v:unknown,c:BridgePublicConfig):BridgeProgress{
 if(!shape(v,['commands','state'])||!array(v.commands,0,proofBridgeLimits.moves))throw malformed();
 const state=readBridgeState(v.state,c),claims=new Set(state.claims.map(x=>x.id)),reasons=new Set(state.reasons.map(x=>x.id));
 const seen=new Set<string>(),history:BridgeCommand[]=[];
 for(const raw of v.commands){
  if(!record(raw)||Object.keys(raw).some(k=>!['operationId','kind','claimId','reasonId','premiseIds'].includes(k))||!uuid(raw.operationId)||seen.has(raw.operationId.toLowerCase()))throw malformed();
  if(raw.kind==='prove'){
   if(!id(raw.claimId)||!claims.has(raw.claimId)||!id(raw.reasonId)||!reasons.has(raw.reasonId)||!ids(raw.premiseIds,0,proofBridgeLimits.premises)||!raw.premiseIds.every(i=>claims.has(i)))throw malformed();
   history.push({operationId:raw.operationId,kind:raw.kind,claimId:raw.claimId,reasonId:raw.reasonId,premiseIds:raw.premiseIds});
  }else if(raw.kind==='hint'||raw.kind==='finish'){
   if(raw.claimId!=null||raw.reasonId!=null||raw.premiseIds!=null)throw malformed();
   history.push({operationId:raw.operationId,kind:raw.kind});
  }else throw malformed();
  seen.add(raw.operationId.toLowerCase());
 }
 if(state.moves!==history.length)throw malformed();
 return {history,state};
}
