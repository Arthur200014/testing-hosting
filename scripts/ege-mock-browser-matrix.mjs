import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch (error) {
  const runtimeRoot = '/opt/codex/runtimes/codex-primary-runtime/dependencies/node';
  if (!existsSync(`${runtimeRoot}/node_modules/playwright/package.json`)) throw error;
  ({ chromium } = createRequire(`${runtimeRoot}/index.js`)('playwright'));
}

const root = new URL('..', import.meta.url).pathname;
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp']
]);
const remoteBase = String(process.env.EGE_MOCK_BASE_URL || '').replace(/\/$/, '');
const server = remoteBase ? null : createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const relative = normalize(pathname).replace(/^[/\\]+/, '');
  const file = join(root, relative || 'index.html');
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end('not found');
    return;
  }
  response.writeHead(200, { 'Content-Type': mime.get(extname(file)) || 'application/octet-stream' });
  response.end(readFileSync(file));
});
if (server) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = remoteBase || `http://127.0.0.1:${server.address().port}`;

const executablePath = process.env.EGE_CHROMIUM_PATH
  || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
  args: ['--no-sandbox']
});

const student = {
  studentId: 'EGE-MOCK-BROWSER',
  studentName: 'Браузерный тест',
  code: 'MOCKTEST'
};
const offlineStudent = {
  studentId: 'EGE-MOCK-OFFLINE',
  studentName: 'Офлайн-тест ЕГЭ',
  code: 'OFFLINEEGE'
};
const mobileStudent = {
  studentId: 'EGE-MOCK-MOBILE',
  studentName: 'Мобильный тест ЕГЭ',
  code: 'MOBILEEGE'
};
const diagramStudent = {
  studentId: 'EGE-MOCK-DIAGRAM',
  studentName: 'Проверка рисунка ЕГЭ',
  code: 'DIAGRAMEGE'
};
const control = {
  mode: 'html',
  posts: [],
  reads: [],
  submitted: false,
  serverEventId: '',
  serverMockId: '',
  serverResult: null,
  serverAnswers: null,
  offlineValidationAvailable: false,
  lookupDelayMs: 0,
  activeVariant: null
};

async function configureRoutes(context, { lookupSubmitted = false, selectedStudent = student, testState = control } = {}) {
  await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: 'globalThis.MathJax={typesetPromise:()=>Promise.resolve(),typeset:()=>{}};'
  }));
  await context.route('https://docs.google.com/spreadsheets/**/gviz/tq**', async route => {
    const url = new URL(route.request().url());
    const callback = url.searchParams.get('tqx')?.split('responseHandler:')[1];
    const query = url.searchParams.get('tq') || '';
    const rows = (lookupSubmitted || testState.submitted) && query.includes(student.studentId) && testState.serverMockId && query.includes(testState.serverMockId) ? [{ c: [
      { v: testState.serverEventId || 'existing-event' },
      { v: student.studentId },
      { v: testState.serverMockId },
      { v: 'EGE_MATH' },
      { v: testState.serverResult?.testScore ?? '' },
      { v: testState.serverResult?.primaryScore ?? '' },
      { v: '' },
      { v: testState.serverResult?.maxPrimaryScore ?? '' },
      { v: testState.serverResult?.scorePercent ?? '' },
      { v: new Date().toISOString() },
      { v: testState.serverAnswers ? JSON.stringify(testState.serverAnswers) : '' }
    ] }] : [];
    const data = { status: 'ok', table: { cols: [], rows } };
    if (testState.lookupDelayMs) await new Promise(resolve => setTimeout(resolve, testState.lookupDelayMs));
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: callback ? `${callback}(${JSON.stringify(data)});` : JSON.stringify(data)
    });
  });
  await context.route('https://script.google.com/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    let payload = Object.fromEntries(url.searchParams);
    if (request.method() === 'POST') {
      try { payload = JSON.parse(request.postData() || '{}'); } catch { payload = {}; }
    }
    testState.reads.push(payload.action || 'unknown');
    if (request.method() === 'POST' && payload.action === 'submitAssignedMock') {
      testState.posts.push(structuredClone(payload));
      if (testState.mode === 'html') {
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Page Not Found</html>' });
        return;
      }
      const eventId = testState.mode === 'mismatch' ? 'wrong-event' : payload.eventId;
      if (testState.mode === 'success') {
        testState.submitted = true;
        testState.serverEventId = payload.eventId;
        testState.serverMockId = payload.mockId;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, saved: true, eventId })
      });
      return;
    }
    let data = { ok: true };
    if (payload.action === 'getActiveMockVariantV2') {
      data = testState.activeVariant
        ? { ok: true, activeId: testState.activeVariant.id, variant: testState.activeVariant }
        : { ok: true, activeId: '', variant: null };
    } else if (payload.action === 'validateStudent') {
      const selected = payload.code === offlineStudent.code ? offlineStudent : selectedStudent;
      data = selected === offlineStudent && !testState.offlineValidationAvailable
        ? { ok: false, valid: false }
        : { ok: true, valid: true, student: selected, result: { student: selected }, data: { student: selected } };
    }
    const callback = url.searchParams.get('callback');
    await route.fulfill({
      status: 200,
      contentType: callback ? 'application/javascript' : 'application/json',
      body: callback ? `${callback}(${JSON.stringify(data)});` : JSON.stringify(data)
    });
  });
}

