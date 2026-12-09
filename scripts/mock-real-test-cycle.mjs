import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch (error) {
  const runtimeRoot = '/opt/codex/runtimes/codex-primary-runtime/dependencies/node';
  if (!existsSync(`${runtimeRoot}/node_modules/playwright/package.json`)) throw error;
  ({ chromium } = createRequire(`${runtimeRoot}/index.js`)('playwright'));
}

assert.equal(
  process.env.MOCK_ALLOW_PRODUCTION_WRITES,
  '1',
  'set MOCK_ALLOW_PRODUCTION_WRITES=1 to create real test rows'
);

const root = new URL('..', import.meta.url).pathname;
const outerHtml = readFileSync(`${root}/EGA/config/probnic.html`, 'utf8');
const apiUrl = outerHtml.match(/const API_URL='([^']+)'/)?.[1];
assert.ok(apiUrl, 'mock GAS URL was not found');

const sheetId = '1TTwFlfhYPy4T4J_obqPUSLE1IpkExS_orLmEJ8JxM0k';
const publishedUrl = 'https://arthur200014.github.io/testing-hosting/EGA/config/probnic.html';
const clean = value => String(value ?? '').trim();
const truthy = value => value === true || value === 1
  || ['1', 'true', 'да', 'yes'].includes(clean(value).toLowerCase());
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const executablePath = process.env.EGE_CHROMIUM_PATH
  || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
  args: ['--no-sandbox']
});

async function readDownloadedText(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true });
    try {
      const page = await context.newPage();
      const downloadPromise = page.waitForEvent('download', { timeout: 45_000 });
      await page.goto(url, { timeout: 45_000 }).catch(error => {
        if (!/Download is starting/.test(error.message)) throw error;
      });
      const download = await downloadPromise;
      return readFileSync(await download.path(), 'utf8');
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(1_000 * attempt);
    } finally {
      await context.close().catch(() => null);
    }
  }
  throw lastError;
}

async function readSheet(sheetName) {
  const url = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq`);
  url.searchParams.set('tqx', 'out:json');
  url.searchParams.set('headers', '1');
  url.searchParams.set('sheet', sheetName);
  url.searchParams.set('_active_cycle', `${Date.now()}-${Math.random()}`);
  const body = await readDownloadedText(url.href);
  const data = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
  const columns = data.table.cols.map(column => clean(column.label || column.id));
  return data.table.rows.map(row => Object.fromEntries(columns.map((column, index) => [
    column,
    row.c?.[index]?.v ?? ''
  ])));
}

async function getLiveJson(action, params = {}) {
  const context = await browser.newContext();
  try {
    let lastError;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const callback = 'mock_live_read_' + Date.now();
      const url = new URL(apiUrl);
      for (const [key, value] of Object.entries({ action, callback, ...params })) url.searchParams.set(key, value);
      try {
        const response = await context.request.get(url.href, { timeout: 60000, maxRedirects: 10 });
        assert.ok(response.ok(), 'active variant HTTP ' + response.status());
        const raw = (await response.text()).trim();
        const json = raw.startsWith(callback + '(')
          ? raw.slice(callback.length + 1, raw.lastIndexOf(')'))
          : raw;
        const result = JSON.parse(json);
        console.log('[read] ' + action + ' ' + params.programId + ' HTTP ' + response.status());
        return result;
      } catch (error) {
        lastError = error;
        console.log('[read] ' + action + ' ' + params.programId + ' attempt ' + attempt + ' failed: ' + error.name);
        if (attempt < 2) await sleep(2000);
      }
    }
    throw new Error('Active variant request failed: ' + lastError?.name);
  } finally { await context.close(); }
}

async function childFrame(page, program) {
  await page.waitForSelector('#frame', { timeout: 45_000 });
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const frame = page.frames().find(candidate => candidate.parentFrame() === page.mainFrame());
    if (frame) {
      const ready = await frame.evaluate(selected => selected === 'EGE_MATH'
        ? Boolean(globalThis.__EGE_MOCK_PERSISTENCE__?.ready)
        : Boolean(globalThis.__OGE_MOCK_PERSISTENCE__?.ready), program).catch(() => false);
      if (ready) return frame;
    }
    await sleep(100);
  }
  throw new Error(`${program} iframe did not become ready`);
}

async function configureRoutes(context, student, activeResponses, posts) {
  // Observe genuine browser traffic without intercepting or substituting responses.
  context.on('request', request => {
    if (request.method() !== 'POST') return;
    if (new URL(request.url()).origin !== new URL(apiUrl).origin) return;
    try {
      const payload = JSON.parse(request.postData() || '{}');
      if (payload.action === 'submitAssignedMock') posts.push({
        eventId: clean(payload.eventId),
        studentId: clean(payload.studentId),
        programId: clean(payload.programId),
        variantId: clean(payload.variantId),
        variantName: clean(payload.variantName),
        primaryScore: Number(payload.primaryScore),
        maxPrimaryScore: Number(payload.maxPrimaryScore)
      });
    } catch {}
  });
}

async function openStudentAttempt(page, student) {
  const programSlug = student.programId === 'OGE_MATH' ? 'oge' : 'ege';
  await page.goto(`${publishedUrl}?program=${programSlug}&activeCycle=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000
  });
  const frame = await childFrame(page, student.programId);
  await frame.locator('#studentCode').fill(student.code);
  await frame.locator('#loginBtn').click();
  if (student.programId === 'EGE_MATH') {
    await frame.locator('#exam:not(.hidden)').waitFor({ timeout: 30_000 });
    await frame.waitForFunction(() => globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState().verified, null, {
      timeout: 15_000
    });
  } else {
    await frame.locator('#examMain:not(.hidden)').waitFor({ timeout: 30_000 });
    await frame.waitForFunction(expected => (
      globalThis.__OGE2027_MOCK_DIAGNOSTICS__.getState().app.student?.studentId === expected
    ), student.studentId, { timeout: 15_000 });
  }
  return frame;
}

