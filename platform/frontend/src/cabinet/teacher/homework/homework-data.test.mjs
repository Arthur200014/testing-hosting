import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./homework-data.ts',import.meta.url))],bundle:true,format:'esm',platform:'node',write:false});
const {adminOperation,createTeacherHomeworkController,newDraft,gradeValue}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const now=()=>Date.parse('2026-12-22T20:45:00Z');
const rows=[
  {id:'late',membershipId:'one',title:'Параметры',submittedAt:null,deadlineAt:'2026-12-22T20:44:00Z',scorePercent:null},
  {id:'deadline',membershipId:'one',title:'Край срока',submittedAt:null,deadlineAt:'2026-12-22T20:45:00Z',scorePercent:null},
  {id:'submitted',membershipId:'one',title:'Геометрия',submittedAt:'2026-12-22T20:44:00Z',deadlineAt:'2026-12-22T20:43:00Z',scorePercent:null,groupClassId:'pair',assignmentBatchId:'batch',prompt:'Условие',answer:'Ответ'},
  {id:'part',membershipId:'two',title:'Геометрия',submittedAt:null,deadlineAt:'2026-12-22T20:43:00Z',scorePercent:null,groupClassId:'pair',assignmentBatchId:'batch'},
  {id:'zero',membershipId:'one',title:'Нулевой результат',submittedAt:'2026-12-22T20:41:00Z',deadlineAt:'2026-12-22T20:43:00Z',scorePercent:0,groupClassId:'pair'},
];
const fixtures={
  students:[{membershipId:'one',studentName:'Анна',programId:'ege'},{membershipId:'two',studentName:'Пётр',programId:'ege'},{membershipId:'other',studentName:'Илья',programId:'oge'}],
  classes:[{id:'one-class',studentMembershipId:'one',title:'ЕГЭ · Анна',isArchived:false}],
  groups:[{id:'pair',title:'Пара',members:[{membershipId:'one',isApproved:true},{membershipId:'two',isApproved:true},{membershipId:'other',isApproved:false}]}],
  programs:[{id:'ege',displayName:'ЕГЭ'}],
  'homework/native/tasks':[{id:'template',programId:'ege',title:'Окружности',prompt:'Нарисуйте окружность.'}],
  'homework/native/assignments':rows,
  'homework/assignments':[{id:'external',membershipId:'one',name:'Внешнее',submittedAt:'2026-12-22T20:40:00Z',deadlineAt:'2026-12-22T20:42:00Z',scorePercent:null,url:'https://example.invalid'}],
  'homework/submissions':[],
};
const reads=[],writes=[],invalidations=[],assignmentOperations=new Map();
const state={pending:{}};
let loseAssignment=true, id=0, fail=false, missingTask=false;
const listen=async(path)=>{
  reads.push(path);
  if(fail&&path==='homework/native/assignments')throw Object.assign(Error('limited'),{status:403});
  return structuredClone(path==='homework/catalog'?[]:fixtures[path]??[]);
};
const mutate=(kind,path,buildPayload)=>performTeacherMutation(state,kind,buildPayload,async payload=>{
  writes.push({path,payload});
  if(path.endsWith('/grades')){
    const row=rows.find(x=>x.id===payload.assignmentId); row.scorePercent=payload.scorePercent;row.teacherFeedback=payload.feedback;
    return row;
  }
  if(path.endsWith('/tasks'))return missingTask?{}:{id:'new-template'};
  if(path.endsWith('/context-assignments')){
    assignmentOperations.set(payload.requestId,payload);
    if(loseAssignment){loseAssignment=false;throw Error('response lost');}
    return {};
  }
  throw Error('unexpected write '+path);
},()=> 'request-'+ ++id);
const c=createTeacherHomeworkController({scopeId:'t1',restricted:true,request:listen,mutate,invalidate:k=>invalidations.push(k),now});
const card=key=>c.getSnapshot().cards.find(row=>row.key===key);
assert.equal(c.getSnapshot().status,'loading');
c.start();c.start();await c.refresh();
assert.equal(c.getSnapshot().status,'ready');
assert.equal(reads.filter(x=>x==='homework/native/assignments').length,1);
assert.ok(!reads.includes('homework/catalog'));
assert.deepEqual(card('native:pair:batch').rows.map(r=>[r.status,r.completedLate]),[['review',true],['late',false]]);
assert.equal(card('native:pair:batch').stage,'review');
assert.equal(card('native:pair:batch').late,1);
assert.equal(card('native:zero').stage,'checked');
assert.equal(card('native:deadline').rows[0].status,'waiting');
assert.equal(card('external:external').rows[0].status,'external-complete');
await assert.rejects(c.grade('external','100',''),/недоступен/);
await assert.rejects(c.grade('late','100',''),/недоступен/);
await assert.rejects(c.grade('zero','100',''),/недоступен/);
await assert.rejects(c.grade('submitted','1.5',''),/целую/);
assert.throws(()=>gradeValue('1','x'.repeat(2001)),/2 000/);
assert.equal(writes.length,0);
await c.grade('submitted','0','    комментарий  ');
assert.equal(card('native:pair:batch').rows[0].scorePercent,0);
assert.deepEqual(writes[0],{path:'homework/native/grades',payload:{requestId:'request-1',assignmentId:'submitted',scorePercent:0,feedback:'комментарий'}});
assert.deepEqual(invalidations[0],['nativeAssignments']);
assert.equal(card('native:pair:batch').stage,'waiting');
await assert.rejects(c.dispatch({...newDraft(),recipientId:'one',title:'Не разрешено',tasks:[{prompt:'Условие',links:[]}]}),/назначенный/);
const draft={...newDraft({recipientKind:'group',recipientId:'pair'}),title:'Графики',tasks:[{prompt:'Постройте график.',links:['https://example.invalid/image.png']}],deadlineHours:48};
await assert.rejects(c.dispatch(draft),error=>error.retrySameRequest===true && error.locked===true);
assert.equal(c.abandon(draft.id),false);
await assert.rejects(c.dispatch({...draft,deadlineHours:72}),/прежние/);
await c.dispatch(draft);
assert.deepEqual(writes.slice(1).map(w=>w.path),['homework/native/tasks','homework/native/context-assignments','homework/native/context-assignments']);
assert.equal(assignmentOperations.size,1);
assert.equal(writes[1].payload.prompt,'Постройте график.\n\nСсылки:\nhttps://example.invalid/image.png');
assert.deepEqual(writes[2].payload,writes[3].payload);
assert.deepEqual(writes[2].payload.membershipIds,['one','two']);
assert.equal(writes[2].payload.groupClassId,'pair');
assert.equal(writes[2].payload.deadlineHours,48);
assert.equal(writes[2].payload.taskId,'new-template');
assert.deepEqual(invalidations.at(-1),['nativeTasks','nativeAssignments']);
missingTask=true;
const unknown={...newDraft({recipientKind:'group',recipientId:'pair'}),title:'Результат не подтверждён',tasks:[{prompt:'Постройте график.',links:[]}]};
await assert.rejects(c.dispatch(unknown),/не вернул идентификатор/);
const writeCount=writes.length;
await assert.rejects(c.dispatch(unknown),/не вернул идентификатор/);
assert.equal(writes.length,writeCount);
const adminData={...c.getSnapshot().data,catalog:[{id:'ext',programId:'ege',name:'Материал',url:'https://example.invalid/sample',isActive:true}]};
const createTemplate={id:'ct',kind:'template',programId:'ege',title:' Графики ',prompt:' Постройте. '};
const createCatalog={id:'cc',kind:'catalog',programId:'ege',taskNumber:'17',name:' Планиметрия ',url:'https://example.invalid/geometry'};
const nativeBulk={id:'nba',kind:'native-bulk',taskId:'template',membershipIds:['two','one'],deadlineHours:48,assignedAt:''};
const externalBulk={...nativeBulk,id:'eba',kind:'external-bulk',taskId:'ext',assignedAt:'2026-12-22T13:30'};
assert.deepEqual(adminOperation(adminData,createTemplate,false),{path:'homework/native/tasks',body:{programId:'ege',title:'Графики',prompt:'Постройте.'},affected:['nativeTasks']});
assert.deepEqual(adminOperation(adminData,createCatalog,false),{path:'homework/catalog',body:{programId:'ege',taskNumber:17,name:'Планиметрия',url:'https://example.invalid/geometry'},affected:['catalog']});
assert.deepEqual(adminOperation(adminData,nativeBulk,false),{path:'homework/native/assignments',body:{taskId:'template',membershipIds:['one','two'],deadlineHours:48},affected:['nativeAssignments']});
assert.deepEqual(adminOperation(adminData,externalBulk,false),{path:'homework/assignments',body:{catalogItemId:'ext',assignedAt:new Date('2026-12-22T13:30').toISOString(),membershipIds:['one','two'],deadlineHours:48},affected:['assignments']});
await assert.rejects(c.runAdmin(createTemplate),/полном кабинете/);
assert.throws(()=>adminOperation(adminData,{...nativeBulk,membershipIds:['one','other']},false),/той же программы/);
assert.throws(()=>adminOperation(adminData,{...nativeBulk,membershipIds:['one','one']},false),/той же программы/);
assert.throws(()=>adminOperation(adminData,{...externalBulk,assignedAt:'2026-02-31T12:00'},false),/дату/);
assert.throws(()=>adminOperation(adminData,{...createCatalog,taskNumber:'1001'},false),/от 1 до 1000/);
assert.throws(()=>adminOperation(adminData,{...createCatalog,url:'http://example.invalid'},false),/HTTPS/);
assert.equal(writes.length,writeCount);
fail=true;await c.refresh();assert.equal(c.getSnapshot().status,'error');assert.equal(c.getSnapshot().cards.length,0);
fail=false;await c.refresh();assert.equal(c.getSnapshot().status,'ready');
let guard;
const lateReader=createTeacherHomeworkController({scopeId:'t2',restricted:false,mutate,now, request:path=>path.endsWith('/assignments')?new Promise(r=>{guard=r;}):listen(path)});
lateReader.start();
await new Promise(r=>setImmediate(r));
lateReader.dispose();guard(fixtures['homework/native/assignments']);await new Promise(r=>setImmediate(r));
assert.equal(lateReader.getSnapshot().cards.length,0);
c.dispose();
console.log('PASS: real lifecycle/group and deadline rules; 0% grade; role scoped reads; idempotent native creation and assignment before/after lost response; missing acknowledgements fail closed; stale reads fenced; four full-role administrative payloads and negative input tests.');

