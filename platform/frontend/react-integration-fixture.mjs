import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {calendarDay,shiftCalendarDay} from '../teacher-calendar.mjs';

const platform=resolve(fileURLToPath(new URL('../',import.meta.url)));
const dist=join(platform,'frontend/react-cabinets-dist');
const canonical='/board-pilot/cabinet/';
const deployed='https://arthur200014-testing-hosting-8c4e.twc1.net';
const uuid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
export const pupilPassword='synthetic-pupil-pass';
export const teacherPassword='synthetic-teacher-pass';
export const invite='acf124e9'.repeat(8);
export const programId=uuid(90);
const day=calendarDay(new Date(),'Europe/Moscow'),tomorrow=shiftCalendarDay(day,1);
export const teacherRows=Object.fromEntries(['north','south'].map((side,i)=>[side,{
 side,teacherId:uuid(i+1),workspaceId:uuid(i+11),memberId:uuid(i+21),lessonId:uuid(i+31),nextLessonId:uuid(i+41),classId:uuid(i+51),
 teacher:i===0?'Fixture Teacher':'Fixture Other Teacher',pupil:i===0?'Fixture Pupil':'Fixture Other Pupil',
 className:i===0?'Fixture Class':'Fixture Other Class',role:i===0?'owner':'teacher',
}]));
const north=teacherRows.north;
export const dimensions={classId:north.classId,memberId:north.memberId,groupId:uuid(71),programId,className:north.className,pupilName:north.pupil};
export const pupilAssignmentId=uuid(61);
const groupMateId=uuid(23),batchId=uuid(171);
export const reviewTitle='Проверить: ранняя сдача';
export const refreshedTitle='Новая сдача после обновления';
const confirmedTitle='Синтетическое ДЗ ученика';
const dayText=d=>d+'T12:00:00+03:00';
const emptyReads=new Set(['teacher/schedule-rules','teacher/homework/catalog','teacher/homework/assignments',
 'teacher/homework/submissions','teacher/homework/native/tasks','teacher/recordings','teacher/library-folders','teacher/materials',
 'teacher/class-materials','teacher/lesson-materials','teacher/class-topics','teacher/topic-materials','teacher/topic-tasks','teacher/lesson-topics',
 'teacher/tests/history','teacher/mocks/sessions','teacher/subscriptions','teacher/finance/class-prices']);
const mime={html:'text/html; charset=utf-8',mjs:'application/javascript',js:'application/javascript',css:'text/css',woff2:'font/woff2',woff:'font/woff',svg:'image/svg+xml',webp:'image/webp',png:'image/png',txt:'text/plain'};
const teacherToken=side=>'synthetic-qa-'+side;
const reply=(res,status,value,headers={})=>{
 res.writeHead(status,{...(value===undefined?{}:{'content-type':'application/json; charset=utf-8'}),'cache-control':'no-store','x-content-type-options':'nosniff',...headers});
 res.end(value===undefined?undefined:JSON.stringify(value));
};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const cookieValue=(req,name)=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const authCookie=(name,side)=>({[ 'set-cookie' ]:name+'='+side+'; HttpOnly; SameSite=Lax; Path=/'});
const clearCookie=name=>({[ 'set-cookie' ]:name+'=; HttpOnly; Max-Age=0; SameSite=Lax; Path=/'});
function authTeacher(row,displayName=row.teacher){
 return {accessToken:teacherToken(row.side),expiresAt:new Date(Date.now()+300000).toISOString(),
  workspace:row.side,workspaceRole:row.role,workspaceId:row.workspaceId,teacherId:row.teacherId,displayName};
}
const authPupil=()=>({accessToken:'synthetic-qa-pupil',expiresAt:new Date(Date.now()+300000).toISOString(),
 student:{id:uuid(20),displayName:'Fixture Student Account',programId,workspaceId:north.workspaceId}});
const pupilFor=row=>({membershipId:row.memberId,studentId:row.memberId,studentName:row.pupil,programId,programName:'Fixture Program',
 programCode:'fixture',importExternalId:null,grade:null,groupId:null,targetScore:null,targetGrade:null,initialScore:null,
 initialPrimaryScore:null,initialGrade:null,parentName:null,notes:null,isArchived:false,archivedAt:null,displayName:row.pupil});
const individualFor=row=>({id:row.classId,title:row.className,studentMembershipId:row.memberId,studentName:row.pupil,programId,programName:'Fixture Program',
 description:'',kind:'individual',isArchived:false,createdAt:dayText(day),durationMinutes:60,priceAmount:null,priceCurrency:null,
 priceBasis:null,allowLessonChat:false,allowPrivateMessages:false,revision:1,coverStyle:'lavender',invitationStatus:null,invitationExpiresAt:null,invitationAcceptedAt:null});
