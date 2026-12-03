import test from 'node:test';
import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {createInteractiveLessonBroker,createSandboxedInteractiveFrame,interactiveLessonUrl,interactiveCapabilities} from '../../../platform/interactive-lesson-broker.mjs';
import {acceptTasLessonChannel} from './tas-lesson-channel.mjs';
const session={id:'11111111-1111-4111-8111-111111111111',materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'shared',participantCount:2,participantSlot:1,secret:'must-not-cross'};
const id='22222222-2222-4222-8222-222222222222';
function fixture(role='student',mode='shared',onPdf=null){
 const {port1,port2}=new MessageChannel(),subscribers=new Map(),sent=[],messages=[];
 let left=0;
 const client={subscribe(stream,fn){subscribers.set(stream,fn);return ()=>subscribers.delete(stream);},
 send:async(...args)=>{sent.push(args);return {revision:1,secret:'never send'};},leave(){left++;}};
 const broker=createInteractiveLessonBroker({client,session:{...session,mode,participantSlot:role==='teacher'?0:1},role,port:port1,onPdf});
 port2.on('message',m=>messages.push(m));broker.start();
 const wait=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('message timeout');};
 const request=(stream,kind,value={x:1},extra={})=>port2.postMessage({type:'send',id,stream,kind,target:'point-a',value,...extra});
 return {broker,port2,sent,messages,subscribers,wait,request,left:()=>left,close(){broker.close();port2.close();}};
}
test('catalog rejects arbitrary URL and unknown version',()=>{
 assert.match(interactiveLessonUrl(session.materialId),/EGA\/14\/stereo-mini\.html$/);
 assert.throws(()=>interactiveLessonUrl('https://foreign.invalid'));assert.throws(()=>interactiveLessonUrl('__proto__'));
 assert.throws(()=>interactiveLessonUrl(session.materialId,2));
});
test('student cannot access teacher/foreign streams, private answer cannot enter shared stream',async()=>{
 const f=fixture();try{
 await f.wait(()=>f.messages.length===1);assert.deepEqual([...f.subscribers.keys()],['shared','personal']);
 for(const [stream,kind] of [['teacher','hint'],['student/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','answer'],['shared','answer'],['shared','reveal'],['shared','page']]){
  const n=f.messages.length;f.request(stream,kind);await f.wait(()=>f.messages.length>n);assert.equal(f.messages.at(-1).error,'INVALID_EVENT');
 }
 assert.equal(f.sent.length,0);
 f.request('personal','answer','42');await f.wait(()=>f.sent.length===1&&f.messages.at(-1).ok===true);
 assert.deepEqual(f.sent[0],['personal','answer','point-a','42']);
 assert.equal(f.messages.at(-1).secret,undefined);
 f.subscribers.get('personal')({revision:1,kind:'answer',target:'q',value:'42',actor:'private-member',operationId:id});
 await f.wait(()=>f.messages.at(-1).type==='event');
 assert.deepEqual(Object.keys(f.messages.at(-1).event).sort(),['kind','revision','target','value']);
 assert.equal(f.messages[0].session.secret,undefined);
 assert.equal(f.messages[0].session.participantSlot,1);
 assert.equal(f.messages[0].session.participantCount,2);
 }finally{f.close();}
});
test('modes constrain the iframe independently of any client-provided role',()=>{
 assert.deepEqual(interactiveCapabilities('student','personal').streams,['personal']);
 assert.equal(interactiveCapabilities('student','teacher-led').writable.shared,undefined);
 assert.deepEqual(interactiveCapabilities('teacher','shared').streams,['shared']);
});
test('broker rejects inconsistent participant slot',()=>{
 const {port1,port2}=new MessageChannel();
 try{
  for(const participantSlot of [0,3,-1,1.5])
   assert.throws(()=>createInteractiveLessonBroker({client:{},session:{...session,participantSlot},role:'student',port:port1}),/slot/);
 }finally{port1.close();port2.close();}
});
test('broker drops forged scope fields and closes on flood or access loss',async()=>{
 const f=fixture();try{
 f.request('shared','object',{x:1},{workspace:'forged'});await f.wait(()=>f.messages.length>=2);assert.equal(f.sent.length,0);
 f.broker.status({state:'blocked',pending:0,token:'secret'});assert.equal(f.broker.closed,true);
 assert.equal(f.left(),1);assert.equal(f.subscribers.size,0);
 }finally{f.close();}
});
test('sandbox removes privileges and revokes transferred channel on navigation',()=>{
 const handlers=new Map(),attributes={},transfers=[];
 const frame={setAttribute(k,v){attributes[k]=v;},addEventListener(k,v){handlers.set(k,v);},removeEventListener(k){handlers.delete(k);},
 contentWindow:{postMessage(...args){transfers.push(args);}},remove(){this.removed=true;}};
 let left=0;
 const result=createSandboxedInteractiveFrame({document:{createElement:()=>frame},session:{...session,participantSlot:0},role:'teacher',
 client:{subscribe(){return ()=>{};},leave(){left++;}},MessageChannelImpl:MessageChannel});
 assert.equal(attributes.sandbox,'allow-scripts');assert.equal(frame.referrerPolicy,'no-referrer');
 handlers.get('load')();assert.equal(transfers.length,1);assert.equal(transfers[0][0].protocolVersion,1);
 handlers.get('load')();assert.equal(result.closed,true);assert.equal(frame.removed,true);assert.equal(left,1);transfers[0][2][0].close();
});
test('child accepts only configured TAS parent and transferred port',async()=>{
 const handlers=new Map(),parent={},win={parent,addEventListener(k,v){handlers.set(k,v);},removeEventListener(k){handlers.delete(k);}};
 const {port1,port2}=new MessageChannel();
 const ready=acceptTasLessonChannel({window:win,timeout:1000});
 const msg={type:'tas:interactive-channel',protocolVersion:1};
 handlers.get('message')({source:{},origin:'https://arthur200014-testing-hosting-8c4e.twc1.net',data:msg,ports:[port2]});
 assert.ok(handlers.has('message'));
 handlers.get('message')({source:parent,origin:'https://evil.invalid',data:msg,ports:[port2]});
 assert.ok(handlers.has('message'));
 handlers.get('message')({source:parent,origin:'https://arthur200014-testing-hosting-8c4e.twc1.net',data:msg,ports:[port2]});
 port1.postMessage({type:'init',protocolVersion:1,session,role:'student',capabilities:interactiveCapabilities('student','personal')});
 const adapter=await ready;assert.equal(adapter.role,'student');await assert.rejects(adapter.send('shared','object','x',{}));
 adapter.close();port1.close();
});


