import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const cwd=dirname(fileURLToPath(import.meta.url));
const result=await build({entryPoints:[join(cwd,'home-data.ts')],bundle:true,format:'esm',platform:'node',write:false});
const {createTeacherHomeReader}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const flush=()=>new Promise(r=>setImmediate(r));
const now=()=>new Date('2030-06-01T21:05:00Z'); // Moscow: June 2, 00:05
const requests=[];
let fail=false;
const lesson=(id,date)=>({id,lessonAt:date,participants:[{membershipId:'a',durationMinutes:60}],title:'Not label'});
const assignment=(id,scorePercent,submittedAt,deadlineAt)=>({id,title:'ДЗ',membershipId:'a',scorePercent,submittedAt,deadlineAt,groupClassId:'g',assignmentBatchId:'batch'});
const request=async path=>{
 requests.push(path);
 if(path==='students?summary=dashboard')return [{membershipId:'a',studentName:'Анна'}];
 if(path.startsWith('lessons?'))return [lesson('previous','2030-06-01T20:59:59Z'),lesson('current','2030-06-01T21:00:00Z'),lesson('next','2030-06-02T21:00:00Z')];
 if(path==='homework/native/assignments'){
  if(fail)throw Error('not accessible');
  return [assignment('review',null,'2030-05-30T10:00:00Z','2030-06-01T10:00:00Z'),assignment('zero',0,'2030-05-30T10:00:00Z','2030-06-01T10:00:00Z'),assignment('late',null,null,'2030-06-01T10:00:00Z')];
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
assert.deepEqual(reader.getSnapshot().homework.value.all.map(a=>[a.id,a.submitted!==null,a.scorePercent]),[['late',false,null],['review',true,null],['zero',true,0]]);
assert.equal(reader.getSnapshot().homework.value.pending[0].overdue,true);
assert.equal(reader.getSnapshot().debts,null);
assert.equal(requests.length,3);
reader.moveDay(1);await flush();
assert.equal(reader.getSnapshot().lessons.value[0].id,'next');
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
dayReader.start();await flush();dayReader.moveDay(1);await flush();dayReader.moveDay(-1);await flush();
resolvers[2]([lesson('new','2030-06-01T21:02:00Z')]);await flush();
resolvers[0]([lesson('old','2030-06-01T21:01:00Z')]);resolvers[1]([lesson('tomorrow','2030-06-02T21:01:00Z')]);await flush();
assert.equal(dayReader.getSnapshot().lessons.value[0].id,'new');
dayReader.dispose();reader.dispose();
const noStudents=async path=>path==='students?summary=dashboard'?[]:path.startsWith('lessons?')||path==='homework/native/assignments'?[]:Promise.reject(Error('unexpected'));
for(const restricted of [true,false]){
 const newcomer=createTeacherHomeReader({scopeId:'newcomer-'+restricted,restricted,financeRead:false,now,request:noStudents});
 newcomer.start();await flush();
 assert.deepEqual(newcomer.getSnapshot().onboarding,{status:'ready',value:!restricted});
 newcomer.dispose();
}
const phases=await build({entryPoints:[join(cwd,'lessons/lesson-journal-data.ts')],bundle:true,format:'esm',platform:'node',write:false});
const {lessonPhaseAt}=await import('data:text/javascript;base64,'+Buffer.from(phases.outputFiles[0].text).toString('base64'));
assert.equal(lessonPhaseAt(false,10000000,60,9999999),'planned');
assert.equal(lessonPhaseAt(false,10000000,60,10000000),'scheduledTime');
assert.equal(lessonPhaseAt(false,10000000,60,13600000),'awaiting');
assert.equal(lessonPhaseAt(true,10000000,60,10000001),'complete');
console.log('PASS: Moscow midnight boundaries, real read paths, native grouped review and zero grade, restricted finance omitted, deduplication, navigation, empty/error/retry, generation and A→B→A fencing.');
