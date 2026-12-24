// Version-pinned finite teaching recipe, not generated HTML or a result writer.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const swamp7Material='ege07-swamp-guide-shrek-scroll-v3';
export const swamp7Counts=Object.freeze({powers:7,roots:7,logs:12,trig:15,mixed:41});
export const swamp7Topics=Object.freeze(Object.keys(swamp7Counts));
export const swamp7Properties=Object.freeze(['powers','roots','logs','mixed']);
export const swamp7Anchors=Object.freeze(['intro',...swamp7Topics.flatMap(t=>['theory-'+t,'practice-'+t])]);
const policy=anchoredGuidePolicy(swamp7Anchors);
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const kind=(topic,k)=>Object.hasOwn(swamp7Counts,topic)&&int(k,0,swamp7Counts[topic]-1);
const seed=n=>int(n,0,29999);
const slot=s=>typeof s==='string'&&/^(powers|roots|logs|trig|mixed)-[ab]$/.test(s);
export function validSwamp7Action(v){
 if(exact(v,['type'])&&v.type==='clearBoard')return true;
 if(exact(v,['type','anchor','ratio'])&&v.type==='pull')return swamp7Anchors.includes(v.anchor)&&int(v.ratio,0,1000);
 if(exact(v,['type','topic','index'])&&v.type==='property')return swamp7Properties.includes(v.topic)&&int(v.index,0,3);
 if(exact(v,['type','topic','kind','seeds'])&&v.type==='pair')return kind(v.topic,v.kind)&&Array.isArray(v.seeds)&&v.seeds.length===2&&Object.hasOwn(v.seeds,0)&&Object.hasOwn(v.seeds,1)&&v.seeds.every(seed)&&v.seeds[0]!==v.seeds[1];
 if(exact(v,['type','slot','kind','seed'])&&v.type==='slot')return slot(v.slot)&&kind(v.slot.slice(0,-2),v.kind)&&seed(v.seed);
 return exact(v,['type','slot','kind','seed','count'])&&v.type==='solution'&&slot(v.slot)&&kind(v.slot.slice(0,-2),v.kind)&&seed(v.seed)&&int(v.count,0,8);
}
export function swamp7InitialState(){return {properties:Object.fromEntries(swamp7Properties.map(t=>[t,0])),pairs:Object.fromEntries(swamp7Topics.map(t=>[t,{kind:0,seeds:[0,1]}])),solutions:{},boardEpoch:0};}
export function swamp7Reduce(state,v){
 switch(v.type){
 case 'clearBoard':return {...state,boardEpoch:state.boardEpoch+1,effect:null};
 case 'pull':return {...state,effect:{kind:'pull',id:'',anchor:v.anchor,ratio:v.ratio}};
 case 'property':return {...state,properties:{...state.properties,[v.topic]:v.index},effect:null};
 case 'pair':{const prior=state.pairs[v.topic],solutions={...state.solutions};for(const [i,suffix] of ['a','b'].entries())if(prior.kind!==v.kind||prior.seeds[i]!==v.seeds[i])delete solutions[v.topic+'-'+suffix];return {...state,pairs:{...state.pairs,[v.topic]:{kind:v.kind,seeds:[...v.seeds]}},solutions,effect:null};}
 case 'slot':{const topic=v.slot.slice(0,-2),i=v.slot.endsWith('-a')?0:1,prior=state.pairs[topic];if(prior.kind!==v.kind||v.seed===prior.seeds[1-i])return state;const seeds=[...prior.seeds],solutions={...state.solutions};if(seeds[i]===v.seed)return state;seeds[i]=v.seed;delete solutions[v.slot];return {...state,pairs:{...state.pairs,[topic]:{kind:v.kind,seeds}},solutions,effect:null};}
 case 'solution':{const t=v.slot.slice(0,-2),i=v.slot.endsWith('-a')?0:1,pair=state.pairs[t];if(pair.kind!==v.kind||pair.seeds[i]!==v.seed)return state;return {...state,solutions:{...state.solutions,[v.slot]:v.count},effect:null};}
 default:return state;
 }
}
export function createSwamp7TasAdapter(options){return createAnchoredGuideTasAdapter({...options,createState:swamp7InitialState,reduce:swamp7Reduce,policy:{...policy,materialId:swamp7Material,prefix:'swamp7',validAction:validSwamp7Action}});}
