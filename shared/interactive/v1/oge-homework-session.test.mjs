import test from 'node:test';
import assert from 'node:assert/strict';
import {createOgeHomeworkSession,createOgeHomeworkLoginMemory,isRejectedOgeHomeworkLogin,verifyOgeHomeworkStudent} from './oge-homework-session.js';

const FORM='HW-OGE14-GUIDE-PART1-MONTHLY', CODE='SYNTH-ONE';
const PROGRAM='OGE_MATH';
const score={correctCount:4,totalCount:5,durationSeconds:120};
function setup() {
  const values=new Map(), calls=[], state={studentId:'ST-A',now:Date.parse('2026-12-17T11:00:00Z')};
  let count=0;
  const authResponse={ok:true,studentId:'ST-A',studentName:'Synthetic A',programId:PROGRAM};
  const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
  const api={
    async jsonp(query) {
      calls.push(query);
      assert.equal(query.programId,PROGRAM);
      if (query.action==='validateStudent') return state.authOverride?.(query) ?? {...authResponse,studentId:state.studentId};
      assert.equal(query.action,'checkHomeworkSubmission');
      return state.statusOverride?.(query) ??
        {ok:true,programId:PROGRAM,studentId:query.studentId,assignmentId:query.assignmentId,submitted:false};
    },
    async submitResult(payload) {
      calls.push(payload);
      return state.receipt?.(payload) ?? {ok:true,saved:true,assignmentId:payload.assignmentId,eventId:payload.eventId};
    },
  };
  function make(options={}) {
    return createOgeHomeworkSession({homeworkId:FORM,number:6,topicName:'Synthetic topic',homeworkName:'Synthetic homework',
      homeworkUrl:'https://guide.test/OGA/6/homework.html',now:()=>state.now,uuid:()=>`evt-${++count}`,storage:store,api,...options});
  }
  return {state,values,make,calls,posts:()=>calls.filter(x=>x.action==='submitHomework')};
}

test('explicit OGE auth, bound status and exact receipt; access code never persisted',async()=>{
  const {make,calls,posts,values}=setup(), s=make();
  await assert.rejects(s.submit(score),/подтвердите код/);
  assert.deepEqual(await s.authenticate(' synth-one '),{id:'ST-A',name:'Synthetic A'});
  assert.deepEqual(calls[0],{action:'validateStudent',code:CODE,programId:PROGRAM});
  assert.deepEqual(await s.check(),{submitted:false});
  assert.deepEqual(await s.submit(score),{outcome:'saved',scorePercent:80,eventId:'evt-1'});
  assert.deepEqual(calls.map(x=>x.action),['validateStudent','checkHomeworkSubmission','validateStudent','checkHomeworkSubmission','submitHomework']);
  assert.deepEqual(posts()[0],{action:'submitHomework',programId:PROGRAM,studentId:'ST-A',studentCode:CODE,assignmentId:FORM,
    eventId:'evt-1',taskNumber:6,topicId:'oge-task-06',topicName:'Synthetic topic',homeworkName:'Synthetic homework',
    homeworkUrl:'https://guide.test/OGA/6/homework.html',correctCount:4,totalCount:5,scorePercent:80,durationSeconds:120,
    completedAt:'2026-12-17T11:00:00.000Z',schemaVersion:1});
  assert.equal(s.pending(),null);
  assert.equal(JSON.stringify([...values]).includes(CODE),false);
  await assert.rejects(s.submit(score),/Повторить отправку нельзя/);
  assert.equal(posts().length,1);
});

test('inactive, wrong program, missing scope and teacher profiles fail closed',async()=>{
  for (const mismatch of [{programId:'EGE_MATH'}, {programId:undefined}, {active:false}, {role:'teacher'}, {ok:false}, {studentId:''}, {studentId:CODE}]) {
    const {make,state,posts}=setup(),s=make();
    state.authOverride=()=>({ok:true,studentId:'ST-A',programId:PROGRAM,...mismatch});
    await assert.rejects(s.authenticate(CODE));
    assert.equal(s.pending(),null);
    assert.equal(posts().length,0);
  }
});

