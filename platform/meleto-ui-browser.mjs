import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { calendarDay, calendarTime, calendarWeekDays, shiftCalendarDay, localSlotInstant } from './teacher-calendar.mjs';

const base = process.env.TAS_BROWSER_BASE || 'http://127.0.0.1:8766';
const output = process.env.TAS_SCREENSHOT_DIR || 'test-results/meleto-ui02';
const students = [
  { membershipId: '11111111-1111-4111-8111-111111111111', studentName: 'Алексей Смирнов', programName: 'Профильная математика', grade: '11', targetScore: '85+' },
  { membershipId: '22222222-2222-4222-8222-222222222222', studentName: 'Мария Волкова', programName: 'ОГЭ по математике', grade: '9', targetScore: '5' },
  { membershipId: '33333333-3333-4333-8333-333333333333', studentName: 'Иван Соколов', programName: 'Профильная математика', grade: '11', targetScore: '90+' },
];
const lessons = students.slice(0, 2).map((student, index) => ({
  id: `44444444-4444-4444-8444-44444444444${index}`,
  lessonAt: new Date(Date.now() + (index + 1) * 86400000).toISOString(),
  participants: [{ membershipId: student.membershipId, topicComment: 'Практика' }],
}));
lessons.push(
  { id:'77777777-7777-4777-8777-777777777771', lessonAt:new Date(Date.now()-3600000).toISOString(),
    participants:[{membershipId:students[0].membershipId, attendanceStatus:'Present',topicComment:'Синтетика: посещено'}] },
  { id:'77777777-7777-4777-8777-777777777772', lessonAt:new Date(Date.now()-7200000).toISOString(),
    participants:[{membershipId:students[0].membershipId, attendanceStatus:'Absent',topicComment:'Синтетика: пропуск'}] }
);
const homeworkAssignments = [
  { id:'88888888-8888-4888-8888-888888888881', membershipId:students[0].membershipId,
    assignedAt:new Date(Date.now()-3600000).toISOString(), submittedAt:new Date().toISOString(),status:'submitted' },
  { id:'88888888-8888-4888-8888-888888888882', membershipId:students[0].membershipId,
    assignedAt:new Date(Date.now()-3600000).toISOString(), submittedAt:null,status:'assigned' }
];

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1348, height: 926 }, deviceScaleFactor: 1, timezoneId:'America/Los_Angeles' });
await page.clock.install({time:new Date()});
page.on('pageerror', error => console.error('UI PAGE ERROR:', error.stack));
const nativeDialogs=[];
page.on('dialog',async dialog=>{nativeDialogs.push(dialog.type());await dialog.dismiss();});
const decideWrite=async approve=>{
  const pane=page.locator('#tasWriteDialog[open]');
  await pane.waitFor();
  await pane.locator(approve?'[data-tas-write-apply]':'[data-tas-write-cancel]').click();
  await pane.waitFor({state:'hidden'});
};
let unexpectedWrites = 0;
let classWrites = 0;
let classEdits = 0;
let archiveWrites = 0;
let restoreWrites = 0;
let inviteWrites = 0;
let revokeWrites = 0;
const revokedInviteCode = 'B'.repeat(64);
const syntheticInviteCode = 'D'.repeat(64);
const classes = [];
const groups = [];
const createdGroupId = '99999999-9999-4999-8999-999999999999';
const groupInviteCode = 'C'.repeat(64);
const memberInviteCode = 'E'.repeat(64);
let memberInvites = 0, memberRevokes = 0;
let groupWrites = 0;
let groupEdits = 0;
let groupArchives = 0;
let groupRestores = 0;
let groupInvites = 0;
let scheduleWrites = 0;
let scheduleEdits = 0;
let scheduleDisables = 0;
const scheduleRules = [];
let plannedLessonWrites = 0;
const plannedLessonRequests = [];
const createdClassId = '55555555-5555-4555-8555-555555555555';
const setClassSearch = value => page.locator('#classSearch').evaluate((input, next) => {
  input.value = next;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}, value);