// Structured homework pins and scheduling remain deterministic across retry.
const {bankPayload,validateBankItems,deadlinePayload}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const task=(id,number,extra={})=>({id,revision:1,exam:'ОГЭ',subject:'Математика',number,familyId:null,...extra});
const set=[1,2,3,4,5].map(n=>task('linked-'+n,n,{familyId:'shared'}));
assert.doesNotThrow(()=>validateBankItems([...set,task('six',6)]));
assert.throws(()=>validateBankItems(set.slice(0,4)),/комплектом/);
assert.throws(()=>validateBankItems([set[1],set[0],...set.slice(2)]),/комплектом/);
assert.throws(()=>validateBankItems([task('six',6),...set.slice(0,2),task('seven',7),...set.slice(2)]),/комплектом/);
assert.throws(()=>validateBankItems([...set,task('other',6,{exam:'ЕГЭ (профильный уровень)'})]),/одного экзамена/);
assert.throws(()=>validateBankItems([task('six',6),task('six',6)]),/разных задач/);
const profileTask=task('profile-6',6,{exam:'ЕГЭ (профильный уровень)',revision:3}),relatedTask=task('related-13',13,{exam:'ЕГЭ (профильный уровень, сборник Ященко 2027)',revision:7});
assert.doesNotThrow(()=>validateBankItems([profileTask,relatedTask]));
assert.throws(()=>validateBankItems([profileTask,task('base',6,{exam:'ЕГЭ (базовый уровень)'})]),/одного экзамена/);
assert.throws(()=>validateBankItems([profileTask,{...relatedTask,subject:'Информатика'}]),/одного экзамена/);
assert.deepEqual(bankPayload({...newDraft(),mode:'bank',bankItems:[profileTask,relatedTask]}).items,[{taskId:'profile-6',revision:3},{taskId:'related-13',revision:7}]);

