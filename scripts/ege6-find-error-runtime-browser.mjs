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
const origin = 'http://127.0.0.1:8732';
const base = 'http://127.0.0.1:19034';
const routeRoot = '/testing-hosting/';
const teacherCode = 'SYNTHETIC-EGE6-FIND-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-ege6-bill-traps-' + randomUUID().slice(0, 8);
const files = [1,2].map(n=>'EGA/6/найди ошибку-'+n+'.html');
const appFor=n=>n===1?'ege06-bill-traps-first3-current-v1':'ege06-bill-traps-rest-current-v1';
const roomFor=n=>'sharedInteractives/'+appFor(n)+'/currentSession';
const testIdFor=n=>'EGE-06-LOVUSHKI-BILLA-PROTOTYPES-0'+n;
const queueKey=appFor(1)+':pending';
const topicFor=n=>n===1?'Простейшие уравнения · первые 3 прототипа':'Простейшие уравнения · остальные прототипы';
const queuedId = 'fixture-original-pending-bill-traps';
const queuedPayload = {action:'submitTest',eventId:queuedId,testId:testIdFor(1),programId:'EGE_MATH',scorePercent:63};
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all(files.map(async name => {
  const html = await readFile(name, 'utf8');
  assert.deepEqual([...html.matchAll(/^import .+;$/gm)].map(x => x[0]), [
    'import { createInteractiveLessonRuntime } from "../../shared/interactive/v1/interactive-lesson-runtime.js";',
    'import { clone, uuid, normalizeStudentCode, localDate, nowIso, getBrowserClientId } from "../../shared/interactive/v1/identity-store.js";'
  ], name);
  assert.match(html, /realtimeFacade\.createBoard\(/);
  assert.match(html, /sharedBoard\.renderToolbar\(\)/);
  assert.doesNotMatch(html, /function (boardPointerDown|startStrokeListeners|renderBoardToolbar|syncBoardSurfaceSize)\(/);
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
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'), '--host', '127.0.0.1', '--port', '19034'], {stdio:'inherit'});
let browser;
try {
  await until(async () => {
    assert.equal(emulator.exitCode,null);
    try { return await db() === null; } catch { return false; }
  }, 'start RTDB emulator');
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(file, pending=false) {
    const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1360,height:840}});
    context.setDefaultTimeout(10000);
    await context.addInitScript(({pending,queueKey,queuedPayload}) => {
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19034};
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
        assert.match(callback,/^egeStudentCallback_\w+$/);
        assert.match(code,/^PUPIL[12]$/);
        verified.push(code);
        return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'fixture-'+code.at(-1),studentName:'Тестовый ученик '+code.at(-1)}}) + ');');
      }
      if (u.origin===origin && u.pathname==='/result' && r.request().method()==='POST') {
        const payload = JSON.parse(r.request().postData());
        const duplicate = posts.some(x => x.eventId===payload.eventId);
        posts.push(payload);
        return r.fulfill({json:{ok:true,eventId:payload.eventId,duplicate,saved:true,scorePercent:payload.scorePercent}});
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
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19034/')) unexpected.push('non-emulator websocket'); });
    await page.goto(origin+routeRoot+file);
    return page;
  }
  async function hostRoom(page,limit,restore=false) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#teacherRole').click();
    await page.locator('#teacherCode').fill(teacherCode);
    await page.locator('#teacherForm button').click();
    if(restore) {
      await page.locator('#restoreSession').click();
    } else {
      await page.locator('#newSession').click();
      await page.locator('[data-limit="'+limit+'"]').click();
    }
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function loginPupil(page,n) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#studentRole').click();
    await page.locator('#studentCode').fill('PUPIL'+n);
    await page.locator('#studentLoginBtn').click();
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function gameStart(room, host, limit) {
    await until(async ()=>{
      const {state,members}=await db(room),g=state.game;
      return g.playerOrder?.length===limit&&g.playerOrder.every(pk=>{
        const player=g.players[pk];
        return player.verifiedStudentId&&Object.values(members||{}).some(m=>m.online&&m.playerKey===pk);
      });
    },'verified existing pupil seats online');
    await host.locator('#startLessonBtn').click();
    let ready;
    await until(async ()=>{
      const g=await db(room+'/state/game'), order=g?.playerOrder;
      if(g?.status!=='playing'||order?.length!==limit||g.turnKey!==order[0]||
         !order.every(pk=>g.questions?.[pk]?.length===15))return false;
      ready=g;
      return true;
    }, 'verified committed game and question sets');
    return ready;
  }
  async function choose(room,page,pk,wrong=false) {
    const g=await db(room+'/state/game');
    assert.equal(g.turnKey,pk);
    const index=g.progress[pk].completed,q=g.questions[pk][index];
    const choice=wrong?(q.bad+1)%q.steps.length:q.bad;
    await page.locator('#chain [data-n="'+(choice+1)+'"]:not(:disabled)').click();
    await until(async ()=>{
      const next=await db(room+'/state/game');
      return next?.feedback?.by===pk&&next.feedback.index===index&&next.feedback.correct!==wrong;
    },'committed answer feedback');
    return {index,choice};
  }
  function grade(part, eventId, expected) {
    // Teacher and pupil may retry the same logical receipt. Its identity,
    // score and part-specific test ID must match on every received attempt.
    const rows=posts.filter(p=>p.eventId===eventId);
    assert.ok(rows.length>0, 'Result received for part '+part);
    for(const row of rows) {
      assert.equal(row.action,'submitTest');
      assert.equal(row.testId,testIdFor(part));
      assert.equal(row.topicId,'task-06');
      assert.equal(row.topicName,topicFor(part));
      assert.equal(row.taskNumber,6);
      assert.equal(row.schemaVersion,1);
      assert.equal(row.studentCode,'PUPIL'+expected.student);
      assert.equal(row.studentId,'fixture-'+expected.student);
      assert.equal(row.programId,'EGE_MATH');
      assert.equal(row.correctCount,expected.score);
      assert.equal(row.totalCount,expected.total);
      assert.equal(row.scorePercent,expected.percent);
      assert.equal(typeof row.durationSeconds,'number');
      assert.equal(typeof row.startedAt,'string');
      assert.equal(typeof row.finishedAt,'string');
      assert.equal(typeof row.serverSubmittedAt,'string');
    }
  }

  const queueClient=await visit(files[0],true);
  await queueClient.locator('#lessonJoinBtn').waitFor();
  await queueClient.evaluate(()=>window.dispatchEvent(new Event('online')));
  await until(async ()=>(await queueClient.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length,queueKey))===0,'historical outbox drains');
  assert.deepEqual(posts.filter(p=>p.eventId===queuedId),[queuedPayload]);
  assert.equal(await db(roomFor(1)),null,'no room created by loading the page');
  await queueClient.context().close();

  const gameRoom=roomFor(1);
  const host=await visit(files[0]), p1=await visit(files[0]), p2=await visit(files[0]);
  await loginPupil(p1,1);
  await p1.locator('#caseTag').filter({hasText:'ОЖИДАЕМ УЧИТЕЛЯ'}).waitFor();
  await hostRoom(host,2);
  await until(async ()=>(Object.values((await db(gameRoom+'/state/game/players')) || {}).some(p=>p.studentId==='PUPIL1')),'waiting first pupil joins');
  await loginPupil(p2,2);
  const game=await gameStart(gameRoom,host,2), [first,second]=game.playerOrder;
  assert.equal(game.players[first].verifiedStudentId,'fixture-1');
  assert.equal(game.players[second].verifiedStudentId,'fixture-2');
  await p1.locator('#chain button:not(:disabled)').first().waitFor();
  assert.equal(await host.locator('#chain button:not(:disabled)').count(),0);
  assert.equal(await p2.locator('#chain button:not(:disabled)').count(),0);
  assert.equal(await db(gameRoom+'/meta/schemaVersion'),2);

  assert.equal(await host.locator('#clearBoard').count(),1);
  assert.equal(await p1.locator('#clearBoard').count(),0);
  await host.locator('#collapseBoard').click();
  assert.equal(await host.locator('#boardColor').isVisible(),false);
  await host.locator('#collapseBoard').click();
  await host.locator('#boardColor').fill('#1265b8');
  const width=host.locator('#boardWidth');
  await width.focus();
  await width.press('End');
  for(let i=0;i<5;i++)await width.press('ArrowLeft');
  assert.equal(await width.inputValue(),'11');
  assert.equal(await host.locator('#boardWidthValue').textContent(),'11');
  await host.locator('[data-tool="pen"]').click();
  async function draw(page) {
    await page.mouse.move(405,361);
    await page.mouse.down();
    await page.mouse.move(492,394,{steps:10});
    await page.mouse.up();
  }
  await draw(host);
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline[stroke="#1265b8"][stroke-width="11"]').waitFor();
  await until(async ()=>Object.values((await db(gameRoom+'/strokes'))||{}).some(s=>s.done&&s.anchorId==='content-v2'&&s.color==='#1265b8'&&s.width===11&&s.points.length>=2),'shared board finalizes the original rooted stroke with selected style');
  await host.locator('[data-tool="cursor"]').click();

  const wrong=await choose(gameRoom,p1,first,true);
  await p1.locator('#observerCopy').filter({hasText:'Ищи первую ошибку дальше'}).waitFor();
  for(const page of [host,p1,p2]) {
    const wrongChoice=page.locator('#chain [data-n="'+(wrong.choice+1)+'"].used-wrong:disabled');
    await wrongChoice.waitFor();
    assert.equal(await page.locator('#explain').isVisible(),false);
  }
  assert.equal(await db(gameRoom+'/state/game/turnKey'),first);
  await choose(gameRoom,p1,first);
  for(const page of [host,p1,p2])await page.locator('#explain:not(.hidden) .rule').waitFor();
  assert.equal(await p2.locator('#nextBtn').isDisabled(),true);
  await p1.locator('#nextBtn:not(:disabled)').click();
  await until(async ()=>(await db(gameRoom+'/state/game/turnKey'))===second,'second pupil turn');
  await choose(gameRoom,p2,second);
  await p2.locator('#nextBtn:not(:disabled)').click();
  await until(async ()=>(await db(gameRoom+'/state/game/turnKey'))===first,'first pupil turn restored');

  await host.reload();
  await hostRoom(host,2,true);
  assert.equal(await db(gameRoom+'/meta/sessionId'),game.sessionId);
  assert.deepEqual(await db(gameRoom+'/state/game/eventIds'),game.eventIds);
  await host.locator('#sharedBoard polyline[stroke="#1265b8"][stroke-width="11"]').waitFor();
  await p2.locator('[data-tool="eraser"]').click();
  const point=await p2.locator('#sharedBoard polyline').evaluate(el=>{
    const p=el.points.getItem(Math.floor(el.points.numberOfItems/2));
    return new DOMPoint(p.x,p.y).matrixTransform(el.getScreenCTM()).toJSON();
  });
  await p2.mouse.click(point.x,point.y);
  await until(async ()=>(await db(gameRoom+'/strokes'))===null,'whole-stroke erase');
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await p2.locator('[data-tool="cursor"]').click();
  await host.locator('[data-tool="pen"]').click();
  await draw(host);
  await until(async ()=>Object.values((await db(gameRoom+'/strokes'))||{}).some(s=>s.done),'another stroke finalized');
  await host.locator('#clearBoard').click();
  await until(async ()=>(await db(gameRoom+'/state/boardEpoch'))===1&&(await db(gameRoom+'/strokes'))===null,'teacher clears and advances board epoch');
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await host.locator('[data-tool="cursor"]').click();
  host.once('dialog',d=>d.accept());
  await host.locator('#finishLessonBtn').click();
  await until(async ()=>{
    const subs=await db(gameRoom+'/state/game/submissions');
    return [first,second].every(k=>subs?.[k]?.status==='saved');
  },'both part 1 grades saved');
  grade(1,game.eventIds[first],{student:1,early:true,score:0,total:1,percent:0,limit:2});
  grade(1,game.eventIds[second],{student:2,early:true,score:1,total:1,percent:100,limit:2});
  await Promise.all([host.context().close(),p1.context().close(),p2.context().close()]);
  console.log('Find the error part 1: paired reveal/turns, selected color and width preserved locally and on two peers, erase/clear, restore and early results');

  const otherRoom=roomFor(2);
  assert.equal(await db(otherRoom),null,'part 2 is not part 1 room');
  const soloHost=await visit(files[1]), soloPupil=await visit(files[1]);
  await hostRoom(soloHost,1);
  await loginPupil(soloPupil,1);
  const solo=await gameStart(otherRoom,soloHost,1),pk=solo.turnKey;
  assert.equal(await db(otherRoom+'/meta/schemaVersion'),2);
  for(let i=0;i<15;i++) {
    await choose(otherRoom,soloPupil,pk);
    await soloPupil.locator('#nextBtn:not(.hidden):not(:disabled)').click();
    await until(async ()=>(await db(otherRoom+'/state/game/progress/'+pk+'/completed'))===i+1,'natural case '+(i+1));
  }
  await until(async ()=>(await db(otherRoom+'/state/game/submissions/'+pk+'/status'))==='saved','natural result saved in distinct room');
  grade(2,solo.eventIds[pk],{student:1,early:false,score:15,total:15,percent:100,limit:1});
  assert.notEqual(solo.eventIds[pk],game.eventIds[first]);
  assert.notDeepEqual(solo.questions[pk].map(q=>q.title).sort(),game.questions[first].map(q=>q.title).sort());
  assert.equal(await db(gameRoom+'/state/game/status'),'finished');
  assert.deepEqual(new Set(verified),new Set(['PUPIL1','PUPIL2']));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('Find the error part 2: separate question bank and room, natural 15/15 and exact part-specific receipt; historical nested outbox replay checked');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
}

