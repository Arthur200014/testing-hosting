import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClassStats,renderClassStats} from './teacher-class-stats.mjs';
const now=new Date('2026-12-15T12:00:00Z'),ui={month:'2026-12',type:'all',sort:'attention',query:'',attention:false,page:1,memberPage:1};
const classes=[{id:'c',title:'Алгебра',studentMembershipId:'a',student:{studentName:'Анна'}},{id:'g',title:'Группа',kind:'group',members:[{membershipId:'a',studentName:'Анна',isApproved:true},{membershipId:'b',studentName:'Борис',isApproved:true},{membershipId:'pending',studentName:'Ожидает',isApproved:false}]}];
const data={students:[{membershipId:'a',studentName:'Анна'},{membershipId:'b',studentName:'Борис'}],lessons:[{id:'l1',lessonAt:'2026-12-03T12:00Z',individualClassId:'c',participants:[{membershipId:'a',attendanceStatus:'Present'}]},{id:'l2',lessonAt:'2026-12-03T13:00Z',groupClassId:'g',participants:[{membershipId:'a',attendanceStatus:'Present'},{membershipId:'b',attendanceStatus:'Absent'}]},{id:'l3',lessonAt:'2026-12-20T12:00Z',groupClassId:'g',participants:[{membershipId:'a',attendanceStatus:'Absent'}]}],assignments:[],nativeAssignments:[{id:'t1',membershipId:'a',individualClassId:'c',assignedAt:'2026-12-01',deadlineAt:'2026-12-02',submittedAt:'2026-12-02'},{id:'t2',membershipId:'a',groupClassId:'g',assignedAt:'2026-12-01',deadlineAt:'2026-12-02',submittedAt:'2026-12-02'},{id:'t3',membershipId:'b',groupClassId:'g',assignedAt:'2026-12-01',deadlineAt:'2026-12-02'}]};
const model=()=>buildClassStats(classes,data,ui,now);
test('isolates class assignments and group participants; weighted totals, ignores future',()=>{
 const x=model(),g=x.rows.find(r=>r.id==='g'),c=x.rows.find(r=>r.id==='c');
 assert.equal(g.attendance,50);assert.equal(g.homework,50);assert.equal(g.knownCount,2);assert.equal(g.overdue,1);assert.equal(g.lessons,1);assert.equal(c.attendance,100);assert.equal(c.homework,100);assert.equal(x.summary.attendance,67);assert.equal(x.summary.homework,67);assert.equal(x.summary.lessons,2);assert.equal(x.summary.attention,1);
});
test('unknown and partial data are not zero; empty month and group filter',()=>{
 const x=buildClassStats(classes,{...data,nativeAssignments:undefined},ui,now);assert.equal(x.summary.homework,null);
 const y=buildClassStats(classes,data,{...ui,month:'2026-11'},now);assert.equal(y.summary.attendance,null);assert.equal(y.summary.homework,null);
 assert.equal(buildClassStats(classes,data,{...ui,type:'group',query:'Борис'},now).rows.length,1);
 assert.equal(buildClassStats(classes,data,{...ui,attention:true},now).rows.length,1);
});
test('ambiguous legacy records do not duplicate across individual classes',()=>{
 const copies=[...classes,{...classes[0],id:'c2'}],unlinked={id:'u',lessonAt:'2026-12-04T12:00Z',participants:[{membershipId:'a',attendanceStatus:'Present'}]};
 assert.equal(buildClassStats(copies,{...data,lessons:[...data.lessons,unlinked]},ui,now).summary.marked,3);
});
test('pagination is bounded and selected class follows visible page',()=>{
 const many=Array.from({length:19},(_,i)=>({...classes[0],id:'c'+i,title:'Класс '+String(i).padStart(2,'0')}));
 const x=buildClassStats(many,data,ui,now),r=renderClassStats(x,{...ui,page:2,selected:'c0'},String);
 assert.equal((r.html.match(/data-stat-expand=/g)||[]).length,6);assert.equal(r.page,2);assert.notEqual(r.selectedId,'c0');assert.equal((r.html.match(/data-stat-detail=/g)||[]).length,1);
});
