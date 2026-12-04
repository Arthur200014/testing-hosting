import test from 'node:test';
import assert from 'node:assert/strict';
import {journalRows,renderResultJournal} from './teacher-result-journal.mjs';
const a={sessionId:'s',roundId:'r',membershipId:'a',sessionCreatedAt:'2026-12-03T09:00:00Z',attemptCount:2,answeredCount:1,correctCount:0,completedCount:1,percent:0};
const data={students:[{membershipId:'a',studentName:'Synthetic A',programName:'ЕГЭ'},{membershipId:'b',studentName:'Synthetic B',programName:'ЕГЭ'}],tests:[{membershipId:'a',topicName:'Обычный тест',testDate:'2026-12-02',taskNumber:17,scorePercent:85}],liveTests:[],mocks:[],mockSessions:[],practiceResults:{enabled:true,truncated:false,rows:[a,a,{...a,membershipId:'b',percent:100}]}};
test('practice is deduplicated and filtered without entering test metrics',()=>{
 const rows=journalRows(data,'a');assert.equal(rows.length,2);
 assert.equal(rows[0].kind,'practice');assert.equal(rows[0].score,0);assert.equal(rows[1].score,85);
 const html=renderResultJournal(data,{student:'a',kind:'practice'},String);
 assert.match(html,/Кухня формул/);assert.match(html,/С первого раза 0\/1/);assert.match(html,/Начало сессии:/);
 assert.match(html,/Верно с первого раза<\/span><strong>0%/);
 assert.match(html,/Завершённых раундов<\/span><strong>1/);
 assert.doesNotMatch(html,/Synthetic B<\/h3>/);
 const tests=renderResultJournal(data,{student:'a',kind:'test'},String);
 assert.doesNotMatch(tests,/Интерактивная практика<\/span>/);
 assert.match(tests,/Последний оценённый тест<\/span><strong>85%/);
});
test('disabled, unavailable and limited practice feeds are explicit',()=>{
 assert.match(renderResultJournal({...data,practiceResults:{enabled:false,rows:[]}},{student:'',kind:'practice'},String),/не включены/);
 assert.match(renderResultJournal({...data,practiceResults:undefined},{student:'',kind:'all'},String),/пока недоступна/);
 assert.match(renderResultJournal({...data,practiceResults:{...data.practiceResults,truncated:true}},{student:'',kind:'all'},String),/50 последних сессий/);
});