test('PDF handoff validates file type, signature, size and role without sending bytes to realtime storage',async()=>{
 const accepted=[],f=fixture('student','personal',(blob,mode)=>accepted.push({blob,mode}));
 try{
  await f.wait(()=>f.messages.length===1);assert.equal(f.messages[0].capabilities.pdf,true);
  const valid=new Blob(['%PDF-1.4\nsynthetic\n%%EOF\n'],{type:'application/pdf'});
  for(const [mode,blob] of [['all',valid],['notes',new Blob(['not PDF'],{type:'text/plain'})],['notes',new Blob(['not a valid PDF but long enough'],{type:'application/pdf'})]]){
   const n=f.messages.length;f.port2.postMessage({type:'pdf',id,mode,blob});await f.wait(()=>f.messages.length>n);
   assert.equal(f.messages.at(-1).ok,false);
  }
  const n=f.messages.length;f.port2.postMessage({type:'pdf',id,mode:'notes',blob:valid});
  await f.wait(()=>f.messages.length>n);
  assert.equal(f.messages.at(-1).ok,true);assert.equal(accepted.length,1);assert.equal(accepted[0].mode,'notes');assert.equal(f.sent.length,0);
 }finally{f.close();}
});


test('teacher inspection maps only authorized selected student to a read-only child port',async()=>{
 const {port1,port2}=new MessageChannel(),sent=[],subscriptions=new Map(),messages=[];
 const membershipId='33333333-3333-4333-8333-333333333333';
 const client={subscribe:(stream,fn)=>{subscriptions.set(stream,fn);return()=>subscriptions.delete(stream);},send(...args){sent.push(args);},leave(){}};
 const broker=createInteractiveLessonBroker({client,session:{...session,participantSlot:0},role:'teacher',inspection:{membershipId,slot:2},port:port1});
 port2.on('message',m=>messages.push(m));broker.start();
 const wait=async n=>{for(let i=0;i<100&&messages.length<n;i++)await new Promise(r=>setTimeout(r,5));assert.ok(messages.length>=n);};
 try{
  await wait(1);const init=messages[0];
  assert.equal(init.role,'student');assert.equal(init.session.participantSlot,2);assert.equal(init.capabilities.readOnly,true);
  assert.deepEqual(init.capabilities.writable,{});
  assert.ok(!JSON.stringify(init).includes(membershipId));assert.deepEqual([...subscriptions.keys()],['shared','student/'+membershipId.replaceAll('-','')]);
  subscriptions.get('student/'+membershipId.replaceAll('-',''))({revision:1,kind:'answer',target:'q1',value:'42',actor:membershipId});
  await wait(2);assert.equal(messages[1].stream,'personal');assert.ok(!JSON.stringify(messages[1]).includes(membershipId));
  port2.postMessage({type:'send',id,stream:'personal',kind:'answer',target:'q1',value:'overwrite'});
  await wait(3);assert.equal(messages[2].ok,false);assert.equal(sent.length,0);
 }finally{broker.close();port2.close();}
});