function lessonFor(row,next,updated){
 const d=next?tomorrow:day;
 return {id:next?row.nextLessonId:row.lessonId,title:next?'Fixture Next Lesson':'Fixture Earlier Lesson',
  lessonAt:d+'T'+(next&&updated?'14:30':'12:00')+':00+03:00',revision:'A'.repeat(64),individualClassId:row.classId,
  groupClassId:null,completedAt:null,legacyLessonId:'fixture-'+(next?'next':'today'),createdAt:dayText(day),durationMinutes:60,description:null,
  participants:[{membershipId:row.memberId,studentId:row.memberId,programId,durationMinutes:60,taskNumbers:null,attendanceStatus:'Unknown',topicComment:'Fixture topic',reaction:null,feedback:null}]};
}
function teacherWork(row,refresh){
 if(row.side!=='north')return [];
 function item(i,submitted,scorePercent,title='Fixture Assignment '+i){
  return {id:uuid(100+i),taskId:uuid(300+i),membershipId:row.memberId,programId,title,prompt:'Fixture prompt',
   deadlineAt:dayText(tomorrow),assignedAt:dayText(shiftCalendarDay(day,-9)),submittedAt:submitted,scorePercent,
   answer:submitted?'Fixture reply '+title:null,teacherFeedback:null,gradedAt:scorePercent==null?null:submitted,revision:'B'.repeat(64),
   individualClassId:row.classId,groupClassId:null,lessonId:null,assignmentBatchId:null};
 }
 const items=Array.from({length:7},(_,i)=>item(i,dayText(shiftCalendarDay(day,-i)),null));
 const pair={groupClassId:dimensions.groupId,assignmentBatchId:batchId,individualClassId:null};
 items.push({...item(20,dayText(day),65,reviewTitle),...pair,membershipId:groupMateId,answer:'Другой участник группы'});
 items.push({...item(21,dayText(shiftCalendarDay(day,-8)),null,reviewTitle),...pair,answer:'Точный ответ участника на проверку'});
 items.push(item(17,dayText(day),0,'Fixture Graded Zero'));
 if(refresh)items.push(item(18,dayText(shiftCalendarDay(day,-8)),null,refreshedTitle));
 return items;
}
async function requestBody(req){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;assert.ok(size<20000,'Synthetic request too large');chunks.push(chunk);}
 return chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};
}
function receipt(type){return {items:[],total:0,page:0,pageSize:20,...type};}
/** Ordinary cabinet navigation. CSS visibility may lag mobile menu state during the closing animation. */
export async function clickCabinetNav(page,route){
 const selector='[data-cabinet-nav="'+route+'"]';
 const shell=page.locator('[data-tas-react-shell]'),nav=shell.locator(selector);
 await shell.waitFor();
 const compact=await page.evaluate(()=>matchMedia('(max-width:900px)').matches);
 if(compact){
  const menu=shell.locator('.tas-cab-menu');await menu.waitFor();
  if(await menu.getAttribute('aria-expanded')!=='true')await menu.click();
  await page.locator('[data-tas-react-shell][data-menu-open=true]').waitFor();
 }
 await nav.waitFor();
 await page.waitForFunction(selector=>{const el=document.querySelector('[data-tas-react-shell] '+selector);return el&&!el.closest('[inert],[aria-hidden=true]');},selector);
 assert(await nav.evaluate(el=>!el.closest('[inert],[aria-hidden=true]')),'cabinet navigation must be interactive');
 await nav.click();
 if(compact){
  await page.locator('[data-tas-react-shell][data-menu-open=false]').waitFor();
  assert(await shell.locator('.tas-cab-main').evaluate(el=>!el.inert),'cabinet content must be interactive after closing menu');
 }
}

