import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
process.env.TZ='Europe/Moscow';
const cwd=dirname(fileURLToPath(import.meta.url));
const result=await build({entryPoints:[join(cwd,'home-data.ts')],bundle:true,format:'esm',platform:'node',write:false});
const {createTeacherHomeReader}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const flush=()=>new Promise(r=>setImmediate(r));
const now=()=>new Date('2030-06-01T21:05:00Z'); // Moscow: June 2, 00:05
const requests=[];
let fail=false,excludeGroups=false,ambiguity=false;
const lesson=(id,date)=>({id,lessonAt:date,participants:[{membershipId:'a',durationMinutes:60}],title:'Not label'});
const assignment=(id,scorePercent,submittedAt,deadlineAt)=>({id,title:'ДЗ',membershipId:'a',scorePercent,submittedAt,deadlineAt,groupClassId:'g',assignmentBatchId:'batch'});
const request=async path=>{
 requests.push(path);
 if(path==='students?summary=dashboard')return [{membershipId:'a',studentName:'Анна'},{membershipId:'b',studentName:'Борис'}];
 if(path.startsWith('lessons?'))return [lesson('previous','2030-06-01T20:59:59Z'),lesson('current','2030-06-01T21:00:00Z'),lesson('next','2030-06-02T21:00:00Z')];
 if(path==='classes')return [{id:'active-a',studentMembershipId:'a',isArchived:false},{id:'archived-a',studentMembershipId:'a',isArchived:true}];
 if(path==='groups'){
  if(excludeGroups)throw Error('not accessible');
  return [{id:'group-a',isArchived:false,members:[{membershipId:'a',isApproved:ambiguity}]}];
 }
 if(path==='homework/native/assignments'){
  if(fail)throw Error('not accessible');
  return [assignment('review',null,'2030-05-30T10:00:00Z','2030-06-01T10:00:00Z'),assignment('zero',0,'2030-05-30T10:00:00Z','2030-06-01T10:00:00Z'),assignment('late',null,null,'2030-06-01T10:00:00Z'),{...assignment('other',null,null,'2030-06-05T10:00:00Z'),membershipId:'b'}];
 }
 throw Error('unexpected path');
};
const reader=createTeacherHomeReader({scopeId:'account-one',restricted:true,financeRead:false,now,request});
assert.equal(reader.getSnapshot().lessons.status,'loading');
reader.start();reader.start();await flush();
assert.equal(reader.getSnapshot().day,'2030-06-02');
assert.deepEqual(reader.getSnapshot().lessons.value.map(l=>[l.id,l.name]),[['current','Анна']]);
assert.equal(reader.getSnapshot().homework.value.review[0].key,'native:g:batch');
assert.equal(reader.getSnapshot().homework.value.review.length,1);
assert.deepEqual(reader.getSnapshot().todayHomework.value.map(a=>[a.id,a.submitted!==null,a.scorePercent]),[['late',false,null],['review',true,null],['zero',true,0]]);
assert.ok(reader.getSnapshot().homework.value.all.some(a=>a.id==='other'));assert.equal(reader.getSnapshot().homework.value.pending[0].overdue,true);
assert.equal(reader.getSnapshot().payments,null);
assert.equal(requests.length,5,'request both scoped class rosters only for a classless lesson');
assert.deepEqual(reader.getSnapshot().lessons.value.map(l=>[l.classId,l.classKind,l.classMembershipId]),[['active-a','individual','a']]);
ambiguity=true;await reader.refresh();assert.equal(reader.getSnapshot().lessons.value[0].classId,null,'do not choose between active classes');
ambiguity=false;excludeGroups=true;await reader.refresh();assert.equal(reader.getSnapshot().lessons.status,'ready');assert.equal(reader.getSnapshot().lessons.value[0].classId,null,'do not infer from one roster after the other fails');
excludeGroups=false;await reader.refresh();assert.equal(reader.getSnapshot().lessons.value[0].classId,'active-a');
reader.moveDay(1);await flush();
assert.equal(reader.getSnapshot().lessons.value[0].id,'next');assert.deepEqual(reader.getSnapshot().todayHomework.value.map(a=>a.id),['late','review','zero']);
reader.moveDay(2);await flush();
assert.deepEqual(reader.getSnapshot().lessons.value,[]);
assert.equal(reader.getSnapshot().lessons.status,'ready');
fail=true;await reader.refresh();
assert.deepEqual(reader.getSnapshot().homework,{status:'error',value:null});
fail=false;await reader.refresh();
assert.equal(reader.getSnapshot().homework.status,'ready');
let resolveLate;
const raceReader=createTeacherHomeReader({scopeId:'account-two',restricted:true,financeRead:false,now,request:path=>path.startsWith('lessons?')?new Promise(r=>resolveLate=r):request(path)});
raceReader.start();await flush();
raceReader.dispose();resolveLate([lesson('cross-account','2030-06-01T21:01:00Z')]);await flush();
assert.equal(raceReader.getSnapshot().lessons.value,null);
let resolvers=[];
const dayReader=createTeacherHomeReader({scopeId:'account-three',restricted:true,financeRead:false,now,request:path=>path.startsWith('lessons?')?new Promise(r=>resolvers.push(r)):request(path)});
dayReader.start();await flush();dayReader.moveDay(1);await flush();dayReader.moveDay(1);await flush();dayReader.moveDay(-1);await flush();resolvers[3]([lesson('new','2030-06-02T21:02:00Z')]);await flush();resolvers[1]([lesson('old','2030-06-02T21:01:00Z')]);resolvers[2]([lesson('other','2030-06-03T21:01:00Z')]);resolvers[0]([lesson('today','2030-06-01T21:01:00Z')]);await flush();assert.equal(dayReader.getSnapshot().lessons.value[0].id,'new');assert.equal(dayReader.getSnapshot().todayHomework.value.length,3);
dayReader.dispose();reader.dispose();
const noStudents=async path=>path==='students?summary=dashboard'?[]:path.startsWith('lessons?')||path==='homework/native/assignments'?[]:Promise.reject(Error('unexpected'));
for(const restricted of [true,false]){
 const newcomer=createTeacherHomeReader({scopeId:'newcomer-'+restricted,restricted,financeRead:false,now,request:noStudents});
 newcomer.start();await flush();
 assert.deepEqual(newcomer.getSnapshot().onboarding,{status:'ready',value:!restricted});
 newcomer.dispose();
}
const member='11111111-1111-4111-8111-111111111111';const paged=Array.from({length:21},(_,i)=>({...assignment('work-'+i,null,null,'2030-06-03T10:00:00Z'),membershipId:member}));const capped=[paged[0],...Array.from({length:299},(_,i)=>({...assignment('other-'+i,null,null,'2030-06-03T10:00:00Z'),membershipId:'foreign'}))];const supplementReads=[];const supplement=createTeacherHomeReader({scopeId:'cap-reader',restricted:false,financeRead:true,now,request:async path=>{supplementReads.push(path);if(path==='students?summary=dashboard')return [{membershipId:member,studentName:'Анна'}];if(path.startsWith('lessons?'))return [{...lesson('today','2030-06-01T21:00:00Z'),participants:[{membershipId:member,durationMinutes:60}],individualClassId:'class-one'}];if(path==='homework/native/assignments')return capped;if(path.startsWith('students/'+member+'/homework?')){const page=Number(new URLSearchParams(path.split('?')[1]).get('page'));return {items:paged.slice(page*20,(page+1)*20),total:21,page,pageSize:20};}if(path==='subscriptions?summary=dashboard')return {total:1,unknown:1,items:[{membershipId:member,name:'Анна',remaining:1,classId:'class-one',classKind:'individual'}]};throw Error('unexpected path '+path);}});await supplement.refresh();assert.equal(supplement.getSnapshot().lessons.value[0].classId,'class-one');assert.equal(supplement.getSnapshot().todayHomework.value.length,21);assert.equal(supplement.getSnapshot().todayHomework.value.filter(r=>r.openable).length,1);assert.deepEqual(supplement.getSnapshot().payments.value.items[0].remaining,1);assert.equal(supplementReads.filter(p=>p.startsWith('students/'+member+'/homework?')).length,2);assert.ok(!supplementReads.some(p=>p.startsWith('tuition-invoices')||p==='lessons'||p==='classes'||p==='groups'),'directly linked lessons never require fallback roster reads');supplement.dispose();
const phases=await build({entryPoints:[join(cwd,'lessons/lesson-journal-data.ts')],bundle:true,format:'esm',platform:'node',write:false});
const {lessonPhaseAt}=await import('data:text/javascript;base64,'+Buffer.from(phases.outputFiles[0].text).toString('base64'));
assert.equal(lessonPhaseAt(false,10000000,60,9999999),'planned');
assert.equal(lessonPhaseAt(false,10000000,60,10000000),'scheduledTime');
assert.equal(lessonPhaseAt(false,10000000,60,13600000),'awaiting');
assert.equal(lessonPhaseAt(true,10000000,60,10000001),'complete');
console.log('PASS: Moscow midnight boundaries, real read paths, native grouped review and zero grade, restricted finance omitted, deduplication, navigation, empty/error/retry, generation and A→B→A fencing.');
