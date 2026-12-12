import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {prepareOrdinarySplit40} from './scale07-split40-ordinary-setup.mjs';

for(const size of [40,100])test(`ordinary Split${size} uses scoped normal routes and actual returned lesson IDs`,async()=>{
  const endpoint='http://127.0.0.1:18081',instance=randomUUID(),sides=['north','south'];
  const teachers=Object.fromEntries(sides.map(s=>[s,{workspace:randomUUID(),program:randomUUID(),slug:'tas-calendar-'+s,
    email:'calendar-'+s+'@example.invalid',password:randomBytes(24).toString('hex')}]));
  const input={endpoint,instance,teachers},env=side=>({...teachers[side],password:undefined,instance,endpoint,environment:'IntegrationTests',
    phase:'ordinary-setup',ownedListener:true,routingDisabled:true,routedApisStopped:true});
  const actors=new Map(),tokens=new Map(),pending=new Map(),actual=[],calls=[],seen=[],waits=[],secrets=[];
  const authorize=(side,role,subject,membership)=>{
    const payload={role,sub:subject,membership_id:membership,workspace_id:teachers[side].workspace,exp:Math.floor(Date.now()/1000)+600};
    const token='stub.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.stub';
    tokens.set(token,{role,side});secrets.push(token);return token;
  };
  const expected=sides.flatMap(side=>['teacher-sessions','teacher/programs',...Array.from({length:size===40?19:side==='north'?51:47},()=>['teacher/students','student-sessions']).flat(),
    ...Array.from({length:size===40?5:side==='north'?13:12},()=>['teacher/groups','teacher/lessons']).flat()].map(path=>side+':'+path));
  const options={inspect:async side=>env(side),wait:async ms=>waits.push(ms),transport:async(url,opts)=>{
    const path=url.slice((endpoint+'/api/v1/').length);
    assert.equal(url,endpoint+'/api/v1/'+path);assert.equal(opts.redirect,'error');
    const body=opts.body?JSON.parse(opts.body):null;let side;
    if(path.endsWith('-sessions')){
      assert.equal(opts.headers.Authorization,undefined);side=sides.find(s=>teachers[s].slug===body.workspace);
    }else{
      const t=tokens.get(opts.headers.Authorization?.slice(7));assert.equal(t?.role,'teacher');side=t.side;
    }
    const p=teachers[side];assert.ok(p);calls.push(side+':'+path);
    assert.equal(calls.at(-1),expected[calls.length-1]);
    assert.equal(opts.method,path==='teacher/programs'?'GET':'POST');
    const answer=(status,data)=>({status,json:async()=>data});
    switch(path){
      case 'teacher-sessions':{
        assert.deepEqual(body,{workspace:p.slug,email:p.email,password:p.password});
        const who=randomUUID();return answer(200,{accessToken:authorize(side,'teacher',who,randomUUID()),tokenType:'Bearer',workspaceRole:'owner',
          teacherId:who,workspace:p.slug,workspaceId:p.workspace,restrictedPilot:false});
      }
      case 'teacher/programs':return answer(200,[{id:p.program,code:'TEST-MATH',displayName:'Synthetic fixture'}]);
      case 'teacher/students':{
        assert.equal(body.programId,p.program);assert.ok(body.studentName.startsWith('Split'+size+' synthetic '+side+' '));
        const s={membershipId:randomUUID(),studentId:randomUUID(),studentName:body.studentName,programId:p.program,
          inviteCode:randomBytes(16).toString('hex').toUpperCase()};
        actors.set(s.inviteCode,{side,s});secrets.push(s.inviteCode);return answer(201,s);
      }
      case 'student-sessions':{
        const {side:owner,s}=actors.get(body.code);assert.equal(side,owner);
        return answer(200,{accessToken:authorize(side,'student',s.studentId,s.membershipId),tokenType:'Bearer',
          student:{id:s.studentId,workspaceId:p.workspace,programId:'TEST-MATH'}});
      }
      case 'teacher/groups':{
        const available=[...actors.values()].filter(x=>x.side===side).map(x=>x.s.membershipId);
        assert.equal(body.memberIds.length,pending.has(side)?4:3);assert.ok(body.memberIds.every(id=>available.includes(id)&&!seen.includes(id)));
        seen.push(...body.memberIds);
        const id=randomUUID();pending.set(side,{id,memberIds:body.memberIds,title:body.title});
        return answer(201,{id,title:body.title,members:body.memberIds.map(membershipId=>({membershipId,isApproved:true})).reverse()});
      }
      case 'teacher/lessons':{
        const g=pending.get(side);assert.equal(body.groupClassId,g.id);assert.equal(body.title,g.title);
        assert.deepEqual(body.participants,g.memberIds.map(membershipId=>({membershipId,durationMinutes:60,attendanceStatus:'Unknown'})));
        // Each backend-chosen UUID is deliberately unrelated to client requestId.
        const lessonId=randomUUID();actual.push({index:actual.length,workspace:p.workspace,group:g.id,lesson:lessonId});
        return answer(201,{lessonId,legacyLessonId:'api:'+body.requestId.replaceAll('-',''),participantCount:g.memberIds.length});
      }
      default:assert.fail('unexpected route');
    }
  }};
  await assert.rejects(prepareOrdinarySplit40({...input,endpoint:'http://127.0.0.1:18082'},options,size),/SETUP_BINDING/);
  for(const field of ['environment','email']){
    await assert.rejects(prepareOrdinarySplit40(input,{...options,inspect:async side=>({...env(side),[field]:'wrong'})},size),/SETUP_INSPECTION/);
  }
  assert.equal(calls.length,0);
  const out=await prepareOrdinarySplit40(input,options,size);
  assert.deepEqual(calls,expected);assert.equal(calls.length,size===40?100:250);assert.equal(seen.length,size-2);
  assert.deepEqual(waits,size===40?Array(7).fill(60100):Array(97).fill(800));assert.deepEqual(out.lessons,actual);
  assert.deepEqual(out.roster.map(x=>x.board),actual.map(x=>'lesson-'+x.lesson.replaceAll('-','')));
  const json=JSON.stringify(out);
  assert.ok([...secrets,...Object.values(teachers).map(t=>t.password)].every(s=>!json.includes(s)));
  assert.equal(out.privateStudentLogin(0),undefined);assert.equal(actors.get(out.privateStudentLogin(size-1).code).side,'south');
  assert.equal(out.runtimeAdmission,'BLOCKED');assert.equal(out.profile,'NOT_RUN');
});
