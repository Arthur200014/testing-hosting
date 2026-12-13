// Standalone disposable setup ONLY: no browser, board, renewal, retry or load path.
// The job clock must include the first runner step, not just this process.
import {randomBytes,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createPair40Meter} from './scale06-pair40-preflight.mjs';
import {openOwnedRunner} from './scale06-pair40-owned.mjs';

const STEP=12250, JOB=1080000, RESERVE=90000;
const origin='http://127.0.0.1:18081';
const requireThat=(value,reason)=>{if(!value)throw Error(reason);};
const secret=()=>randomBytes(24).toString('hex');
const noLoad={launch:false,rotation:'NOT_RUN',draw:'NOT_RUN',loadProfile:'NOT_RUN'};

// The only production caller of this adapter is main() below. The offline
// harness has no network and its results always say SIMULATION.
export async function collectFirstForty({owner,now,sleep,send,jobStartedUtcMs,signal}){
  const marks={started:now()},instance=randomUUID(),rows=[],codes=[];
  const result={...noLoad,status:'BLOCKED',jobStartedUtcMs,marks,cleanup:'NOT_VERIFIED',
    timeSource:owner.live===true?'monotonic-on-runner':'simulated'};
  let stage='CLEARED_FOR_SETUP',meter;
  const roomSeed=Array.from({length:20},(_,i)=>{
    const tag=String(i).padStart(2,'0');
    return {slug:'tas-calendar-pair-'+tag,email:'calendar-pair-'+tag+'@example.invalid',password:secret()};
  });
  const healthy=(t=now(),left=0)=>{
    requireThat(!signal?.aborted&&Number.isSafeInteger(t)&&t>=0&&t+left<JOB-RESERVE,'TIME_BUDGET');
  };
  const request=async(i,path,body,token)=>{
    stage=path;
    const url=origin+'/api/v1/'+(path==='lesson-readback'?'teacher/lessons':path);
    const response=await meter.observe(i,path,()=>{
      healthy();
      return send(url,{
        method:body?'POST':'GET',redirect:'error',
        signal:AbortSignal.any([signal,AbortSignal.timeout(Math.min(20000,JOB-RESERVE-now()))]),
        headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
        body:body?JSON.stringify(body):undefined
      });
    });
    return response.json();
  };
  try{
    healthy(now(),39*STEP);
    stage='START_DISPOSABLE';
    await owner.start();
    marks.ready=now();
    stage='SEED_TWENTY';
    healthy(now(),39*STEP);
    rows.push(...await owner.bootstrap(roomSeed));
    marks.seeded=now();
    requireThat(rows.length===20&&new Set(rows.map(r=>r.teacher)).size===20&&
      rows.every((r,i)=>r.slug===roomSeed[i].slug&&r.email===roomSeed[i].email),'BOOTSTRAP_ROSTER');
    meter=createPair40Meter({instance,setupOnly:true,now,inspect:async i=>({
      ...rows[i],...await owner.inspect(),instance,phase:'ordinary-setup',endpoint:origin
    })});
    for(let n=0;n<40;n++){
      stage='PACE';
      const i=n%20,prior=meter.snapshot().trace;
      const due=Math.max(now(),n?prior[n-1].sent+STEP:0,n>=5?prior[n-5].ready+60001:0);
      healthy(due,(39-n)*STEP);
      while(now()<due)await sleep(Math.max(1,due-now()),signal);
      const {email,slug:workspace,password}=roomSeed[i];
      if(n<20){
        const login=await request(i,'teacher-sessions',{workspace,email,password});
        requireThat(login.teacherId===rows[i].teacher&&login.workspace===workspace&&
          typeof login.accessToken==='string'&&login.accessToken.length>0,'TEACHER_OWNER_MISMATCH');
        const pupil=await request(i,'teacher/students',{requestId:randomUUID(),
          programId:rows[i].program,studentName:'Synthetic pair '+i},login.accessToken);
        requireThat(typeof pupil.inviteCode==='string'&&pupil.inviteCode.length>0,'PUPIL_NOT_SEEDED');
        codes.push(pupil.inviteCode);
        const item=await request(i,'teacher/classes',{requestId:randomUUID(),
          studentMembershipId:pupil.membershipId,title:'Pair '+i,durationMinutes:60},login.accessToken);
        await request(i,'teacher/lessons',{requestId:randomUUID(),title:'Pair '+i,
          lessonAt:'2026-11-17T06:00:00Z',individualClassId:item.id,
          participants:[{membershipId:pupil.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]},login.accessToken);
        await request(i,'lesson-readback',null,login.accessToken);
        if(n===19)marks.pairsConfirmed=now();
      }else{
        const login=await request(i,'student-sessions',{workspace,code:codes[i]});
        requireThat(typeof login.accessToken==='string'&&login.accessToken.length>0,'PUPIL_NOT_ISSUED');
      }
    }
    marks.issued=now();
    result.minAtIssueMs=meter.snapshot().minJwtRemainingLowerMs;
    stage='VERIFY_LEDGER';
    await owner.inspect();
    for(const line of await owner.ledger())meter.serverLine(line);
    const receipt=result.receipt=meter.snapshot();
    marks.checked=receipt.at;
    healthy();
    requireThat(receipt.confirmedPairs===20&&receipt.uniqueSessions===40&&receipt.attempts===40&&
      receipt.observedServer===40&&receipt.matched===40&&receipt.sixRequestMinGapLowerMs>60000&&
      receipt.minJwtRemainingLowerMs>0,'INCOMPLETE_OR_STALE_SETUP');
    stage='COMPLETE';
  }catch(error){
    result.failedAt=stage;
    // Do not surface arbitrary exception messages, response bodies, logs or IDs.
    const code=meter?.snapshot().missing[0];
    const fixed=['TIME_BUDGET','BOOTSTRAP_ROSTER','TEACHER_OWNER_MISMATCH','PUPIL_NOT_SEEDED',
      'PUPIL_NOT_ISSUED','INCOMPLETE_OR_STALE_SETUP'];
    result.reason=fixed.includes(error?.message)?error.message:
      code&&code===error?.message?code:'SETUP_FAILED';
  }finally{
    marks.cleanupStarted=now();
    try{if(await owner.cleanup()===true)result.cleanup='VERIFIED_EMPTY';}catch{}
    marks.finished=now();
  }
  if(stage==='COMPLETE'&&result.cleanup==='VERIFIED_EMPTY'&&!signal?.aborted&&marks.finished<JOB){
    result.status=owner.live===true?'SETUP_ONLY':'SIMULATION';
  }else if(!result.reason)result.reason=result.cleanup!=='VERIFIED_EMPTY'?'CLEANUP_UNVERIFIED':'TIME_BUDGET';
  return result;
}

async function main(){
  const controller=new AbortController(),cancel=()=>controller.abort();
  process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
  const started=Number(process.env.TAS_PAIR40_JOB_STARTED_MS);
  const offset=Date.now()-started,zero=performance.now();
  const now=()=>offset+Math.floor(performance.now()-zero);
  let result={...noLoad,status:'BLOCKED',reason:'RUNNER_GUARD'};
  try{
    const owner=await openOwnedRunner({now,deadline:JOB-RESERVE,signal:controller.signal});
    result=await collectFirstForty({owner,now,jobStartedUtcMs:started,signal:controller.signal,
      send:fetch,sleep:(ms,signal)=>delay(ms,undefined,{signal})});
  }catch{}
  console.log('SCALE06 PAIR40 '+JSON.stringify(result));
  if(result.status!=='SETUP_ONLY')process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
