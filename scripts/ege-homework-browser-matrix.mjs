import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch (error) {
  const runtimeRoot = '/opt/codex/runtimes/codex-primary-runtime/dependencies/node';
  if (!existsSync(`${runtimeRoot}/node_modules/playwright/package.json`)) throw error;
  ({ chromium } = createRequire(`${runtimeRoot}/index.js`)('playwright'));
}
const base = argument('base', 'http://127.0.0.1:8766');
const concurrency = Number(argument('concurrency', '2')) || 1;
const only = argument('only', '');
const paths = [
  ...['dz1', 'dz2', 'dz3', 'dz4'].map(name => `/EGA/1/${name}.html`),
  ...['dz', 'dz2'].map(name => `/EGA/2/${name}.html`),
  ...['dz1', 'dz2', 'dz3', 'dz4', 'dz5'].map(name => `/EGA/3/${name}.html`),
  '/EGA/4/dz.html',
  ...['dz1', 'dz2'].map(name => `/EGA/5/${name}.html`),
  ...[6, 7].flatMap(task => ['dz1', 'dz2', 'dz3'].map(name => `/EGA/${task}/${name}.html`)),
  ...['dz1', 'dz2', 'dz3'].map(name => `/EGA/8/${name}.html`),
  ...[9, 10, 11].flatMap(task => ['dz1', 'dz2', 'dz3'].map(name => `/EGA/${task}/${name}.html`))
].filter(path => !only || path.includes(only));

function argument(name, fallback) {
  return process.argv.find(value => value.startsWith(`--${name}=`))?.split('=').slice(1).join('=') || fallback;
}

const executablePath = process.env.EGE_CHROMIUM_PATH
  || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
  args: ['--no-sandbox']
});
const student = {
  studentId: 'STU-BROWSER-CI', id: 'STU-BROWSER-CI',
  studentName: 'Browser CI', name: 'Browser CI', code: 'BROWSERCI'
};
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function harness(path, submitMode = 'success') {
  const control = { submitted: false, submitMode, checks: 0, submissions: [], saved: [] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  await context.addInitScript(value => {
    localStorage.setItem('egeStudentId', value.studentId);
    localStorage.setItem('egeStudentName', value.studentName);
    localStorage.setItem('egeStudentCode', value.code);
  }, student);
  await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: 'globalThis.MathJax ||= {typesetPromise:()=>Promise.resolve(),typeset:()=>{}};'
  }));
  await context.route('https://script.google.com/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    let payload = Object.fromEntries(url.searchParams);
    if (request.method() === 'POST') {
      try { payload = JSON.parse(request.postData() || '{}'); } catch { payload = {}; }
    }
    let data = { ok: true, success: true };
    if (payload.action === 'validateStudent') {
      data = { ...data, valid: true, student, result: { student }, data: { student } };
    } else if (payload.action === 'checkHomeworkSubmission') {
      control.checks += 1;
      data = { ...data, submitted: control.submitted, hasSubmitted: control.submitted,
        canSubmit: !control.submitted, status: control.submitted ? 'submitted' : 'pending' };
    } else if (payload.action === 'submitHomework') {
      control.submissions.push({ ...payload, responseMode: control.submitMode });
      if (control.submitMode === 'fail') {
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Page Not Found</html>' });
        return;
      }
      control.saved.push(payload.eventId);
      data = { ...data, saved: true, assignmentId: payload.assignmentId };
    }
    if (request.method() === 'GET') {
      const callback = url.searchParams.get('callback');
      await route.fulfill({ status: 200, contentType: 'application/javascript',
        body: callback ? `${callback}(${JSON.stringify(data)});` : JSON.stringify(data) });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/favicon/i.test(message.text())) errors.push(message.text());
  });
  return { path, context, page, control, errors };
}

async function firstVisible(locator) {
  for (let index = 0; index < await locator.count(); index += 1) {
    if (await locator.nth(index).isVisible().catch(() => false)) return locator.nth(index);
  }
  return null;
}

