import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export * from './src/cabinet/teacher/report/report-export';",loader:'ts'},format:'esm',bundle:true,platform:'node',write:false});
const {parseReportExport,reportCsv,csvCell,readReportExportResponse}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),student=uid(1);
const time='2026-12-24T03:00:00Z',lessonTime='2026-12-20T08:00:00Z';
const item={membershipId:student,assignedAt:lessonTime,deadlineAt:'2026-12-23T12:00:00Z',submittedAt:time,teacherFeedback:'=1+1',gradedAt:time};
const snapshot={asOf:time,restricted:false,students:[{membershipId:student,studentName:'=SUM(A1)',programName:'Программа'}],
 lessons:[{id:uid(2),lessonAt:lessonTime,participants:[{membershipId:student,durationMinutes:60,taskNumbers:null,topicComment:'Урок; 1',attendanceStatus:'Present'}]}],
 assignments:[],nativeAssignments:[{...item,id:uid(3),title:'"проверено"',scorePercent:0},{...item,id:uid(4),title:'Без балла',scorePercent:null,teacherFeedback:null,gradedAt:null}],
 tests:[{testId:'old',membershipId:student,testDate:'2026-12-21',topicName:'Тест',taskNumber:1,scorePercent:80}],liveTests:[],mocks:[]};
test('same canonical report semantics: zero distinct from ungraded, 80/20, no formula evaluation',()=>{
 const parsed=parseReportExport(snapshot,student);const report=parsed.report;assert.equal(report.metrics.find(x=>x.label.includes('80%')).value,'16%');
 const csv=reportCsv(report);assert.equal(csv.codePointAt(0),0xfeff);assert.match(csv,/"'=SUM\(A1\)"/);assert.match(csv,/"Итог 80% ДЗ \/ 20% тесты"/);assert.match(csv,/"16%"/);assert.match(csv,/"0%";""/);assert.match(csv,/"Без балла";[^\r\n]*;"";"Сдано · без балла"/);assert.match(csv,/"Комментарий: =1\+1"/);
 assert.equal(csvCell(' \t@SUM(1)'),'"\' \t@SUM(1)"');assert.equal(csvCell('"a;b\nc"'),'"""a;b\nc"""');
});
test('foreign membership, restricted global feeds and oversized snapshots fail closed; empty report has no invented metric',()=>{
 assert.throws(()=>parseReportExport({...snapshot,nativeAssignments:[{...snapshot.nativeAssignments[0],membershipId:uid(9)}]},student));
 assert.throws(()=>parseReportExport({...snapshot,restricted:true},student));
 const restricted=parseReportExport({...snapshot,restricted:true,tests:[]},student).report;assert.equal(restricted.metrics.find(x=>x.label.includes('80%')).value,'—');
 assert.throws(()=>parseReportExport({...snapshot,nativeAssignments:Array.from({length:301},()=>snapshot.nativeAssignments[0])},student));
 const empty=parseReportExport({...snapshot,lessons:[],nativeAssignments:[],tests:[]},student).report;assert.match(reportCsv(empty),/Занятий пока нет/);assert.doesNotMatch(reportCsv(empty),/80%/);
});
test('bounded JSON reader rejects non-JSON, oversize length, streamed cap and stale abortion',async()=>{
 const signal=new AbortController().signal;
 assert.deepEqual(await readReportExportResponse(new Response(JSON.stringify({ok:true}),{headers:{'content-type':'application/json; charset=utf-8'}}),signal),{ok:true});
 assert.deepEqual(await readReportExportResponse(new Response('{"ok":true}',{headers:{'content-type':'application/json','content-length':'8','content-encoding':'gzip'}}),signal),{ok:true});
 await assert.rejects(readReportExportResponse(new Response('html',{headers:{'content-type':'text/html'}}),signal));
 await assert.rejects(readReportExportResponse(new Response('{}',{headers:{'content-type':'application/json','content-length':'1048577'}}),signal));
 await assert.rejects(readReportExportResponse(new Response(' '.repeat(1048577),{headers:{'content-type':'application/json'}}),signal));
 const cancelled=new AbortController();cancelled.abort();await assert.rejects(readReportExportResponse(new Response('{}',{headers:{'content-type':'application/json'}}),cancelled.signal));
});
