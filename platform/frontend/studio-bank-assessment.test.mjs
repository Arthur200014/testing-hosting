import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const built=await build({stdin:{resolveDir:root,loader:'ts',contents:`export * from './src/cabinet/shared/studio/bank-assessment';`},write:false,bundle:true,format:'esm',platform:'node'});
const {readBankAssessment,readBankCancellation,cancelBankAssessment,bankSubmit,validBankPins,sameBankItems,bankAssessmentLabel}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const id='11111111-2222-4333-8444-555555555555',itemId='22222222-2222-4333-8444-555555555555',other='33333333-2222-4333-8444-555555555555',taskId='44444444-2222-4333-8444-555555555555',operationId='55555555-2222-4333-8444-555555555555';
const item={itemId,position:1,prompt:'Сколько составляет половина единицы?',answerKind:'exact',result:null};
const assigned={assignmentId:id,status:'assigned',submittedAt:null,scoreLabel:bankAssessmentLabel,items:[item]};
const teacherItem={...item,taskId,taskRevision:1,statementSha256:'a'.repeat(64)};
const submitted={...assigned,status:'submitted',submittedAt:'2026-12-31T12:00:00Z',items:[{...item,result:{text:'0,5',correct:true,kind:'exact',expectedAnswer:{kind:'exact',accepted:['0.5']},solutions:[{title:'Synthetic example',blocks:[{type:'text',text:'0.5'}]}]}}]};
test('student projection opaque identity; reject bank source, rubric, solutions and result before submit',()=>{
 assert.deepEqual(readBankAssessment(assigned,id,'student'),assigned);
 for(const row of [{...item,taskId},{...item,taskRevision:1},{...item,statementSha256:'a'.repeat(64)},{...item,rubric:{accepted:['0.5']}},{...item,result:submitted.items[0].result},{...item,answers:['0.5']}])assert.throws(()=>readBankAssessment({...assigned,items:[row]},id,'student'));
 assert.throws(()=>readBankAssessment({...assigned,assignmentId:other},id,'student'));
 assert.throws(()=>readBankAssessment({...assigned,points:1},id,'student'));
 assert.throws(()=>readBankAssessment({...assigned,items:[item,{...item,position:2}]},id,'student'));
});
test('teacher pins require exact distinct IDs and revision, no local score',()=>{
 const t={...assigned,items:[teacherItem]};assert.deepEqual(readBankAssessment(t,id,'teacher'),t);
 for(const row of [{...teacherItem,taskRevision:0},{...teacherItem,statementSha256:'bad'},item])assert.throws(()=>readBankAssessment({...t,items:[row]},id,'teacher'));
 assert.equal(validBankPins([{taskId,revision:1}]),true);assert.equal(validBankPins([{taskId,revision:1},{taskId,revision:2}]),false);assert.equal(validBankPins([]),false);
});
test('final result only server correctness; manual or blank cannot claim true, protected null feedback supported',()=>{
 const result=readBankAssessment(submitted,id,'student');assert.equal(result.items[0].result.correct,true);assert.deepEqual(result.items[0].result.accepted,['0.5']);assert(!JSON.stringify(result).includes('Synthetic example'));
 const manual={...submitted,items:[{...item,answerKind:'manual',result:{text:'Полное решение',correct:null,kind:'manual',expectedAnswer:{kind:'manual'},solutions:[]}}]};assert.equal(readBankAssessment(manual,id,'student').items[0].result.correct,null);
 assert.throws(()=>readBankAssessment({...manual,items:[{...manual.items[0],result:{...manual.items[0].result,correct:true}}]},id,'student'));
 assert.throws(()=>readBankAssessment({...submitted,items:[{...submitted.items[0],result:{...submitted.items[0].result,text:null}}]},id,'student'));
 assert.equal(readBankAssessment({...submitted,items:[item]},id,'student').items[0].result,null);
 assert(sameBankItems(readBankAssessment(assigned,id,'student'),result));assert(!sameBankItems(readBankAssessment(assigned,id,'student'),{...result,items:[{...result.items[0],prompt:'Changed'}]}));
});
test('one final command uses opaque IDs, exact raw text, blanks permitted, and bounded byte size',()=>{
 assert.deepEqual(bankSubmit(assigned,{[itemId]:'0,5'},operationId),{operationId,answers:[{itemId,answer:'0,5'}]});
 assert.deepEqual(bankSubmit(assigned,{[itemId]:'  '},operationId),{operationId,answers:[{itemId,answer:null}]});
 assert.throws(()=>bankSubmit(assigned,{[itemId]:'x'.repeat(1001)},operationId));assert.throws(()=>bankSubmit(submitted,{},operationId));
 const long={...assigned,items:Array.from({length:10},(_,i)=>({...item,itemId:String(i),answerKind:'manual'}))};assert.throws(()=>bankSubmit(long,Object.fromEntries(long.items.map(x=>[x.itemId,'Я'.repeat(8000)])),operationId),/Слишком много/);
});

