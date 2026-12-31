import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/cabinet/shared/studio/lesson-composition.ts',import.meta.url))],bundle:true,format:'esm',write:false,logLevel:'silent'});
const {scheduledStudioRoom,scheduledStudioRooms}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const lessonId=id(1),classId=id(2),scope={lessonId,classId,classKind:'individual'};
const row={id:id(3),studioLessonId:id(4),version:1,mode:'shared',title:'Тест',classKind:'individual',classId,lessonId,status:'active',endedAt:null,participantCount:1};
const document={schemaVersion:1,title:'Тест',pages:[{id:'p',blocks:[{id:'t',type:'theory',version:1,config:{text:'Пример'}}]}]};
const student={...row,document,assignmentId:id(5),participantSlot:1};
const teacher={...row,document,assignmentId:null,participantSlot:0,participantAssignments:[{membershipId:id(6),assignmentId:id(5),slot:1}]};
test('only scheduled lesson and exact class results are visible',()=>{
 const rows=[row,{...row,id:id(7),lessonId:null},{...row,id:id(8),lessonId:id(9)},{...row,id:id(10),classId:id(11)}];
 assert.deepEqual(scheduledStudioRooms(rows,scope).map(x=>x.id),[row.id]);
 // Student can discover the selected lesson without trusting a class ID from the URL.
 assert.deepEqual(scheduledStudioRooms(rows,{lessonId}).map(x=>x.id),[row.id,id(10)]);
});
test('detail rejects wrong lesson/class/material and teacher-only fields in student view',()=>{
 assert.equal(scheduledStudioRoom(student,scope,'student',row.id).assignmentId,id(5));
 assert.equal(scheduledStudioRoom(teacher,scope,'teacher',row.id).participantAssignments.length,1);
 for(const wrong of [{...student,lessonId:id(13)},{...student,lessonId:null},{...student,classId:id(13)},{...student,id:id(13)},teacher])
  assert.throws(()=>scheduledStudioRoom(wrong,scope,'student',row.id));
 assert.throws(()=>scheduledStudioRoom(student,scope,'teacher',row.id));
 assert.throws(()=>scheduledStudioRooms([row,row],scope));
});
