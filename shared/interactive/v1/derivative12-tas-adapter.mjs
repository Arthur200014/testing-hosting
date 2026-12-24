import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const derivative12Material='ege-task12-derivatives-guide-v1';
export const derivative12Protos=Object.freeze(Array.from({length:7},(_,i)=>'proto'+(i+1)));
export const derivative12Anchors=Object.freeze(['p1','p2','p2protos','p3','p4',...derivative12Protos]);
export const derivative12DeckSize=16;
const policy=anchoredGuidePolicy(derivative12Anchors);
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function validDerivative12Action(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(exact(v,['type','anchor','ratio'])&&v.type==='focus')return derivative12Anchors.includes(v.anchor)&&int(v.ratio,0,1000);
 if(exact(v,['type','proto','step'])&&v.type==='step')return derivative12Protos.includes(v.proto)&&int(v.step,0,3);
 return exact(v,['type','index','open'])&&v.type==='flip'&&int(v.index,0,derivative12DeckSize-1)&&typeof v.open==='boolean';
}
export function derivative12InitialState(){return {steps:Object.fromEntries(derivative12Protos.map(k=>[k,0])),flips:Array(derivative12DeckSize).fill(false),focus:{anchor:'p1',ratio:0},boardEpoch:0};}
export function derivative12Reduce(state,v){switch(v.type){
 case 'clearBoard':return {...state,boardEpoch:state.boardEpoch+1,effect:null};
 case 'focus':return {...state,focus:{anchor:v.anchor,ratio:v.ratio},effect:{kind:'focus',id:'',anchor:v.anchor,ratio:v.ratio}};
 case 'step':return {...state,steps:{...state.steps,[v.proto]:v.step},effect:null};
 case 'flip':return {...state,flips:state.flips.map((b,i)=>i===v.index?v.open:b),effect:null};
 default:return state;
}}
export function createDerivative12TasAdapter(options){return createAnchoredGuideTasAdapter({...options,createState:derivative12InitialState,reduce:derivative12Reduce,policy:{...policy,materialId:derivative12Material,prefix:'derivative12',validAction:validDerivative12Action}});}
