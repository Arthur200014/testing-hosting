// Exercise the actual browser runtime against a disposable Firebase RTDB
// emulator, never a live database. Identity checks and GAS receipts are fixtures.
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
assert.match(html,/\bresults\s*:\s*\{/,'The guide must use the shared result channel');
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
const blocked = [], errors = [], verified = [], posts = [];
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
        if (/^egeGuide_\w+$/.test(callback) && /^(PUPIL[12]|INVALID)$/.test(code) && u.searchParams.get('action')==='validateStudent') {
          if (code==='INVALID') return js(callback + '({"ok":false,"error":"Код не найден"});');
          verified.push(code);
          return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:pupils[Number(code.at(-1))-1]}}) + ');');
        }
      }
      if (u.origin===origin && u.pathname==='/validate' && r.request().method()==='POST') {
        const payload = JSON.parse(r.request().postData());
        posts.push(payload);
        // Reject a stale receipt and an unqualified saved:false before
        // acknowledging that the simulated gradebook kept a better score.
        const {eventId,studentCode} = payload;
        if (studentCode==='PUPIL2') {
          const attempt = posts.filter(p=>p.studentCode===studentCode).length;
          if (attempt===1) return r.fulfill({json:{ok:true,saved:true,eventId:'other-event'}});
          if (attempt===2) return r.fulfill({json:{ok:true,saved:false,eventId}});
          if (attempt===3) return r.fulfill({json:{ok:true,saved:false,keptBest:true,eventId}});
          return r.fulfill({json:{ok:true,saved:false,duplicate:true,eventId}});
        }
        return r.fulfill({json:{ok:true,saved:true,eventId}});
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
  const score = (page,state,count,correct) => page.locator(
    '#guideResultStatus[data-state="'+state+'"][data-count="'+count+'"][data-correct="'+correct+'"]').waitFor();
  async function checkAnswer(page, topic, slot, answer) {
    await page.locator('[data-pair-answer="'+topic+':'+slot+'"]').fill(String(answer));
    await page.locator('[data-pair-check="'+topic+':'+slot+'"]').click();
  }
  async function sendResult(page, doubleClick=false) {
    await page.locator('#guideResults').click();
    const send = page.locator('#guideResultSubmit');
    await send.click();
    if (doubleClick) await send.evaluate(button=>button.click()); // repeat while sending or already saved
  }
  function checkResult(payload, code, correct) {
    const expected = {action:'submitTest',studentCode:code,studentId:'id-'+code,
      programId:'EGE_MATH',topicId:'task-06',testId:'EGE-06-GUIDE-EQUATIONS-01',
      correctCount:correct,totalCount:7,scorePercent:Math.round(100*correct/7),
      correct,total:7,score:correct,maxScore:7,percent:Math.round(100*correct/7),
      answeredCount:7,attemptCount:7};
    for (const [key,value] of Object.entries(expected)) assert.equal(payload[key],value,key);
    assert.equal(Number(payload.taskNumber),6);
    assert.equal(payload.durationSec,payload.durationSeconds);
    assert.equal(payload.completedAt,payload.finishedAt);
    assert.match(payload.eventId,/^[A-Za-z0-9._:-]{8,120}$/);
    assert.ok(payload.topicName?.trim());
    assert.ok(payload.durationSeconds>=1 && payload.durationSeconds<=86400);
    assert.ok(Date.parse(payload.startedAt)<=Date.parse(payload.finishedAt));
    assert.equal(payload.testDate,new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',
      year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(payload.finishedAt)));
    assert.ok(!JSON.stringify(payload).includes(code==='PUPIL1'?'PUPIL2':'PUPIL1'),'Peer leaked in result');
  }
  const teacherOnly = ['#newSessionBtn','#boardPull','#boardClear'];
  const t = await visit();
  assert.equal(await t.locator('#guideResults').isVisible(),false);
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
  assert.equal(await t.locator('#guideResults').isVisible(),false);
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
  assert.equal(await extra.locator('#guideResults').isVisible(),false);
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
  await score(a,'progress',0,0);
  await score(b,'progress',0,0);
  // A focused editor must render the peer draft before either checks it.
  await t.locator(field).focus();
  await a.locator(field).fill('1/');
  await t.waitForFunction(selector=>document.querySelector(selector).value==='1/',field);
  await t.locator(field).fill('');
  await a.waitForFunction(selector=>document.querySelector(selector).value==='',field);
  assert.equal(await t.getByRole('button',{name:'🔊 Эффекты',exact:true}).getAttribute('aria-pressed'),'true');
  await score(a,'progress',0,0);
  // All three clients must receive the same second trigonometry exercise,
  // not three independently randomized tasks for the same seat.
  const trigPeer='[data-generator-topic="trig"] [data-pair-condition="1"]';
  for (const p of [t,a,b]) {
    assert.equal(await p.locator(trigPeer).getAttribute('data-task-id'),'pair-starter-trig');
    assert.equal(await p.locator(trigPeer).textContent(),await t.locator(trigPeer).textContent());
  }
  await checkAnswer(a,'rational',0,'abc');
  await checkAnswer(a,'rational',1,3); // peer's exercise must not count for either pupil
  await b.waitForFunction(()=>document.querySelector('[data-pair-answer="rational:1"]').value==='3');
  await b.locator('[data-pair-check="rational:1"]').click(); // checked without typing locally
  await score(a,'progress',0,0);
  await score(b,'progress',0,0);
  await checkAnswer(a,'rational',0,-1);
  await score(a,'progress',1,1);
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
  await score(a,'progress',1,1);
  await score(b,'progress',0,0);
  await a.locator('#guideResults').press('Enter');
  await a.locator('#guideResultDialog').waitFor();
  assert.ok(await a.locator('#guideResultSubmit').isDisabled(),'Incomplete series must not submit');
  await a.locator('#guideResultClose').click();
  await checkAnswer(b,'rational',1,999);
  await score(b,'progress',1,0);
  await checkAnswer(b,'rational',1,3); // correcting an answer must not replace the first attempt
  await score(b,'progress',1,0);
  const otherTopics = [['powers',-8,16],['quadratic',2,3],['roots',4,4],
    ['exponential',-2,0],['logs',-1,21],['trig',1,2]];
  let count=1;
  for (const [topic,first,second] of otherTopics) {
    ++count;
    await checkAnswer(a,topic,0,first);
    await checkAnswer(b,topic,1,second);
    const state = count===7?'ready':'progress';
    await score(a,state,count,count);
    await score(b,state,count,count-1);
  }
  assert.equal(posts.length,0,'No automatic submission even after completing all seven topics');
  await sendResult(a,true);
  await score(a,'saved',7,7);
  assert.equal(posts.length,1);
  checkResult(posts[0],'PUPIL1',7);
  await sendResult(b);
  await score(b,'queued',7,6);
  assert.equal(posts.length,2);
  checkResult(posts[1],'PUPIL2',6);
  assert.notEqual(posts[1].eventId,posts[0].eventId);
  const queuedState = await b.context().storageState();
  const outbox = queuedState.origins[0].localStorage.find(item=>item.name.startsWith(guideId+':outbox:'));
  assert.equal(JSON.parse(outbox.value).length,1);
  assert.ok(!outbox.value.includes('"studentCode"'),'Never store a code in the outbox');
  await b.evaluate(()=>window.dispatchEvent(new Event('online')));
  await until(()=>posts.length===3,'online retry');
  await score(b,'queued',7,6);
  await b.evaluate(()=>window.dispatchEvent(new Event('online')));
  await score(b,'saved',7,6);
  await b.locator('#guideResultSummary').filter({hasText:/лучш/i}).waitFor();
  if (process.env.GUIDE_SCREENSHOTS) await b.screenshot({path:join(deps,'guide-monthly-best.png')});
  assert.equal(posts.length,4);
  for (const retry of posts.slice(2)) assert.deepEqual(retry,posts[1],'Retry must preserve the original payload');
  await b.evaluate(()=>window.dispatchEvent(new Event('online')));
  console.log('PASS: first valid answer per own seat, partial restore, explicit 7/7 and 6/7 submissions, duplicate click, rejected ACKs, online retry and monthly best (simulated GAS)');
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
    await score(m,'saved',7,7);
    await checkLayout(['#guideResults','#changeStudentBtn','#boardCollapse','#boardColor','#boardWidth','#boardUndo',
      '[data-board-tool="pen"]','[data-board-tool="cursor"]','[data-board-tool="eraser"]']);
    await m.locator('#guideResults').tap();
    await m.locator('#guideResultDialog').waitFor();
    await checkLayout(['#guideResultClose','#guideResultNew']);
    const dialogBox = await m.locator('#guideResultDialog').boundingBox();
    const newBox = await m.locator('#guideResultNew').boundingBox();
    assert.ok(newBox.y+newBox.height <= dialogBox.y+dialogBox.height,'New attempt button clipped by dialog');
    if (process.env.GUIDE_SCREENSHOTS) await m.screenshot({path:join(deps,'guide-saved-'+viewport.width+'.png')});
    await m.locator('#guideResultClose').tap();
    await m.locator('[data-board-tool="pen"]').tap();
    await m.locator('#globalBoard.draw-active').waitFor();
    await m.locator('[data-board-tool="cursor"]').tap();
    assert.equal(await m.locator('#globalBoard.draw-active').count(),0);
    if (viewport.width===390) {
      await m.locator('#guideResults').tap();
      await m.locator('#guideResultNew').tap();
      await score(m,'progress',0,0);
      if (await m.locator('#guideResultDialog').isVisible()) await m.locator('#guideResultClose').tap();
      await m.locator('#changeStudentBtn').tap();
      await m.locator('#lessonModal').waitFor();
      assert.equal(await m.locator('#boardToolbar').isVisible(),false);
      assert.equal(await m.evaluate(id=>localStorage.getItem(id+':student'),guideId),null);
      assert.equal(await m.locator('#guideResults').isVisible(),false);
      await until(async()=>Object.keys(await db('/state/students')||{}).length===1,'seat released');
    }
    await m.context().close();
    await checkPresence(t, [pupils[1]]);
    console.log('PASS: cached pupil, touch tools and live roster on '+viewport.width+'px');
  }
  assert.deepEqual(verified,['PUPIL1','PUPIL2','PUPIL1','PUPIL1','PUPIL1'],'Revalidate each cached identity');
  // A stale local profile cannot authorize new submissions.
  const staleState = structuredClone(storageState);
  const stored = staleState.origins[0].localStorage.find(entry=>entry.name===guideId+':student');
  stored.value=JSON.stringify({...profile,code:'INVALID'});
  const invalid = await visit({storageState:staleState});
  await invalid.locator('#joinFab').click();
  await action(invalid,'Войти как ученик');
  await action(invalid,'Подключиться как Тест PUPIL1');
  await invalid.locator('#sessionStatus').filter({hasText:'код не найден'}).waitFor();
  await checkAnswer(invalid,'rational',0,-1);
  assert.equal(await invalid.locator('#guideResults').isVisible(),false);
  assert.equal(posts.length,4,'No additional submissions from cached, invalid or switched accounts');
  await invalid.context().close();
  await b.context().close();
  // Simulate reopening a device that lost the receipt for an explicitly
  // submitted attempt. Another student on this device must not send it.
  t.once('dialog',dialog=>dialog.accept());
  await t.locator('#newSessionBtn').click();
  await until(async()=> (await db('/meta'))?.sessionId!==initial.sessionId,'new lesson');
  const recovered = await visit({storageState:queuedState});
  await recovered.locator('#joinFab').click();
  await action(recovered,'Войти как ученик');
  await action(recovered,'Сменить ученика');
  await recovered.locator('#studentCode').fill('PUPIL1');
  await action(recovered,'Подключиться');
  await score(recovered,'progress',0,0);
  await recovered.evaluate(()=>window.dispatchEvent(new Event('online')));
  await recovered.locator('#changeStudentBtn').click();
  await action(recovered,'Войти как ученик');
  assert.equal(posts.length,4,'The wrong pupil must not replay a pending attempt');
  await recovered.locator('#studentCode').fill('PUPIL2');
  await action(recovered,'Подключиться');
  await score(recovered,'progress',0,0);
  await until(()=>posts.length===5,'previously submitted attempt replayed by its owner');
  assert.deepEqual(posts[4],posts[1],'Previous lesson attempt must retain its owner and event ID');
  await recovered.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length===0,outbox.name);
  await recovered.evaluate(()=>window.dispatchEvent(new Event('online')));
  await recovered.reload();
  await recovered.locator('#joinFab').click();
  await action(recovered,'Войти как ученик');
  await recovered.locator('#lessonActions button').filter({hasText:'Подключиться как Тест PUPIL2'}).click();
  await score(recovered,'progress',0,0);
  assert.equal(posts.length,5,'No replay after confirmed duplicate');
  console.log('PASS: new lesson resets progress; only the correct identity resumes the previous outbox, once');
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: teacher restores the same room and pupil rejoins with cached identity; no live service contacted');
} finally {
  await browser?.close();
  emulator.kill();
}
