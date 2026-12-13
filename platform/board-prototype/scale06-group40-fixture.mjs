// Enrollment adapter only, 10 x (one distinct owner + three enrolled pupils).
// The caller owns an empty disposable fixture, HTTP, the common forty-person
// window, journal, and teardown. No launcher, default sender, retry or load verdict.
import {randomBytes,randomUUID} from 'node:crypto';
import {fortyDrawBudget} from './scale06-forty-window.mjs';
import {BURST_LEASE_MS,PERMIT_HEADROOM_MS,SESSION_WAIT_MS} from './scale06-session.mjs';

const origin='http://127.0.0.1:18081',step=12250,headroom=BURST_LEASE_MS+PERMIT_HEADROOM_MS;
const check=(v,code)=>{if(!v)throw Error('GROUP_'+code);};
async function opaque(fn){try{return await fn();}catch{throw Error('GROUP_UNVERIFIED_RESPONSE');}}
// Only closed reader categories, never subprocess output or exception text.
export function groupLedgerIssue(e){
  const code=e?.message;
  return ['LEDGER_ENCODING','LEDGER_BOUND','LEDGER_TRUNCATED','LEDGER_COMMAND',
    'LEDGER_STREAM','LEDGER_STDERR'].includes(code)?code:null;
}
const single=v=>Array.isArray(v)&&v.length===1?v[0]:null;
const exact=(xs,students,match)=>Array.isArray(xs)&&xs.length===3&&
  students.every(s=>xs.some(x=>x?.membershipId===s.member&&match(x,s)));

