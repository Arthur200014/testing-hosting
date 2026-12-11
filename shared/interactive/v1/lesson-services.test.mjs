import test from 'node:test';
import assert from 'node:assert/strict';
import {createLessonResultDelivery,buildLessonResult,completedLessonRounds,finishLessonRound,parseLegacyStudent,activeLessonMembers,createLegacyLessonConnection,mutateLegacyLesson,subscribeLegacyLesson,lessonPlayerKey,claimLegacySeat,verifyStudentWithRetry} from './lesson-services.mjs';
const material={programId:'EGE_MATH',testId:'test',testName:'Synthetic',topicId:'task-17',topicName:'Synthetic',taskNumber:17};
const state={sessionId:'session',roundId:'round',status:'playing',limit:2,startedAt:1000,stats:{p:{attempts:4,answered:3,first:2},other:{attempts:10,answered:10,first:10}},players:{p:{name:'Student'}}};
const person={code:'synthetic',studentId:'s1',name:'Student'};
test('score format, immutable completed round, student scope and worksheet metadata',()=>{
  const s=structuredClone(state);assert.equal(finishLessonRound(s,'playing',()=>4000),true);assert.equal(finishLessonRound(s,'finished'),false);
  s.stats.p.first=0;const [round]=completedLessonRounds(s);assert.equal(round.stats.p.first,2);
  const p=buildLessonResult({role:'student',person,playerKey:'p',state:round,material});
  assert.deepEqual([p.eventId,p.correctCount,p.totalCount,p.percent,p.durationSec,p.attemptCount,p.mode],['round-p',2,3,67,3,4,'two']);
  assert.equal(p.studentId,'s1');assert.equal(p.testId,'test');assert.equal(buildLessonResult({role:'teacher',person,playerKey:'p',state:round,material}),null);
  assert.equal(buildLessonResult({role:'student',person,playerKey:'missing',state:round,material}),null);
  const sheet=buildLessonResult({role:'student',person,playerKey:'p',state:{...round,roundId:'session-worksheet-2-1'},material:{...material,testId:'worksheet-2'}});
  assert.equal(sheet.eventId,'session-worksheet-2-1-p');assert.equal(sheet.testId,'worksheet-2');
});
test('old flat queue, no duplicate, offline, failure, serialized retry and acknowledgement',async()=>{
  const data=new Map([['pending',JSON.stringify([{eventId:'old',score:1}])]]);let online=false,enabled=true,calls=[],accept=false,release;
  const out=createLessonResultDelivery({key:'pending',savedKey:'saved',getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),isOnline:()=>online,enabled:()=>enabled,api:{async submitResult(p){calls.push(p.eventId);if(!accept)return {ok:false};if(p.eventId==='old')await new Promise(r=>release=r);return {ok:true};}}});
  assert.equal(out.enqueue({eventId:'old',score:9}),false);assert.equal(out.enqueue({eventId:'new',score:2}),true);await out.flush();assert.deepEqual(calls,[]);
  online=true;await out.flush();assert.equal(out.pending().length,2);accept=true;const a=out.flush(),b=out.flush();assert.equal(a,b);assert.equal(out.enqueue({eventId:'during',score:3}),true);release();await a;
  assert.deepEqual(calls,['old','new','old','new']);assert.deepEqual(out.pending(),[{eventId:'during',score:3}]);assert.equal(out.enqueue({eventId:'old'}),false);await out.flush();assert.equal(out.pending().length,0);
  enabled=false;assert.equal(out.enqueue({eventId:'tas'}),false);await out.flush();assert.equal(calls.at(-1),'during');
});
test('same validation parser and active-member scope',()=>{
  assert.deepEqual(parseLegacyStudent({student:{student_id:1,student_name:'Synthetic'}}),{studentId:'1',name:'Synthetic'});
  assert.throws(()=>parseLegacyStudent({ok:false,error:'not found'}),e=>e.terminal===true);
  assert.throws(()=>parseLegacyStudent({}),e=>e.terminal===false);
  assert.deepEqual(activeLessonMembers({c:{sessionId:'a',online:true,playerKey:'p'},old:{sessionId:'b',online:true},off:{sessionId:'a',online:false}},'a'),{p:true});
});
test('lazy connection shares concurrent initialization and retries failure; TAS never loads',async()=>{
  let calls=0,enabled=false;const c=createLegacyLessonConnection({config:{},appName:'synthetic',root:'fixed',enabled:()=>enabled,load:async()=>{calls++;if(calls===1)throw Error('offline');return [{initializeApp:()=>1},{getDatabase:x=>x,ref:(db,path)=>path}];}});
  await assert.rejects(c.connect(),/disabled/);assert.equal(calls,0);enabled=true;await assert.rejects(c.connect(),/offline/);const a=c.connect(),b=c.connect();assert.equal(a,b);assert.equal((await a).ref('state'),'fixed/state');assert.equal(calls,2);
});
test('transaction retries cold cache only once and denies stale or missing participant',async()=>{
  const s={sessionId:'s',revision:4,players:{p:{}}};let first,second,third;
  assert.equal(await mutateLegacyLesson({role:'student',session:'s',playerKey:'p',state:s,normalize:x=>x,change:x=>{x.changed=true;return true;},transaction:async(fn,opts)=>{assert.deepEqual(opts,{applyLocally:false});first=fn(null);second=fn(null);third=fn({sessionId:'other',players:{p:{}}});return {committed:true};}}),true);
  assert.equal(first.revision,5);assert.equal(second,undefined);assert.equal(third,undefined);assert.equal(s.changed,undefined);
  assert.equal(await mutateLegacyLesson({role:'student',session:'s',playerKey:'p',state:s,normalize:x=>x,change:()=>true,transaction:async(fn)=>({committed:!!fn({sessionId:'s',players:{}})})}),false);
});
test('presence callbacks stop at session boundary, including pending disconnect registration',async()=>{
  const callbacks=new Map(),writes=[];let current=true,release,handle;
  const sdk={ref:(db,path)=>path,onValue:(path,fn)=>{callbacks.set(path,fn);return ()=>callbacks.delete(path);},onDisconnect:()=>({remove:()=>new Promise(r=>release=r)}),set:async(...args)=>writes.push(args)};
  const received=[];const subs=subscribeLegacyLesson({sdk,database:{},ref:x=>x,session:'s',playerKey:'p',memberKey:'m',isCurrent:()=>current,onState:x=>received.push(x),onMembers:x=>received.push(x),onConnection:()=>true,onError:()=>{},onDisconnectHandle:x=>handle=x});
  callbacks.get('state')({val:()=>1});callbacks.get('.info/connected')({val:()=>true});assert.ok(handle);current=false;release();await Promise.resolve();await Promise.resolve();callbacks.get('state')({val:()=>2});assert.deepEqual(received,[1]);assert.deepEqual(writes,[]);Object.values(subs).forEach(f=>f());assert.equal(callbacks.size,0);
});

