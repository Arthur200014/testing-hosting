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
const teacherCode = 'SYNTHETIC-EGE6-GAME-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-ege6-games-' + randomUUID().slice(0, 8);
const formulaFile = 'EGA/6/formula.html';
const correctFile = 'EGA/6/correct.html';
const formulaRoom = 'sharedInteractives/ege06-bill-formula-pairs20-current-v1/currentSession';
const correctRoom = 'sharedInteractives/ege06-gravity-falls-true-false-v1/currentSession';
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all([formulaFile, correctFile].map(async name => {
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
        assert.match(callback,/^(__egeCb|egeStudentCallback)_\w+$/);
        assert.equal(code,'PUPIL1');
        verified.push(callback.startsWith('__egeCb_')?'correct':'formula');
        return js(callback + '({"ok":true,"studentId":"fixture-1","studentName":"Тестовый ученик","programId":"EGE_MATH","student":{"studentId":"fixture-1","studentName":"Тестовый ученик"}});');
      }
      if (u.origin===origin && u.pathname==='/result' && r.request().method()==='POST') {
        const payload = JSON.parse(r.request().postData());
        const duplicate = posts.some(x => x.eventId===payload.eventId);
        posts.push(payload);
        const best = payload.testId==='EGE-06-GRAVITY-FALLS-TRUE-FALSE-V1';
        return r.fulfill({json:{ok:true,eventId:payload.eventId,duplicate,saved:!best,keptBest:best,scorePercent:payload.scorePercent}});
      }
      if (/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps, u.pathname.split('/').pop())));
      if (u.hostname==='fonts.googleapis.com') return r.fulfill({contentType:'text/css',body:''});
      if (r.request().resourceType()==='image' || r.request().resourceType()==='media' || r.request().resourceType()==='font') return r.abort();
      unexpected.push(u.hostname + u.pathname);
      return r.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.stack));
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19006/')) unexpected.push('non-emulator websocket'); });
    await page.goto(origin+routeRoot+file);
    return page;
  }
  function assertGrade({eventId,testId,total}) {
    const attempts = posts.filter(x=>x.eventId===eventId);
    assert.ok(attempts.length>0, 'Expected one logical result');
    for (const p of attempts) {
      assert.equal(p.action,'submitTest');
      assert.equal(p.testId,testId);
      assert.equal(p.studentId,'fixture-1');
      assert.equal(p.studentCode,'PUPIL1');
      assert.equal(p.programId,'EGE_MATH');
      assert.equal(p.topicId,'task-06');
      assert.equal(p.taskNumber,6);
      assert.equal(p.correctCount,total);
      assert.equal(p.totalCount,total);
      assert.equal(p.scorePercent,100);
      assert.ok(!Object.hasOwn(p,'_playerKey'));
    }
  }

  async function formula(early) {
    const host = await visit(formulaFile), pupil = await visit(formulaFile);
    async function loginHost(restore=false) {
      await host.locator('#lessonJoinBtn').click();
      await host.locator('#teacherRoleBtn').click();
      await host.locator('#teacherCodeInput').fill(teacherCode);
      await host.locator('#teacherLoginForm button').click();
      if(restore) {
        await host.locator('#continueBtn').click();
      } else {
        await host.locator('#newBtn').click();
        await host.locator('[data-limit="1"]').click();
      }
      await host.locator('#sessionPanel.show').waitFor();
    }
    await loginHost();
    await pupil.locator('#lessonJoinBtn').click();
    await pupil.locator('#studentRoleBtn').click();
    await pupil.locator('#studentCodeInput').fill('PUPIL1');
    await pupil.locator('#studentLoginForm button').click();
    await until(async ()=>Object.values((await db(formulaRoom+'/state/game/players')) || {}).some(p=>p.verifiedStudentId==='fixture-1'), 'formula verifies pupil identity');
    await host.locator('#teacherStartBtn:not(:disabled)').click();
    await pupil.locator('[data-card-key^="L:"]:not(:disabled)').first().waitFor();
    const start = await db(formulaRoom+'/state/game');
    const pk = start.turnKey, testId='EGE-06-BILL-FORMULA-PAIRS-20', total=early?1:20, eventId=start.eventIds[pk];
    // #counter is assigned by each game render. Observe actual DOM writes
    // in both windows instead of instrumenting implementation functions.
    async function counterTrace(page) {
      return page.evaluate(()=>window.formulaCounterTrace.values.slice());
    }
    if(early) {
      await host.locator('#counter').filter({hasText:'0/20 пар'}).waitFor();
      for(const page of [host,pupil]) await page.evaluate(()=>{
        const values=[];
        const observer=new MutationObserver(records=>{
          for(const record of records)for(const node of record.addedNodes)values.push(node.textContent);
        });
        observer.observe(document.querySelector('#counter'),{childList:true});
        window.formulaCounterTrace={values,observer};
      });
    }
    for(let i=0;i<total;i++) {
      const id=start.rounds[0].ids[i];
      await pupil.locator('[data-card-key="L:'+id+'"]').click();
      await pupil.locator('[data-card-key="R:'+id+'"]').click();
      await until(async ()=>(await db(formulaRoom+'/state/game/stats/'+pk+'/completed'))===i+1, 'formula pair ' + (i+1));
      if(i===0) {
        await host.locator('[data-card-key="L:'+id+'"].matched').waitFor();
        if(early) {
          await pupil.locator('[data-card-key="L:'+id+'"].matched').waitFor();
          await pupil.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const onePair=['0/20 пар','1/20 пар'];
          assert.deepEqual(await counterTrace(host),onePair,'observer renders once per committed game change');
          assert.deepEqual(await counterTrace(pupil),onePair,'author does not repaint again on ACK');
          await host.locator('[data-tool="pencil"]').click();
          await host.mouse.move(660,235);
          await host.mouse.down();
          await host.mouse.move(800,285,{steps:10});
          await host.mouse.up();
          await pupil.locator('#sharedBoard polyline[data-stroke-id]').first().waitFor();
          await until(async ()=>Object.values((await db(formulaRoom+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>=2),'formula ink uses its original room path');
          assert.deepEqual(await counterTrace(host),onePair,'local ink does not repaint the game');
          assert.deepEqual(await counterTrace(pupil),onePair,'remote ink does not repaint the game');
          await host.locator('#clearBoard').click();
          await pupil.locator('#sharedBoard polyline[data-stroke-id]').first().waitFor({state:'detached'});
          await until(async ()=>(await db(formulaRoom+'/state/boardEpoch'))===1,'formula board version changes');
          const withClear=[...onePair,'1/20 пар'];
          assert.deepEqual(await counterTrace(host),withClear,'board clear renders once at the new version');
          assert.deepEqual(await counterTrace(pupil),withClear,'observer receives one structural board update');
          for(const page of [host,pupil])await page.evaluate(()=>window.formulaCounterTrace.observer.disconnect());
        }
        await host.reload();
        await loginHost(true);
        await host.locator('[data-card-key="L:'+id+'"].matched').waitFor();
      }
    }
    if(early) {
      host.once('dialog', d=>d.accept());
      await host.locator('#panelFinish').click();
    } else {
      await pupil.locator('#decInput').fill('ЗНАНИЯ ОТКРЫВАЮТ ТАЙНЫ');
      await pupil.locator('button[onclick="checkDecrypt()"]').click();
    }
    await until(async ()=>(await db(formulaRoom+'/state/game/submissions/'+pk+'/status'))==='saved', 'formula grade saved');
    const end=await db(formulaRoom+'/state/game');
    assert.equal(end.status,'finished');
    assert.equal(!!end.endedEarly,early);
    assert.equal((await db(formulaRoom+'/meta')).schemaVersion,4);
    assert.equal(end.sessionId,start.sessionId);
    assertGrade({eventId,testId,total});
    await Promise.all([host.context().close(),pupil.context().close()]);
    return eventId;
  }
  const formulaEarly = await formula(true);
  const formulaNatural = await formula(false);
  assert.notEqual(formulaEarly,formulaNatural);
  console.log('Formula: teacher/pupil, shared pairs, one paint per change, ink/clear and restore, 1/1 early and 20/20 natural grades checked');

  const host=await visit(correctFile), pupil=await visit(correctFile);
  async function correctTeacher(restore=false) {
    await host.locator('#roleTeacher').click();
    await host.locator('#teacherCode').fill(teacherCode);
    await host.locator('#teacherLogin').click();
    await host.locator(restore?'#restoreSessionBtn':'#createSessionBtn').click();
  }
  await correctTeacher();
  await pupil.locator('#roleStudent').click();
  await pupil.locator('#studentCode').fill('PUPIL1');
  await pupil.locator('#studentLogin').click();
  await until(async ()=>Object.values((await db(correctRoom+'/state/game/players')) || {}).some(p=>p.studentId==='fixture-1'&&p.verificationStatus==='verified'), 'true/false verifies pupil identity');
  await host.locator('#startBtn').click();
  await pupil.locator('#card:not(.locked)').waitFor();
  // Use the real floating palette handle to clear both answer docks.
  const handle=await pupil.locator('#boardDragHandle').boundingBox();
  assert.ok(handle);
  await pupil.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await pupil.mouse.down();
  await pupil.mouse.move(70,105,{steps:10});
  await pupil.mouse.up();
  const movedPalette=await pupil.locator('#boardTools').boundingBox();
  assert.ok(movedPalette.y<200,'ink palette moved above the answer docks');
  const game=await db(correctRoom+'/state/game'), pk=game.turnKey;
  const pool=JSON.parse(docs[correctFile].match(/\bPOOL=(\[.*\]),byId=/)[1]);
  const cards=Object.fromEntries(pool.map(card=>[card.id,card]));
  assert.equal(game.decks[pk].length,15);
  for(const [i,id] of game.decks[pk].entries()) {
    const q=cards[id];
    assert.ok(q);
    await pupil.locator('#cardText').filter({hasText:q.t}).waitFor();
    await pupil.locator('#card:not(.locked)').waitFor();
    const card=await pupil.locator('#card').boundingBox();
    const dock=q.ok?'#dockYes':'#dockNo';
    const target=await pupil.locator(dock).evaluate(el=>{
      const r=el.getBoundingClientRect();
      // The movable ink palette can cover a dock's center at this viewport.
      for (const fx of [.5,.2,.8,.35,.65]) for (const fy of [.48,.3,.62]) {
        const x=r.left+fx*r.width,y=r.top+fy*r.height;
        if(document.elementFromPoint(x,y)?.closest('.dock')===el)return {x,y};
      }
      return null;
    });
    assert.ok(card&&target,'An unobstructed answer dock and draggable card are visible');
    await pupil.mouse.move(card.x+card.width/2,card.y+card.height/2);
    await pupil.mouse.down();
    if(i===0) {
      await until(async ()=>(await db(correctRoom+'/interactions/cardDrag'))?.active===true,'shared card drag');
      await host.locator('#card.dragging').waitFor();
    }
    await pupil.mouse.move(target.x,target.y,{steps:10});
    await pupil.locator(dock+'.hot').waitFor({timeout:2000});
    await pupil.mouse.up();
    await until(async ()=>(await db(correctRoom+'/interactions/feedbackEvent'))?.good===true,'shared answer feedback');
    await host.locator('#explainBox.show').waitFor();
    await pupil.locator('#nextBtn:not(:disabled)').click();
    await until(async ()=>(await db(correctRoom+'/state/game/stats/'+pk+'/completed'))===i+1, 'true/false result '+(i+1));
    if(i===0) {
      await host.reload();
      await correctTeacher(true);
      await host.locator('#cardText').filter({hasText:cards[game.decks[pk][1]].t}).waitFor();
    }
  }
  await until(async ()=>(await db(correctRoom+'/state/game/submissions/'+pk+'/status'))==='saved','true/false grade saved');
  const end=await db(correctRoom+'/state/game');
  assert.equal(end.status,'finished');
  assert.equal(end.submissions[pk].keptBest,true);
  assert.equal(end.submissions[pk].serverSaved,false);
  assert.equal((await db(correctRoom+'/meta')).schemaVersion,8);
  assertGrade({eventId:game.eventIds[pk],testId:'EGE-06-GRAVITY-FALLS-TRUE-FALSE-V1',total:15});
  assert.deepEqual(new Set(posts.map(p=>p.eventId)),new Set([formulaEarly,formulaNatural,game.eventIds[pk]]));
  assert.deepEqual(new Set(verified),new Set(['formula','correct']));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('True/false: teacher/pupil, remote card drag/feedback, restore and 15/15 grade with kept-best receipt checked');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
}
