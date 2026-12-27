import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./homework-attention.ts',import.meta.url))],bundle:true,format:'esm',platform:'node',write:false});
const {projectNativeHomeworkAttention:project}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const now=Date.parse('2026-12-27T18:00:00Z'),hour=3600000,at=h=>new Date(now+h*hour).toISOString();
const row=(id,patch={})=>({id,title:'Работа '+id,assignedAt:at(-72),deadlineAt:at(72),...patch});
const rows=[
 row('late',{deadlineAt:at(-1)}),row('due',{deadlineAt:at(24),assignedAt:at(-2)}),row('edge',{deadlineAt:at(0)}),
 row('new',{assignedAt:at(-23)}),row('ordinary'),row('waiting',{submittedAt:at(-1),scorePercent:null}),
 row('zero',{submittedAt:at(-2),gradedAt:at(-1),scorePercent:0}),row('oldgrade',{submittedAt:at(-200),gradedAt:at(-169),scorePercent:95}),
];
test('Student: timing, hidden grade wording, zero and no inferred unread state',()=>{
 const m=project('student',rows,now,20);
 assert.deepEqual(m.items.map(i=>[i.id,i.kind]),[['late','overdue'],['edge','due-soon'],['due','due-soon'],['new','assigned'],['zero','graded'],['waiting','result-unavailable']]);
 assert.equal(m.total,6);
 assert.equal(m.items.find(i=>i.id==='zero').scorePercent,0);
 assert.equal(m.items.find(i=>i.id==='due').assignedRecently,true);
 assert.equal(m.items.find(i=>i.id==='waiting').history,true);
 assert.match(m.items.find(i=>i.id==='waiting').label,/итог пока недоступен/);
 assert.equal(m.items.find(i=>i.id==='waiting').scorePercent,null);
});
test('Teacher: oldest review first; authorized name rendered only for teacher',()=>{
 const data=[row('oldreview',{submittedAt:at(-20),studentName:'Fixture A'}),row('newreview',{submittedAt:at(-1),studentName:'Fixture B'}),...rows];
 const teacher=project('teacher',data,now,20);
 assert.deepEqual(teacher.items.slice(0,3).map(i=>i.kind),['review','review','review']);
 assert.equal(teacher.items[0].id,'oldreview');assert.equal(teacher.items[0].studentName,'Fixture A');
 assert.equal(project('student',data,now,20).items.find(i=>i.id==='oldreview').studentName,null);
});
test('No generated event for invalid timestamps, future assignment or duplicate IDs',()=>{
 const data=[row('bad',{submittedAt:'invalid',deadlineAt:at(-1)}),row('future',{assignedAt:at(5)}),
 row('dup',{deadlineAt:at(-1)}),row('dup',{assignedAt:at(-1)}),row('missing',{assignedAt:null,deadlineAt:null})];
 assert.deepEqual(project('teacher',data,now),{items:[],total:0});
 assert.deepEqual(project('teacher',rows,NaN),{items:[],total:0});
});
test('Bounded feed only reports loaded rows, elapsed grade stops being recent, exact time boundary',()=>{
 const m=project('student',rows,now,2);
 assert.equal(m.total,6);assert.deepEqual(m.items.map(i=>i.id),['late','edge']);
 assert.equal(project('student',[row('edge',{deadlineAt:at(0)})],now).items[0].kind,'due-soon');
 assert.equal(project('student',[row('edge',{deadlineAt:at(0)})],now+1).items[0].kind,'overdue');
 assert.deepEqual(project('student',[row('new',{assignedAt:at(-24)})],now),{items:[],total:0});
});

test('Full bounded already-loaded student list is available without extra requests',()=>{
 const many=Array.from({length:100},(_,i)=>row('id-'+i,{deadlineAt:at(-i-1)}));
 assert.equal(project('student',many,now,100).items.length,100);
 assert.deepEqual(project('student',many,now,101),{items:[],total:0});
});
