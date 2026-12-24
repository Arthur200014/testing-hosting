import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const finance16Material='ege-task16-finance-worksheets-v1';
export const finance16Sheet=sheet=>`s${sheet}`;
export const finance16Task=(sheet,task)=>`${finance16Sheet(sheet)}-t${task}`;
export const finance16Sheets=Object.freeze(Array.from({length:12},(_,s)=>finance16Sheet(s)));
export const finance16Anchors=Object.freeze(finance16Sheets.flatMap(k=>Array.from({length:6},(_,t)=>k+'-t'+t)));
// Three exact static 24-task allowlists; keep the shared anchored codec unchanged.
const policies=[0,24,48].map(n=>anchoredGuidePolicy(finance16Anchors.slice(n,n+24)));
const policy={...policies[0],validInk:v=>policies.some(p=>p.validInk(v)),validCursor:v=>policies.some(p=>p.validCursor(v))};
export const validFinance16Ink=policy.validInk,validFinance16Cursor=policy.validCursor;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function validFinance16Action(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(exact(v,['type','sheet'])&&v.type==='view')return int(v.sheet,0,11);
 return exact(v,['type','anchor','ratio'])&&v.type==='focus'&&(finance16Sheets.includes(v.anchor)||finance16Anchors.includes(v.anchor))&&int(v.ratio,0,1000);
}
export function finance16InitialState(){return {sheet:0,focus:null,boardEpoch:0};}
export function finance16Reduce(state,v){switch(v.type){
 case 'clearBoard':return {...state,boardEpoch:state.boardEpoch+1,effect:null};
 case 'view':return {...state,sheet:v.sheet,focus:null,effect:null};
 case 'focus':{const k=finance16Sheet(state.sheet);if(v.anchor!==k&&!v.anchor.startsWith(k+'-t'))return state;return {...state,focus:{anchor:v.anchor,ratio:v.ratio},effect:{kind:'focus',id:'',anchor:v.anchor,ratio:v.ratio}};}
 default:return state;
}}
export function createFinance16TasAdapter(options){return createAnchoredGuideTasAdapter({...options,createState:finance16InitialState,reduce:finance16Reduce,policy:{...policy,materialId:finance16Material,prefix:'finance16',validAction:validFinance16Action}});}
