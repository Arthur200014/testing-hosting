import {createTasInkAdapter} from './tas-ink-adapter.mjs';
import {twoSeatLessonRouting} from './tas-lesson-channel.mjs';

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
 const {teacher,personal,limit,slot,member,ownStream,navigationStream,inkStream,streams}=twoSeatLessonRouting(channel);
 // Live answer text is shared only in a one-pupil shared lesson.
 // Scored work stays on its established private route.
 const sharedDrafts=channel.session.mode==='shared'&&limit===1;
 const scope=channel.session.id;
 let state={page:initialPage,section:initialSection,limit,reveals:{},cameras:{},work:{},drafts:{},method:null},disposed=false,online=false;
 const stateListeners=new Set(),connectionListeners=new Set();
 const emit=()=>{for(const cb of stateListeners)cb(snap(state));};
 const validWork=value=>value&&typeof value==='object'&&validPage(value.task)&&typeof value.revision==='string'&&value.revision.length<=80&&
  (value.selected==null||boundedNumber(value.selected)||safeText(value.selected))&&Array.isArray(value.chain)&&value.chain.length<=12&&value.chain.every(k=>/^[A-Za-z]\w{0,8}$/.test(k))&&
  value.points&&typeof value.points==='object'&&Object.keys(value.points).length<=30&&Object.entries(value.points).every(([k,p])=>/^p\d{1,4}$/.test(k)&&p&&/^[A-Za-z]\w{0,8}$/.test(p.a)&&/^[A-Za-z]\w{0,8}$/.test(p.b)&&boundedNumber(p.value,100));
 const validDraft=v=>v&&validPage(v.task)&&Number.isInteger(v.step)&&v.step>=-1&&v.step<=20&&safeText(v.text)&&v.text.length<=128&&safeText(v.revision)&&v.revision.length<=80;
 const ink=createTasInkAdapter({channel,scope,writeStream:inkStream,readStreams:[],surfacePattern:/^task-[1-9]\d{0,3}-[AB](?:-sheet)?$/,onError});
 const un=streams.map(stream=>channel.subscribe(stream,event=>{
  const participant=teacher&&/^participant:[12]$/.test(stream)?Number(stream.slice(-1)):0;
  const participantMember=participant===2?'student-B':'student-A';
  // Private ink remains in the read-only inspection view; never give a
  // writable shared drawing engine ownership of another person's private ink.
  if(event.kind==='ink'){if(!participant)ink.accept(event);return;}
  const v=event.value,k=event.target;
  if(stream===navigationStream&&event.kind==='page'&&k==='stereo:navigation'){
   const m=/^task:(\d{1,4}):section:(all|\d{1,2})$/.exec(v);if(!m)return;
   const page=Number(m[1]),section=m[2]==='all'?'all':Number(m[2]);if(!validPage(page)||!validSection(section))return;
   state={...state,page,section};
  }else if(stream==='shared'&&event.kind==='reveal'&&k.startsWith('stereo:reveal:')&&keyPattern.test(k.slice(14))&&typeof v==='boolean'){
   state={...state,reveals:{...state.reveals,[k.slice(14)]:v}};
  }else if(event.kind==='camera'&&k.startsWith('stereo:camera:')&&keyPattern.test(k.slice(14))&&boundedNumber(v?.angle,360)&&boundedNumber(v?.tilt,55)){
   state={...state,cameras:{...state.cameras,[k.slice(14)]:{angle:v.angle,tilt:v.tilt,actor:stream==='shared'?'shared':member}}};
  }else if(sharedDrafts&&stream==='shared'&&event.kind==='object'&&k.startsWith('stereo:draft:')&&/^[1-9]\d{0,3}A$/.test(k.slice(13))&&validDraft(v)){
   state={...state,drafts:{...state.drafts,[k.slice(13)]:v}};
  }else if((stream===ownStream||participant)&&event.kind==='object'&&k.startsWith('stereo:work:')&&keyPattern.test(k.slice(12))&&validWork(v)&&
    (!participant||k.endsWith(participant===2?'B':'A'))){
   state={...state,work:{...state.work,[k.slice(12)]:{...v,actor:participant?participantMember:member}}};
  }else if(stream===navigationStream&&event.kind==='object'&&k==='stereo:method'&&validPage(v?.page)&&Number.isInteger(v.phase)&&v.phase>=0&&v.phase<=4&&boundedNumber(v.height,1)){
   state={...state,method:{page:v.page,open:Boolean(v.open),phase:v.phase,height:v.height,actor:stream==='shared'&&!teacher?'teacher':member}};
  }else return;
  emit();
 }));
 const off=channel.onStatus(s=>{online=['ready','pending'].includes(s.state);for(const cb of connectionListeners)cb(snap(online));});

 function send(stream,kind,target,value){if(disposed)return Promise.reject(new Error('Lesson closed'));return channel.send(stream,kind,target,value);}
 const transport={
  ...ink,
  async update(path,value){
   if(path==='state'){
    if(!teacher&&!personal)throw new Error('Teacher controls navigation');
    const page=value?.page,section=value.section??state.section;
    if(!validPage(page)||!validSection(section))throw new Error('Invalid navigation');
    return send(navigationStream,'page','stereo:navigation','task:'+page+':section:'+section);
   }
   if(path==='state/reveals'&&teacher){
    const entries=Object.entries(value||{});
    if(entries.length!==1||!keyPattern.test(entries[0][0])||typeof entries[0][1]!=='boolean')throw new Error('Invalid reveal');
    return send('shared','reveal','stereo:reveal:'+entries[0][0],entries[0][1]);
   }
   if(path.startsWith('ink-v2/'))return ink.update(path,value);
   throw new Error('Unsupported stereometry update');
  },
  async set(path,value){
   const parts=path.split('/');
   if(parts.length===3&&parts[0]==='state'&&keyPattern.test(parts[2])){
    if(parts[1]==='cameras'&&boundedNumber(value?.angle,360)&&boundedNumber(value?.tilt,55))return send(teacher||channel.session.mode==='shared'?'shared':'personal','camera','stereo:camera:'+parts[2],{angle:value.angle,tilt:value.tilt});
    if(sharedDrafts&&parts[1]==='drafts'&&parts[2].endsWith('A')&&validDraft(value))return send('shared','object','stereo:draft:'+parts[2],value);
    if(parts[1]==='work'&&validWork(value))return send(ownStream,'object','stereo:work:'+parts[2],value);
   }
   if(path==='state/method'&&(teacher||personal))return send(navigationStream,'object','stereo:method',value);
   throw new Error('Unsupported stereometry state');
  },
  subscribe(path,cb){if(path!=='state')throw new Error('Unsupported subscription');stateListeners.add(cb);cb(snap(state));return ()=>stateListeners.delete(cb);},
  subscribeConnection(cb){connectionListeners.add(cb);cb(snap(online));return ()=>connectionListeners.delete(cb);}
 };
 return {transport,member,scope,slot,personal,sharedDrafts,initialState:()=>snap(state).val(),dispose(){disposed=true;for(const release of un)release();off();ink.dispose();stateListeners.clear();connectionListeners.clear();}};
}
