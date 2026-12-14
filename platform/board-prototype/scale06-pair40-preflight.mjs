// Pair40 PREPARATION only. No launcher, credentials, network client or load switch.
// The owning loopback fixture wraps its existing HTTP calls once and feeds its
// independent RequestTelemetry (3001) lines. No additional sign-ins or retries.
//   const meter=createPair40Meter({instance,inspect});
//   const response=await meter.observe(room,'teacher-sessions',sendOrdinaryRequest);
//   meter.serverLine(line); const summary=meter.snapshot();
// sendOrdinaryRequest returns the ordinary fetch Response (redirect:error).
// Observe one enrollment and at most one complete renewal of the same 40.
// Each synthetic lesson uses, in order, the teacher/students, teacher/classes,
// teacher/lessons POST replies, then lesson-readback = GET teacher/lessons.
// The three HTTP enrollment writes are owned by the fixture, not this meter.
// The supervisor must inspect its OWN disposable API/DB as in Split40 setup.
// Neither response metadata nor an offline clock is proof of runtime ownership.
import {BURST_LEASE_MS,PERMIT_HEADROOM_MS} from './scale06-session.mjs';

const origin='http://127.0.0.1:18081';
const headroom=BURST_LEASE_MS+PERMIT_HEADROOM_MS;
const clock=()=>Math.floor(performance.now());
const need=(value,reason)=>{if(!value)throw Error(reason);};
const uuid=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)&&!/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id);
const sessionId=/^[0-9a-f]{32}$/;
const routes=new Map([
  ['teacher-sessions',200],['teacher/students',201],['teacher/classes',201],
  ['teacher/lessons',201],['lesson-readback',200],['student-sessions',200]
]);