export async function enrollGroups({owner,now,send,sleep,signal,wall=Date.now,seeded=()=>{}}){
  const seeds=Array.from({length:10},(_,i)=>({slug:'tas-calendar-group-0'+i,
    email:'calendar-group-0'+i+'@example.invalid',password:randomBytes(24).toString('hex')}));
  const ids=new Set(),users=[],rooms=[],actors=[],events=[],requests=new Set();
  let time=0,previous=[],minGap=Infinity,minSlack=Infinity,active=false,broken=false;
  function tick(){
    const t=now();
    check(!broken&&!signal.aborted&&Number.isSafeInteger(t)&&t>=time,'CLOCK_OR_STOP');
    return time=t;
  }
  function distinct(id){
    check(typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)&&
      /[1-9a-f]/.test(id)&&!ids.has(id),'IDENTITY');
    ids.add(id);return id;
  }
  async function inspect(){
    tick();
    const h=await opaque(()=>owner.inspect());
    check(h?.environment==='IntegrationTests'&&h.ownedListener===true&&h.routingDisabled===true&&
      h.routedApisStopped===true&&h.loginLimit===5&&h.loginWindowSeconds===60&&
      h.jwtLifetimeSeconds===600&&h.boardDisabled===false&&h.permitLifetimeSeconds===120,'FIXTURE');
  }
  await inspect();
  const rows=await opaque(()=>owner.bootstrap(seeds));
  check(Array.isArray(rows)&&rows.length===10,'OWNERS');
  for(const [i,r] of rows.entries()){
    check(r?.slug===seeds[i].slug&&r.email===seeds[i].email,'OWNER_BINDING');
    const {email,slug:workspace,password}=seeds[i];
    users.push({role:'teacher',subject:distinct(r.teacher),member:distinct(r.ownerMember),
      workspace:distinct(r.workspace),program:distinct(r.program),body:{workspace,email,password}});
  }
  seeded();

  const fits=(at,n)=>fortyDrawBudget(at+(39-n)*step)>0;
  const due=()=>Math.max(events.length?events.at(-1).sent+step:0,
    events.length>=5?events.at(-5).ready+60001:0);
  async function request(path,body,token,issue){
    await inspect();
    const url=origin+'/api/v1/'+path,sent=tick(),session=!token;
    if(session){
      // sleep and inspection also consume the initial 40-slot budget.
      if(!issue)check(fits(sent,events.length),'START_TOO_LATE');
      check(sent>=due()&&(!issue||!issue.signal.aborted&&sent<=issue.latestSend),'PACING');
      if(events.length>=5)minGap=Math.min(minGap,sent-events.at(-5).ready);
    }
    const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(SESSION_WAIT_MS),...(issue?[issue.signal]:[])]);
    const response=await opaque(()=>send(url,{method:body?'POST':'GET',redirect:'error',signal:requestSignal,
      headers:{Connection:'close',...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},
      body:body?JSON.stringify(body):undefined}));
    check(response?.url===url&&response.redirected===false&&response.status===(session||!body?200:201),
      response?.status===429?'RATE_LIMIT':'RESPONSE');
    const value=await opaque(()=>response.json());
    check(!requestSignal.aborted&&tick()-sent<=SESSION_WAIT_MS,'TIMEOUT');
    return {sent,headers:response.headers,value};
  }

  async function issueSession(slot,issue){
    const u=users[slot],old=actors[slot],{role,subject,workspace}=u;
    if(old)check(old.until>tick()+headroom&&old.expiresAt>wall()+headroom,'HANDOFF_LATE');
    const {sent,headers,value:v}=await request(role+'-sessions',u.body,null,issue);
    const token=v?.accessToken;
    check(v?.tokenType==='Bearer'&&typeof token==='string'&&token.split('.').length===3&&token!==old?.token&&
      (role==='teacher'?v.teacherId===subject&&v.workspace===u.body.workspace&&v.workspaceId===workspace&&
        v.workspaceRole==='owner'&&v.restrictedPilot===false:
        v.student?.id===subject&&v.student.workspaceId===workspace&&v.student.programId==='TEST-MATH'),'SESSION');
    // Observe the product's short-lived response, never mint or persist tokens.
    const c=await opaque(()=>JSON.parse(Buffer.from(token.split('.')[1],'base64url')));
    check(c?.role===role&&c.sub===subject&&c.workspace_id===workspace&&c.membership_id===u.member&&
      (role!=='teacher'||c.workspace_role==='owner'),'SUBJECT');
    const expiresAt=c.exp*1000,until=sent+expiresAt-Date.parse(headers.get('date'))-1000;
    const ready=tick(),utc=wall(),id=headers.get('x-request-id');
    check(Number.isSafeInteger(c.exp)&&c.exp===Math.floor(Date.parse(v.expiresAt)/1000)&&
      expiresAt>utc+headroom&&expiresAt<=utc+600000&&until<=sent+600000&&until>ready+headroom,'EXPIRY');
    check(/^[0-9a-f]{32}$/.test(id)&&!requests.has(id),'REQUEST_ID');
    requests.add(id);
    const event={slot,role,sent,ready,status:200,jwtUntilLower:until};
    if(old){
      minSlack=Math.min(minSlack,old.until-ready-headroom,old.expiresAt-utc-headroom);
      check(minSlack>0&&!issue.signal.aborted,'HANDOFF_LATE');
      issue.guard.accept({...event,subject,workspace});
    }
    events.push({...event,id});actors[slot]={token,subject,expiresAt,until};
    return token;
  }
  async function createLesson(i,token){
    const {subject:teacher,workspace,program,body}=users[i],students=[];
    const call=async(path,data)=>(await request('teacher/'+path,data,token)).value;
    for(let j=0;j<3;j++){
      const pupil=await call('students',{requestId:randomUUID(),programId:program,studentName:'Synthetic group '+i+' '+j});
      check(pupil?.programId===program&&typeof pupil.inviteCode==='string'&&pupil.inviteCode.length>0&&
        !students.some(s=>users[s.slot].body.code===pupil.inviteCode),'PUPIL');
      const s={slot:users.length,subject:distinct(pupil.studentId),member:distinct(pupil.membershipId)};
      students.push(s);users.push({...s,role:'student',workspace,body:{workspace:body.workspace,code:pupil.inviteCode}});
    }
    const approved=g=>g?.kind==='group'&&g.isArchived===false&&exact(g.members,students,m=>m.isApproved===true);
    const title='Group '+i,group=await call('groups',{requestId:randomUUID(),title,durationMinutes:60,
      memberIds:students.map(s=>s.member)});
    check(approved(group),'CLASS_WRITE');
    const groupClassId=distinct(group.id);
    const created=await call('lessons',{requestId:randomUUID(),title,lessonAt:'2026-11-17T06:00:00Z',groupClassId,
      participants:students.map(s=>({membershipId:s.member,durationMinutes:60,attendanceStatus:'Unknown'}))});
    check(created?.participantCount===3,'LESSON_WRITE');
    const lesson=distinct(created.lessonId),g=single(await call('groups')),l=single(await call('lessons'));
    check(g?.id===groupClassId&&approved(g)&&l?.id===lesson&&l.groupClassId===groupClassId&&
      l.individualClassId===null&&exact(l.participants,students,(p,s)=>p.studentId===s.subject&&p.programId===program),
      'READBACK');
    rooms.push({teacherSlot:i,teacher,workspace,lesson,groupClassId,individualClassId:null,students});
  }
  for(let n=0;n<40;n++){
    check(fits(Math.max(tick(),due()),n),'START_TOO_LATE');
    while(tick()<due())await sleep(due()-time,signal);
    const token=await issueSession(n);
    if(n<10)await createLesson(n,token);
  }

  async function verify(step=()=>{}){
    step('ledger-inspect');await inspect();step('ledger-read');
    let lines;
    try{lines=(await owner.ledger()).filter(l=>l.includes('TAS HTTP ')&&l.includes('-sessions'));}
    catch(e){throw Error(groupLedgerIssue(e)??'GROUP_LEDGER_READ');}
    step('ledger-match');
    check(!active&&lines.length===events.length&&previous.every((l,i)=>l===lines[i]),'LEDGER');
    const matched=new Map();
    for(const l of lines){
      const m=/TAS HTTP ([a-f0-9]{32}) POST \/api\/v1\/(teacher|student)-sessions 200 \d+(?:[.,]\d+)?ms completed\s*$/.exec(l);
      check(m&&Number.isFinite(Date.parse(l.split(' ',1)[0]))&&!matched.has(m[1]),'TELEMETRY');
      matched.set(m[1],m[2]);
    }
    previous=lines;
    const at=tick(),min=Math.min(...actors.map(a=>a.until-at));
    check(events.every(e=>matched.get(e.id)===e.role)&&actors.length===40&&rooms.length===10&&min>0,'LEDGER');
    return {confirmedGroups:rooms.length,approvedMembers:rooms.reduce((n,r)=>n+r.students.length,0),
      attempts:events.length,matched:matched.size,minJwtRemainingLowerMs:min,sixRequestMinGapLowerMs:minGap,
      minReplacementSlackMs:events.length>40?minSlack:null,
      trace:events.map(({id,...e})=>({...e,serverMatched:true}))};
  }
  function tokenFor(slot,min){
    const a=actors[slot];
    check(a&&Number.isSafeInteger(min)&&min>=0&&a.until>tick()+min&&a.expiresAt>wall()+min,'STALE');
    return a;
  }
  async function login(slot,issue){
    try{
      check(!active&&events.length<80&&slot===events.length-40&&typeof issue?.guard?.accept==='function'&&
        issue.signal&&!issue.signal.aborted&&Number.isSafeInteger(issue.latestSend),'HANDOFF_SLOT');
      active=true;
      return await issueSession(slot,issue);
    }catch{broken=true;throw Error('GROUP_HANDOFF_FAILED');}
    finally{active=false;}
  }
  return {rooms,trace:(await verify()).trace,tokenFor,login,verify};
}