test('seat claim keeps live and recent members and never joins a different session',async()=>{
  const key=lessonPlayerKey('synthetic-student'),at=50000;
  assert.equal(lessonPlayerKey('synthetic-student'),key);
  let current={sessionId:'s',status:'lobby',limit:2,revision:1,players:{active:{slot:1,joinedAt:0},stale:{slot:2,joinedAt:0}}};
  const snap=v=>({exists:()=>v!=null,val:()=>structuredClone(v)});
  const sdk={get:async path=>snap(path==='state'?current:{c:{sessionId:'s',playerKey:'active',online:true}}),runTransaction:async(path,fn,opts)=>{assert.deepEqual(opts,{applyLocally:false});const v=fn(null);if(v)current=v;return {committed:!!v,snapshot:snap(current)};}};
  const st=await claimLegacySeat({sdk,ref:x=>x,normalize:x=>x,key,person:{name:'Synthetic'},saved:true,now:()=>at});
  assert.equal(st.players[key].slot,2);assert.equal(st.players.stale,undefined);assert.ok(st.players.active);assert.equal(st.revision,2);
  current={...current,sessionId:'s',status:'playing',players:{active:{slot:1}}};
  sdk.runTransaction=async(_path,fn)=>{current={...current,sessionId:'new'};assert.equal(fn(current),undefined);return {committed:false,snapshot:snap(current)};};
  await assert.rejects(claimLegacySeat({sdk,ref:x=>x,normalize:x=>x,key,person:{},saved:false,now:()=>at}),/новое занятие/);
});
test('verification retry terminates on invalid or stale session without writing identity',async()=>{
  let attempts=0,retries=0,terminal=0,verified=0,current=true;
  await verifyStudentWithRetry({isCurrent:()=>current,request:async()=>{if(attempts===1)throw Error('offline');throw Object.assign(Error('unknown'),{terminal:true});},onAttempt:n=>attempts=n,onVerified:()=>verified++,onTerminal:()=>terminal++,onRetry:()=>retries++,delay:async()=>{}});
  assert.deepEqual([attempts,retries,terminal,verified],[2,1,1,0]);
  await verifyStudentWithRetry({isCurrent:()=>current,request:async()=>{current=false;return {name:'synthetic'};},onAttempt:()=>{},onVerified:()=>verified++,onTerminal:()=>{},onRetry:()=>{}});assert.equal(verified,0);
});
