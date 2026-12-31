import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const compiled=await build({entryPoints:[fileURLToPath(new URL('./src/cabinet/shared/studio/realtime-document.ts',import.meta.url))],bundle:true,format:'esm',write:false,logLevel:'silent'});
const {parseStudioSession,parseStudioRoomSummaries,studioJoinMatches,parseStudioEndReceipt}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const timestamp='2026-12-24T05:10:25.1234567+00:00';
const common={id:id(1),studioLessonId:id(2),version:1,mode:'shared',classKind:'individual',classId:id(3),lessonId:null,
 status:'active',endedAt:null,participantCount:1};
const document={schemaVersion:1,title:'Параметр',pages:[{id:'p',blocks:[{id:'theory',type:'theory',version:1,config:{text:'Решаем уравнение.'}}]}]};
const student={...common,document,assignmentId:id(4),participantSlot:1};
const teacher={...common,document,assignmentId:null,participantSlot:0,participantAssignments:[{membershipId:id(5),assignmentId:id(4),slot:1}]};
const join={id:common.id,mode:common.mode,classKind:common.classKind,classId:common.classId,materialId:'studio:'+common.studioLessonId.replaceAll('-',''),materialVersion:common.version,participantCount:1,participantSlot:1};
const ended=value=>({...value,status:'ended',endedAt:timestamp});

test('native room descriptors require authoritative lifecycle and closed room can never join',()=>{
 const active=parseStudioSession(student,'student',common.id);
 assert.equal(active.endedAt,null);assert.equal(active.status,'active');
 assert.equal(studioJoinMatches(active,join),true);
 const closed=parseStudioSession(ended(student),'student',common.id);
 assert.equal(closed.endedAt,timestamp);assert.equal(closed.status,'ended');
 assert.equal(studioJoinMatches(closed,join),false);
 assert.equal(closed.assignmentId,active.assignmentId);assert.deepEqual(closed.document,active.document);
 const closedTeacher=parseStudioSession(ended(teacher),'teacher',common.id);
 assert.deepEqual(closedTeacher.participantAssignments,teacher.participantAssignments);
 for(const invalid of [{...student,status:undefined},{...student,status:'ended'}, {...student,endedAt:timestamp}, {...student,status:'ended',endedAt:'invalid'}, {...student,status:'hidden'}])
  assert.throws(()=>parseStudioSession(invalid,'student',common.id));
 assert.throws(()=>parseStudioSession({...ended(student),participantAssignments:teacher.participantAssignments},'student',common.id));
});
test('teacher summary supports ended rows, end receipt bound to exact room and date',()=>{
 const rows=parseStudioRoomSummaries([{...common,title:'Открыт'},{...ended(common),id:id(6),title:'Завершён'}]);
 assert.deepEqual(rows.map(x=>x.status),['active','ended']);
 const result=parseStudioEndReceipt({id:common.id,status:'ended',endedAt:timestamp},common.id);
 assert.equal(result.endedAt,timestamp);
 assert.throws(()=>parseStudioEndReceipt({id:id(6),status:'ended',endedAt:timestamp},common.id));
 assert.throws(()=>parseStudioEndReceipt({id:common.id,status:'active',endedAt:timestamp},common.id));
 assert.throws(()=>parseStudioEndReceipt({id:common.id,status:'ended',endedAt:null},common.id));
});

// The scheduled composition deep link uses the existing authenticated student owner.
// Only the exact lesson UUID read is admitted, not action suffixes or arbitrary query strings.
test('student session allows the scoped active-material lesson read only',async()=>{
 const result=await build({entryPoints:[fileURLToPath(new URL('./src/cabinet/student/session-controller.ts',import.meta.url))],bundle:true,format:'esm',write:false,logLevel:'silent'});
 const {safeRead}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
 const path=`student/lessons/${id(1)}/studio-active-material`;
 assert.equal(safeRead(path),true);
 for(const invalid of [path+'/',path+'?offset=1',path+'/activate',path+'#other',path.replace(id(1),'invalid'),path.replace(id(1),'00000000-0000-0000-0000-000000000000'),path.replace(id(1),'------------------------------------'),path.replace('student/','teacher/')])assert.equal(safeRead(invalid),false,invalid);
});
