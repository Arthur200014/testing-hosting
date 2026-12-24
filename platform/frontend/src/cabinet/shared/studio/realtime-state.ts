import type {StudioParameter,StudioPublishedView} from './document';

export type StudioLiveRole='teacher'|'student';
export type StudioLiveMode='teacher-led'|'shared';
type Stream='shared'|'personal';
type Kind='page'|'object';
type EventValue=string|{value:number};
type Operation=Readonly<{stream:Stream;kind:Kind;target:string;value:EventValue}>;
type Frame=Readonly<{kind:string;target:string;value:unknown;revision:number}>;
export type StudioRuntimeStatus='connecting'|'syncing'|'ready'|'pending'|'offline'|'blocked'|'closed';
export type StudioRuntimeSnapshot=Readonly<{
 status:StudioRuntimeStatus;page:string;sharedParameters:Readonly<Record<string,number>>;
 personalParameters:Readonly<Record<string,number>>;notice:string;
}>;
export type StudioRealtimeTransport={
 connect:()=>Promise<unknown>;leave:()=>void;
 subscribe:(stream:Stream,handler:(frame:Frame)=>void,options:{checkpoint:true})=>()=>void;
 flush:()=>Promise<void>;
 send:(stream:Stream,kind:Kind,target:string,value:EventValue)=>Promise<{revision:number}>;
};
type StudioRuntimeOptions={
 document:StudioPublishedView;role:StudioLiveRole;mode:StudioLiveMode;
 transport:(onStatus:(status:{state:string})=>void)=>StudioRealtimeTransport;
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
 const sliders=new Map<string,StudioParameter>();
 for(const page of document.pages)for(const block of page.blocks)
  if(block.type==='graph'&&block.config.parameter)sliders.set(block.id,block.config.parameter);
 const owned=Object.fromEntries([...sliders].map(([id,p])=>[id,p.initial]));
 let status:StudioRuntimeStatus='connecting',page=document.pages[0]!.id,notice='';
 let sharedParameters={...owned},personalParameters={...owned};
 const heads:Record<Stream,number>={shared:0,personal:0};
 let joined=false,started=false,closed=false,running=false,timer:ReturnType<typeof setTimeout>|undefined;
 const listeners=new Set<()=>void>(),releases:(()=>void)[]=[];
 const optimistic=new Map<string,Operation>(),pending=new Map<string,Operation>();
 const active=()=>!closed&&joined&&status!=='blocked'&&status!=='closed';
 let snapshot:StudioRuntimeSnapshot={status,page,sharedParameters,personalParameters,notice};

 const transport=options.transport(({state})=>{
  if(closed)return;
  if(state==='blocked'||state==='closed'){
   status=state;joined=false;pending.clear();optimistic.clear();
   if(timer!==undefined){clearTimeout(timer);timer=undefined;}
   publish();return;
  }
  if(joined&&statusSet.has(state)){status=state as StudioRuntimeStatus;publish();}
 });
 function publish(){
  let currentPage=page;
  const shared={...sharedParameters},personal={...personalParameters};
  for(const entry of optimistic.values()){
   if(entry.kind==='page')currentPage=entry.value as string;
   else (entry.stream==='shared'?shared:personal)[entry.target.slice(parameterPrefix.length)]=(entry.value as {value:number}).value;
  }
  snapshot={status:running&&status==='ready'?'pending':status,page:currentPage,sharedParameters:shared,personalParameters:personal,notice};
  listeners.forEach(fn=>fn());
 }
 function apply(op:Operation,revision:number){
  if(!Number.isSafeInteger(revision)||revision<=heads[op.stream])return false;
  heads[op.stream]=revision;
  if(op.kind==='page'){page=op.value as string;return true;}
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
   joined=true;status='syncing';publish();
   releases.push(transport.subscribe('shared',frame=>incoming('shared',frame),{checkpoint:true}));
   if(role==='student')releases.push(transport.subscribe('personal',frame=>incoming('personal',frame),{checkpoint:true}));
   await transport.flush();
  }catch{
   if(closed)return;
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
 function dispose(){
  if(closed)return;closed=true;joined=false;status='closed';
  if(timer!==undefined)clearTimeout(timer);pending.clear();optimistic.clear();
  for(const release of releases.splice(0))release();
  transport.leave();listeners.clear();publish();
 }
 return {start,setPage,setParameter,dispose,subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};},getSnapshot:()=>snapshot};
}
