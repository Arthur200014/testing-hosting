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
const base = 'http://127.0.0.1:19032';
const routeRoot = '/testing-hosting/';
const teacherCode = 'SYNTHETIC-EGE6-BESTIARY-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-ege6-bestiary-' + randomUUID().slice(0, 8);
const files = [1,2].map(n=>'EGA/6/что не так-'+n+'.html');
const roomFor = n=>'sharedInteractives/ege06-bestiary-errors-part'+n+'-v1/currentSession';
const testIdFor = n=>'EGE-06-BESTIARIY-OSHIBOK-0'+n;
const queueKey = 'ege06-bestiary-errors-part1-v1:pendingTestResults';
const queuedId = 'fixture-original-pending-bestiary';
const queuedPayload = {action:'submitTest',eventId:queuedId,testId:testIdFor(1),programId:'EGE_MATH',scorePercent:63};
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all(files.map(async name => {
  const html = await readFile(name, 'utf8');
  assert.deepEqual([...html.matchAll(/^import .+;$/gm)].map(x => x[0]), [
    'import { createInteractiveLessonRuntime } from "../../shared/interactive/v1/interactive-lesson-runtime.js";',
    'import { clone, uuid, normalizeStudentCode, sameStudent, localDate, nowIso, getBrowserClientId } from "../../shared/interactive/v1/identity-store.js";'
  ], name);
  assert.match(html, /realtime\.createBoard\(/);
  const fixture = html.replace(/const firebaseConfig=\{[^;]*\};/, 'const firebaseConfig=' + fixtureConfig + ';');
  assert.notEqual(fixture, html);
  assert.ok(!fixture.includes('.firebasedatabase.app'));
  return [name, fixture];
})));
const api = (await readFile('shared/interactive/v1/platform-api.js', 'utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '" + hash + "'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/result'");
assert.ok(api.includes(hash) && api.includes(origin + '/result'));
const posts = [], errors = [], verified = [], touched = new Set(), unexpected = [], heldReceipts = new Map();
// Hold the actual SDK transaction after the UI captures intent, but before
// asking the real emulator to commit. Do not mock a transaction's return value.
const firebaseTransport = (await readFile('shared/interactive/v1/firebase-transport.js','utf8')).replace(
  'transaction: (path, change, options) => runTransaction(at(path), change, options),',
  `transaction: async (path, change, options) => {
    const gate = window.__bestiaryTransactionGate;
    if(path!=='state/game'||!gate||gate.entered)return runTransaction(at(path),change,options);
    gate.entered=true;
    await new Promise(resolve=>{gate.release=resolve;});
    try {
      const result=await runTransaction(at(path),change,options);
      gate.committed=result.committed;
      return result;
    } finally { gate.done=true; }
  },`);
assert.ok(firebaseTransport.includes('__bestiaryTransactionGate'));
// Observe completion of the existing outbox acknowledgement (not just HTTP).
const observedOutbox = (await readFile('shared/interactive/v1/result-outbox.js','utf8')).replace(
  'await onSaved?.(item);',
  `await onSaved?.(item);
  (window.__bestiaryOutboxAcks||=[]).push(item.payload.eventId);`);
assert.ok(observedOutbox.includes('__bestiaryOutboxAcks'));
const db = async (path = '') => {
  const request = await fetch(base + '/' + path + '.json?ns=' + ns, {signal:AbortSignal.timeout(3000)});
  assert.equal(request.status,200);
  return request.json();
};
async function dbWrite(path,value) {
  const request=await fetch(base+'/'+path+'.json?ns='+ns,{
    method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),signal:AbortSignal.timeout(3000)
  });
  assert.equal(request.status,200);
  return request.json();
}
async function until(query, label) {
  for (let i=0; i<100; i++) {
    if (await query()) return;
    await sleep(100);
  }
  throw Error('Timed out: ' + label);
}
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'), '--host', '127.0.0.1', '--port', '19032'], {stdio:'inherit'});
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
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19032};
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
        if(name==='shared/interactive/v1/firebase-transport.js')return js(firebaseTransport);
        if(name==='shared/interactive/v1/result-outbox.js')return js(observedOutbox);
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
        const held=heldReceipts.get(payload.eventId);
        if(held)await held.promise;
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
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19032/')) unexpected.push('non-emulator websocket'); });
    await page.goto(origin+routeRoot+file);
    return page;
  }
  async function hostRoom(page,limit,restore=false) {
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#teacherRole').click();
    await page.locator('#teacherCode').fill(teacherCode);
    await page.locator('#teacherForm button').click();
    await page.locator(restore?'#continueSession':'[data-limit="'+limit+'"]').click();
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
    await until(async ()=>(await db(room+'/state/game/playerOrder'))?.length===limit,'lobby seats held');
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
    const choice=wrong?q.options.find(n=>n!==q.monsterIndex):q.monsterIndex;
    await page.locator('#choices [data-i="'+choice+'"]:not(:disabled)').click();
    await until(async ()=>{
      const next=await db(room+'/state/game');
      return next?.feedback?.by===pk&&next.feedback.index===index&&next.feedback.correct!==wrong;
    },'committed answer feedback');
    return {index,choice};
  }
  function grade(part, eventId, expected) {
    // Exit replay can send the same logical event. The receiver must still get
    // the historical event ID, marks, room code and part-specific test ID.
    const rows=posts.filter(p=>p.eventId===eventId&&p.endedEarly===expected.early);
    assert.ok(rows.length>0, 'Result received for part '+part);
    for(const row of rows) {
      assert.equal(row.action,'submitTest');
      assert.equal(row.testId,testIdFor(part));
      assert.equal(row.topicId,'task-06');
      assert.equal(row.topicName,'Вычисления и преобразования · Бестиарий '+part);
      assert.equal(row.taskNumber,6);
      assert.equal(row.schemaVersion,1);
      assert.equal(row.roomCode,'currentSession');
      assert.equal(row.studentCode,'PUPIL'+expected.student);
      assert.equal(row.studentId,'fixture-'+expected.student);
      assert.equal(row.programId,'EGE_MATH');
      assert.equal(row.correctCount,expected.score);
      assert.equal(row.totalCount,expected.total);
      assert.equal(row.scorePercent,expected.percent);
      assert.equal(row.answerCount,expected.total);
      assert.equal(row.studentLimit,expected.limit);
      assert.equal(row.mode,expected.limit===2?'2_students':'1_student');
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
  await until(async ()=>(Object.values((await db(gameRoom+'/state/game/players')) || {}).some(p=>p.studentId==='fixture-1')),'waiting first pupil joins');
  await loginPupil(p2,2);
  const game=await gameStart(gameRoom,host,2), [first,second]=game.playerOrder;
  assert.equal(game.players[first].studentId,'fixture-1');
  assert.equal(game.players[second].studentId,'fixture-2');
  await p1.locator('#choices button:not(:disabled)').first().waitFor();
  assert.equal(await host.locator('#choices button:not(:disabled)').count(),0);
  assert.equal(await p2.locator('#choices button:not(:disabled)').count(),0);
  assert.equal(await db(gameRoom+'/meta/schemaVersion'),1);

  await host.locator('[data-tool="pen"]').click();
  await host.mouse.move(655,260);
  await host.mouse.down();
  await host.mouse.move(740,300,{steps:10});
  await host.mouse.up();
  for(const page of [p1,p2])await page.locator('#sharedBoard polyline').first().waitFor();
  await until(async ()=>Object.values((await db(gameRoom+'/strokes'))||{}).some(s=>s.done&&s.points.length>=2),'shared board finalizes a stroke on the original root path');
  await host.locator('[data-tool="cursor"]').click();

  const wrong=await choose(gameRoom,p1,first,true);
  await p1.locator('#observerCopy').filter({hasText:'Правильный не раскрыт'}).waitFor();
  for(const page of [host,p1,p2]) {
    const wrongChoice=page.locator('#choices [data-i="'+wrong.choice+'"].used-wrong:disabled');
    await wrongChoice.waitFor();
    assert.equal(await page.locator('#revealCard').isVisible(),false);
  }
  assert.equal(await db(gameRoom+'/state/game/turnKey'),first);
  await choose(gameRoom,p1,first);
  for(const page of [host,p1,p2])await page.locator('#revealCard:not(.hidden) .fixed').waitFor();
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
  host.once('dialog',d=>d.accept());
  await host.locator('#finishLessonBtn').click();
  await until(async ()=>{
    const subs=await db(gameRoom+'/state/game/submissions');
    return [first,second].every(k=>subs?.[k]?.status==='saved');
  },'both part 1 grades saved');
  grade(1,game.eventIds[first],{student:1,early:true,score:0,total:1,percent:0,limit:2});
  grade(1,game.eventIds[second],{student:2,early:true,score:1,total:1,percent:100,limit:2});
  await Promise.all([host.context().close(),p2.context().close()]);
  const oldPayload=posts.find(p=>p.eventId===game.eventIds[first]&&p.endedEarly);
  const replacement=await db(gameRoom);
  replacement.meta.sessionId=replacement.state.game.sessionId='fixture-bestiary-new-finished-room';
  const replacementEvent='fixture-bestiary-new-finished-event';
  replacement.state.game.eventIds[first]=replacementEvent;
  replacement.state.game.submissions[first]={status:'pending'};
  let releaseReceipt;
  const replacementReceipt=new Promise(resolve=>{releaseReceipt=resolve;});
  heldReceipts.set(replacementEvent,{promise:replacementReceipt,release:releaseReceipt});
  await dbWrite(gameRoom,replacement);
  await until(async ()=>posts.some(p=>p.eventId===replacementEvent),'replacement result awaiting its own receipt');
  const beforeReplay=posts.length;
  await p1.evaluate(({key,payload,pk})=>{
    localStorage.setItem(key,JSON.stringify([{payload,playerKey:pk}]));
    window.dispatchEvent(new Event('online'));
  },{key:queueKey,payload:oldPayload,pk:first});
  await p1.waitForFunction(eventId=>window.__bestiaryOutboxAcks?.includes(eventId),oldPayload.eventId);
  assert.deepEqual(posts.slice(beforeReplay).filter(p=>p.eventId===oldPayload.eventId),[oldPayload]);
  assert.equal(await db(gameRoom+'/state/game/submissions/'+first+'/status'),'sending','old receipt cannot save a replacement event for the same pupil');
  releaseReceipt();
  heldReceipts.delete(replacementEvent);
  await until(async ()=>(await db(gameRoom+'/state/game/submissions/'+first+'/status'))==='saved','replacement is saved by its own receipt');
  await p1.context().close();
  console.log('Bestiary part 1: preserved wrong-choice notice and concealed answer, reveal/turns, root ink, restore and early paired scores');

  const otherRoom=roomFor(2);
  assert.equal(await db(otherRoom),null,'part 2 is not part 1 room');
  const soloHost=await visit(files[1]), soloPupil=await visit(files[1]);
  await hostRoom(soloHost,1);
  await loginPupil(soloPupil,1);
  const solo=await gameStart(otherRoom,soloHost,1),pk=solo.turnKey;
  assert.equal(await db(otherRoom+'/meta/schemaVersion'),1);
  for(let i=0;i<15;i++) {
    await choose(otherRoom,soloPupil,pk);
    await soloPupil.locator('#nextBtn:not(.hidden):not(:disabled)').click();
    await until(async ()=>(await db(otherRoom+'/state/game/progress/'+pk+'/completed'))===i+1,'natural case '+(i+1));
  }
  await until(async ()=>(await db(otherRoom+'/state/game/submissions/'+pk+'/status'))==='saved','natural result saved in distinct room');
  grade(2,solo.eventIds[pk],{student:1,early:false,score:15,total:15,percent:100,limit:1});
  assert.notEqual(solo.eventIds[pk],game.eventIds[first]);

  // Both sources use a fixed room path. The prepared game keeps the same
  // pupil and a resolved final question, so only the stale-intent guard can
  // prevent an advance/finish queued by a previous game from ending it.
  function fixturePlaying(seed,label,completed=14) {
    const value=structuredClone(seed);
    value.meta.sessionId=value.state.game.sessionId='fixture-bestiary-'+label;
    value.state.game.eventIds[pk]='fixture-bestiary-event-'+label;
    value.state.game.progress[pk]={...value.state.game.progress[pk],completed,firstTryCorrect:completed,resolved:true,turnStartedAt:Date.now()};
    value.state.game.status='playing';
    value.state.game.turnKey=pk;
    value.state.game.startedAt=Date.now();
    value.state.game.finishedAt=0;
    value.state.game.feedback=null;
    value.state.game.submissions={[pk]:{status:'pending'}};
    return value;
  }
  async function staleCommit(page,button,mutate,label,teacher=false) {
    if(teacher)page.once('dialog',d=>d.accept());
    await page.evaluate(()=>{window.__bestiaryTransactionGate={};});
    await page.locator(button).click();
    await page.waitForFunction(()=>window.__bestiaryTransactionGate.entered);
    await mutate();
    const expected=await db(otherRoom+'/state/game');
    await page.evaluate(()=>window.__bestiaryTransactionGate.release());
    await page.waitForFunction(()=>window.__bestiaryTransactionGate.done);
    assert.equal(await page.evaluate(()=>window.__bestiaryTransactionGate.committed),false,label);
    assert.deepEqual(await db(otherRoom+'/state/game'),expected,label);
  }
  const seed=await db(otherRoom);
  const nextButton='#nextBtn:not(.hidden):not(:disabled)';
  const teacherFinishButton='#finishLessonBtn';
  await dbWrite(otherRoom,fixturePlaying(seed,'old-natural'));
  await soloPupil.locator(nextButton).filter({hasText:'Завершить'}).waitFor();
  const nextRoom=fixturePlaying(seed,'replacement');
  await staleCommit(soloPupil,nextButton,()=>dbWrite(otherRoom,nextRoom),'stale natural finish should abort');
  const newer=fixturePlaying(seed,'replacement-for-teacher');
  await staleCommit(soloHost,teacherFinishButton,()=>dbWrite(otherRoom,newer),'stale teacher finish should abort',true);

  const intermediate=fixturePlaying(seed,'same-session-case',13);
  await dbWrite(otherRoom,intermediate);
  await soloPupil.locator(nextButton).filter({hasText:'Следующее существо'}).waitFor();
  const laterCase=structuredClone(intermediate);
  laterCase.state.game.progress[pk].completed=14;
  await staleCommit(soloPupil,nextButton,()=>dbWrite(otherRoom,laterCase),'stale advance should abort if case changed in same game');

  await soloPupil.locator(nextButton).filter({hasText:'Завершить'}).waitFor();
  await staleCommit(soloPupil,nextButton,()=>dbWrite(otherRoom,null),'stale advance should not recreate a removed session');
  assert.equal(await db(otherRoom+'/state/game'),null);
  console.log('Bestiary: old event receipt preserved without updating new result; stale teacher/natural finish, case and deleted room protected');
  assert.equal(await db(gameRoom+'/state/game/status'),'finished');
  assert.deepEqual(new Set(verified),new Set(['PUPIL1','PUPIL2']));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('Bestiary part 2: separate room, natural 15/15 and exact part-specific receipt; old outbox replay checked');
} finally {
  for(const entry of heldReceipts.values())entry.release();
  await browser?.close();
  emulator.kill('SIGTERM');
}
