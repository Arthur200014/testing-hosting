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
const origin = 'http://127.0.0.1:8730';
const base = 'http://127.0.0.1:19030';
const routeRoot = '/testing-hosting/';
const teacherCode = 'SYNTHETIC-EGE6-MIX-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-ege6-mix-' + randomUUID().slice(0, 8);
const mixFile = 'EGA/6/mix.html';
const room = 'sharedInteractives/ege06-karta-dnevnika-mix-shared-v51-snake/currentSession';
const testId = 'EGE-06-KARTA-DNEVNIKA-PROTOTYPES-MIX-15';
const queueKey = 'ege06-karta-dnevnika-mix-shared-v51-snake:pendingTestResults';
const queuedId = 'fixture-original-pending-mix';
const queuedPayload = {action:'submitTest',eventId:queuedId,testId,programId:'EGE_MATH',scorePercent:63};
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all([mixFile].map(async name => {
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
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'), '--host', '127.0.0.1', '--port', '19030'], {stdio:'inherit'});
let browser;
try {
  await until(async () => {
    assert.equal(emulator.exitCode,null);
    try { return await db() === null; } catch { return false; }
  }, 'start RTDB emulator');
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(file=mixFile, pending=false) {
    const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1360,height:840}});
    context.setDefaultTimeout(10000);
    await context.addInitScript(({pending,queueKey,queuedPayload}) => {
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19030};
      if(pending)localStorage.setItem(queueKey,JSON.stringify([{payload:queuedPayload,playerKey:'fixture-previous-player'}]));
    },{pending,queueKey,queuedPayload});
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
        assert.match(callback,/^validate_\w+$/);
        assert.match(code,/^PUPIL[12]$/);
        verified.push(code);
        return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'fixture-'+code.at(-1),studentName:'Тестовый ученик '+code.at(-1)}}) + ');');
      }
      if (u.origin===origin && u.pathname==='/result' && r.request().method()==='POST') {
        const payload = JSON.parse(r.request().postData());
        const duplicate = posts.some(x => x.eventId===payload.eventId);
        posts.push(payload);
        const best = payload.finishReason==='early' && payload.studentCode==='PUPIL1';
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
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19030/')) unexpected.push('non-emulator websocket'); });
    await page.goto(origin+routeRoot+file);
    return page;
  }
  async function loginHost(page,limit,restore=false) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#roleTeacher').click();
    await page.locator('#teacherCode').fill(teacherCode);
    await page.locator('#lessonModalActions').getByRole('button',{name:'Продолжить'}).click();
    if(restore) {
      await page.locator('#restoreGame').click();
    } else {
      await page.locator('#newGame').click();
      await page.locator('[data-limit="'+limit+'"]').click();
    }
    await page.locator('#lessonPanel:not(.hidden)').waitFor();
  }
  async function joinPlayer(page,number) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#roleStudent').click();
    await page.locator('#studentCode').fill('PUPIL'+number);
    await page.locator('#lessonModalActions').getByRole('button',{name:'Подключиться'}).click();
  }
  async function waitForStartedGame(limit, pages) {
    let ready;
    await until(async ()=>{
      const game = await db(room+'/state/game');
      const order = game?.playerOrder;
      if(game?.status!=='playing'||!Array.isArray(order)||order.length!==limit||
          game.turnKey!==order[0]||!order.every(key=>game.players?.[key]&&game.runs?.[key]?.optionMaps?.length===15))return false;
      ready=game;
      return true;
    }, 'committed game with all players and assigned runs');
    // The D-pad initially contains enabled placeholder buttons under the lobby.
    // Wait for each room to render its live view before asserting role controls.
    await Promise.all(pages.map(page=>page.locator('#startScr.hidden').waitFor({state:'attached'})));
    return ready;
  }
  async function move(page,pk,wrong=false) {
    const game=await db(room+'/state/game'), run=game.runs[pk], step=run.step;
    assert.equal(game.turnKey,pk);
    assert.ok(run.optionMaps[step]);
    const q=run.optionMaps[step], dir=wrong?Object.keys(q.values).find(d=>d!==q.correctDir):q.correctDir;
    await page.locator('#dpad [data-dir="'+dir+'"]:not(:disabled)').click();
    await until(async ()=>{
      const after=await db(room+'/state/game');
      if(wrong)return after.feedback?.kind==='wrong'&&after.feedback?.playerKey===pk&&after.runs[pk].step===step;
      return after.runs[pk].step===step+1;
    },wrong?'wrong answer leaves the step in place':'board step committed');
  }
  function assertResult(eventId,expected) {
    const rows=posts.filter(p=>p.eventId===eventId&&p.finishReason===expected.reason);
    assert.ok(rows.length>0,'Expected grade acknowledgement for '+expected.reason);
    for(const row of rows) {
      assert.equal(row.action,'submitTest');
      assert.equal(row.testId,testId);
      assert.equal(row.topicId,'task-06');
      assert.equal(row.taskNumber,6);
      assert.equal(row.schemaVersion,6);
      assert.equal(row.eventId,eventId);
      assert.equal(row.studentCode,'PUPIL'+expected.student);
      assert.equal(row.studentId,'fixture-'+expected.student);
      assert.equal(row.programId,'EGE_MATH');
      assert.equal(row.correctCount,expected.score);
      assert.equal(row.score,expected.score);
      assert.equal(row.totalCount,expected.total);
      assert.equal(row.maxScore,expected.total);
      assert.equal(row.scorePercent,expected.percent);
      assert.equal(row.percent,expected.percent);
      assert.equal(row.attemptsCount,expected.total);
      assert.equal(row.studentMode,expected.mode);
      assert.ok(!Object.hasOwn(row,'playerKey'));
    }
  }

  const queueClient=await visit(mixFile,true);
  await queueClient.locator('#lessonJoinBtn').waitFor();
  await until(async ()=>(await queueClient.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length,queueKey))===0,'historical nested outbox drains');
  assert.deepEqual(posts.filter(p=>p.eventId===queuedId),[queuedPayload]);
  assert.equal(await db(room),null,'opening alone does not create a room');
  await queueClient.context().close();

  const host=await visit(), p1=await visit(), p2=await visit();
  await joinPlayer(p1,1);
  await p1.locator('#startModal').filter({hasText:'Ждём учителя'}).waitFor();
  await loginHost(host,2);
  await p1.locator('#lessonPanel:not(.hidden)').waitFor();
  await joinPlayer(p2,2);
  await p2.locator('#lessonPanel:not(.hidden)').waitFor();
  await until(async ()=>(Object.values((await db(room+'/state/game/players')) || {}).filter(p=>p.verified).length)===2,'pair identity confirmation');
  assert.equal((await db(room+'/meta')).schemaVersion,6);
  await host.locator('#startGameBtn:not(:disabled)').click();
  const active = await waitForStartedGame(2,[host,p1,p2]);
  await p1.locator('#dpad button:not(:disabled)').first().waitFor();
  const first=active.playerOrder[0], second=active.playerOrder[1];
  assert.equal(active.players[first].studentCode,'PUPIL1');
  assert.equal(active.players[second].studentCode,'PUPIL2');
  assert.equal(await host.locator('#dpad button:not(:disabled)').count(),0);
  assert.equal(await p2.locator('#dpad button:not(:disabled)').count(),0);

  for(const page of [host,p1,p2])await page.evaluate(()=>{
    let paints=0;
    const obs=new MutationObserver(records=>{paints+=records.length});
    obs.observe(document.querySelector('#qTxt'),{childList:true});
    window.mixInkObserver={read:()=>paints,stop:()=>obs.disconnect()};
  });
  await host.locator('[data-tool="pen"]').click();
  await host.mouse.move(655,260);
  await host.mouse.down();
  await host.mouse.move(740,300,{steps:10});
  await host.mouse.up();
  for(const page of [p1,p2])await page.locator('#sharedBoardLayer path[data-stroke]').first().waitFor();
  await until(async ()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>=2),'mixed game ink finalizes on original path');
  for(const page of [host,p1,p2]) {
    assert.equal(await page.evaluate(()=>window.mixInkObserver.read()),0,'ink-only mutations never repaint the question');
    await page.evaluate(()=>window.mixInkObserver.stop());
  }
  await host.locator('[data-tool="cursor"]').click();

  await move(p1,first,true);
  await move(p1,first);
  await p2.locator('#dpad button:not(:disabled)').first().waitFor();
  assert.equal(await p1.locator('#dpad button:not(:disabled)').count(),0);
  await move(p2,second);
  await p1.locator('#dpad button:not(:disabled)').first().waitFor();
  const snapshot=await db(room+'/state/game');
  await host.reload();
  await loginHost(host,2,true);
  await host.locator('#startScr.hidden').waitFor({state:'attached'});
  assert.equal(await db(room+'/meta/sessionId'),snapshot.sessionId);
  assert.deepEqual(await db(room+'/state/game/eventIds'),snapshot.eventIds);
  host.once('dialog',d=>d.accept());
  await host.locator('#endGameBtn').click();
  await until(async ()=>{
    const subs=await db(room+'/state/game/submissions');
    return [first,second].every(k=>subs?.[k]?.status==='saved');
  },'both early results saved');
  assertResult(active.eventIds[first],{reason:'early',student:1,mode:2,score:0,total:1,percent:0});
  assertResult(active.eventIds[second],{reason:'early',student:2,mode:2,score:1,total:1,percent:100});
  await Promise.all([host.context().close(),p1.context().close(),p2.context().close()]);
  console.log('Mixed game pair: wait, roles, one board layer, no question repaint on ink, wrong answer, alternating turns, restore and early results checked');

  const soloHost=await visit(), soloPupil=await visit();
  await loginHost(soloHost,1);
  await joinPlayer(soloPupil,1);
  await until(async ()=>(Object.values((await db(room+'/state/game/players')) || {}).some(p=>p.verified)),'solo game identity verification');
  await soloHost.locator('#startGameBtn:not(:disabled)').click();
  const soloGame=await waitForStartedGame(1,[soloHost,soloPupil]), key=soloGame.turnKey;
  await soloPupil.locator('#dpad button:not(:disabled)').first().waitFor();
  assert.equal(soloGame.runs[key].optionMaps.length,15);
  for(let i=0;i<15;i++)await move(soloPupil,key);
  await until(async ()=>(await db(room+'/state/game/submissions/'+key+'/status'))==='saved','natural result saved');
  assertResult(soloGame.eventIds[key],{reason:'finish',student:1,mode:1,score:15,total:15,percent:100});
  assert.notEqual(soloGame.eventIds[key],active.eventIds[first]);
  assert.deepEqual(new Set(verified),new Set(['PUPIL1','PUPIL2']));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('Mixed game solo and old nested outbox: natural 15/15, exact historical result identifiers and receipt checked');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
}
