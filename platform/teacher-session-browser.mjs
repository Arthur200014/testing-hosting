import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Synthetic, isolated session/cache boundary and failure-retry check.
// No requests are sent to any real backend: the API host is fully intercepted.
const base = process.env.TAS_BROWSER_BASE || 'http://127.0.0.1:8766';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1348, height: 926 }, deviceScaleFactor: 1 });

const fixtures = {
  signup: { students: [], program: 'Основная программа' },
  north: { students: [
    { membershipId: '11111111-1111-4111-8111-111111111111', studentName: 'North learner', programName: 'North subject' }
  ], program: 'North subject' },
  south: { students: [
    { membershipId: '22222222-2222-4222-8222-222222222222', studentName: 'South learner A', programName: 'South subject' },
    { membershipId: '33333333-3333-4333-8333-333333333333', studentName: 'South learner B', programName: 'South subject' }
  ], program: 'South subject' }
};
let initialProgramsFailed = false;
let failedOnce = false, forceExpiry = false, registered = false;
const getReads = [];
let holdNorthRead = null, releaseNorthRead = null;
const studentReadCount = (workspace, query = '') => getReads.filter(
  read => read.workspace === workspace && read.path === 'teacher/students' && read.query === query
).length;
await page.route('https://arthur200014-testing-hosting-8c4e.twc1.net/api/v1/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname.replace('/api/v1/', '');
  const body = req.postDataJSON?.() || {};
  const headers = { 'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization,content-type',
    'access-control-allow-methods': 'GET,POST,OPTIONS' };
  const send = (value, status = 200) => route.fulfill({
    status, headers, contentType: 'application/json', body: JSON.stringify(value)
  });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  if (path === 'teacher-signups' && req.method() === 'POST') {
    assert.deepEqual(body, { email: 'signup@example.invalid', password: 'synthetic-signup-password' });
    registered = true;
    return send({ created: true }, 201);
  }
  if (path === 'teacher-sessions' && req.method() === 'POST') {
    // Match the real API: after password verification, a multi-workspace
    // account receives choices first and a scoped session only after selection.
    if (body.email === 'multi@example.invalid' && body.workspace === undefined) {
      return send({ workspaces: [
        { slug: 'north', role: 'owner' },
        { slug: 'south', role: 'teacher' }
      ] });
    }
    const workspace = body.workspace || body.email.split('@')[0];
    assert.ok(Object.hasOwn(fixtures, workspace));
    if (workspace === 'signup') assert.equal(registered, true);
    if (body.password === 'incorrect') return send({ title: 'Invalid synthetic login' }, 401);
    return send({ accessToken: 'synthetic-' + workspace, workspace,
      expiresAt: new Date(Date.now() + 300000).toISOString() });
  }
  if (path === 'teacher-sessions/logout' && req.method() === 'POST')
    return route.fulfill({ status: 204, headers });
  if (req.method() !== 'GET') throw new Error('Unexpected write: ' + path);
  const workspace = req.headers()['authorization']?.replace('Bearer synthetic-', '');
  assert.ok(fixtures[workspace], 'Only synthetic workspace tokens are allowed');
  const query = new URL(req.url()).search;
  getReads.push({ workspace, path, query });
  // Controlled ordinary refresh in the isolated mock only. Hold one response
  // until the user has completed the next workspace's normal login and load.
  if (holdNorthRead && workspace === 'north' && path === 'teacher/students' && query === '') {
    const held = holdNorthRead;
    holdNorthRead = null;
    held.started(req);
    await held.resume;
    return send([{ ...fixtures.north.students[0], studentName: 'North delayed fixture' }]);
  }
  if (!initialProgramsFailed && workspace === 'south' && path === 'teacher/programs') {
    initialProgramsFailed = true;
    return send({title:'Synthetic initial read failure'}, 503);
  }
  if (forceExpiry && workspace === 'south' && path === 'teacher/students')
    return send({ title: 'Expired synthetic teacher session' }, 403);
  if (!failedOnce && workspace === 'south' && path === 'teacher/students' &&
      req.headers()['x-force-failure'] === '1') {
    failedOnce = true;
    return send({ title: 'Synthetic network error' }, 503);
  }
  const data = {
    'teacher/classes': [],
    'teacher/groups': [],
    'teacher/schedule-rules': [],
    'teacher/students': fixtures[workspace].students,
    'teacher/lessons': [],
    'teacher/tuition-invoices': [],
    'teacher/homework/assignments': [],
    'teacher/homework/native/assignments': [],
    'teacher/subscriptions': [],
    'teacher/profile/settings': {lessonReminders:false,overdueInvoiceReminders:false,paymentRecipient:null,paymentBank:null,paymentUrl:null},
    'teacher/programs': [{ id: '11111111-1111-4111-8111-111111111111',
      displayName: fixtures[workspace].program }]
  };
  if (!Object.hasOwn(data, path)) throw new Error('Unexpected read ' + path);
  return send(data[path]);
});

