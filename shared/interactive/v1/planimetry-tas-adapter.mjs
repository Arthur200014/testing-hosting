import {createTasInkAdapter} from './tas-ink-adapter.mjs';
import {twoSeatLessonRouting} from './tas-lesson-channel.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clone=x=>JSON.parse(JSON.stringify(x));
export function createPlanimetryTasAdapter(options){return createAdapter(options,'ege-task17-geometry-freehand-v2');}
export function createTasksTasAdapter(options){return createAdapter({...options,cardIds:[],chapters:[]},'ege-task17-planimetry-tasks-v1');}
export function createFormulaTasAdapter(options){return createAdapter(options,'ege-task17-planimetry-kitchen-v1');}
function createAdapter({channel,pageCount,cardIds,chapters,onError=()=>{},onChange=()=>{}},materialId){
 if(channel.session.materialId!==materialId)throw new Error('Wrong lesson');
 const {teacher,personal,limit,slot,member,ownStream,navigationStream,inkStream,streams}=twoSeatLessonRouting(channel);
 const scope=channel.session.id,ids=new Set(cardIds),chapterSet=new Set(['all',...chapters]);
 const formula=materialId==='ege-task17-planimetry-kitchen-v1';
 const validPage=p=>Number.isSafeInteger(p)&&p>=1&&p<=pageCount;
 const validIds=a=>Array.isArray(a)&&a.length<=ids.size&&new Set(a).size===a.length&&a.every(id=>ids.has(id));
 const validGame=g=>g&&uuid.test(g.roundId)&&chapterSet.has(g.chapter)&&['all','errors'].includes(g.mode)&&
  ['pool','done','attempted','first','mistakes'].every(k=>validIds(g[k]))&&
  (g.cardId===null||ids.has(g.cardId)&&g.pool.includes(g.cardId))&&Array.isArray(g.order)&&g.order.length<=4&&
  g.order.every(x=>Number.isInteger(x)&&x>=0&&x<4)&&new Set(g.order).size===g.order.length&&
  (g.cardId===null||g.order.length===4)&&(g.selected===null||g.cardId!==null&&Number.isInteger(g.selected)&&g.selected>=0&&g.selected<g.order.length)&&
  Number.isInteger(g.shelf)&&g.shelf>=0&&g.shelf<=Math.ceil(ids.size/10)&&Number.isInteger(g.streak)&&g.streak>=0&&g.streak<=ids.size&&typeof g.open==='boolean'&&typeof g.started==='boolean'&&(!formula||g.finished===undefined||typeof g.finished==='boolean'&&(!g.finished||g.cardId===null&&g.selected===null));
 const validPublicGame=g=>validGame(g)&&g.selected===null&&
  ['attempted','first','mistakes'].every(k=>g[k].length===0)&&g.streak===0&&
  Number.isSafeInteger(g.nonce)&&g.nonce>=1&&g.nonce<=100000&&Number.isInteger(g.turn)&&g.turn>=1&&g.turn<=limit;
 const validAttempt=a=>a&&uuid.test(a.roundId)&&Number.isSafeInteger(a.nonce)&&a.nonce>=1&&a.nonce<=100000&&
  ids.has(a.cardId)&&Number.isInteger(a.selected)&&a.selected>=0&&a.selected<4;
 const attemptKey=a=>a.roundId+':'+a.nonce;
 const validQuiz=q=>q&&Array.isArray(q.answers)&&q.answers.length<=100&&q.answers.every(x=>typeof x==='boolean')&&typeof q.review==='boolean'&&Number.isSafeInteger(q.startedAt)&&q.startedAt>=0;
 const validQuizKey=k=>/^\d{1,4}:[12]$/.test(k)&&Number(k.split(':')[1])===slot&&validPage(Number(k.split(':')[0]));
 const validRevealKey=k=>/^free_\d{1,4}_[12]$/.test(k)&&Number(k.split('_')[2])<=limit&&validPage(Number(k.split('_')[1]));
 const state={page:1,game:null,publicGame:null,attempts:{},quizzes:{},reveals:{},sharedReveals:{}};
 const presentations=new Map();
 let disposed=false;
 const ink=createTasInkAdapter({channel,scope,writeStream:inkStream,readStreams:[],surfacePattern:/^(?:p[1-9]\d{0,3}|k_[a-f0-9-]{36}_(?:\d{1,4}|summary))$/i,
  decodeMeta:v=>v?.kind==='page'&&validPage(v.page)?{kind:'page',page:v.page,limit}:v?.kind==='kitchen'&&uuid.test(v.roundId)?{kind:'kitchen',roundId:v.roundId,cardId:ids.has(v.cardId)?v.cardId:null,...(materialId==='ege-task17-planimetry-kitchen-v1'&&Array.isArray(v.order)&&v.order.length===4&&new Set(v.order).size===4&&v.order.every(x=>Number.isInteger(x)&&x>=0&&x<4)?{order:v.order.slice()}: {})}:null,onError});
 const off=streams.map(stream=>channel.subscribe(stream,e=>{
  if(disposed)return;const v=e.value,k=e.target;
  const participant=teacher&&/^participant:[12]$/.test(stream)?Number(stream.slice(-1)):0;
  if(e.kind==='ink'){if(!participant)ink.accept(e);return;}
  if(stream===navigationStream&&e.kind==='page'&&k==='planimetry:navigation'){const m=/^sheet:(\d{1,4})$/.exec(v);if(m&&validPage(Number(m[1])))state.page=Number(m[1]);}
  else if(personal&&stream===ownStream&&e.kind==='object'&&k==='planimetry:game'&&validGame(v))state.game=clone(v);
  else if(!personal&&stream==='shared'&&e.kind==='object'&&k==='planimetry:game-public'&&validPublicGame(v)){
   state.publicGame=clone(v);
   if(formula&&v.cardId!==null&&!presentations.has(attemptKey(v)))presentations.set(attemptKey(v),{cardId:v.cardId,order:v.order.slice(),turn:v.turn});
  }
  else if(!personal&&e.kind==='object'&&k.startsWith('planimetry:attempt:')&&validAttempt(v)&&k==='planimetry:attempt:'+attemptKey(v)){
   const seat=teacher?participant:stream===ownStream?slot:0;
   if(!seat)return;
   state.attempts[seat+':'+attemptKey(v)]=clone(v);
  }
  else if(e.kind==='object'&&k.startsWith('planimetry:quiz:')&&validQuiz(v)){
   const key=k.slice(16);
   const allowed=participant?/^\d{1,4}:[12]$/.test(key)&&Number(key.split(':')[1])===participant&&validPage(Number(key.split(':')[0])):
    !teacher&&stream===ownStream&&validQuizKey(key);
   if(!allowed)return;
   state.quizzes[key]=clone(v);
  }
  else if(!teacher&&stream===ownStream&&e.kind==='object'&&k.startsWith('planimetry:selfcheck:')&&validRevealKey(k.slice(21))&&typeof v?.open==='boolean')state.reveals[k.slice(21)]=v.open;
  else if(stream==='shared'&&e.kind==='reveal'&&k.startsWith('planimetry:reveal:')&&validRevealKey(k.slice(18))&&typeof v==='boolean')state.sharedReveals[k.slice(18)]=v;
  else return;
  onChange(clone(state));
 }));
 const send=(stream,kind,target,value)=>disposed?Promise.reject(new Error('Lesson closed')):channel.send(stream,kind,target,value);
 return {scope,ink,slot,limit,member,teacher,personal,read:()=>clone(state),
  formulaProgress(roundId){
   if(!formula||personal)return null;
   const attempted=new Set(),first=new Set(),mistakes=new Set(),done=new Set();
   const ordered=Object.entries(state.attempts).filter(([,a])=>a.roundId===roundId).sort((a,b)=>a[1].nonce-b[1].nonce);
   for(const [key,a] of ordered){const p=presentations.get(attemptKey(a));if(!p||p.cardId!==a.cardId||Number(key.split(':')[0])!==p.turn)continue;
    const fresh=!attempted.has(a.cardId);attempted.add(a.cardId);
    if(p.order[a.selected]===0){if(fresh)first.add(a.cardId);done.add(a.cardId);mistakes.delete(a.cardId);}else mistakes.add(a.cardId);
   }
   return {attempted:[...attempted],first:[...first],mistakes:[...mistakes],done:[...done]};
  },
  navigate(page){return (teacher||personal)&&validPage(page)?send(navigationStream,'page','planimetry:navigation','sheet:'+page):Promise.reject(new Error('Invalid sheet'));},
  game(value){return personal&&validGame(value)?send(ownStream,'object','planimetry:game',value):Promise.reject(new Error('Invalid game'));},
  publicGame(value){return !personal&&teacher&&validPublicGame(value)?send('shared','object','planimetry:game-public',value):Promise.reject(new Error('Invalid public game'));},
  attempt(value){
   const g=state.publicGame;
   return !personal&&!teacher&&validAttempt(value)&&g?.open&&!g.finished&&g.turn===slot&&g.roundId===value.roundId&&
    g.nonce===value.nonce&&g.cardId===value.cardId&&!state.attempts[slot+':'+attemptKey(value)]?
    send('personal','object','planimetry:attempt:'+attemptKey(value),value):Promise.reject(new Error('Invalid game attempt'));
  },
  quiz(page,slot,value){const k=page+':'+slot;return !teacher&&validQuizKey(k)&&validQuiz(value)?send(ownStream,'object','planimetry:quiz:'+k,value):Promise.reject(new Error('Invalid quiz'));},
  selfcheck(k,open){return !teacher&&validRevealKey(k)&&Number(k.split('_')[2])===slot&&typeof open==='boolean'?send(ownStream,'object','planimetry:selfcheck:'+k,{open}):Promise.reject(new Error('Invalid check'));},
  reveal(k,open){return teacher&&validRevealKey(k)&&typeof open==='boolean'?send('shared','reveal','planimetry:reveal:'+k,open):Promise.reject(new Error('Invalid reveal'));},
  dispose(){disposed=true;for(const release of off)release();ink.dispose();}
 };
}
