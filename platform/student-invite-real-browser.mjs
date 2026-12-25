// Run from the repository root with board-prototype's dependencies, Playwright and Chromium:
// TAS_STUDENT_INVITE_ONLY=1 TAS_BOARD_TEST_ONLY=1 TAS_SIGNALR_RT02_TEST_ONLY=1 \
// TAS_SIGNALR_HOSTED_TEST_ONLY=1 bash platform/scripts/calendar-real-browser.sh
// Full hosted-cabinet contract, disposable PostgreSQL only. No API mocks, real clipboard.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { openSignalRCompatibilityFixture, switchSignalRFixtureWriter } from './board-prototype/postgres.mjs';

const origin = 'http://127.0.0.1:18081';
const cabinet = origin + '/board-pilot/cabinet/';
const pupilUrl = cabinet + 'student.html';
const env = process.env;
for (const flag of ['TAS_STUDENT_INVITE_ONLY','TAS_BOARD_TEST_ONLY','TAS_SIGNALR_RT02_TEST_ONLY','TAS_SIGNALR_HOSTED_TEST_ONLY'])
  assert.equal(env[flag], '1', 'Run with the isolated hosted-browser fixture only');
assert.equal(env.TAS_REAL_API, origin);
const connection = env.BOARD_TEST_DATABASE_URL;
assert.ok(/^postgres:\/\/platform_tests:[0-9a-f]{48}@127\.0\.0\.1:15439\/platform_tests$/.test(connection),
  'Dedicated loopback database required');
const html = await fetch(pupilUrl, {redirect:'error'}).then(r=>r.text());
assert.ok(html.includes('name="tas-board-transport" content="signalr-test"'), 'Expected the test-only hosted cabinet');

// Only a new, empty board schema is allowed. No existing journal is modified.
const pg = createRequire(new URL('./board-prototype/package.json', import.meta.url))('pg');
async function sql(text, params) {
  const db = new pg.Client({connectionString:connection});
  await db.connect();
  try { return await db.query(text, params); } finally { await db.end(); }
}
assert.equal((await sql("SELECT 1 FROM pg_namespace WHERE nspname IN ('tas_board_pilot','tas_board_rt02_test')")).rowCount, 0);
const journal = await openSignalRCompatibilityFixture(connection);
await journal.close();
await switchSignalRFixtureWriter(connection,'socketio','paused');
await switchSignalRFixtureWriter(connection,'paused','signalr');
await sql('ALTER SCHEMA tas_board_rt02_test RENAME TO tas_board_pilot');

const output = env.TAS_SCREENSHOT_DIR || 'test-results/student-invite';
await mkdir(output,{recursive:true});
const browser = await chromium.launch({headless:true, executablePath:env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined});
const scriptErrors = [], mutations = [];
const suffix = randomBytes(6).toString('hex');
const login = 'student_' + suffix;
const password = 'Test-9!' + randomBytes(16).toString('hex');
const displayName = 'Тестовый ученик';
const board = (page, kind, id) => page.locator('#studentBoardList [data-open-class-board="'+kind+'/'+id+'"]');
const response = (page,path) => page.waitForResponse(r=>r.request().method()==='POST' && r.url()===origin+'/api/v1/'+path);
const picture = (page,name,mask=[]) => page.screenshot({path:output+'/'+name+'.png',mask});
async function openPage(width, teacher=false, existing) {
  const ctx = existing || await browser.newContext({viewport:{width,height:844},locale:'ru-RU',serviceWorkers:'block'});
  if (!existing) {
    await ctx.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    if (teacher) await ctx.grantPermissions(['clipboard-write','clipboard-read'],{origin});
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => scriptErrors.push(e.name));
  page.on('request', r => {
    const {pathname} = new URL(r.url());
    if (r.method()==='POST' && pathname.startsWith('/api/v1/student-invitations/') && !pathname.endsWith('/preview'))
      mutations.push(pathname.split('/').pop());
  });
  return page;
}

