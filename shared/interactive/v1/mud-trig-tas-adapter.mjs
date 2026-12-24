// A finite curriculum-specific patch grammar. No user-authored JSON paths,
// arbitrary HTML, score, or result writer is admitted to the protected journal.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const mudTrigMaterial='ege07-mud-academy-trig-any-angle-guide';
const anchors=['hero','station1','station2','station3','station4','station5'];
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const bool=x=>typeof x==='boolean';
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const distinctNums=(v,min,max)=>Array.isArray(v)&&v.length<=max-min+1&&v.every(x=>int(x,min,max))&&new Set(v).size===v.length;
const exam=v=>exact(v,['started','questionIndex','currentStep','questionClean','finished'])&&bool(v.started)&&int(v.questionIndex,0,19)&&int(v.currentStep,0,4)&&bool(v.questionClean)&&bool(v.finished)&&
 (!v.finished||!v.started&&v.questionIndex===19&&v.currentStep===4)&&
 (v.started||v.finished||v.questionIndex===0&&v.currentStep===0&&v.questionClean);
const field={
 journeyStarted:bool,
 done:v=>distinctNums(v,1,5),
 s1:v=>exact(v,['angle'])&&int(v.angle,-360,720)&&v.angle%15===0,
 s2:v=>exact(v,['step'])&&int(v.step,0,3),
 s3:v=>exact(v,['active','visited'])&&distinctNums(v.visited,1,4)&&(v.active===null&&v.visited.length===0||int(v.active,1,4)&&v.visited.includes(v.active)),
 s4:v=>exact(v,['gate','touched'])&&['even','odd'].includes(v.gate)&&bool(v.touched),
 exam
};
export function validMudTrigAction(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(!exact(v,['type','patch'])||v.type!=='patch'||!v.patch||typeof v.patch!=='object'||Array.isArray(v.patch))return false;
 const keys=Object.keys(v.patch);
 return keys.length>=1&&keys.length<=2&&keys.every(k=>Object.hasOwn(field,k)&&field[k](v.patch[k]));
}
const inkPolicy=anchoredGuidePolicy(anchors);
export const validMudTrigInk=inkPolicy.validInk,validMudTrigCursor=inkPolicy.validCursor;
const clone=v=>JSON.parse(JSON.stringify(v));
export function mudTrigReduce(state,action){
 if(action.type==='clearBoard')return {...state,boardEpoch:state.boardEpoch+1};
 // Only whole typed station records and the finite progress array can change.
 return {...state,...clone(action.patch),...(action.patch.done?{done:[...new Set([...(state.done||[]),...action.patch.done])].sort((a,b)=>a-b)}:{})};
}
export function createMudTrigTasAdapter(options){
 return createAnchoredGuideTasAdapter({...options,reduce:mudTrigReduce,policy:{...inkPolicy,materialId:mudTrigMaterial,prefix:'mud-trig',validAction:validMudTrigAction}});
}