test('malformed or mismatched status blocks writes, identity is rechecked on every submit',async()=>{
  for (const invalid of [{studentId:'ST-OTHER'}, {assignmentId:'OTHER'}, {programId:'EGE_MATH',studentId:undefined}, {submitted:undefined}, {ok:false}]) {
    const {make,state,posts}=setup(),s=make();
    await s.authenticate(CODE);
    state.statusOverride=q=>({ok:true,studentId:q.studentId,programId:PROGRAM,assignmentId:FORM,submitted:false,...invalid});
    await assert.rejects(s.submit(score));
    assert.deepEqual(s.pending(),score);
    assert.equal(posts().length,0);
    state.statusOverride=null;
    state.studentId='CHANGED';
    await assert.rejects(s.submit(score),/больше не принадлежит/);
    assert.equal(posts().length,0);
  }
});

test('retries across reload retain exact count, score, event and timestamp',async()=>{
  const {make,state,posts,values}=setup();
  let s=make();
  await s.authenticate(CODE);
  state.receipt=()=>{throw new Error('simulated unavailable')};
  await assert.rejects(s.submit(score),/не подтвердил запись/);
  assert.deepEqual(s.pending(),score);
  const old=posts()[0];
  for (const wrong of [{assignmentId:'OTHER'},{eventId:'OTHER'},{studentId:'ST-B'},{ok:false},{saved:false}]) {
    s=make(); await s.authenticate(CODE); state.now+=1000;
    state.receipt=p=>({ok:true,saved:true,assignmentId:p.assignmentId,eventId:p.eventId,...wrong});
    await assert.rejects(s.submit({correctCount:5,totalCount:5,durationSeconds:10}));
    assert.deepEqual(posts().at(-1),old);
  }
  state.receipt=null; s=make(); await s.authenticate(CODE); assert.deepEqual(s.pending(),score);
  assert.deepEqual(await s.submit({correctCount:5,totalCount:5,durationSeconds:10}),
    {outcome:'saved',scorePercent:80,eventId:'evt-1'});
  assert.deepEqual(posts().at(-1),old); assert.equal(s.pending(),null);
  assert.equal(JSON.stringify([...values]).includes(CODE),false);
});

test('lost response reconciles by bound status before POST and accepts a verified zero score',async()=>{
  const {make,state,posts}=setup(), s=make();
  await s.authenticate(CODE);
  state.receipt=()=>{throw new Error('response lost after server persisted')};
  await assert.rejects(s.submit({correctCount:0,totalCount:5,durationSeconds:32}));
  let s2=make(); await s2.authenticate(CODE);
  state.statusOverride=q=>({ok:true,studentId:q.studentId,programId:PROGRAM,assignmentId:FORM,submitted:true,scorePercent:0,eventId:'evt-1'});
  assert.deepEqual(await s2.submit(score),{outcome:'saved',scorePercent:0,eventId:'evt-1'});
  assert.equal(s2.pending(),null);
  assert.equal(posts().length,1);
});

test('an explicit queued legacy event preserves its original completion time within its month',async()=>{
  for (const [migratedCompletedAt,expected] of [
    ['2026-12-03T11:00:00.000Z','2026-12-03T11:00:00.000Z'],
    ['2026-11-30T12:00:00.000Z','2026-12-17T11:00:00.000Z'],
    ['2026-12-18T11:00:00.000Z','2026-12-17T11:00:00.000Z'],
  ]) {
    const {make,posts}=setup(),s=make({migratedCompletedAt,uuid:()=>'legacy-event-1'});
    await s.authenticate(CODE);
    await s.submit(score);
    assert.equal(posts()[0].completedAt,expected);
    assert.equal(posts()[0].eventId,'legacy-event-1');
  }
});

test('saved receipt without event only acknowledges a successful bound status, never invents score',async()=>{
  const {make,state,posts}=setup(), s=make();
  state.receipt=q=>({ok:true,saved:true,assignmentId:q.assignmentId});
  state.statusOverride=q=>({ok:true,studentId:q.studentId,programId:PROGRAM,assignmentId:FORM,submitted:posts().length > 0});
  await s.authenticate(CODE);
  assert.deepEqual(await s.submit(score),{outcome:'previous'});
  assert.equal(posts().length,1);
});

