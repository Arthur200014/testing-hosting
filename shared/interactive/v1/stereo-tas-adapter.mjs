import {createTasInkAdapter,tasUuid} from './tas-ink-adapter.mjs';

// Narrow typed translation for the existing stereometry page. This is not a
// Firebase emulation: no arbitrary paths, transactions, lobbies or auth.
const snap=value=>({val:()=>JSON.parse(JSON.stringify(value))});
const validPage=n=>Number.isSafeInteger(n)&&n>=1&&n<=10000;
const validSection=v=>v==='all'||Number.isSafeInteger(v)&&v>=0&&v<=30;
const keyPattern=/^[1-9]\d{0,3}[AB]$/;
const boundedNumber=(x,max=10000)=>Number.isFinite(x)&&Math.abs(x)<=max;
const safeText=x=>typeof x==='string'&&x.length<=256&&!/[<>&]/.test(x);
export function createStereoTasAdapter({channel,initialPage,initialSection='all',onError=()=>{}}){
 if(channel.session.materialId!=='ege-task14-stereo-mini-v1'||!validPage(initialPage))throw new Error('Wrong lesson');
 // This first real-page slice is personal student mode only. Do not open
 // shared/paired lessons until slot assignment and private inspection land.
 if(channel.role!=='student'||channel.session.mode!=='personal')throw new Error('Этот режим стереометрии ещё проверяется.');
 const scope=channel.session.id,stream='personal',member='student-A';
 let state={page:initialPage,section:initialSection,limit:1,reveals:{},cameras:{},work:{},method:null},disposed=false,online=false;
 const stateListeners=new Set(),connectionListeners=new Set();
 const emit=()=>{for(const cb of stateListeners)cb(snap(state));};
 const validWork=value=>value&&typeof value==='object'&&validPage(value.task)&&typeof value.revision==='string'&&value.revision.length<=80&&
  (value.selected==null||boundedNumber(value.selected)||safeText(value.selected))&&Array.isArray(value.chain)&&value.chain.length<=12&&value.chain.every(k=>/^[A-Za-z]\w{0,8}$/.test(k))&&
  value.points&&typeof value.points==='object'&&Object.keys(value.points).length<=30&&Object.entries(value.points).every(([k,p])=>/^p\d{1,4}$/.test(k)&&p&&/^[A-Za-z]\w{0,8}$/.test(p.a)&&/^[A-Za-z]\w{0,8}$/.test(p.b)&&boundedNumber(p.value,100));
 const ink=createTasInkAdapter({channel,scope,writeStream:stream,readStreams:[],surfacePattern:/^task-[1-9]\d{0,3}-[AB](?:-sheet)?$/,onError});
 const un=channel.subscribe(stream,event=>{
  if(event.kind==='ink'){ink.accept(event);return;}
  const v=event.value,k=event.target;
  if(event.kind==='page'&&k==='stereo:navigation'){
   const m=/^task:(\d{1,4}):section:(all|\d{1,2})$/.exec(v);if(!m)return;
   const page=Number(m[1]),section=m[2]==='all'?'all':Number(m[2]);if(!validPage(page)||!validSection(section))return;
   state={...state,page,section};
  }else if(event.kind==='camera'&&k.startsWith('stereo:camera:')&&keyPattern.test(k.slice(14))&&boundedNumber(v?.angle,360)&&boundedNumber(v?.tilt,55)){
   state={...state,cameras:{...state.cameras,[k.slice(14)]:{angle:v.angle,tilt:v.tilt,actor:member}}};
  }else if(event.kind==='object'&&k.startsWith('stereo:work:')&&keyPattern.test(k.slice(12))&&validWork(v)){
   state={...state,work:{...state.work,[k.slice(12)]:{...v,actor:member}}};
  }else if(event.kind==='object'&&k==='stereo:method'&&validPage(v?.page)&&Number.isInteger(v.phase)&&v.phase>=0&&v.phase<=4&&boundedNumber(v.height,1)){
   state={...state,method:{page:v.page,open:Boolean(v.open),phase:v.phase,height:v.height,actor:member}};
  }else return;
  emit();
 });
 const off=channel.onStatus(s=>{online=['ready','pending'].includes(s.state);for(const cb of connectionListeners)cb(snap(online));});

 function send(kind,target,value){if(disposed)return Promise.reject(new Error('Lesson closed'));return channel.send(stream,kind,target,value);}
 const transport={
  ...ink,
  async update(path,value){
   if(path==='state'){
    const page=value?.page,section=value.section??state.section;
    if(!validPage(page)||!validSection(section))throw new Error('Invalid navigation');
    return send('page','stereo:navigation','task:'+page+':section:'+section);
   }
   if(path.startsWith('ink-v2/'))return ink.update(path,value);
   throw new Error('Unsupported stereometry update');
  },
  async set(path,value){
   const parts=path.split('/');
   if(parts.length===3&&parts[0]==='state'&&keyPattern.test(parts[2])){
    if(parts[1]==='cameras'&&boundedNumber(value?.angle,360)&&boundedNumber(value?.tilt,55))return send('camera','stereo:camera:'+parts[2],{angle:value.angle,tilt:value.tilt});
    if(parts[1]==='work'&&validWork(value))return send('object','stereo:work:'+parts[2],value);
   }
   if(path==='state/method')return send('object','stereo:method',value);
   throw new Error('Unsupported stereometry state');
  },
  subscribe(path,cb){if(path!=='state')throw new Error('Unsupported subscription');stateListeners.add(cb);cb(snap(state));return ()=>stateListeners.delete(cb);},
  subscribeConnection(cb){connectionListeners.add(cb);cb(snap(online));return ()=>connectionListeners.delete(cb);}
 };
 return {transport,member,scope,initialState:()=>snap(state).val(),dispose(){disposed=true;un();off();ink.dispose();stateListeners.clear();connectionListeners.clear();}};
}