async function childFrame(page) {
  await page.waitForSelector('#frame');
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const frame = page.frames().find(candidate => candidate.parentFrame() === page.mainFrame());
    if (frame) {
      const ready = await frame.evaluate(() => Boolean(globalThis.__EGE_MOCK_PERSISTENCE__?.ready)).catch(() => false);
      if (ready) return frame;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('EGE iframe persistence bridge did not become ready');
}

async function openAttempt(page, loginCode = student.code) {
  const frame = await childFrame(page);
  await frame.locator('#studentCode').fill(loginCode);
  await frame.locator('#loginBtn').click();
  await frame.locator('#exam:not(.hidden), #resultOverlay:not(.hidden), #mockSubmittedOverlay:not(.hidden)')
    .first().waitFor({ timeout: 15_000 });
  return frame;
}

const attemptState = frame => frame.evaluate(() => {
  const current = globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState();
  const persistence = globalThis.__EGE_MOCK_PERSISTENCE__.persistence;
  return {
    eventId: current.eventId,
    deadlineAt: current.deadlineAt,
    answers: [...current.answers],
    finished: current.finished,
    outbox: persistence.readOutbox(),
    saved: persistence.loadCurrent({ programId: 'EGE_MATH', studentCode: current.code })
  };
});

async function assertTransportStateHidden(frame) {
  const visible = await frame.evaluate(() => ['saveState', 'resultSubmitState', 'popupSubmitState']
    .map(id => {
      const element = document.getElementById(id);
      return element && !element.hidden && getComputedStyle(element).display !== 'none'
        ? element.textContent.trim()
        : '';
    }).filter(Boolean));
  assert.deepEqual(visible, [], 'student must not see persistence or transport status');
}

async function waitFor(predicate, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('condition timed out');
}

const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  ignoreHTTPSErrors: Boolean(remoteBase)
});
await configureRoutes(context);
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => {
  if (message.type() === 'error' && !/favicon/i.test(message.text())) errors.push(message.text());
});

