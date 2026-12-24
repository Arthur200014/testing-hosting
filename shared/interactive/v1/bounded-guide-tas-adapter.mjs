// Shared finite-guide journal, used by explicitly registered, versioned material policies.
import {tasUuid} from './tas-ink-adapter.mjs';
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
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

export function createBoundedGuideTasAdapter({channel,createState,reduce,policy,onState=()=>{},onStatus=()=>{},onCursor=()=>{},onError=()=>{}}){
 const {materialId,prefix,validAction,validInk,validCursor,inkEncode=(_raw)=>({}),pointEncode=wirePoints,strokeDecode=strokeView,cursorEncode=(_anchor)=>({}),optimisticInk=false,cursorDecode=v=>({x:v.x/1000,y:v.y/1000,rev:v.rev})}=policy;
 if(!/^[a-z][a-z0-9-]{0,20}$/.test(prefix))throw Error('Некорректная политика');
 const maxSeats=policy.maxSeats===8&&materialId==='ege9-spongebob-guide-current-v1'?8:2;
 const {session,role,capabilities}=channel,teacher=role==='teacher',inspection=!!capabilities.readOnly;
 if(session.materialId!==materialId||session.materialVersion!==1||!['teacher','student'].includes(role)||!['teacher-led','shared','personal'].includes(session.mode)||
  !int(session.participantCount,1,maxSeats)||(!teacher&&!int(session.participantSlot,1,session.participantCount))||teacher&&session.mode==='personal')throw Error('Несовместимый урок');
 const seat=teacher?0:session.participantSlot;
 const owner='([0-'+session.participantCount+'])',guid='([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})';
 const strokeId=new RegExp('^s'+owner+'-'+guid+'$'),actionTarget=prefix+':action',cursorTarget=prefix+':cursor',inkTarget=new RegExp('^'+prefix+':stroke:'+owner+':'+guid+'$');
 let stream=teacher?'shared':inspection||session.mode==='personal'?'personal':'shared';
 if(!capabilities.streams.includes(stream))throw Error('Недоступный экран');
 const scenes=statesFor(createState),ink=empty(),inkOrder=empty(),drafts=empty(),heads={shared:0,personal:0},inkListeners=new Set(),releases=[];
 const queued=new Map();
 let ready=false,syncing=true,closed=false,running=false,timer=null,lastCursor=0,lastStatus={state:'syncing',pending:0};
 function showStatus(){const busy=queued.size+(running?1:0);onStatus(busy&&['ready','pending'].includes(lastStatus.state)?{...lastStatus,state:'pending',pending:Math.max(busy,lastStatus.pending??0)}:lastStatus);}
 function current(){return clone(scenes[stream]);}
 function snapshot(){
  const view={};for(const [id,v] of ink[stream])if(!v.deleted&&v.epoch===scenes[stream].boardEpoch)view[id]=strokeDecode(id,Number(strokeId.exec(id)[1]),v,inkOrder[stream].get(id));
  if(optimisticInk)for(const [id,{wire:v}] of drafts[stream]){
   const old=ink[stream].get(id);if(old?.deleted||v.epoch!==scenes[stream].boardEpoch||old&&v.rev<=old.rev)continue;
   if(v.deleted)delete view[id];else view[id]=strokeDecode(id,Number(strokeId.exec(id)[1]),v,heads[stream]+1);
  }
  return view;
 }
 function changed(){if(syncing||closed)return;onState(current());for(const cb of inkListeners)cb({val:snapshot});}
 function inkChanged(){if(syncing||closed)return;for(const cb of inkListeners)cb({val:snapshot});}
 const canWrite=(kind,which=stream)=>ready&&!closed&&capabilities.writable?.[which]?.includes(kind)===true;
 function apply(which,event){
  if(closed||!int(event.revision,1,65536)||event.revision<=heads[which])return;
  if(event.revision!==heads[which]+1)throw Error('Нарушена последовательность урока');
  const v=event.value,k=event.target;
  if(event.kind==='object'&&k===actionTarget&&validAction(v)){
   const old=scenes[which],next=reduce(old,v);
   // Transient FX are rendered once from a verified revision, not random IDs
   // generated while replaying past actions. ClearBoard only advances epoch.
   if(next.effect?.id!==old.effect?.id&&next.effect)next.effect.id=which+':'+event.revision;
   scenes[which]=next;heads[which]=event.revision;
   if(which===stream)changed();
   return;
  }
  if(event.kind==='object'&&which==='shared'&&k===cursorTarget&&validCursor(v)){
   heads[which]=event.revision;if(stream==='shared'&&!teacher&&!syncing)onCursor(cursorDecode(v));return;
  }
  const m=event.kind==='ink'&&inkTarget.exec(k);
  if(m&&validInk(v)){
   const id='s'+m[1]+'-'+m[2],old=ink[which].get(id);
   if(!old?.deleted&&(!old||v.rev>old.rev)){ink[which].set(id,clone(v));inkOrder[which].set(id,event.revision);if(which===stream)inkChanged();}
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
  if(!validAction(value)||value.type==='clearBoard'&&!teacher&&stream==='shared')throw Error('Недоступное действие');
  return send(stream,'object',actionTarget,value);
 }
 function choose(which){
  if(closed||teacher||inspection||!capabilities.streams.includes(which)||!['shared','personal'].includes(which))return false;
  stream=which;changed();onCursor(null);return true;
 }
 function newStrokeId(){return 's'+seat+'-'+tasUuid();}
 function targetFor(id){const m=strokeId.exec(id);if(!m||!uuid.test(m[2])||m[2]==='00000000-0000-0000-0000-000000000000')throw Error('Некорректный штрих');return {seat:Number(m[1]),target:prefix+':stroke:'+m[1]+':'+m[2]};}
 function schedule(){if(closed||running||timer!==null)return;timer=setTimeout(()=>{timer=null;void drain();},80);}
 async function drain(){
  if(running||closed||!queued.size)return;
  const [key,job]=queued.entries().next().value;queued.delete(key);running=true;
  try{await send(job.which,'ink',job.target,job.value);const draft=drafts[job.which].get(job.id);if(draft?.wire.rev===job.value.rev&&(job.value.done||job.value.deleted))drafts[job.which].delete(job.id);}
  catch(e){lastStatus={state:'conflict',pending:0};const draft=drafts[job.which].get(job.id);if(draft?.wire.rev===job.value.rev)drafts[job.which].delete(job.id);onError(e);if(!closed)inkChanged();}
  finally{running=false;showStatus();if(queued.size)schedule();}
 }
 function queueInk(id,patch,remove=false){
  const which=stream;
  if(!canWrite('ink',which))return Promise.reject(Error('Рисование недоступно'));
  const identity=targetFor(id),prior=drafts[which].get(id),confirmed=ink[which].get(id);
  if(confirmed?.deleted||identity.seat!==seat&&!(teacher&&which==='shared'&&remove))return Promise.resolve(); // learner may erase own lines only
  if(remove&&!prior&&!confirmed)return Promise.resolve();
  const next=remove?{epoch:scenes[which].boardEpoch,rev:Math.max(prior?.wire.rev??0,confirmed?.rev??0)+1,deleted:true}:
   (()=>{const raw={...prior?.raw,...patch},v={epoch:raw.epoch,rev:Math.max(prior?.wire.rev??0,confirmed?.rev??0)+1,color:String(raw.color??''),width:Number(raw.width),done:!!raw.done,points:pointEncode(raw.points),...inkEncode(raw)};drafts[which].set(id,{raw,wire:v});return v;})();
  if(!validInk(next))return Promise.reject(Error('Некорректные данные рисунка'));
  if(remove)drafts[which].set(id,{raw:prior?.raw??{},wire:next});
  queued.set(which+'|'+identity.target,{which,id,target:identity.target,value:next});if(optimisticInk)inkChanged();showStatus();schedule();return Promise.resolve();
 }
 function cursor(x,y,now=Date.now(),anchor){
  // Keep the existing visual pointer without flooding the durable journal.
  if(!teacher||!canWrite('object','shared')||now-lastCursor<400)return;
  lastCursor=now;
  const v={x:Math.round(Math.max(0,Math.min(1,x))*1000),y:Math.round(Math.max(0,Math.min(1,y))*1000),rev:now,...cursorEncode(anchor)};
  if(validCursor(v))void send('shared','object',cursorTarget,v).catch(()=>{});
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