test('pending state cannot cross student/form/Moscow month; reset forgets only credentials',async()=>{
  const {make,state,posts,values}=setup(), s=make();
  state.now=Date.parse('2026-12-31T20:59:59Z');
  state.receipt=()=>{throw new Error('offline')};
  await s.authenticate(CODE);
  await assert.rejects(s.submit(score));
  assert.deepEqual(s.pending(),score);
  s.reset();
  assert.equal(s.pending(),null);
  await s.authenticate(CODE);
  assert.deepEqual(s.pending(),score);
  const s2=make({homeworkId:'OTHER-FORM'});await s2.authenticate(CODE);
  assert.equal(s2.pending(),null);
  state.studentId='ST-B';await s.authenticate('SYNTH-TWO');
  assert.equal(s.pending(),null);
  state.studentId='ST-A';await s.authenticate(CODE);
  state.now=Date.parse('2026-12-31T21:00:00Z');
  assert.equal(s.pending(),null);
  state.receipt=null;
  assert.equal((await s.submit(score)).eventId,'evt-2');
  assert.equal(posts().length,2);
  assert.ok([...values.keys()].some(k=>k.endsWith('2026-12')));
  assert.ok([...values.keys()].some(k=>k.endsWith('2027-01')));
});

test('double submit uses one operation; disabling storage prevents POST',async()=>{
  const {make,posts}=setup(),s=make();
  await s.authenticate(CODE);
  const p=s.submit(score);assert.equal(p,s.submit(score));await p;
  assert.equal(posts().length,1);
  const no=make({storage:{getItem:()=>null,setItem(){throw Error('quota')}}});
  await no.authenticate(CODE);
  await assert.rejects(no.submit(score),/сохранить попытку/);
  assert.equal(posts().length,1);
});


test('verified OGE auth + exact echoed scope allow the live GAS status label EGE only on reads',async()=>{
  const {make,state,posts}=setup(),s=make();
  await s.authenticate(CODE);
  state.statusOverride=q=>({ok:true,studentId:q.studentId,assignmentId:q.assignmentId,programId:'EGE_MATH',submitted:false});
  assert.deepEqual(await s.check(),{submitted:false});
  state.receipt=p=>({ok:true,saved:true,assignmentId:p.assignmentId,eventId:p.eventId,programId:'EGE_MATH'});
  await assert.rejects(s.submit(score), /не соответствует/);
  const other=make({homeworkId:'HOMEWORK-NONOGE'});await other.authenticate(CODE);
  await assert.rejects(other.check(), /другой работ/);
  assert.equal(posts()[0].programId,PROGRAM);
});

test('alreadySubmitted for a different event is only accepted after a fresh bound status',async()=>{
  const {make,state,posts}=setup(),s=make();
  let confirmPrior=false;
  state.receipt=()=>({ok:true,saved:true,assignmentId:FORM,eventId:'other-earlier-event',alreadySubmitted:true});
  state.statusOverride=q=>({ok:true,assignmentId:FORM,studentId:q.studentId,programId:'EGE_MATH',
    submitted:confirmPrior,eventId:'other-earlier-event',scorePercent:20});
  await s.authenticate(CODE);
  await assert.rejects(s.submit(score), /не подтвержден/);
  assert.deepEqual(s.pending(),score);
  confirmPrior=true;
  assert.deepEqual(await s.submit(score),{outcome:'previous',scorePercent:20,eventId:'other-earlier-event'});
  assert.equal(posts().length,1);
});

test('two instances for the same scope serialize and do not send a second POST after status confirms',async()=>{
  const {make,state,posts}=setup(),a=make(),b=make();
  let accepted=null;
  state.statusOverride=q=>({ok:true,submitted:!!accepted,assignmentId:FORM,studentId:q.studentId,programId:PROGRAM,...accepted});
  state.receipt=p=>{accepted={scorePercent:p.scorePercent,eventId:p.eventId};return {ok:true,saved:true,assignmentId:FORM,...accepted};};
  await Promise.all([a.authenticate(CODE),b.authenticate(CODE)]);
  const values=await Promise.all([a.submit(score),b.submit({correctCount:5,totalCount:5,durationSeconds:10})]);
  assert.deepEqual(values,[{outcome:'saved',scorePercent:80,eventId:'evt-1'},{outcome:'previous',scorePercent:80,eventId:'evt-1'}]);
  assert.equal(posts().length,1);
});

