// Versioned authored trigonometry guide: only fixed curriculum coordinates,
// bounded local seed and board data pass through TAS. No solution HTML/result.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const equationsGuideMaterial='ege13-guide-corporation-equations-v9';
export const detailKeys=Object.freeze(['base:1','base:2',...Array.from({length:9},(_,i)=>'p'+(i+1)+':1'),...Array.from({length:35},(_,i)=>'faq:'+(i+1))]);
export const tipKeys=Object.freeze(Array.from({length:9},(_,i)=>'p'+(i+1)));
export const sectionIds=Object.freeze(['','route','base','restrictions','partb',...tipKeys,'format','ideal','score','finish','faq']);
const skills=['skill-restriction-find','skill-restriction-zone','skill-tangent-branch','skill-candidate-check'];
const staticSteps=[5,5,5,5,5,5];
export const bankSteps=Object.freeze({p1:staticSteps,p2:[5,5,5,5,5,6],p3:staticSteps,p4:staticSteps,p5:[6,6,6,6,6,6],p6:[5,5,5,5,5,6],p7:[5,5,5,5,6,5],p8:staticSteps,p9:staticSteps});
export const practiceKeys=Object.freeze([...skills,'skill-b-generator',...tipKeys]);
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const int=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
const map=(v,keys,valid)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length>0&&Object.entries(v).every(([k,x])=>keys.includes(k)&&valid(x,k));
const bool=x=>typeof x==='boolean';
const card=(index=0)=>({index,open:false,shown:0});
const newCards=(pid)=>({seed:pid==='skill-b-generator'?173:null,cards:Array.from({length:pid==='skill-b-generator'?1:3},(_,i)=>card(Object.hasOwn(bankSteps,pid)?i:0))});
export const createEquationsGuideUi=()=>({angleRange:30,tabs:{reduction:'half',simple:'sin'},details:Object.fromEntries(detailKeys.map(k=>[k,false])),tips:Object.fromEntries(tipKeys.map(k=>[k,false])),practice:Object.fromEntries(practiceKeys.map(k=>[k,newCards(k)])),circleOverlayOpen:false,faqFilter:'all'});
function validPractice(v,pid){
 if(!exact(v,['seed','cards'])||!Array.isArray(v.cards)||v.cards.length!==(pid==='skill-b-generator'?1:3)||(pid==='skill-b-generator'?!int(v.seed,1,2147483646):v.seed!==null))return false;
 const bank=bankSteps[pid];return v.cards.every((c,slot)=>exact(c,['index','open','shown'])&&bool(c.open)&&(bank?[slot,slot+3].includes(c.index):c.index===0)&&(c.open?int(c.shown,1,bank?bank[c.index]:3):c.shown===0));
}
const validField=(v,k)=>{
 switch(k){
 case 'angleRange':return int(v,0,360)&&v%15===0;
 case 'tabs':return map(v,['reduction','simple'],(x,id)=>(id==='reduction'?['half','pi','three']:['sin','cos','tan']).includes(x));
 case 'details':return map(v,detailKeys,bool);
 case 'tips':return map(v,tipKeys,bool);
 case 'practice':return map(v,practiceKeys,validPractice);
 case 'circleOverlayOpen':return bool(v);
 case 'faqFilter':return ['all','a','b','score'].includes(v);
 default:return false;
 }
};
export const validEquationsGuidePatch=v=>map(v,Object.keys(createEquationsGuideUi()),validField);
export function validEquationsGuideAction(v){return exact(v,['type'])&&v.type==='clearBoard'||exact(v,['type','patch'])&&v.type==='patch'&&validEquationsGuidePatch(v.patch)||exact(v,['type','sectionId','sectionRatio','pageRatio'])&&v.type==='scroll'&&sectionIds.includes(v.sectionId)&&int(v.sectionRatio,0,1000)&&int(v.pageRatio,0,1000);}
const maps=['tabs','details','tips','practice'];
export function mergeEquationsGuidePatch(ui,patch){const next={...ui};for(const [k,v] of Object.entries(patch))next[k]=maps.includes(k)?{...ui[k],...v}:v;return next;}
export function diffEquationsGuideUi(previous,next){const patch={};for(const k of Object.keys(createEquationsGuideUi())){
 if(maps.includes(k)){const p={};for(const [id,v] of Object.entries(next[k]||{}))if(JSON.stringify(previous[k]?.[id])!==JSON.stringify(v))p[id]=v;if(Object.keys(p).length)patch[k]=p;}
 else if(previous[k]!==next[k])patch[k]=next[k];
 }return patch;}
export function equationsGuideReduce(state,action){if(action.type==='clearBoard')return {...state,boardEpoch:state.boardEpoch+1,effect:null};if(action.type==='scroll')return {...state,effect:{id:null,sectionId:action.sectionId,sectionRatio:action.sectionRatio/1000,pageRatio:action.pageRatio/1000}};
 const changed=Object.entries(action.patch.practice||{}).some(([id,g])=>g.seed!==state.ui.practice[id].seed||g.cards.some((c,i)=>c.index!==state.ui.practice[id].cards[i].index));return {ui:mergeEquationsGuidePatch(state.ui,action.patch),boardEpoch:state.boardEpoch+(changed?1:0),effect:null};}
// Preserve historic document-space Y rather than stretch existing lines when a
// detail expands. The explicitly versioned integer pixel bound is only this guide.
const inkYMax=262144,inkPolicy=anchoredGuidePolicy(['page-document'],inkYMax);
export const validEquationsGuideInk=inkPolicy.validInk,validEquationsGuideCursor=inkPolicy.validCursor;
export function createEquationsGuideTasAdapter(options){const policy={...inkPolicy,materialId:equationsGuideMaterial,prefix:'equations-guide',validAction:validEquationsGuideAction,
 pointEncode(points){if(!Array.isArray(points)||!points.length)return [];const count=Math.min(256,points.length);return Array.from({length:count},(_,i)=>points[count===1?0:Math.round(i*(points.length-1)/(count-1))]).map(([x,y])=>[Math.max(0,Math.min(1000,Math.round(Number(x)*1000))),Math.max(0,Math.min(inkYMax,Math.round(Number(y))))]);},
 strokeDecode:(id,seat,v,revision)=>({id,anchorId:v.anchor,authorId:seat===0?'teacher':'student-'+seat,authorName:seat===0?'Учитель':'Ученик '+seat,color:v.color,width:v.width,done:v.done,epoch:v.epoch,rev:v.rev,createdAt:revision,points:v.points.map(([x,y])=>[x/1000,y])})};
 return createAnchoredGuideTasAdapter({...options,reduce:equationsGuideReduce,policy});}
