// RT-05: bounded events for the existing ungraded circle diary. The only
// transport is the trusted TAS lesson channel, not a Firebase path provider.
import {tasUuid} from './tas-ink-adapter.mjs';
export const trigTheoryMaterial='ege13-trig-diary-shared-guide-v1';
export const trigTheoryAction='trig:action',trigTheoryCursor='trig:cursor';
const seats=[0,1,2],deg=[0,30,45,90,180,270],chips=deg.flatMap(d=>['a-'+d,'c-'+d]);
const axes=['X','Y','T','C'];
const coords=new Map([['−1',-1],['−√3/2',-Math.sqrt(3)/2],['−√2/2',-Math.SQRT1_2],['−1/2',-.5],['0',0],['1/2',.5],['√2/2',Math.SQRT1_2],['√3/2',Math.sqrt(3)/2],['1',1],['−√3/3',-Math.sqrt(3)/3],['√3/3',Math.sqrt(3)/3]]);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const number=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const perm=(a,b)=>Array.isArray(a)&&a.length===b.length&&new Set(a).size===b.length&&a.every(v=>b.includes(v));
const safeAngle=s=>typeof s==='string'&&s.length<=48&&!/[\x00-\x1f\x7f<>&]/.test(s);
export function validTrigTheoryAction(v){
 if(!v||typeof v.type!=='string')return false;
 switch(v.type){
  case 'home':case 'levels':case 'perp':case 'hint':case 'next':case 'checkSort':case 'clearBoard':return exact(v,['type']);
  case 'startLevel':return exact(v,['type','level'])&&int(v.level,1,5);
  case 'axis':return exact(v,['type','axis'])&&axes.includes(v.axis);
  case 'value':return exact(v,['type','value','label'])&&coords.has(v.label)&&v.value===coords.get(v.label);
  case 'angles':return exact(v,['type','values'])&&Array.isArray(v.values)&&v.values.length>=1&&v.values.length<=2&&v.values.every(safeAngle);
  case 'startAssemble':return exact(v,['type','order'])&&perm(v.order,chips);
  case 'placeChip':return exact(v,['type','id','slotKind','slotDeg'])&&chips.includes(v.id)&&['a','c'].includes(v.slotKind)&&typeof v.slotDeg==='string'&&deg.map(String).includes(v.slotDeg);
  case 'startSort':case 'shuffleSort':return exact(v,['type','order'])&&perm(v.order,[0,1,2,3,4,5,6,7,8]);
  case 'pickSort':return exact(v,['type','index'])&&int(v.index,0,8);
  default:return false;
 }
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const inkTarget=/^trig:stroke:([012]):([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const strokeId=/^s([012])-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const point=p=>Array.isArray(p)&&p.length===2&&p.every(x=>int(x,0,1000));
export function validTrigTheoryInk(v){
 if(!v||!int(v.epoch,0,65536)||!int(v.rev,1,65536))return false;
 if(v.deleted===true)return exact(v,['epoch','rev','deleted']);
 return exact(v,['epoch','rev','color','width','done','points'])&&typeof v.color==='string'&&/^#[a-f0-9]{6}$/i.test(v.color)&&
  int(v.width,1,30)&&typeof v.done==='boolean'&&Array.isArray(v.points)&&v.points.length>=1&&v.points.length<=256&&v.points.every(point);
}
export const validTrigTheoryCursor=v=>exact(v,['x','y','rev'])&&int(v.x,0,1000)&&int(v.y,0,1000)&&int(v.rev,1,Number.MAX_SAFE_INTEGER);
const clone=v=>JSON.parse(JSON.stringify(v));
const empty=()=>({shared:new Map(),personal:new Map()});
const statesFor=createState=>({shared:createState(),personal:createState()});
function wirePoints(points){
 if(!Array.isArray(points)||!points.length)return [];
 const count=Math.min(256,points.length);
 return Array.from({length:count},(_,i)=>points[count===1?0:Math.round(i*(points.length-1)/(count-1))])
  .map(p=>p.map(x=>Math.max(0,Math.min(1000,Math.round(Number(x)*1000)))));
}
function strokeView(id,seat,v){return {id,anchorId:'content-v2',authorId:seat===0?'teacher':'student-'+seat,authorName:seat===0?'Учитель':'Ученик '+seat,
 color:v.color,width:v.width,done:v.done,epoch:v.epoch,rev:v.rev,points:v.points.map(([x,y])=>[x/1000,y/1000])};}

export function createTrigTheoryTasAdapter({channel,createState,reduce,onState=()=>{},onStatus=()=>{},onCursor=()=>{},onError=()=>{}}){
 const {session,role,capabilities}=channel,teacher=role==='teacher',inspection=!!capabilities.readOnly;
 if(session.materialId!==trigTheoryMaterial||session.materialVersion!==1||!['teacher','student'].includes(role)||!['teacher-led','shared','personal'].includes(session.mode)||
  !int(session.participantCount,1,2)||(!teacher&&!int(session.participantSlot,1,session.participantCount))||teacher&&session.mode==='personal')throw Error('Несовместимый урок');
 const seat=teacher?0:session.participantSlot;
 let stream=teacher?'shared':inspection||session.mode==='personal'?'personal':'shared';
 if(!capabilities.streams.includes(stream))throw Error('Недоступный экран');
 const scenes=statesFor(createState),ink=empty(),drafts=empty(),heads={shared:0,personal:0},inkListeners=new Set(),releases=[];
 const queued=new Map();
 let ready=false,syncing=true,closed=false,running=false,timer=null,lastCursor=0,lastStatus={state:'syncing',pending:0};
 function showStatus(){const busy=queued.size+(running?1:0);onStatus(busy&&['ready','pending'].includes(lastStatus.state)?{...lastStatus,state:'pending',pending:Math.max(busy,lastStatus.pending??0)}:lastStatus);}
 function current(){return clone(scenes[stream]);}
 function snapshot(){
  const view={};for(const [id,v] of ink[stream])if(!v.deleted&&v.epoch===scenes[stream].boardEpoch)view[id]=strokeView(id,Number(strokeId.exec(id)[1]),v);
  return view;
 }
 function changed(){if(syncing||closed)return;onState(current());for(const cb of inkListeners)cb({val:snapshot});}
 function inkChanged(){if(syncing||closed)return;for(const cb of inkListeners)cb({val:snapshot});}
 const canWrite=(kind,which=stream)=>ready&&!closed&&capabilities.writable?.[which]?.includes(kind)===true;
 function apply(which,event){
  if(closed||!int(event.revision,1,65536)||event.revision<=heads[which])return;
  if(event.revision!==heads[which]+1)throw Error('Нарушена последовательность урока');
  const v=event.value,k=event.target;
  if(event.kind==='object'&&k===trigTheoryAction&&validTrigTheoryAction(v)){
   const old=scenes[which],next=reduce(old,v);
   // Transient FX are rendered once from a verified revision, not random IDs
   // generated while replaying past actions. ClearBoard only advances epoch.
   if(next.effect?.id!==old.effect?.id&&next.effect)next.effect.id=which+':'+event.revision;
   scenes[which]=next;heads[which]=event.revision;
   if(which===stream)changed();
   return;
  }
  if(event.kind==='object'&&which==='shared'&&k===trigTheoryCursor&&validTrigTheoryCursor(v)){
   heads[which]=event.revision;if(stream==='shared'&&!teacher&&!syncing)onCursor({x:v.x/1000,y:v.y/1000,rev:v.rev});return;
  }
  const m=event.kind==='ink'&&inkTarget.exec(k);
  if(m&&validTrigTheoryInk(v)){
   const id='s'+m[1]+'-'+m[2],old=ink[which].get(id);
   if(!old||v.rev>old.rev){ink[which].set(id,clone(v));if(which===stream)inkChanged();}
   heads[which]=event.revision;return;
  }
  throw Error('Недопустимое событие урока');
 }
 for(const which of ['shared','personal'])if(capabilities.streams.includes(which))releases.push(channel.subscribe(which,e=>{
  try{apply(which,e);}catch(err){closed=true;ready=false;onError(err);channel.close();}
 }));
 releases.push(channel.onStatus(s=>{
  if(closed)return;
  lastStatus=s;
  if(['closed','blocked'].includes(s.state)){ready=false;closed=true;showStatus();return;}
  if(s.state==='ready'||s.state==='pending'||s.state==='conflict'){
   const first=syncing;syncing=false;ready=true;if(first){
    // Historical replay must never play every old success/failure animation.
    scenes.shared.effect=null;scenes.personal.effect=null;changed();
   }
  }else if(s.state==='offline'||s.state==='syncing')ready=false;
  showStatus();
 }));
 async function send(which,kind,target,value){
  if(!canWrite(kind,which))throw Error('Изменения недоступны');
  const ack=await channel.send(which,kind,target,value);
  if(!closed)apply(which,{revision:ack.revision,kind,target,value});
  return ack;
 }
 async function action(value){
  if(!validTrigTheoryAction(value)||value.type==='clearBoard'&&!teacher&&stream==='shared')throw Error('Недоступное действие');
  return send(stream,'object',trigTheoryAction,value);
 }
 function choose(which){
  if(closed||teacher||inspection||!capabilities.streams.includes(which)||!['shared','personal'].includes(which))return false;
  stream=which;changed();onCursor(null);return true;
 }
 function newStrokeId(){return 's'+seat+'-'+tasUuid();}
 function targetFor(id){const m=strokeId.exec(id);if(!m||!uuid.test(m[2]))throw Error('Некорректный штрих');return {seat:Number(m[1]),target:'trig:stroke:'+m[1]+':'+m[2]};}
 function schedule(){if(closed||running||timer!==null)return;timer=setTimeout(()=>{timer=null;void drain();},80);}
 async function drain(){
  if(running||closed||!queued.size)return;
  const [key,job]=queued.entries().next().value;queued.delete(key);running=true;
  try{await send(job.which,'ink',job.target,job.value);const draft=drafts[job.which].get(job.id);if(draft?.wire.rev===job.value.rev&&(job.value.done||job.value.deleted))drafts[job.which].delete(job.id);}
  catch(e){lastStatus={state:'conflict',pending:0};onError(e);if(!closed)inkChanged();}
  finally{running=false;showStatus();if(queued.size)schedule();}
 }
 function queueInk(id,patch,remove=false){
  const which=stream;
  if(!canWrite('ink',which))return Promise.reject(Error('Рисование недоступно'));
  const identity=targetFor(id),prior=drafts[which].get(id),confirmed=ink[which].get(id);
  if(identity.seat!==seat&&!(teacher&&which==='shared'&&remove))return Promise.resolve(); // learner may erase own lines only
  if(remove&&!prior&&!confirmed)return Promise.resolve();
  const next=remove?{epoch:scenes[which].boardEpoch,rev:Math.max(prior?.wire.rev??0,confirmed?.rev??0)+1,deleted:true}:
   (()=>{const raw={...prior?.raw,...patch},v={epoch:raw.epoch,rev:Math.max(prior?.wire.rev??0,confirmed?.rev??0)+1,color:String(raw.color??''),width:Number(raw.width),done:!!raw.done,points:wirePoints(raw.points)};drafts[which].set(id,{raw,wire:v});return v;})();
  if(!validTrigTheoryInk(next))return Promise.reject(Error('Некорректные данные рисунка'));
  if(remove)drafts[which].set(id,{raw:prior?.raw??{},wire:next});
  queued.set(which+'|'+identity.target,{which,id,target:identity.target,value:next});showStatus();schedule();return Promise.resolve();
 }
 function cursor(x,y,now=Date.now()){
  // Keep the existing visual pointer without flooding the durable journal.
  if(!teacher||!canWrite('object','shared')||now-lastCursor<400)return;
  lastCursor=now;
  const v={x:Math.round(Math.max(0,Math.min(1,x))*1000),y:Math.round(Math.max(0,Math.min(1,y))*1000),rev:now};
  if(validTrigTheoryCursor(v))void send('shared','object',trigTheoryCursor,v).catch(()=>{});
 }
 const drawing={
  subscribeSnapshot(fn){inkListeners.add(fn);if(!syncing)fn({val:snapshot});return ()=>inkListeners.delete(fn);},
  set:(id,value)=>queueInk(id,value),update:(id,value)=>queueInk(id,value),
  updateMany:async updates=>{for(const [id,value] of Object.entries(updates))await queueInk(id,value,value===null);},
  clear:()=>action({type:'clearBoard'})
 };
 return {teacher,inspection,seat,read:current,stream:()=>stream,canWrite:()=>canWrite('object'),canInk:()=>canWrite('ink'),choose,action,drawing,newStrokeId,cursor,
  mayErase:id=>{const m=strokeId.exec(id);return !!m&&(Number(m[1])===seat||teacher&&stream==='shared');},
  close(){if(closed)return;closed=true;ready=false;if(timer!==null)clearTimeout(timer);queued.clear();for(const f of releases)f();inkListeners.clear();channel.close();}
 };
}
