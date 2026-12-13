// Standalone live 20 x (owner + one enrolled learner). Only a separate
// reviewed, disposable runner may call main. A model never returns live status.
import {randomBytes,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createPair40Meter} from './scale06-pair40-preflight.mjs';
import {createFortyWindow,fortyDrawBudget} from './scale06-forty-window.mjs';
import {openLivePairRunner} from './scale06-pair40-owned.mjs';
import {pairClients} from './scale06-pair40-clients.mjs';
import {createPairSite} from './scale06-pair40-site.mjs';

const origin='http://127.0.0.1:18081',STOP=930000;
const need=(v,code)=>{if(!v)throw Error(code);};
const compact=s=>s.replaceAll('-','');
const pause=(ms,signal)=>delay(ms,undefined,{signal});
const absolute=Date.now;
const native=Symbol('private live invocation');
const known=new Set(['OWNERS','START_TOO_LATE','TEACHER','LEARNER','BINDING','SESSION','SUBJECT','STALE',
  'RECEIPTS','SERVER_TIMES','LEDGER','TRACE_CHANGED','EARLY_OR_EXTRA','LATE_DISPATCH','JOB_BUDGET',
  'NO_BOUNDED_HANDOFF','ORDINARY_RATE_LIMIT','UNEXPECTED_SERVER_LOGIN','HOST_INSPECTION_FAILED',
  'LEDGER_ENCODING','LEDGER_BOUND','LEDGER_TRUNCATED','LEDGER_COMMAND','LEDGER_STREAM','LEDGER_STDERR',
  'HOST_NO_LISTENER','HOST_STILL_CONNECTED','HOST_WRITER_FENCE','UNVERIFIED_OWNERSHIP',
  'JOIN_BARRIER','HANDOFF_FAILED','DEADLINE','DRAW_BARRIER','RECOVERY_BARRIER','DRAIN','DB_READBACK',
  'PAIR_INK_TIMEOUT','PAIR_CLIENT','PAIR_ABSENCE','PAIR_PERMIT','PAIR_OFFLINE','PAIR_BROWSER_ACK',
  'PAIR_ACK','PAIR_OLD_SOCKET','PAIR_REJOIN_HASH','PAIR_CONVERGENCE','PAIR_DRAIN','PAIR_MIX']);

export function checkPairJournal(rows,rooms,heads,rounds){
  need(rows?.length===20&&heads?.length===20&&rooms.length===20,'DB_READBACK');
  for(const [i,r] of rooms.entries()){
    const n=heads[i];
    const expected=1+(i<4?rounds:i%2?Math.ceil(rounds/2):Math.floor(rounds/2));
    const writers=[r.teacher,r.students[0].subject].map(compact).sort().join(',');
    need(Number.isSafeInteger(n)&&n===expected&&n>=3&&rows.some(row=>row.length===7&&row[0]===compact(r.workspace)&&
      row[1]==='lesson-'+compact(r.lesson)&&row.slice(2).join('/')===[n,n,writers,1,n].join('/')),'DB_READBACK');
  }
}

