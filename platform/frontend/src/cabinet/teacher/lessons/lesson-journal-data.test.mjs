import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
process.env.TZ='Europe/Moscow';
const built=await build({entryPoints:[fileURLToPath(new URL('./lesson-journal-data.ts',import.meta.url))],platform:'node',bundle:true,format:'esm',write:false});
const {createTeacherLessonJournalController,newCorrection,newResult,correctionRequest,resultRequest,titleFor,normalizeRecord}
  = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const ids={lesson:'11fd307b-3580-45e8-8693-9bc5a402da20',group:'2bb1f255-3a35-45e4-acf3-490c342bfad4',
  one:'39caea36-c674-46d4-baf7-30e2dd70acb5',two:'43a41410-6672-430a-a859-3b7ccb4f8455',outsider:'56c9d041-79bd-4eb1-9c52-6d63d92106a9',
  program:'67582dd8-6405-4832-bf31-bbbc17c0492e'};
const revision='1'.repeat(64), changed='2'.repeat(64), done='3'.repeat(64);
const participant=(membershipId,attendanceStatus,durationMinutes)=>({
  membershipId,studentId:ids.outsider,programId:ids.program,durationMinutes,attendanceStatus,
  taskNumbers:'14, 17',topicComment:'Оставить внутреннюю тему без изменений',feedback:null,reaction:null,
});
const record={
  lesson:{id:ids.lesson,legacyLessonId:'demo',lessonAt:'2026-12-22T21:59:08.123456Z',individualClassId:null,
    groupClassId:ids.group,createdAt:'2026-12-18T10:00:00Z',completedAt:null,title:'Тема не должна быть заголовком',
    description:'Внутреннее описание',revision,participants:[participant(ids.one,'Present',45),participant(ids.two,'Unknown',60)]},
  context:{classId:ids.group,classKind:'group',classLabel:'Пара · ЕГЭ',isArchived:false,canNavigateClass:true,
    canEditAttendance:true,canEditResults:true,canNavigateStudent:true,canUseBoard:true,canUseCall:true},
  members:[{membershipId:ids.one,name:'Анна'},{membershipId:ids.two,name:'Миша'},{membershipId:ids.outsider,name:'Недопущенный'}],
};
assert.equal(titleFor(record),'Пара · ЕГЭ');
assert.deepEqual(normalizeRecord(record,ids.lesson).members.map(r=>r.name),['Анна','Миша']);
assert.throws(()=>normalizeRecord({...record,context:{...record.context,classId:ids.one}},ids.lesson),/другого класса/);
const draft=newCorrection(record.lesson);
assert.equal(draft.localDateTime,'2026-12-23T00:59:08');
assert.equal(correctionRequest(record.lesson,draft).lessonAt,record.lesson.lessonAt); // microseconds unchanged.
assert.equal(correctionRequest(record.lesson,{...draft,localDateTime:'2026-12-23T18:15:21'}).lessonAt,'2026-12-23T15:15:21.000Z');
assert.throws(()=>correctionRequest(record.lesson,{...draft,localDateTime:'2026-02-31T12:00'}),/дату и время/);
assert.throws(()=>correctionRequest(record.lesson,{...draft,participants:[draft.participants[0]]}),/состав/);
assert.throws(()=>correctionRequest(record.lesson,{...draft,participants:[draft.participants[0],draft.participants[0]]}),/состав/);
assert.throws(()=>correctionRequest(record.lesson,{...draft,participants:[draft.participants[0],{...draft.participants[1],membershipId:ids.outsider}]}),/состав/);
assert.throws(()=>correctionRequest(record.lesson,{...draft,participants:[draft.participants[0],{...draft.participants[1],durationMinutes:'0'}]}),/Продолжительность/);
assert.throws(()=>correctionRequest(record.lesson,{...draft,participants:[draft.participants[0],{...draft.participants[1],attendanceStatus:'Other'}]}),/доступную отметку/);
const legacy={...record.lesson,participants:[record.lesson.participants[0],participant(ids.two,'Imported',60)]};
assert.equal(correctionRequest(legacy,newCorrection(legacy)).participants[1].attendanceStatus,'Imported');
assert.equal(correctionRequest({...record.lesson,completedAt:'2026-12-23T07:00:00Z'},{...draft,complete:true}).complete,false);
const doneDraft={...draft,complete:true,participants:[draft.participants[0],{...draft.participants[1],attendanceStatus:'Absent'}]};
const resultDraft={...newResult(record.lesson,record.lesson.participants[0]),reaction:'positive',feedback:'  Проверено.  '};
assert.deepEqual(resultRequest(record.lesson,resultDraft),{expectedRevision:revision,reaction:'positive',feedback:'Проверено.'});
assert.throws(()=>resultRequest(record.lesson,{...resultDraft,reaction:'enthusiastic'}),/отметку/);
assert.throws(()=>resultRequest(record.lesson,{...resultDraft,feedback:'x'.repeat(2001)}),/2000/);
const posts=[],invalidations=[];
let actual=structuredClone(record),loseCommit=true,commitCount=0,mode='write';
const post=async(path,payload)=>{
  posts.push({path,payload:structuredClone(payload)});
  if(mode==='deny')throw Object.assign(Error('forbidden'),{status:404});
  if(mode==='invalid')return {...actual.lesson,id:ids.outsider};
  if(mode==='conflict')throw Object.assign(Error('conflict'),{status:409});
  if(path.endsWith('/correct')){
    if(!actual.lesson.completedAt){
      assert.equal(payload.expectedRevision,revision);
      actual={...actual,lesson:{...actual.lesson,revision:changed,completedAt:'2026-12-23T12:00:00Z',
        participants:payload.participants.map((p,i)=>({...actual.lesson.participants[i],...p}))}};
      commitCount++;
    }
    if(loseCommit){loseCommit=false;throw Error('response lost');}
  }else{
    assert.equal(payload.expectedRevision,changed);
    assert.ok(!Object.hasOwn(payload,'complete'));
    actual={...actual,lesson:{...actual.lesson,revision:done,participants:actual.lesson.participants.map(p=>p.membershipId===ids.one?{...p,reaction:payload.reaction,feedback:payload.feedback}:p)}};
  }
  return structuredClone(actual.lesson);
};
const c=createTeacherLessonJournalController({scopeId:'t1',lessonId:ids.lesson,initial:record,read:async()=>structuredClone(actual),post,invalidate:(keys,lesson)=>invalidations.push([keys,lesson.revision])});
assert.equal(c.getSnapshot().status,'ready');
await assert.rejects(c.saveCorrection(doneDraft),{kind:'unknown'});
await assert.rejects(c.saveCorrection({...doneDraft,complete:false}),{kind:'unknown'});
assert.equal(posts.length,1);
await c.saveCorrection(doneDraft,true);
assert.equal(posts.length,2);
assert.deepEqual(posts[0],posts[1]);
assert.equal(posts[0].path,`lessons/${ids.lesson}/correct`);
assert.equal(posts[1].payload.participants[1].topicComment,record.lesson.participants[1].topicComment);
assert.equal(commitCount,1);
assert.deepEqual(invalidations[0],[['lessons','lessonTopicSets'],changed]);
const newOpaque=c.getSnapshot().record.lesson;
await c.saveResult({...newResult(newOpaque,newOpaque.participants[0]),reaction:'positive',feedback:'Хорошо'});
assert.equal(posts[2].path,`lessons/${ids.lesson}/participants/${ids.one}/result`);
assert.equal(c.getSnapshot().record.lesson.completedAt,'2026-12-23T12:00:00Z');
assert.equal(c.getSnapshot().record.lesson.participants[1].reaction,null);
mode='conflict';
const old=newCorrection(c.getSnapshot().record.lesson);
await assert.rejects(c.saveCorrection(old),{kind:'conflict'});
assert.equal(c.getSnapshot().stale,true);
actual={...actual,lesson:{...actual.lesson,revision:'4'.repeat(64)}};
await c.refresh();
await assert.rejects(c.saveCorrection(old),{kind:'conflict'});
assert.equal(posts.length,4); // no overwrite after a reload changed the snapshot.
mode='invalid';
await assert.rejects(c.saveCorrection(newCorrection(c.getSnapshot().record.lesson)),{kind:'unknown'});
assert.equal(c.getSnapshot().record.lesson.id,ids.lesson);
await c.refreshAfterUnknown();
mode='deny';
await assert.rejects(c.saveCorrection(newCorrection(c.getSnapshot().record.lesson)),{kind:'denied'});
assert.equal(c.getSnapshot().record,null);
assert.equal(c.getSnapshot().status,'missing');
const readOnly=createTeacherLessonJournalController({scopeId:'t2',lessonId:ids.lesson,initial:{...record,context:{...record.context,canEditAttendance:false,canEditResults:false}},read:async()=>null,post});
await assert.rejects(readOnly.saveResult(resultDraft),{kind:'denied'});
await assert.rejects(readOnly.saveCorrection(draft),{kind:'denied'});
const before=posts.length;
let resolveRead;
const leaving=createTeacherLessonJournalController({scopeId:'t3',lessonId:ids.lesson,read:()=>new Promise(r=>resolveRead=r),post});
leaving.start();await new Promise(r=>setImmediate(r));leaving.dispose();resolveRead(record);await new Promise(r=>setImmediate(r));
assert.equal(leaving.getSnapshot().record,null);
assert.equal(posts.length,before);
console.log('PASS: saved identity, roster fencing, exact Moscow correction and hidden metadata, explicit completion, result-only, identical retry, 409 conflict, scoped missing, dispose.');
