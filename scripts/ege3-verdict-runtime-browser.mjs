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
const base = 'http://127.0.0.1:19038';
const routeRoot = '/testing-hosting/';
const teacherCode = 'SYNTHETIC-EGE3-VERDICT-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-ege3-verdict-' + randomUUID().slice(0, 8);
const files=[1,2].map(n=>'EGA/3/correct'+n+'.html');
const appFor=n=>n===1?'ege-task03-dragon-basic-methods-i-iv-v3':'ege-task03-dragon-basic-methods-v-viii-v3';
const roomFor=n=>'sharedInteractives/'+appFor(n)+'/currentSession';
const testIdFor=n=>n===1?'EGE-03-DRAGON-BASIC-METHODS-I-IV':'EGE-03-DRAGON-BASIC-METHODS-V-VIII';
const queueKey=appFor(1)+':pendingTestResults';
const queuedId = 'fixture-original-pending-verdict';
const queuedPayload = {action:'submitTest',eventId:queuedId,testId:testIdFor(1),programId:'EGE_MATH',scorePercent:63};
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all(files.map(async name => {
  const html = await readFile(name, 'utf8');
  assert.deepEqual([...html.matchAll(/^import .+;$/gm)].map(x => x[0]), [
    'import { createInteractiveLessonRuntime } from "../../shared/interactive/v1/interactive-lesson-runtime.js";',
    'import { clone, localDate, normalizeStudentCode } from "../../shared/interactive/v1/identity-store.js";'
  ], name);
  assert.match(html,/realtime\.createDrawing\(\{path:"state\/strokes"\}/);
  assert.doesNotMatch(html,/\b(initializeApp|runTransaction|readQueue)\b/);
  const fixture = html.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+fixtureConfig+';')
    .replace('const factsById=','window.__verdictFacts=Object.fromEntries(facts.map(q=>[q.id,{method:q.type==="method",answer:q.type==="method"?q.correctOption:q.truth}]));\nconst factsById=');
  assert.match(fixture,/__verdictFacts/);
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
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'), '--host', '127.0.0.1', '--port', '19038'], {stdio:'inherit'});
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
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19038};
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
        assert.match(callback,/^egeValidate_\w+$/);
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
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19038/')) unexpected.push('non-emulator websocket'); });
    await page.goto(origin+routeRoot+file);
    return page;
  }
  async function teacher(page,limit,restore=false) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#teacherRoleBtn').click();
    await page.locator('#teacherCodeInput').fill(teacherCode);
    await page.locator('#teacherLoginForm button').click();
    if(restore)await page.locator('#restoreTeacherBtn').click();
    else {
      await page.locator('#newTeacherBtn').click();
      await page.locator('[data-limit="'+limit+'"]').click();
    }
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function pupil(page,n) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#studentRoleBtn').click();
    await page.locator('#studentCodeInput').fill('PUPIL'+n);
    await page.locator('#studentLoginForm button').click();
    await page.locator('#sessionPanel.show').waitFor();
    // In long generated questions the existing floating toolbar can cover
    // "Next". Move it with its real drag handle, just as a participant can.
    const handle=page.locator('#boardDragHandle b');
    await handle.waitFor();
    const box=await handle.boundingBox();
    assert.ok(box);
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x,100,{steps:10});
    await page.mouse.up();
    assert.ok((await handle.boundingBox()).y<150,'toolbar actually moved out of the task footer');
  }
  async function readyPlayers(room,limit) {
    await until(async ()=>{
      const {state,members}=(await db(room))||{},players=Object.entries(state?.game?.players||{});
      return players.length===limit&&players.every(([pk,p])=>p.verified&&p.studentId&&Object.values(members||{}).some(m=>m.online&&m.userId===pk));
    },'verified existing pupil seats online');
  }
  async function start(room,host,limit) {
    await readyPlayers(room,limit);
    await host.locator('#hostStartBtn:not(:disabled)').click();
    let result;
    await until(async ()=>{
      const g=await db(room+'/state/game');
      if(g?.status!=='playing'||Number(g.index)!==0||g.playerOrder?.length!==limit||g.deck?.length!==limit*15)return false;
      result=g;return true;
    },'round and exact deck committed');
    return result;
  }
  const enabled='[data-method-index]:not(:disabled),[data-value]:not(:disabled)';
  async function answer(room,page,pk,wrong=false) {
    const g=await db(room+'/state/game');assert.equal(g.turnKey,pk);
    const task=await page.evaluate(id=>window.__verdictFacts[id],g.question?.id||g.deck[g.index]);
    assert.ok(task);
    const choice=wrong?(task.method?(Number(task.answer)+1)%3:!task.answer):task.answer;
    const attr=task.method?'data-method-index':'data-value';
    await page.locator('['+attr+'="'+choice+'"]:not(:disabled)').click();
    await until(async ()=>{
      const next=await db(room+'/state/game');
      return next?.feedback?.by===pk&&next.feedback.correct!==wrong&&next.index===g.index;
    },'answer committed and attributed to the active pupil');
    return choice;
  }
  async function advance(room,page,expectedIndex,expectedKey) {
    await page.locator('#nextBtn').click();
    await until(async ()=>{
      const g=await db(room+'/state/game');
      return g.index===expectedIndex&&g.turnKey===expectedKey&&!g.feedback;
    },'turn transitions exactly once');
  }
  async function grade(part,room,game,pk,pupilNumber,score,total,percent,mode) {
    await until(async ()=>(await db(room+'/state/game/submissions/'+pk+'/status'))==='saved','receipt status saved');
    const event=game.eventIds[pk],rows=posts.filter(p=>p.eventId===event&&!p.partial);
    assert.ok(rows.length>0,'receipt for '+part+'/'+pupilNumber);
    for(const row of rows) {
      assert.equal(row.action,'submitTest');
      assert.equal(row.testId,testIdFor(part));
      assert.equal(row.topicId,'task-03');
      assert.equal(row.taskNumber,3);
      assert.equal(row.schemaVersion,4);
      assert.equal(row.roomCode,'currentSession');
      assert.equal(row.studentCode,'PUPIL'+pupilNumber);
      assert.equal(row.studentId,'fixture-'+pupilNumber);
      assert.equal(row.programId,'EGE_MATH');
      assert.equal(row.score,score);
      assert.equal(row.maxScore,total);
      assert.equal(row.scorePercent,percent);
      assert.equal(row.answeredCount,total);
      assert.equal(row.mode,mode);
    }
  }
  async function draw(page) {
    await page.locator('[data-board-tool="pencil"]').click();
    const box=await page.locator('#sharedBoard').boundingBox();
    assert.ok(box?.width>100&&box?.height>100);
    await page.mouse.move(box.x+400,box.y+245);
    await page.mouse.down();
    await page.mouse.move(box.x+460,box.y+267,{steps:10});
    await page.mouse.up();
    await page.locator('[data-board-tool="cursor"]').click();
  }
  const queueClient=await visit(files[0],true);
  await queueClient.locator('#app h1').filter({hasText:'ВЕРДИКТ'}).waitFor();
  await until(async ()=>(await queueClient.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length,queueKey))===0,'historical outbox drains');
  assert.deepEqual(posts.filter(p=>p.eventId===queuedId),[queuedPayload]);
  assert.equal(await db(roomFor(1)),null,'standalone landing creates no room');
  await queueClient.context().close();

  const pairRoom=roomFor(1),host=await visit(files[0]), p1=await visit(files[0]), p2=await visit(files[0]);
  await pupil(p1,1);
  await p1.locator('#app h1').filter({hasText:'ЖДЁМ'}).waitFor();
  await teacher(host,2);
  await readyPlayers(pairRoom,1);
  await pupil(p2,2);
  const game=await start(pairRoom,host,2),[first,second]=game.playerOrder;
  assert.equal(game.players[first].studentId,'fixture-1');
  assert.equal(game.players[second].studentId,'fixture-2');
  await p1.locator(enabled).first().waitFor();
  assert.equal(await host.locator(enabled).count(),0);
  assert.equal(await p2.locator(enabled).count(),0);
  assert.equal(await db(pairRoom+'/meta/schemaVersion'),4);
  assert.ok(Number(await p1.locator('#timeLeft').textContent())>0);
  await answer(pairRoom,p1,first,true);
  for(const page of [host,p1,p2]) {
    await page.locator('.retry-note').waitFor();
    assert.equal(await page.locator('.feedback strong').count(),0);
  }
  assert.equal(await db(pairRoom+'/state/game/turnKey'),first);
  await p1.locator('#timer.retry').waitFor();
  await answer(pairRoom,p1,first);
  for(const page of [host,p1,p2])await page.locator('.feedback strong').waitFor();
  assert.equal(await p2.locator('#nextBtn').count(),0);
  await advance(pairRoom,p1,1,second);
  // Expire only this fixture's current question via the same timer clock
  // read by the application, not by calling the timeout handler directly.
  const beforeTimeout=await db(pairRoom+'/state');
  const moved=await fetch(base+'/'+pairRoom+'/state.json?ns='+ns,{
    method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({version:beforeTimeout.version+1,'game/deadlineAt':Date.now()-5})
  });
  assert.equal(moved.status,200);
  await until(async ()=>Boolean((await db(pairRoom+'/state/game/feedback'))?.timedOut),'active timeout enters correction');
  assert.equal(await db(pairRoom+'/state/game/turnKey'),second);
  await answer(pairRoom,p2,second);
  await advance(pairRoom,p2,2,first);

  await host.locator('#boardColor').fill('#1265b8');
  const width=host.locator('#boardWidth');await width.press('End');
  for(let i=0;i<3;i++)await width.press('ArrowLeft');
  assert.equal(await width.inputValue(),'9');
  await draw(host);
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline[stroke="#1265b8"]').waitFor();
  await until(async ()=>Object.values((await db(pairRoom+'/state/strokes'))||{}).some(s=>s.done&&s.color==='#1265b8'&&s.width===9&&s.points.length>=2),'old nested board keeps styled shared stroke');
  assert.equal(await db(pairRoom+'/strokes'),null);
  await host.reload();
  await teacher(host,2,true);
  assert.equal(await db(pairRoom+'/meta/sessionId'),game.sessionId);
  assert.deepEqual(await db(pairRoom+'/state/game/eventIds'),game.eventIds);
  await host.locator('#sharedBoard polyline[stroke="#1265b8"]').waitFor();
  await host.keyboard.press('Control+z');
  await until(async ()=>(await db(pairRoom+'/state/strokes'))===null,'teacher can undo own historical stroke after restore');
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await draw(host);
  await until(async ()=>Object.values((await db(pairRoom+'/state/strokes'))||{}).some(s=>s.done),'new stroke durable');
  const epoch=await db(pairRoom+'/state/boardEpoch');
  await host.locator('#boardClear').click();
  await until(async ()=>(await db(pairRoom+'/state/boardEpoch'))===epoch+1&&(await db(pairRoom+'/state/strokes'))===null,'teacher clear keeps board epoch contract');
  host.once('dialog',d=>d.accept());
  await host.locator('#panelFinishLesson').click();
  await grade(1,pairRoom,game,first,1,0,1,0,'two');
  await grade(1,pairRoom,game,second,2,0,1,0,'two');
  await Promise.all([host.context().close(),p1.context().close(),p2.context().close()]);
  console.log('EGE 3 I–IV: paired wrong-answer and timed corrections, stable turns, styled nested ink, restore/undo/clear and early receipts');

  const soloRoom=roomFor(2);
  assert.equal(await db(soloRoom),null,'different game room, never writes the first part');
  const soloHost=await visit(files[1]), soloPupil=await visit(files[1]);
  await teacher(soloHost,1);
  await pupil(soloPupil,1);
  const solo=await start(soloRoom,soloHost,1),pk=solo.turnKey;
  assert.equal(await db(soloRoom+'/meta/schemaVersion'),4);
  assert.ok(solo.deck.every(id=>!game.deck.includes(id)),'distinct question pools');
  for(let i=0;i<15;i++) {
    await answer(soloRoom,soloPupil,pk);
    if(i<14)await advance(soloRoom,soloPupil,i+1,pk);
    else await soloPupil.locator('#nextBtn').click();
  }
  await grade(2,soloRoom,solo,pk,1,15,15,100,'one');
  assert.notEqual(solo.eventIds[pk],game.eventIds[first]);
  assert.deepEqual(new Set(verified),new Set(['PUPIL1','PUPIL2']));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.ok(touched.has('shared/interactive/v1/drawing-transport.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('EGE 3 V–VIII: separate question pool and room, exact natural 15/15 receipt, no production requests');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
}