export async function makeIntegrationFixture({react=true,legacyPupil=false,classStatistics=false,pdfSamples=[],printedOcr=null,interactiveLibrary=false,unclaimedIndividual=false,homeLegacy=false}={}){
 const manifest=JSON.parse(await readFile(join(dist,'react-cabinets.manifest.json'),'utf8'));
 const files=new Map(manifest.files.map(row=>[row.fileName,row]));
 assert.ok(files.has('teacher-react.mjs')&&files.has('student-react.mjs'));
 // Refuse to serve bytes outside the exact candidate package.
 for(const row of files.values()){
  assert.match(row.fileName,/^[a-zA-Z0-9._-]+$/);const bytes=await readFile(join(dist,row.fileName));
  assert.equal(bytes.length,row.bytes);assert.equal(hash(bytes),row.sha256);
 }
 const requests=[],failures=[];
 let updated=false,studentSubmitted=null,studentNextReadFails=false,simulateRestoreFailure=true,studentLearning='ready';
 const profiles=new Map(Object.values(teacherRows).map(row=>[row.side,row.teacher]));
 const settings=new Map();
 const classes=[individualFor(north)],group={id:dimensions.groupId,title:'Fixture Group',description:'',kind:'group',capacity:2,
  createdAt:dayText(day),coverStyle:'lavender',autoApproveInvites:false,durationMinutes:60,priceAmount:null,priceCurrency:null,priceBasis:null,
  allowLessonChat:false,allowPrivateMessages:false,invitationStatus:null,invitationExpiresAt:null,isArchived:false,members:[
   {membershipId:north.memberId,studentName:north.pupil,programName:'Fixture Program',isApproved:true},
   {membershipId:groupMateId,studentName:'Fixture Group Pupil',programName:'Fixture Program',isApproved:true}],revision:1};
 let nextClass=200;
 const details=new Map(),savedLessons=new Map();
 const legacyLesson={...lessonFor({...north,memberId:groupMateId,lessonId:uuid(9991)},false,false),title:'Fixture legacy lesson',individualClassId:null,groupClassId:null,completedAt:dayText(day),lessonAt:dayText(shiftCalendarDay(day,-14))};
 const orphanId=uuid(9981),multipleId=uuid(9971);
 if(homeLegacy)classes.push(individualFor({...north,memberId:multipleId,pupil:'Fixture Multiple Pupil',classId:uuid(9972),className:'Fixture Multiple A'}),individualFor({...north,memberId:multipleId,pupil:'Fixture Multiple Pupil',classId:uuid(9973),className:'Fixture Multiple B'}));
 const homeLegacyRows=[{id:uuid(9982),memberId:groupMateId},{id:uuid(9983),memberId:north.memberId},{id:uuid(9984),memberId:orphanId},{id:uuid(9985),memberId:multipleId}].map((r,i)=>({...lessonFor({...north,memberId:r.memberId,lessonId:r.id},false,false),individualClassId:null,groupClassId:null,lessonAt:day+'T0'+(i+6)+':00:00+03:00'}));
 const [year,month]=day.split('-').map(Number);
 const prior=new Date(Date.UTC(year,month-2,10,12)).toISOString().slice(0,10);
 const priorLesson={...lessonFor(north,false,false),id:uuid(9993),title:'Fixture group statistics',lessonAt:dayText(prior),individualClassId:null,
  groupClassId:dimensions.groupId,completedAt:dayText(prior),participants:[...['Present','Absent'].map((attendanceStatus,index)=>({
   ...lessonFor(north,false,false).participants[0],membershipId:index===0?north.memberId:groupMateId,
   studentId:index===0?north.memberId:groupMateId,attendanceStatus}))]};
 const priorWork=[north.memberId,groupMateId].map((membershipId,i)=>({...teacherWork(north,false)[0],id:uuid(995+i),
  membershipId,individualClassId:null,groupClassId:dimensions.groupId,assignmentBatchId:batchId,assignedAt:dayText(prior),
  deadlineAt:dayText(shiftCalendarDay(prior,1)),submittedAt:i?null:dayText(prior),answer:i?null:'Fixture math response'}));
 const contextWork=[];
 const lessonsFor=teacher=>[lessonFor(teacher,false,updated),lessonFor(teacher,true,updated),
  ...(homeLegacy&&teacher.side==='north'?homeLegacyRows:[]),...(legacyPupil&&teacher.side==='north'?[legacyLesson]:[]),...(classStatistics&&teacher.side==='north'?[priorLesson]:[])].map(row=>savedLessons.get(row.id)||row);
 const server=createServer(async(req,res)=>{
  let record;
  try{
   const origin='http://'+req.headers.host,url=new URL(req.url,origin),path=url.pathname,method=req.method;
   if(path.startsWith('/api/v1/')||path.startsWith('/board-pilot/api/v1/')){
    const name=path.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
    record={method,path:name,query:url.search};requests.push(record);
    const teacher=Object.values(teacherRows).find(x=>req.headers.authorization==='Bearer '+teacherToken(x.side));
    const student=req.headers.authorization==='Bearer synthetic-qa-pupil';
    const json=()=>requestBody(req).then(input=>{
      // Diagnostics must not retain even the synthetic password, invite code or authorization.
      const audit=Object.fromEntries(Object.entries(input).filter(([key])=>!['password','currentPassword','newPassword','code','claimCode'].includes(key)));
      record.body=audit;return input;
    });
    if(name==='telegram/auth/status'&&method==='GET')return reply(res,200,{enabled:false});
    if(method==='GET'&&(name==='teacher/telegram/account'&&teacher||name==='student/telegram/account'&&student))return reply(res,200,{enabled:false,linked:false});
    if(name==='teacher-sessions/current'&&method==='GET'){
     if(simulateRestoreFailure&&react){simulateRestoreFailure=false;return reply(res,503,{title:'Fixture restore error'});}
     const row=teacherRows[cookieValue(req,'qa_teacher')];return reply(res,row?200:401,row?authTeacher(row,profiles.get(row.side)):undefined);
    }
    if(name==='teacher-sessions'&&method==='POST'){
     const input=await json(),row=teacherRows[input.email?.split('@')[0]];
     if(!row||input.password!==teacherPassword)return reply(res,401,{title:'Fixture invalid credentials'});
     assert.equal(input.persistent,true,'existing same-origin teacher cookie');
     if(row.side==='north'&&!input.workspace&&react)return reply(res,200,{workspaces:[{slug:'north',role:'owner'},{slug:'north-readonly',role:'teacher'}]});
     return reply(res,200,authTeacher(row,profiles.get(row.side)),authCookie('qa_teacher',row.side));
    }
    if(name==='teacher-sessions/logout'&&method==='POST')return reply(res,204,undefined,clearCookie('qa_teacher'));
    if(name==='student-sessions/current'&&method==='GET'){
     const yes=cookieValue(req,'qa_student')==='1';return reply(res,yes?200:401,yes?authPupil():undefined);
    }
    if(name==='student-invitations/preview'&&method==='POST'){
     assert.equal((await json()).code,invite);return reply(res,200,{kind:'individual',title:'Fixture Student Invite',teacherDisplayName:north.teacher,canRegister:true,personal:!unclaimedIndividual});
    }
    if(name==='student-invitations/register'&&method==='POST'){
     const input=await json();assert.equal(input.code,invite);assert.equal(input.login,'synthetic.student');assert.equal(input.password,pupilPassword);assert.equal(input.persistent,true);
     assert.equal(input.displayName,unclaimedIndividual?'Самостоятельная регистрация':undefined);
     return reply(res,201,{session:authPupil(),kind:'individual',classId:north.classId,status:unclaimedIndividual?'accepted':'approved',title:north.className},authCookie('qa_student','1'));
    }
    if(name==='student-sessions/logout'&&method==='POST')return reply(res,204,undefined,clearCookie('qa_student'));
    if(name==='homework/native/submissions'&&method==='POST'){
     assert.ok(student);const input=await json();assert.equal(input.assignmentId,pupilAssignmentId);assert.match(input.submissionId,/^[0-9a-f-]{36}$/i);
     assert.equal(input.answer,'Синтетический ответ');assert.equal(studentSubmitted,null,'must not send a second write after success');
     studentSubmitted={submittedAt:new Date().toISOString(),answer:input.answer};studentNextReadFails=true;
     return reply(res,201,{id:pupilAssignmentId,submittedAt:studentSubmitted.submittedAt});
    }
    if(name==='student/lessons'||name==='student/progress'){
     if(!student||method!=='GET')return reply(res,403);
     record.side='student';
     if(studentLearning==='error')return reply(res,503,{title:'Fixture learning unavailable'});
     if(name==='student/lessons'){
      if(url.search)return reply(res,400);
      const asOf=new Date().toISOString(),to=new Date(Date.now()+14*86400000).toISOString();
      return reply(res,200,{from:asOf,to,asOf,limit:100,hasMore:false,items:studentLearning==='empty'?[]:[
       {lessonId:north.nextLessonId,classId:north.classId,classKind:'individual',classTitle:'Fixture Own Class',lessonAt:tomorrow+'T12:00:00+03:00',durationMinutes:60}
      ]});
     }
     const from=url.searchParams.get('from'),toExclusive=url.searchParams.get('to');
     if([...url.searchParams.keys()].join(',')!=='from,to'||!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(toExclusive||'')||
       (Date.parse(toExclusive)-Date.parse(from))/86400000>180||Date.parse(from)>=Date.parse(toExclusive))return reply(res,400);
     const entry=(id,title,date,extra={})=>({id:uuid(id),title,date,completedAt:null,taskNumber:null,scorePercent:null,rawScore:null,maxScore:null,secondaryScore:null,gradeMark:null,answered:null,isCorrect:null,...extra});
     const source=(rows,hasMore=false)=>({items:studentLearning==='empty'?[]:rows.filter(r=>{const d=r.date??calendarDay(new Date(r.completedAt));return d>=from&&d<toExclusive;}),hasMore:studentLearning==='empty'?false:hasMore});
     return reply(res,200,{from,toExclusive,timeZone:'Europe/Moscow',limitPerSource:100,
      liveTests:source([entry(920,'Fixture Own Test Zero',day,{date:null,completedAt:dayText(day),scorePercent:0,rawScore:0,maxScore:4,taskNumber:1}),entry(919,'Fixture Own Earlier Test',shiftCalendarDay(day,-5),{date:null,completedAt:dayText(shiftCalendarDay(day,-5)),scorePercent:75,rawScore:3,maxScore:4})]),
      historicalTests:source([entry(918,'Fixture Own Test Unscored',shiftCalendarDay(day,-1))]),
      mockResults:source([entry(917,'Fixture Own Mock',day,{rawScore:16,maxScore:32,secondaryScore:50,scorePercent:50}),entry(916,'Fixture Own Mock Different Scale',shiftCalendarDay(day,-2),{rawScore:10,maxScore:20,scorePercent:50}),entry(915,'Fixture Own Mock Earlier',shiftCalendarDay(day,-5),{rawScore:0,maxScore:32,scorePercent:0})]),
      mockSessions:source([entry(914,'Fixture Own Submitted Mock',day,{date:null,completedAt:dayText(day)})]),
      mockTasks:source([entry(913,'Fixture Own Geometry',day,{taskNumber:17,rawScore:0,maxScore:3,answered:false,isCorrect:false})]),
      homework:source([])});
    }
    if(student&&method==='GET'){
     if(name==='homework/native/assignments'){
      if(studentNextReadFails){studentNextReadFails=false;return reply(res,503,{title:'Fixture read retry'});}
      return reply(res,200,[{id:pupilAssignmentId,title:confirmedTitle,prompt:'Вымышленное условие',
       assignedAt:dayText(day),deadlineAt:dayText(tomorrow),submittedAt:null,scorePercent:null,...(studentSubmitted||{})}]);
     }
     if(name==='homework/native/assignments/'+pupilAssignmentId+'/attachments')return reply(res,200,{assignmentId:pupilAssignmentId,submissionId:studentSubmitted?pupilAssignmentId:null,available:false,maxBytes:5242880,attachment:null});
     if(['files','recordings','class-announcements','student/live-lessons','student/board-prototype/classes','student/board-prototype/boards'].includes(name))return reply(res,200,[]);
    }
    if(teacher){
     record.side=teacher.side;
     if(method==='GET'){
      const personalSettings=settings.get(teacher.side)||{lessonReminders:false,overdueInvoiceReminders:false,paymentRecipient:null,paymentBank:null,paymentUrl:null};
      if(name==='teacher/reminders')return reply(res,200,{items:[],nextOffset:null,lessonReminders:personalSettings.lessonReminders,overdueInvoiceReminders:personalSettings.overdueInvoiceReminders,financeAvailable:true});
      if(name==='teacher/me')return reply(res,200,{teacherId:teacher.teacherId,workspaceId:teacher.workspaceId,
       membershipId:uuid(teacher.side==='north'?81:82),workspaceRole:teacher.role,restrictedPilot:false,financeRead:true,financeWrite:true});
      if(name==='teacher/profile')return reply(res,200,{role:teacher.role,workspace:teacher.side,displayName:profiles.get(teacher.side),email:teacher.side+'@example.invalid'});
      if(name==='teacher/profile/settings')return reply(res,200,personalSettings);
      if(name==='teacher/profile/appearance')return reply(res,200,{themeId:'mirror',fontPairId:'auto',finish:'glass'});
      if(name==='teacher/workspace-access'){
       assert.equal(teacher.role,'owner');return reply(res,200,{members:[{id:uuid(81),email:'owner@example.invalid',role:'owner',isActive:true}],invitations:[]});
      }
      if(name==='teacher/students'){
       const rows=[pupilFor(teacher),...(teacher.side==='north'?[pupilFor({...teacher,memberId:groupMateId,pupil:'Fixture Group Pupil'}),...(homeLegacy?[pupilFor({...teacher,memberId:orphanId,pupil:'Fixture Unlinked Pupil'}),pupilFor({...teacher,memberId:multipleId,pupil:'Fixture Multiple Pupil'})]:[])]:[])];
       return reply(res,200,url.searchParams.get('summary')==='dashboard'?rows.map(({membershipId,studentName})=>({membershipId,studentName})):rows);
      }
      if(name==='teacher/subscriptions'&&url.searchParams.get('summary')==='dashboard')return reply(res,200,{total:teacher.side==='north'?1:0,unknown:0,items:teacher.side==='north'?[{membershipId:teacher.memberId,name:teacher.pupil,remaining:0,classId:teacher.classId,classKind:'individual'}]:[]});
      if(name==='teacher/classes')return reply(res,200,teacher.side==='north'?classes:[individualFor(teacher)]);
      if(name==='teacher/groups')return reply(res,200,teacher.side==='north'?[group]:[]);
      if(name==='teacher/programs')return reply(res,200,[{id:programId,displayName:'Fixture Program',isActive:true}]);
      if(name==='teacher/lessons'){
       const from=Date.parse(url.searchParams.get('from')||''),to=Date.parse(url.searchParams.get('to')||'');
       return reply(res,200,lessonsFor(teacher).filter(r=>!Number.isFinite(from)||!Number.isFinite(to)||Date.parse(r.lessonAt)>=from&&Date.parse(r.lessonAt)<to));
      }
      if(name.startsWith('teacher/lessons/')&&!name.endsWith('/homework')){
       const lesson=lessonsFor(teacher).find(x=>name==='teacher/lessons/'+x.id);
       if(lesson)return reply(res,200,lesson);
      }
      if(pdfSamples.length&&name==='teacher/materials')return reply(res,200,teacher.side==='north'?pdfSamples.map((sample,i)=>({id:uuid(8000+i),fileId:uuid(8100+i),title:sample.title,fileName:sample.title+'.pdf',sizeBytes:sample.bytes.length,contentType:'application/pdf',url:'',createdAt:dayText(day),revision:1,folderId:null,canManage:true,canReuse:true})):[]);
      if(pdfSamples.length&&/^teacher\/files\/[^/]+\/content$/.test(name)){
       const index=pdfSamples.findIndex((sample,i)=>name==='teacher/files/'+uuid(8100+i)+'/content');
       if(teacher.side!=='north'||index<0)return reply(res,403);
       const sample=pdfSamples[index];if(sample.delay)await new Promise(r=>setTimeout(r,sample.delay));
       if(sample.status&&sample.status!==200)return reply(res,sample.status);
       res.writeHead(200,{'content-type':'application/pdf','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(sample.bytes);return;
      }
      // Legacy synthetic assignments deliberately have no pinned rubric.
      // New AI-specific fixtures override these reads with their own exact jobs.
      if(name==='teacher/homework/native/tasks/'+uuid(999)+'/rubrics'&&teacher.side==='north')
       return reply(res,200,{canPublish:false,items:[],latestVersion:0});
      const manualReview=/^teacher\/homework\/native\/assignments\/([a-f0-9-]{36})\/review$/i.exec(name);
      if(manualReview){
       const row=[...teacherWork(teacher,updated),...(teacher.side==='north'?[...contextWork,...(classStatistics?priorWork:[])]:[])].find(item=>item.id===manualReview[1]);
       return row?reply(res,200,{assignmentId:row.id,submissionId:row.submittedAt?row.id:null,rubricVersion:null,rubric:null,status:row.scorePercent!=null?'graded':row.submittedAt?'manual_only':'unsubmitted',available:false,request:null,decision:null}):reply(res,404,{code:'not_found'});
      }
      const attachmentRead=/^teacher\/homework\/native\/assignments\/([a-f0-9-]{36})\/attachments$/i.exec(name);
      if(attachmentRead){
       const row=[...teacherWork(teacher,updated),...(teacher.side==='north'?[...contextWork,...(classStatistics?priorWork:[])]:[])].find(item=>item.id===attachmentRead[1]);
       return row?reply(res,200,{assignmentId:row.id,submissionId:row.submittedAt?row.id:null,available:false,maxBytes:5242880,attachment:null}):reply(res,404,{code:'not_found'});
      }
      if(name==='teacher/homework/native/tasks')return reply(res,200,teacher.side==='north'?[{id:uuid(999),programId,title:'Fixture Library Template',prompt:'Fixture exact template content',createdAt:dayText(day)}]:[]);
      if(name==='teacher/homework/native/assignments')return reply(res,200,[...teacherWork(teacher,updated),
       ...(teacher.side==='north'?[...contextWork,...(classStatistics?priorWork:[])]:[])]);
      if(teacher.side==='north'&&name==='teacher/lessons/'+north.lessonId+'/homework')
       return reply(res,200,contextWork.filter(item=>item.lessonId===north.lessonId));
      if(name==='teacher/tuition-invoices')return reply(res,200,url.searchParams.get('summary')==='dashboard'?{day:url.searchParams.get('day'),total:0,items:[]}:[]);
      if(interactiveLibrary&&name==='teacher/interactive-lessons/catalog')return reply(res,200,[{id:'fixture-material',version:1,title:'Проверка чтения',path:'/fixture.html',launchReady:false}]);
      if(interactiveLibrary&&name==='teacher/interactive-lessons/sessions')return reply(res,200,[]);
      if(name==='teacher/interactive-lessons/practice-results')return reply(res,200,{enabled:false,truncated:false,rows:[]});
      if(name==='teacher/tests/attempts')return reply(res,200,[{membershipId:teacher.memberId,testId:'fixture-zero',topic:'Арифметика',taskNumber:1,correct:0,total:4,percent:0,completedAt:'2026-12-10T10:00:00Z',durationSeconds:60,moscowMonthKey:'2026-12'}]);
      if(name==='teacher/mocks/results')return reply(res,200,[{membershipId:teacher.memberId,mockId:'fixture-mock',mockDate:'2026-12-10',variantName:'Fixture Mock',score:40,primaryScore:16,maxPrimaryScore:32,scorePercent:50,gradeMark:null}]);
      if(name==='teacher/students/'+teacher.memberId+'/history')return reply(res,200,receipt(url.searchParams.get('source')==='mockTasks'?{total:1,items:[{id:uuid(172),membershipId:teacher.memberId,programId,source:'mockTasks',title:'Fixture Geometry',date:'2026-12-10',scorePercent:null,details:{mockId:'fixture-mock',taskNumber:17,isCorrect:false,answered:false,earnedPoints:0,maxPoints:3},attempts:null}]}:{}));
      if(name==='teacher/students/'+teacher.memberId+'/homework'||legacyPupil&&teacher.side==='north'&&name==='teacher/students/'+groupMateId+'/homework')return reply(res,200,receipt());
      if(name.startsWith('teacher/class-announcements/'))return reply(res,200,details.get(name)||[]);
      if(emptyReads.has(name)||/^teacher\/(lessons|classes|groups)\/[a-f0-9-]+\/homework$/i.test(name))return reply(res,200,[]);
     }
     if(method==='PATCH'&&name==='teacher/profile'){
      const input=await json();assert.equal(typeof input.displayName,'string');profiles.set(teacher.side,input.displayName);
      return reply(res,200,{role:teacher.role,workspace:teacher.side,displayName:input.displayName,email:teacher.side+'@example.invalid'});
     }
     if(method==='PATCH'&&name==='teacher/profile/settings/reminders'){
      const input=await json();assert.equal(typeof input.lessonReminders,'boolean');
      settings.set(teacher.side,{paymentRecipient:null,paymentBank:null,paymentUrl:null,...settings.get(teacher.side),...input});
      return reply(res,204);
     }
     if(method==='PATCH'&&name==='teacher/profile/settings/payment-details'){
      const input=await json();
      assert.equal(input.recipient,'Fixture Recipient');assert.equal(input.bank,'Fixture Bank');assert.equal(input.url,'https://bank.example.invalid/pay');
      settings.set(teacher.side,{lessonReminders:false,overdueInvoiceReminders:false,...settings.get(teacher.side),
       paymentRecipient:input.recipient,paymentBank:input.bank,paymentUrl:input.url});
      return reply(res,204);
     }
     if(method==='POST'&&name==='teacher/profile/settings/payment-details/clear'){
      settings.set(teacher.side,{lessonReminders:false,overdueInvoiceReminders:false,...settings.get(teacher.side),
       paymentRecipient:null,paymentBank:null,paymentUrl:null});
      return reply(res,204);
     }
     if(method==='POST'&&name==='teacher/homework/native/context-assignments'){
      const input=await json();assert.equal(teacher.side,'north');
      assert.deepEqual(input.membershipIds,[north.memberId]);assert.equal(input.taskId,uuid(999));
      assert.equal(input.deadlineHours,24);assert.equal(input.individualClassId,north.classId);assert.equal(input.groupClassId,undefined);
      assert.ok(input.lessonId===undefined||input.lessonId===north.lessonId,'unexpected selected lesson');
      assert.ok(!contextWork.some(row=>row.lessonId===(input.lessonId||null)),'duplicate assignment for scoped recipient');
      const row={...teacherWork(north,false)[0],id:uuid(987+contextWork.length),taskId:input.taskId,title:'Fixture Library Template',prompt:'Fixture exact template content',
       individualClassId:north.classId,groupClassId:null,lessonId:input.lessonId||null,submittedAt:null,scorePercent:null,answer:null,assignedAt:dayText(day)};
      contextWork.push(row);return reply(res,201,{items:[row]});
     }
     if(legacyPupil&&method==='POST'&&name==='teacher/homework/native/assignments'){
      const input=await json();assert.equal(teacher.side,'north');assert.deepEqual(input.membershipIds,[groupMateId]);assert.equal(input.taskId,uuid(999));assert.equal(input.deadlineHours,48);assert.equal(input.individualClassId,undefined);assert.equal(input.groupClassId,undefined);assert.equal(input.lessonId,undefined);return reply(res,201,{id:uuid(9992)});
     }
     if(method==='POST'&&name==='teacher/lessons/'+teacher.nextLessonId+'/correct'){
      const old=lessonsFor(teacher).find(row=>row.id===teacher.nextLessonId),input=await json();
      assert.equal(input.expectedRevision,old.revision);assert.equal(input.lessonAt,old.lessonAt);
      assert.equal(input.complete,false);assert.equal(input.participants.length,1);
      const participant=input.participants[0];
      assert.equal(participant.membershipId,teacher.memberId);assert.equal(participant.attendanceStatus,'Present');
      assert.equal(participant.durationMinutes,60);assert.equal(participant.topicComment,old.participants[0].topicComment);
      const row={...old,revision:'C'.repeat(64),participants:[{...old.participants[0],...participant}]};
      savedLessons.set(row.id,row);return reply(res,200,row);
     }
     if(method==='POST'&&name==='teacher/classes'&&teacher.side==='north'){
      const input=await json();assert.match(input.requestId,/^[a-f0-9-]{36}$/i);
      const old=classes.find(r=>r.requestId===input.requestId);
      if(old)return reply(res,200,old);
      const roster=input.studentMembershipId?{}:{studentMembershipId:null,studentName:null,programId:null,programName:null};
      const row={...individualFor(north),...roster,id:uuid(nextClass++),title:input.title,requestId:input.requestId,durationMinutes:input.durationMinutes,priceAmount:input.priceAmount,priceCurrency:input.priceCurrency,priceBasis:input.priceBasis};classes.push(row);return reply(res,201,row);
     }
     const classAction=/^teacher\/classes\/([a-f0-9-]+)\/(archive|restore|invitation(?:\/revoke)?)$/.exec(name);
     if(method==='POST'&&classAction&&teacher.side==='north'){
      const [,id,kind]=classAction,row=classes.find(r=>r.id===id);if(!row)return reply(res,404);
      const input=await json();assert.equal(input.expectedRevision,row.revision);
      if(kind==='invitation'){
       assert.equal(input.quickLink,true);
       if(row.studentMembershipId===null)assert.equal(input.programId,programId);
       else assert.equal(input.programId,undefined);
       row.invitationStatus='pending';row.invitationExpiresAt='2099-12-22T12:00:00Z';row.revision+=1;
       return reply(res,200,{code:'b'.repeat(64),expiresAt:row.invitationExpiresAt,revision:row.revision});
      }
      if(kind==='invitation/revoke'){
       assert.equal(row.invitationStatus,'pending');row.invitationStatus='revoked';row.invitationExpiresAt=null;row.revision+=1;
       return reply(res,200,{status:'revoked',revision:row.revision,acceptedAt:null});
      }
      row.isArchived=kind==='archive';row.revision+=1;return reply(res,200,row);
     }
    }
    failures.push(method+' '+name);
    return reply(res,501,{title:'Unexpected synthetic route'});
   }
   if(!path.startsWith(canonical))return reply(res,404);
   const asset=path.slice(canonical.length),isReact=asset.startsWith('react/');
   // Optional exact pinned OCR pack for synthetic canonical-role browser tests.
   // Worker scripts get the separate, fixed same-origin WASM CSP, not the page.
   if(asset.startsWith('ocr/')){
    const name=asset.slice('ocr/'.length),file=printedOcr?.files.get(name);
    if(method!=='GET'||!file||req.headers.authorization)return reply(res,404);
    await printedOcr.onAsset?.(name);
    res.writeHead(200,{'content-type':name.endsWith('.js')?'application/javascript':name.endsWith('.wasm')?'application/wasm':'application/octet-stream',
     'cache-control':'no-store','x-content-type-options':'nosniff',
     'content-security-policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'"});
    return res.end(file);
   }
   const name=isReact?asset.slice('react/'.length):asset;
   if(!/^[a-zA-Z0-9._-]+$/.test(name)||name.includes('..'))return reply(res,404);
   const suffix=name.split('.').at(-1);if(!mime[suffix])return reply(res,404);
   if(isReact&&!files.has(name))return reply(res,404);
   let file;try{file=await readFile(join(isReact?dist:platform,name));}catch(e){if(e.code==='ENOENT')return reply(res,404);throw e;}
   if(name==='teacher.html'||name==='student.html'){
    const role=name.split('.')[0];
    const raw=file.toString('utf8'),charset='<meta charset="utf-8">';
    assert.ok(raw.includes(charset)&&raw.includes(deployed));
    // Exact transform shape of HostedSignalRBoard; do not insert React JS here.
    let markers='<meta name="tas-board-hosted" content="'+origin+'"><meta name="tas-board-transport" content="signalr">';
    if(react)markers+='<meta name="tas-react-'+role+'" content="1">';
    if(react&&role==='teacher'&&interactiveLibrary)markers+='<meta name="tas-interactives" content="1">';
    if(react&&role==='teacher'&&printedOcr?.enabled)markers+='<meta name="tas-homework-printed-ocr" content="'+printedOcr.version+'">';
    file=raw.replaceAll(deployed,origin).replace(charset,charset+markers);
   }
   res.writeHead(200,{'content-type':mime[suffix],'cache-control':'no-store','x-content-type-options':'nosniff',
    'content-security-policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});
   res.end(file);
  }catch(error){failures.push((record?.path||'asset')+': '+String(error?.message||error));if(!res.headersSent)reply(res,500,{title:'Fixture contract mismatch'});else res.end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 return {origin,url:origin+canonical,requests,failures,manifest,dimensions,installNextData:()=>{updated=true;},setStudentLearning:(mode)=>{assert.ok(['ready','empty','error'].includes(mode));studentLearning=mode;},today:day,tomorrow,
  close:()=>new Promise(resolve=>server.close(resolve))};
}