async function openWork(run, reload = false) {
  const checks = run.control.checks;
  if (reload) await run.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  else await run.page.goto(`${base}${run.path}?ci=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await run.page.waitForFunction(() => document.readyState !== 'loading');
  await delay(150);
  if (reload) await waitFor(() => run.control.checks > checks, 5000);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const inputs = run.page.locator('.answer-input:visible, .answer:visible, [data-answer]:visible');
    if (await inputs.count() && await inputs.first().isEditable().catch(() => false)) return inputs;
    for (const selector of ['#reviewLocked', '#reviewBtn', '#reviewButton', '#backBtn', '#startButton', '#startBtn']) {
      const button = await firstVisible(run.page.locator(selector));
      if (button && await button.isEnabled().catch(() => false)) {
        await button.click().catch(() => {});
        await delay(80);
      }
    }
    await delay(100);
  }
  throw new Error('answer fields did not open');
}

async function submitButton(page) {
  const button = await firstVisible(page.locator('#submitButton, #submitBtn, button[type="submit"]'));
  if (!button) throw new Error('submit button not visible');
  return button;
}

async function fillPartial(page) {
  const inputs = page.locator('.answer-input:visible, .answer:visible, [data-answer]:visible');
  for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill('');
  await inputs.first().fill('999999.123');
  await inputs.first().dispatchEvent('input');
  await inputs.first().dispatchEvent('change');
  await delay(50);
}

async function clickSubmit(page) {
  const button = await submitButton(page);
  if (!await button.isEnabled()) return false;
  await button.click();
  return true;
}

async function waitFor(predicate, timeout = 7000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await delay(50);
  }
  return false;
}

const events = control => [...new Set(control.submissions.map(item => item.eventId).filter(Boolean))];
async function storageContaining(page, eventId) {
  return page.evaluate(id => Object.fromEntries(Object.keys(localStorage)
    .map(key => [key, localStorage.getItem(key)])
    .filter(([, value]) => value?.includes(id))), eventId);
}

async function waitUntilEventLeavesQueue(page, eventId, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const stored = await storageContaining(page, eventId);
    if (!Object.keys(stored).some(key => /pending|queue|outbox/i.test(key))) return true;
    await delay(50);
  }
  return false;
}

async function mainScenarios(path) {
  const run = await harness(path);
  try {
    await openWork(run);
    const blankButton = await submitButton(run.page);
    if (await blankButton.isEnabled()) await blankButton.click();
    await delay(150);
    const blankBlocked = run.control.submissions.length === 0;
    await fillPartial(run.page);
    const partialEnabled = await (await submitButton(run.page)).isEnabled();
    await clickSubmit(run.page);
    await waitFor(() => run.control.saved.length === 1);
    const first = run.control.submissions[0];
    if (first?.eventId) await waitUntilEventLeavesQueue(run.page, first.eventId);
    run.control.submitted = false;
    await openWork(run, true);
    await fillPartial(run.page);
    await clickSubmit(run.page);
    await waitFor(() => events(run.control).length === 2);
    const reassignmentCreatesOne = events(run.control).length === 2;
    const secondEventId = events(run.control)[1];
    if (secondEventId) await waitUntilEventLeavesQueue(run.page, secondEventId);
    run.control.submitted = true;
    await openWork(run, true);
    await fillPartial(run.page);
    const beforeTraining = events(run.control).length;
    const trainingClicked = await clickSubmit(run.page);
    await delay(250);
    return { blankBlocked, partialEnabled, firstSaved: run.control.saved.includes(first?.eventId),
      blanksCountWrong: Number(first?.scorePercent) < 100, reassignmentCreatesOne,
      trainingClicked, trainingNoPost: events(run.control).length === beforeTraining, errors: run.errors };
  } finally { await run.context.close(); }
}

async function queueScenario(path) {
  const run = await harness(path, 'fail');
  try {
    await openWork(run);
    await fillPartial(run.page);
    await clickSubmit(run.page);
    await waitFor(() => run.control.submissions.length > 0);
    const eventId = run.control.submissions[0]?.eventId;
    await delay(200);
    const queued = eventId && Object.keys(await storageContaining(run.page, eventId)).length > 0;
    run.control.submitted = false;
    const checks = run.control.checks;
    await run.page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitFor(() => run.control.checks > checks, 5000);
    for (const selector of ['#reviewLocked', '#reviewBtn', '#reviewButton', '#backBtn', '#startButton', '#startBtn']) {
      const button = await firstVisible(run.page.locator(selector));
      if (button && await button.isEnabled().catch(() => false)) await button.click().catch(() => {});
    }
    const inputs = run.page.locator('.answer-input:visible, .answer:visible, [data-answer]:visible');
    if (await inputs.count() && await inputs.first().isEditable().catch(() => false)) {
      await fillPartial(run.page);
      await clickSubmit(run.page);
    }
    await delay(250);
    const noSecondWhileQueued = events(run.control).length === 1;
    run.control.submitMode = 'success';
    await run.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await waitFor(() => run.control.saved.includes(eventId), 10000);
    const retrySaved = run.control.saved.includes(eventId);
    run.control.submitted = true;
    await openWork(run, true);
    await fillPartial(run.page);
    const beforeTraining = events(run.control).length;
    await clickSubmit(run.page);
    await delay(250);
    return { queued, noSecondWhileQueued, retrySaved,
      trainingAfterRetryNoPost: events(run.control).length === beforeTraining, errors: run.errors };
  } finally { await run.context.close(); }
}

async function teacherManageSmoke() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  const posts = [];
  await context.route('https://script.google.com/**', async route => {
    if (route.request().method() === 'POST') {
      const payload = JSON.parse(route.request().postData() || '{}');
      posts.push(payload);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        ok: true,
        saved: true,
        lessonId: 'LESSON-BROWSER-CI',
        lessonCount: 1,
        lessonAt: '2026-10-19T18:30:00.000+03:00',
        homeworkAssigned: true,
        homeworkCount: 1,
        homeworkId: 'HW-EGE07-BROWSER-CI',
        homeworkDeadlineAt: '2026-10-20T18:30:00.000+03:00',
        homeworkMessage: 'Browser CI'
      }) });
      return;
    }
    const url = new URL(route.request().url());
    const callback = url.searchParams.get('callback');
    const action = url.searchParams.get('action');
    const data = action === 'getTeacherDataVersion'
      ? { ok: true, version: 'browser-ci' }
      : { ok: true, version: 'browser-ci', dataVersion: 'browser-ci', fromServerCache: false,
        students: [{
          studentId: 'STU-LESSON-BROWSER',
          studentName: 'Ученик браузерного теста',
          programId: 'EGE_MATH',
          grade: '11',
          groupId: ''
        }],
        groups: [],
        catalog: [{
          homeworkId: 'HW-EGE07-BROWSER-CI',
          taskNumber: 7,
          homeworkName: 'ДЗ браузерного теста',
          homeworkUrl: 'https://example.test/homework',
          programId: 'EGE_MATH',
          sortOrder: 1
        }],
        statistics: { currentMonth: '2026-10', students: {} } };
    await route.fulfill({ status: 200, contentType: 'application/javascript',
      body: callback ? `${callback}(${JSON.stringify(data)});` : JSON.stringify(data) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  try {
    await page.goto(`${base}/EGA/config/manage.html?ci=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#homeworkDiagnostics', { state: 'attached', timeout: 5000 });
    await page.locator('[data-view="lesson"]').click();
    await page.locator('#studentList .student input[type="checkbox"]').waitFor();
    await page.locator('#studentList .student input[type="checkbox"]').check();
    await page.locator('#lessonDate').fill('2026-10-19');
    await page.locator('#taskChips input[value="7"]').check({ force: true });
    await page.locator('#assignHomeworkWithLesson').check({ force: true });
    await page.locator('#homeworkTask').selectOption('7');
    await page.locator('#homeworkId').selectOption('HW-EGE07-BROWSER-CI');
    await page.locator('input[name="deadline"][value="24"]').check({ force: true });
    await page.locator('#saveLesson').click();
    await page.locator('#lessonSuccess.show').waitFor({ timeout: 10000 });
    const payload = posts.find(item => item.action === 'saveLessonAndHomework');
    const payloadComplete = Boolean(
      payload
      && payload.programId === 'EGE_MATH'
      && payload.lessonDate === '2026-10-19'
      && /^2026-10-19T\d{2}:\d{2}$/.test(payload.lessonAt)
      && payload.durationMinutes === 90
      && Array.isArray(payload.taskNumbers)
      && payload.taskNumbers.length === 1
      && payload.taskNumbers[0] === 7
      && Array.isArray(payload.studentStatuses)
      && payload.studentStatuses.length === 1
      && payload.studentStatuses[0].studentId === 'STU-LESSON-BROWSER'
      && payload.studentStatuses[0].status === 'Присутствовал'
      && payload.assignHomework === true
      && payload.homeworkId === 'HW-EGE07-BROWSER-CI'
      && payload.deadlineHours === 24
    );
    return {
      pass: errors.length === 0 && posts.length === 1 && payloadComplete,
      payloadComplete,
      postCount: posts.length,
      errors
    };
  } finally { await context.close(); }
}

