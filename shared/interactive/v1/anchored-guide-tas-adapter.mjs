// Shared anchored ink policy for published, finite guides. Each caller provides
// a fixed static curriculum and exact allowed anchors, never document JSON.
import {createBoundedGuideTasAdapter} from './bounded-guide-tas-adapter.mjs';
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const point=x=>Array.isArray(x)&&x.length===2&&x.every(n=>int(n,0,1000));
export function anchoredGuidePolicy(anchors,inkYMax=1000){
 if(!int(inkYMax,1000,262144))throw Error('Недопустимый размер доски');
 const inkPoint=x=>Array.isArray(x)&&x.length===2&&int(x[0],0,1000)&&int(x[1],0,inkYMax);
 if(!Array.isArray(anchors)||!anchors.length||anchors.length>32||anchors.some(a=>typeof a!=='string'||!/^[a-z][a-z0-9-]{0,20}$/.test(a))||new Set(anchors).size!==anchors.length)throw Error('Недопустимые области урока');
 const allowed=new Set(anchors);
 function validInk(v){
  if(!v||!int(v.epoch,0,65536)||!int(v.rev,1,65536))return false;
  if(v.deleted===true)return exact(v,['epoch','rev','deleted']);
  return exact(v,['epoch','rev','anchor','color','width','done','points'])&&allowed.has(v.anchor)&&typeof v.color==='string'&&/^#[a-f0-9]{6}$/i.test(v.color)&&
   int(v.width,1,30)&&typeof v.done==='boolean'&&Array.isArray(v.points)&&v.points.length>=1&&v.points.length<=256&&v.points.every(inkPoint);
 }
 const validCursor=v=>exact(v,['anchor','x','y','rev'])&&allowed.has(v.anchor)&&int(v.x,0,1000)&&int(v.y,0,1000)&&int(v.rev,1,Number.MAX_SAFE_INTEGER);
 return Object.freeze({validInk,validCursor,optimisticInk:true,inkEncode:raw=>({anchor:raw.anchorId}),pointEncode(points){
  if(!Array.isArray(points)||!points.length)return [];
  const n=Math.min(256,points.length);return Array.from({length:n},(_,i)=>points[n===1?0:Math.round(i*(points.length-1)/(n-1))]).map(p=>[p.x,p.y].map(x=>Math.max(0,Math.min(1000,Math.round(Number(x)*1000)))));
 },strokeDecode:(id,seat,v,revision)=>({id,anchorId:v.anchor,authorId:seat===0?'teacher':'student-'+seat,name:seat===0?'Учитель':'Ученик '+seat,color:v.color,width:v.width,done:v.done,epoch:v.epoch,rev:v.rev,updatedAt:revision,points:v.points.map(([x,y])=>({x:x/1000,y:y/1000}))}),
 cursorEncode:anchor=>({anchor}),cursorDecode:v=>({anchorId:v.anchor,x:v.x/1000,y:v.y/1000,at:v.rev})});
}
export function createAnchoredGuideTasAdapter({policy,...options}){return createBoundedGuideTasAdapter({...options,policy});}
