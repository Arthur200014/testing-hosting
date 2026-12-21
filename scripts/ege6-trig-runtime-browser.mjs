// Real browser entrypoints with a disposable RTDB emulator and an in-browser
// GAS receipt fixture. Neither production identity nor gradebook is contacted.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const deps = process.argv[2];
const origin = 'http://127.0.0.1:8766';
const base = 'http://127.0.0.1:19006';
const routeRoot = '/testing-hosting/';
const teacherCode = 'SYNTHETIC-EGE6-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-trig-' + randomUUID().slice(0, 8);
const theoryFile = 'EGA/6/триг-теория.html';
const practiceFile = 'EGA/6/триг-уравнения-практика.html';
const theoryRoom = 'sharedGuides/ege13-trig-diary-shared-guide-v1/currentSession';
const practiceRoom = 'sharedInteractives/ege06-trig-circle-two-stage-current-v8-guide6-pattern/currentSession';
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all([theoryFile, practiceFile].map(async name => {
  const html = await readFile(name, 'utf8');
  assert.deepEqual([...html.matchAll(/^import .+;$/gm)].map(x => x[0]), [
    'import { createInteractiveLessonRuntime } from "../../shared/interactive/v1/interactive-lesson-runtime.js";'
  ], name);
  assert.match(html, /realtime\.createDrawing\(/);
  const fixture = html.replace(/const firebaseConfig=\{[^;]*\};/, 'const firebaseConfig=' + fixtureConfig + ';');
  assert.notEqual(fixture, html);
  assert.ok(!fixture.includes('.firebasedatabase.app'));
  return [name, fixture];
})));
const api = (await readFile('shared/interactive/v1/platform-api.js', 'utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '" + hash + "'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/result'");
assert.ok(api.includes(hash) && api.includes(origin + '/result'));
const posts = [], errors = [], verified = [], touched = new Set(), unexpected = [];
const db = async (path = '') => {
  const request = await fetch(base + '/' + path + '.json?ns=' + ns, {signal:AbortSignal.timeout(3000)});
  assert.equal(request.status,200);
  return request.json();
};
async function until(query, label) {
  for (let i=0; i<100; i++) {
    if (await query()) return;
    await sleep(100);
  }
  throw Error('Timed out: ' + label);
}
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'), '--host', '127.0.0.1', '--port', '19006'], {stdio:'inherit'});
let browser;
try {
  await until(async () => {
    assert.equal(emulator.exitCode,null);
    try { return await db() === null; } catch { return false; }
  }, 'start RTDB emulator');
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(file) {
    const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1360,height:840}});
    context.setDefaultTimeout(10000);
    await context.addInitScript(() => {window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19006};});
    await context.route('**/*', async r => {
      const u = new URL(r.request().url()), name = decodeURIComponent(u.pathname.slice(routeRoot.length));
      const js = body => r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if (u.origin===base) return r.continue();
      if (u.origin===origin && name===file) return r.fulfill({contentType:'text/html',body:docs[name]});
      if (u.origin===origin && name==='shared/interactive/v1/platform-api.js') return js(api);
      if (u.origin===origin && /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)) {
        touched.add(name);
        return js(await readFile(name));
      }
      if (u.origin===origin && u.pathname==='/result' && r.request().method()==='GET') {
        const callback = u.searchParams.get('callback'), code = u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');
        assert.match(callback,/^(trigGuide|egeStudentCallback)_\w+$/);
        assert.equal(code,'PUPIL1');
        verified.push(callback.split('_')[0]);
        return js(callback + '({"ok":true,"student":{"studentId":"fixture-1","studentName":"Тестовый ученик"}});');
      }
      if (u.origin===origin && u.pathname==='/result' && r.request().method()==='POST') {
        const payload = JSON.parse(r.request().postData());
        const duplicate = posts.some(x => x.eventId===payload.eventId);
        posts.push(payload);
        return r.fulfill({json:{ok:true,eventId:payload.eventId,duplicate}});
      }
      if (/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps, u.pathname.split('/').pop())));
      if (u.hostname==='fonts.googleapis.com') return r.fulfill({contentType:'text/css',body:''});
      if (r.request().resourceType()==='image' || r.request().resourceType()==='media') return r.abort();
      unexpected.push(u.hostname + u.pathname);
      return r.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.stack));
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19006/')) unexpected.push('non-emulator websocket'); });
    await page.goto(origin+routeRoot+file);
    return page;
  }
  const theoryHost = await visit(theoryFile);
  const theoryPupil = await visit(theoryFile);
  await theoryHost.getByRole('button',{name:'Начать обучение'}).click();
  await theoryHost.locator('#levels.active').waitFor();
  assert.equal(await db(theoryRoom),null,'Solo theory does not create a room');
  async function loginTheoryTeacher(page, restore=false) {
    await page.locator('#collabLaunch').click();
    await page.locator('#teacherRole').click();
    await page.locator('#teacherCode').fill(teacherCode);
    await page.locator('#teacherUnlock').click();
    if(restore) await page.locator('#teacherContinue').click();
    await page.locator('#sessionStrip.show').waitFor();
  }
  await loginTheoryTeacher(theoryHost);
  await theoryPupil.locator('#collabLaunch').click();
  await theoryPupil.locator('#studentRole').click();
  await theoryPupil.locator('#collabStudentCode').fill('PUPIL1');
  await theoryPupil.locator('#studentJoin').click();
  await theoryPupil.locator('#sessionStrip.show').waitFor();
  await theoryHost.locator('#menu.active').waitFor();
  await theoryHost.getByRole('button',{name:'Начать обучение'}).click();
  await theoryPupil.locator('#levels.active').waitFor();
  assert.equal((await db(theoryRoom+'/meta')).schemaVersion,3);
  assert.equal(await db(theoryRoom+'/state/screen'),'levels');
  await theoryHost.locator('#toolPen').click();
  await theoryHost.mouse.move(160,280);
  await theoryHost.mouse.down();
  await theoryHost.mouse.move(300,330,{steps:10});
  await theoryHost.mouse.up();
  await theoryPupil.locator('#globalInkSvg path[data-id]').first().waitFor();
  await until(async () => Object.values((await db(theoryRoom+'/strokes')) || {}).some(s=>s.done && s.points.length>=2), 'shared stroke finalizes on original path');
  await theoryHost.reload();
  await loginTheoryTeacher(theoryHost,true);
  await theoryHost.locator('#levels.active').waitFor();
  assert.ok(verified.includes('trigGuide'));
  assert.equal(posts.length,0,'Theory never submits a result');
  await Promise.all([theoryHost.context().close(),theoryPupil.context().close()]);
  console.log('Theory: solo, two windows, lesson state, shared ink and restore checked');

  async function playPractice(early) {
    const host = await visit(practiceFile), pupil = await visit(practiceFile);
    async function loginTeacher() {
      await host.locator('#lessonJoinBtn').click();
      await host.locator('#teacherRole').click();
      await host.locator('#teacherCode').fill(teacherCode);
      await host.locator('#teacherLoginBtn').click();
    }
    await loginTeacher();
    if (!early) await host.locator('#newShared').click();
    await host.locator('[data-limit="1"]').click();
    await pupil.locator('#lessonJoinBtn').click();
    await pupil.locator('#studentRole').click();
    await pupil.locator('#studentCode').fill('PUPIL1');
    await pupil.locator('#studentLoginBtn').click();
    await until(async ()=>Object.values((await db(practiceRoom+'/state/game/players')) || {}).some(p=>p.verifiedStudentId==='fixture-1'), 'practice verifies pupil identity');
    await host.locator('#startShared').click();
    await pupil.locator('#answers button:not(:disabled)').first().waitFor();
    const game = await db(practiceRoom+'/state/game');
    const pk = game.turnKey, expectedTotal = early ? 1 : 10;
    assert.equal(game.packs[pk].length,10);
    for(let i=0;i<expectedTotal;i++) {
      const question = game.packs[pk][i];
      assert.ok(question.general && question.root);
      await pupil.locator('#counter').filter({hasText:new RegExp('^'+(i+1)+'/10$')}).waitFor();
      await pupil.locator('#answers').getByRole('button',{name:question.general,exact:true}).click();
      await host.locator('#stageBadge').filter({hasText:'Этап 2 из 2'}).waitFor();
      await pupil.locator('#answers').getByRole('button',{name:question.root,exact:true}).click();
      await host.locator('#stageBadge').filter({hasText:'ГОТОВО'}).waitFor();
      await pupil.locator('#nextBtn').click();
      await until(async () => (await db(practiceRoom+'/state/game/progress/'+pk+'/completed'))===i+1, 'practice task completed');
    }
    if(early) {
      await loginTeacher();
      await host.locator('#finishShared').click();
    }
    await until(async () => (await db(practiceRoom+'/state/game/submissions/'+pk+'/status'))==='saved', 'grade receipt');
    const end = await db(practiceRoom+'/state/game');
    assert.equal(end.status,'finished');
    assert.equal(!!end.endedEarly,early);
    assert.equal(end.lastAction.type,early?'finish':'finish-auto');
    assert.equal(end.sessionId,game.sessionId);
    assert.equal((await db(practiceRoom+'/meta')).schemaVersion,3);
    const eventId = game.eventIds[pk], receipts = posts.filter(x=>x.eventId===eventId);
    assert.ok(receipts.length>0);
    for(const payload of receipts) {
      assert.equal(payload.testId,'EGE-06-TRIG-CIRCLE-2STAGE-10');
      assert.equal(payload.programId,'EGE_MATH');
      assert.equal(payload.studentId,'fixture-1');
      assert.equal(payload.taskNumber,6);
      assert.equal(payload.topicId,'task-06-trig');
      assert.equal(payload.correctCount,expectedTotal);
      assert.equal(payload.totalCount,expectedTotal);
      assert.equal(payload.scorePercent,100);
    }
    await Promise.all([host.context().close(),pupil.context().close()]);
    return eventId;
  }
  const earlyEvent = await playPractice(true);
  const naturalEvent = await playPractice(false);
  assert.notEqual(earlyEvent,naturalEvent);
  assert.deepEqual(new Set(posts.map(p=>p.eventId)),new Set([earlyEvent,naturalEvent]));
  assert.ok(verified.includes('egeStudentCallback'));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('Practice: same room ID, teacher/pupil, two-stage answers, early 1/1 + natural 10/10 finishes, one logical event per attempt checked');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
}