// The deployed GAS entries remain numbered 1 for the common practical block.
async function teacherOgeCatalogSmoke() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const publicOge = 'https://arthur200014.github.io/testing-hosting/OGA/';
  const homeworkRow = (homeworkId, taskNumber, programId = 'OGE_MATH', active = true, homeworkUrl = 'https://example.test/homework') => ({
    homeworkId, taskNumber, homeworkName: homeworkId, homeworkUrl, programId, active
  });
  const practical = ['ROUTES', 'TYRES', 'PLOTS', 'PAPER', 'STOVES', 'APARTMENTS', 'TARIFFS']
    .map(theme => homeworkRow(`HW-OGE01-PRACTICE-${theme}-MONTHLY`, 1, 'OGE_MATH', true, publicOge + 'homework-1-5.html?theme=' + theme.toLowerCase()));
  const otherOge = Array.from({ length: 14 }, (_, i) => homeworkRow(`HW-OGE-${i + 6}-CI`, i + 6));
  otherOge[17-6] = homeworkRow('HW-OGE17-GUIDE-PART2-MONTHLY', 17, 'OGE_MATH', true, publicOge + '17/homework.html?form=2');
  const ege = homeworkRow('HW-EGE07-ALIAS-CI', 7, 'EGE_MATH');
  const inactive = [
    homeworkRow('HW-OGE03-GUIDE-PART1-MONTHLY', 3, 'OGE_MATH', false),
    homeworkRow('HW-OGE01-PRACTICE-RETIRED-MONTHLY', 1, 'OGE_MATH', false)
  ];
  const catalog = [...otherOge, ...practical, ege, ...inactive];
  const students = [
    { studentId: 'STU-OGE-CI', studentName: 'ОГЭ проверка', programId: 'OGE_MATH', grade: '9' },
    { studentId: 'STU-EGE-CI', studentName: 'ЕГЭ проверка', programId: 'EGE_MATH', grade: '11' }
  ];
  const posts = [];
  let freshCatalogReads = 0;
  let storedCatalogTaskNumber;
  let deactivateOnRefresh = '';
  await context.route('https://script.google.com/**', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      const payload = JSON.parse(request.postData() || '{}');
      posts.push(payload);
      const homework = catalog.find(item =>
        item.active && item.programId === payload.programId && item.homeworkId === payload.homeworkId
      );
      storedCatalogTaskNumber = homework?.taskNumber;
      const data = homework ? {
        ok: true, lessonId: 'LESSON-OGE-CI', lessonCount: 1, homeworkAssigned: true,
        homeworkCount: 1, homeworkMessage: publicOge + 'homework.html'
      } : { ok: false, error: 'ДЗ не найдено в каталоге' };
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
      return;
    }
    const params = new URL(request.url()).searchParams;
    if (params.get('action') === 'getTeacherFormData' && params.get('forceRefresh') === '1') {
      freshCatalogReads++;
      if (deactivateOnRefresh) practical.find(item => item.homeworkId === deactivateOnRefresh).active = false;
    }
    const data = params.get('action') === 'getTeacherDataVersion'
      ? { ok: true, version: 'oge-ci' }
      : { ok: true, version: 'oge-ci', students, groups: [], catalog, statistics: { currentMonth: '2026-10', students: {} } };
    await route.fulfill({ contentType: 'application/javascript', body: `${params.get('callback')}(${JSON.stringify(data)});` });
  });
  const page = await context.newPage();
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__testClipboard=text}}});
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const options = id => page.locator(`#${id} option`).evaluateAll(rows => rows.map(row => row.value).filter(Boolean));
  const student = name => page.locator('#studentList .student').filter({ hasText: name }).locator('input');
  try {
    await page.goto(`${base}/EGA/config/manage.html?oge-ci=${Date.now()}`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-view="lesson"]').click();
    await student('ЕГЭ проверка').check();
    await page.locator('#assignHomeworkWithLesson').check({ force: true });
    assert.deepEqual(await options('homeworkTask'), ['7']);
    await page.locator('#homeworkTask').selectOption('7');
    assert.deepEqual(await options('homeworkId'), [ege.homeworkId]);
    await student('ЕГЭ проверка').uncheck();
    await student('ОГЭ проверка').check();
    assert.deepEqual(await options('homeworkTask'), Array.from({ length: 19 }, (_, i) => String(i + 1)));
    for (let task = 1; task <= 19; task++) {
      await page.locator('#homeworkTask').selectOption(String(task));
      assert.deepEqual(await options('homeworkId'), task <= 5
        ? practical.map(item => item.homeworkId) : [otherOge[task-6].homeworkId], `Номер ${task}`);
    }
    await page.locator('#lessonDate').fill('2026-10-19');
    await page.locator('#taskChips input[value="3"]').check({ force: true });
    await page.locator('#homeworkTask').selectOption('3');
    await page.locator('#homeworkId').selectOption('HW-OGE01-PRACTICE-ROUTES-MONTHLY');
    deactivateOnRefresh = 'HW-OGE01-PRACTICE-ROUTES-MONTHLY';
    await page.locator('#saveLesson').click();
    await page.getByText('Выбранная работа больше недоступна в каталоге.',{exact:false}).waitFor({ timeout: 10000 });
    assert.equal(posts.length, 0, 'Inactive work must not be sent after refresh');
    await page.locator('#homeworkTask').selectOption('3');
    await page.locator('#homeworkId').selectOption('HW-OGE01-PRACTICE-PAPER-MONTHLY');
    const paper=practical.find(item=>item.homeworkId==='HW-OGE01-PRACTICE-PAPER-MONTHLY');
    const savedPaperUrl=paper.homeworkUrl;
    for(const bad of [publicOge+'homework-1-5.html',publicOge+'homework-1-5.html?theme=tyres']){
      paper.homeworkUrl=bad;
      await page.locator('#saveLesson').click();
      await page.getByText('В каталоге нет прямой ссылки на эту работу.',{exact:false}).waitFor({timeout:10000});
      assert.equal(posts.length,0,'Generic or wrong-theme link must not create an assignment');
    }
    paper.homeworkUrl=savedPaperUrl;
    await page.locator('#saveLesson').click();
    await page.locator('#lessonSuccess.show').waitFor({ timeout: 10000 });
    assert.equal(posts.length, 1);
    assert.equal(posts[0].action, 'saveLessonAndHomework');
    assert.equal(posts[0].programId, 'OGE_MATH');
    assert.equal(posts[0].homeworkId, 'HW-OGE01-PRACTICE-PAPER-MONTHLY');
    assert.deepEqual(posts[0].taskNumbers, [3]);
    assert.deepEqual(posts[0].studentStatuses.map(item => item.studentId), ['STU-OGE-CI']);
    assert.equal(storedCatalogTaskNumber, 1);
    assert.ok(freshCatalogReads >= 4, 'Teacher catalog must be refreshed before assigning');
    const assignment=page.locator('#assignmentMessage');
    async function confirmCopy(url){
      const message=await assignment.innerText();
      assert.deepEqual(message.match(/https:\/\/[^\s]+/g),[url], 'Only the exact selected homework URL may be shared');
      assert.match(message,/Срок сдачи: (24|48|72) ч\./);
      await page.locator('#copyMessage').click();
      assert.equal(await page.evaluate(()=>window.__testClipboard),message);
    }
    await confirmCopy(savedPaperUrl);
    await page.locator('#homeworkTask').selectOption('17');
    await page.locator('#homeworkId').selectOption('HW-OGE17-GUIDE-PART2-MONTHLY');
    // Make a catalog re-render explicit: don't depend on the 80 ms refresh delay.
    await page.evaluate(()=>{
      window.__homeworkCatalogRedrawn=false;
      const observer=new MutationObserver(()=>{observer.disconnect();window.__homeworkCatalogRedrawn=true;});
      observer.observe(document.querySelector('#homeworkId'),{childList:true});
    });
    await page.locator('#refreshData').click();
    await page.waitForFunction(()=>window.__homeworkCatalogRedrawn===true);
    assert.equal(await page.locator('#homeworkTask').inputValue(),'17');
    assert.equal(await page.locator('#homeworkId').inputValue(),'HW-OGE17-GUIDE-PART2-MONTHLY');
    await page.locator('#saveLesson').click();
    // The first save's success node can still be visible while the next request is in flight.
    await assignment.filter({hasText:otherOge[17-6].homeworkUrl}).waitFor({timeout:10000});
    assert.equal(posts.length,2);
    assert.equal(posts.at(-1).homeworkId,'HW-OGE17-GUIDE-PART2-MONTHLY');
    await confirmCopy(otherOge[17-6].homeworkUrl);
    assert.deepEqual(errors, []);
    return { pass: true, coveredNumbers: 19, postCount: posts.length, storedCatalogTaskNumber, errors };
  } catch (error) {
    return { pass: false, reason: error.stack || error.message, errors };
  } finally { await context.close(); }
}