// No login from a permit callback, no persistence, no alternative token store.
// Server and client receipts are checked again after the last operation.
export async function enrollPairs({owner,now,send,sleep,signal,wall=absolute,seeded=()=>{}}){
  const instance=randomUUID(),credentials=[],actors=[],rooms=[];
  const seeds=Array.from({length:20},(_,i)=>{
    const tag=String(i).padStart(2,'0');
    return {slug:'tas-calendar-pair-'+tag,email:'calendar-pair-'+tag+'@example.invalid',
      password:randomBytes(24).toString('hex')};
  });
  const rows=await owner.bootstrap(seeds);
  need(rows.length===20&&new Set(rows.map(r=>r.ownerMember)).size===20&&
    rows.every((r,i)=>r.slug===seeds[i].slug&&r.email===seeds[i].email&&typeof r.ownerMember==='string'),'OWNERS');
  seeded();
  const meter=createPair40Meter({instance,now,inspect:async i=>({
    ...rows[i],...await owner.inspect(),instance,phase:'ordinary-setup',endpoint:origin
  })});
  // A lower bound only, not a forecast of the 40 receipts. Recheck after
  // inspection immediately before the actual send, then use measured clocks.
  const possible=(at,slot)=>fortyDrawBudget(at+(39-slot)*12250)>0;
  const http=async(i,path,data,token,issue)=>{
    let late=false;
    const url=origin+'/api/v1/'+(path==='lesson-readback'?'teacher/lessons':path);
    const response=await meter.observe(i,path,()=>{
      signal.throwIfAborted();issue?.signal.throwIfAborted();
      if(issue)need(now()<=issue.latestSend,'LATE_DISPATCH');
      else if(path.endsWith('-sessions')){
        late=!possible(now(),i+(path==='student-sessions'?20:0));
        need(!late,'START_TOO_LATE');
      }
      return send(url,{
        method:data?'POST':'GET',redirect:'error',
        signal:AbortSignal.any([signal,AbortSignal.timeout(20000),...(issue?[issue.signal]:[])]),
        headers:{Connection:'close',...(data?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
        body:data?JSON.stringify(data):undefined
      });
    }).catch(e=>{if(late)throw Error('START_TOO_LATE');throw e;});
    return response.json();
  };
  async function login(slot,issue){
    const i=slot%20,row=rows[i],teacher=slot<20;
    const role=teacher?'teacher':'student',subject=teacher?row.teacher:rooms[i].students[0].subject;
    const member=teacher?row.ownerMember:rooms[i].students[0].member;
    const v=await http(i,role+'-sessions',credentials[slot],null,issue);
    const trace=meter.snapshot().trace.at(-1),value=v.accessToken;
    need(trace.slot===slot&&trace.role===role&&v.tokenType==='Bearer'&&typeof value==='string'&&
      value.split('.').length===3&&value!==actors[slot]?.token,'SESSION');
    const c=JSON.parse(Buffer.from(value.split('.')[1],'base64url'));
    need(c.role===role&&c.sub===subject&&c.workspace_id===row.workspace&&c.membership_id===member&&
      (!teacher||(c.workspace_role==='owner'&&v.workspace===row.slug)),'SUBJECT');
    need(Number.isSafeInteger(c.exp)&&c.exp===Math.floor(Date.parse(v.expiresAt)/1000)&&
      c.exp*1000>wall()+80000&&c.exp*1000<=wall()+600000,'STALE');
    if(issue)issue.guard.accept({...trace,subject,workspace:row.workspace});
    actors[slot]={token:value,subject,expiresAt:c.exp*1000,until:trace.jwtUntilLower};
    return value;
  }
  for(let n=0;n<40;n++){
    const i=n%20,prior=meter.snapshot().trace;
    const due=Math.max(now(),n?prior.at(-1).sent+12250:0,n>=5?prior.at(-5).ready+60001:0);
    need(possible(due,n),'START_TOO_LATE');
    while(now()<due)await sleep(Math.max(1,due-now()),signal);
    if(n>=20){await login(n);continue;}
    const {email,slug:workspace,password}=seeds[i];
    credentials[i]={email,workspace,password};
    const token=await login(i);
    const pupil=await http(i,'teacher/students',{requestId:randomUUID(),
      programId:rows[i].program,studentName:'Synthetic pair '+i},token);
    need(typeof pupil.inviteCode==='string'&&pupil.inviteCode.length>0,'LEARNER');
    credentials[i+20]={workspace,code:pupil.inviteCode};
    const item=await http(i,'teacher/classes',{requestId:randomUUID(),studentMembershipId:pupil.membershipId,
      title:'Pair '+i,durationMinutes:60},token);
    const lesson=await http(i,'teacher/lessons',{requestId:randomUUID(),title:'Pair '+i,
      lessonAt:'2026-11-17T06:00:00Z',individualClassId:item.id,
      participants:[{membershipId:pupil.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]},token);
    const [saved]=await http(i,'lesson-readback',null,token);
    const [member]=saved.participants;
    need(saved.id===lesson.lessonId&&member.studentId===pupil.studentId&&member.programId===rows[i].program&&
      member.membershipId===pupil.membershipId&&saved.individualClassId===item.id&&saved.groupClassId===null,'BINDING');
    rooms.push({teacherSlot:i,workspace:rows[i].workspace,teacher:rows[i].teacher,lesson:saved.id,
      individualClassId:item.id,groupClassId:null,students:[{slot:i+20,subject:member.studentId,member:member.membershipId}]});
  }
  let prefix=[];
  async function verify(step=()=>{}){
    step('ledger-inspect');
    await owner.inspect();
    step('ledger-read');
    const lines=(await owner.ledger()).filter(l=>l.includes('TAS HTTP ')&&l.includes('-sessions'));
    step('ledger-match');
    need(prefix.every((l,i)=>lines[i]===l),'TRACE_CHANGED');
    for(const l of lines.slice(prefix.length)){
      need(Number.isFinite(Date.parse(l.split(' ',1)[0]))&&/ \d+([.,]\d+)?ms completed\s*$/.test(l),'SERVER_TIMES');
      meter.serverLine(l);
    }
    prefix=lines;
    const s=meter.snapshot();
    need(s.confirmedPairs===20&&s.uniqueSessions===40&&s.observedServer===s.attempts&&
      s.matched===s.attempts&&s.sixRequestMinGapLowerMs>60000&&s.minJwtRemainingLowerMs>0,'LEDGER');
    return s;
  }
  const receipt=await verify();
  need(receipt.matched===40,'RECEIPTS');
  function tokenFor(slot,min){
    signal.throwIfAborted();
    const a=actors[slot];
    need(a&&a.until>now()+min&&a.expiresAt>wall()+min,'STALE');
    return a;
  }
  return {rooms,trace:receipt.trace,tokenFor,verify,login};
}

export {serve as serveForty};
async function serve({guard,roster,now,sleep,clients,report}){
  const stop=new AbortController(),signal=AbortSignal.any([guard.signal,stop.signal]);
  let pending=null,failed=null;
  const issuer=(async()=>{
    while(!signal.aborted){
      const slot=guard.nextIssue();
      if(!slot)return;
      while(now()<slot.notBefore)await sleep(Math.max(1,slot.notBefore-now()),signal);
      if(signal.aborted)return;
      const issued=guard.dispatch();
      need(issued.slot===slot.slot&&issued.role===slot.role,'BINDING');
      pending=roster.login(issued.slot,{guard,signal,latestSend:slot.latestSend});
      await pending;pending=null;
    }
  })().catch(e=>{if(!stop.signal.aborted){failed=e;guard.fail();}});
  try{
    report.stage='join';
    const connected=await clients.connect();
    const start=report.marks.draw=guard.startDrawing(connected);
    report.stage='draw';
    let rounds=0,proof,when;
    do{
      if(rounds)await sleep(Math.max(0,when+10000-now()),signal);
      when=guard.beginRound(rounds+1);signal.throwIfAborted();
      proof=await clients.round(++rounds);
      report.rounds=rounds;
      need(proof?.mixed&&proof.visibleBeforeRelease,'PAIR_MIX');
    }while(when-start<180000||rounds<8);
    report.marks.recovery=guard.startRecovery({...proof,rounds});
    report.stage='recovery';
    const recovered=await clients.recover();
    if(pending)await pending;
    report.marks.exit=guard.startExit(recovered);stop.abort();
    report.stage='drain';
    return await clients.drain();
  }finally{stop.abort();await issuer;if(failed)throw failed;}
}

export async function runPairs({owner,site,now,controller,send=fetch,sleep=pause,wall=absolute,makeClients=pairClients},mode){
  const marks={started:now()},signal=controller.signal;
  const result={status:'BLOCKED',stage:'bootstrap',marks,cleanup:'UNVERIFIED'};
  let guard,clients,ready,siteFailed=false,closed=false,ok=false;
  try{
    await owner.start();marks.api=now();
    // Build after boot in parallel with ordinary paced enrollment. Never reuse
    // the historical timestamps as admission and never connect an editor early.
    const roster=await enrollPairs({owner,now,signal,send,sleep,wall,seeded:()=>{
      marks.seeded=now();
      ready=site.prepare(signal).catch(()=>{siteFailed=true;controller.abort();return null;});
    }});
    marks.enrolled=now();
    const browser=await ready;need(browser,'PAIR_CLIENT');
    result.stage='window';
    guard=createFortyWindow({profile:'pairs',trace:roster.trace,rooms:roster.rooms,now,signal});
    guard.signal.addEventListener('abort',()=>controller.abort(),{once:true});
    marks.admitted=guard.admittedAt;result.drawBudgetMs=guard.drawBudgetMs;
    result.stage='journal';
    await owner.journal(site.bind);guard.signal.throwIfAborted();
    clients=makeClients({rooms:roster.rooms,browser,now,signal:guard.signal,tokenFor:roster.tokenFor});
    const drained=await serve({guard,roster,now,sleep,clients,report:result});
    await site.close();closed=true;
    result.stage='host-drain';
    const step=name=>{result.hostStep=name;};
    step('inspect');
    const rows=await owner.drain(step,probe=>{result.tcp=probe;});
    step('journal-match');
    checkPairJournal(rows,roster.rooms,drained.heads,result.rounds);
    const s=await roster.verify(step);
    step('guard-close');
    const receipt=guard.closed({...drained,serverMatched:s.matched});
    step('receipt');
    need(s.attempts===40+receipt.renewals&&s.minReplacementSlackMs>0,'LEDGER');
    result.ordinary={matched:s.matched,renewals:receipt.renewals,minGapMs:s.sixRequestMinGapLowerMs,
      minHandoffSlackMs:s.minReplacementSlackMs,minRemainingMs:s.minJwtRemainingLowerMs};
    marks.drained=now();step('verified');ok=true;
  }catch(e){
    const fault=guard?.signal.reason?.message;
    // Never log a subprocess message, SQL, response, stderr or a raw error code.
    const host=result.stage==='host-drain';
    result.reason=siteFailed?'PAIR_SITE':known.has(e?.message)?e.message:known.has(fault)?fault:
      host&&e?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER'?'HOST_BUFFER':
      host&&Number.isInteger(e?.code)?'HOST_COMMAND':'FAIL_CLOSED';
    guard?.fail();controller.abort();
  }finally{
    marks.cleanup=now();
    try{if(clients)result.metrics=clients.metrics();}catch{ok=false;}
    try{await ready;if(!closed)await site.close();closed=true;}catch{closed=false;}
    try{if(await owner.cleanup()&&closed)result.cleanup='VERIFIED_EMPTY';}catch{}
    marks.finished=now();
  }
  if(ok&&!signal.aborted&&result.cleanup==='VERIFIED_EMPTY'&&marks.drained<STOP&&marks.finished<STOP+75000){
    result.status=mode===native?'PAIR40_PROFILE_AWAITING_OUTER_CLEANUP':'SIMULATION';
  }
  return result;
}

async function main(){
  const controller=new AbortController(),abort=()=>controller.abort();
  process.once('SIGINT',abort);process.once('SIGTERM',abort);
  const initial=Date.now()-Number(process.env.TAS_PAIR40_JOB_STARTED_MS),zero=performance.now();
  const now=()=>initial+Math.floor(performance.now()-zero);
  const timer=setTimeout(abort,Math.max(1,STOP-now()));
  // Independent of graceful close. The job still has 75 s for its external
  // owned-resource sweep; a killed child can never produce a success record.
  const kill=setTimeout(()=>process.exit(1),Math.max(1,STOP+75000-now()));
  kill.unref();
  try{
    const owner=await openLivePairRunner({now,deadline:STOP,signal:controller.signal});
    const result=await runPairs({owner,site:createPairSite(),now,controller},native);
    console.log('SCALE06 PAIR40 '+JSON.stringify(result));
    if(result.status!=='PAIR40_PROFILE_AWAITING_OUTER_CLEANUP')process.exitCode=1;
  }catch{console.log('SCALE06 PAIR40 BLOCKED RUNNER_BINDING');process.exitCode=1;}
  finally{clearTimeout(timer);}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
