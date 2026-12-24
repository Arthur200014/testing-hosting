// Seven ungraded logarithm stations, fixed teaching mechanics only.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const logTheoryMaterial='ege06-log-academy-shrek-guide';
const stationNames=['s1','s2','s3','s4','s5','s6','s7'];
const inkPolicy=anchoredGuidePolicy(['hero',...stationNames]);
export const validLogTheoryInk=inkPolicy.validInk,validLogTheoryCursor=inkPolicy.validCursor;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bool=v=>typeof v==='boolean';
const nullable=(v,f)=>v===null||f(v);
const unique=(v,max,test)=>Array.isArray(v)&&v.length<=max&&v.every(test)&&new Set(v).size===v.length;
const tiles=['3-2','2-5','5-7','7-9'];
const chain=v=>Array.isArray(v)&&v.length<=tiles.length&&v.every((pair,i)=>Array.isArray(pair)&&pair.length===2&&pair.every(n=>int(n,2,9))&&pair.join('-')===tiles[i]);
const hintType=['idle','correct','error','complete'];
const practice=v=>exact(v,['solved','hintKind','question','tip','reset'])&&unique(v.solved,8,n=>int(n,0,7))&&hintType.includes(v.hintKind)&&nullable(v.tip,n=>int(n,0,7))&&bool(v.reset)&&
 (v.hintKind==='idle'?v.reset&&v.solved.length===0&&v.question===null&&v.tip===null:v.hintKind==='complete'?v.solved.length===8&&v.question===null:
  int(v.question,0,7)&&(v.hintKind==='correct'?v.solved.includes(v.question):!v.solved.includes(v.question)&&v.tip===v.question));
const f={done:v=>unique(v,7,k=>stationNames.includes(k)),s1:v=>exact(v,['a','n'])&&[2,3,5,10].includes(v.a)&&int(v.n,0,5),
 s2:v=>exact(v,['n','touched'])&&int(v.n,0,5)&&int(v.touched,0,3),s3:v=>exact(v,['A','B','OP'])&&nullable(v.A,n=>int(n,1,5))&&nullable(v.B,n=>int(n,1,5))&&[null,'+','−'].includes(v.OP),
 s4:v=>exact(v,['k'])&&int(v.k,0,4),s5:v=>exact(v,['a'])&&[null,2,4,8,64].includes(v.a),
 s6:v=>exact(v,['order','placed'])&&unique(v.order,4,k=>tiles.includes(k))&&v.order.length===4&&chain(v.placed),s7:practice};
export function validLogTheoryAction(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(!exact(v,['type','patch'])||v.type!=='patch'||!v.patch||typeof v.patch!=='object'||Array.isArray(v.patch))return false;
 const keys=Object.keys(v.patch);return keys.length>=1&&keys.length<=2&&keys.every(k=>Object.hasOwn(f,k)&&f[k](v.patch[k]));
}
const clone=v=>JSON.parse(JSON.stringify(v));
export function mergeLogTheoryPatch(base,patch){
 const next={...base,...clone(patch)};
 if(patch.done)next.done=stationNames.filter(k=>base.done?.includes(k)||patch.done.includes(k));
 if(patch.s7){
  const old=base.s7,nextS7=next.s7;
  nextS7.solved=[...new Set([...(patch.s7.reset?[]:old?.solved||[]),...nextS7.solved])].sort((a,b)=>a-b);
  if(nextS7.solved.length===8){nextS7.hintKind='complete';nextS7.question=null;}
  else if(nextS7.hintKind==='error'&&nextS7.solved.includes(nextS7.question)){nextS7.hintKind='correct';}
  // Pending patches may include an explicit reset followed by a solution before
  // the coalescing deadline. Preserve that intentional reset when flushing.
  nextS7.reset=!!(old?.reset||nextS7.reset);
 }
 return next;
}
export function logTheoryReduce(state,action){
 if(action.type==='clearBoard')return {...state,boardEpoch:state.boardEpoch+1};
 const next=mergeLogTheoryPatch(state,action.patch);
 if(next.s7)next.s7={...next.s7,reset:false}; // a reset is an event, never sticky committed state
 const inferred=[...(next.s2?.touched>=3?['s2']:[]),...(next.s6?.placed.length===4?['s6']:[]),...(next.s7?.solved.length===8?['s7']:[])];
 next.done=stationNames.filter(k=>next.done?.includes(k)||inferred.includes(k));
 return next;
}
export function createLogTheoryTasAdapter(options){
 return createAnchoredGuideTasAdapter({...options,reduce:logTheoryReduce,policy:{...inkPolicy,materialId:logTheoryMaterial,prefix:'log-theory',validAction:validLogTheoryAction}});
}