await page.route('https://arthur200014-testing-hosting-8c4e.twc1.net/api/v1/**', async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname.replace('/api/v1/', '');
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
  const send = (value, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(value) });
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  if (path === 'teacher-sessions' && request.method() === 'POST')
    return send({ accessToken: 'synthetic-ui-token', workspace: 'synthetic', expiresAt: new Date(Date.now() + 300000).toISOString() });
  if(path==='teacher/schedule-rules/apply'&&request.method()==='POST') {
    const body=request.postDataJSON(); assert.ok(body.requestId);assert.equal(body.changes.length,1);
    const change=body.changes[0],{classId,classKind}=body;
    assert.equal(change.timeZoneId,'America/Los_Angeles');assert.ok(shiftCalendarDay(change.startsOn,0));
    const old=scheduleRules.find(x=>x.id===change.ruleId);
    if(old)assert.equal(change.expectedRevision,old.revision);
    const overlap=scheduleRules.some(x=>x!==old&&x.classId===classId&&x.classKind===classKind&&x.isActive&&(x.daysMask&change.daysMask)&&x.startMinute<change.startMinute+change.durationMinutes&&change.startMinute<x.startMinute+x.durationMinutes);
    if(overlap)return send({title:'Конфликт расписания'},409);
    const byClass=l=>classKind==='group'?l.groupClassId===classId:l.individualClassId===classId;
    if(old&&(old.startMinute!==change.startMinute||old.daysMask!==change.daysMask||old.durationMinutes!==change.durationMinutes||!change.repeatWeekly)&&lessons.some(l=>byClass(l)&&l.scheduleFixture===old.id))
      return send({title:'Уже сохранены будущие занятия.',code:'SCHEDULE_EXISTING_LESSONS'},409);
    const ids=classKind==='group'?groups.find(x=>x.id===classId).members.filter(m=>m.isApproved).map(m=>m.membershipId):[classes.find(x=>x.id===classId).studentMembershipId];
    const id=old?.id||'cccccccc-cccc-4ccc-8ccc-'+String(++scheduleWrites).padStart(12,'0');
    if(old)scheduleEdits++;
    if(change.repeatWeekly){assert.ok(change.endsOn>=change.startsOn);const row={id,classId,classKind,...change,isActive:true,revision:(old?.revision||0)+1};if(old)Object.assign(old,row);else scheduleRules.push(row);}
    else{assert.equal(change.endsOn,null);if(old)old.isActive=false;}
    const createdLessonIds=[];let skippedCount=0;
    for(let d=change.startsOn;d<=(change.endsOn||change.startsOn);d=shiftCalendarDay(d,1)){
      if(!(change.daysMask&(1<<((new Date(d+'T12:00Z').getUTCDay()+6)%7))))continue;
      const at=localSlotInstant(d,change.startMinute,change.timeZoneId);assert.notEqual(at,null);
      if(at<Date.now())continue;
      if(lessons.some(l=>byClass(l)&&Date.parse(l.lessonAt)===at)){skippedCount++;continue;}
      const lessonId='finite-lesson-'+String(lessons.length);createdLessonIds.push(lessonId);
      lessons.push({id:lessonId,title:'Занятие',lessonAt:new Date(at).toISOString(),scheduleFixture:id,[classKind==='group'?'groupClassId':'individualClassId']:classId,participants:ids.map(membershipId=>({membershipId,durationMinutes:change.durationMinutes,attendanceStatus:'Unknown'}))});
    }
    return send({rules:scheduleRules.filter(x=>x.classId===classId&&x.classKind===classKind),createdLessonIds,skippedCount});
  }
  if (path === 'teacher/schedule-rules' && request.method() === 'POST') {
    const body = request.postDataJSON();
    assert.ok(body.requestId);
    const existing = scheduleRules.find(x=>x.requestId===body.requestId);
    if (existing) return send(existing,200);
    const overlap = scheduleRules.some(x=>x.classId===body.classId &&
      x.classKind===body.classKind && x.isActive && body.isActive &&
      (x.timeZoneId!==body.timeZoneId || ((x.daysMask&body.daysMask)!==0 &&
        x.startMinute<body.startMinute+body.durationMinutes &&
        body.startMinute<x.startMinute+x.durationMinutes)));
    if (overlap) return send({title:'Schedule conflict'},409);
    scheduleWrites++;
    const id = 'cccccccc-cccc-4ccc-8ccc-'+String(scheduleWrites).padStart(12,'0');
    const created = {...body,id,revision:1};
    scheduleRules.push(created);
    return send(created,201);
  }
  const scheduleMatch = path.match(/^teacher\/schedule-rules\/([^/]+)(?:\/(disable))?$/);
  if (scheduleMatch) {
    const row = scheduleRules.find(x=>x.id===scheduleMatch[1]);
    if (!row) return send({title:'Not found'},404);
    const body = request.postDataJSON();
    if (body.expectedRevision!==row.revision) return send({title:'Stale revision'},409);
    if (scheduleMatch[2]==='disable' && request.method()==='POST') {
      row.isActive = false; row.revision++; scheduleDisables++; return send(row);
    }
    if (request.method()==='PATCH' && !scheduleMatch[2]) {
      const overlap = scheduleRules.some(x=>x!==row && x.classId===row.classId &&
        x.classKind===row.classKind && x.isActive && body.isActive &&
        (x.timeZoneId!==body.timeZoneId || ((x.daysMask&body.daysMask)!==0 &&
          x.startMinute<body.startMinute+body.durationMinutes &&
          body.startMinute<x.startMinute+x.durationMinutes)));
      if (overlap) return send({title:'Schedule conflict'},409);
      Object.assign(row,body); delete row.expectedRevision;
      row.revision++; scheduleEdits++; return send(row);
    }
    return send({title:'Bad request'},405);
  }
  if (path === 'teacher/lessons' && request.method() === 'POST') {
    const body = request.postDataJSON();
    assert.ok(body.requestId, 'planned lesson is idempotent');
    assert.ok(body.title);
    assert.equal(body.participants.every(p => p.attendanceStatus === 'Unknown'), true,
      'planning a lesson does not mark attendance');
    const id = 'aaaaaaa0-aaaa-4aaa-8aaa-' + String(plannedLessonWrites + 1).padStart(12, '0');
    plannedLessonRequests.push(body);
    plannedLessonWrites++;
    lessons.push({ ...body, id, revision:'synthetic', participants:body.participants });
    return send({lessonId:id,legacyLessonId:'api:'+body.requestId,participantCount:body.participants.length},201);
  }
  if (path === 'teacher/groups' && request.method() === 'POST') {
    const body = request.postDataJSON();
    assert.equal(body.title, 'Синтетическая группа ЕГЭ');
    assert.deepEqual(body.memberIds, [students[0].membershipId, students[1].membershipId]);
    assert.equal(body.capacity, 3);
    assert.equal(body.autoApproveInvites, false);
    assert.equal(body.allowLessonChat, false);
    assert.equal(body.allowPrivateMessages, false);
    assert.ok(body.requestId);
    const item = { ...body, id:createdGroupId, kind:'group', revision:1, isArchived:false,
      invitationStatus:null, invitationExpiresAt:null, createdAt:new Date().toISOString(),
      members:body.memberIds.map(id => {
        const student = students.find(x => x.membershipId === id);
        return { membershipId:id, studentName:student.studentName,
          programName:student.programName, isApproved:true };
      }) };
    groups.push(item); groupWrites++;
    return send(item, 201);
  }
  const groupMatch = path.match(/^teacher\/groups\/([^/]+)(?:\/(archive|restore|invitation(?:\/revoke)?|members\/[^/]+\/approve))?$/);
  if (groupMatch) {
    const item = groups.find(x => x.id === groupMatch[1]);
    if (!item) return send({title:'Not found'},404);
    const body = request.postDataJSON();
    if (body.expectedRevision !== item.revision) return send({title:'Conflict'},409);
    if (request.method() === 'PATCH' && !groupMatch[2]) {
      Object.assign(item,body);
      item.members = body.memberIds.map(id => {
        const student = students.find(x => x.membershipId === id);
        const existing = item.members.find(x => x.membershipId === id);
        return { membershipId:id, studentName:student.studentName,
          programName:student.programName,isApproved:existing?.isApproved ?? true };
      });
      item.revision++; groupEdits++;
      return send(item);
    }
    if (groupMatch[2] === 'archive' || groupMatch[2] === 'restore') {
      item.isArchived = groupMatch[2] === 'archive';
      item.revision++;
      item.isArchived ? groupArchives++ : groupRestores++;
      return send(item);
    }
    if (body.membershipId && ['invitation', 'invitation/revoke'].includes(groupMatch[2])) {
      assert.equal(request.method(), 'POST');
      assert.deepEqual(body, {expectedRevision:item.revision, quickLink:true, membershipId:students[2].membershipId});
      if (groupMatch[2] === 'invitation/revoke') {
        memberRevokes++;
        return send({status:'revoked', revision:item.revision});
      }
      memberInvites++;
      return send({code:memberInviteCode, expiresAt:new Date(Date.now() + 86400000).toISOString(), revision:item.revision});
    }
    if (groupMatch[2] === 'invitation') {
      assert.equal(request.method(), 'POST');
      assert.equal(body.quickLink, true);
      item.invitationStatus = 'pending';
      item.invitationExpiresAt = new Date(Date.now() + 86400000).toISOString();
      item.revision++; groupInvites++;
      return send({code:groupInviteCode,expiresAt:item.invitationExpiresAt,revision:item.revision});
    }
    if (groupMatch[2] === 'invitation/revoke') {
      item.invitationStatus = 'revoked'; item.revision++;
      return send({status:'revoked',revision:item.revision});
    }
    if (groupMatch[2]?.endsWith('/approve')) {
      const id=groupMatch[2].split('/')[1];
      const member=item.members.find(x=>x.membershipId===id);
      if(!member)return send({title:'Not found'},404);
      member.isApproved=true; item.revision++; return send(item);
    }
    return send({title:'Bad request'},405);
  }
  if (path === 'teacher/classes' && request.method() === 'POST') {
    const body = request.postDataJSON();
    assert.ok(body.requestId);
    assert.equal(body.durationMinutes, 90);
    assert.equal(body.priceAmount, 1750.5);
    assert.equal(body.priceCurrency, 'EUR');
    assert.equal(body.priceBasis, 'month');
    assert.equal(body.allowLessonChat, false);
    assert.equal(body.allowPrivateMessages, false);
    assert.equal(body.coverStyle, 'sky');
    const student = students.find(x => x.membershipId === body.studentMembershipId);
    assert.ok(student);
    const item = {
      id: createdClassId, revision: 1, title: body.title, description: body.description, kind: 'individual',
      coverStyle: body.coverStyle, invitationStatus: null, invitationExpiresAt: null,
      durationMinutes: body.durationMinutes, priceAmount: body.priceAmount,
      priceCurrency: body.priceCurrency, priceBasis: body.priceBasis,
      allowLessonChat: body.allowLessonChat, allowPrivateMessages: body.allowPrivateMessages,
      studentMembershipId: student.membershipId, studentName: student.studentName,
      programName: student.programName, programId: '66666666-6666-4666-8666-666666666666',
      isArchived: false, createdAt: new Date().toISOString()
    };
    classes.splice(0, classes.length, item);
    classWrites++;
    return send(item, 201);
  }
  const classRoute = path.match(/^teacher\/classes\/([^/]+)(?:\/(archive|restore|invitation(?:\/revoke)?))?$/);
  if (classRoute) {
    const body = request.postDataJSON();
    const item = classes.find(x => x.id === classRoute[1]);
    if (!item) return send({ title: 'Not found' }, 404);
    if (body.expectedRevision !== item.revision) return send({ title: 'Conflict' }, 409);
    if (request.method() === 'POST' && classRoute[2] === 'invitation') {
      assert.equal(body.quickLink, true);
      item.invitationStatus = 'pending';
      item.invitationExpiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
      item.revision++;
      inviteWrites++;
      return send({ code: inviteWrites === 1 ? revokedInviteCode : syntheticInviteCode, expiresAt: item.invitationExpiresAt, revision: item.revision });
    }
    if (request.method() === 'POST' && classRoute[2] === 'invitation/revoke') {
      item.invitationStatus = 'revoked';
      item.revision++;
      revokeWrites++;
      return send({ status: 'revoked', revision: item.revision, acceptedAt: null });
    }
    if (request.method() === 'PATCH' && !classRoute[2]) {
      if (item.isArchived) return send({ title: 'Archived' }, 409);
      Object.assign(item, body, { revision: item.revision + 1 });
      delete item.expectedRevision;
      classEdits++;
      return send(item);
    }
    if (request.method() === 'POST' && ['archive', 'restore'].includes(classRoute[2])) {
      const desired = classRoute[2] === 'archive';
      if (item.isArchived !== desired) {
        item.isArchived = desired;
        item.revision++;
        desired ? archiveWrites++ : restoreWrites++;
      }
      return send(item);
    }
    unexpectedWrites++;
    return route.fulfill({ status: 405, headers });
  }
  if (request.method() !== 'GET') { unexpectedWrites++; return route.fulfill({ status: 405, headers }); }
  if (path === 'teacher/classes') return send(classes);
  if (path === 'teacher/groups') return send(groups);
  if (path === 'teacher/schedule-rules') return send(scheduleRules);
  if (path === 'teacher/profile/settings') return send({lessonReminders:false,overdueInvoiceReminders:false,paymentRecipient:null,paymentBank:null,paymentUrl:null});
  if (path === 'teacher/students') return send(students);
  if (path === 'teacher/programs') return send([
    {id:'66666666-6666-4666-8666-666666666666', displayName:'Профильная математика'}
  ]);
  if (path === 'teacher/homework/catalog') return send([]);
  if (path === 'teacher/lessons') return send(lessons);
  if (path === 'teacher/tuition-invoices' || path === 'teacher/subscriptions') return send([]);
  if (path === 'teacher/homework/assignments') return send(homeworkAssignments);
  if (path === 'teacher/homework/native/assignments') return send([]);
  throw new Error('Unexpected UI-01 read: ' + path);
});