async function loginWorkspace(workspace) {
  await page.locator('#loginForm [name="email"]').fill('multi@example.invalid');
  await page.locator('#loginForm [name="password"]').fill('synthetic-password');
  await page.locator('#loginForm button[type="submit"]').click();
  const choice = page.locator('#workspaceChoice');
  await choice.waitFor({ state: 'visible' });
  const select = page.locator('#loginForm [name="workspace"]');
  assert.equal(await select.isEnabled(), true);
  assert.deepEqual(
    await select.locator('option').evaluateAll(options => options.map(option => option.value)),
    ['north', 'south']
  );
  await select.selectOption(workspace);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.locator('#app:not([hidden])').waitFor();
  assert.equal(await page.locator('#workspaceName').textContent(), workspace);
  assert.equal(await choice.isVisible(), false);
}
try {
  await page.goto(base + '/platform/');
  await page.getByRole('heading', { name: 'Рабочий кабинет репетитора' }).waitFor({state:'attached'});
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#main');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({width, height:844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator('.event').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=12));
  await page.getByRole('button', { name: 'ЕГЭ, четверг, 17:00' }).press('Enter');
  assert.match(await page.locator('#lesson-detail').textContent(), /Профильная математика/);
  await page.getByRole('button', { name: 'Показать высоту' }).click();
  assert.equal(await page.getByRole('button', { name: 'Скрыть высоту' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('link', { name: 'Войти ученику' }).click();
  await page.locator('#inviteAuth #inviteLogin[autocomplete="username"]').waitFor();
  await page.locator('#inviteAuth #invitePassword[autocomplete="current-password"]').waitFor();
  assert.equal(await page.locator('#loginForm, #inviteUseLegacy, #login [name=code], #login [name=workspace]').count(), 0);
  assert.equal(await page.locator('#inviteSwitch').isVisible(), false);
  await page.getByRole('link', { name: 'О платформе' }).press('Enter');
  await page.getByRole('link', { name: 'Войти преподавателю' }).click();
  const loginForm = page.locator('#loginForm');
  for(const width of [320,375,390,768,1440]) {
    await page.setViewportSize({width,height:844});
    for(const [id,form] of [['toggleRegistration','#registerForm'],['toggleTeacherInvitation','#acceptTeacherInvitationForm'],['toggleClaimOwner','#claimOwnerForm']]) {
      await page.locator('#'+id).click();
      await page.locator(form).waitFor();
      const bounds=await page.locator('#'+id).boundingBox();
      assert.ok(bounds.height>=44,'login switch touch area at '+width);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'login overflow at '+width);
      await page.locator('#'+id).click();
    }
  }
  await page.setViewportSize({width:390,height:844});
  await loginForm.locator('[name="email"]').fill('north@example.invalid');
  await loginForm.locator('[name="password"]').fill('incorrect');
  await loginForm.getByRole('button', {name:'Войти', exact:true}).click();
  await page.locator('#loginError').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'loginError');
  await loginWorkspace('north');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'teacherMain');
  const menu = page.locator('#teacherNavToggle');
  const navigation = page.locator('#teacherNav');
  await navigation.waitFor({state:'hidden'});
  await menu.focus();
  await menu.press('Enter');
  await navigation.waitFor();
  await navigation.locator('[aria-current="page"]').focus();
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'teacherNavToggle');
  await menu.press('Enter');
  await navigation.locator('[data-view="students"]').click();
  assert.equal(await navigation.locator('[data-view="students"]').getAttribute('aria-current'), 'page');
  await navigation.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(() => document.activeElement.id), 'teacherMain');
  await menu.click();
  await navigation.locator('[data-view="overview"]').click();
  await page.setViewportSize({width:1348,height:926});
  await navigation.waitFor();
  await page.locator('[data-open-class="11111111-1111-4111-8111-111111111111"]').waitFor();
  const classEntry = page.locator('[data-open-class="11111111-1111-4111-8111-111111111111"]');
  const backToClasses = page.locator('[data-back-classes]').first();
  await classEntry.press('Enter');
  assert.ok(await backToClasses.evaluate(node => node === document.activeElement));
  await backToClasses.press('Enter');
  assert.ok(await classEntry.evaluate(node => node === document.activeElement));
  const newClass = page.locator('[data-open-learning]');
  const learning = page.locator('.learning-modal:not(.count-plan-modal)');
  await newClass.press('Enter');
  await learning.waitFor();
  assert.ok(await learning.locator('.modal-close').evaluate(node => node === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await learning.locator('[data-learning-type="one-time"]').evaluate(node => node === document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await learning.locator('.modal-close').evaluate(node => node === document.activeElement));
  await page.keyboard.press('Escape');
  await learning.waitFor({state:'detached'});
  assert.ok(await newClass.evaluate(node => node === document.activeElement));
  await newClass.press('Enter');
  await learning.locator('[data-learning-type="individual"]').press('Enter');
  await page.locator('#classForm [data-cancel-class]').press('Enter');
  assert.ok(await newClass.evaluate(node => node === document.activeElement));
  await page.waitForFunction(() => !document.getElementById('refresh').disabled);
  const northBeforeRefresh = studentReadCount('north');
  let markNorthStarted;
  const northStarted = new Promise(resolve => { markNorthStarted = resolve; });
  const northResume = new Promise(resolve => { releaseNorthRead = resolve; });
  holdNorthRead = { started: markNorthStarted, resume: northResume };
  const expectedNorthRequest = page.waitForRequest(request =>
    request.method() === 'GET' &&
    new URL(request.url()).pathname === '/api/v1/teacher/students' &&
    new URL(request.url()).search === '' &&
    request.headers().authorization === 'Bearer synthetic-north',
    { timeout: 10000 });
  await page.locator('#refresh').click();
  await expectedNorthRequest;
  const delayedNorthRequest = await northStarted;
  assert.equal(studentReadCount('north'), northBeforeRefresh + 1,
    'Explicit North refresh performs one full student read');
  await page.locator('#logout').click();
  await page.locator('#loginScreen:not([hidden])').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.name), 'email');
  const southSummaryBefore = studentReadCount('south', '?summary=dashboard');
  const southFullBefore = studentReadCount('south');
  await loginWorkspace('south');
  await page.waitForFunction(() => !document.getElementById('refresh').disabled);
  assert.equal(studentReadCount('south', '?summary=dashboard'), southSummaryBefore + 1,
    'Home loads one dashboard student summary');
  assert.equal(studentReadCount('south'), southFullBefore,
    'Home does not fetch the full student list');
  await page.locator('[data-view="overview"]').click();
  await page.locator('[data-open-class]').first().waitFor();
  assert.equal(await page.locator('[data-open-class]').count(), 2);
  await page.waitForFunction(() => !document.getElementById('refresh').disabled);
  assert.equal(studentReadCount('south'), southFullBefore + 1,
    'Overview loads one full student list');
  await page.locator('[data-view="students"]').click();
  await page.locator('#content [role="alert"]').filter({hasText:'Synthetic initial read failure'}).waitFor();
  assert.equal(await page.locator('#content').getByText('Загружаем данные…', {exact:true}).count(), 0);
  const southStudentReadsBeforeRetry = studentReadCount('south');
  assert.equal(southStudentReadsBeforeRetry, southFullBefore + 1,
    'Students navigation reuses the already loaded full list');
  await page.getByRole('button', {name:'Повторить загрузку', exact:true}).click();
  await page.locator('#studentRows').getByText('South learner A').waitFor({ state: 'attached' });
  const text = await page.locator('#studentRows').textContent();
  assert.match(text, /South learner A/);
  assert.doesNotMatch(text, /North learner/);
  const southStudentReadsAfterRetry = studentReadCount('south');
  assert.equal(southStudentReadsAfterRetry, southStudentReadsBeforeRetry + 1,
    'Retry must issue exactly one additional full read in the selected workspace');
  assert.equal(studentReadCount('south', '?summary=dashboard'), southSummaryBefore + 1,
    'Overview, students and retry must not refetch the dashboard summary');

  // Deliver the held fixture only after the new workspace is visibly ready.
  // Wait for the actual response and rendering turns, not a fixed sleep.
  const lateResponse = page.waitForResponse(response => response.request() === delayedNorthRequest,
    { timeout: 10000 });
  releaseNorthRead();
  const delivered = await lateResponse;
  assert.equal(delivered.status(), 200);
  assert.equal(await delivered.finished(), null);
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#workspaceName').textContent(), 'south');
  const afterLate = await page.locator('#studentRows').textContent();
  assert.match(afterLate, /South learner A/);
  assert.match(afterLate, /South learner B/);
  assert.doesNotMatch(afterLate, /North learner|North delayed fixture/);
  assert.equal(studentReadCount('south'), southStudentReadsAfterRetry,
    'Late fixture delivery does not cause another full student read');
  console.log('PASS: controlled delayed refresh and per-phase dashboard/full-list read budgets');

  // Emulate a failed GET refresh and confirm the last successful rows stay visible.
  await page.route('https://arthur200014-testing-hosting-8c4e.twc1.net/api/v1/teacher/students',
    async route => {
      if (!failedOnce) {
        failedOnce = true;
        return route.fulfill({ status: 503, contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' }, body: '{"title":"Synthetic network error"}' });
      }
      return route.fallback();
    });
  await page.locator('#refresh').click();
  await page.locator('#notice').filter({ hasText: 'Synthetic network error' }).waitFor();
  assert.match(await page.locator('#studentRows').textContent(), /South learner A/);
  await page.locator('#refresh').click();
  await page.locator('#notice').waitFor({ state: 'hidden' });
  assert.match(await page.locator('#studentRows').textContent(), /South learner B/);

  forceExpiry = true;
  await page.locator('#refresh').click();
  await page.locator('#loginScreen:not([hidden])').waitFor();
  assert.equal(await page.locator('#app').isHidden(), true);
  assert.equal(await page.locator('#workspaceChoice').isVisible(), false);
  await page.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
  const signup = page.locator('#registerForm');
  await signup.locator('[name="email"]').fill('signup@example.invalid');
  await signup.locator('[name="password"]').fill('synthetic-signup-password');
  await signup.locator('[name="confirmPassword"]').fill('different-synthetic-password');
  await signup.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.locator('#loginError').filter({ hasText: 'Пароли не совпадают.' }).waitFor();
  assert.equal(registered, false);
  await signup.locator('[name="confirmPassword"]').fill('synthetic-signup-password');
  await signup.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.locator('#app:not([hidden])').waitFor();
  assert.equal(registered, true);
  assert.equal(await page.locator('#workspaceName').textContent(), 'signup');
  console.log('PASS: same-account workspace selection, scoped data and retry, expired-session logout');
} finally { releaseNorthRead?.(); await browser.close(); }
