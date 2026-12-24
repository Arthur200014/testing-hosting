import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const vector2Material='ege-task02-vector-worksheets-v1';
export const vector2Sheet=(prototype,sheet)=>`p${prototype}-s${sheet}`;
export const vector2Task=(prototype,sheet,task)=>`${vector2Sheet(prototype,sheet)}-t${task}`;
export const vector2Sheets=Object.freeze(Array.from({length:5},(_,p)=>[vector2Sheet(p,0),vector2Sheet(p,1)]).flat());
export const vector2Anchors=Object.freeze(vector2Sheets.flatMap(k=>Array.from({length:6},(_,t)=>k+'-t'+t)));
// Two exact static 30-task allowlists; use the common anchored codec unchanged.
// A task-relative stroke follows the same task when a narrow screen reflows the worksheet.
const first=anchoredGuidePolicy(vector2Anchors.slice(0,30)),second=anchoredGuidePolicy(vector2Anchors.slice(30));
const policy={...first,validInk:v=>first.validInk(v)||second.validInk(v),validCursor:v=>first.validCursor(v)||second.validCursor(v)};
export const validVector2Ink=policy.validInk,validVector2Cursor=policy.validCursor;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function validVector2Action(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(exact(v,['type','prototypeIndex','sheet'])&&v.type==='view')return int(v.prototypeIndex,0,4)&&int(v.sheet,0,1);
 return exact(v,['type','anchor','ratio'])&&v.type==='focus'&&(vector2Sheets.includes(v.anchor)||vector2Anchors.includes(v.anchor))&&int(v.ratio,0,1000);
}
export function vector2InitialState(){return {prototype:0,sheet:0,focus:null,boardEpoch:0};}
export function vector2Reduce(state,v){switch(v.type){
 case 'clearBoard':return {...state,boardEpoch:state.boardEpoch+1,effect:null};
 case 'view':return {...state,prototype:v.prototypeIndex,sheet:v.sheet,focus:null,effect:null};
 case 'focus':{const k=vector2Sheet(state.prototype,state.sheet);if(v.anchor!==k&&!v.anchor.startsWith(k+'-t'))return state;return {...state,focus:{anchor:v.anchor,ratio:v.ratio},effect:{kind:'focus',id:'',anchor:v.anchor,ratio:v.ratio}};}
 default:return state;
}}
export function createVector2TasAdapter(options){return createAnchoredGuideTasAdapter({...options,createState:vector2InitialState,reduce:vector2Reduce,policy:{...policy,materialId:vector2Material,prefix:'vector2',validAction:validVector2Action}});}
