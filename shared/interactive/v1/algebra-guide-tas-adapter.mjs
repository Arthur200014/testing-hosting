// The only distributed algebra state is a versioned curriculum seed and
// bounded task/option indices. Rendered formula and feedback stay local.
import {anchoredGuidePolicy,createAnchoredGuideTasAdapter} from './anchored-guide-tas-adapter.mjs';
export const algebraGuideMaterial='ege9-algebra-bikini-bottom-guide-v2';
export const algebraDemos=Object.freeze({transfer:4,balance:2,signs:2,brackets:2,fractions:2,denominator:4,tower:3,flip:3,proportion:4,bulldozer:4,powers:2,roots:4,inequality:2,isolate:2});
export const algebraChains=Object.freeze({xray:Object.freeze([2,2,2,5,5,5]),firstmove:Object.freeze([3,4,2,4,5]),boss:Object.freeze([5,5,5])});
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const uiKeys=['screen','stationId','mode','demoStep','xrayIndex','bossIndex','bossStep','firstMoveIndex','firstMoveStep','practiceIndex','seed','count','choice','transferSolved'];
export const createAlgebraGuideUi=()=>({screen:'map',stationId:'',mode:'show',demoStep:0,xrayIndex:0,bossIndex:0,bossStep:0,firstMoveIndex:0,firstMoveStep:0,practiceIndex:0,seed:0,count:0,choice:null,transferSolved:false});
export function algebraSeededRandom(seed){
 if(!int(seed,1,4294967295))throw Error('Некорректный ключ учебного примера');
 let x=seed>>>0;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296};
}
// Finite trusted generator output only: recognize its span-based fractions
// and arithmetic/linear expressions without eval or HTML interpretation.
// A null signature means prose or a more complex expression, not a valid match.
export function algebraGuideChoiceSignature(value){
 if(typeof value!=='string'||value.length>1200)return null;
 const root={cl:'root',children:[]},stack=[root];let at=0;
 while(at<value.length){
  if(value[at]==='<'){
   if(value.startsWith('</span>',at)){if(stack.length<2)return null;stack.pop();at+=7;continue;}
   const m=/^<span class="([a-z ]{1,32})">/.exec(value.slice(at));if(!m||stack.length>8)return null;
   const node={cl:m[1].trim(),children:[]};stack.at(-1).children.push(node);stack.push(node);at+=m[0].length;
  }else{const end=value.indexOf('<',at);stack.at(-1).children.push(value.slice(at,end<0?value.length:end));at=end<0?value.length:end;}
 }
 if(stack.length!==1)return null;
 function flatten(node){if(typeof node==='string')return node;
  if(node.cl==='frac'||node.cl==='frac smallfrac'){
   if(node.children.length!==2||node.children[0]?.cl!=='num'||node.children[1]?.cl!=='den')throw Error('fraction');
   return '(('+flatten(node.children[0])+')/('+flatten(node.children[1])+'))';
  }
  if(!['root','num','den','hot'].includes(node.cl))throw Error('span');return node.children.map(flatten).join('');
 }
 try{
  const normalized=flatten(root).replace(/\s/g,'').replace(/−/g,'-').replace(/[·×]/g,'*').replace(/:/g,'/').replace(/,/g,'.');
  if(!normalized||normalized.length>600)return null;
  const ts=normalized.match(/\d+(?:\.\d+)?|[xaymb()+\-*/]/g)||[];if(ts.join('')!==normalized||ts.length>180)return null;
  function valueAt(vars){let i=0,depth=0;
   function atom(){if(++depth>32)throw Error('depth');const t=ts[i++];let v;
    if(t==='+')v=atom();else if(t==='-')v=-atom();else if(t==='('){v=sum();if(ts[i++]!==')')throw Error('group');}
    else if(t&&/^\d/.test(t))v=Number(t);else if(t&&Object.hasOwn(vars,t))v=vars[t];else throw Error('token');depth--;return v;
   }
   function product(){let v=atom();while(i<ts.length){const t=ts[i];if(t==='*'||t==='/'){i++;const a=atom();v=t==='*'?v*a:v/a;}
    else if(t==='('||/^[_a-z0-9]/.test(t))v*=atom();else break;}return v;}
   function sum(){let v=product();while(ts[i]==='+'||ts[i]==='-'){const t=ts[i++],rhs=product();v=t==='+'?v+rhs:v-rhs;}return v;}
   const n=sum();if(i!==ts.length||!Number.isFinite(n)||Math.abs(n)>1e12)throw Error('value');return Math.abs(n)<1e-10?'0':n.toPrecision(11);
  }
  return [{x:2,a:3,y:5,m:7,b:11},{x:3,a:7,y:2,m:11,b:5},{x:5,a:11,y:7,m:2,b:3},{x:-2,a:5,y:-3,m:7,b:11}].map(valueAt).join('|');
 }catch{return null;}
}
export function validAlgebraGuideUi(v){
 if(!exact(v,uiKeys)||typeof v.stationId!=='string'||!['map','station'].includes(v.screen)||!['show','guided','self'].includes(v.mode)||!int(v.demoStep,0,5)||!int(v.xrayIndex,0,5)||!int(v.bossIndex,0,2)||!int(v.bossStep,0,5)||!int(v.firstMoveIndex,0,4)||!int(v.firstMoveStep,0,5)||!int(v.practiceIndex,0,15)||!int(v.seed,0,4294967295)||![0,1,15].includes(v.count)||typeof v.transferSolved!=='boolean')return false;
 const choice=v.choice,scope=choice?.scope;
 if(choice!==null&&(!exact(choice,['scope','option'])||!['practice','transform','boss'].includes(scope)||!int(choice.option,0,3)))return false;
 if(v.screen==='map')return uiKeys.every(k=>v[k]===createAlgebraGuideUi()[k]);
 const id=v.stationId,normal=Object.hasOwn(algebraDemos,id),special=Object.hasOwn(algebraChains,id);
 if(!normal&&!special)return false;
 if(v.mode==='show')return v.count===0&&v.seed===0&&v.practiceIndex===0&&choice===null&&!v.transferSolved&&
  (normal?v.demoStep<=algebraDemos[id]:id==='xray'?v.demoStep<=algebraChains.xray[v.xrayIndex]:v.demoStep===0);
 if(special){
  if(v.count!==0||v.seed!==0||v.practiceIndex!==0||v.transferSolved)return false;
  const step=id==='xray'?v.demoStep:id==='firstmove'?v.firstMoveStep:v.bossStep,limit=algebraChains[id][id==='xray'?v.xrayIndex:id==='firstmove'?v.firstMoveIndex:v.bossIndex];
  return step<=limit&&(choice===null||step<limit&&scope===(id==='boss'?'boss':'transform'));
 }
 if(id==='transfer'&&v.mode==='guided')return v.seed>=1&&v.count===0&&v.practiceIndex===0&&choice===null;
 const count=v.mode==='guided'?1:15;
 return v.count===count&&v.seed>=1&&v.practiceIndex<=(v.mode==='guided'?0:count)&&!v.transferSolved&&(choice===null||scope==='practice'&&v.practiceIndex<count);
}
export const validAlgebraGuideAction=v=>exact(v,['type'])&&v.type==='clearBoard'||exact(v,['type','ui'])&&v.type==='ui'&&validAlgebraGuideUi(v.ui);
const inkPolicy=anchoredGuidePolicy(['document']);
export const validAlgebraGuideInk=inkPolicy.validInk,validAlgebraGuideCursor=inkPolicy.validCursor;
export function algebraGuideReduce(state,action){
 if(action.type==='clearBoard')return {...state,boardEpoch:state.boardEpoch+1};
 const ui=JSON.parse(JSON.stringify(action.ui)),previous=state.ui;
 const changes=['screen','stationId','mode','seed','practiceIndex','xrayIndex','bossIndex','firstMoveIndex'].some(k=>previous[k]!==ui[k]);
 return {ui,boardEpoch:state.boardEpoch+(changes?1:0)};
}
export function createAlgebraGuideTasAdapter(options){
 const policy={...inkPolicy,materialId:algebraGuideMaterial,prefix:'algebra-guide',validAction:validAlgebraGuideAction,
  pointEncode(points){if(!Array.isArray(points)||!points.length)return [];const count=Math.min(256,points.length);return Array.from({length:count},(_,i)=>points[count===1?0:Math.round(i*(points.length-1)/(count-1))]).map(p=>p.map(x=>Math.max(0,Math.min(1000,Math.round(Number(x)*1000)))));},
  strokeDecode:(id,seat,v,revision)=>({id,anchorId:v.anchor,authorId:seat===0?'teacher':'student-'+seat,authorName:seat===0?'Учитель':'Ученик '+seat,color:v.color,width:v.width,done:v.done,epoch:v.epoch,rev:v.rev,createdAt:revision,points:v.points.map(([x,y])=>[x/1000,y/1000])})};
 return createAnchoredGuideTasAdapter({...options,reduce:algebraGuideReduce,policy});
}