async function mobileLayout(page, scope) {
  for (const width of [320,390]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1), 'Page overflow at '+width);
    assert.ok(await page.locator(scope).evaluate(el=>[...el.querySelectorAll('input,button')].every(control=>{
      const r=control.getBoundingClientRect();
      return !r.width || (r.left>=-1 && r.right<=innerWidth+1 && r.height>=40);
    })), 'Control outside '+scope+' or too small at '+width);
  }
}
async function tabTo(page, id) {
  for (let n=0; n<16; n++) {
    if (await page.evaluate(()=>document.activeElement?.id)===id) { await page.keyboard.press('Enter'); return; }
    await page.keyboard.press('Tab');
  }
  assert.fail('Control unreachable by keyboard: '+id);
}
async function preview(page, link, expectedTitle) {
  const count = mutations.length;
  const reply = response(page, 'student-invitations/preview');
  await page.goto(link);
  assert.equal((await reply).status(),200);
  const card = page.locator('#invitePreview');
  await card.waitFor();
  await page.getByRole('button',{name:'Принять приглашение',exact:true}).waitFor();
  assert.ok((await card.innerText()).includes(expectedTitle),'Expected class title in invitation');
  assert.equal(await page.locator('#inviteAuth').isVisible(),false);
  assert.equal(await page.locator('#loginForm').isVisible(),false);
  assert.equal(mutations.length,count,'Opening a link must not submit an invitation');
}
async function signUpPage(page, group) {
  await tabTo(page,'inviteAccept');
  await page.locator('#inviteAuth').waitFor();
  assert.equal(await page.locator('#inviteName').isVisible(),group);
  assert.equal(await page.locator('input[name=workspace]:visible,input[name=code]:visible').count(),0);
  assert.doesNotMatch(await page.locator('#inviteAuth').innerText(),/пространств|код ученика/i);
  await mobileLayout(page,'#inviteAuth');
}
async function submit(page, username, create) {
  await page.locator('#inviteLogin').fill(username);
  await page.locator('#invitePassword').fill(password);
  const reply = response(page, create ? 'student-invitations/register' : 'student-sessions/login');
  await page.locator('#invitePassword').press('Enter');
  const result = await reply;
  assert.ok(result.ok(),'Unexpected '+(create?'registration':'login')+' response '+result.status());
}
async function openBoard(page, kind, id, joined=false) {
  const target = joined ? page.locator('#joinedBoard') : board(page,kind,id);
  await target.waitFor();
  const permit = page.waitForResponse(r=>r.url().endsWith('/student/board-prototype/classes/'+kind+'/'+id+'/permit'));
  await target.click();
  assert.equal((await permit).status(),200);
  await page.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  await page.frameLocator('dialog iframe').locator('.excalidraw canvas').first().waitFor();
}

