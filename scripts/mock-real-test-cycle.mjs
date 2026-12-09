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
  for (let attempt = 0; attempt < 600; attempt += 1) {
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

async function visibleResult(frame) {
  return frame.evaluate(() => {
    const visible = id => { const el = document.getElementById(id); return Boolean(el && !el.classList.contains('hidden') && el.getClientRects().length); };
    if (visible('resultOverlay')) {
      const score = document.getElementById('popupPrimary') || document.getElementById('resultPrimary');
      return Boolean(score && score.textContent.trim());
    }
    if (visible('mockSubmittedOverlay')) {
      const score = document.querySelector('#mockSubmittedOverlay [data-mock-score-summary]');
      return Boolean(score && !score.hidden && score.textContent.trim());
    }
    return false;
  });
}

async function openStudentAttempt(page, student) {
  const programSlug = student.programId === 'OGE_MATH' ? 'oge' : 'ege';
  await page.goto(`${publishedUrl}?program=${programSlug}&activeCycle=${Date.now()}`, {
    waitUntil: 'domcontentloaded', timeout: 60_000
  });
  const frame = await childFrame(page, student.programId);
  await frame.locator('#studentCode').fill(student.code);
  await frame.locator('#loginBtn').click();
  const examId = student.programId === 'OGE_MATH' ? 'examMain' : 'exam';
  await frame.waitForFunction(({examId, program, studentId}) => {
    const visible = id => { const el = document.getElementById(id); return Boolean(el && !el.classList.contains('hidden') && el.getClientRects().length); };
    if (visible('resultOverlay') || visible('mockSubmittedOverlay')) return true;
    if (!visible(examId)) return false;
    const state = program === 'EGE_MATH' ? globalThis.__EGE2027_MOCK_DIAGNOSTICS__?.getState() : globalThis.__OGE2027_MOCK_DIAGNOSTICS__?.getState();
    return program === 'EGE_MATH' ? Boolean(state?.verified) : state?.app?.student?.studentId === studentId;
  }, {examId, program: student.programId, studentId: student.studentId}, {timeout: 60_000});
  // Let the form's own prior-submission lookup finish before touching answers.
  if (!await visibleResult(frame)) {
    await frame.waitForFunction(() => {
      const visible = id => { const el = document.getElementById(id); return Boolean(el && !el.classList.contains('hidden') && el.getClientRects().length); };
      return visible('resultOverlay') || visible('mockSubmittedOverlay');
    }, null, {timeout: 23_000}).catch(error => { if (error.name !== 'TimeoutError') throw error; });
  }
  if (await visibleResult(frame)) return {frame, completed: true};
  assert.ok(await frame.locator('#mockSubmittedOverlay:not(.hidden)').count() === 0, 'completed form did not display a score');
  assert.ok(await frame.locator(`#${examId}:not(.hidden)`).isVisible(), 'exam did not open');
  const locked = await frame.evaluate(program => program === 'EGE_MATH' ? globalThis.__EGE_MOCK_PERSISTENCE__?.isLocked() : globalThis.__OGE_MOCK_PERSISTENCE__?.isLocked(), student.programId);
  assert.equal(locked, false, 'locked attempt did not display result');
  return {frame, completed: false};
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

try {
  const studentRows = await readSheet('Ученики');
  const programId = process.env.MOCK_PROGRAM;
  assert.ok(['EGE_MATH', 'OGE_MATH'].includes(programId), 'explicit test program required');
  const active = await getLiveJson('getActiveMockVariantV2', { programId });
  assert.equal(active.ok, true);
  assert.ok(active.variant?.id);
  assert.match(clean(active.variant.name), /12[.\\/-]12/, 'refuse to submit to a different active exam');
  const activeResponses = { [programId]: active };
  const students = studentRows.map(row => ({
    studentId: clean(row.studentId),
    code: clean(row.inviteCode || row.studentId),
    programId: clean(row.programId || 'EGE_MATH'),
    active: truthy(row.active)
  })).filter(student => student.studentId && student.code && student.active && student.programId === programId);
  assert.ok(students.length > 0, 'no active test accounts');
  assert.equal(new Set(students.map(student => student.studentId)).size, students.length);
  console.log('[roster] ' + programId + ': ' + students.length);
  const errors = [];
  let alreadyCompleted = 0, submitted = 0;
  for (let index = 0; index < students.length; index++) {
    const student = students[index];
    let lastError;
    let done = false;
    let submissionStarted = false;
    for (let attempt = 1; attempt <= 3 && !done; attempt++) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      try {
        const { frame, completed } = await openStudentAttempt(await context.newPage(), student);
        if (completed) {
          if (submissionStarted) submitted++;
          else alreadyCompleted++;
          console.log('[result] ' + (index + 1) + '/' + students.length + ' score visible');
        } else {
          // A prior click with ambiguous delivery must be resolved through login,
          // not by blindly submitting the same attempt again.
          if (submissionStarted) throw new Error('previous submission not yet visible after login');
          await prepareAnswers(frame, student, index, activeResponses);
          if (await visibleResult(frame)) {
            alreadyCompleted++;
            console.log('[result] ' + (index + 1) + '/' + students.length + ' score visible');
          } else {
            submissionStarted = true;
            await submitAttempt(frame, student);
            assert.ok(await visibleResult(frame), 'result not visible after submission');
            submitted++;
            console.log('[submit] ' + (index + 1) + '/' + students.length + ' sent, score visible');
          }
        }
        done = true;
      } catch (error) {
        lastError = error;
        console.log('[retry] ' + (index + 1) + '/' + students.length + ' attempt ' + attempt + ' ' + error.name);
      } finally { await context.close(); }
      if (!done && attempt < 3) await sleep(2000 * attempt);
    }
    if (!done) errors.push({index:index+1, error:lastError?.name || 'Error'});
  }
  console.log(JSON.stringify({programId, students:students.length, alreadyCompleted, submitted, passed: errors.length===0, errors}, null, 2));
  assert.equal(alreadyCompleted+submitted, students.length, 'not every account displayed its result');
} finally { await browser.close(); }
