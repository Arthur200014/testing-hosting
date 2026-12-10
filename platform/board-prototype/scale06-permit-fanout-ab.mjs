// Diagnostic A/B: same 32 authorized synthetic student/board scopes, only
// independent HTTP issuance fanout differs. No transport or scene operations.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {createScale06PermitFlight,PERMIT_HEADROOM_MS} from './scale06-session.mjs';
import {openSignalRScaleMetricsReader} from './postgres.mjs';

assert.equal(process.env.TAS_R207_PERMIT_AB_ONLY,'1');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');
assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
assert.equal(process.env.TAS_REAL_API,'http://127.0.0.1:18081');
assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
assert.equal(process.env.TAS_BOARD_PERMIT_LIFETIME_SECONDS,'120');
assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY&&!process.env.TAS_BOARD_SIGNING_KEY);
const api=process.env.TAS_REAL_API+'/api/v1/',password=process.env.TAS_REAL_TEST_PASSWORD;
const result={status:'INCOMPLETE',variable:'independent HTTP permit fanout only',students:32,teachers:2,boards:8,order:['A','B','B','A'],rounds:[],requests:[],transportConnections:0,sceneWrites:0};
let round=null,inflight=0,metrics;
const safeId=value=>/^[0-9a-f]{32}$/.test(value??'')?value:null;
async function call(path,token,body,expected=200,signal,scopeIndex){
  const tracked=scopeIndex!==undefined;
  const started=performance.now();let record;
  if(tracked){assert.ok(round);record={arm:round.arm,round:round.index,scope:scopeIndex,status:null,requestId:null,traceId:null,elapsedMs:null};result.requests.push(record);inflight++;round.peakInflight=Math.max(round.peakInflight,inflight);}
  try{
    const res=await fetch(api+path,{method:body===undefined?'GET':'POST',
      headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
    if(record){record.status=res.status;record.requestId=safeId(res.headers.get('x-request-id'));record.traceId=safeId(res.headers.get('x-tas-trace-id'));}
    if(res.status!==expected){await res.body?.cancel();throw Error('Unexpected HTTP status '+res.status+' expected '+expected);}
    if(record)assert.ok(record.requestId,'Missing server request ID');
    return await res.json();
  }catch(e){if(record)record.failure=e?.name==='TimeoutError'?'timeout':e?.name==='AbortError'?'cancelled':record.status===null?'transport':'response-or-invariant';throw e;}
  finally{if(record){record.elapsedMs=performance.now()-started;inflight--;console.log('PERMIT_AB_CLIENT '+JSON.stringify(record));}}
}
function identity(token){const c=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));return {token,subject:c.sub,expiresAt:c.exp*1000};}
async function createScopes(side,offset){
  const workspace='tas-calendar-'+side;
  const teacher=(await call('teacher-sessions',null,{workspace,email:'calendar-'+side+'@example.invalid',password})).accessToken;
  const [program]=await call('teacher/programs',teacher);
  const scopes=[];
  for(let room=0;room<4;room++){
    const pupils=[];
    for(let i=0;i<4;i++){
      const s=await call('teacher/students',teacher,{requestId:randomUUID(),programId:program.id,studentName:'Synthetic permit A/B '+side+' '+room+' '+i},201);
      const auth=identity((await call('student-sessions',null,{workspace,code:s.inviteCode})).accessToken);
      pupils.push({membershipId:s.membershipId,auth});
    }
    const group=await call('teacher/groups',teacher,{requestId:randomUUID(),title:'Permit A/B '+side+' '+room,memberIds:pupils.map(p=>p.membershipId),durationMinutes:60},201);
    const lesson=await call('teacher/lessons',teacher,{requestId:randomUUID(),title:'Permit A/B '+side+' '+room,lessonAt:new Date(Date.UTC(2026,10,17,6+2*room)).toISOString(),groupClassId:group.id,participants:pupils.map(p=>({membershipId:p.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201);
    const id=lesson.id??lesson.lessonId;assert.match(id,/^[0-9a-f-]{36}$/i);
    const expected=await call('teacher/board-prototype/lessons/'+id+'/permit',teacher,{});
    for(const pupil of pupils){
      const index=offset+scopes.length;
      let issued=0;
      const flight=createScale06PermitFlight({
        acquireIdentity:async()=>pupil.auth,
        issuePermit:async(auth,signal)=>{
          issued++;
          const p=await call('student/board-prototype/lessons/'+id+'/permit',auth.token,{},200,signal,index);
          assert.ok(p.workspace===expected.workspace&&p.board===expected.board&&p.role==='editor'&&p.keyVersion===1,'Invalid original scope/role');
          assert.ok(Buffer.from(p.sceneKey,'base64').length===32&&p.expiresAt*1000<=auth.expiresAt&&p.expiresAt*1000<=Date.now()+120000,'Invalid original key/TTL');
          return p;
        }
      });
      scopes.push({flight,index,subject:pupil.auth.subject,board:expected.workspace+'/'+expected.board,get issued(){return issued;}});
    }
  }
  return scopes;
}
try{
  const north=await createScopes('north',0),south=await createScopes('south',16);
  // Interleave workspaces/rooms in each batch, keeping exact order in every round.
  const scopes=north.flatMap((s,i)=>[s,south[i]]);
  assert.equal(scopes.length,32);assert.equal(new Set(scopes.map(s=>s.subject)).size,32);assert.equal(new Set(scopes.map(s=>s.board)).size,8);
  metrics=await openSignalRScaleMetricsReader(process.env.BOARD_TEST_DATABASE_URL);
  for(const [index,arm] of result.order.entries()){
    const width=arm==='A'?8:32;
    round={index,arm,width,peakInflight:0,completed:0,failed:0,dbBefore:await metrics.sample(),dbAfter:null};
    result.rounds.push(round);const started=performance.now();
    // Two waves per arm in ABBA order. No new issuance after a failed batch.
    for(let from=0;from<scopes.length;from+=width){
      const batch=scopes.slice(from,from+width);
      const outcomes=await Promise.allSettled(batch.map(async s=>{
        const values=await Promise.allSettled(Array.from({length:4},()=>s.flight.renew(PERMIT_HEADROOM_MS)));
        if(values.some(v=>v.status!=='fulfilled'))throw Error('Permit flight failed');
        assert.ok(values.every(v=>v.value===values[0].value),'Shared flight did not coalesce');
        assert.equal(s.issued,index+1,'Unexpected extra issuance');
      }));
      round.completed+=outcomes.filter(x=>x.status==='fulfilled').length;
      round.failed+=outcomes.filter(x=>x.status==='rejected').length;
      if(round.failed)break;
    }
    round.elapsedMs=performance.now()-started;round.dbAfter=await metrics.sample();
    assert.equal(inflight,0);
    if(round.failed){result.status='OBSERVED_FAILURE';break;}
    assert.equal(round.completed,32);assert.equal(round.peakInflight,width);
  }
  if(result.status!=='OBSERVED_FAILURE'){
    assert.equal(result.requests.length,128);assert.equal(result.rounds.length,4);
    result.status='PASS_AB_NO_FAILURE';
  }
}catch(e){
  result.status='INCOMPLETE';result.failure={type:e?.name??'Error'};
  console.log('PERMIT_AB_INCOMPLETE '+JSON.stringify(result.failure));
}finally{
  await metrics?.close();
  await mkdir('test-results',{recursive:true});
  await writeFile('test-results/r207-permit-fanout-ab.json',JSON.stringify(result,null,2));
  console.log('PERMIT_AB_RESULT '+JSON.stringify({...result,requests:undefined}));
}
assert.notEqual(result.status,'INCOMPLETE','A/B did not complete diagnostic collection');
assert.notEqual(result.status,'OBSERVED_FAILURE','A/B observed a real failed permit flight; inspect request evidence');