try {
  const url = `${base}/EGA/config/probnic.html?program=ege`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  let frame = await openAttempt(page);
  await frame.locator('#answer-1').fill('12');
  await frame.locator('#answer-1').dispatchEvent('input');
  const beforeReload = await attemptState(frame);
  assert.equal(beforeReload.answers[0], '12');
  assert.ok(beforeReload.eventId);
  assert.ok(beforeReload.deadlineAt > Date.now());
  await assertTransportStateHidden(frame);

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
  frame = await openAttempt(page);
  const restored = await attemptState(frame);
  assert.equal(await frame.locator('#answer-1').inputValue(), '12');
  assert.equal(restored.eventId, beforeReload.eventId);
  assert.equal(restored.deadlineAt, beforeReload.deadlineAt);
  assert.deepEqual(restored.answers, beforeReload.answers);

  control.mode = 'html';
  await frame.locator('#submitBtn').click();
  await frame.locator('#confirmOverlay:not(.hidden)').waitFor();
  await frame.locator('#confirmSubmit').click();
  await frame.locator('#resultOverlay:not(.hidden)').waitFor();
  await waitFor(() => control.posts.length === 1);
  let queued = await attemptState(frame);
  assert.equal(queued.outbox.length, 1);
  const stableEventId = queued.outbox[0].eventId;
  assert.match(stableEventId, /^mock_[a-f0-9]{32}$/);
  assert.equal(queued.eventId, stableEventId);
  assert.equal(queued.saved.phase, 'queued');
  assert.equal(queued.saved.result.primary, 0);
  assert.equal(queued.saved.result.testScore, 0);
  assert.equal(control.posts[0].testScore, 0, 'EGE converted score must be sent to the sheet');
  assert.equal(await frame.locator('#popupConvertedScore').textContent(), '0 из 100');
  assert.match(await frame.locator('[data-converted-score-label]').textContent(), /предварительный/);
  await assertTransportStateHidden(frame);

  control.mode = 'mismatch';
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
  frame = await childFrame(page);
  await waitFor(() => control.posts.length >= 2);
  queued = await frame.evaluate(() => globalThis.__EGE_MOCK_PERSISTENCE__.persistence.readOutbox());
  assert.equal(queued.length, 1, 'mismatched eventId must remain queued');

  control.mode = 'success';
  await frame.evaluate(async () => {
    await globalThis.__EGE_MOCK_PERSISTENCE__.flush();
    await globalThis.__EGE_MOCK_PERSISTENCE__.flush();
  });
  await waitFor(async () => (await frame.evaluate(() => globalThis.__EGE_MOCK_PERSISTENCE__.persistence.readOutbox().length)) === 0);
  const confirmed = await frame.evaluate(() => globalThis.__EGE_MOCK_PERSISTENCE__.persistence
    .loadCurrent({ programId: 'EGE_MATH', studentCode: 'MOCKTEST' }));
  assert.equal(confirmed.phase, 'confirmed');
  assert.equal(confirmed.eventId, stableEventId);
  assert.deepEqual(confirmed.answers, beforeReload.answers);

  const postsAfterConfirmation = control.posts.length;
  control.serverResult = { primaryScore: 20, maxPrimaryScore: 33, scorePercent: 61, testScore: 86 };
  control.lookupDelayMs = 500;
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
  frame = await openAttempt(page);
  await frame.locator('#resultOverlay:not(.hidden)').waitFor();
  await frame.locator('#resultOverlay').evaluate(node => node.classList.add('hidden'));
  await waitFor(() => frame.evaluate(() => globalThis.__EGE_MOCK_PERSISTENCE__.isLocked()));
  control.lookupDelayMs = 0;
  const reopened = await attemptState(frame);
  assert.equal(reopened.finished, true);
  assert.equal(reopened.eventId, stableEventId);
  assert.deepEqual(reopened.answers, beforeReload.answers);
  assert.equal(reopened.saved.phase, 'confirmed');
  assert.equal(reopened.saved.result.primary, 20);
  assert.equal(reopened.saved.result.testScore, 86);
  assert.equal(reopened.saved.result.finalized, true);
  assert.equal(control.posts.length, postsAfterConfirmation, 'confirmed result must not be posted again');
  assert.equal(await frame.locator('#loginOverlay').evaluate(node => node.classList.contains('hidden')), true,
    'background prior-submission lookup must not replace a restored result with login');
  assert.equal(await frame.locator('#resultOverlay').evaluate(node => node.classList.contains('hidden')), false);
  assert.equal(await frame.locator('#popupPrimary').textContent(), '20 из 33');
  assert.equal(await frame.locator('#popupConvertedScore').textContent(), '86 из 100');
  assert.match(await frame.locator('[data-converted-score-label]').textContent(), /тестовый балл/);
  await frame.locator('#resultReviewBtn').click();
  await frame.locator('#solutionReviewOverlay:not(.hidden)').waitFor();
  await frame.locator('[data-v15-solution="0"]').click();
  assert.match(await frame.locator('#reviewSolutionV15-0').innerText(), /Пошаговое решение|Ответ:/);
  await assertTransportStateHidden(frame);
  assert.doesNotMatch(await frame.locator('#resultPopupLead').textContent(), /сохран|отправ|сервер|устройств|таблиц/i);
  assert.deepEqual(errors, []);

  // Use complete, current catalog questions rather than assigning an obsolete
  // prototype ID to a different condition. Task 11 has a graph; the selected
  // derivative task 12 intentionally has no diagram.
  const bankQuestion = (task, id) => {
    const catalog = JSON.parse(readFileSync(join(root,
      'EGA/config/probnic-assets/v1/bank/task' + String(task).padStart(2, '0') + '.json'), 'utf8'));
    const q = catalog.find(item => item.prototypeId === id);
    assert.ok(q, 'required bank prototype ' + id);
    assert.equal(q.task, task);
    assert.ok(Number.isFinite(Number(q.answer)));
    return { ...q, numeric: Number(q.answer), answerBlank: q.answer };
  };
  const graphQuestion = bankQuestion(11, 'EGE-11-SH-1-1');
  const derivativeQuestion = bankQuestion(12, 'EGE-12-SH-1-1');
  assert.equal(graphQuestion.answer, '11');
  assert.equal(graphQuestion.diagramRef, graphQuestion.prototypeId);
  assert.match(graphQuestion.diagram, /<img\b/);
  assert.equal(derivativeQuestion.answer, '-3');
  assert.equal(derivativeQuestion.diagram, '');
  assert.equal(derivativeQuestion.diagramRef, '');
  const serverVariantWithMissingGraph = await frame.evaluate(({ graph, derivative }) => {
    const state = globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState();
    const questions = JSON.parse(JSON.stringify(state.questions));
    questions[10] = { ...graph, diagram: '' };
    questions[11] = derivative;
    return {
      id: 'EGE-BROWSER-DIAGRAM',
      name: 'Проверка графика №11 и производной №12',
      programId: 'EGE_MATH',
      durationSeconds: 14_100,
      createdAt: Date.now(),
      questions,
      secondPart: JSON.parse(JSON.stringify(state.secondPart || []))
    };
  }, { graph: graphQuestion, derivative: derivativeQuestion });
  const diagramState = { ...control, activeVariant: serverVariantWithMissingGraph,
    mode: 'success', reads: [], posts: [], submitted: false, serverEventId: '',
    serverMockId: '', serverResult: null, serverAnswers: null };
  const diagramContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: Boolean(remoteBase)
  });
  await configureRoutes(diagramContext, { selectedStudent: diagramStudent, testState: diagramState });
  const diagramPage = await diagramContext.newPage();
  const diagramErrors = [];
  diagramPage.on('pageerror', error => diagramErrors.push(error.message));
  try {
    await diagramPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const diagramFrame = await openAttempt(diagramPage, diagramStudent.code);
    const task11Image = diagramFrame.locator('#task-11 .diagram img');
    await task11Image.waitFor({ state: 'visible', timeout: 15_000 });
    assert.match(await task11Image.getAttribute('src'), /figures\/task11\/EGE-11-SH-1-1\.svg(?:[?#].*)?$/);
    await diagramFrame.waitForFunction(() => {
      const image = document.querySelector('#task-11 .diagram img');
      return Boolean(image?.complete && image.naturalWidth > 0);
    }, null, { timeout: 15_000 });
    assert.equal(await diagramFrame.locator('#task-12 .diagram img, #task-12 .diagram svg').count(), 0,
      'a formula-only derivative task must not acquire a graph');
    assert.match(await diagramFrame.locator('#task-12 .task-text').innerText(), /точку максимума/);
    const restoredQuestions = await diagramFrame.evaluate(() =>
      globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState().questions.slice(10, 12)
        .map(q => ({ id: q.prototypeId, numeric: q.numeric })));
    assert.deepEqual(restoredQuestions, [
      { id: graphQuestion.prototypeId, numeric: 11 },
      { id: derivativeQuestion.prototypeId, numeric: -3 }
    ]);
    await diagramFrame.locator('#answer-11').fill('11');
    await diagramFrame.locator('#answer-12').fill('-3');
    await diagramFrame.locator('#submitBtn').click();
    await diagramFrame.locator('#confirmOverlay:not(.hidden)').waitFor();
    await diagramFrame.locator('#confirmSubmit').click();
    await diagramFrame.locator('#resultOverlay:not(.hidden)').waitFor();
    await waitFor(() => diagramState.posts.length === 1);
    assert.equal(diagramState.posts[0].primaryScore, 2, 'both current-bank answers must be scored');
    await waitFor(async () => (await attemptState(diagramFrame)).saved?.phase === 'confirmed');
    assert.equal((await attemptState(diagramFrame)).saved.result.primary, 2);
    assert.deepEqual(diagramErrors, []);
  } finally {
    await diagramContext.close();
  }

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: Boolean(remoteBase)
  });
  await configureRoutes(mobileContext, { selectedStudent: mobileStudent });
  const mobilePage = await mobileContext.newPage();
  const mobileErrors = [];
  mobilePage.on('pageerror', error => mobileErrors.push(error.message));
  try {
    await mobilePage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    let mobileFrame = await openAttempt(mobilePage, mobileStudent.code);
    await mobileFrame.locator('#answer-1').fill('7');
    await mobileFrame.locator('#answer-1').dispatchEvent('input');
    const mobileBefore = await attemptState(mobileFrame);
    await mobilePage.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
    mobileFrame = await openAttempt(mobilePage, mobileStudent.code);
    const mobileAfter = await attemptState(mobileFrame);
    assert.equal(await mobileFrame.locator('#answer-1').inputValue(), '7');
    assert.equal(mobileAfter.eventId, mobileBefore.eventId);
    assert.equal(mobileAfter.deadlineAt, mobileBefore.deadlineAt);
    await assertTransportStateHidden(mobileFrame);
    assert.deepEqual(mobileErrors, []);
  } finally {
    await mobileContext.close();
  }

  const freshContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: Boolean(remoteBase)
  });
  await configureRoutes(freshContext, { lookupSubmitted: true });
  const freshPage = await freshContext.newPage();
  try {
    await freshPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    control.serverAnswers = beforeReload.answers;
    const freshFrame = await openAttempt(freshPage);
    await waitFor(() => freshFrame.evaluate(() => globalThis.__EGE_MOCK_PERSISTENCE__.isLocked()));
    assert.equal(await freshFrame.locator('#exam').evaluate(element => element.classList.contains('hidden')), true);
    assert.equal(await freshFrame.locator('#loginOverlay').evaluate(element => element.classList.contains('hidden')), true);
    await freshFrame.locator('#resultOverlay:not(.hidden)').waitFor();
    assert.equal(await freshFrame.locator('#popupPrimary').textContent(), '20 из 33');
    assert.equal(await freshFrame.locator('#popupConvertedScore').textContent(), '86 из 100');
    await freshFrame.locator('#resultReviewBtn').click();
    await freshFrame.locator('#solutionReviewOverlay:not(.hidden)').waitFor();
    assert.equal(await freshFrame.locator('#answer-1').inputValue(), beforeReload.answers[0]);
    assert.equal(await freshFrame.locator('#answer-1').isEditable(), false);
    assert.equal(await freshFrame.locator('[id^="answer-"]').evaluateAll(inputs =>
      inputs.length > 0 && inputs.every(input => input.readOnly)), true);
    assert.equal(await freshFrame.locator('#exam').evaluate(element => element.classList.contains('hidden')), true);
    assert.equal(control.posts.length, postsAfterConfirmation, 'fresh-device lookup must not create a new POST');
    await assertTransportStateHidden(freshFrame);
  } finally {
    control.serverAnswers = null;
    await freshContext.close();
  }

  const staleLocalAnswers = await frame.evaluate(() => (
    globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState().questions.map((question, index) => (
      index < 8 ? String(question.numeric).replace('.', ',') : '999'
    ))
  ));
  control.serverAnswers = staleLocalAnswers;
  control.serverResult = { primaryScore: 8, maxPrimaryScore: 32, scorePercent: 25, testScore: 46 };
  const staleLocalContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: Boolean(remoteBase)
  });
  await configureRoutes(staleLocalContext, { lookupSubmitted: true });
  const staleLocalPage = await staleLocalContext.newPage();
  try {
    await staleLocalPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    let staleLocalFrame = await openAttempt(staleLocalPage);
    await staleLocalFrame.locator('#resultOverlay:not(.hidden)').waitFor();
    await staleLocalFrame.evaluate(() => {
      const api = globalThis.__EGE_MOCK_PERSISTENCE__;
      const current = globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState();
      const saved = api.persistence.loadCurrent({ programId: 'EGE_MATH', studentCode: current.code });
      api.persistence.saveAttempt({
        ...saved,
        answers: Array.from({ length: 12 }, () => ''),
        phase: 'confirmed'
      });
    });
    await staleLocalPage.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
    staleLocalFrame = await openAttempt(staleLocalPage);
    await staleLocalFrame.waitForFunction(() => globalThis.__EGE_MOCK_PERSISTENCE__.isLocked());
    await staleLocalFrame.locator('#resultOverlay:not(.hidden)').waitFor();
    assert.deepEqual((await attemptState(staleLocalFrame)).answers, staleLocalAnswers,
      'server answers must replace a stale confirmed local snapshot');
    assert.equal(await staleLocalFrame.locator('.result-orb.right').count(), 8);
    assert.equal(await staleLocalFrame.locator('.result-orb.wrong').count(), 4);
    await staleLocalFrame.locator('#resultReviewBtn').click();
    await staleLocalFrame.locator('#solutionReviewOverlay:not(.hidden)').waitFor();
    const review = await staleLocalFrame.locator('.solution-exam-card').evaluateAll(cards => cards.map(card => ({
      status: card.querySelector('.review-status-badge')?.textContent.trim() || '',
      answers: [...card.querySelectorAll('.review-answer-chip')].map(node => node.textContent.trim())
    })));
    assert.equal(review.length, 12);
    review.forEach((card, index) => {
      assert.equal(card.answers[0], `Ваш ответ: ${staleLocalAnswers[index]}`);
      assert.match(card.status, index < 8 ? /Верно/ : /Неверно/);
    });
    assert.equal(await staleLocalFrame.locator('[id^="answer-"]').evaluateAll((inputs, expected) =>
      inputs.every((input, index) => input.value === expected[index] && input.readOnly), staleLocalAnswers), true);
    assert.equal(control.posts.length, postsAfterConfirmation,
      'repairing a stale local review must not create another POST');
  } finally {
    control.serverAnswers = null;
    await staleLocalContext.close();
  }

  const offlineContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: Boolean(remoteBase)
  });
  await configureRoutes(offlineContext);
  const offlinePage = await offlineContext.newPage();
  const offlineErrors = [];
  offlinePage.on('pageerror', error => offlineErrors.push(error.message));
  try {
    await offlinePage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    let offlineFrame = await childFrame(offlinePage);
    await offlineFrame.locator('#studentCode').fill(offlineStudent.code);
    await offlineFrame.locator('#loginBtn').click();
    await offlineFrame.locator('#exam:not(.hidden)').waitFor({ timeout: 15_000 });
    await offlineFrame.locator('#answer-1').fill('5');
    await offlineFrame.locator('#submitBtn').click();
    await offlineFrame.locator('#confirmOverlay:not(.hidden)').waitFor();
    await offlineFrame.locator('#confirmSubmit').click();
    await offlineFrame.locator('#resultOverlay:not(.hidden)').waitFor();
    await waitFor(() => offlineFrame.evaluate(() => (
      globalThis.__EGE_MOCK_PERSISTENCE__.persistence.readOutbox().length === 1
    )));
    const postsBeforeRecovery = control.posts.length;
    await offlinePage.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
    offlineFrame = await childFrame(offlinePage);
    assert.equal(await offlineFrame.evaluate(() => (
      globalThis.__EGE_MOCK_PERSISTENCE__.persistence.readOutbox().length
    )), 1);
    control.mode = 'success';
    control.offlineValidationAvailable = true;
    await offlineFrame.evaluate(() => globalThis.dispatchEvent(new Event('online')));
    await waitFor(() => offlineFrame.evaluate(() => (
      globalThis.__EGE_MOCK_PERSISTENCE__.persistence.readOutbox().length === 0
    )));
    assert.equal(control.posts.length, postsBeforeRecovery + 1);
    const recoveredPost = control.posts.at(-1);
    assert.equal(recoveredPost.studentId, offlineStudent.studentId);
    assert.match(recoveredPost.eventId, /^mock_[a-f0-9]{32}$/);
    assert.deepEqual(offlineErrors, []);
  } finally {
    await offlineContext.close();
  }

  console.log(JSON.stringify({
    passed: true,
    scenarios: {
      reloadRestoresAnswersAndAttempt: true,
      htmlResponseStaysQueued: true,
      mismatchedReceiptStaysQueued: true,
      matchingReceiptConfirms: true,
      provisionalScoreIsDisplayedAndSaved: true,
      finalizedScoreIsRestoredFromSheet: true,
      completedAttemptReopensExactly: true,
      confirmedResultSurvivesBackgroundLookupAndReviewOpens: true,
      bankGraphTask11RehydratesFromPrototypeId: true,
      formulaOnlyDerivativeTask12HasNoDiagram: true,
      currentBankGraphAndDerivativeAnswersScoreTwo: true,
      transportMessagesHidden: true,
      mobileReloadRestoresAttempt: true,
      freshDeviceRestoresReadOnlyReviewFromServer: true,
      serverAnswersRepairStaleConfirmedLocalReview: true,
      validationOutageSurvivesFinishReloadAndRecovery: true
    },
    stableEventId,
    submitCalls: control.posts.length,
    productionWrites: 0
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