test('terminal cancellation is redacted by role, capability is pending-only and old backend remains compatible',()=>{
 const cancelled={assignmentId:id,status:'cancelled',submittedAt:null,cancelledAt:'2026-12-31T12:00:00Z',scoreLabel:bankAssessmentLabel,items:[]};
 const teacher={...cancelled,canCancel:false,operationId,reason:'duplicate',cancelledByMembershipId:other};
 assert.deepEqual(readBankAssessment(cancelled,id,'student'),cancelled);
 assert.deepEqual(readBankAssessment(teacher,id,'teacher'),{...cancelled,canCancel:false,cancelReason:'duplicate'});
 assert.throws(()=>readBankAssessment(teacher,id,'student'));assert.throws(()=>readBankAssessment({...cancelled,items:[item]},id,'student'));assert.throws(()=>readBankAssessment({...cancelled,cancelledAt:'invalid'},id,'student'));
 assert.equal(readBankAssessment({...assigned,items:[teacherItem],canCancel:true},id,'teacher').canCancel,true);assert.equal(readBankAssessment({...assigned,items:[teacherItem]},id,'teacher').canCancel,undefined);
 assert.throws(()=>readBankAssessment({...assigned,canCancel:true},id,'student'));
 assert.throws(()=>readBankAssessment({...submitted,items:[{...teacherItem,result:submitted.items[0].result}],canCancel:true},id,'teacher'));
 assert.throws(()=>bankSubmit(cancelled,{},operationId));
 assert.deepEqual(readBankCancellation(teacher,id,{operationId,reason:'duplicate'}),{...cancelled,canCancel:false,cancelReason:'duplicate'});
 assert.throws(()=>readBankCancellation(teacher,id,{operationId:other,reason:'duplicate'}));assert.throws(()=>readBankCancellation(teacher,id,{operationId,reason:'other'}));
});

test('cancellation command only exact authorized assignment and fixed reason payload',async()=>{const input={operationId,reason:'duplicate'},signal=new AbortController().signal,wire={assignmentId:id,status:'cancelled',submittedAt:null,cancelledAt:'2026-12-31T12:00:00Z',scoreLabel:bankAssessmentLabel,items:[],canCancel:false,operationId,reason:input.reason,cancelledByMembershipId:other};const calls=[];const request=async(path,options)=>{calls.push({path,options});return wire;};await assert.rejects(cancelBankAssessment(request,'../other',input,signal));await assert.rejects(cancelBankAssessment(request,id,{...input,reason:'wrong'},signal));await assert.rejects(cancelBankAssessment(request,id,{...input,actorId:other},signal));assert.equal(calls.length,0);assert.equal((await cancelBankAssessment(request,id,input,signal)).status,'cancelled');assert.deepEqual(calls,[{path:'studio/assignments/'+id+'/bank-assessment/cancel',options:{method:'POST',body:input,signal}}]);});
