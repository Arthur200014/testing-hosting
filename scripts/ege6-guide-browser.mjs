// Exercise the actual browser runtime against a disposable Firebase RTDB
// emulator, never a live database. Only the identity service is a fixture.
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const deps = process.argv[2];
const origin = 'http://127.0.0.1:8766';
const url = origin + '/testing-hosting/EGA/6/gaid.html';
const guideId = 'ege06-diary-guide-equations-v20-semantic-board';
const prefix = 'sharedGuides/' + guideId + '/currentSession';
const ns = 'demo-guide-' + randomUUID().slice(0, 8);
const base = 'http://127.0.0.1:19006';
const teacherCode = 'SYNTHETIC-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const html = await readFile('EGA/6/gaid.html', 'utf8');
assert.deepEqual([...html.matchAll(/^import\s+([^;]+);/gm)].map(m => m[1].replace(/['"]/g, '"').replace(/\s/g,'')),
  ['{createInteractiveLessonRuntime}from"../../shared/interactive/v1/interactive-lesson-runtime.js"']);
assert.ok(/\bcreateInteractiveLessonRuntime\s*\(/.test(html));
assert.ok(/\bresults\s*:\s*false\b/.test(html),'The guide must not send graded results');
// The guide consumes the widgets; a second local copy would mask regressions in the shared UI.
const uiIds = ['joinFab','lessonModal','sessionPanel','boardToolbar'];
for (const id of uiIds) assert.ok(!html.includes('id="'+id+'"'),'Duplicate local widget: '+id);
const fixture = html.replace(/const firebaseConfig=\{[^;]*\};/, 'const firebaseConfig=' + JSON.stringify({
  projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com'
}) + ';');
assert.ok(fixture !== html,'Firebase fixture not installed');
assert.ok(!fixture.includes('.firebasedatabase.app'));
const api = (await readFile('shared/interactive/v1/platform-api.js', 'utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '" + hash + "'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/validate'");
assert.ok(api.includes(hash) && api.includes(origin + '/validate'));
const blocked = [], errors = [], verified = [];
const pupils = ['Тест PUPIL1','Тест PUPIL2 <b>Фамилия</b>'];
const db = async (path = '') => {
  const request = await fetch(base + '/' + prefix + path + '.json?ns=' + ns, {signal:AbortSignal.timeout(3000)});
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
  async function visit(options = {}) {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},...options});
    context.setDefaultTimeout(12000);
    await context.addInitScript(() => {window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19006};});
    await context.route('**/*', async r => {
      const u = new URL(r.request().url()), name = u.pathname.slice('/testing-hosting/'.length);
      const js = body => r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if (u.origin===base) return r.continue();
      if (u.href===url) return r.fulfill({contentType:'text/html',body:fixture});
      if (u.href.startsWith(origin + '/testing-hosting/')) {
        if (name==='shared/interactive/v1/platform-api.js') return js(api);
        if (/^(shared\/interactive\/v1|EGA\/6(\/shared\/v1)?)\/[a-z0-9-]+\.js$/.test(name))
          return js(await readFile(name));
        if (/^EGA\/6\/guide-music\.part\d\d$/.test(name)) return r.fulfill({body:await readFile(name)});
      }
      if (u.origin===origin && u.pathname==='/validate' && r.request().method()==='GET') {
        const callback = u.searchParams.get('callback'), code = u.searchParams.get('code');
        if (/^egeGuide_\w+$/.test(callback) && /^PUPIL[12]$/.test(code) && u.searchParams.get('action')==='validateStudent') {
          verified.push(code);
          return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:pupils[Number(code.at(-1))-1]}}) + ');');
        }
      }
      if (/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps, u.pathname.split('/').pop())));
      if (u.hostname==='fonts.googleapis.com') return r.fulfill({contentType:'text/css',body:''});
      if (u.hostname==='cdn.jsdelivr.net' && u.pathname.includes('/mathjax@3/')) return js('');
      blocked.push(u.hostname);
      return r.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => { errors.push(e.name); console.error(e.name, e.message.slice(0,110)); });
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19006/')) blocked.push('websocket'); });
    await page.goto(url);
    await page.locator('#joinFab').waitFor();
    for (const id of uiIds) assert.equal(await page.locator('#'+id).count(),1,id);
    for (const id of uiIds.slice(1)) assert.equal(await page.locator('#'+id).isVisible(),false,id);
    return page;
  }
  const action = (p,name) => p.locator('#lessonActions').getByRole('button',{name,exact:true}).click();
  async function checkKeyboard(p) {
    await p.locator('#joinFab').press('Enter');
    const dialog = p.getByRole('dialog',{name:'Совместный урок'});
    await dialog.waitFor();
    await dialog.locator(':focus').waitFor();
    for (const key of ['Shift+Tab','Tab','Tab','Tab']) {
      await p.keyboard.press(key);
      assert.equal(await dialog.locator(':focus').count(),1,'Focus left the dialog on '+key);
    }
    await dialog.getByRole('button',{name:'Войти как учитель'}).press('Enter');
    await p.locator('#teacherCode:focus').waitFor();
    await p.keyboard.press('Enter');
    await p.locator('#lessonMessage').filter({hasText:'Введите код'}).waitFor();
    await p.keyboard.press('Escape');
    await p.locator('#lessonModal').waitFor({state:'hidden'});
    await p.locator('#joinFab:focus').waitFor();
    await p.keyboard.press('Enter');
    await action(p,'Войти как ученик');
    await p.locator('#studentCode:focus').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('#joinFab:focus').waitFor();
    assert.deepEqual(verified,[]);
  }
  async function host(p, restore=false) {
    await p.locator('#joinFab').click();
    await action(p,'Войти как учитель');
    await p.locator('#teacherCode').fill(teacherCode);
    if (restore) await action(p,'Войти');
    else await p.keyboard.press('Enter');
    await action(p,restore?'Восстановить прошлую игру':'Начать новую игру');
    await p.locator('#boardToolbar.connected').waitFor();
  }
  async function student(p, n) {
    await p.locator('#joinFab').click();
    await action(p,'Войти как ученик');
    await p.locator('#studentCode').fill('PUPIL'+n);
    await action(p,'Подключиться');
    if (n<3) await p.locator('#sessionWho').filter({hasText:'Тест PUPIL'+n}).waitFor();
    else await p.locator('#lessonMessage').filter({hasText:'Все 2 места'}).waitFor();
  }
  async function checkPresence(p, names) {
    await p.locator('#sessionCount').filter({hasText:names.length+'/2'}).waitFor();
    await p.locator('#sessionStatus').filter({hasText:/\S/}).waitFor();
    const roster = p.locator('#sessionMembers');
    for (const name of names) await roster.filter({hasText:name}).waitFor();
    const visible = await roster.innerText();
    for (const name of names) assert.ok(visible.includes(name),name+' missing from visible roster');
    for (const name of pupils) {
      if (!names.includes(name)) assert.ok(!visible.includes(name),name+' still in roster after leaving');
    }
  }
  const teacherOnly = ['#newSessionBtn','#boardPull','#boardClear'];
  const t = await visit();
  await checkKeyboard(t);
  await t.locator('[data-nav="theory-rational"]').click();
  await t.locator('[data-nav="theory-rational"].active').waitFor();
  assert.equal(await db(),null);
  await t.locator('[data-nav="intro"]').click();
  const waiting = await visit();
  await waiting.locator('#joinFab').click();
  await action(waiting,'Войти как ученик');
  await waiting.locator('#studentCode').fill('PUPIL3');
  await waiting.keyboard.press('Enter');
  await waiting.locator('#sessionStatus').filter({hasText:'учитель ещё не открыл'}).waitFor();
  assert.equal(await waiting.locator('#boardToolbar').isVisible(),false);
  await waiting.locator('#changeStudentBtn').click();
  await waiting.locator('#lessonModal').waitFor();
  await waiting.keyboard.press('Escape');
  await waiting.locator('#joinFab:focus').waitFor();
  assert.equal(await db(),null);
  await host(t);
  for (const selector of teacherOnly) await t.locator(selector).waitFor();
  assert.equal(await t.locator('#changeStudentBtn').isVisible(),false);
  const initial = await db('/meta');
  assert.equal(initial.appId,guideId);
  assert.equal(initial.schemaVersion,4);
  console.log('PASS: guest, keyboard login / Escape / focus, solo guide, no room write before explicit creation, original RTDB namespace and schema');
  const a = await visit(), b = await visit();
  await student(a,1);
  await student(b,2);
  await checkPresence(t, pupils);
  await checkPresence(a, pupils);
  assert.equal(await waiting.locator('#sessionPanel').isVisible(),false,'Cancelled pupil joined later');
  await waiting.context().close();
  const extra = await visit();
  await student(extra,3);
  await extra.context().close();
  assert.deepEqual(verified,['PUPIL1','PUPIL2']);
  const profile = await a.evaluate(id => JSON.parse(localStorage.getItem(id+':student')),guideId);
  assert.equal(profile.studentId,'id-PUPIL1');
  assert.equal(profile.code,'PUPIL1');
  console.log('PASS: cancelled waiting, verified identity, visible plain-text roster, two seats and full-room refusal');
  await t.locator('[data-nav="theory-rational"]').click();
  await a.locator('[data-nav="theory-rational"].active').waitFor();
  await b.locator('[data-nav="theory-rational"].active').waitFor();
  const field = '[data-pair-answer="rational:0"]';
  await a.locator(field).fill('-1');
  await a.locator('[data-pair-check="rational:0"]').click();
  await b.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
  await t.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
  await t.mouse.move(450,300,{steps:10});
  await a.locator('#globalTeacherCursor.show').waitFor();
  const grip = t.locator('#boardCollapse');
  await grip.waitFor();
  const left = (await grip.boundingBox()).x;
  await grip.press('ArrowRight');
  await until(async()=> (await grip.boundingBox()).x > left,'toolbar keyboard movement');
  await grip.press('Enter');
  await t.locator('#boardUndo').waitFor({state:'hidden'});
  await grip.press('Enter');
  await t.locator('#boardUndo').waitFor();
  await t.locator('#boardWidth').press('ArrowRight');
  const width = await t.locator('#boardWidth').inputValue();
  assert.equal(await t.locator('#boardWidthOut').textContent(),width);
  assert.equal(await t.evaluate(id=>localStorage.getItem(id+':width'),guideId),width);
  await t.locator('[data-board-tool="pen"]').click();
  await t.mouse.move(400,370);
  await t.mouse.down();
  await t.mouse.move(565,395,{steps:10});
  const stroke = '#globalBoard path.board-stroke';
  await b.locator(stroke).first().waitFor({state:'attached'});
  await t.mouse.up();
  await until(async()=>Object.values(await db('/strokes')||{}).some(s=>s.done&&s.anchorId&&s.points?.length>1),'saved ink');
  await t.locator('#boardUndo').click();
  await b.locator(stroke).waitFor({state:'detached'});
  console.log('PASS: two-way exercise state, teacher cursor, ink before pointer-up, durable stroke and undo');
  await t.reload();
  await host(t,true);
  assert.equal(await t.locator('#boardWidth').inputValue(),width);
  await t.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
  assert.equal((await db('/meta')).sessionId,initial.sessionId);
  await a.reload();
  await a.locator('#joinFab').click();
  await action(a,'Войти как ученик');
  await action(a,'Подключиться как Тест PUPIL1');
  await a.locator('#boardToolbar.connected').waitFor();
  await a.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
  const storageState = await a.context().storageState();
  await a.context().close();
  await checkPresence(t, [pupils[1]]);
  // Test the same cached identity on touch screens, including narrow phones.
  for (const viewport of [{width:320,height:568},{width:390,height:844}]) {
    const m = await visit({viewport,storageState,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    async function checkLayout(selectors) {
      const bad = await m.evaluate(({selectors, width}) => {
        const outside = [];
        if (document.documentElement.scrollWidth > width+1 || innerWidth > width+1) outside.push('page');
        for (const selector of selectors) {
          const el = document.querySelector(selector);
          const box = el?.getBoundingClientRect();
          if (!box?.width || !box.height || box.left < -1 || box.right > innerWidth+1 ||
              box.top < -1 || box.bottom > innerHeight+1 ||
              !el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))) outside.push(selector);
        }
        return outside;
      },{selectors,width:viewport.width});
      assert.deepEqual(bad,[],viewport.width+'px: missing, clipped or covered controls: '+bad.join(', '));
    }
    await m.locator('#joinFab').tap();
    const role = m.getByRole('button',{name:'Войти как ученик',exact:true});
    await role.waitFor();
    await checkLayout(['#lessonClose','#lessonActions button:first-child','#lessonActions button:last-child']);
    await role.tap();
    await checkLayout(['#lessonClose','#lessonActions button:first-child',
      '#lessonActions button:nth-child(2)','#lessonActions button:last-child']);
    await m.getByRole('button',{name:'Подключиться как Тест PUPIL1',exact:true}).tap();
    await m.locator('#boardToolbar.connected').waitFor();
    await m.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
    await checkPresence(m, pupils);
    await checkPresence(t, pupils);
    for (const selector of teacherOnly) assert.equal(await m.locator(selector).isVisible(),false,selector);
    await checkLayout(['#changeStudentBtn','#boardCollapse','#boardColor','#boardWidth','#boardUndo',
      '[data-board-tool="pen"]','[data-board-tool="cursor"]','[data-board-tool="eraser"]']);
    await m.locator('[data-board-tool="pen"]').tap();
    await m.locator('#globalBoard.draw-active').waitFor();
    await m.locator('[data-board-tool="cursor"]').tap();
    assert.equal(await m.locator('#globalBoard.draw-active').count(),0);
    if (viewport.width===390) {
      await m.locator('#changeStudentBtn').tap();
      await m.locator('#lessonModal').waitFor();
      assert.equal(await m.locator('#boardToolbar').isVisible(),false);
      assert.equal(await m.evaluate(id=>localStorage.getItem(id+':student'),guideId),null);
    }
    await m.context().close();
    await checkPresence(t, [pupils[1]]);
    console.log('PASS: cached pupil, touch tools and live roster on '+viewport.width+'px');
  }
  assert.deepEqual(verified,['PUPIL1','PUPIL2']);
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: teacher restores the same room and pupil rejoins with cached identity; no live service contacted');
} finally {
  await browser?.close();
  emulator.kill();
}
