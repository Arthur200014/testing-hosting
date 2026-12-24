// A finite curriculum-specific patch grammar. No user-authored JSON paths,
// arbitrary HTML, score, or result writer is admitted to the protected journal.
import {createBoundedGuideTasAdapter} from './bounded-guide-tas-adapter.mjs';
export const mudTrigMaterial='ege07-mud-academy-trig-any-angle-guide';
const anchors=['hero','station1','station2','station3','station4','station5'];
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const bool=x=>typeof x==='boolean';
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const distinctNums=(v,min,max)=>Array.isArray(v)&&v.length<=max-min+1&&v.every(x=>int(x,min,max))&&new Set(v).size===v.length;
const anchor=x=>anchors.includes(x);
const point=x=>Array.isArray(x)&&x.length===2&&x.every(n=>int(n,0,1000));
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
export function validMudTrigInk(v){
 if(!v||!int(v.epoch,0,65536)||!int(v.rev,1,65536))return false;
 if(v.deleted===true)return exact(v,['epoch','rev','deleted']);
 return exact(v,['epoch','rev','anchor','color','width','done','points'])&&anchor(v.anchor)&&typeof v.color==='string'&&/^#[a-f0-9]{6}$/i.test(v.color)&&
  int(v.width,1,30)&&bool(v.done)&&Array.isArray(v.points)&&v.points.length>=1&&v.points.length<=256&&v.points.every(point);
}
export const validMudTrigCursor=v=>exact(v,['anchor','x','y','rev'])&&anchor(v.anchor)&&int(v.x,0,1000)&&int(v.y,0,1000)&&int(v.rev,1,Number.MAX_SAFE_INTEGER);
const clone=v=>JSON.parse(JSON.stringify(v));
export function mudTrigReduce(state,action){
 if(action.type==='clearBoard')return {...state,boardEpoch:state.boardEpoch+1};
 // Only whole typed station records and the finite progress array can change.
 return {...state,...clone(action.patch)};
}
export function createMudTrigTasAdapter(options){
 return createBoundedGuideTasAdapter({...options,reduce:mudTrigReduce,policy:{materialId:mudTrigMaterial,prefix:'mud-trig',validAction:validMudTrigAction,validInk:validMudTrigInk,validCursor:validMudTrigCursor,
  optimisticInk:true,inkEncode:raw=>({anchor:raw.anchorId}),pointEncode(points){
   if(!Array.isArray(points)||!points.length)return [];
   const n=Math.min(256,points.length);return Array.from({length:n},(_,i)=>points[n===1?0:Math.round(i*(points.length-1)/(n-1))]).map(p=>[p.x,p.y].map(x=>Math.max(0,Math.min(1000,Math.round(Number(x)*1000)))));
  },strokeDecode:(id,seat,v,revision)=>({id,anchorId:v.anchor,authorId:seat===0?'teacher':'student-'+seat,name:seat===0?'Учитель':'Ученик '+seat,color:v.color,width:v.width,done:v.done,epoch:v.epoch,rev:v.rev,updatedAt:revision,points:v.points.map(([x,y])=>({x:x/1000,y:y/1000}))}),
  cursorEncode:anchor=>({anchor}),cursorDecode:v=>({anchorId:v.anchor,x:v.x/1000,y:v.y/1000,at:v.rev})}});
}
