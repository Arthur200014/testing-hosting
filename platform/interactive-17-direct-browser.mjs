// RT-04: same isolated API, PostgreSQL, Chromium and real lesson as the library test.
// Only serve static files from this checkout; the published URLs never go on the wire.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const pages = 'https://arthur200014.github.io/testing-hosting/';
const published = 'https://arthur200014-testing-hosting-8c4e.twc1.net';
const cabinet = '/board-pilot/cabinet/';
const target = cabinet + 'teacher.html#formula17';
const file = name => readFile(new URL(name, import.meta.url), 'utf8');

export async function checkFormula17Entry({c, p, api, north, group, forbidden}) {
  assert.equal(api, 'http://127.0.0.1:18081');
  const html = (await file('teacher.html')).replaceAll(published, api)
    .replace(/<link [^>]*https:\/\/fonts\.[^>]*>/g, '');
  const pagesEntry = pages + 'platform/interactive-17.html';
  const assignments = api + '/api/v1/teacher/interactive-lessons/sessions';
  const writes = [], errors = [];
  let enabled = true;
  await p.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin + url.pathname === pagesEntry)
      return route.fulfill({contentType:'text/html', body:await file('interactive-17.html')});
    if (url.origin === published) {
      if (req.headers().referer || req.headers().authorization) errors.push('Forwarded credential or referrer');
      return route.fulfill({contentType:'text/html', body:'<!doctype html>'});
    }
    if (url.origin !== api) return route.fallback();
    if (req.method() !== 'GET') writes.push(url.pathname);
    if (url.pathname === cabinet + 'teacher.html') {
      const flags = '<meta name="tas-board-hosted" content="' + api + '">' +
        (enabled ? '<meta name="tas-interactives" content="1">' : '');
      return route.fulfill({contentType:'text/html', body:html.replace('<meta charset="utf-8">', '$&' + flags)});
    }
    const asset = url.pathname.slice(cabinet.length);
    if (url.pathname.startsWith(cabinet) && /^[a-z0-9-]+\.(mjs|css)$/.test(asset))
      return route.fulfill({contentType:asset.endsWith('.mjs')?'text/javascript':'text/css', body:await file(asset)});
    return route.fallback();
  });
  await p.goto(pagesEntry + '?token=discard-me#interactive=discard-me', {waitUntil:'commit'});
  await p.waitForURL(published + target);
  assert.deepEqual(errors, []);
  // Follow the validated, fixed target on the disposable local origin only.
  await p.addInitScript(origin => {
    if (window === window.top && location.origin === origin)
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{ window.copiedLesson = text; }}});
  }, api);
  await p.goto(api + target);
  const direct = p.locator('[data-direct-formula17]');
  const login = p.locator('#loginForm');
  await login.waitFor();
  assert.equal(await direct.isVisible(), false);
  assert.deepEqual(writes, []);
  await login.locator('[name=email]').fill(north.email);
  await login.locator('[name=password]').fill(process.env.TAS_REAL_TEST_PASSWORD);
  await login.getByRole('button', {name:'Войти'}).click();
  await direct.waitFor();
  assert.equal(await p.locator('#app').isVisible(), false);
  const chooseGroup = async () => {
    const choice = direct.getByRole('combobox', {name:/^Класс/});
    await choice.waitFor();
    const listed = p.waitForResponse(r => r.url().startsWith(assignments + '?') && new URL(r.url()).searchParams.get('classId') === group.id);
    if (await choice.evaluate(e => e.tagName === 'SELECT')) await choice.selectOption('group/' + group.id);
    else {
      await choice.click();
      await p.getByRole('option', {name:'Тестовая пара', exact:true}).click();
    }
    const cards = direct.locator('article');
    await cards.first().waitFor();
    const sessions = await (await listed).json();
    const expected = sessions.filter(row => row.materialId === 'ege-task17-planimetry-kitchen-v1');
    assert.ok(expected.length > 0 && sessions.length > expected.length);
    const titles = await cards.locator('strong').allTextContents();
    assert.equal(titles.length, expected.length);
    assert.ok(expected.every(row => titles.some(t => t.includes(row.id.slice(0,8)))));
    assert.equal(await direct.locator('[data-int-focus="material"]').count(), 0);
    assert.equal(await p.locator('iframe').count(), 0);
    assert.equal(await direct.getByRole('checkbox').count(), 2);
    return cards;
  };
  const checkFrame = async sessionId => {
    await p.frameLocator('iframe').locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
    const frame = p.locator('iframe');
    assert.equal(await frame.getAttribute('src'), pages + 'EGA/17/formula.html?tas=1');
    assert.equal(await frame.getAttribute('sandbox'), 'allow-scripts');
    assert.equal(await frame.getAttribute('referrerpolicy'), 'no-referrer');
    if (sessionId) {
      await p.locator('dialog[open]').getByRole('button',{name:'Скопировать ссылку ученику'}).click();
      assert.equal(await p.evaluate(() => window.copiedLesson), api + cabinet + 'student.html#interactive=' + sessionId);
    }
    await p.getByRole('button', {name:'Закрыть урок'}).click();
    await frame.waitFor({state:'detached'});
  };
  const cards = await chooseGroup();
  await cards.filter({hasText:'Общая работа'}).first().getByRole('button', {name:'Открыть урок'}).click();
  await checkFrame();
  assert.deepEqual(writes, ['/api/v1/teacher-sessions']);
  for (const box of await direct.getByRole('checkbox').all()) await box.check();
  const saved = p.waitForResponse(r => r.url() === assignments && r.request().method() === 'POST');
  await direct.getByRole('button', {name:'Создать и открыть'}).click();
  const response = await saved;
  assert.equal(response.status(), 200);
  const request = response.request().postDataJSON();
  assert.equal(request.materialId, 'ege-task17-planimetry-kitchen-v1');
  assert.equal(request.classId, group.id);
  assert.deepEqual(request.participantIds, north.students.map(s => s.membershipId).sort());
  await checkFrame((await response.json()).id);
  await p.reload();
  await chooseGroup();
  enabled = false;
  await p.reload();
  await direct.getByText(/Интерактив №17 недоступен/).waitFor();
  assert.equal(await direct.locator('form, article').count(), 0);
  assert.deepEqual(writes, ['/api/v1/teacher-sessions', new URL(assignments).pathname]);
  assert.deepEqual(forbidden, []);
  await c.close();
  console.log('PASS: №17 fixed entry, login, existing and explicit new shared lesson, reload, disabled pilot');
}
