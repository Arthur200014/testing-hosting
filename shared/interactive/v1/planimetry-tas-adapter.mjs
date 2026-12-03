import {createTasInkAdapter} from './tas-ink-adapter.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clone=x=>JSON.parse(JSON.stringify(x));
export function createPlanimetryTasAdapter({channel,pageCount,cardIds,chapters,onError=()=>{}}){
 if(channel.session.materialId!=='ege-task17-geometry-freehand-v2'||channel.role!=='student'||channel.session.mode!=='personal')throw new Error('Этот режим планиметрии ещё проверяется.');
 const scope=channel.session.id,stream='personal',ids=new Set(cardIds),chapterSet=new Set(['all',...chapters]);
 const validPage=p=>Number.isSafeInteger(p)&&p>=1&&p<=pageCount;
 const validIds=a=>Array.isArray(a)&&a.length<=ids.size&&new Set(a).size===a.length&&a.every(id=>ids.has(id));
 const validGame=g=>g&&uuid.test(g.roundId)&&chapterSet.has(g.chapter)&&['all','errors'].includes(g.mode)&&
  ['pool','done','attempted','first','mistakes'].every(k=>validIds(g[k]))&&
  (g.cardId===null||ids.has(g.cardId)&&g.pool.includes(g.cardId))&&Array.isArray(g.order)&&g.order.length<=4&&
  g.order.every(x=>Number.isInteger(x)&&x>=0&&x<4)&&new Set(g.order).size===g.order.length&&
  (g.cardId===null||g.order.length===4)&&(g.selected===null||g.cardId!==null&&Number.isInteger(g.selected)&&g.selected>=0&&g.selected<g.order.length)&&
  Number.isInteger(g.shelf)&&g.shelf>=0&&g.shelf<=Math.ceil(ids.size/10)&&Number.isInteger(g.streak)&&g.streak>=0&&g.streak<=ids.size&&typeof g.open==='boolean'&&typeof g.started==='boolean';
 const validQuiz=q=>q&&Array.isArray(q.answers)&&q.answers.length<=100&&q.answers.every(x=>typeof x==='boolean')&&typeof q.review==='boolean'&&Number.isSafeInteger(q.startedAt)&&q.startedAt>=0;
 const validQuizKey=k=>/^\d{1,4}:1$/.test(k)&&validPage(Number(k.split(':')[0]));
 const validRevealKey=k=>/^free_\d{1,4}_1$/.test(k)&&validPage(Number(k.split('_')[1]));
 const state={page:1,game:null,quizzes:{},reveals:{}};
 let disposed=false;
 const ink=createTasInkAdapter({channel,scope,writeStream:stream,readStreams:[],surfacePattern:/^(?:p[1-9]\d{0,3}|k_[a-f0-9-]{36}_(?:\d{1,4}|summary))$/i,
  decodeMeta:v=>v?.kind==='page'&&validPage(v.page)?{kind:'page',page:v.page,limit:1}:v?.kind==='kitchen'&&uuid.test(v.roundId)?{kind:'kitchen',roundId:v.roundId,cardId:ids.has(v.cardId)?v.cardId:null}:null,onError});
 const off=channel.subscribe(stream,e=>{
  if(disposed)return;const v=e.value,k=e.target;
  if(e.kind==='ink'){ink.accept(e);return;}
  if(e.kind==='page'&&k==='planimetry:navigation'){const m=/^sheet:(\d{1,4})$/.exec(v);if(m&&validPage(Number(m[1])))state.page=Number(m[1]);}
  else if(e.kind==='object'&&k==='planimetry:game'&&validGame(v))state.game=clone(v);
  else if(e.kind==='object'&&k.startsWith('planimetry:quiz:')&&validQuizKey(k.slice(16))&&validQuiz(v))state.quizzes[k.slice(16)]=clone(v);
  else if(e.kind==='object'&&k.startsWith('planimetry:selfcheck:')&&validRevealKey(k.slice(21))&&typeof v?.open==='boolean')state.reveals[k.slice(21)]=v.open;
 });
 const send=(kind,target,value)=>disposed?Promise.reject(new Error('Lesson closed')):channel.send(stream,kind,target,value);
 return {scope,ink,read:()=>clone(state),
  navigate(page){return validPage(page)?send('page','planimetry:navigation','sheet:'+page):Promise.reject(new Error('Invalid sheet'));},
  game(value){return validGame(value)?send('object','planimetry:game',value):Promise.reject(new Error('Invalid game'));},
  quiz(page,slot,value){const k=page+':'+slot;return validQuizKey(k)&&validQuiz(value)?send('object','planimetry:quiz:'+k,value):Promise.reject(new Error('Invalid quiz'));},
  selfcheck(k,open){return validRevealKey(k)&&typeof open==='boolean'?send('object','planimetry:selfcheck:'+k,{open}):Promise.reject(new Error('Invalid check'));},
  dispose(){disposed=true;off();ink.dispose();}
 };
}
