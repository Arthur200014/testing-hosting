// Fixed 17-prototype ungraded probability guide; only recipe IDs and bounded
// seeds cross the journal. Task text, solved values, answer fields, rendered
// HTML, member identity and legacy network/storage paths never do.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const probability5Material='ege05-probability-minion-guide-v3';
export const probability5Kinds=Object.freeze({
 p1:Object.freeze(['p05-01','p05-02','p05-07']),p2:Object.freeze(['p05-03','p05-04','p05-05','p05-06']),
 p3:Object.freeze(['p05-08','p05-12','p05-15']),p4:Object.freeze(['p05-09','p05-10','p05-11','p05-16','p05-17']),
 p5:Object.freeze(['p05-13','p05-14'])
});
const chapters=Object.keys(probability5Kinds);
export const probability5Anchors=Object.freeze(chapters.flatMap(k=>[k,'prob5-grid-'+k]));
const inkPolicy=anchoredGuidePolicy(probability5Anchors);
export const validProbability5Ink=inkPolicy.validInk,validProbability5Cursor=inkPolicy.validCursor;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const pair=(v,f)=>Array.isArray(v)&&v.length===2&&Object.hasOwn(v,0)&&Object.hasOwn(v,1)&&v.every(f);
export const validProbability5Chapter=(key,v)=>Object.hasOwn(probability5Kinds,key)&&exact(v,['kind','mode','seeds','revealed','visStep'])&&
 probability5Kinds[key].includes(v.kind)&&['one','two'].includes(v.mode)&&pair(v.seeds,n=>int(n,0,2147483647))&&v.seeds[0]!==v.seeds[1]&&
 pair(v.revealed,b=>typeof b==='boolean')&&pair(v.visStep,n=>int(n,0,7));
export function validProbability5Action(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(exact(v,['type','chapter','ratio'])&&v.type==='pull')return chapters.includes(v.chapter)&&int(v.ratio,0,1000);
 return exact(v,['type','chapter','value'])&&v.type==='chapter'&&validProbability5Chapter(v.chapter,v.value);
}
export function probability5InitialState(){
 return Object.fromEntries([...chapters.map((k,i)=>[k,{kind:probability5Kinds[k][0],mode:'two',seeds:[0,101+i],revealed:[false,false],visStep:[0,0]}]),['boardEpoch',0]]);
}
export function probability5Reduce(state,action){
 if(action.type==='clearBoard')return {...state,boardEpoch:state.boardEpoch+1,effect:null};
 if(action.type==='pull')return {...state,effect:{kind:'pull',id:'',chapter:action.chapter,ratio:action.ratio}};
 return {...state,[action.chapter]:JSON.parse(JSON.stringify(action.value)),effect:null};
}
export function createProbability5TasAdapter(options){
 return createAnchoredGuideTasAdapter({...options,createState:probability5InitialState,reduce:probability5Reduce,
  policy:{...inkPolicy,materialId:probability5Material,prefix:'probability5',validAction:validProbability5Action}});
}
