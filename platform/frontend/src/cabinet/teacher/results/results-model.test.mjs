import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
process.env.TZ='America/New_York';
const built=await build({entryPoints:[fileURLToPath(new URL('./model.ts',import.meta.url))],platform:'node',bundle:true,format:'esm',write:false});
const {examTaskCount,isExamProgram,numberMarks,thisChartDay,formatResultDate,moscowDay}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

test('exam ranges are inferred from identified maths programs, not a generic subject',()=>{
 assert.equal(examTaskCount('OGE_MATH','ОГЭ'),25);
 assert.equal(examTaskCount('ege-profile','ЕГЭ профиль'),19);
 assert.equal(examTaskCount('OGE_ENGLISH','ОГЭ английский'),0);
 assert.equal(examTaskCount('course-profile','Профиль учащегося'),0);
 assert.ok(isExamProgram('OGE_ENGLISH','ОГЭ английский'));
 assert.equal(isExamProgram('english-general','Английский язык'),false);
});
test('numbered evidence is retained for any program without creating missing numbers',()=>{
 const row={id:'fixture',kind:'test',source:'fixture',membershipId:'member',when:'2026-12-10',title:'Тест по теме',score:0,detail:'',taskNumber:9,primary:null,maxPrimary:null};
 assert.deepEqual(numberMarks([], 'english-general','Английский язык'),[]);
 const result=numberMarks([row], 'english-general','Английский язык');
 assert.equal(result.length,1);assert.equal(result[0].number,9);
 assert.equal(result[0].score,0);assert.equal(result[0].count,1);
});
test('ungraded numbered attempts remain evidence but do not change best score or scored count',()=>{
 const first={id:'a',kind:'test',membershipId:'member',when:'2026-12-10',title:'Тема',score:0,taskNumber:9};
 const second={...first,id:'b',taskNumber:9,score:null};
 const ungraded={...second,id:'c',taskNumber:4};
 const [missing,best]=numberMarks([first,second,ungraded],'english-general','Английский язык');
 assert.equal(missing.number,4);assert.equal(missing.score,null);assert.equal(missing.count,0);assert.equal(missing.evidence.length,1);
 assert.equal(best.number,9);assert.equal(best.score,0);assert.equal(best.count,1);assert.equal(best.evidence.length,2);
});
test('chart positions use the viewer-local day while reporting dates remain canonical',()=>{
 assert.equal(thisChartDay('2026-12-11T05:40:00Z'),thisChartDay('2026-12-11'));
 assert.notEqual(thisChartDay('2026-12-11T04:40:00Z'),thisChartDay('2026-12-11'));
 assert.equal(Number.isNaN(thisChartDay('wrong')),true);
 assert.match(formatResultDate('2026-12-11T04:40:00Z'),/10 декабря/);
 assert.match(formatResultDate('2026-12-11'),/11 декабря/);
 assert.equal(moscowDay(Date.parse('2026-12-10T21:40:00Z')),'2026-12-11');
});