const bankDraft={...newDraft(),mode:'bank',bankItems:[task('six',6)],policy:{timerMinutes:20,allowLate:false,allowResubmission:true,reveal:'afterDeadline'}};
assert.deepEqual(bankPayload(bankDraft),{items:[{taskId:'six',revision:1}],policy:bankDraft.policy});
assert.throws(()=>bankPayload({...bankDraft,policy:{...bankDraft.policy,timerMinutes:0}}),/Таймер/);
const future=new Date(now()+86400000);
const local=new Date(future.getTime()-future.getTimezoneOffset()*60000).toISOString().slice(0,16);
assert.deepEqual(deadlinePayload({...bankDraft,deadlineAtLocal:local},now()),{deadlineAt:future.toISOString()});
assert.throws(()=>deadlinePayload({...bankDraft,deadlineAtLocal:'2000-01-01T10:00'},now()),/будущем/);
console.log('Structured homework validation passed');
const structuredWrites=[];
const structured=createTeacherHomeworkController({scopeId:'structured-test',restricted:false,now,request:listen,mutate:async(kind,path,build)=>{
 const payload=build();structuredWrites.push({kind,path,payload});return path.endsWith('/tasks')?{id:'structured-template'}:{id:'assignment'};
}});
structured.start();await structured.refresh();
const assignmentDraft={...bankDraft,id:'structured-assign',recipientKind:'group',recipientId:'pair',variantMode:'equivalent',title:'Тренировка',deadlineAtLocal:local,bankItems:[task('six',6,{exam:'ЕГЭ (профильный уровень)'})],bankPoints:{six:3}};
await structured.dispatch(assignmentDraft);
assert.equal(structuredWrites.length,2);
assert.deepEqual(structuredWrites[0].payload.items,[{taskId:'six',revision:1,maxPoints:3}]);
assert.deepEqual(structuredWrites[0].payload.policy,assignmentDraft.policy);
assert.deepEqual(structuredWrites[1].payload,{taskId:'structured-template',membershipIds:['one','two'],deadlineAt:future.toISOString(),variantMode:'equivalent',groupClassId:'pair'});
structured.dispose();
console.log('Structured homework group assignment payload passed');