try {
  const teacher = await openPage(1348,true);
  await teacher.goto(cabinet+'teacher.html');
  await teacher.locator('#toggleRegistration').click();
  const form = teacher.locator('#registerForm');
  await form.locator('[name=email]').fill('invite-'+suffix+'@example.invalid');
  const teacherPassword = 'Test-7!'+randomBytes(18).toString('hex');
  for (const field of ['password','confirmPassword']) await form.locator('[name='+field+']').fill(teacherPassword);
  const signedIn = response(teacher,'teacher-sessions');
  await form.locator('[type=submit]').click();
  const session = await (await signedIn).json();
  await teacher.locator('#app:not([hidden])').waitFor();
  async function teacherApi(path, body) {
    const res = await fetch(origin+'/api/v1/teacher/'+path, {redirect:'error',method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.accessToken},body:JSON.stringify(body)});
    assert.ok(res.ok,path+' HTTP '+res.status);
    return res.json();
  }
  const makeGroup = (title, autoApproveInvites=true) => teacherApi('groups',{requestId:randomUUID(),title,autoApproveInvites});
  const group = await makeGroup('Алгебра • тест');
  const members = async item => (await teacherApi('groups')).find(g=>g.id===item.id).members;
  const groupLink = async item => {
    const invite=await teacherApi('groups/'+item.id+'/invitation',{expectedRevision:item.revision,quickLink:true});
    return {link:pupilUrl+'#invite='+invite.code,revision:invite.revision};
  };
  await teacher.locator('#teacherNav [data-view="overview"]').click();
  await teacher.locator('#refresh').click();
  await teacher.locator('[data-open-class="'+group.id+'"]').click();
  await teacher.locator('#quickInviteOpen').press('Enter');
  const modal = teacher.locator('#quickInviteDialog');
  await modal.waitFor();
  await teacher.locator('#quickInviteCopy').click();
  await teacher.waitForFunction(async()=> {
    const field = document.getElementById('quickInviteUrl');
    return field?.value?.includes('#invite=') && await navigator.clipboard.readText()===field.value;
  });
  const copied = await teacher.evaluate(()=>navigator.clipboard.readText());
  assert.ok(copied.startsWith(pupilUrl+'#invite=') && /^#invite=[a-f\d]{64}$/i.test(new URL(copied).hash));
  await picture(teacher,'01-teacher',[teacher.locator('#quickInviteUrl')]);
  await teacher.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  console.log('PASS teacher copied real class invitation link');

  const pupil = await openPage(390);
  await preview(pupil,copied,group.title);
  await mobileLayout(pupil,'#invitePreview');
  await picture(pupil,'02-invitation');
  await signUpPage(pupil,true);
  assert.deepEqual(mutations,[]);
  assert.equal((await members(group)).length,0);
  await picture(pupil,'03-registration');
  await pupil.locator('#inviteName').fill(displayName);
  await submit(pupil,login,true);
  await pupil.locator('#joinedClassTitle').filter({hasText:group.title}).waitFor();
  await board(pupil,'group',group.id).waitFor();
  assert.equal(new URL(pupil.url()).hash,'');
  const roster = await members(group);
  assert.equal(roster.length,1);
  assert.ok(roster[0].isApproved && roster[0].studentName===displayName);
  await picture(pupil,'04-joined');
  await openBoard(pupil,'group',group.id,true);
  await picture(pupil,'05-board');
  await pupil.reload();
  await board(pupil,'group',group.id).waitFor();
  assert.deepEqual(mutations,['register'],'No duplicate registration or acceptance on reload');
  console.log('PASS 320/390 px, keyboard, signup after explicit consent, correct roster, reload, live SignalR board');

  const second=await makeGroup('Геометрия • тест');
  const existing=await openPage(390);
  await preview(existing,(await groupLink(second)).link,second.title);
  await signUpPage(existing,true);
  await existing.locator('#inviteSwitch').click();
  assert.equal(await existing.locator('#inviteName').isVisible(),false);
  assert.equal(await existing.locator('#loginForm').isVisible(),false);
  await submit(existing,login,false);
  await board(existing,'group',second.id).waitFor();
  assert.deepEqual((await members(second)).map(m=>m.membershipId),[roster[0].membershipId]);
  const pending = await makeGroup('Заявка • тест',false);
  const active = await openPage(390,false,existing.context());
  await preview(active,(await groupLink(pending)).link,pending.title);
  assert.equal((await members(pending)).length,0);
  const accepted=response(active,'student-invitations/accept');
  await active.locator('#inviteAccept').click();
  assert.equal((await accepted).status(),200);
  await active.locator('#joinedClassStatus').waitFor();
  const waiting=await members(pending);
  assert.equal(waiting.length,1);
  assert.equal(waiting[0].isApproved,false);
  assert.equal(await board(active,'group',pending.id).count(),0);
  await active.locator('#logout').click();
  await active.locator('#inviteLogin').waitFor();
  assert.equal(await active.locator('#loginForm,#inviteUseLegacy,#classInvitationForm,#groupInvitationForm').count(),0);
  await submit(active,login,false);
  await board(active,'group',second.id).waitFor();
  assert.equal(await board(active,'group',pending.id).count(),0);
  console.log('PASS existing account, explicit logged-in accept, approval required, ordinary password login');

  const [program] = await teacherApi('programs');
  async function createClass(studentName) {
    const member = await teacherApi('students',{requestId:randomUUID(),programId:program.id,studentName});
    const item = await teacherApi('classes',{requestId:randomUUID(),studentMembershipId:member.membershipId,title:studentName,durationMinutes:60});
    return {item,member};
  }
  const {item,member} = await createClass('Индивидуальный ученик');
  // A pre-existing pupil has a teacher-maintained card and an actual class board before claiming access.
  await teacher.reload();
  await teacher.locator('#app:not([hidden])').waitFor();
  await teacher.locator('#teacherNav [data-view="overview"]').click();
  await teacher.locator('[data-open-class="'+item.id+'"]').click();
  await teacher.locator('.class-detail-banner [data-open-class-board="'+item.id+'"]').click();
  const teacherBoard = teacher.frameLocator('dialog iframe');
  await teacherBoard.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  await teacherBoard.getByTitle(/^(Прямоугольник|Rectangle)/).first().click();
  const bounds = await teacher.locator('dialog iframe').boundingBox();
  await teacher.mouse.move(bounds.x+310,bounds.y+220);
  await teacher.mouse.down();
  await teacher.mouse.move(bounds.x+405,bounds.y+290,{steps:5});
  await teacher.mouse.up();
  const editor = teacher.frame({url:origin+'/board-pilot/board/'});
  await editor.waitForFunction(()=>window.__BOARD_EDITOR?.getSceneElements().length===1 && document.querySelector('#status')?.textContent==='Сохранено');
  const shape = await editor.evaluate(()=>window.__BOARD_EDITOR.getSceneElements()[0].id);
  const individual = await teacherApi('classes/'+item.id+'/invitation',{expectedRevision:item.revision,quickLink:true});
  const solo = await openPage(390);
  await preview(solo,pupilUrl+'#invite='+individual.code,'Индивидуальный класс');
  await signUpPage(solo,false);
  await submit(solo,'solo_'+suffix,true);
  await board(solo,'individual',item.id).waitFor();
  assert.equal((await teacherApi('classes')).find(c=>c.id===item.id).invitationStatus,'accepted');
  assert.equal(await solo.locator('#studentName').innerText(),'Индивидуальный ученик');
  assert.equal((await teacherApi('classes')).find(c=>c.id===item.id).studentMembershipId,member.membershipId);
  assert.equal((await teacherApi('students')).filter(p=>p.studentName==='Индивидуальный ученик').length,1);
  await solo.reload();
  await openBoard(solo,'individual',item.id);
  const canvas = solo.frame({url:origin+'/board-pilot/board/'});
  await canvas.waitForFunction(id=>window.__BOARD_EDITOR?.getSceneElements().some(s=>s.id===id),shape);
  await picture(solo,'06-existing-board');
  console.log('PASS existing pupil: one original card, unchanged membership and class, original teacher drawing visible after reload');

  for (const expired of [false,true]) {
    const invalid=await makeGroup(expired?'Истекло':'Отозвано');
    const {link,revision}=await groupLink(invalid);
    if (expired) {
      const updated=await sql('UPDATE platform."TeacherGroupClasses" SET "InvitationExpiresAt"=NOW()-INTERVAL \'1 hour\' WHERE "Id"=$1 AND "WorkspaceId"=$2',[invalid.id,session.workspaceId]);
      assert.equal(updated.rowCount,1);
    } else await teacherApi('groups/'+invalid.id+'/invitation/revoke',{expectedRevision:revision});
    const rejected=await openPage(320);
    const before=mutations.length;
    const unavailable=response(rejected,'student-invitations/preview');
    await rejected.goto(link);
    assert.equal((await unavailable).status(),404);
    await rejected.getByText(/недействитель|ист[её]к|недоступн|отозван|новую ссылку/i).first().waitFor();
    assert.equal(await rejected.locator('#inviteAccept:visible,#inviteAuth:visible,#loginForm:visible').count(),0);
    assert.equal(mutations.length,before);
    assert.equal((await members(invalid)).length,0);
    await rejected.context().close();
  }
  console.log('PASS revoked and expired invitations show a clear message without creating a membership');

  const prior = await teacherApi('students',{requestId:randomUUID(),programId:program.id,studentName:'Ученик из списка'});
  const personal = await teacherApi('groups',{requestId:randomUUID(),title:'Группа с участником',memberIds:[prior.membershipId]});
  const shared = await groupLink(personal);
  await teacher.locator('dialog[aria-label="Доска класса"] header [data-board-back]').click();
  await teacher.locator('dialog[aria-label="Доска класса"]').waitFor({state:'detached'});
  await teacher.reload();
  await teacher.locator('#app:not([hidden])').waitFor();
  await teacher.locator('#teacherNav [data-view="overview"]').click();
  await teacher.locator('[data-open-class="'+personal.id+'"]').click();
  await teacher.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
  await teacher.locator('[data-invite-group-member="'+prior.membershipId+'"]').click();
  await teacher.locator('#quickInviteReplace').click();
  await teacher.locator('#quickInviteCopy').waitFor();
  const replaced = await teacher.locator('#quickInviteUrl').inputValue();
  await teacher.locator('#quickInviteRevoke').click();
  await teacher.locator('#tasWriteDialog[open] [data-tas-write-apply]').click();
  await teacher.locator('#quickInviteStatus').filter({hasText:'отозвана'}).waitFor();
  const personalStudent=await openPage(390);
  const old=response(personalStudent,'student-invitations/preview');
  await personalStudent.goto(replaced);
  assert.equal((await old).status(),404);
  await teacher.locator('#quickInviteReplace').click();
  await teacher.locator('#quickInviteCopy').waitFor();
  const link=await teacher.locator('#quickInviteUrl').inputValue();
  assert.ok(link!==replaced);
  await teacher.locator('#quickInviteClose').click();
  await personalStudent.goto('about:blank');
  await preview(personalStudent,link,'Групповой класс');
  await signUpPage(personalStudent,false);
  await submit(personalStudent,'prior_'+suffix,true);
  await board(personalStudent,'group',personal.id).waitFor();
  assert.equal(await personalStudent.locator('#studentName').innerText(),'Ученик из списка');
  assert.deepEqual((await members(personal)).map(m=>m.membershipId),[prior.membershipId]);
  const checkLink=await openPage(390);
  await preview(checkLink,shared.link,personal.title);
  await checkLink.goto('about:blank');
  const used=response(checkLink,'student-invitations/preview');
  await checkLink.goto(link);
  assert.equal((await used).status(),404);
  await checkLink.context().close();
  console.log('PASS group member retains original card, revoke/reissue affects only personal link, no reuse or duplicate');

  // Emulate an imported workspace where the teacher must choose between two subjects.
  const optionalProgram=randomUUID();
  await sql('UPDATE platform."Programs" SET "Code"=$1 WHERE "Id"=$2 AND "WorkspaceId"=$3',['MATH',program.id,session.workspaceId]);
  await sql('INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt") VALUES ($1,$2,$3,$4,true,NOW())',
    [optionalProgram,session.workspaceId,'PHYSICS','Физика']);
  const imported = await makeGroup('Новый предмет');
  await teacher.locator('[data-back-classes]').click();
  await teacher.locator('#classSearch').waitFor();
  await teacher.locator('#refresh').click();
  await teacher.locator('#refresh:not([disabled])').waitFor();
  await teacher.locator('#classSearch').fill(imported.title);
  await teacher.locator('#classSearch').press('Enter');
  await teacher.locator('[data-open-class="'+imported.id+'"]').click();
  const programNeeded=response(teacher,'teacher/groups/'+imported.id+'/invitation');
  await teacher.locator('#quickInviteOpen').click();
  assert.equal((await programNeeded).status(),409);
  await teacher.locator('#quickInviteProgramField .tas-select-trigger').click();
  await teacher.getByRole('option',{name:'Физика'}).click();
  await teacher.locator('#quickInviteReplace').click();
  await teacher.locator('#quickInviteCopy').waitFor();
  const next=await openPage(390);
  await preview(next,await teacher.locator('#quickInviteUrl').inputValue(),imported.title);
  await signUpPage(next,true);
  await next.locator('#inviteName').fill('Новый ученик физики');
  await submit(next,'physics_'+suffix,true);
  await board(next,'group',imported.id).waitFor();
  assert.equal((await teacherApi('students')).find(p=>p.studentName==='Новый ученик физики').programId,optionalProgram);
  console.log('PASS multi-program group: teacher chooses program before sending link, registration attached to that program');
  assert.deepEqual(scriptErrors,[]);
} finally { await browser.close(); }