test('saved OGE login has its own key and can bootstrap from legacy storage',()=>{
  const keys=new Map([['egeStudentCode',' synth-legacy '],['egeStudentId','L-ID'],['egeStudentName','Legacy']]);
  const storage={getItem:k=>keys.get(k),setItem:(k,v)=>keys.set(k,v),removeItem:k=>keys.delete(k)};
  const loginMemory=createOgeHomeworkLoginMemory(storage);
  assert.equal(loginMemory.saved(),'SYNTH-LEGACY');
  loginMemory.remember(' synth-oge ');
  assert.equal(loginMemory.saved(),'SYNTH-OGE');
  assert.equal(keys.get('egeStudentCode'),' synth-legacy ');
  loginMemory.discardRejected('OTHER-CODE');
  assert.equal(loginMemory.saved(),'SYNTH-OGE');
  loginMemory.discardRejected('SYNTH-OGE');
  assert.equal(loginMemory.saved(),'SYNTH-LEGACY');
  loginMemory.remember('SYNTH-LEGACY');
  loginMemory.forgetVerified('SYNTH-LEGACY');
  assert.equal(loginMemory.saved(),'');
  assert.equal(keys.has('egeStudentCode'),false);
  assert.equal(keys.has('ogeHomeworkStudentCode'),false);
});

test('blocked browser storage is optional for login memory',()=>{
  const denied=()=>{throw new Error('storage blocked');};
  const memory=createOgeHomeworkLoginMemory({getItem:denied,setItem:denied,removeItem:denied});
  assert.equal(memory.saved(),'');
  assert.doesNotThrow(()=>memory.remember(CODE));
  assert.doesNotThrow(()=>memory.discardRejected(CODE));
  assert.doesNotThrow(()=>memory.forgetVerified(CODE));
});

test('ambiguous lookup failures do not signal that a cached code was revoked',async()=>{
  for (const jsonp of [async()=>{throw new Error('offline');},async()=>({ok:false,error:'temporary error'})]){
    await assert.rejects(verifyOgeHomeworkStudent({code:CODE,jsonp}),err=>!isRejectedOgeHomeworkLogin(err));
  }
  for(const jsonp of [
    async()=>{throw Object.assign(new Error('invalid'),{code:'student-credential-rejected'});},
    async()=>({ok:true,studentId:'ST-A',programId:'EGE_MATH'}),
    async()=>({ok:true,studentId:'ST-A',programId:'OGE_MATH',active:false}),
  ]){
    await assert.rejects(verifyOgeHomeworkStudent({code:CODE,jsonp}),isRejectedOgeHomeworkLogin);
  }
});

test('logout blocks old fallback until the legacy profile actually changes',()=>{
  const keys=new Map([['egeStudentCode','SYNTH-OTHER'],['egeStudentId','ST-OTHER']]);
  const storage={getItem:k=>keys.get(k),setItem:(k,v)=>keys.set(k,v),removeItem:k=>keys.delete(k)};
  const first=createOgeHomeworkLoginMemory(storage);
  first.remember('SYNTH-CURRENT');
  first.forgetVerified('SYNTH-CURRENT');
  const reloaded=createOgeHomeworkLoginMemory(storage);
  assert.equal(reloaded.saved(),'');
  assert.equal(keys.get('egeStudentCode'),'SYNTH-OTHER');
  keys.set('egeStudentCode','SYNTH-FRESH');
  keys.set('egeStudentId','ST-FRESH');
  assert.equal(reloaded.saved(),'SYNTH-FRESH');
  reloaded.remember('SYNTH-FRESH');
  keys.set('egeStudentCode','SYNTH-LATER');
  keys.set('egeStudentId','ST-LATER');
  assert.equal(reloaded.saved(),'SYNTH-LATER');
  reloaded.remember('SYNTH-LATER');
  assert.equal(reloaded.saved(),'SYNTH-LATER');
});
