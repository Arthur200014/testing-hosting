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
  ['{createInteractiveRuntime}from"../../shared/interactive/v1/interactive-runtime.js"']);
assert.match(html, /\bcreateInteractiveRuntime\s*\(/);
const fixture = html.replace(/const firebaseConfig=\{[^;]*\};/, 'const firebaseConfig=' + JSON.stringify({
  projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com'
}) + ';');
assert.notEqual(fixture, html);
assert.ok(!fixture.includes('.firebasedatabase.app'));
const api = (await readFile('shared/interactive/v1/platform-api.js', 'utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '" + hash + "'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/validate'");
assert.ok(api.includes(hash) && api.includes(origin + '/validate'));
const blocked = [], errors = [], verified = [];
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
  async function visit() {
    const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1360,height:840}});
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
          return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:'Тест '+code}}) + ');');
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
    assert.equal(await page.locator('#sessionPanel').isVisible(),false);
    return page;
  }
  const action = (p,name) => p.locator('#lessonActions').getByRole('button',{name,exact:true}).click();
  async function host(p, restore=false) {
    await p.locator('#joinFab').click();
    await action(p,'Войти как учитель');
    await p.locator('#teacherCode').fill(teacherCode);
    await action(p,'Войти');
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
  const t = await visit();
  await t.locator('[data-nav="theory-rational"]').click();
  await t.locator('[data-nav="theory-rational"].active').waitFor();
  assert.equal(await db(),null);
  await t.locator('[data-nav="intro"]').click();
  await host(t);
  const initial = await db('/meta');
  assert.equal(initial.appId,guideId);
  assert.equal(initial.schemaVersion,4);
  console.log('PASS: solo guide, no room write before explicit creation, original RTDB namespace and schema');
  const a = await visit(), b = await visit();
  await student(a,1);
  await student(b,2);
  await t.locator('#sessionCount').filter({hasText:'2/2'}).waitFor({state:'attached'});
  await t.locator('#sessionMembers').filter({hasText:'Тест PUPIL1'}).waitFor({state:'attached'});
  const extra = await visit();
  await student(extra,3);
  await extra.context().close();
  assert.deepEqual(verified,['PUPIL1','PUPIL2']);
  const profile = await a.evaluate(id => JSON.parse(localStorage.getItem(id+':student')),guideId);
  assert.equal(profile.studentId,'id-PUPIL1');
  assert.equal(profile.code,'PUPIL1');
  console.log('PASS: verified student identity, two seats, teacher presence and full-room refusal');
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
  await t.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
  assert.equal((await db('/meta')).sessionId,initial.sessionId);
  await a.reload();
  await a.locator('#joinFab').click();
  await action(a,'Войти как ученик');
  await action(a,'Подключиться как Тест PUPIL1');
  await a.locator('#boardToolbar.connected').waitFor();
  await a.waitForFunction(selector=>document.querySelector(selector).value==='-1',field);
  assert.deepEqual(verified,['PUPIL1','PUPIL2']);
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: teacher restores the same room and pupil rejoins with cached identity; no live service contacted');
} finally {
  await browser?.close();
  emulator.kill();
}
