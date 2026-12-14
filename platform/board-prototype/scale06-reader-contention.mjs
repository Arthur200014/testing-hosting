// Isolated recovery experiment. All 18 classmates have separate test accounts and
// their own signed room permits. They only read a second lesson in the same API.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSignalRTransport} from './editor/signalr-transport.mjs';

export const readers=18, readsPerReader=4, loginSpacing=12500;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const number=v=>Number.isFinite(v)&&v>=0?v:null;
function local(api){assert.equal(api,'http://127.0.0.1:18081');}
export async function provisionReaders({api,call,teacher,programId,workspace,now=performance.now.bind(performance),wait=delay}){
  local(api);
  // A normal pupil login just completed. Never change rate configuration,
  // parallelize sign-ins or retry a refusal. Five ordinary logins per minute.
  let previous=now();const members=[],tokens=[];
  for(let n=0;n<readers;n++){
    const p=await call('teacher/students',teacher,{requestId:randomUUID(),programId,studentName:'Synthetic queue reader '+(n+1)},201);
    assert.ok(id(p.membershipId));members.push(p.membershipId);
    while(now()-previous<loginSpacing)await wait(Math.ceil(loginSpacing-(now()-previous)));
    previous=now();const login=await call('student-sessions',null,{workspace,code:p.inviteCode});
    assert.ok(typeof login.accessToken==='string'&&login.accessToken.length);tokens.push(login.accessToken);
  }
  assert.equal(new Set(members).size,readers);
  const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url'));
  const subjects=tokens.map(t=>claims(t).sub);assert.ok(subjects.every(id));assert.equal(new Set(subjects).size,readers);
  const group=await call('teacher/groups',teacher,{requestId:randomUUID(),title:'Isolated preview readers',memberIds:members,capacity:readers,durationMinutes:60},201);
  const r=await call('teacher/lessons',teacher,{requestId:randomUUID(),title:'Isolated preview readers',lessonAt:'2026-11-18T06:00:00Z',
    groupClassId:group.id,participants:members.map(membershipId=>({membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201);
  const lesson=r.id??r.lessonId;assert.ok(id(lesson));
  return {lesson,tokens};
}
export async function connectReaders({api,call,cohort,controlBoard,open=()=>createSignalRTransport(api,{previewOnly:true})}){
  local(api);assert.equal(cohort.tokens.length,readers);
  const lanes=[];let board=null;
  try{
    // Do not mix the Join burst into the subsequent measured read wave.
    for(const token of cohort.tokens){
      const exp=JSON.parse(Buffer.from(token.split('.')[1],'base64url')).exp;
      assert.ok(Number.isSafeInteger(exp)&&exp*1000>Date.now()+30000,'Insufficient normal session reserve');
      const permit=await call('student/board-prototype/lessons/'+cohort.lesson+'/permit',token,{});
      assert.ok(permit.board&&permit.board!==controlBoard);assert.ok(['viewer','editor'].includes(permit.role));
      board??=permit.board;assert.equal(permit.board,board);
      const lane=open();lanes.push(lane);await lane.connect(permit);assert.ok(lane.connected&&lane.previewWaitVersion===1);
    }
    return lanes;
  }catch(e){for(const lane of lanes)lane.close();throw e;}
}
// One synchronized initial subscription each, then ordinary waits using the
// returned revision. At most one outstanding read per socket, four total per
// reader, no sleeps/forced stalls, retries, exceptional login rates or DB locks.
export async function readWave(lanes,now=Date.now){
  assert.equal(lanes.length,readers);
  return Promise.all(lanes.map(async(lane,index)=>{
    const rows=[];let cursor=-1;
    try{
      for(let i=0;i<readsPerReader;i++){
        const sent=now(),r=await lane.request('preview:wait',{after:cursor},1500),received=now();
        assert.equal(r.ok,true);assert.equal(r.participants?.limited,false);assert.ok(Number.isSafeInteger(r.revision)&&r.revision>=0);
        const t=r.timing;assert.ok(number(t?.admissionMs)!==null&&Number.isSafeInteger(t?.admissionQueued)&&t.admissionQueued>=0&&Number.isSafeInteger(t?.completedAt));
        cursor=r.revision;
        rows.push({sent,received,measuredAt:t.completedAt,admissionMs:t.admissionMs,queued:t.admissionQueued});
      }
      return {index,ok:true,rows};
    }catch{return {index,ok:false,rows};}
    finally{lane.close();}
  }));
}
export function contentionResult(readersResult,ink){
  const writer=ink?.observations?.find(x=>x.writer),peer=ink?.observations?.find(x=>!x.writer);
  const all=writer?.wire?.records??[],trace=writer?.page?.editorTrace;
  const calls=all.filter(x=>x.kind==='send'&&x.target==='PublishPreview'&&x.stroke&&Number.isSafeInteger(x.seq)).map(s=>{
    const c=all.find(x=>x.kind==='completion'&&x.socket===s.socket&&x.invocation===s.invocation);
    const terminal=trace?.records.find(x=>x.kind==='transportTerminal'&&x.target==='PublishPreview'&&x.lane==='publisher'&&
      x.invocation===Number(s.invocation)&&x.at>=s.at-10);
    const stop=all.find(x=>x.kind==='close'&&x.socket===s.socket&&x.at>=s.at);
    const end=c?.at??stop?.at??writer.cutoff;const overlap=readersResult.flatMap(x=>x.rows).filter(x=>x.measuredAt>=s.at&&x.measuredAt<=end);
    return {socket:s.socket,invocation:s.invocation,seq:s.seq,confirmed:!!(c?.ok&&!c.error),admissionMs:number(c?.serverTiming?.admissionMs),
      queuedAtWriterReturn:number(c?.serverTiming?.admissionQueued),maxReaderQueueDuringCall:overlap.length?Math.max(...overlap.map(x=>x.queued)):null,
      terminal:terminal?{cause:terminal.cause,headAgeMs:terminal.headAgeMs,deadlineMs:terminal.deadlineMs,pending:terminal.pending}:null};
  });
  const healthy=readersResult.length===readers&&readersResult.every(x=>x.ok&&x.rows.length===readsPerReader);
  const complete=!!(writer?.wire&&trace&&calls.length&&peer?.gate&&!writer.wire.windowMayBeTruncated&&!trace.windowMayBeTruncated&&!trace.invalid&&!writer.wire.parseErrors&&!writer.wire.pendingOmitted);
  const collision=calls.some(c=>c.queuedAtWriterReturn>0||c.maxReaderQueueDuringCall>0);
  return {scope:'one real two-browser stroke; separate room of 18 authenticated readers; no capacity claim',
    status:!healthy||!complete?'INCOMPLETE':collision?'QUEUE_OBSERVED_WITH_WRITER':'CONTENTION_NOT_REPRODUCED',
    readerSubjects:readersResult.length,readersFullyServed:readersResult.filter(x=>x.ok).length,readsPerReader,
    completedReads:readersResult.reduce((n,x)=>n+x.rows.length,0),maxReaderQueue:Math.max(0,...readersResult.flatMap(x=>x.rows.map(r=>r.queued))),
    maxReaderAdmissionMs:Math.max(0,...readersResult.flatMap(x=>x.rows.map(r=>r.admissionMs))),
    writerAdmissionOver1500ms:calls.some(c=>c.admissionMs!==null&&c.admissionMs>1500)?true:calls.length&&calls.every(c=>c.admissionMs!==null)?false:null,writerHeadDeadlineObserved:calls.some(c=>c.terminal?.cause==='head-deadline')?true:complete?false:null,
    originalInkGate:peer?.gate?.outcome??'missing',writerCalls:calls};
}