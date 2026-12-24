// RT-05: bounded events for the existing ungraded circle diary. The only
// transport is the trusted TAS lesson channel, not a Firebase path provider.
import {createBoundedGuideTasAdapter} from './bounded-guide-tas-adapter.mjs';
export const trigTheoryMaterial='ege13-trig-diary-shared-guide-v1';
export const trigTheoryAction='trig:action',trigTheoryCursor='trig:cursor';
const seats=[0,1,2],deg=[0,30,45,90,180,270],chips=deg.flatMap(d=>['a-'+d,'c-'+d]);
const axes=['X','Y','T','C'];
const coords=new Map([['−1',-1],['−√3/2',-Math.sqrt(3)/2],['−√2/2',-Math.SQRT1_2],['−1/2',-.5],['0',0],['1/2',.5],['√2/2',Math.SQRT1_2],['√3/2',Math.sqrt(3)/2],['1',1],['−√3/3',-Math.sqrt(3)/3],['√3/3',Math.sqrt(3)/3]]);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const number=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const perm=(a,b)=>Array.isArray(a)&&a.length===b.length&&new Set(a).size===b.length&&a.every(v=>b.includes(v));
const safeAngle=s=>typeof s==='string'&&s.length<=48&&!/[\x00-\x1f\x7f<>&]/.test(s);
export function validTrigTheoryAction(v){
 if(!v||typeof v.type!=='string')return false;
 switch(v.type){
  case 'home':case 'levels':case 'perp':case 'hint':case 'next':case 'checkSort':case 'clearBoard':return exact(v,['type']);
  case 'startLevel':return exact(v,['type','level'])&&int(v.level,1,5);
  case 'axis':return exact(v,['type','axis'])&&axes.includes(v.axis);
  case 'value':return exact(v,['type','value','label'])&&coords.has(v.label)&&v.value===coords.get(v.label);
  case 'angles':return exact(v,['type','values'])&&Array.isArray(v.values)&&v.values.length>=1&&v.values.length<=2&&v.values.every(safeAngle);
  case 'startAssemble':return exact(v,['type','order'])&&perm(v.order,chips);
  case 'placeChip':return exact(v,['type','id','slotKind','slotDeg'])&&chips.includes(v.id)&&['a','c'].includes(v.slotKind)&&typeof v.slotDeg==='string'&&deg.map(String).includes(v.slotDeg);
  case 'startSort':case 'shuffleSort':return exact(v,['type','order'])&&perm(v.order,[0,1,2,3,4,5,6,7,8]);
  case 'pickSort':return exact(v,['type','index'])&&int(v.index,0,8);
  default:return false;
 }
}
const point=p=>Array.isArray(p)&&p.length===2&&p.every(x=>int(x,0,1000));
export function validTrigTheoryInk(v){
 if(!v||!int(v.epoch,0,65536)||!int(v.rev,1,65536))return false;
 if(v.deleted===true)return exact(v,['epoch','rev','deleted']);
 return exact(v,['epoch','rev','color','width','done','points'])&&typeof v.color==='string'&&/^#[a-f0-9]{6}$/i.test(v.color)&&
  int(v.width,1,30)&&typeof v.done==='boolean'&&Array.isArray(v.points)&&v.points.length>=1&&v.points.length<=256&&v.points.every(point);
}
export const validTrigTheoryCursor=v=>exact(v,['x','y','rev'])&&int(v.x,0,1000)&&int(v.y,0,1000)&&int(v.rev,1,Number.MAX_SAFE_INTEGER);

export function createTrigTheoryTasAdapter(options){
 return createBoundedGuideTasAdapter({...options,policy:{materialId:trigTheoryMaterial,prefix:'trig',validAction:validTrigTheoryAction,validInk:validTrigTheoryInk,validCursor:validTrigTheoryCursor}});
}
