import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const simpsons16Material='ege16-simpsons-guide-v5-realbank';
export const simpsons16Anchors=Object.freeze(['universal','basics','calculation','skills','deposit','equal','different','ap','complex','error-lab','situations','faq','finish','skill-percent','skill-prog','skill-system','dep3-practice','dep4-practice','eq19-practice','eq20-practice','diff33-practice','diff34-practice','ap45-practice','ap46-practice','cx71-practice','cx72-practice']);
// Fixed-point integers (one unit = 0.001), not arbitrary numeric strings or user answer text.
export const simpsons16Fields=Object.freeze({pBase:[0,1_000_000_000_000,600000],pRate:[0,1_000_000,15000],a1:[-1_000_000_000,1_000_000_000,420000],d:[-1_000_000_000,1_000_000_000,-30000],n:[1000,100000,5000],sysRealX:[-1_000_000,1_000_000,6000],sysRealY:[-1_000_000,1_000_000,4000],sysA:[-100000,100000,2000],sysB:[-100000,100000,3000]});
for(const bounds of Object.values(simpsons16Fields))Object.freeze(bounds);
const policy=anchoredGuidePolicy(simpsons16Anchors);
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function validSimpsons16Units(field,units){return Object.hasOwn(simpsons16Fields,field)&&int(units,simpsons16Fields[field][0],simpsons16Fields[field][1])&&(field!=='n'||units%1000===0);}
export function parseSimpsons16Units(field,text){if(typeof text!=='string'||text.length>24||!/^[-+]?\d+(?:\.\d{1,3})?$/.test(text))return null;const sign=text[0]==='-'?-1:1,body=text.replace(/^[-+]/,''),[whole,fraction='']=body.split('.');const value=sign*Number(BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0')||'0'));return validSimpsons16Units(field,value)?value:null;}
export function validSimpsons16Action(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(exact(v,['type','field','units'])&&v.type==='number')return validSimpsons16Units(v.field,v.units);
 if(exact(v,['type','mode'])&&v.type==='mode')return ['inc','dec'].includes(v.mode);
 return exact(v,['type','anchor','ratio'])&&v.type==='focus'&&simpsons16Anchors.includes(v.anchor)&&int(v.ratio,0,1000);
}
export function simpsons16InitialState(){return {values:Object.fromEntries(Object.entries(simpsons16Fields).map(([field,v])=>[field,v[2]])),mode:'inc',focus:null,boardEpoch:0};}
export function simpsons16Reduce(state,v){switch(v.type){
 case 'clearBoard':return {...state,boardEpoch:state.boardEpoch+1,effect:null};
 case 'number':return {...state,values:{...state.values,[v.field]:v.units},effect:null};
 case 'mode':return {...state,mode:v.mode,effect:null};
 case 'focus':return {...state,focus:{anchor:v.anchor,ratio:v.ratio},effect:{kind:'focus',id:'',anchor:v.anchor,ratio:v.ratio}};
 default:return state;
}}
export function createSimpsons16TasAdapter(options){return createAnchoredGuideTasAdapter({...options,createState:simpsons16InitialState,reduce:simpsons16Reduce,policy:{...policy,materialId:simpsons16Material,prefix:'simpsons16',validAction:validSimpsons16Action}});}
