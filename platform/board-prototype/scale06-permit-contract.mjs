// Short, isolated HTTP-only verification of the actual scoped permit flight.
// No sockets, drawing, stored scene operations, or production endpoints.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createScale06PermitFlight,settleAll,PERMIT_HEADROOM_MS} from './scale06-session.mjs';

assert.equal(process.env.TAS_R207_PERMIT_CONTRACT_ONLY,'1');
assert.equal(process.env.TAS_REAL_API,'http://127.0.0.1:18081');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
assert.ok(process.env.TAS_REAL_COMPOSE_PROJECT?.startsWith('tas-calendar-browser-'));
assert.ok(process.env.TAS_REAL_TEST_PASSWORD?.length);
assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY&&!process.env.TAS_BOARD_SIGNING_KEY);
const api=process.env.TAS_REAL_API+'/api/v1/';
let issueCount=0,logicalCount=0;
async function request(path,token,body,expected=200,signal){
  const res=await fetch(api+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)
  });
  const permitRequest=/^student\/board-prototype\/lessons\/[0-9a-f-]{36}\/permit$/i.test(path);
  const requestId=res.headers.get('x-request-id');
  const traceId=res.headers.get('x-tas-trace-id');
  const safeId=value=>/^[0-9a-f]{32}$/.test(value??'')?value:null;
  if(permitRequest){
    console.log('PERMIT_HTTP_CLIENT '+JSON.stringify({requestId:safeId(requestId),traceId:safeId(traceId),status:res.status}));
    // Normal success must carry the server-generated completion ID; no
    // fabricated response, retry, or extra permit request.
    if(res.status===expected)assert.ok(safeId(requestId),'Missing server HTTP correlation ID');
  }
  if(res.status!==expected){
    const value=res.headers.get('x-tas-trace-id');
    const trace=typeof value==='string'&&/^[0-9a-f]{32}$/.test(value)?value:'unavailable';
    await res.body?.cancel();
    throw Error('Permit contract HTTP status '+res.status+' (expected '+expected+'), traceId='+trace);
  }
  return res.json();
}
function identity(value){
  const claims=JSON.parse(Buffer.from(value.split('.')[1],'base64url'));
  return {token:value,subject:claims.sub,expiresAt:claims.exp*1000};
}
async function createScopes(side){
  const workspace='tas-calendar-'+side;
  const teacher=(await request('teacher-sessions',null,{workspace,email:'calendar-'+side+'@example.invalid',password:process.env.TAS_REAL_TEST_PASSWORD})).accessToken;
  const [program]=await request('teacher/programs',teacher);
  const pupils=[];
  for(let i=0;i<2;i++){
    const student=await request('teacher/students',teacher,{requestId:randomUUID(),programId:program.id,studentName:'Synthetic permit contract '+side+' '+i},201);
    const auth=identity((await request('student-sessions',null,{workspace,code:student.inviteCode})).accessToken);
    pupils.push({membershipId:student.membershipId,auth});
  }
  const group=await request('teacher/groups',teacher,{requestId:randomUUID(),title:'Permit contract '+side,memberIds:pupils.map(p=>p.membershipId),durationMinutes:60},201);
  const scopes=[];
  for(let j=0;j<2;j++){
    const lesson=await request('teacher/lessons',teacher,{requestId:randomUUID(),title:'Permit contract '+side+' '+j,lessonAt:new Date(Date.UTC(2026,10,17,6+2*j)).toISOString(),groupClassId:group.id,participants:pupils.map(p=>({membershipId:p.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201);
    const id=lesson.id??lesson.lessonId;
    assert.ok(typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id));
    const expected=await request('teacher/board-prototype/lessons/'+id+'/permit',teacher,{});
    for(const pupil of pupils){
      let issued=0;
      const flight=createScale06PermitFlight({
        acquireIdentity:async()=>pupil.auth,
        issuePermit:async(auth,signal)=>{
          issueCount++;issued++;
          const permit=await request('student/board-prototype/lessons/'+id+'/permit',auth.token,{},200,signal);
          assert.ok(permit.workspace===expected.workspace&&permit.board===expected.board,'Incorrect permit scope');
          assert.ok(permit.role==='editor'&&permit.keyVersion===1&&Buffer.from(permit.sceneKey,'base64').length===32,'Incorrect permit role or key');
          assert.ok(permit.expiresAt*1000<=auth.expiresAt&&permit.expiresAt*1000<=Date.now()+120000,'Permit exceeds original TTL');
          return permit;
        }
      });
      scopes.push({flight,get issued(){return issued;},subject:pupil.auth.subject,board:expected.workspace+'/'+expected.board});
    }
  }
  return scopes;
}
const scopes=[...await createScopes('north'),...await createScopes('south')];
assert.equal(scopes.length,8);
assert.equal(new Set(scopes.map(x=>x.subject)).size,4);
assert.equal(new Set(scopes.map(x=>x.board)).size,4);
const prior=new Map();
for(let wave=0;wave<2;wave++){
  await settleAll(scopes.map(async scope=>{
    logicalCount+=4;
    const values=await settleAll(Array.from({length:4},()=>scope.flight.renew(PERMIT_HEADROOM_MS)));
    assert.ok(values.every(x=>x===values[0]),'Concurrent callers did not share one issuance');
    assert.equal(scope.issued,wave+1);
    if(wave)assert.ok(prior.get(scope)!==values[0].token,'Completed flight incorrectly cached permit');
    prior.set(scope,values[0].token);
  }));
}
assert.equal(issueCount,16);assert.equal(logicalCount,64);
console.log(JSON.stringify({status:'PASS_PERMIT_CONTRACT',workspaces:2,students:4,boards:4,scopes:8,waves:2,logicalRequests:logicalCount,actualStudentPermitRequests:issueCount,transportConnections:0,sceneWrites:0}));