async function assertFreshDeviceBlocked(page, student) {
  const programSlug = student.programId === 'OGE_MATH' ? 'oge' : 'ege';
  await page.goto(`${publishedUrl}?program=${programSlug}&freshCheck=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000
  });
  const frame = await childFrame(page, student.programId);
  await frame.locator('#studentCode').fill(student.code);
  await frame.locator('#loginBtn').click();
  const persistenceKey = student.programId === 'OGE_MATH'
    ? '__OGE_MOCK_PERSISTENCE__'
    : '__EGE_MOCK_PERSISTENCE__';
  await frame.waitForFunction(key => globalThis[key]?.isLocked(), persistenceKey, { timeout: 30_000 });
  const examId = student.programId === 'OGE_MATH' ? 'examMain' : 'exam';
  assert.equal(await frame.locator(`#${examId}`).evaluate(element => element.classList.contains('hidden')), true);
  assert.equal(await frame.locator('#examMain:not(.hidden), #exam:not(.hidden)').count(), 0);
}

async function prepareAnswers(frame, student, studentIndex, activeResponses) {
  if (student.programId === 'EGE_MATH') {
    const expectedScore = 3 + ((studentIndex * 5) % 9);
    const state = await frame.evaluate(score => {
      const current = globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState();
      current.answers = current.questions.map((question, index) => {
        const numeric = Number(question.numeric);
        return String(index < score ? numeric : numeric + 12345).replace('.', ',');
      });
      document.querySelectorAll('[id^="answer-"]').forEach((input, index) => {
        input.value = current.answers[index] || '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      globalThis.storeLocal();
      return {
        eventId: current.eventId,
        variantId: current.variantId,
        variantName: current.variantName
      };
    }, expectedScore);
    const active = activeResponses.EGE_MATH.variant;
    assert.equal(state.variantId, active.id);
    assert.equal(state.variantName, active.name);
    return { ...state, expectedScore, maxPrimaryScore: 12 };
  }

  const expectedScore = studentIndex % 2 === 0 ? 8 : 14;
  const state = await frame.evaluate(score => {
    const current = globalThis.__OGE2027_MOCK_DIAGNOSTICS__.getState();
    current.variant.questions.forEach((question, index) => {
      const numeric = Number(question.numeric);
      current.answers[question.task] = String(index < score ? numeric : numeric + 12345).replace('.', ',');
    });
    document.querySelectorAll('.answer-input').forEach(input => {
      input.value = current.answers[Number(input.dataset.task)] || '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return {
      eventId: current.app.eventId,
      variantId: current.app.variantId,
      variantName: current.app.variantName
    };
  }, expectedScore);
  const active = activeResponses.OGE_MATH.variant;
  assert.equal(state.variantId, active.id);
  assert.equal(state.variantName, active.name);
  return { ...state, expectedScore, maxPrimaryScore: 19 };
}

async function submitAttempt(frame, student) {
  if (student.programId === 'EGE_MATH') {
    await frame.locator('#submitBtn').click();
    await frame.locator('#confirmOverlay:not(.hidden)').waitFor();
    await frame.locator('#confirmSubmit').click();
    await frame.locator('#resultOverlay:not(.hidden)').waitFor();
    await frame.waitForFunction(() => {
      const current = globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState();
      const persistence = globalThis.__EGE_MOCK_PERSISTENCE__.persistence;
      const saved = persistence.loadCurrent({ programId: 'EGE_MATH', studentCode: current.code });
      return persistence.readOutbox().length === 0 && saved?.phase === 'confirmed';
    }, null, { timeout: 90_000 });
    return;
  }
  await frame.locator('#finishBtn').click();
  await frame.locator('#confirmOverlay:not(.hidden)').waitFor();
  await frame.locator('#confirmFinish').click();
  await frame.locator('#resultOverlay:not(.hidden)').waitFor();
  await frame.waitForFunction(() => {
    const current = globalThis.__OGE2027_MOCK_DIAGNOSTICS__.getState();
    const persistence = globalThis.__OGE_MOCK_PERSISTENCE__.persistence;
    const saved = persistence.loadCurrent({ programId: 'OGE_MATH', studentCode: current.app.code });
    return persistence.readOutbox().length === 0 && saved?.phase === 'confirmed';
  }, null, {timeout: 90000});
}

async function confirmedEventId(frame, student) {
  return frame.evaluate(program => {
    if (program === 'EGE_MATH') return globalThis.__EGE2027_MOCK_DIAGNOSTICS__.getState().eventId;
    return globalThis.__OGE2027_MOCK_DIAGNOSTICS__.getState().app.eventId;
  }, student.programId);
}

async function pollRows(eventIds, timeout = 120_000) {
  const wanted = new Set(eventIds);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const rows = await readSheet('Пробники');
    const found = rows.filter(row => wanted.has(clean(row.eventId)));
    if (found.length === eventIds.length) return { rows, found };
    await sleep(5_000);
  }
  throw new Error('new active-variant rows did not become visible in the sheet');
}

const contexts = [];
try {
  const studentRows = await readSheet('Ученики');
  const mockRowsBefore = await readSheet('Пробники');
  const programId = process.env.MOCK_PROGRAM;
  assert.ok(['EGE_MATH', 'OGE_MATH'].includes(programId), 'explicit test program required');
  const active = await getLiveJson('getActiveMockVariantV2', { programId });
  assert.equal(active.ok, true);
  assert.ok(active.variant?.id);
  assert.match(clean(active.variant.name), /12[.\/-]12/, 'refuse to submit to a different active exam');
  const activeResponses = { [programId]: active };
  const students = studentRows.map(row => ({
    studentId: clean(row.studentId),
    studentName: clean(row.studentName || 'Ученик'),
    code: clean(row.inviteCode || row.studentId),
    programId: clean(row.programId || 'EGE_MATH'),
    active: truthy(row.active)
  })).filter(student => student.studentId && student.code && student.active && student.programId === programId);
  assert.ok(students.length > 0, 'no active students with a code were found');
  assert.equal(new Set(students.map(student => student.studentId)).size, students.length);
  const roster = new Set(students.map(student => student.studentId));
  const existing = mockRowsBefore.filter(row => roster.has(clean(row.studentId))
    && clean(row.programId) === programId
    && (clean(row.variantId) === clean(active.variant.id) || clean(row.variantName) === clean(active.variant.name)));
  const existingByStudent = new Map();
  for (const row of existing) {
    const id = clean(row.studentId);
    assert.ok(!existingByStudent.has(id), 'duplicate existing result for a test account');
    existingByStudent.set(id, row);
  }
  const pending = students.filter(student => !existingByStudent.has(student.studentId));
  console.log('[existing] ' + existing.length + ', pending submissions ' + pending.length);
  console.log('[roster] ' + programId + ': ' + students.length + ' active test accounts');

  const posts = [];
  const attempts = [];
  const errors = [];
  for (let index = 0; index < students.length; index += 1) {
    const student = students[index];
    if (existingByStudent.has(student.studentId)) continue;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      await configureRoutes(context, student, activeResponses, posts);
      const page = await context.newPage();
      const frame = await openStudentAttempt(page, student);
      const prepared = await prepareAnswers(frame, student, index, activeResponses);
      console.log('[open] ' + (index + 1) + '/' + students.length + ' ' + programId);
      await submitAttempt(frame, student);
      const eventId = clean(await confirmedEventId(frame, student));
      assert.match(eventId, /^mock_[a-f0-9]{32}$/);
      attempts.push({ student, ...prepared, eventId });
      console.log('[submit] ' + (index + 1) + '/' + students.length + ' confirmed');
    } catch (error) {
      errors.push({ index: index + 1, phase: 'submission', error: error.name });
      console.log('[failure] account ' + (index + 1) + ' ' + error.name);
    } finally { await context.close(); }
  }
  console.log('[submission-summary] ' + attempts.length + '/' + students.length + ' confirmed by browser');
  assert.equal(attempts.length + errors.length, pending.length, 'all pending accounts must be attempted');
  const eventIds = attempts.map(attempt => attempt.eventId);
  assert.equal(new Set(eventIds).size, attempts.length);
  const { found } = eventIds.length ? await pollRows(eventIds) : { found: [] };
  assert.equal(found.length, attempts.length);
  assert.equal(posts.length, attempts.length);
  const expectedByEvent = new Map(attempts.map(attempt => [attempt.eventId, attempt]));
  found.forEach(row => {
    const expected = expectedByEvent.get(clean(row.eventId));
    assert.ok(expected);
    assert.equal(clean(row.studentId), expected.student.studentId);
    assert.equal(clean(row.programId), expected.student.programId);
    assert.equal(clean(row.variantName), expected.variantName);
    assert.equal(Number(row.primaryScore), expected.expectedScore);
    assert.equal(Number(row.maxPrimaryScore), expected.maxPrimaryScore);
  });
  assert.equal(new Set(found.map(row => clean(row.studentId))).size, attempts.length);
  console.log('[sheet] ' + found.length + '/' + pending.length + ' new real rows, matching scores and identifiers');
  const currentRows = (await readSheet('Пробники')).filter(row => roster.has(clean(row.studentId))
    && clean(row.programId) === programId
    && (clean(row.variantId) === clean(active.variant.id) || clean(row.variantName) === clean(active.variant.name)));
  const currentByStudent = new Map();
  const firstMax = programId === 'EGE_MATH' ? 12 : 19;
  const fullMax = programId === 'EGE_MATH' ? 32 : 31;
  for (const row of currentRows) {
    const id = clean(row.studentId);
    assert.ok(!currentByStudent.has(id), 'duplicate active variant row');
    currentByStudent.set(id, row);
    const max = Number(row.maxPrimaryScore);
    const score = Number(row.primaryScore);
    assert.ok([firstMax, fullMax].includes(max), 'unexpected stored score maximum');
    assert.ok(Number.isInteger(score) && score >= 0 && score <= max, 'invalid stored score');
    if (existingByStudent.has(id)) {
      const before = existingByStudent.get(id);
      assert.equal(clean(row.eventId), clean(before.eventId), 'existing event must not change');
      assert.equal(Number(row.primaryScore), Number(before.primaryScore), 'existing score must not change');
      if (programId === 'OGE_MATH' && max === firstMax) {
        const index = students.findIndex(student => student.studentId === id);
        assert.equal(score, index % 2 === 0 ? 8 : 14, 'prior OGE E2E answer score mismatch');
      }
    }
  }
  console.log('[coverage] ' + currentByStudent.size + '/' + students.length + ' real active-variant rows');

  const postCountAfterSubmission = posts.length;
  let freshDeviceBlocks = 0;
  const submittedStudents = students.filter(student => currentByStudent.has(student.studentId));
  for (let index = 0; index < submittedStudents.length; index += 1) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const student = submittedStudents[index];
      await configureRoutes(context, student, activeResponses, posts);
      await assertFreshDeviceBlocked(await context.newPage(), student);
      freshDeviceBlocks += 1;
      console.log('[fresh-device] ' + (index + 1) + '/' + submittedStudents.length + ' blocked');
    } catch (error) {
      errors.push({ index: index + 1, phase: 'fresh-device', error: error.name });
      console.log('[fresh-device-failure] ' + (index + 1) + ' ' + error.name);
    } finally { await context.close(); }
  }
  assert.equal(posts.length, postCountAfterSubmission, 'fresh-device checks must not submit another result');

  console.log(JSON.stringify({
    passed: errors.length === 0 && currentByStudent.size === students.length && freshDeviceBlocks === students.length,
    programId, students: students.length, variantId: active.variant.id,
    rowsCreated: found.length, rowsPreviouslyPresent: existing.length, totalRows: currentByStudent.size, uniqueEvents: eventIds.length, freshDeviceBlocks,
    extraPostsFromFreshDevices: posts.length - postCountAfterSubmission, errors
  }, null, 2));
  assert.equal(errors.length, 0, 'one or more test accounts failed');
  assert.equal(found.length, pending.length);
  assert.equal(currentByStudent.size, students.length);
  assert.equal(freshDeviceBlocks, students.length);
} finally {
  await Promise.all(contexts.map(context => context.close().catch(() => null)));
  await browser.close();
}