const results = [];
let cursor = 0;
async function worker() {
  while (cursor < paths.length) {
    const path = paths[cursor++];
    try {
      const main = await mainScenarios(path);
      const queue = await queueScenario(path);
      const pass = Object.entries(main).filter(([key]) => key !== 'errors').every(([, value]) => value === true)
        && Object.entries(queue).filter(([key]) => key !== 'errors').every(([, value]) => value === true)
        && !main.errors.length && !queue.errors.length;
      results.push({ path, pass, main, queue });
      console.log(`${pass ? 'PASS' : 'FAIL'} ${path}`);
    } catch (error) {
      results.push({ path, pass: false, error: error.stack || error.message });
      console.log(`FAIL ${path}: ${error.message}`);
    }
  }
}

await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), paths.length) }, worker));
const teacherManage = await teacherManageSmoke();
const teacherOgeCatalog = await teacherOgeCatalogSmoke();
console.log(`${teacherOgeCatalog.pass ? 'PASS' : 'FAIL'} /EGA/config/manage.html · ОГЭ №1–19`);
console.log(`${teacherManage.pass ? 'PASS' : 'FAIL'} /EGA/config/manage.html`);
await browser.close();
const failed = results.filter(result => !result.pass);
console.log(JSON.stringify({ base, total: results.length, passed: results.length - failed.length,
  teacherManage, teacherOgeCatalog, failed }, null, failed.length || !teacherManage.pass || !teacherOgeCatalog.pass ? 2 : 0));
process.exitCode = failed.length || !teacherManage.pass || !teacherOgeCatalog.pass ? 1 : 0;