const {bankUnits,editBankUnit}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
assert.throws(()=>editBankUnit([profileTask,relatedTask],{},profileTask.id,[{...relatedTask,id:'not-profile',number:6}]),/тех же номеров/);
assert.throws(()=>editBankUnit([profileTask,relatedTask],{},relatedTask.id,[{...relatedTask,id:'wrong-number',number:12}]),/тех же номеров/);

const second=[1,2,3,4,5].map(n=>task('second-'+n,n,{familyId:'second'}));
const third=[1,2,3,4,5].map(n=>task('third-'+n,n,{familyId:'third'}));
const plain=task('number-six',6);
const multi=[...set,...second,plain];
assert.deepEqual(bankUnits(multi),[set,second,[plain]]);
assert.doesNotThrow(()=>validateBankItems(multi));
assert.throws(()=>validateBankItems([...set,...second.slice(0,4),plain]),/комплектом/);
assert.throws(()=>validateBankItems([...set,...second.map(t=>({...t,familyId:'shared'}))]),/комплектом/);
const weights={'linked-1':2,'second-2':3,'number-six':4};
assert.deepEqual(editBankUnit(multi,weights,'second-3'),{items:[...set,plain],points:{'linked-1':2,'number-six':4}});
assert.deepEqual(editBankUnit(multi,weights,'second-1',third),{items:[...set,...third,plain],points:{'linked-1':2,'third-2':3,'number-six':4}});
assert.doesNotThrow(()=>validateBankItems([...second,plain,...set]));
assert.throws(()=>editBankUnit(multi,weights,'second-1',[plain]),/тех же номеров/);
console.log('Independent linked OGE kits: add/remove/replace/reorder, weighting and identity passed');

const providerGroup=(provider,prefix,stimulusId='stimulus')=>[1,2,3,4,5].map(n=>task(prefix+n,n,{familyId:'shared-topic',provider,stimulusId,stimulusPosition:n}));
const a=providerGroup('provider-a','a-'),b=providerGroup('provider-b','b-');
assert.doesNotThrow(()=>validateBankItems([...a,...b]));
assert.throws(()=>validateBankItems([...a.slice(0,4),b[4]]),/комплектом/);
assert.throws(()=>validateBankItems(a.map(t=>t.number===4?{...t,stimulusPosition:3}:t)),/комплектом/);
assert.doesNotThrow(()=>validateBankItems([...a,...providerGroup('provider-a','c-','other-stimulus')]));
console.log('Provider-qualified stimulus identifiers and positions validated');

const yashchenko=task('yashchenko20',20,{exam:'ЕГЭ (профильный уровень, сборник Ященко 2027)'});
assert.doesNotThrow(()=>validateBankItems([yashchenko]));
assert.doesNotThrow(()=>validateBankItems([yashchenko,task('standard19',19,{exam:'ЕГЭ (профильный уровень)'})]));
assert.deepEqual(bankPayload({...newDraft(),mode:'bank',bankItems:[yashchenko,task('standard19',19,{exam:'ЕГЭ (профильный уровень)'})]}).items.map(p=>p.taskId),['yashchenko20','standard19']);
console.log('Yashchenko 2027 distinct verified profile classification passed');