try {
  await page.goto(base + '/platform/teacher.html');
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-open-class]').first().waitFor();
  await page.locator('#notice').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('[data-open-class]').count(), 3);
  for (const student of students) {
    const title = [student.studentName, student.grade, student.targetScore].join(' · ');
    const card = page.locator('.class-card').filter({hasText:title});
    assert.equal(await card.getByRole('button',{name:'Открыть: '+title,exact:true}).count(),1);
    assert.equal(await card.getByRole('button',{name:'Запланировать занятие: '+title,exact:true}).count(),1);
  }
  await page.evaluate(() => document.fonts.ready);
  const classesArea = await page.locator('.classes-main').boundingBox();
  const todayArea = await page.locator('.today-panel').boundingBox();
  assert.ok(classesArea.width > todayArea.width*1.8 && classesArea.width < todayArea.width*2.4, 'TAS workspace prioritizes classes over the secondary agenda (2.1:1)');
  assert.ok(todayArea.x >= classesArea.x+classesArea.width+12, 'agenda remains separate from class cards');
  assert.ok((await page.locator('#classSearch').boundingBox()).width>=180,'search is visible without an extra click');
  await page.screenshot({ path: output + '/01_classes.png' });

  await setClassSearch('нет такого класса');
  await page.getByRole('heading',{name:'Классы не найдены'}).waitFor();
  await setClassSearch('Алексей');
  assert.equal(await page.locator('[data-open-class]').count(), 1);
  await setClassSearch('');
  // Screen 32: month-scoped attendance and homework, no invented zero percentages.
  await page.locator('[data-class-tab="statistics"]').click();
  await page.locator('.class-statistics .stat-row').first().waitFor();
  assert.equal(await page.locator('.stat-row').count(), 3);
  const statRow = page.locator('.stat-row').filter({ hasText:'Алексей Смирнов' });
  assert.equal(await statRow.locator('.stat-meter.mint strong').innerText(),'50%');
  assert.equal(await statRow.locator('.stat-meter.violet strong').innerText(),'50%');
  await page.screenshot({ path: output + '/32_class_statistics.png' });
  await statRow.click();
  await page.locator('[data-stat-detail]').getByText('1 из 2',{exact:true}).first().waitFor();
  await page.locator('[data-stats-month="-1"]').click();
  assert.equal(await statRow.locator('.stat-meter.mint strong').innerText(),'—');
  await page.locator('[data-stats-month="1"]').click();
  await page.locator('[data-class-tab="classes"]').click();
  await page.locator('[data-open-class]').first().click();
  await page.locator('[data-back-classes]').click();

  const learningBackground = await page.evaluate(()=>['.top','aside .brand','#content'].map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width];}));
  await page.locator('[data-open-learning]').click();
  await page.locator('.learning-modal').waitFor();
  // Geometry is a settled-state assertion; interruption is covered separately in design-motion-browser.
  await page.locator('.learning-modal').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
  const modal = await page.locator('.learning-modal').boundingBox();
  assert.ok(modal.width >= 559 && modal.width <= 561, 'right drawer should preserve a compact 560px width');
  assert.ok(Math.abs(modal.x+modal.width-1336)<=1&&Math.abs(modal.y-12)<=1&&Math.abs(modal.height-902)<=1, 'form overlays at the right edge with 12px gutter and viewport-contained height');
  assert.notEqual(await page.locator('.learning-modal').getAttribute('data-tas-form-drawer'),null);
  const learningAfter = await page.evaluate(()=>['.top','aside .brand','#content'].map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width];}));
  assert.deepEqual(learningAfter,learningBackground,'opening the drawer must not move or resize the background');
  await page.screenshot({ path: output + '/02_learning_type.png' });
  await page.locator('.modal-close').click();
  await page.locator('.learning-modal').waitFor({ state: 'detached' });
  assert.equal(unexpectedWrites, 0);

  await page.locator('[data-open-learning]').click();
  await page.locator('[data-learning-type="individual"]').click();
  await page.locator('#classForm').waitFor();
  await page.locator('#classForm [name="description"]').fill('Отменённое описание');
  await page.locator('#classForm [name="durationEnabled"]').check();
  await page.locator('#classForm [name="priceEnabled"]').check();
  await page.locator('#classForm [name="priceAmount"]').fill('999');
  await page.locator('[data-cancel-class]').click();
  assert.equal(classWrites, 0, 'cancel must not create a class');

  await page.locator('[data-open-learning]').click();
  await page.locator('[data-learning-type="individual"]').click();
  const title = 'Алексей · ЕГЭ 2027';
  const description = 'Подготовка к профильному ЕГЭ';
  await page.locator('#classForm [name="title"]').fill(title);
  await page.locator('#classForm [name="description"]').fill(description);
  const createBounds = await page.locator('#classForm').boundingBox();
  const titleBounds = await page.locator('#classForm [name="title"]').boundingBox();
  const coverBounds = await page.locator('#classForm [data-cover-display]').boundingBox();
  assert.ok(createBounds.width >= 700 && createBounds.width <= 980, 'unified form is compact and readable');
  assert.ok(coverBounds.x > titleBounds.x + titleBounds.width, 'cover belongs to the right of the fields');
  await page.locator('#classForm [data-toggle-covers]').click();
  await page.locator('#classForm [name="coverStyle"][value="sky"]').check();
  assert.equal(await page.locator('#classForm [name="title"]').getAttribute('maxlength'), '50');
  assert.equal(await page.locator('#classForm [name="description"]').getAttribute('maxlength'), '200');
  assert.equal(await page.locator('#classForm [name="title"]').locator('xpath=parent::label').locator('[data-char-count]').textContent(), title.length + ' / 50');
  assert.equal(await page.locator('#classForm [name="description"]').locator('xpath=parent::label').locator('[data-char-count]').textContent(), description.length + ' / 200');
  const form = page.locator('#classForm');
  assert.equal(await form.locator('[name="studentMembershipId"]').inputValue(),'','invite-first default');
  assert.equal(await form.locator('[name="studentName"],[name="studentMode"]').count(),0);
  await form.locator('[name="studentMembershipId"]').selectOption(students[0].membershipId);
  await form.locator('[data-choose-student]').click();

  assert.equal(await form.locator('[data-settings-group="duration"]').isVisible(), false);
  assert.equal(await form.locator('[name="durationMinutes"]').isDisabled(), true);
  await form.locator('[name="durationEnabled"]').check();
  await form.locator('[name="durationMinutes"]').fill('90');
  await form.locator('[name="priceEnabled"]').check();
  await form.locator('[name="priceAmount"]').fill('1750.50');
  await form.locator('[name="priceCurrency"]').selectOption('EUR');
  await form.locator('[name="priceBasis"]').selectOption('month');
  assert.equal(await form.locator('[name="allowLessonChat"],[name="allowPrivateMessages"]').count(), 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: output + '/03_individual_create.png' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const actions = await form.locator('.class-create-actions').boundingBox();
  const toolbar = await page.locator('.top').boundingBox();
  const brand = await page.locator('aside .brand').boundingBox();
  assert.ok(actions && actions.y < 926 && actions.y + actions.height > 0, 'the bottom of the form must show its actions');
  assert.ok(toolbar && toolbar.y >= -1 && toolbar.y <= 2, 'top toolbar should remain visible while scrolling');
  assert.ok(brand && brand.y >= 0 && brand.y < 70, 'sidebar brand should stay visible while scrolling');
  await page.screenshot({ path: output + '/04_individual_settings.png' });
  await page.locator('#classForm button[type="submit"]').click();
  const createdCard = page.locator(`[data-open-class="${createdClassId}"]`);
  await createdCard.waitFor({ state: 'attached' });
  assert.match(await createdCard.locator('xpath=ancestor::article').textContent(), /Алексей · ЕГЭ 2027/);
  assert.equal(classWrites, 1);
  assert.equal(unexpectedWrites, 0);
  await createdCard.click();
  assert.equal(await page.locator('.class-detail-tabs button').count(), 7);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: output + '/09_class_summary.png' });
  await page.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  await page.getByText(description, { exact: true }).waitFor();
  await page.getByText(/90 мин/).waitFor();
  await page.getByText(/EUR/).waitFor();
  await page.locator('[data-back-classes]').click();
  // Older records can still carry these settings.
  Object.assign(classes[0], {allowLessonChat:true, allowPrivateMessages:true});
  await page.reload();
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator(`[data-open-class="${createdClassId}"]`).waitFor({ state: 'attached' });
  assert.equal(await page.locator('[data-open-class]').count(), 3, 'persisted class replaces its legacy projection');
  await page.locator(`[data-open-class="${createdClassId}"]`).click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  await page.getByText(description, { exact: true }).waitFor();
  await page.getByText(/90 мин/).waitFor();
  await page.getByText(/EUR/).waitFor();

  // Existing details survive reload, cancel never writes, and edit preserves membership.
  await page.locator('.class-detail-menu summary').click();
  await page.locator('[data-edit-class]').click();
  const edit = page.locator('#classEditForm');
  await edit.waitFor();
  assert.equal(await edit.locator('[name="title"]').inputValue(), title);
  assert.equal(await edit.locator('[name="description"]').inputValue(), description);
  assert.equal(await edit.locator('[name="durationEnabled"]').isChecked(), true);
  assert.equal(await edit.locator('[name="priceEnabled"]').isChecked(), true);
  assert.equal(await edit.locator('[name="priceCurrency"]').inputValue(), 'EUR');
  assert.equal(await edit.locator('[name="priceBasis"]').inputValue(), 'month');
  assert.equal(await edit.locator('[name="allowLessonChat"],[name="allowPrivateMessages"]').count(), 0);
  assert.equal(await edit.locator('[name="coverStyle"]:checked').inputValue(), 'sky');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: output + '/31_class_edit.png' });
  await edit.locator('[name="title"]').fill('Не сохранять');
  await page.locator('[data-cancel-class-edit]').click();
  await edit.waitFor({state:'detached'});
  assert.equal(await page.locator('#tasWriteDialog[open]').count(),0);
  assert.equal(classEdits, 0);

  await page.locator('.class-detail-menu summary').click();
  await page.locator('[data-edit-class]').click();
  const editAgain = page.locator('#classEditForm');
  await editAgain.locator('[name="title"]').fill('Класс после редактирования');
  await editAgain.locator('[name="description"]').fill('Настройки обновлены');
  await editAgain.locator('[name="durationMinutes"]').fill('120');
  await editAgain.locator('[name="priceEnabled"]').uncheck();
  await editAgain.locator('[data-toggle-covers]').click();
  await editAgain.locator('[name="coverStyle"][value="mint"]').check();
  await page.screenshot({ path: output + '/31_class_edit_changes.png' });
  await editAgain.locator('[type="submit"]').click();
  await page.getByText('Класс после редактирования', { exact: true }).waitFor();
  await page.getByText('Настройки обновлены', { exact: true }).waitFor();
  await page.getByText(/120 мин/).waitFor();
  assert.equal(classEdits, 1);
  assert.equal(classes[0].studentMembershipId, students[0].membershipId);
  assert.equal(classes[0].revision, 2);
  assert.equal(classes[0].priceAmount, null);
  assert.equal(classes[0].coverStyle, 'mint');
  assert.equal(classes[0].allowLessonChat, true);
  assert.equal(classes[0].allowPrivateMessages, true);

  await page.locator('.class-detail-menu summary').click();
  await page.locator('[data-archive-class]').click();
  await decideWrite(false);
  assert.equal(archiveWrites, 0, 'dismissed archive confirmation must not write');
  await page.locator('[data-archive-class]').click();
  await decideWrite(true);
  await page.locator('[data-class-tab="archive"].active').waitFor();
  await page.locator('[data-restore-class]').waitFor();
  assert.equal(archiveWrites, 1);
  assert.equal(await page.locator('[data-open-class]').count(), 1);
  assert.equal(await page.getByRole('button',{name:'Открыть: '+classes[0].title,exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Восстановить: '+classes[0].title,exact:true}).count(),1);
  await page.screenshot({ path: output + '/33_class_archive.png' });

  await page.locator('[data-restore-class]').click();
  await decideWrite(false);
  assert.equal(restoreWrites, 0);
  await page.locator('[data-restore-class]').click();
  await decideWrite(true);
  await page.locator('[data-class-tab="classes"].active').waitFor();
  await page.locator(`[data-open-class="${createdClassId}"]`).waitFor();
  assert.equal(restoreWrites, 1);
  assert.equal(classes[0].revision, 4);
  assert.equal(await page.locator('[data-open-class]').count(), 3, 'legacy student projection stays deduplicated');

  await page.reload();
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator(`[data-open-class="${createdClassId}"]`).click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  await page.getByText('Класс после редактирования', { exact: true }).waitFor();
  await page.getByText(/120 мин/).waitFor();
  assert.equal(await page.locator('.class-detail-banner.cover-mint').count(), 1);

  const linkField = page.locator('#quickInviteUrl');
  async function issueLink(code) {
    await page.locator('#quickInviteOpen').click();
    await linkField.waitFor();
    assert.equal(await linkField.isEditable(), false);
    assert.ok(await page.locator('#quickInviteCopy').isVisible());
    const href = await linkField.inputValue();
    assert.ok(href === base + '/platform/student.html#invite=' + code, 'invite opens the student page with a fragment');
    await page.locator('#quickInviteClose').click();
    assert.equal(await linkField.inputValue(), '', 'closing the dialog clears the link');
    return href;
  }
  const revokedLink = await issueLink(revokedInviteCode);
  assert.equal(inviteWrites, 1);
  // An existing link is replaced only on explicit confirmation.
  await page.locator('#quickInviteOpen').click();
  await page.locator('#quickInviteReplace').waitFor();
  assert.equal(await linkField.inputValue(), '');
  await page.keyboard.press('Escape');
  await page.locator('#quickInviteDialog').waitFor({state:'hidden'});
  assert.equal(inviteWrites, 1, 'cancelled replacement should not write');
  await page.screenshot({ path: output + '/03_class_cover_invite.png' });

  await page.reload();
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator(`[data-open-class="${createdClassId}"]`).click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  await page.getByText('Ожидает подтверждения').waitFor();
  assert.equal(await page.locator('[data-invite-code]').count(), 0);
  assert.equal(await linkField.inputValue(), '', 'no link on reload');
  assert.ok(!(await page.locator('body').innerText()).includes(revokedInviteCode));
  await page.locator('[data-revoke-class-invite]').click();
  await decideWrite(true);
  await page.getByText('Отозвано', { exact: true }).waitFor();
  assert.equal(revokeWrites, 1);
  assert.equal(unexpectedWrites, 0);

  // The student sees the offer first. Merely opening the link never joins the class.
  const studentPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  let registrations = 0, logins = 0, groupRequests = 0;
  const credentials = {login:'synthetic.student', password:'synthetic-password', persistent:false};
  const existingCredentials = {...credentials, login:'existing.student'};
  const session = {accessToken:'synthetic-student-token', tokenType:'Bearer',
    expiresAt:new Date(Date.now() + 300000).toISOString(), student:{displayName:'Алексей Смирнов'}};
  await studentPage.route('https://arthur200014-testing-hosting-8c4e.twc1.net/api/v1/**', async route => {
    const request = route.request();
    const routePath = new URL(request.url()).pathname.replace('/api/v1/', '');
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS'
    };
    const respond = (data, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(data) });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (routePath === 'student-invitations/preview' && request.method() === 'POST') {
      const {code} = request.postDataJSON();
      if (code === revokedInviteCode) return respond(null, 404);
      if (code === memberInviteCode) {
        if (memberRevokes) return respond(null, 404);
        return respond({kind:'group', personal:true, title:groups[0].title, teacherDisplayName:'Преподаватель',
          expiresAt:groups[0].invitationExpiresAt, canRegister:true, autoApprove:true, full:false});
      }
      const group = code === groupInviteCode;
      assert.ok(group || code === syntheticInviteCode);
      return respond({kind:group ? 'group' : 'individual', personal:!group, title:group ? groups[0].title : 'Индивидуальный класс',
        teacherDisplayName:'Преподаватель', expiresAt:(group ? groups : classes)[0].invitationExpiresAt,
        canRegister:true, autoApprove:!group, full:false});
    }
    if (routePath === 'student-invitations/register' && request.method() === 'POST') {
      assert.deepEqual(request.postDataJSON(), {code:syntheticInviteCode, ...credentials});
      registrations++;
      return respond({session, kind:'individual', classId:createdClassId, status:'accepted'});
    }
    if (routePath === 'student-sessions/login' && request.method() === 'POST') {
      assert.deepEqual(request.postDataJSON(), existingCredentials);
      logins++;
      return respond({...session, student:{displayName:students[1].studentName}});
    }
    if (routePath === 'student-invitations/accept' && request.method() === 'POST') {
      assert.equal(request.headers().authorization, 'Bearer synthetic-student-token');
      assert.deepEqual(request.postDataJSON(), {code:groupInviteCode});
      groupRequests++;
      return respond({kind:'group', classId:createdGroupId, status:'pending'});
    }
    if (['files', 'recordings', 'homework/native/assignments'].includes(routePath) && request.method() === 'GET') {
      assert.equal(request.headers().authorization, 'Bearer synthetic-student-token');
      return respond([]);
    }
    throw new Error('Unexpected student request: ' + routePath);
  });
  async function openInvitation(href, title) {
    await studentPage.goto(href);
    await studentPage.locator('#inviteAccept').waitFor();
    assert.equal(await studentPage.locator('#inviteTitle').innerText(), title);
    assert.equal(await studentPage.locator('#inviteAuth').isVisible(), false);
    assert.equal(await studentPage.locator('#loginForm, #classInvitationForm, #groupInvitationForm, #inviteUseLegacy').count(), 0);
    assert.equal(studentPage.url(), base + '/platform/student.html');
    await studentPage.locator('#inviteAccept').click();
    await studentPage.locator('#invitePassword[autocomplete=new-password]').waitFor();
    assert.equal(await studentPage.locator('#inviteSubmit').innerText(), 'Зарегистрироваться');
  }
  async function submitStudent(account) {
    await studentPage.locator('#inviteLogin').fill(account.login);
    await studentPage.locator('#invitePassword').fill(account.password);
    await studentPage.locator('#inviteSubmit').click();
    await studentPage.locator('#dashboard:not([hidden]) #joinedClass').waitFor();
    assert.equal(await studentPage.locator('#invitePassword').inputValue(), '');
  }
  await studentPage.goto(revokedLink);
  await studentPage.locator('#inviteTitle').filter({hasText:'Приглашение недоступно'}).waitFor();
  assert.equal(await studentPage.locator('#inviteAccept').isVisible(), false);
  assert.equal(await studentPage.locator('#inviteAuth').isVisible(), false);
  const individualLink = await issueLink(syntheticInviteCode);
  assert.equal(inviteWrites, 2);
  await openInvitation(individualLink, 'Индивидуальный класс');
  assert.equal(registrations + logins + groupRequests, 0);
  assert.equal(await studentPage.locator('#inviteName').isVisible(), false);
  await submitStudent(credentials);
  await studentPage.locator('#joinedClassStatus').filter({hasText:'Приглашение принято.'}).waitFor();
  assert.equal(registrations, 1);
  assert.equal(logins + groupRequests, 0);
  // Group classes remain distinct from individual classes and are persistent.
  await page.locator('[data-back-classes]').click();
  await page.locator('[data-open-learning]').click();
  await page.locator('[data-learning-type="group"]').click();
  const groupForm = page.locator('#groupForm');
  await groupForm.waitFor();
  assert.equal(await groupForm.locator('[name="allowLessonChat"],[name="allowPrivateMessages"]').count(), 0);
  await groupForm.locator('[name="title"]').fill('Синтетическая группа ЕГЭ');
  await groupForm.locator('[name="description"]').fill('Группа с двумя участниками');
  await groupForm.locator('[name="capacity"]').fill('3');
  await groupForm.locator('[name="autoApproveInvites"]').uncheck();
  await groupForm.locator('[name="candidateMember"]').selectOption(students[0].membershipId);
  await groupForm.locator('[data-add-group-member]').click();
  await groupForm.locator('[name="candidateMember"]').selectOption(students[1].membershipId);
  await groupForm.locator('[data-add-group-member]').click();
  assert.equal(await groupForm.locator('[name="groupMember"]').count(), 2);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({path:output+'/05_group_create_top.png'});
  await groupForm.locator('.group-settings').scrollIntoViewIfNeeded();
  await page.screenshot({path:output+'/06_group_create_bottom.png'});
  await groupForm.locator('[name="candidateMember"]').selectOption(students[0].membershipId);
  await groupForm.locator('[data-add-group-member]').click();
  assert.equal(await groupForm.locator('[name="groupMember"]').count(), 2, 'duplicate student must not be added');
  await groupForm.locator('button[type="submit"]').click();
  await page.locator(`[data-open-class="${createdGroupId}"]`).waitFor();
  assert.equal(groupWrites,1);
  Object.assign(groups[0], {allowLessonChat:true, allowPrivateMessages:true});
  await page.locator('#refresh').click();
  await page.locator('#refresh:enabled').waitFor();
  await page.locator(`[data-open-class="${createdGroupId}"]`).click();
  await page.locator('.group-roster-member').first().waitFor();
  assert.equal(await page.locator('.group-roster-member').count(),2);
  await page.locator('.group-roster [data-edit-group]').click();
  const groupEdit = page.locator('#groupEditForm');
  await groupEdit.waitFor();
  assert.equal(await groupEdit.locator('[name="groupMember"]').count(),2);
  await groupEdit.locator('[name="title"]').fill('Синтетическая группа обновлена');
  await groupEdit.locator('[data-remove-group-member="'+students[1].membershipId+'"]').click();
  await groupEdit.locator('[name="candidateMember"]').selectOption(students[2].membershipId);
  await groupEdit.locator('[data-add-group-member]').click();
  await groupEdit.locator('button[type="submit"]').click();
  await page.getByText('Синтетическая группа обновлена',{exact:true}).first().waitFor();
  assert.equal(groupEdits,1);
  assert.equal(groups[0].allowLessonChat, true);
  assert.equal(groups[0].allowPrivateMessages, true);
  assert.deepEqual(groups[0].members.map(x=>x.membershipId),
    [students[0].membershipId,students[2].membershipId]);
  await page.locator('.class-detail-menu summary').click();
  await page.locator('[data-archive-class]').click();
  await decideWrite(false);
  assert.equal(groupArchives,0,'cancelled group archive must not write');
  await page.locator('[data-archive-class]').click();
  await decideWrite(true);
  await page.locator('[data-class-tab="archive"].active').waitFor();
  assert.equal(groupArchives,1);
  await page.locator('[data-restore-class="'+createdGroupId+'"]').click();
  await decideWrite(false);
  assert.equal(groupRestores,0,'cancelled group restore must not write');
  await page.locator('[data-restore-class="'+createdGroupId+'"]').click();
  await decideWrite(true);
  await page.locator('[data-class-tab="classes"].active').waitFor();
  assert.equal(groupRestores,1);
  await page.locator('[data-open-class="'+createdGroupId+'"]').click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  const groupLink = await issueLink(groupInviteCode);
  assert.equal(groupInvites,1);
  await page.reload();
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-open-class="'+createdGroupId+'"]').click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  assert.equal(await page.locator('[data-invite-code]').count(),0);
  assert.equal(await linkField.inputValue(), '', 'no group link on reload');
  assert.ok(!(await page.locator('body').innerText()).includes(groupInviteCode));
  assert.equal(unexpectedWrites,0);

  // Issuing and revoking a personal link must not rotate the general group link.
  await page.locator('[data-invite-group-member="'+students[2].membershipId+'"]').click();
  await page.locator('#quickInviteReplace').waitFor();
  assert.equal(memberInvites, 0);
  assert.ok((await page.locator('#quickInviteClass').innerText()).includes(students[2].studentName));
  await page.locator('#quickInviteReplace').click();
  await linkField.waitFor();
  const personalLink = await linkField.inputValue();
  assert.ok(personalLink === base + '/platform/student.html#invite=' + memberInviteCode);
  assert.equal(memberInvites, 1);
  await openInvitation(personalLink, groups[0].title);
  assert.equal(await studentPage.locator('#inviteName').isVisible(), false, 'a pupil in the roster already has a name');
  await page.locator('#quickInviteRevoke').click();
  await decideWrite(true);
  await page.locator('#quickInviteStatus').filter({hasText:'Личная ссылка отозвана.'}).waitFor();
  assert.equal(await linkField.inputValue(), '');
  await page.locator('#quickInviteClose').click();
  assert.equal(memberRevokes, 1);
  assert.equal(groupInvites, 1);
  await studentPage.goto(personalLink);
  await studentPage.locator('#inviteTitle').filter({hasText:'Приглашение недоступно'}).waitFor();
  await page.locator('.class-invite-card').getByText('Приглашение активно').waitFor();

  await openInvitation(groupLink, groups[0].title);
  assert.ok(await studentPage.locator('#inviteName').isVisible());
  await studentPage.locator('#inviteSwitch').click();
  await studentPage.locator('#invitePassword[autocomplete=current-password]').waitFor();
  assert.equal(await studentPage.locator('#inviteName').isVisible(), false);
  assert.equal(groupRequests + logins, 0);
  await submitStudent(existingCredentials);
  await studentPage.locator('#joinedClassStatus').filter({hasText:'Заявка отправлена. Преподаватель должен подтвердить ваше участие.'}).waitFor();
  assert.equal(logins, 1);
  assert.equal(groupRequests, 1);
  assert.equal(registrations, 1, 'existing student is not registered twice');
  await studentPage.close();
  // An individual class directly opens the matching one-lesson planning form.
  await page.locator('[data-back-classes]').click();
  await page.locator('[data-open-class="'+createdClassId+'"]').click();
  await page.locator('[data-schedule-class="'+createdClassId+'"]').first().click();
  const linkedPlan = page.locator('#lessonPlannerForm');
  await linkedPlan.waitFor();
  assert.equal(await linkedPlan.getAttribute('data-class-kind'),'individual');
  assert.equal(await linkedPlan.locator('[name="planMember"]:checked').count(),1);
  await linkedPlan.locator('[name="title"]').fill('Синтетическая планиметрия');
  await linkedPlan.locator('[data-cancel-lesson-plan]').click();
  await linkedPlan.waitFor({state:'detached'});
  assert.equal(plannedLessonWrites,0,'cancelling the draft never writes');
  assert.equal(await page.locator('#tasWriteDialog[open]').count(),0);
  await page.locator('[data-create-one-time]').click();
  await page.locator('#lessonPlannerForm [name="title"]').fill('Синтетическое разовое');
  await page.locator('#lessonPlannerForm [name="planMember"][value="'+students[0].membershipId+'"]').check();
  await page.locator('#lessonPlannerForm [name="planMember"][value="'+students[2].membershipId+'"]').check();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:output+'/07_onetime_create.png'});
  await page.locator('#lessonPlannerForm [name="description"]').scrollIntoViewIfNeeded();
  await page.screenshot({path:output+'/13_lesson_create_bottom.png'});
  await page.locator('#lessonPlannerForm button[type="submit"]').click();
  await page.locator('[data-create-one-time]').waitFor();
  assert.equal(plannedLessonWrites,1);
  assert.equal(plannedLessonRequests[0].individualClassId,null);
  assert.equal(plannedLessonRequests[0].groupClassId,null);
  assert.equal(plannedLessonRequests[0].participants.length,2);
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-open-class="'+createdClassId+'"]').click();
  await page.locator('[data-schedule-class="'+createdClassId+'"]').first().click();
  await page.locator('#lessonPlannerForm [name="title"]').fill('Синтетическая планиметрия');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:output+'/12_lesson_create_top.png'});
  await page.locator('#lessonPlannerForm button[type="submit"]').click();
  await page.locator('[data-create-one-time]').waitFor();
  assert.equal(plannedLessonWrites,2);
  assert.equal(plannedLessonRequests[1].individualClassId,createdClassId);
  assert.equal(plannedLessonRequests[1].groupClassId,null);
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-open-class="'+createdGroupId+'"]').click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();
  await page.locator('[data-schedule-class="'+createdGroupId+'"]').click();
  await page.locator('#lessonPlannerForm [name="title"]').fill('Синтетическая групповая тема');
  await page.locator('#lessonPlannerForm button[type="submit"]').click();
  await page.locator('[data-create-one-time]').waitFor();
  assert.equal(plannedLessonWrites,3);
  assert.equal(plannedLessonRequests[2].groupClassId,createdGroupId);
  assert.deepEqual(plannedLessonRequests[2].participants.map(x=>x.membershipId),
    [students[0].membershipId,students[2].membershipId]);
  { // Native recurring form uses the atomic schedule endpoint and no old preview modal.
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-open-class="'+createdClassId+'"]').click();
  await page.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();
  assert.equal(await page.locator('[data-open-count-plan]').count(),0);
  await page.locator('[data-new-schedule-rule]').click();
  const form=page.locator('#classScheduleRuleForm');
  assert.equal(await form.locator('[name="repeatWeekly"]').isChecked(),true);
  assert.equal(await form.locator('[name="endsOn"]').inputValue(),shiftCalendarDay(await form.locator('[name="startsOn"]').inputValue(),27));
  await form.locator('[name="startTime"]').fill('15:30');
  await page.locator('[data-cancel-schedule-rule]').click();
  await form.waitFor({state:'detached'});
  assert.equal(scheduleWrites,0,'cancelled schedule never writes');
  const from=shiftCalendarDay(calendarDay(Date.now(),'America/Los_Angeles'),1),until=shiftCalendarDay(from,27);
  await page.locator('[data-new-schedule-rule]').click();
  await form.locator('[name="startsOn"]').fill(from);await form.locator('[name="endsOn"]').fill(until);
  await form.locator('[name="scheduleDay"][value="1"]').check();
  await form.locator('[name="scheduleDay"][value="4"]').check();
  await form.locator('[name="startTime"]').fill('15:00');
  await form.locator('button[type="submit"]').click();
  await page.locator('.class-rule-row').first().waitFor();
  assert.equal(scheduleWrites,1);assert.equal(scheduleRules[0].daysMask,5);assert.equal(scheduleRules[0].classId,createdClassId);
  assert.equal(scheduleRules[0].timeZoneId,'America/Los_Angeles'); assert.equal(scheduleRules[0].startsOn,from);assert.equal(scheduleRules[0].endsOn,until);
  const saved=()=>lessons.filter(l=>l.scheduleFixture===scheduleRules[0].id);
  assert.equal(saved().length,8);assert.ok(saved().every(l=>calendarTime(l.lessonAt,'America/Los_Angeles')==='15:00'));
  await page.locator('[data-new-schedule-rule]').click();
  await form.locator('[name="scheduleDay"][value="1"]').check();await form.locator('[name="startTime"]').fill('15:30');
  await form.locator('button[type="submit"]').click();await page.locator('#notice').filter({hasText:'Конфликт'}).waitFor();
  assert.equal(scheduleWrites,1);assert.equal(saved().length,8);
  await page.locator('[data-cancel-schedule-rule]').click();
  await page.locator('[data-edit-schedule-rule]').first().click();await form.locator('[name="startTime"]').fill('16:00');
  await form.locator('button[type="submit"]').click();await page.locator('#notice').filter({hasText:'Уже сохранены будущие занятия'}).waitFor();
  assert.equal(saved().length,8);assert.equal(scheduleEdits,0);
  await form.locator('[name="startTime"]').fill('15:00');await form.locator('[name="endsOn"]').fill(shiftCalendarDay(until,7));
  await form.locator('button[type="submit"]').click();await form.waitFor({state:'detached'});
  assert.equal(scheduleEdits,1);assert.equal(saved().length,10);
  await page.reload();await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');await page.locator('#loginForm [name="password"]').fill('synthetic-password');await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();await page.locator('[data-view="overview"]').click();await page.locator('[data-open-class="'+createdClassId+'"]').click();await page.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();
  await page.locator('.class-rule-row').getByText(/15:00/).waitFor();await page.locator('[data-disable-schedule-rule]').first().click();await decideWrite(true);await page.locator('.class-rule-row').waitFor({state:'detached'});
  assert.equal(scheduleDisables,1);assert.equal(scheduleRules[0].isActive,false);assert.equal(saved().length,10,'disabling preserves saved lessons');
  await page.locator('[data-back-classes]').click();await page.locator('[data-open-class="'+createdGroupId+'"]').click();await page.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();await page.locator('[data-new-schedule-rule]').click();
  await form.locator('[name="repeatWeekly"]').uncheck();assert.equal(await form.locator('[name="endsOn"]').isVisible(),false);assert.equal(await form.locator('[data-repeat-days]').isVisible(),false);
  await form.locator('[name="startsOn"]').fill(from);await form.locator('[name="startTime"]').fill('16:00');await form.locator('button[type="submit"]').click();await form.waitFor({state:'detached'});
  assert.equal(scheduleWrites,2);assert.equal(scheduleRules.length,1,'one-time lesson stores no repeat rule');assert.ok(lessons.some(l=>l.groupClassId===createdGroupId&&l.scheduleFixture&&calendarDay(l.lessonAt,'America/Los_Angeles')===from));
  await page.screenshot({path:output+'/15_class_schedule.png'});assert.equal(unexpectedWrites,0);
  }
  // Old unbounded rules may still exist in historical data: seed separate legacy examples
  // so downstream day/week tests exercise backwards-compatible read projections.
  scheduleRules.push({id:'legacy-individual-rule',classId:createdClassId,classKind:'individual',daysMask:5,startMinute:960,durationMinutes:60,timeZoneId:'America/Los_Angeles',isActive:true,revision:1},
    {id:'legacy-group-rule',classId:createdGroupId,classKind:'group',daysMask:1,startMinute:960,durationMinutes:60,timeZoneId:'America/Los_Angeles',isActive:true,revision:1});
  // Day calendar: reads survive reload, with no writes merely by browsing.
  lessons.push({id:'calendar-saved',lessonAt:'2026-11-16T13:00:00Z',title:'Сохранённый урок календаря',
    participants:[{membershipId:students[0].membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]});
  lessons.push(
    {id:'calendar-overnight',lessonAt:'2026-11-18T07:30:00Z',title:'Ночной переход',
      participants:[{membershipId:students[0].membershipId,durationMinutes:120,attendanceStatus:'Unknown'}]},
    {id:'calendar-sunday',lessonAt:'2026-11-22T08:00:00Z',title:'Воскресное занятие',
      participants:[{membershipId:students[0].membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]}
  );
  const beforeCalendar = JSON.stringify({lessons,scheduleRules});
  const writesBeforeCalendar = plannedLessonWrites;
  await page.reload();
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-view="lessons"]').click();
  const chooseDay = async day => {
    await page.locator('#calendarDate').fill(day);
    await page.locator('#calendarDate').dispatchEvent('change');
  };
  await chooseDay('2026-11-16');
  await page.locator('[data-calendar-lesson="calendar-saved"]').waitFor();
  assert.equal(await page.locator('[data-calendar-rule]').count(),2);
  assert.match(await page.locator('[data-calendar-lesson="calendar-saved"]').innerText(),/05:00–06:00/);
  await page.locator('[data-calendar-shift="1"]').click();
  assert.equal(await page.locator('#calendarDate').inputValue(),'2026-11-17');
  assert.equal(await page.locator('[data-calendar-rule]').count(),0);
  await page.locator('[data-calendar-shift="-1"]').click();
  await page.locator('[data-calendar-today]').click();
  assert.equal(await page.locator('#calendarDate').inputValue(),calendarDay(Date.now(),'America/Los_Angeles'));
  await chooseDay('2030-01-01');
  await page.locator('[data-calendar-empty]').waitFor();
  await page.locator('[data-calendar-new]').click();
  assert.equal(await page.locator('#lessonPlannerForm [name="lessonDate"]').inputValue(),'2030-01-01');
  await page.locator('#lessonPlannerForm [data-cancel-lesson-plan]').click();
  await chooseDay('2026-11-16');
  const slot = page.locator('[data-calendar-rule]').first();
  const slotRuleId = await slot.getAttribute('data-calendar-rule');
  const slotRule = scheduleRules.find(r=>r.id === slotRuleId);
  await slot.locator('[data-plan-rule]').click();
  const slotPlan = page.locator('#lessonPlannerForm');
  assert.equal(await slotPlan.locator('[name="lessonDate"]').inputValue(),'2026-11-16');
  assert.equal(await slotPlan.locator('[name="lessonStart"]').inputValue(),'16:00');
  assert.equal(await slotPlan.locator('[name="lessonEnd"]').inputValue(),calendarTime(Date.parse('2026-11-17T00:00:00Z')+slotRule.durationMinutes*60000,'America/Los_Angeles'));
  await slotPlan.locator('[data-cancel-lesson-plan]').click();
  assert.equal(JSON.stringify({lessons,scheduleRules}),beforeCalendar,'calendar projections never mutate persisted records');
  assert.equal(plannedLessonWrites,writesBeforeCalendar);
  await page.locator('[data-calendar-rule]').first().locator('[data-plan-rule]').click();
  await page.locator('#lessonPlannerForm [name="title"]').fill('Из слота календаря');
  await page.locator('#lessonPlannerForm button[type="submit"]').click();
  await page.locator('[data-calendar-lesson]').filter({hasText:'Из слота календаря'}).waitFor();
  assert.equal(plannedLessonWrites,writesBeforeCalendar+1);
  assert.equal(plannedLessonRequests.at(-1).participants[0].durationMinutes,slotRule.durationMinutes);
  assert.equal(plannedLessonRequests.at(-1).lessonAt,'2026-11-17T00:00:00.000Z', 'planner stores the selected Los Angeles local time');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:output+'/37_calendar_day.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  const overflow = await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
    elements:[...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.width && (r.right>innerWidth+1 || r.left < -1);})
      .slice(0,12).map(el=>({tag:el.tagName,class:el.className,width:el.getBoundingClientRect().width}))}));
  assert.equal(overflow.scroll>overflow.width,false,'calendar fits mobile width: '+JSON.stringify(overflow));
  await page.screenshot({path:output+'/37_calendar_day_mobile.png'});
  assert.equal(unexpectedWrites,0);
  // Week view reuses the day projection and existing planner, with no implicit writes.
  await page.setViewportSize({width:1348,height:926});
  await page.reload();
  await page.locator('#loginForm [name="email"]').fill('teacher@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-view="lessons"]').click();
  await chooseDay('2026-11-18');
  await page.locator('[data-calendar-mode="week"]').click();
  assert.equal(await page.locator('[data-calendar-open-day]').count(),7);
  await page.locator('[data-calendar-open-day="2026-11-16"]').waitFor();
  await page.locator('[data-calendar-open-day="2026-11-22"]').waitFor();
  await page.locator('[data-calendar-cell="2026-11-16"] [data-calendar-lesson="calendar-saved"]').waitFor();
  assert.equal(await page.locator('[data-calendar-cell="2026-11-16"] [data-calendar-rule]').count(),1,'materialized lesson replaces its matching projected rule');
  assert.equal(await page.locator('[data-calendar-cell="2026-11-18"] [data-calendar-rule]').count(),1);
  const night = page.locator('[data-calendar-hour="0"] [data-calendar-cell="2026-11-18"] [data-calendar-lesson="calendar-overnight"]');
  await night.waitFor();
  await page.locator('[data-calendar-cell="2026-11-22"] [data-calendar-lesson="calendar-sunday"]').waitFor();
  const beforeWeek = JSON.stringify({lessons,scheduleRules});
  const writesBeforeWeek = plannedLessonWrites;
  await page.locator('[data-calendar-shift="1"]').click();
  assert.equal(await page.locator('#calendarDate').inputValue(),'2026-11-25');
  await page.locator('[data-calendar-open-day="2026-11-23"]').waitFor();
  await page.locator('[data-calendar-shift="-1"]').click();
  await page.locator('[data-calendar-today]').click();
  assert.equal(await page.locator('#calendarDate').inputValue(),calendarDay(Date.now(),'America/Los_Angeles'));
  await page.locator('[data-calendar-open-day="'+calendarDay(Date.now(),'America/Los_Angeles')+'"][aria-current="date"]').waitFor();
  await chooseDay('2027-01-03');
  assert.equal(await page.locator('[data-calendar-open-day]').first().getAttribute('data-calendar-open-day'),'2026-12-28');
  await chooseDay('2026-11-18');
  await page.locator('[data-calendar-cell="2026-11-18"] [data-plan-rule]').click();
  assert.equal(await page.locator('#lessonPlannerForm [name="lessonDate"]').inputValue(),'2026-11-18');
  assert.equal(await page.locator('#lessonPlannerForm [name="lessonStart"]').inputValue(),'16:00');
  await page.locator('#lessonPlannerForm [data-cancel-lesson-plan]').click();
  await page.locator('[data-calendar-slot="2026-11-22"][data-slot-minute="540"]').click();
  assert.equal(await page.locator('#lessonPlannerForm [name="lessonDate"]').inputValue(),'2026-11-22');
  assert.equal(await page.locator('#lessonPlannerForm [name="lessonStart"]').inputValue(),'09:00');
  await page.locator('#lessonPlannerForm [data-cancel-lesson-plan]').click();
  assert.equal(JSON.stringify({lessons,scheduleRules}),beforeWeek);
  assert.equal(plannedLessonWrites,writesBeforeWeek,'week navigation and cancellation never create lessons');
  await page.locator('[data-calendar-open-day="2026-11-22"]').click();
  assert.equal(await page.locator('[data-calendar-mode="day"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#calendarDate').inputValue(),'2026-11-22');
  await page.locator('[data-calendar-lesson="calendar-sunday"]').waitFor();
  await page.locator('[data-calendar-mode="week"]').click();
  await page.locator('[data-calendar-slot="2026-11-22"][data-slot-minute="540"]').click();
  await page.locator('#lessonPlannerForm [name="title"]').fill('Недельное занятие');
  await page.locator('#lessonPlannerForm [name="planMember"][value="'+students[0].membershipId+'"]').check();
  await page.locator('#lessonPlannerForm button[type="submit"]').click();
  await page.locator('[data-calendar-cell="2026-11-22"] [data-calendar-lesson]').filter({hasText:'Недельное занятие'}).waitFor();
  assert.equal(plannedLessonWrites,writesBeforeWeek+1);
  assert.equal(plannedLessonRequests.at(-1).lessonAt,'2026-11-22T17:00:00.000Z');
  assert.deepEqual(calendarWeekDays(await page.locator('#calendarDate').inputValue()),calendarWeekDays('2026-11-22'));
  // Reference 38 clock marker updates without re-rendering or losing grid scroll.
  await page.clock.setSystemTime(new Date('2026-11-18T14:00:00Z'));
  await chooseDay('2026-11-18');
  assert.equal(await page.locator('.calendar-week-grid td.is-today').count(),24);
  assert.equal(await page.locator('[data-calendar-now]').getAttribute('aria-label'),'Текущее время: 06:00');
  await page.clock.fastForward(125000);
  assert.notEqual(await page.locator('[data-calendar-now]').getAttribute('aria-label'),'Текущее время: 06:00');
  assert.match(await page.locator('[data-calendar-now]').getAttribute('aria-label'),/06:0[12]/);
  await chooseDay('2026-11-25');
  assert.equal(await page.locator('[data-calendar-now]').count(),0,'no clock marker in another week');
  await chooseDay('2026-11-18');
  await page.locator('.calendar-week-scroll').evaluate(el=>{el.scrollTop=el.querySelector('[data-calendar-hour="6"]').offsetTop-100;});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:output+'/38_calendar_week.png'});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'week scroll stays inside calendar on mobile');
  const weekScroll = page.locator('.calendar-week-scroll');
  assert.equal(await weekScroll.evaluate(el=>el.scrollWidth>el.clientWidth),true);
  await weekScroll.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  assert.ok(await weekScroll.evaluate(el=>el.scrollLeft)>0,'Sunday can be reached by horizontal scrolling');
  await page.screenshot({path:output+'/38_calendar_week_mobile.png'});
  assert.equal(unexpectedWrites,0);
  console.log('PASS: week calendar reload, Monday/Sunday and year boundaries, overnight, navigation, day switching, planner and mobile scroll');
  console.log('PASS: day calendar reload, navigation, separate lesson/rule states and timezone-safe planner');
  console.log('PASS: Meleto 15 recurring schedule (create/edit/disable, no phantom lessons)');
  console.log('PASS: Meleto 07/12/13 lesson planning and linked individual/group classes');
  console.log('PASS: group creation/edit/enrollment/archive/restore/invitation at Meleto 1348×926');
  assert.deepEqual(nativeDialogs,[],'no browser dialogs in the native cabinet');
} finally {
  await browser.close();
}
