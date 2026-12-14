import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readers,readsPerReader,loginSpacing,provisionReaders,connectReaders,readWave,contentionResult} from './scale06-reader-contention.mjs';
const api='http://127.0.0.1:18081';
const jwt=()=>['test',Buffer.from(JSON.stringify({sub:randomUUID(),exp:Math.floor(Date.now()/1000)+600})).toString('base64url'),'test'].join('.');
test('18 independent learners, same unchanged five-per-minute login budget, separate room and exactly four reads on each ordinary lane',async()=>{
  let t=1000;const logins=[t],times=[],members=[],tokens=[],lanes=[];const group=randomUUID(),lesson=randomUUID();
  const call=async(path,auth,body)=>{
    if(path==='teacher/students'){const membershipId=randomUUID();members.push(membershipId);return {membershipId,inviteCode:'code-'+members.length};}
    if(path==='student-sessions'){logins.push(t);const accessToken=jwt();tokens.push(accessToken);return {accessToken};}
    if(path==='teacher/groups'){assert.deepEqual(body.memberIds,members);assert.equal(body.capacity,18);return {id:group};}
    if(path==='teacher/lessons'){assert.equal(body.groupClassId,group);assert.equal(body.participants.length,18);return {id:lesson};}
    assert.equal(path,'student/board-prototype/lessons/'+lesson+'/permit');assert.ok(tokens.includes(auth));
    return {board:'background',role:'editor',token:'PRIVATE'};
  };
  const cohort=await provisionReaders({api,call,teacher:'teacher',programId:'program',workspace:'test',now:()=>t,wait:async ms=>{times.push(ms);t+=ms;}});
  assert.equal(cohort.tokens.length,18);assert.equal(times.length,18);assert.ok(times.every(x=>x>=loginSpacing));
  for(const start of logins)assert.ok(logins.filter(x=>x>=start&&x<start+60000).length<=5);
  const links=await connectReaders({api,call,cohort,controlBoard:'ordinary',open:()=>{
    const calls=[];const lane={connected:false,previewWaitVersion:1,closed:false,
      async connect(p){assert.equal(p.board,'background');this.connected=true;},
      async request(op,args,deadline){assert.equal(op,'preview:wait');assert.equal(deadline,1500);calls.push(args.after);
        return {ok:true,participants:{limited:false},revision:50+calls.length,timing:{admissionMs:3,admissionQueued:0,completedAt:t}};},
      close(){this.closed=true;},calls};lanes.push(lane);return lane;}});
  const result=await readWave(links,()=>t);assert.equal(result.length,readers);
  assert.ok(result.every(x=>x.ok&&x.rows.length===readsPerReader));
  for(const lane of lanes){assert.deepEqual(lane.calls,[-1,51,52,53]);assert.equal(lane.closed,true);}
  const failed=[];await assert.rejects(connectReaders({api,call,cohort,controlBoard:'background',open:()=>{failed.push(1);return {};}}));assert.equal(failed.length,0);
  await assert.rejects(provisionReaders({api:'https://outside.invalid',call:()=>{throw Error('must never perform a request');}}));
});
test('queue overlapping exact publisher only: neither backlog nor a missing completion proves its admission duration',()=>{
  const results=Array.from({length:18},(_,index)=>({index,ok:true,rows:Array.from({length:4},()=>({measuredAt:95,admissionMs:16,queued:2}))}));
  const send={kind:'send',target:'PublishPreview',socket:3,invocation:'9',seq:1,stroke:'test',at:100};
  const ack={kind:'completion',socket:3,invocation:'9',ok:true,error:false,at:170,serverTiming:{admissionMs:25,admissionQueued:0}};
  const src={writer:true,cutoff:1650,wire:{records:[send,ack]},page:{editorTrace:{records:[]}}};
  const ink={observations:[src,{writer:false,gate:{outcome:'passed'}}]};
  let v=contentionResult(results,ink);assert.equal(v.status,'CONTENTION_NOT_REPRODUCED');assert.equal(v.writerAdmissionOver1500ms,false);
  results[1].rows[2].measuredAt=130;v=contentionResult(results,ink);assert.equal(v.status,'QUEUE_OBSERVED_WITH_WRITER');assert.equal(v.writerCalls[0].admissionMs,25);
  src.wire.records=[send,{kind:'close',socket:3,at:1650}];
  src.page.editorTrace.records=[{kind:'transportTerminal',lane:'publisher',target:'PublishPreview',invocation:9,at:1600,cause:'head-deadline',headAgeMs:1500,deadlineMs:1500,pending:4}];
  v=contentionResult(results,ink);assert.equal(v.writerCalls[0].admissionMs,null);assert.equal(v.writerHeadDeadlineObserved,true);assert.equal(v.writerAdmissionOver1500ms,null);
  results[0].ok=false;assert.equal(contentionResult(results,ink).status,'INCOMPLETE');
});