export function createPair40Meter({instance,inspect,now=clock,setupOnly=false}){
  need(uuid(instance)&&typeof inspect==='function'&&typeof now==='function','OWNED_FIXTURE_REQUIRED');
  need(typeof setupOnly==='boolean','INVALID_METER_MODE');
  const maxSessions=setupOnly?40:80;
  const rooms=Array.from({length:20},()=>({})),seen=new Set(),attempts=[],server=new Map(),latest=new Map();
  let active=false,broken=null,previous=0,leastGap=null,leastRotation=null;
  const fail=reason=>{broken??=reason;throw Error(broken);};
  function stamp(){
    const t=now();
    if(!Number.isSafeInteger(t)||t<previous)fail('CLOCK_NOT_MONOTONIC');
    return previous=t;
  }
  function distinct(id){
    if(!uuid(id)||seen.has(id))fail('MISSING_OR_DUPLICATE_ID');
    seen.add(id);return id;
  }
  function validateHost(host,room,index){
    const tag=String(index).padStart(2,'0');
    if(host?.instance!==instance||host.endpoint!==origin||host.environment!=='IntegrationTests'||
       host.phase!=='ordinary-setup'||host.ownedListener!==true||host.routingDisabled!==true||host.routedApisStopped!==true||
       host.slug!=='tas-calendar-pair-'+tag||host.email!=='calendar-pair-'+tag+'@example.invalid'||
       host.loginLimit!==5||host.loginWindowSeconds!==60||host.jwtLifetimeSeconds!==600||
       (setupOnly?(host.boardDisabled!==true||host.permitLifetimeSeconds!==null):
         host.permitLifetimeSeconds!==120))fail('FIXTURE_OR_BUDGET_UNVERIFIED');
    if(!room.workspace){
      room.workspace=distinct(host.workspace);room.program=distinct(host.program);
    }
    if(room.workspace!==host.workspace||room.program!==host.program)fail('FIXTURE_CHANGED');
  }
  function recordRoster(room,path,v){
    if(path==='teacher/students'){
      if(!room.teacher||room.pupil||v?.programId!==room.program)fail('PUPIL_RECEIPT');
      room.pupil=distinct(v.studentId);room.member=distinct(v.membershipId);
    }else if(path==='teacher/classes'){
      if(!room.member||room.classId||v?.kind!=='individual'||v.isArchived!==false||
        v.programId!==room.program||v.studentMembershipId!==room.member)fail('INDIVIDUAL_CLASS_RECEIPT');
      room.classId=distinct(v.id);
    }else if(path==='teacher/lessons'){
      if(!room.classId||room.lesson||v?.participantCount!==1)fail('LESSON_RECEIPT');
      room.lesson=distinct(v.lessonId);
    }else{
      const lesson=Array.isArray(v)&&v.length===1?v[0]:null;
      if(!room.lesson||room.confirmed||lesson?.id!==room.lesson||lesson.individualClassId!==room.classId||
        lesson.groupClassId!==null||!Array.isArray(lesson.participants)||lesson.participants.length!==1||
        lesson.participants[0]?.membershipId!==room.member||
        (setupOnly&&(lesson.participants[0].studentId!==room.pupil||
          lesson.participants[0].programId!==room.program)))fail('LESSON_ROSTER_MISMATCH');
      room.confirmed=true;
    }
  }
  function recordSession(room,event,response,v){
    const teacher=event.role==='teacher';
    if(teacher&&!room.teacher)room.teacher=distinct(v?.teacherId);
    if(v?.tokenType!=='Bearer'||(teacher?
      (v.teacherId!==room.teacher||v.workspaceId!==room.workspace||v.workspaceRole!=='owner'||v.restrictedPilot!==false):
      (v.student?.id!==room.pupil||v.student?.workspaceId!==room.workspace)))fail('SESSION_SUBJECT_MISMATCH');
    const id=response.headers.get('x-request-id');
    if(!sessionId.test(id)||attempts.some(x=>x.id===id))fail('REQUEST_ID_UNAVAILABLE');
    const date=Date.parse(response.headers.get('date'));
    // Native JWT exp is second-granular. Use the start of the exchange and
    // the end of the HTTP Date second, never now+600s at receipt.
    const expiry=Math.floor(Date.parse(v.expiresAt)/1000)*1000;
    const until=event.sent+expiry-(date+1000);
    event.ready=stamp();
    if(!Number.isSafeInteger(until)||until-event.sent>600000||until-event.ready<=headroom)fail('JWT_WINDOW_UNVERIFIED');
    const prior=latest.get(event.slot);
    if(prior){
      const slack=prior.until-event.ready-headroom;
      leastRotation=Math.min(leastRotation??Infinity,slack);
      if(slack<=0)fail('JWT_REPLACEMENT_LATE');
    }
    Object.assign(event,{id,until});latest.set(event.slot,event);
  }
  async function observe(index,path,send){
    if(broken)fail(broken);
    if(active)fail('OVERLAPPING_PREPARATION');
    if(!Number.isInteger(index)||index<0||index>=20||!routes.has(path)||typeof send!=='function')fail('INVALID_PREPARATION');
    active=true;
    try{
      const room=rooms[index],role=path==='teacher-sessions'?'teacher':path==='student-sessions'?'student':null;
      const slot=index+(role==='student'?20:0),i=attempts.length;
      let host;
      try{host=await inspect(index);}catch{fail('HOST_INSPECTION_FAILED');}
      if(broken)fail(broken);
      validateHost(host,room,index);
      if(role&&(i>=maxSessions||slot!==i%40||(role==='student'&&!room.confirmed)))fail('UNEXPECTED_LOGIN_SLOT');
      if(!role){
        const next=!room.teacher?null:!room.member?'teacher/students':!room.classId?'teacher/classes':
          !room.lesson?'teacher/lessons':!room.confirmed?'lesson-readback':null;
        if(path!==next)fail('UNEXPECTED_ROSTER_STEP');
      }
      const sent=stamp();
      if(role&&i>=5){
        // Even if each server accepts anywhere between send and answer, this
        // lower bound covers every six-request window across BOTH roles.
        const lower=sent-attempts[i-5].ready;
        if(lower<=60000)fail('ORDINARY_WINDOW_EXHAUSTED');
        leastGap=Math.min(leastGap??Infinity,lower);
      }
      const event={slot,role,sent};
      if(role)attempts.push(event);
      let response,v;
      try{response=await send();}catch{fail('ORDINARY_REQUEST_FAILED');}
      if(broken)fail(broken);
      const route=path==='lesson-readback'?'teacher/lessons':path;
      if(response?.url!==origin+'/api/v1/'+route||response.redirected!==false)fail('UNBOUND_RESPONSE');
      if(role&&Number.isInteger(response.status))event.status=response.status;
      if(response.status!==routes.get(path))fail(response.status===429?'ORDINARY_RATE_LIMIT':'ORDINARY_STATUS');
      try{v=await response.clone().json();}catch{fail('ORDINARY_JSON');}
      if(role)recordSession(room,event,response,v);else recordRoster(room,path,v);
      return response;
    }catch{fail(broken??'INVALID_PREPARATION_RECEIPT');}
    finally{active=false;}
  }
  function serverLine(line){
    if(broken)fail(broken);
    if(typeof line!=='string')fail('INVALID_SERVER_LINE');
    if(!line.includes('TAS HTTP ')||!line.includes('-sessions'))return;
    const match=/TAS HTTP ([a-f0-9]{32}) POST \/api\/v1\/(teacher|student)-sessions (\d{3}) (\d+(?:[.,]\d+)?)ms (completed|aborted)\s*$/.exec(line);
    if(!match||match[3]!=='200'||match[5]!=='completed'||server.size>=maxSessions||server.has(match[1]))fail('UNEXPECTED_SERVER_LOGIN');
    const recorded=Date.parse(line.split(' ',1)[0]),duration=Number(match[4].replace(',','.'));
    if(setupOnly&&(!Number.isFinite(recorded)||!Number.isFinite(duration)))fail('SERVER_TIMING_UNAVAILABLE');
    server.set(match[1],{role:match[2],loggedUtcMs:recorded,requestMs:duration});
  }
  function snapshot(){
    const at=broken?previous:stamp(),pairs=rooms.filter(x=>x.confirmed).length;
    const matches=x=>!!x.id&&server.get(x.id)?.role===x.role;
    const matched=attempts.filter(matches).length;
    const min=latest.size===40?Math.min(...Array.from(latest.values(),v=>v.until-at)):null;
    const missing=[];
    if(broken)missing.push(broken);
    if(active||pairs!==20||latest.size!==40)missing.push('ORDINARY_SETUP_INCOMPLETE');
    if(!matched||matched!==attempts.length||matched!==server.size)missing.push('SERVER_LEDGER_INCOMPLETE');
    if(min!==null&&min<=180000+headroom)missing.push('CURRENT_SESSIONS_UNPROVEN_THROUGH_DRAW');
    if(attempts.length<80)missing.push('FULL_ROTATION_NOT_OBSERVED');
    // Even a measured rotation does not prove that the loaded runner can renew
    // in time. Additional gates belong to the separate, not-yet-admitted runner.
    missing.push('LIVE_PERMITS_AT_BARRIERS','ROTATION_THROUGH_RECOVERY','BOUNDED_JOIN_WRITE_REJOIN_AND_CLEANUP');
    return {launch:false,loadProfile:'NOT_RUN',clock:now===clock?'monotonic':setupOnly?'job-relative':'test',at,
      confirmedPairs:pairs,uniqueSessions:latest.size,attempts:attempts.length,observedServer:server.size,matched,
      sixRequestMinGapLowerMs:leastGap,minJwtRemainingLowerMs:min,minReplacementSlackMs:leastRotation,
      trace:attempts.map(v=>({slot:v.slot,role:v.role,sent:v.sent,ready:v.ready,status:v.status,
        jwtUntilLower:v.until,serverMatched:matches(v),
        ...(setupOnly&&matches(v)?{serverLoggedUtcMs:server.get(v.id).loggedUtcMs,
          serverRequestMs:server.get(v.id).requestMs}:{})})),missing};
  }
  return Object.freeze({observe,serverLine,snapshot});
}