test('child synchronously marks a write pending before broker receives it and never claims a rejected write saved',async()=>{
 const handlers=new Map(),parent={},win={parent,addEventListener(k,v){handlers.set(k,v);},removeEventListener(k){handlers.delete(k);}};
 const {port1,port2}=new MessageChannel(),received=[];
 const ready=acceptTasLessonChannel({window:win,timeout:1000});
 handlers.get('message')({source:parent,origin:'http://127.0.0.1:18081',data:{type:'tas:interactive-channel',protocolVersion:1},ports:[port2]});
 port1.on('message',m=>received.push(m));
 port1.postMessage({type:'init',protocolVersion:1,session,role:'student',capabilities:interactiveCapabilities('student','personal')});
 const a=await ready,states=[];a.onStatus(s=>states.push(s.state));
 const wait=async predicate=>{for(let i=0;i<100&&!predicate();i++)await new Promise(r=>setTimeout(r,5));assert.ok(predicate());};
 try{
  port1.postMessage({type:'status',state:'ready',pending:0});await wait(()=>states.at(-1)==='ready');
  const saved=a.send('personal','answer','q1','first');assert.equal(states.at(-1),'pending');
  await wait(()=>received.length===1);port1.postMessage({type:'status',state:'ready',pending:0});
  port1.postMessage({type:'result',id:received[0].id,ok:true,revision:1});await saved;assert.equal(states.at(-1),'ready');
  const failed=a.send('personal','answer','q1','second');const rejected=assert.rejects(failed,{code:'REVISION_CONFLICT'});
  await wait(()=>received.length===2);port1.postMessage({type:'result',id:received[1].id,ok:false,error:'REVISION_CONFLICT'});
  await rejected;assert.equal(states.at(-1),'conflict');
  port1.postMessage({type:'status',state:'ready',pending:0});await new Promise(r=>setTimeout(r,10));assert.equal(states.at(-1),'conflict');
 }finally{a.close();port1.close();}
});


test('paired teacher receives anonymous per-seat views only, never grants pupil streams write capability',async()=>{
 const {port1,port2}=new MessageChannel(),subscriptions=new Map(),received=[],sent=[];
 const roster=[{membershipId:'44444444-4444-4444-8444-444444444444',slot:1},{membershipId:'55555555-5555-4555-8555-555555555555',slot:2}];
 const client={subscribe:(stream,fn)=>{subscriptions.set(stream,fn);return()=>subscriptions.delete(stream);},send(...args){sent.push(args);},leave(){}};
 const b=createInteractiveLessonBroker({client,session:{...session,participantSlot:0},role:'teacher',teacherRoster:roster,port:port1});
 port2.on('message',m=>received.push(m));b.start();
 const wait=async n=>{for(let i=0;i<100&&received.length<n;i++)await new Promise(r=>setTimeout(r,5));assert.ok(received.length>=n);};
 try{
  await wait(1);assert.deepEqual(received[0].capabilities.streams,['shared','participant:1','participant:2']);
  assert.ok(!JSON.stringify(received[0]).includes(roster[0].membershipId));assert.ok(!JSON.stringify(received[0]).includes(roster[1].membershipId));
  subscriptions.get('student/'+roster[1].membershipId.replaceAll('-',''))({revision:1,kind:'answer',target:'q',value:'B',actor:roster[1].membershipId});
  await wait(2);assert.equal(received[1].stream,'participant:2');
  port2.postMessage({type:'send',id,stream:'participant:2',kind:'answer',target:'q',value:'changed'});await wait(3);
  assert.equal(received[2].ok,false);assert.equal(sent.length,0);
 }finally{b.close();port2.close();}
});
