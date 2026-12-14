// Test harness for the ordinary-setup phase only. No process/DB access, permits,
// retries, routing writes or user-supplied routes. Never print HTTP response bodies.
// A trusted supervising launcher must independently inspect its OWN child's PID,
// generation, actual launch environment, listener and seed/bootstrap receipts.
// A loopback URL or a locally decoded token is NOT process/authentication proof.
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {splitShape,bindRoster} from './scale07-split40-contract.mjs';

const origin='http://127.0.0.1:18081', sides=['north','south'];
const need=(ok,c)=>{if(!ok)throw Error(c);};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const compact=x=>x.replaceAll('-','');
const freeze=x=>{if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
const keys=(o,k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const unique=(set,x,c)=>{need(uuid(x)&&!set.has(x),c);set.add(x);};
// The API verifies bearer tokens on its own protected routes. The checks here
// correlate returned subjects/memberships; they do not issue or verify tokens.
function principal(response,role,workspace){
  const token=response?.accessToken;need(response?.tokenType==='Bearer'&&typeof token==='string'&&token.length<=8192,'SETUP_SESSION');
  let c;try{const p=token.split('.');if(p.length===3&&p.every(Boolean))c=JSON.parse(Buffer.from(p[1],'base64url'));}catch{}
  need(c?.role===role&&c.workspace_id===workspace&&uuid(c.sub)&&uuid(c.membership_id)&&
    Number.isSafeInteger(c.exp)&&c.exp*1000>Date.now(),'SETUP_SESSION_SCOPE');
  return {token,subject:c.sub,membership:c.membership_id};
}

// teachers: north and south workspace/program GUIDs from actual pre-setup seed
// plus the exact synthetic login/password previously passed to bootstrap.
// inspect MUST obtain evidence independently, not derive its reply from the request.
// Optional test transport/time pair is for offline verification, not runtime proof.
export async function prepareOrdinarySplit40({endpoint,instance,teachers},{inspect,transport=fetch,wait=delay},size=40){
  const {roster:ROSTER}=splitShape(size);
  need(endpoint===origin&&uuid(instance)&&typeof inspect==='function'&&typeof transport==='function'&&
    typeof wait==='function'&&(transport!==fetch||wait===delay),'SETUP_BINDING');
  need(keys(teachers,sides),'SETUP_TEACHERS');
  const inputs={},workspaces=new Set(),programs=new Set();
  for(const side of sides){
    const t=teachers[side];need(keys(t,['workspace','program','slug','email','password'])&&
      t.slug==='tas-calendar-'+side&&t.email==='calendar-'+side+'@example.invalid'&&
      typeof t.password==='string'&&t.password.length>=16&&t.password.length<=1024,'SETUP_TEACHER_TEMPLATE');
    unique(workspaces,t.workspace,'SETUP_WORKSPACE');unique(programs,t.program,'SETUP_PROGRAM');
    inputs[side]=Object.freeze({...t});
  }
  async function check(side){
    const t=inputs[side];let r;
    try{r=await inspect(side);}catch{throw Error('SETUP_INSPECTION');}
    need(r?.instance===instance&&r.endpoint===origin&&r.environment==='IntegrationTests'&&r.phase==='ordinary-setup'&&
      r.ownedListener===true&&r.routingDisabled===true&&r.routedApisStopped===true&&r.workspace===t.workspace&&
      r.program===t.program&&r.slug===t.slug&&r.email===t.email,'SETUP_INSPECTION');
  }
  for(const side of sides)await check(side);
  async function request(side,path,body,status,token){
    await check(side);
    let response;
    try{response=await transport(origin+'/api/v1/'+path,{method:body===undefined?'GET':'POST',
      headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});}
    catch{throw Error('SETUP_TRANSPORT');}
    need(response?.status===status,'SETUP_HTTP_'+(Number.isInteger(response?.status)?response.status:'INVALID'));
    let data;try{data=await response.json();}catch{throw Error('SETUP_RESPONSE');}
    return data;
  }
  const roster=[],lessons=[],subjects=new Set(),memberships=new Set(),groupIds=new Set(),lessonIds=new Set();
  // Redacted roster persists; these invite codes are kept in a closure ONLY for
  // a caller that must authenticate the same synthetic actors in a later phase.
  const credentials=new Map();let pupilLogins=0;
  for(const side of sides){
    const t=inputs[side],specs=ROSTER.filter(r=>r.side===side),start=specs[0].members[0].slot,members=new Map();
    const login=await request(side,'teacher-sessions',{workspace:t.slug,email:t.email,password:t.password},200);
    const teacher=principal(login,'teacher',t.workspace);
    need(login.workspace===t.slug&&login.workspaceId===t.workspace&&login.workspaceRole==='owner'&&
      login.teacherId===teacher.subject&&login.restrictedPilot===false,'SETUP_TEACHER_SCOPE');
    const capture=(slot,role,p)=>{unique(subjects,p.subject,'SETUP_DUPLICATE_SUBJECT');unique(memberships,p.membership,'SETUP_DUPLICATE_MEMBER');
      members.set(slot,{slot,role,subject:compact(p.subject),membership:compact(p.membership)});};
    capture(start,'teacher',teacher);
    const directory=await request(side,'teacher/programs',undefined,200,teacher.token);
    need(Array.isArray(directory)&&directory.length===1&&directory[0]?.id===t.program&&
      typeof directory[0].code==='string'&&directory[0].code.length>0,'SETUP_PROGRAM_SCOPE');
    const createdIds=new Map();
    for(let i=1;i<specs.length*4;i++){
      const slot=start+i,studentName='Split'+size+' synthetic '+side+' '+i;
      const s=await request(side,'teacher/students',{requestId:randomUUID(),programId:t.program,studentName},201,teacher.token);
      need(uuid(s?.membershipId)&&uuid(s.studentId)&&s.programId===t.program&&s.studentName===studentName&&
        /^[0-9A-F]{32}$/.test(s.inviteCode),'SETUP_STUDENT_CREATE');
      // Split40 remains 5/minute. Split100 uses ordinary logins paced below the
      // approved RT03 synthetic fixture cap. No retries on 401/429.
      if(size===40&&pupilLogins&&pupilLogins%5===0)await wait(60100);
      if(size===100&&pupilLogins)await wait(800); // existing RT03 synthetic profile; never burst
      pupilLogins++;
      const l=await request(side,'student-sessions',{workspace:t.slug,code:s.inviteCode},200);
      const student=principal(l,'student',t.workspace);
      need(student.subject===s.studentId&&student.membership===s.membershipId&&l.student?.id===s.studentId&&
        l.student.workspaceId===t.workspace&&l.student.programId===directory[0].code,'SETUP_STUDENT_SCOPE');
      capture(slot,'student',student);createdIds.set(slot,s.membershipId);
      credentials.set(slot,Object.freeze({workspace:t.slug,code:s.inviteCode}));
    }
    for(const spec of specs){
      const memberIds=spec.members.filter(m=>m.role==='student').map(m=>createdIds.get(m.slot));
      const title='Split'+size+' synthetic '+side+' '+spec.index;
      const group=await request(side,'teacher/groups',{requestId:randomUUID(),title,memberIds,durationMinutes:60},201,teacher.token);
      unique(groupIds,group?.id,'SETUP_GROUP_ID');
      need(group.title===title&&Array.isArray(group.members)&&group.members.length===memberIds.length&&
        memberIds.every(id=>group.members.some(m=>m?.membershipId===id&&m.isApproved===true)),'SETUP_GROUP_MEMBERS');
      const requestId=randomUUID();
      const lesson=await request(side,'teacher/lessons',{requestId,title,lessonAt:new Date(Date.UTC(2026,10,17,6+(size===40?spec.index%5:spec.index-specs[0].index))).toISOString(),
        groupClassId:group.id,participants:memberIds.map(membershipId=>({membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201,teacher.token);
      unique(lessonIds,lesson?.lessonId,'SETUP_LESSON_ID');
      need(lesson.participantCount===memberIds.length&&lesson.legacyLessonId==='api:'+compact(requestId),'SETUP_LESSON_RECEIPT');
      lessons.push({index:spec.index,workspace:t.workspace,group:group.id,lesson:lesson.lessonId});
      roster.push({index:spec.index,workspace:compact(t.workspace),board:'lesson-'+compact(lesson.lessonId),members:spec.members.map(m=>members.get(m.slot))});
    }
  }
  bindRoster(roster,size);
  const out={lessons,roster,runtimeAdmission:'BLOCKED',profile:'NOT_RUN'};
  Object.defineProperty(out,'privateStudentLogin',{value:slot=>credentials.get(slot)});
  return freeze(out);
}
