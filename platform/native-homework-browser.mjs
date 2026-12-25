import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { verifyDesignMotion } from './design-motion-browser.mjs';
import { verifyMobile } from './mobile-browser.mjs';
import { verifyTeacherHome } from './teacher-home-browser.mjs';
import { verifyRoster } from './teacher-students-browser.mjs';
import { verifyHomeworkReference } from './teacher-homework-browser.mjs';
import { verifyFinanceReference } from './teacher-finance-browser.mjs';
import { verifyUnifiedNavigation } from './teacher-navigation-browser.mjs';
import { calendarDay, calendarMonthReadKey, calendarReadKeys, homeLessonReadKey, calendarReadBounds, shiftCalendarMonth } from './teacher-calendar.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
const exec=promisify(execFile);
const auditOut=process.env.TAS_UX_ARTIFACTS;
async function auditRendered(page,label,fragment) {
  if(!process.env.TAS_IMPECCABLE || !auditOut) return;
  await mkdir(auditOut,{recursive:true});
  await page.bringToFront();
  try {
    const {stdout,stderr}=await exec(process.env.TAS_IMPECCABLE,['detect','--cdp','9222','--target',fragment,'--json'],{timeout:60000,maxBuffer:16*1024*1024});
    await writeFile(auditOut+'/'+label+'.json',stdout);
    if(stderr) console.log(stderr);
  } catch(error) {
    if(error.code!==2) throw error;
    await writeFile(auditOut+'/'+label+'.json',error.stdout);
    if(error.stderr) console.log(error.stderr);
  }
  console.log('Impeccable rendered scan: '+label);
}

const base = process.env.TAS_BROWSER_BASE || 'http://127.0.0.1:8766';
const programId = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const studentId = '33333333-3333-4333-8333-333333333333';
const programs = [{ id: programId, displayName: 'Synthetic language', isActive: true }];
const students = [{ membershipId: memberId, studentId, studentName: 'Test Student',
  programId, programName: 'Synthetic language', grade: '10', parentName: 'Synthetic parent',
  notes: 'Before edit' }];
const rosterMode=process.env.TAS_STUDENTS_ONLY==='1',hwMode=process.env.TAS_HOMEWORK_ONLY==='1',financeMode=process.env.TAS_FINANCE_ONLY==='1',navMode=process.env.TAS_NAVIGATION_ONLY==='1';
const rosterMember='55555555-5555-4555-8555-555555555555';
if(rosterMode||hwMode||financeMode||navMode){students[0].studentName='Тест TAS — Борис';students[0].programName='Профильная математика';students.push({...students[0],membershipId:rosterMember,studentId:'77777777-7777-4777-8777-777777777777',studentName:'Тест TAS — Анна'});}
const rosterGroups=(rosterMode||hwMode||financeMode||navMode)?[{id:'99999999-9999-4999-8999-999999999999',kind:'group',title:'Тест TAS — Алгебра',isArchived:false,capacity:4,members:students.map(s=>({...s,isApproved:true})),revision:1},{id:'88888888-8888-4888-8888-888888888888',kind:'group',title:'Архивная группа',isArchived:true,capacity:4,members:[],revision:1}]:[];
let createCount=0,hwTaskWrites=0,hwAssignAttempts=0,hwAssignWrites=0,hwRetryId='',hwGradeWrites=0,hwFailRead=hwMode;
let editCount = 0,navReadFail=navMode,navFolderWrites=0;
const navFolders=[],navClassId='12121212-1212-4212-8212-121212121212';
const tasks = [], assignments = [], statsClasses=[],navTests=[];let navClassRetryId='',inviteClassWrites=0,inviteLinkWrites=0;
const navStudentWorks=[];
const navPersonalBoard=(n,updatedAt)=>({id:'ca000000-0000-4000-8000-'+String(n).padStart(12,'0'),
  title:'Доска '+String(n).padStart(2,'0'),individualClassId:null,groupClassId:null,lessonId:null,hasPreview:false,updatedAt});
const navBoards=navMode?[navPersonalBoard(1,new Date().toISOString()),navPersonalBoard(2,new Date().toISOString()),
  {...navPersonalBoard(50,new Date().toISOString()),individualClassId:navClassId,title:'Связанная доска класса'}]:[];
