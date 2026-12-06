import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {createTeacherQueryReads}=await import('/platform/sa06-agenda-bundle.mjs');
  const {loadTeacherKey,invalidateTeacherData,invalidateTeacherKeys,pruneHomeDebts,pruneCalendarReads}=await import('/platform/teacher-data.mjs');
  const {homeLessonReadKey,calendarDay}=await import('/platform/teacher-calendar.mjs');
  const queryReads=createTeacherQueryReads(),state={generation:0,data:{},loadedAt:{},inflight:{},queryReads},updates=[],calls=[];
  const home='homeStudents',day='2026-12-06',debt='homeDebts:'+day,cal=homeLessonReadKey(day);
  const read=(key,fn,force=false)=>loadTeacherKey(state,key,async path=>{calls.push(path);return fn(path);},key=>updates.push(key),force);
  const rows=name=>[{membershipId:'one',studentName:name,privateNotes:'not a dashboard field'}];
  let release,started;const ready=new Promise(r=>started=r);
  const first=read(home,()=>new Promise(r=>{release=r;started();}));const duplicate=read(home,()=>{throw Error('duplicate read');});
  await ready;release(rows('initial'));await Promise.all([first,duplicate]);const samePromise=first===duplicate;
  const initial=state.data[home],onlyProjection=Object.keys(initial[0]).sort().join(',')==='membershipId,studentName';
  await read(home,()=>{throw Error('fresh read should not fetch');});const cached=state.data[home]===initial&&calls.length===1;
  let failed=false;try{await read(home,()=>{throw Error('offline');},true);}catch(e){failed=e.message==='offline';}
  const keep=state.data[home]===initial&&state.loadErrors[home].message==='offline';
  await read(home,()=>rows('forced'),true);const forced=state.data[home][0].studentName==='forced'&&!state.loadErrors[home];
  await read(debt,()=>[{membershipId:'one',studentName:'A',amount:100,paid:25,dueOn:'2026-12-01'}]);
  await read(cal,()=>[]);const bounded=queryReads.size()===3&&state.data[debt].items[0].amount===75;
  pruneHomeDebts(state,'homeDebts:2026-12-07');pruneCalendarReads(state,[]);const pruned=queryReads.size()===1&&!Object.hasOwn(state.data,debt)&&!Object.hasOwn(state.data,cal);
  let finishOld,beginOld;const oldStarted=new Promise(r=>beginOld=r);const old=read(home,()=>new Promise(r=>{finishOld=r;beginOld();}),true);await oldStarted;
  invalidateTeacherKeys(state,['students']);const removed=queryReads.size()===0&&!Object.hasOwn(state.data,home);
  await read(home,()=>rows('after write'));finishOld(rows('old write'));await old;
  const writeFence=state.data[home][0].studentName==='after write';
  let finishSession,beginSession;const sessionStarted=new Promise(r=>beginSession=r);const late=read(home,()=>new Promise(r=>{finishSession=r;beginSession();}),true);await sessionStarted;
  invalidateTeacherData(state);const cleared=queryReads.size()===0&&!Object.keys(state.data).length;
  await read(home,()=>rows('new workspace'));finishSession(rows('old workspace'));await late;
  const sessionFence=state.data[home][0].studentName==='new workspace'&&queryReads.size()===1;
  invalidateTeacherData(state);state.restrictedPilot=true;await read(home,()=>rows('restricted'));const restrictedLegacy=queryReads.size()===0&&state.data[home][0].studentName==='restricted';
  invalidateTeacherData(state);return {samePromise,onlyProjection,cached,failed,keep,forced,bounded,pruned,removed,writeFence,cleared,sessionFence,restrictedLegacy,empty:queryReads.size()===0};
 });
 assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));console.log('PASS query-core scoped reads, one request, force/error/retry, normalization, prune and mutation/session fencing, restricted fallback');
}finally{await browser.close();}
