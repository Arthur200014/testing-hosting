import {annotationSurfaceParts,annotationRoleCanWrite,studioAnnotationPrefix} from './annotation-model';
import type {StudioParameter,StudioPublishedView} from './document';
import {studioInkActor,studioInkPrefix,validStudioInkSnapshot,type StudioInkSnapshot} from './drawing-model';

export type StudioLiveRole='teacher'|'student';
export type StudioLiveMode='teacher-led'|'shared';
type Stream='shared'|'personal';
type Kind='page'|'object'|'ink';
type EventValue=string|{value:number}|{strokes:StudioInkSnapshot};
type Operation=Readonly<{stream:Stream;kind:Kind;target:string;value:EventValue}>;
type Frame=Readonly<{kind:string;target:string;value:unknown;revision:number;actor?:string}>;
export type StudioRuntimeStatus='connecting'|'syncing'|'ready'|'pending'|'offline'|'blocked'|'closed'|'ended';
export type StudioVisibleInk=Readonly<{own:StudioInkSnapshot;peers:ReadonlyArray<StudioInkSnapshot>}>;
export type StudioRuntimeSnapshot=Readonly<{
 status:StudioRuntimeStatus;page:string;sharedParameters:Readonly<Record<string,number>>;
 personalParameters:Readonly<Record<string,number>>;notice:string;
 sharedInk:Readonly<Record<string,StudioVisibleInk>>;personalInk:Readonly<Record<string,StudioVisibleInk>>;
 sharedAnnotations:Readonly<Record<string,StudioVisibleInk>>;personalAnnotations:Readonly<Record<string,StudioVisibleInk>>;annotationAvailable:boolean;
}>;
export type StudioRealtimeTransport={
 connect:()=>Promise<unknown>;leave:()=>void;readonly memberId?:string|null;
 subscribe:(stream:Stream,handler:(frame:Frame)=>void,options:{checkpoint:true})=>()=>void;
 flush:()=>Promise<void>;
 send:(stream:Stream,kind:Kind,target:string,value:EventValue)=>Promise<{revision:number}>;
};
type StudioRuntimeOptions={
 document:StudioPublishedView;role:StudioLiveRole;mode:StudioLiveMode;
 transport:(onStatus:(status:{state:string;code?:string})=>void)=>StudioRealtimeTransport;
 validateJoin:(value:unknown)=>boolean;coalesceMs?:number;
};
const navigation='studio:navigation',parameterPrefix='studio:parameter:';
const statusSet=new Set<string>(['syncing','ready','pending','offline','blocked','closed']);
const key=(op:Operation)=>op.stream+'|'+op.target;
const validLevel=(p:StudioParameter,n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=p.min&&n<=p.max&&
 Math.abs((n-p.min)/p.step-Math.round((n-p.min)/p.step))<=1e-8;

export function createStudioRealtime(options:StudioRuntimeOptions){
 const {document,role,mode,validateJoin}=options;
 const pages=new Set(document.pages.map(page=>page.id));
 const sliders=new Map<string,StudioParameter>(),drawings=new Set<string>();
 for(const page of document.pages)for(const block of page.blocks)
  if(block.type==='graph'&&block.config.parameter)sliders.set(block.id,block.config.parameter);
  else if(block.type==='drawing')drawings.add(block.id);
 const owned=Object.fromEntries([...sliders].map(([id,p])=>[id,p.initial]));
 let status:StudioRuntimeStatus='connecting',page=document.pages[0]!.id,notice='';
 let sharedParameters={...owned},personalParameters={...owned};
 const ink:Record<Stream,Map<string,StudioInkSnapshot>>={shared:new Map(),personal:new Map()};
 let member:string|null=null;
 const heads:Record<Stream,number>={shared:0,personal:0};
 let joined=false,started=false,closed=false,running=false,timer:ReturnType<typeof setTimeout>|undefined;
 const listeners=new Set<()=>void>(),releases:(()=>void)[]=[];
 const optimistic=new Map<string,Operation>(),pending=new Map<string,Operation>();
 const active=()=>!closed&&joined&&status!=='blocked'&&status!=='closed'&&status!=='ended';
 let snapshot:StudioRuntimeSnapshot={status,page,sharedParameters,personalParameters,notice,sharedInk:{},personalInk:{},sharedAnnotations:{},personalAnnotations:{},annotationAvailable:false};

 const transport=options.transport(({state,code})=>{
  if(closed)return;
  if(state==='blocked'||state==='closed'){
   status=code==='ROOM_ENDED'?'ended':state;joined=false;pending.clear();optimistic.clear();
   if(timer!==undefined){clearTimeout(timer);timer=undefined;}
   publish();return;
  }
  if(joined&&statusSet.has(state)){status=state as StudioRuntimeStatus;publish();}
 });
 function inkView(values:Map<string,StudioInkSnapshot>){
  return Object.fromEntries([...drawings].map(id=>{
   const prefix=studioInkPrefix+id+':';
   return [id,{own:values.get(prefix+member)??[],peers:[...values].filter(([key])=>key.startsWith(prefix)&&key!==prefix+member).map(([,value])=>value)}];
  }));
 }
 function annotationView(values:Map<string,StudioInkSnapshot>){
  const surfaces=new Map<string,{own:StudioInkSnapshot;peers:StudioInkSnapshot[]}>();
  for(const [target,strokes] of values){
   if(!target.startsWith(studioAnnotationPrefix))continue;
   const body=target.slice(studioAnnotationPrefix.length),i=body.lastIndexOf(':'),surface=body.slice(0,i);
   if(i<1||!annotationSurfaceParts(document,surface))continue;
   const entry=surfaces.get(surface)??{own:[],peers:[]};
   if(body.slice(i+1)===member)entry.own=strokes;else entry.peers.push(strokes);
   surfaces.set(surface,entry);
  }
  return Object.fromEntries(surfaces);
 }
 function publish(){
  let currentPage=page;
  const shared={...sharedParameters},personal={...personalParameters};
  const sharedInk=new Map(ink.shared),personalInk=new Map(ink.personal);
  for(const entry of optimistic.values()){
   if(entry.kind==='page')currentPage=entry.value as string;
   else if(entry.kind==='ink')(entry.stream==='shared'?sharedInk:personalInk).set(entry.target,(entry.value as {strokes:StudioInkSnapshot}).strokes);
   else (entry.stream==='shared'?shared:personal)[entry.target.slice(parameterPrefix.length)]=(entry.value as {value:number}).value;
  }
  snapshot={status:running&&status==='ready'?'pending':status,page:currentPage,sharedParameters:shared,personalParameters:personal,notice,sharedInk:inkView(sharedInk),personalInk:inkView(personalInk),sharedAnnotations:annotationView(sharedInk),personalAnnotations:annotationView(personalInk),annotationAvailable:!!member};
  listeners.forEach(fn=>fn());
 }
 function apply(op:Operation,revision:number){
  if(!Number.isSafeInteger(revision)||revision<=heads[op.stream])return false;
  heads[op.stream]=revision;
  if(op.kind==='page'){page=op.value as string;return true;}
  if(op.kind==='ink'){ink[op.stream].set(op.target,(op.value as {strokes:StudioInkSnapshot}).strokes);return true;}
  const id=op.target.slice(parameterPrefix.length),value=(op.value as {value:number}).value;
  if(op.stream==='shared')sharedParameters={...sharedParameters,[id]:value};
  else personalParameters={...personalParameters,[id]:value};
  return true;
 }
 function incoming(stream:Stream,frame:Frame){
  let op:Operation|undefined;
  if(stream==='shared'&&frame.kind==='page'&&frame.target===navigation&&typeof frame.value==='string'&&pages.has(frame.value))
   op={stream,kind:'page',target:navigation,value:frame.value};
  else if(frame.kind==='object'&&frame.target.startsWith(parameterPrefix)){
   const parameter=sliders.get(frame.target.slice(parameterPrefix.length));
   const value=frame.value;
   if(parameter&&value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&Object.hasOwn(value,'value')&&validLevel(parameter,(value as {value:unknown}).value))
    op={stream,kind:'object',target:frame.target,value:{value:(value as {value:number}).value}};
  }
  else if(frame.kind==='ink'&&(frame.target.startsWith(studioInkPrefix)||frame.target.startsWith(studioAnnotationPrefix))){
   const annotation=frame.target.startsWith(studioAnnotationPrefix),wirePrefix=annotation?studioAnnotationPrefix:studioInkPrefix;
   const actor=studioInkActor(frame.actor),target=frame.target.slice(wirePrefix.length),i=target.lastIndexOf(':'),surface=target.slice(0,i);
   const v=frame.value;
   if(actor&&i>0&&target.slice(i+1)===actor&&(annotation?!!annotationSurfaceParts(document,surface):drawings.has(surface))&&(stream==='shared'||actor===member)&&
    v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===1&&Object.hasOwn(v,'strokes')&&validStudioInkSnapshot((v as {strokes:unknown}).strokes)){
    const prefix=wirePrefix+surface+':',keys=ink[stream];
    if(keys.has(frame.target)||[...keys.keys()].filter(k=>k.startsWith(prefix)).length<24)
     op={stream,kind:'ink',target:frame.target,value:{strokes:(v as {strokes:StudioInkSnapshot}).strokes}};
   }
  }
  // Existing SDK closes on a subscriber validation failure; never half-apply a
  // revision nor silently substitute a different Studio version.
  if(!op)throw Error('Invalid Studio event');
  if(apply(op,frame.revision))publish();
 }
 async function start(){
  if(started||closed)return;
  started=true;
  try{
   const identity=await transport.connect();
   if(closed)return;
   if(!validateJoin(identity))throw Error('Unexpected Studio session');
   member=studioInkActor(transport.memberId);
   if(drawings.size&&!member)throw Error('Missing Studio drawing actor');
   joined=true;status='syncing';publish();
   releases.push(transport.subscribe('shared',frame=>incoming('shared',frame),{checkpoint:true}));
   if(role==='student')releases.push(transport.subscribe('personal',frame=>incoming('personal',frame),{checkpoint:true}));
   await transport.flush();
  }catch{
   if(closed||status==='ended')return;
   joined=false;status='blocked';notice='Не удалось подтвердить подключение к этой версии урока.';
   try{transport.leave();}catch{}status='blocked';publish();
  }
 }
 function schedule(delay:number){
  if(!active()||running)return;
  if(timer!==undefined)clearTimeout(timer);
  timer=setTimeout(()=>{timer=undefined;void drain();},delay);
 }
 async function drain(){
  if(!active()||running||!pending.size)return;
  const next=pending.entries().next().value as [string,Operation]|undefined;
  if(!next)return;
  const [id,op]=next;
  pending.delete(id);running=true;publish();
  try{
   // SignalR transport owns operation IDs, expected revision, retry and the
   // uncertainty boundary. This reducer never resubmits an in-flight command.
   const receipt=await transport.send(op.stream,op.kind,op.target,op.value);
   if(active()){apply(op,receipt.revision);notice='';}
  }catch{
   if(active())notice='Изменение не сохранено. Показано подтверждённое состояние урока.';
  }finally{
   running=false;
   if(optimistic.get(id)===op)optimistic.delete(id);
   if(!closed){publish();if(pending.size)schedule(0);}
  }
 }
 const canChange=()=>active()&&(status==='ready'||status==='pending'||status==='offline');
 function enqueue(op:Operation,delay:number){
  if(!canChange())return false;
  const id=key(op);
  pending.set(id,op);optimistic.set(id,op);notice='';publish();schedule(delay);return true;
 }
 function setPage(value:string){
  return role==='teacher'&&pages.has(value)&&value!==snapshot.page&&enqueue({stream:'shared',kind:'page',target:navigation,value},0);
 }
 function setParameter(blockId:string,value:number,stream:Stream){
  const parameter=sliders.get(blockId);
  if(!parameter||!validLevel(parameter,value)||(stream!=='shared'&&stream!=='personal')||
   stream==='shared'&&role==='student'&&mode!=='shared'||stream==='personal'&&role!=='student')return false;
  if((stream==='shared'?snapshot.sharedParameters:snapshot.personalParameters)[blockId]===value)return false;
  return enqueue({stream,kind:'object',target:parameterPrefix+blockId,value:{value}},options.coalesceMs??140);
 }
 function setDrawing(blockId:string,strokes:StudioInkSnapshot,stream:Stream){
  if(!member||!drawings.has(blockId)||!validStudioInkSnapshot(strokes)||(stream!=='shared'&&stream!=='personal')||
   stream==='shared'&&role==='student'&&mode!=='shared'||stream==='personal'&&role!=='student')return false;
  const old=(stream==='shared'?snapshot.sharedInk:snapshot.personalInk)[blockId]?.own;
  if(JSON.stringify(old)===JSON.stringify(strokes))return false;
  const copy=strokes.map(stroke=>stroke.map(([x,y])=>[x,y] as const));
  return enqueue({stream,kind:'ink',target:studioInkPrefix+blockId+':'+member,value:{strokes:copy}},0);
 }
 function setAnnotation(surface:string,strokes:StudioInkSnapshot,stream:Stream){
  if(!member||!validStudioInkSnapshot(strokes)||(stream!=='shared'&&stream!=='personal')||
    !annotationRoleCanWrite(document,surface,role,stream,mode))return false;
  const old=(stream==='shared'?snapshot.sharedAnnotations:snapshot.personalAnnotations)[surface]?.own??[];
  if(JSON.stringify(old)===JSON.stringify(strokes))return false;
  const copy=strokes.map(stroke=>stroke.map(([x,y])=>[x,y] as const));
  return enqueue({stream,kind:'ink',target:studioAnnotationPrefix+surface+':'+member,value:{strokes:copy}},0);
 }
 function dispose(){
  if(closed)return;closed=true;joined=false;status='closed';
  if(timer!==undefined)clearTimeout(timer);pending.clear();optimistic.clear();
  for(const release of releases.splice(0))release();
  transport.leave();listeners.clear();publish();
 }
 return {start,setPage,setParameter,setDrawing,setAnnotation,dispose,canDispose:()=>!running&&!pending.size&&!optimistic.size,subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};},getSnapshot:()=>snapshot};
}