if(navMode)tasks.push({id:'13131313-1313-4313-8313-131313131313',programId,title:'Логарифмические неравенства',prompt:'Решите пять примеров',createdAt:new Date().toISOString()});
const lessons = [{
  id: '44444444-4444-4444-8444-444444444444',
  lessonAt: new Date(Date.now() - 86400000).toISOString(),
  revision: 'A'.repeat(64),
  participants: [{ membershipId: memberId, studentId, programId, attendanceStatus: 'Present',
    durationMinutes: 60, taskNumbers: null, topicComment: 'Synthetic lesson' }]
}];
if(process.env.TAS_HOME_ONLY==='1') lessons.push({id:'55555555-5555-4555-8555-555555555555',title:'Тест TAS — Алгебра',lessonAt:new Date().toISOString(),participants:[{membershipId:memberId,durationMinutes:60,attendanceStatus:'Unknown'}]});
const homeInvoices=(process.env.TAS_HOME_ONLY==='1'||rosterMode||financeMode)?[{id:'66666666-6666-4666-8666-666666666666',membershipId:memberId,studentName:'Тест TAS — Анна',description:'Синтетический счёт',amount:1000,paid:0,dueOn:'2020-01-01'}]:[];
const financePayments=[];let financeReadFail=financeMode,financeWrites=0,financeWriteAttempts=0,financeRetryId='';
if(financeMode){homeInvoices[0].paid=400;financePayments.push({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',amount:400,receivedOn:calendarDay(),note:'Начальная оплата'});}
let correctedCount = 0;
let submissionCount = 0, gradingCount = 0, failSubmissionRefresh = false;
const calendarOld=process.env.TAS_CALENDAR_ONLY==='1'?{...structuredClone(lessons[0]),id:'55555555-5555-4555-8555-555555555555',lessonAt:'2020-01-01T10:00:00Z'}:null;
if(calendarOld) lessons.push(calendarOld);
const catalogMode=process.env.TAS_LIBRARY_CATALOG_ONLY==='1';
const catalogFixtures=Array.from({length:19},(_,i)=>({id:'c0000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),title:'Материал '+String(i+1).padStart(2,'0'),url:'https://example.invalid/'+i,createdAt:new Date(Date.UTC(2026,0,i+1)).toISOString(),revision:1,folderId:null,canManage:true,canReuse:true}));
const catalogRequests=[];
const mixedFixtures=Array.from({length:3},(_,i)=>({id:'d0000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),programId,title:'Шаблон '+(i+1),prompt:'Синтетическое задание',createdAt:new Date(Date.UTC(2026,0,i+5)).toISOString()}));
const teacherReads = [];
const homeSummaryReads=[];
const teacherLessonReads = [];
let miniCalendarReadGate=null;
const sameCalendarRange=(url,range)=>Date.parse(url.searchParams.get('from'))===range.from&&Date.parse(url.searchParams.get('to'))===range.to;
const readTotal = () => teacherReads.length;
const setTextArea = (locator, value) => locator.evaluate((input, next) => {
  input.value = next;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}, value);
const browser = await chromium.launch({ headless: true, executablePath:process.env.CHROMIUM_PATH||undefined, ...(process.env.TAS_IMPECCABLE?{args:['--remote-debugging-port=9222','--remote-debugging-address=127.0.0.1']}: {}) });

async function loginStudent(page, { password = 'synthetic-password', touch = false } = {}) {
  await page.locator('#inviteAuth').waitFor();
  assert.equal(await page.locator('#loginForm, #inviteUseLegacy, #login [name=workspace], #login [name=code]').count(), 0);
  assert.equal(await page.locator('#inviteSwitch').isVisible(), false);
  await page.locator('#inviteLogin').fill('synthetic.student');
  await page.locator('#invitePassword').fill(password);
  const submit = page.locator('#inviteSubmit');
  if (touch) await submit.tap();
  else await submit.click();
}

async function mockApi(page) {
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1/', '');
    const headers = { 'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = request.postDataJSON?.() ?? {};
    const send = (value, status = 200) => route.fulfill({ status,
      contentType: 'application/json', headers, body: JSON.stringify(value) });
    if(navMode&&path==='teacher-sessions/current')return send(null,401);
    if(navMode&&path==='teacher/board-prototype/boards'&&request.method()==='GET'){
      assert.equal(new URL(request.url()).searchParams.get('personal'),'true');return send(navBoards);
    }
    if(navMode&&path==='teacher/library-folders'&&request.method()==='POST'){assert.equal(body.title,'Тестовая папка');navFolderWrites++;navFolders.push({id:'14141414-1414-4414-8414-141414141414',title:body.title,revision:1});return send(navFolders[0],201);}
    if(navMode&&path==='teacher/tests/history'&&request.method()==='GET'&&navReadFail){navReadFail=false;await new Promise(resolve=>setTimeout(resolve,850));return send({title:'Synthetic results read failure'},503);}
    if (path === 'teacher-sessions' && request.method() === 'POST')
      return send({ accessToken: 'teacher-test-token', workspace: 'synthetic', expiresAt: new Date(Date.now() + 300000).toISOString() });
    if (path === 'student-sessions/login' && request.method() === 'POST') {
      assert.deepEqual(Object.keys(body).sort(), ['login', 'password', 'persistent']);
      assert.equal(body.login, 'synthetic.student');
      assert.equal(body.persistent, false);
      if (body.password === 'incorrect') return send({ title: 'Invalid synthetic login' }, 401);
      assert.equal(body.password, 'synthetic-password');
      return send({ accessToken: 'student-test-token', tokenType: 'Bearer', expiresAt: new Date(Date.now() + 300000).toISOString(),
        student: { id: studentId, displayName: 'Test Student', programId, workspaceId: '66666666-6666-4666-8666-666666666666' } });
    }
    if(financeMode&&path==='teacher/tuition-invoices/'+homeInvoices[0].id+'/payments'){
      if(request.method()==='GET'){if(financeReadFail){financeReadFail=false;return send({title:'Synthetic payment read failure'},503);}return send(financePayments);}
      if(request.method()==='POST'){financeWriteAttempts++;assert.equal(body.amount,200);assert.equal(body.receivedOn,calendarDay());assert.equal(body.note,'Тест оплаты');assert.ok(body.requestId);if(financeWriteAttempts===1){financeRetryId=body.requestId;return send({title:'Synthetic uncertain payment'},503);}assert.equal(body.requestId,financeRetryId);const payment={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',amount:body.amount,receivedOn:body.receivedOn,note:body.note};financePayments.push(payment);homeInvoices[0].paid+=body.amount;financeWrites++;return send(payment,201);}
    }
    if(path==='teacher/students'&&request.method()==='POST'){
      createCount++;return send({title:'Ученики регистрируются по ссылке из класса.'},405);
    }
    if(path==='teacher/classes'&&request.method()==='POST'){
      assert.equal(body.studentMembershipId,undefined);assert.ok(body.requestId);
      assert.equal(createCount,0,'teacher did not create an enrollment');
      if(navMode){
        assert.equal(body.title,'Класс по приглашению');
        if(!navClassRetryId){navClassRetryId=body.requestId;return send({title:'Synthetic class retry'},503);}
        assert.equal(body.requestId,navClassRetryId);
      }else if(process.env.TAS_MOBILE_ONLY==='1'){
        assert.match(body.title,/^Мобильный класс по приглашению (320|375|390)$/);
      }else assert.equal(body.title,'Класс по приглашению для проверки форм');
      assert.ok(!statsClasses.some(item=>item.title===body.title),'no duplicate pending class');
      const item={id:navMode?'ffffffff-ffff-4fff-8fff-ffffffffffff':crypto.randomUUID(),title:body.title,studentMembershipId:null,studentName:null,programId:null,programName:null,isArchived:false,revision:1,coverStyle:'lavender'};
      inviteClassWrites++;statsClasses.push(item);return send(item,201);
    }
    const inviteClass=statsClasses.find(row=>row.studentMembershipId===null&&path==='teacher/classes/'+row.id+'/invitation');
    if(inviteClass&&request.method()==='POST'){
      assert.deepEqual(body,{expectedRevision:1,quickLink:true,programId});
      assert.equal(createCount,0,'the invite write did not create an enrollment');
      assert.equal(inviteClass.revision,1,'no duplicate invitation issue');
      inviteLinkWrites++;inviteClass.revision=2;inviteClass.invitationStatus='pending';inviteClass.invitationExpiresAt=new Date(Date.now()+300000).toISOString();
      return send({code:'f'.repeat(64),expiresAt:inviteClass.invitationExpiresAt,revision:2},201);
    }
    if (path === 'teacher/students/' + memberId + '/edit' && request.method() === 'POST') {
      assert.equal(body.expectedStudentName, 'Test Student');
      assert.equal(body.expectedProfile.grade, '10');
      assert.equal(body.studentName, 'Renamed Student');
      assert.equal(body.profile.grade, '11');
      assert.equal(body.profile.notes, 'After edit');
      students[0] = { ...students[0], studentName: body.studentName, ...body.profile };
      editCount++;
      return send(students[0]);
    }
    if (path === 'teacher/lessons/' + lessons[0].id + '/correct' && request.method() === 'POST') {
      assert.equal(body.expectedRevision, 'A'.repeat(64));
      assert.deepEqual(body.participants.map(x => x.membershipId), [memberId]);
      assert.equal(body.participants[0].durationMinutes, 75);
      assert.equal(body.participants[0].attendanceStatus, 'Absent');
      assert.equal(body.participants[0].topicComment, 'Corrected lesson');
      assert.ok(body.requestId);
      lessons[0].lessonAt = body.lessonAt;
      lessons[0].participants[0] = { ...lessons[0].participants[0], ...body.participants[0] };
      lessons[0].revision = 'B'.repeat(64);
      correctedCount++;
      return send(lessons[0]);
    }
    if(hwMode&&path==='teacher/homework/native/tasks'&&request.method()==='POST'){
      assert.equal(body.programId,programId);assert.equal(body.title,'Тест TAS — Линейное уравнение');assert.match(body.prompt,/https:\/\/example.org\/task/);assert.match(body.prompt,/Задание 2/);assert.ok(body.requestId);hwTaskWrites++;const task={id:crypto.randomUUID(),programId,title:body.title,prompt:body.prompt};tasks.push(task);return send(task,201);
    }
    if(hwMode&&['teacher/homework/native/assignments','teacher/homework/native/context-assignments'].includes(path)&&request.method()==='POST'){
      hwAssignAttempts++;assert.equal(body.taskId,tasks[0].id);assert.ok(body.requestId);if(hwAssignAttempts===1){hwRetryId=body.requestId;return send({title:'Synthetic uncertain send'},503);}if(hwAssignAttempts===2)assert.equal(body.requestId,hwRetryId);
      if(path.includes('context-')){assert.equal(body.groupClassId,rosterGroups[0].id);assert.deepEqual(body.membershipIds.sort(),[memberId,rosterMember].sort());}else assert.deepEqual(body.membershipIds,[memberId]);
      assert.equal(body.deadlineHours,24);const batchId=crypto.randomUUID();const rows=body.membershipIds.map(id=>({id:crypto.randomUUID(),taskId:body.taskId,membershipId:id,programId,title:tasks[0].title,prompt:tasks[0].prompt,assignedAt:new Date().toISOString(),deadlineAt:new Date(Date.now()+86400000).toISOString(),answer:null,submittedAt:null,scorePercent:null,...(body.groupClassId?{groupClassId:body.groupClassId,assignmentBatchId:batchId}:{})}));assignments.push(...rows);hwAssignWrites++;return send(rows.map(x=>x.id),201);
    }
    if(hwMode&&path==='teacher/homework/native/grades'&&request.method()==='POST'){const x=assignments.find(x=>x.id===body.assignmentId);assert.ok(x?.submittedAt);assert.equal(body.scorePercent,85);assert.equal(body.feedback,'Хорошо');x.scorePercent=body.scorePercent;x.teacherFeedback=body.feedback;hwGradeWrites++;return send(x,201);}
    if(hwMode&&path==='teacher/homework/native/assignments'&&request.method()==='GET'&&hwFailRead){hwFailRead=false;return send({title:'Synthetic read failure'},503);}
    if (path === 'teacher/homework/native/tasks' && request.method() === 'POST') {
      assert.equal(body.programId, programId);
      assert.equal(body.title, 'Explain the rule');
      assert.equal(body.prompt, 'Write an explanation with an example.');
      assert.ok(body.requestId);
      const task = { id: crypto.randomUUID(), programId, title: body.title, prompt: body.prompt,
        createdAt: new Date().toISOString() };
      tasks.push(task);
      return send(task, 201);
    }
    if (path === 'teacher/homework/native/assignments' && request.method() === 'POST') {
      assert.equal(body.taskId, tasks[0]?.id);
      assert.deepEqual(body.membershipIds, [memberId]);
      assert.equal(body.deadlineHours, 24);
      assert.ok(body.requestId);
      const assignment = { id: crypto.randomUUID(), taskId: body.taskId, membershipId: memberId,
        programId, title: tasks[0].title, prompt: tasks[0].prompt,
        assignedAt: new Date().toISOString(), deadlineAt: new Date(Date.now() + 86400000).toISOString(),
        answer: null, submittedAt: null, scorePercent: null, teacherFeedback: null, gradedAt: null };
      assignments.push(assignment);
      return send([assignment.id], 201);
    }
    if (path === 'teacher/homework/native/grades' && request.method() === 'POST') {
      assert.equal(body.assignmentId, assignments[0]?.id);
      assert.equal(body.scorePercent, 85);
      assert.equal(body.feedback, 'Well explained');
      assert.ok(body.requestId);
      assignments[0].scorePercent = body.scorePercent;
      assignments[0].teacherFeedback = body.feedback;
      assignments[0].gradedAt = new Date().toISOString();
      gradingCount++;
      return send({ id: assignments[0].id, scorePercent: body.scorePercent,
        teacherFeedback: body.feedback, gradedAt: assignments[0].gradedAt }, 201);
    }
    if (path === 'homework/native/submissions' && request.method() === 'POST') {
      assert.equal(body.assignmentId, assignments[0]?.id);
      assert.equal(body.answer, 'My explanation');
      assert.ok(body.submissionId);
      assignments[0].answer = body.answer;
      assignments[0].submittedAt = new Date().toISOString();
      submissionCount++;
      failSubmissionRefresh = true;
      return send({ id: assignments[0].id, submittedAt: assignments[0].submittedAt }, 201);
    }
    if (request.method() === 'GET' && path === 'homework/native/assignments' && failSubmissionRefresh) {
      failSubmissionRefresh = false;
      return send({ title:'Synthetic refresh failure' }, 503);
    }
    if (request.method() === 'GET') {
      if (path.startsWith('teacher/')) teacherReads.push(path);
      if (path==='teacher/lessons') {
        const url=new URL(request.url());
        teacherLessonReads.push(url);
        if(miniCalendarReadGate&&sameCalendarRange(url,miniCalendarReadGate)){
          const {wait}=miniCalendarReadGate;
          miniCalendarReadGate=null;
          await wait;
          return send({title:'Synthetic mini-calendar failure'},503);
        }
      }
      const summaryUrl=new URL(request.url());
      if(['teacher/students','teacher/tuition-invoices'].includes(path)&&summaryUrl.searchParams.has('summary')){
        homeSummaryReads.push(summaryUrl);
        if(process.env.TAS_HOME_ONLY==='1'&&process.env.TAS_HOME_LEGACY!=='1'){
          if(path==='teacher/students')return send(students.map(({membershipId,studentName})=>({membershipId,studentName})));
          return send({day:summaryUrl.searchParams.get('day'),total:1,items:[{membershipId:memberId,name:homeInvoices[0].studentName,amount:1000}]});
        }
      }
      if(catalogMode&&path==='teacher/materials'){
        const u=new URL(request.url());catalogRequests.push(u);
        const rows=[...catalogFixtures].reverse();
        if(!u.searchParams.has('catalog'))return send(rows);
        if(u.searchParams.has('mixed')){
          const combined=[...rows.map(m=>({kind:'material',row:m})),...mixedFixtures.map(t=>({kind:'task',row:t}))]
            .sort((a,b)=>Date.parse(b.row.createdAt)-Date.parse(a.row.createdAt)||(a.kind+':'+a.row.id).localeCompare(b.kind+':'+b.row.id));
          const start=Number(u.searchParams.get('cursor')||0),page=combined.slice(start,start+8);
          return send({mixedVersion:1,items:page.filter(x=>x.kind==='material').map(x=>x.row),tasks:page.filter(x=>x.kind==='task').map(x=>x.row),
            order:page.map(x=>x.kind+':'+x.row.id),nextCursor:start+8<combined.length?String(start+8):null,totals:[{folderId:null,isFile:false,count:rows.length,usedBytes:0}],taskCount:mixedFixtures.length});
        }
        const start=Number(u.searchParams.get('cursor')||0),items=rows.slice(start,start+8);
        return send({items,nextCursor:start+8<rows.length?String(start+8):null,totals:[{folderId:null,isFile:false,count:rows.length,usedBytes:0}]});
      }
      if(catalogMode&&path==='teacher/homework/native/tasks')return send(mixedFixtures);
      const reads = {
        'teacher/classes': navMode?[{id:navClassId,title:'ЕГЭ · Индивидуальное обучение',studentMembershipId:memberId,studentName:students[0].studentName,programId,programName:students[0].programName,isArchived:false,revision:1,coverStyle:'lavender'},...statsClasses]:statsClasses,
        'teacher/groups': rosterGroups,
        'teacher/schedule-rules': [],
        'teacher/students': students,
        'teacher/programs': programs,
        'teacher/lessons': lessons,
        'teacher/homework/catalog': [],
        'teacher/homework/assignments': [],
        'teacher/homework/submissions': [],
        'teacher/homework/native/tasks': tasks,
        'teacher/homework/native/assignments': assignments,
        'teacher/subscriptions': [],
        'teacher/profile': {workspace:'synthetic',role:'owner',displayName:'Тестовый преподаватель',email:'teacher@example.invalid'},
        'teacher/tuition-invoices': homeInvoices,
        'teacher/recordings': [],
        'teacher/library-folders': navFolders,
        'teacher/materials': [],
        'teacher/class-materials': [],
        'teacher/lesson-materials': [],
        'teacher/class-topics': [],
        'teacher/topic-materials': [],
        'teacher/topic-tasks': [],
        'teacher/mocks/sessions': [],
        'teacher/interactive-lessons/practice-results': {enabled:false,truncated:false,rows:[]},
        'teacher/profile/settings': {lessonReminders:false,overdueInvoiceReminders:false,paymentRecipient:null,paymentBank:null,paymentUrl:null},
        'teacher/tests/history': navMode?[{membershipId:memberId,testId:'synthetic-log',topicName:'Логарифмы',taskNumber:15,testDate:calendarDay(),scorePercent:85},...navTests]:[],
        'teacher/tests/attempts': navMode?[{membershipId:memberId,testId:'synthetic-live',topic:'Тригонометрия',taskNumber:13,completedAt:new Date().toISOString(),correct:8,total:10,percent:80}]:[],
        'teacher/mocks/results': navMode?[{membershipId:memberId,mockId:'synthetic-mock',variantName:'Пробник №1',mockDate:calendarDay(),primaryScore:22,maxPrimaryScore:32,scorePercent:69}]:[],
        'files': [],
        'recordings': [],
        'homework/native/assignments': navMode?navStudentWorks:assignments
      };
      if (Object.hasOwn(reads, path)) return send(reads[path]);
    }
    throw new Error(`Unexpected browser API request: ${request.method()} ${path}`);
  });
}

try {
  const teacher = await browser.newPage({ viewport: { width: 1348, height: 926 }, deviceScaleFactor: 1, ...(process.env.TAS_MOBILE_ONLY==='1'||navMode?{hasTouch:true}: {}) });
  const student = await browser.newPage({ viewport: { width: 1348, height: 926 }, deviceScaleFactor: 1, ...(process.env.TAS_MOBILE_ONLY==='1'?{hasTouch:true}: {}) });
  await mockApi(teacher);
  await mockApi(student);
  if(navMode){await teacher.addInitScript(origin=>{window.__TAS_ISOLATED_BOARD_RELAY=origin;},base);await teacher.route(base+'/platform/teacher.html',async route=>{const r=await route.fetch();const html=(await r.text()).replace("const API = 'https://arthur200014-testing-hosting-8c4e.twc1.net';","const API = location.origin;");await route.fulfill({response:r,body:html});});}
  await teacher.goto(base + '/platform/teacher.html');
  await teacher.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await teacher.locator('#loginForm [name="password"]').fill('synthetic-password');
  await teacher.locator('#loginForm button[type="submit"]').click();
  await teacher.locator('#app:not([hidden])').waitFor();
  await teacher.locator('#notice').waitFor({ state: 'hidden' });
  if(navMode){await verifyUnifiedNavigation({teacher,student,loginStudent,base,auditRendered,folderWrites:()=>navFolderWrites,seedStats:()=>{const at=new Date(Date.now()-1000).toISOString();for(let i=0;i<14;i++){const uid='a0000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),cid='b0000000-0000-4000-8000-'+String(i+1).padStart(12,'0');const pupil={...students[0],membershipId:uid,studentId:uid,studentName:'Ученик '+String(i+1).padStart(2,'0')};students.push(pupil);statsClasses.push({id:cid,title:'Класс '+String(i+1).padStart(2,'0'),studentMembershipId:uid,studentName:pupil.studentName,programId,programName:pupil.programName,isArchived:false,revision:1});lessons.push({id:'stat-lesson-'+i,individualClassId:cid,lessonAt:at,participants:[{membershipId:uid,attendanceStatus:i%3?'Present':'Absent',durationMinutes:60}]});assignments.push({id:'stat-task-'+i,membershipId:uid,individualClassId:cid,assignedAt:at,deadlineAt:at,submittedAt:i%3?at:null});if(i<4)rosterGroups[0].members.push({...pupil,isApproved:true});}const group=rosterGroups[0];lessons.push({id:'stat-group-lesson',groupClassId:group.id,lessonAt:at,participants:group.members.map((m,i)=>({membershipId:m.membershipId,attendanceStatus:i? 'Present':'Absent',durationMinutes:60}))});},seedCollections:()=>{const at=new Date().toISOString();for(let i=0;i<13;i++){navBoards.push(navPersonalBoard(i+3,at));const id='c0000000-0000-4000-8000-'+String(i+1).padStart(12,'0');tasks.push({id,programId,title:'Материал '+(i+1),prompt:'Решите задачу',createdAt:at});homeInvoices.push({id,membershipId:memberId,studentName:students[0].studentName,description:'Счёт '+(i+1),amount:1000,paid:0,dueOn:'2020-01-01'});navTests.push({membershipId:memberId,testId:'page-'+i,topicName:'Тест '+i,taskNumber:15,testDate:calendarDay(),scorePercent:i});}},seedMoreStudentWorks:()=>{for(let i=0;i<8;i++)navStudentWorks.push({id:'nav-extra-'+i,title:'Задание '+i,prompt:'Решите задачу',assignedAt:new Date().toISOString(),deadlineAt:new Date(Date.now()+86400000*(i+2)).toISOString()});},seedStudentWorks:()=>{const now=Date.now();const task=(id,title,offset,submitted=false)=>({id,title,prompt:'Решите задачу',assignedAt:new Date(now-172800000).toISOString(),deadlineAt:new Date(now+offset).toISOString(),submittedAt:submitted?new Date(now-86400000).toISOString():null,answer:submitted?'Решение':null,scorePercent:submitted?85:null,gradedAt:submitted?new Date(now-3600000).toISOString():null,teacherFeedback:submitted?'Хорошая работа':null});navStudentWorks.push(task('nav-overdue','Просроченная работа',-3600000),task('nav-next','Следующая работа',86400000),task('nav-graded','Проверенная работа',-86400000,true));}});} else if(rosterMode) {
    await verifyRoster({teacher}); assert.equal(createCount,0,'no manual student creation request');
  } else if(financeMode){
    await verifyFinanceReference({teacher,invoice:homeInvoices[0],counts:()=>({financeWrites,financeWriteAttempts}),auditRendered});
  } else if(hwMode){
    await verifyHomeworkReference({teacher,student,loginStudent,base,memberId,rosterGroups,assignments,tasks,counts:()=>({hwTaskWrites,hwAssignAttempts,hwAssignWrites,hwGradeWrites}),auditRendered});
  } else if(catalogMode) {
    await teacher.locator('[data-view="library"]').click();
    await teacher.locator('[data-library-cursor="1"]').waitFor();
    const libraryMarker=async()=>{if(process.env.TAS_SA06_LIBRARY)for(const m of ['results','folder-header','folders'])assert.equal(await teacher.locator('[data-sa06-library-'+m+'="1"]').count(),process.env.TAS_SA06_LIBRARY==='enabled'?1:0);};await libraryMarker();
    assert.match(await teacher.locator('#libraryResults').innerText(),/Найдено: 22/);
    assert.ok(catalogRequests.every(u=>u.searchParams.has('mixed')));
    await teacher.locator('[data-library-cursor="1"]').click();
    await teacher.locator('[data-library-cursor="-1"]:not(:disabled)').waitFor();
    assert.equal(await teacher.locator('[data-library-entry]').count(),8);
    await teacher.locator('[data-library-folder="unfiled"]').waitFor();
    await teacher.locator('[data-library-folder="unfiled"]').click();
    await teacher.locator('[data-library-cursor="1"]').waitFor();
    assert.equal(await teacher.locator('[data-library-entry]').count(),8);
    assert.match(await teacher.locator('#libraryResults').innerText(),/Найдено: 19/);
    const first=await teacher.locator('[data-library-entry]').evaluateAll(nodes=>nodes.map(n=>n.dataset.libraryEntry));
    await teacher.locator('[data-library-cursor="1"]').click();
    await teacher.locator('[data-library-cursor="-1"]:not(:disabled)').waitFor();
    const second=await teacher.locator('[data-library-entry]').evaluateAll(nodes=>nodes.map(n=>n.dataset.libraryEntry));
    assert.equal(second.length,8);assert.ok(second.every(id=>!first.includes(id)));
    await teacher.locator('[data-library-cursor="1"]').click();
    await teacher.locator('[data-library-cursor="1"]:disabled').waitFor();
    assert.equal(await teacher.locator('[data-library-entry]').count(),3);
    await teacher.locator('[data-library-cursor="-1"]').click();
    await teacher.locator('[data-library-cursor="1"]:not(:disabled)').waitFor();
    assert.deepEqual(await teacher.locator('[data-library-entry]').evaluateAll(nodes=>nodes.map(n=>n.dataset.libraryEntry)),second);
    await teacher.locator('#librarySearch').fill('Материал 01');
    await teacher.locator('[data-library-entry]').waitFor();
    assert.equal(await teacher.locator('[data-library-entry]').count(),1);await libraryMarker();
    assert.equal(await teacher.locator('#librarySearch').evaluate(e=>e===document.activeElement),true);
    await teacher.locator('[data-library-preview]').click();
    await teacher.locator('#libraryRenameForm').waitFor({state:'attached'});await libraryMarker();
    assert.ok(catalogRequests.some(u=>u.searchParams.get('cursor')==='8'));
    assert.ok(catalogRequests.some(u=>!u.search));
    console.log('PASS: material cursor UI, exact counts, previous/next, complete search and preview fallback');
  } else if(process.env.TAS_CALENDAR_ONLY==='1') {
    // Mock API deliberately ignores query parameters (previous API version).
    // Keep a very old row available to the journal but not the visible calendar.
    const old=calendarOld;
    const begin=teacherLessonReads.length;
    await teacher.locator('[data-view="lessons"]').click();
    await teacher.locator('[data-calendar-new]').waitFor();
    await teacher.locator('#notice').waitFor({state:'hidden'});
    const initial=teacherLessonReads.slice(begin);
    assert.ok(initial.length>0&&initial.every(u=>u.searchParams.has('from')&&u.searchParams.has('to')));
    const firstRange=initial[0].searchParams.get('from');
    await teacher.locator('[data-calendar-mode="month"]').click();
    if(process.env.TAS_SA06_CALENDAR==='enabled'){
      const grid=teacher.locator('[data-sa06-month="1"]');
      await grid.waitFor();
      assert.equal(await grid.locator('[data-calendar-month-day]').count(),42);
      assert.equal(await grid.locator('[aria-current="date"]').count(),1);
    }
    const moved=teacher.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/v1/teacher/lessons'&&u.searchParams.has('from')&&u.searchParams.get('from')!==firstRange;});
    await teacher.locator('[data-calendar-shift="1"]').click();await moved;
    await teacher.locator('#notice').waitFor({state:'hidden'});
    await teacher.locator('[data-calendar-today]').click();await teacher.locator('#notice').waitFor({state:'hidden'});
    await teacher.locator('[data-calendar-mode="day"]').click();await teacher.locator('#notice').waitFor({state:'hidden'});
    const date=calendarDay(lessons[0].lessonAt);
    await teacher.locator('#calendarDate').fill(date);await teacher.locator('#calendarDate').dispatchEvent('change');
    await teacher.locator('.calendar-day [data-edit-lesson="'+lessons[0].id+'"]').waitFor();
    if(process.env.TAS_SA06_CALENDAR==='enabled')assert.equal(await teacher.locator('[data-sa06-day="1"]').count(),1);
    if(process.env.TAS_SA06_CALENDAR==='fallback')assert.equal(await teacher.locator('[data-sa06-day],[data-sa06-month],[data-sa06-week]').count(),0);
    assert.equal(await teacher.locator('.calendar-day [data-edit-lesson="'+old.id+'"]').count(),0);
    await teacher.locator('.calendar-history summary').click();
    await teacher.locator('.calendar-history [data-edit-lesson="'+lessons[0].id+'"]').waitFor();
    await teacher.locator('.calendar-history [data-edit-lesson="'+old.id+'"]').waitFor();
    // Full history may already have been fetched by the home screen.
    const before=teacherLessonReads.length;
    await teacher.locator('.calendar-history [data-edit-lesson="'+lessons[0].id+'"]').click();
    await teacher.locator('#lessonCorrectionForm [name="durationMinutes"]').fill('75');
    await teacher.locator('#lessonCorrectionForm [name="attendanceStatus"]').selectOption('Absent');
    await teacher.locator('#lessonCorrectionForm [name="topicComment"]').fill('Corrected lesson');
    await teacher.locator('#lessonCorrectionForm button[type="submit"]').click();
    await teacher.locator('.calendar-history').getByText('Test Student · Absent').waitFor();
    const after=teacherLessonReads.slice(before);
    assert.equal(after.filter(u=>!u.search).length,1);
    assert.equal(after.filter(u=>u.searchParams.has('from')&&u.searchParams.has('to')).length,calendarReadKeys(date).length);
    assert.equal(correctedCount,1);

    const visibleLesson=teacher.locator('.calendar-reference-main [data-edit-lesson="'+lessons[0].id+'"]');
    const miniStatus=teacher.locator('[data-calendar-mini-status]');
    await visibleLesson.waitFor();
    const nextMini=shiftCalendarMonth(date,1);
    const range=calendarReadBounds(calendarMonthReadKey(nextMini));
    let release;
    const wait=new Promise(resolve=>{release=resolve;});
    miniCalendarReadGate={...range,wait};
    const matchingRead=event=>{
      const url=new URL(event.url());
      return url.pathname==='/api/v1/teacher/lessons'&&sameCalendarRange(url,range);
    };
    const requested=teacher.waitForRequest(matchingRead);
    try {
      await teacher.locator('[data-calendar-mini-shift="1"]').click();
      await requested;
      assert.equal(await visibleLesson.isVisible(),true,'the current lesson stays visible during an auxiliary read');
      await miniStatus.filter({hasText:'Загружаем события'}).waitFor();
    } finally {release();}
    await miniStatus.filter({hasText:'Не удалось загрузить события'}).waitFor();
    assert.equal(await visibleLesson.isVisible(),true,'an auxiliary failure must not hide the main calendar');
    assert.equal(await teacher.locator('#calendarDate').inputValue(),date);
    await teacher.locator('#refresh').click();
    await miniStatus.waitFor({state:'detached'});
    assert.equal(await visibleLesson.isVisible(),true);
    console.log('PASS: bounded calendar, old API compatibility, full journal, write invalidation and independent mini-calendar failure/retry');
  } else if(process.env.TAS_HOME_ONLY==='1') {
    const {from,to}=calendarReadBounds(homeLessonReadKey());
    assert.equal(teacherLessonReads.length,1);
    assert.equal(teacherLessonReads[0].searchParams.get('from'),new Date(from).toISOString());
    assert.equal(teacherLessonReads[0].searchParams.get('to'),new Date(to).toISOString());
    assert.equal(homeSummaryReads.length,2);
    assert.ok(homeSummaryReads.every(u=>u.searchParams.get('summary')==='dashboard'));
    assert.equal(homeSummaryReads.find(u=>u.pathname.endsWith('tuition-invoices')).searchParams.get('day'),calendarDay());
    await verifyTeacherHome({teacher});
  } else if(process.env.TAS_MOBILE_ONLY==='1') {
    await verifyMobile({teacher,student,loginStudent,browser,base});
    assert.equal(inviteClassWrites,3);assert.equal(inviteLinkWrites,3);assert.equal(createCount,0,'no teacher learner write at any width');
  } else if(process.env.TAS_MOTION_ONLY==='1') {
    await verifyDesignMotion({teacher,student,loginStudent,browser,base});
  } else {
  await teacher.locator('[data-view="students"]').click();
  await teacher.locator('[data-roster-student="'+memberId+'"]').hover();
  await teacher.locator('[data-edit-student="' + memberId + '"]').click();
  await teacher.locator('#studentEditForm [name="studentName"]').fill('Renamed Student');
  await teacher.locator('#studentEditForm [name="grade"]').fill('11');
  await setTextArea(teacher.locator('#studentEditForm [name="notes"]'), 'After edit');
  const readsBeforeEdit = readTotal();
  await teacher.locator('#studentEditForm button[type="submit"]').click();
  await teacher.locator('#studentRows').getByText('Renamed Student').waitFor({ state: 'attached' });
  assert.equal(editCount, 1);
  assert.deepEqual(teacherReads.slice(readsBeforeEdit).sort(), ['teacher/classes','teacher/groups','teacher/students']);
  await teacher.locator('[data-view="lessons"]').click();
  await teacher.locator('.calendar-history summary').click();
  await teacher.getByRole('button', { name: 'Исправить', exact: true })
    .and(teacher.locator('[data-edit-lesson="' + lessons[0].id + '"]')).click();
  await teacher.locator('#lessonCorrectionForm [data-correct-participant] input[name="durationMinutes"]').fill('75');
  await teacher.locator('#lessonCorrectionForm [data-correct-participant] select[name="attendanceStatus"]').selectOption('Absent');
  await setTextArea(teacher.locator('#lessonCorrectionForm [data-correct-participant] textarea[name="topicComment"]'), 'Corrected lesson');
  const readsBeforeCorrection = readTotal(), lessonReadsBeforeCorrection=teacherLessonReads.length;
  await teacher.locator('#lessonCorrectionForm button[type="submit"]').click();
  await teacher.locator('#content').getByText('Renamed Student · Absent').waitFor({ state: 'attached' });
  assert.equal(correctedCount, 1);
  const expectedCalendarReads=calendarReadKeys(calendarDay()).length;
  assert.deepEqual(teacherReads.slice(readsBeforeCorrection),Array(expectedCalendarReads+1).fill('teacher/lessons'));
  const correctionReads=teacherLessonReads.slice(lessonReadsBeforeCorrection);
  assert.equal(correctionReads.filter(u=>!u.search).length,1);
  assert.equal(correctionReads.filter(u=>u.searchParams.has('from')&&u.searchParams.has('to')).length,expectedCalendarReads);
  await teacher.locator('[data-view="report"]').click();
  await teacher.locator('[data-finance-tab="pupil"]').click();
  await teacher.locator('#content').getByText('Corrected lesson').waitFor({ state: 'attached' });
  await teacher.locator('[data-view="homework"]').click();
  await teacher.locator('.hw-aux summary').click();
  await teacher.locator('[data-homework-panel="create"]').click();
  await teacher.locator('#nativeTaskForm [name="title"]').fill('Explain the rule');
  await setTextArea(teacher.locator('#nativeTaskForm [name="prompt"]'), 'Write an explanation with an example.');
  const readsBeforeTask = readTotal();
  await teacher.locator('#nativeTaskForm button[type="submit"]').click();
  await teacher.locator('#nativeAssignForm [name="taskId"] option[value]:not([value=""])').waitFor({ state: 'attached' });
  assert.deepEqual(teacherReads.slice(readsBeforeTask), ['teacher/homework/native/tasks']);
  await teacher.locator('#nativeAssignForm [name="taskId"]').selectOption(tasks[0].id);
  await teacher.locator('#nativeAssignForm input[name="membershipId"]').check();
  const readsBeforeAssignment = readTotal();
  await teacher.locator('#nativeAssignForm button[type="submit"]').click();
  await teacher.locator('[data-homework-panel="queue"]').click();
  await teacher.locator('#content').getByText('Ожидает сдачи').waitFor({ state: 'attached' });
  assert.deepEqual(teacherReads.slice(readsBeforeAssignment), ['teacher/homework/native/assignments']);
  assert.equal(assignments.length, 1);
  await teacher.locator('#content').getByText('Ожидает сдачи').waitFor({ state: 'attached' });
  await teacher.locator('[data-view="overview"]').click();
  await teacher.locator('[data-open-class="' + memberId + '"]').waitFor();
  await teacher.locator('[data-view="homework"]').click();
  await teacher.locator('#content').getByText('Домашние задания').waitFor({ state: 'attached' });

  await student.goto(base + '/platform/student.html');
  await loginStudent(student, { password: 'incorrect' });
  await student.locator('#inviteError[role=alert].is-error').filter({ hasText: 'Неверный логин или пароль.' }).waitFor();
  assert.equal(await student.evaluate(() => document.activeElement.id), 'inviteError');
  assert.equal(await student.locator('#dashboard').isVisible(), false);
  await loginStudent(student);
  await student.locator('#assignments form[data-assignment]').waitFor();
  await student.locator('#assignments').getByText('Ожидает сдачи').waitFor({ state: 'attached' });
  // Simulate an expired deadline without writing to any live database.
  assignments[0].deadlineAt = new Date(Date.now() - 60_000).toISOString();
  await student.locator('#logout').click();
  await loginStudent(student);
  await student.locator('#assignments').getByText('Просрочено · можно сдать').waitFor({ state: 'attached' });
  await teacher.locator('#refresh').click();
  await teacher.locator('#content').getByText('Просрочено · можно сдать').waitFor({ state: 'attached' });
  await setTextArea(student.locator('#assignments textarea[name="answer"]'), 'My explanation');
  const submitAnswer = student.locator('#assignments button[type="submit"]');
  await submitAnswer.press('Enter');
  await student.getByRole('button', {name:'Обновить результат'}).waitFor();
  assert.match(await student.locator('#notice').textContent(), /Ответ отправлен/);
  await submitAnswer.press('Enter');
  await student.locator('#notice').filter({hasText:'Ответ отправлен.'}).waitFor({state:'attached'});
  assert.ok(await student.locator('[data-work-card]').evaluate(node => node === document.activeElement));
  await student.locator('#assignments .answer').getByText('My explanation').waitFor({ state: 'attached' });
  await student.locator('#assignments').getByText('Сдано с опозданием').waitFor({ state: 'attached' });
  assert.equal(submissionCount, 1);
  assert.match(await student.locator('#assignments').textContent(), /без оценки/);

  await teacher.locator('#refresh').click();
  await teacher.locator('[data-homework-panel="queue"]').click();
  await teacher.locator('[data-hw-card]').first().locator('[data-hw-open]').last().click();
  await teacher.locator('#hwDrawer').getByText('My explanation').waitFor({state:'attached'});
  await teacher.locator('#hwDrawer').getByText('Сдано с опозданием').waitFor({ state: 'attached' });
  assert.ok(await teacher.locator('#hwDrawer [data-native-grade]').isVisible());
  await teacher.keyboard.press('Escape');
  assert.equal(assignments[0].scorePercent, null);
  // UX audit: measure the real page, including a long Russian pupil name,
  // with synthetic API data only. Do not mask overflow using overflow-x:hidden.
  const originalName = students[0].studentName;
  students[0].studentName = 'Александрова-Воронцова Елизавета Константиновна';
  await teacher.locator('#refresh').click();
  await teacher.locator('[data-homework-queue]').getByText(/Александрова-Воронцова/).waitFor();
  const teacherSize = teacher.viewportSize(), studentSize = student.viewportSize();
  for (const width of [320,375,390,768,1440]) {
    await teacher.setViewportSize({width,height:900});
    await student.setViewportSize({width,height:900});
    for (const [label,page] of [['teacher review queue',teacher],['student assignments',student]]) {
      const metrics = await page.evaluate(() => ({
        scroll:document.documentElement.scrollWidth,
        viewport:document.documentElement.clientWidth
      }));
      assert.ok(metrics.scroll <= metrics.viewport + 1, label + ' horizontal overflow at ' + width + ': ' + JSON.stringify(metrics));
    }
    await teacher.locator('[data-hw-add]').focus();
    assert.ok(await teacher.locator('[data-hw-add]').evaluate(el=>el===document.activeElement));
    assert.ok(await teacher.locator('[data-homework-section="queue"]').isVisible());
  }
  await teacher.setViewportSize(teacherSize);
  await student.setViewportSize(studentSize);
  students[0].studentName = originalName;
  await teacher.locator('#refresh').click();
  await teacher.locator('[data-homework-queue]').getByText(/Renamed Student/).waitFor();
  await teacher.locator('[data-hw-card]').first().locator('[data-hw-open]').last().click();
  await teacher.locator('[data-native-grade] input[name="scorePercent"]').fill('85');
  await setTextArea(teacher.locator('[data-native-grade] textarea[name="feedback"]'), 'Well explained');
  const readsBeforeGrade = readTotal();
  await teacher.locator('[data-native-grade] button[type="submit"]').click();
  await teacher.locator('#hwDrawer').getByText('85%',{exact:true}).waitFor();
  await teacher.keyboard.press('Escape');
  await teacher.locator('.homework-tabs [data-homework-panel="checked"]').click();
  assert.equal(gradingCount, 1);
  assert.deepEqual(teacherReads.slice(readsBeforeGrade), ['teacher/homework/native/assignments']);
  await student.locator('#logout').click();
  await loginStudent(student);
  await student.locator('#assignments').getByText('Well explained').waitFor({ state: 'attached' });
  assert.match(await student.locator('#assignments').textContent(), /85%/);
  await teacher.locator('[data-view="report"]').click();
  await teacher.locator('#content').getByText('Встроенное ДЗ').waitFor({ state: 'attached' });
  await teacher.locator('#content').getByText('Сдано с опозданием').waitFor({ state: 'attached' });
  assert.match(await teacher.locator('#content').textContent(), /Well explained/);
  assert.match(await teacher.locator('#content').textContent(), /85%/);
  assert.match(await teacher.locator('#content').textContent(), /Для расчёта нужны оценённые ДЗ и тесты/);
  console.log('PASS: synthetic lesson correction, student edit, homework grading and report; selective reads: seven-to-one per native mutation');

  // UX acceptance matrix on actual browser DOM, not CSS string matches.
  students[0].studentName='Александрова-Воронцова Елизавета Константиновна';
  programs[0].displayName='Подготовка к профильной математике и олимпиадным заданиям';
  students[0].programName=programs[0].displayName;
  tasks[0].title='Самостоятельная работа по логарифмическим неравенствам повышенной сложности';
  assignments[0].title=tasks[0].title;
  await teacher.locator('#refresh').click();
  await teacher.locator('#notice').waitFor({state:'hidden'});
  const check=async (label,selector,action=null)=>{
    await teacher.setViewportSize({width:1440,height:900});
    if(action) await action();
    await teacher.locator(selector).first().waitFor();
    await teacher.locator('#notice').waitFor({state:'hidden'});
    for(const width of [320,375,390,768,1440]) {
      await teacher.setViewportSize({width,height:844});
      const m=await teacher.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('#content *')].filter(el=>el.getClientRects().length && el.getBoundingClientRect().right>innerWidth+1 && !el.closest('.table-wrap,.calendar-week-scroll,.calendar-month-scroll')).slice(0,12).map(el=>({tag:el.tagName,cls:el.className,id:el.id,right:Math.round(el.getBoundingClientRect().right)}))}));
      if(m.scroll>m.width+1 && auditOut){await mkdir(auditOut,{recursive:true});await teacher.screenshot({path:auditOut+'/'+label+'-'+width+'-overflow.png',fullPage:true});}
      assert.ok(m.scroll<=m.width+1,label+' horizontal overflow at '+width+': '+JSON.stringify(m));
      if(width===390) {
        if(auditOut) {await mkdir(auditOut,{recursive:true});await teacher.screenshot({path:auditOut+'/'+label+'-390.png',fullPage:true});}
        await auditRendered(teacher,label+'-390','teacher.html');
      }
    }
    console.log('PASS: five-width UX matrix '+label);
  };
  const nav=async view=>teacher.locator('[data-view="'+view+'"]').click();
  await check('report','.reference-finance');
  await check('students','#studentRows',()=>nav('students'));
  assert.equal(await teacher.locator('[data-new-student], #studentForm, [data-roster-filter]').count(),0);
  const title='Класс по приглашению для проверки форм';
  await check('invite-first-class','#classForm',async()=>{
    await nav('overview');
    await teacher.locator('[data-open-learning]').click();await teacher.locator('.learning-modal').waitFor();
    await teacher.keyboard.press('Escape');await teacher.locator('.learning-modal').waitFor({state:'detached'});
    assert.ok(await teacher.locator('[data-open-learning]').evaluate(el=>document.activeElement===el));
    await teacher.locator('[data-open-learning]').click();await teacher.locator('[data-learning-type="individual"]').click();
    const form=teacher.locator('#classForm');await form.waitFor();
    assert.equal(await form.locator('[name="studentName"],[name="studentMode"]').count(),0);
    assert.equal(await form.locator('[name="studentMembershipId"]').inputValue(),'');
    await form.locator('[name="title"]').fill(title);
  });
  const newClass=teacher.locator('#classForm');await newClass.getByRole('button',{name:'Создать класс',exact:true}).click();
  await newClass.waitFor({state:'detached'});await teacher.getByRole('button',{name:'Открыть: '+title,exact:true}).click();
  await check('class-invitation','#quickInviteDialog',async()=>{
    await teacher.locator('#quickInviteOpen').click();
    const invite=teacher.locator('#quickInviteDialog');
    await invite.locator('.tas-select-trigger').click();
    await teacher.locator('.tas-select-popup [role=option]').filter({hasText:programs[0].displayName}).click();
    await invite.locator('#quickInviteReplace').click();await invite.locator('#quickInviteUrl').waitFor();
    assert.match(await invite.locator('#quickInviteUrl').inputValue(),/student\.html#invite=f{64}$/);
  });
  await teacher.keyboard.press('Escape');await teacher.locator('#quickInviteDialog').waitFor({state:'hidden'});
  assert.equal(inviteClassWrites,1);assert.equal(inviteLinkWrites,1);assert.equal(createCount,0,'new pupil enrolls by link, not teacher form');
  await check('classes','.classes-layout',()=>teacher.locator('[data-back-classes]').click());
  await check('homework-review','[data-homework-queue]',async()=>{await nav('homework');await teacher.locator('[data-homework-panel="queue"]').click();});
  await check('homework-create','#nativeAssignForm',async()=>{if(!await teacher.locator('details.hw-aux').evaluate(x=>x.open))await teacher.locator('.hw-aux summary').click();await teacher.locator('[data-homework-panel="create"]').click();});
  await check('homework-catalog','#catalogForm',()=>teacher.locator('.homework-tabs [data-homework-panel="catalog"]').click());
  await check('invoices','#invoiceRows',()=>nav('invoices'));
  await check('new-invoice','#invoiceForm',()=>teacher.locator('[data-new-invoice]').click());
  await check('library','#libraryResults',()=>nav('library'));
  await check('recordings','[data-recording-library]',()=>teacher.locator('[data-library-section="recordings"]').click());
  await check('results','#resultStudent',()=>nav('results'));
  await check('profile','#teacherProfileForm',()=>teacher.locator('#openTeacherProfile').click());
  await teacher.setViewportSize({width:1440,height:900});
  await check('calendar','.calendar-day',()=>nav('lessons'));
  await student.setViewportSize({width:390,height:844});
  await auditRendered(student,'student-dashboard-390','student.html');
  console.log('PASS: teacher UX matrix completed');
  }
} finally {
  await browser.close();
}
