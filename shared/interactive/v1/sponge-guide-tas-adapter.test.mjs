import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {createInteractiveLessonBroker,interactiveLessonUrl} from '../../../platform/interactive-lesson-broker.mjs';
import {createAssignment} from '../../../platform/interactive-library.mjs';
import {spongeMaterial,spongeAnchors,validSpongeAction,validSpongeInk,validSpongeCursor,createSpongeGuideTasAdapter} from './sponge-guide-tas-adapter.mjs';
const uuid=i=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0');
const ink=anchor=>({epoch:0,rev:1,anchor,color:'#e53935',width:6,done:false,points:[[20,80],[50,120]]});
const session={id:uuid(20),materialId:spongeMaterial,materialVersion:1,mode:'shared',participantCount:8};
function setup(role,slot,mode='shared',count=8){
 const listeners=new Map(),sent=[],heads={shared:0,personal:0},streams=mode==='personal'?['personal']:role==='teacher'?['shared']:['shared','personal'];
 let closed=false;
 const ch={session:{...session,mode,participantSlot:slot,participantCount:count},role,
 capabilities:{streams,writable:role==='teacher'?{shared:['object','ink']}:mode==='shared'?{shared:['object','ink'],personal:['object','ink']}: {personal:['object','ink']}},
 subscribe(s,fn){listeners.set(s,fn);return ()=>listeners.delete(s);},onStatus(fn){fn({state:'ready'});return ()=>{};},
 async send(s,k,t,v){const e={revision:++heads[s],kind:k,target:t,value:v};sent.push({...e,stream:s});listeners.get(s)?.(e);return {revision:e.revision};},close(){closed=true;}};
 const adapter=createSpongeGuideTasAdapter({channel:ch}),emit=(s,k,t,v)=>listeners.get(s)?.({revision:++heads[s],kind:k,target:t,value:v});
 return {adapter,emit,sent,ch,closed:()=>closed};
}
const wait=async f=>{const end=Date.now()+2000;while(!f()){if(Date.now()>end)assert.fail('write acknowledgement timeout');await new Promise(r=>setTimeout(r,15));}};
test('28 exact sanitized anchors: only board ink/cursor and clear accepted; no answers, score, navigation or arbitrary text',()=>{
 assert.equal(spongeAnchors.length,28);assert.equal(new Set(spongeAnchors).size,28);
 for(const a of spongeAnchors){assert.equal(validSpongeInk(ink(a)),true);assert.equal(validSpongeCursor({anchor:a,x:0,y:1000,rev:1}),true);}
 assert.equal(validSpongeAction({type:'clearBoard'}),true);
 for(const v of [{type:'view',id:'algo'},{type:'sync-ui',id:'x',value:'text'},{type:'clearBoard',score:100},JSON.parse('{"type":"clearBoard","__proto__":{}}')])assert.ok(!validSpongeAction(v));
 for(const a of ['global-document','musicBtn','pad-invalid','practice-errors','<img>'])assert.equal(validSpongeInk(ink(a)),false);
 assert.equal(validSpongeInk({...ink('pad-korni'),points:Array.from({length:257},()=>[1,2])}),false);
 assert.equal(validSpongeInk({...ink('algo'),points:[[1001,0]]}),false);
 assert.equal(validSpongeInk({...ink('algo'),html:'private'}),false);
});
test('all eight seats emit only their own bounded target; shared and personal replay separate, teacher may erase peers',async()=>{
 const teacher=setup('teacher',0);let rendered={};teacher.adapter.drawing.subscribeSnapshot(s=>rendered=s.val());
 for(let slot=1;slot<=8;slot++){
  const learner=setup('student',slot);
  try{
   const id=learner.adapter.newStrokeId();assert.match(id,new RegExp('^s'+slot+'-'));
   await learner.adapter.drawing.set(id,{epoch:0,anchorId:'pad-korni',color:'#e53935',width:6,done:false,points:[{x:.02,y:.08},{x:.05,y:.12}]});
   await wait(()=>learner.sent.length===1);const e=learner.sent[0];assert.equal(e.target,'sponge-guide:stroke:'+slot+':'+id.slice(3));assert.equal(e.value.done,false);
   teacher.emit('shared',e.kind,e.target,e.value);assert.equal(rendered[id].authorId,'student-'+slot);
   assert.equal(learner.adapter.mayErase('s0-'+uuid(25)),false);assert.equal(learner.adapter.mayErase('s9-'+uuid(25)),false);
   const before=learner.sent.length;await learner.adapter.drawing.updateMany({['s0-'+uuid(25)]:null});assert.equal(learner.sent.length,before);
   await assert.rejects(learner.adapter.drawing.clear(),/Недоступное/);
   learner.adapter.choose('personal');assert.equal(learner.adapter.read().boardEpoch,0);await learner.adapter.drawing.clear();assert.equal(learner.adapter.read().boardEpoch,1);learner.adapter.choose('shared');assert.equal(learner.adapter.read().boardEpoch,0);
  }finally{learner.adapter.close();}
 }
 assert.equal(Object.keys(rendered).length,8);
 const last=Object.keys(rendered).find(id=>id.startsWith('s8-'));assert.equal(teacher.adapter.mayErase(last),true);
 await teacher.adapter.drawing.updateMany({[last]:null});await wait(()=>teacher.sent.length===1);assert.equal(teacher.sent[0].value.deleted,true);assert.equal(Object.keys(rendered).length,7);
 await teacher.adapter.drawing.clear();assert.deepEqual(rendered,{});teacher.adapter.close();
 assert.throws(()=>setup('student',9,'shared',9));
 const led=setup('student',8,'teacher-led');assert.equal(led.adapter.canInk(),false);led.adapter.choose('personal');assert.equal(led.adapter.canInk(),true);led.adapter.close();
 const seven=setup('teacher',0,'shared',7);assert.equal(seven.adapter.mayErase('s8-'+uuid(42)),false);seven.adapter.close();
});
test('eight-seat catalog/assignment/broker: no ninth, no private fanout, other finite guides remain two-seat',()=>{
 const roster=Array.from({length:9},(_,i)=>({membershipId:uuid(i+1),isApproved:true,slot:i+1}));
 const klass={kind:'group',id:uuid(20),members:roster};const material={id:spongeMaterial,version:1};const assign=(m,n)=>createAssignment({material:m,klass,mode:'shared',participantIds:roster.slice(0,n).map(x=>x.membershipId),requestId:uuid(21)});
 assert.equal(assign(material,8).participantIds.length,8);assert.throws(()=>assign(material,9),/восьми/);
 assert.throws(()=>assign({id:'ege-task16-finance-worksheets-v1',version:1},3),/двух/);
 assert.match(interactiveLessonUrl(spongeMaterial),/EGA\/9\/gaid\.html$/);
 const {port1,port2}=new MessageChannel(),subscribed=[];const client={subscribe(s){subscribed.push(s);return()=>{};},leave(){}};
 const b=createInteractiveLessonBroker({client,session:{...session,participantSlot:0},role:'teacher',teacherRoster:roster.slice(0,8),port:port1});b.start();assert.deepEqual(subscribed,['shared']);b.close();port2.close();
 for(const [m,count] of [[spongeMaterial,9],['ege-task16-finance-worksheets-v1',3]]){
  const {port1,port2}=new MessageChannel();try{assert.throws(()=>createInteractiveLessonBroker({client,session:{...session,materialId:m,participantCount:count,participantSlot:count},role:'student',port:port1}),/slot/);}finally{port1.close();port2.close();}
 }
});
