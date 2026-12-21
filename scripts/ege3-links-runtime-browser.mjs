// Real browser entrypoints with a disposable RTDB emulator and an in-browser
// GAS receipt fixture. Neither production identity nor gradebook is contacted.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const deps = process.argv[2];
const origin = 'http://127.0.0.1:8732';
const base = 'http://127.0.0.1:19040';
const routeRoot = '/testing-hosting/';
const teacherCode = 'SYNTHETIC-EGE3-LINKS-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const ns = 'demo-ege3-links-' + randomUUID().slice(0, 8);
const file='EGA/3/for.html',files=[file];
const app='ege-task03-dragon-links-5-rounds-each-v2';
const room='sharedInteractives/'+app+'/currentSession';
const testId='EGE-03-DRAGON-LINKS-5X4';
const queueKey=app+':pendingTestResults';
const queuedId = 'fixture-original-pending-links';
const queuedPayload = {action:'submitTest',eventId:queuedId,testId,programId:'EGE_MATH',scorePercent:63};
const fixtureConfig = JSON.stringify({ projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com' });
const docs = Object.fromEntries(await Promise.all(files.map(async name => {
  const html = await readFile(name, 'utf8');
  assert.match(html,/location\.protocol==="file:"/);
  assert.match(html,/import\(sharedRoot\+"interactive-lesson-runtime\.js"\)/);
  assert.match(html,/realtime\.createDrawing\(\{path:"state\/strokes"\}/);
  assert.doesNotMatch(html,/\b(initializeApp|runTransaction|readQueue)\b/);
  const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+fixtureConfig+';');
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
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'), '--host', '127.0.0.1', '--port', '19040'], {stdio:'inherit'});
let browser,downloadFolder;
try {
  await until(async () => {
    assert.equal(emulator.exitCode,null);
    try { return await db() === null; } catch { return false; }
  }, 'start RTDB emulator');
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(file,pending=false,download=null) {
    const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1360,height:840}});
    context.setDefaultTimeout(10000);
    await context.addInitScript(({pending,queueKey,queuedPayload}) => {
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port:19040};
      if(pending)localStorage.setItem(queueKey,JSON.stringify([{payload:queuedPayload,playerKey:'fixture-previous-player'}]));
    },{pending,queueKey,queuedPayload});
    await context.route('**/*', async r => {
      const u = new URL(r.request().url()), name = decodeURIComponent(u.pathname.slice(routeRoot.length));
      const js = body => r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if (u.href===download||u.origin===base) return r.continue();
      const moduleOrigin=u.origin===origin||(download&&u.origin==='https://arthur200014.github.io');
      if (u.origin===origin && name===file) return r.fulfill({contentType:'text/html',body:docs[name]});
      if (moduleOrigin && name==='shared/interactive/v1/platform-api.js') return js(api);
      if (moduleOrigin && /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)) {
        touched.add(name);
        return js(await readFile(name));
      }
      if (u.origin===origin && u.pathname==='/result' && r.request().method()==='GET') {
        const callback = u.searchParams.get('callback'), code = u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');
        assert.match(callback,/^egeCb_\w+$/);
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
    page.on('websocket', ws => { if (!ws.url().startsWith('ws://127.0.0.1:19040/')) unexpected.push('non-emulator websocket'); });
    await page.goto(download||origin+routeRoot+file);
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
  async function start(host,limit) {
    await readyPlayers(room,limit);
    await host.locator('#hostStartBtn:not(:disabled)').click();
    let result;
    await until(async ()=>{
      const g=await db(room+'/state/game');
      if(g?.status!=='playing'||Number(g.roundIndex)!==0||g.playerOrder?.length!==limit||g.rounds?.length!==limit*5)return false;
      result=g;return true;
    },'all scheduled rounds committed');
    for(const pk of result.playerOrder){
      const ids=result.rounds.filter(r=>r.ownerKey===pk).flatMap(r=>r.ids);
      assert.equal(ids.length,20);
      assert.equal(new Set(ids).size,20);
    }
    return result;
  }
  async function match(page,pk,wrong=false) {
    const g=await db(room+'/state/game'),round=g.rounds[g.roundIndex];
    assert.equal(g.turnKey,pk);assert.equal(round.ownerKey,pk);
    const left=round.left.find(id=>!round.matched?.[id]);
    const right=wrong?round.right.find(id=>id!==left&&!round.matched?.[id]):left;
    assert.ok(left&&right);
    const leftCard=page.locator('[data-side="left"][data-id="'+left+'"]');
    await leftCard.click();
    await page.locator('.card.selected[data-side="left"][data-id="'+left+'"]').waitFor();
    await until(async()=>(await db(room+'/state/game/rounds/'+g.roundIndex+'/selectedId'))===left,'left card committed');
    await page.locator('[data-side="right"][data-id="'+right+'"]:not(:disabled)').click();
    await until(async ()=>{
      const next=await db(room+'/state/game/rounds/'+g.roundIndex);
      return next?.feedback?.by===pk&&next.feedback.leftId===left&&next.feedback.rightId===right&&next.feedback.correct!==wrong;
    },'match feedback committed');
    return left;
  }
  async function advance(page,index,owner) {
    await page.locator('#nextBtn:not(.hidden):not(:disabled)').click();
    await until(async ()=>{
      const g=await db(room+'/state/game');
      return g.roundIndex===index&&g.turnKey===owner;
    },'round advances to correct owner');
  }
  async function grade(game,pk,pupilNumber,score,total,percent,mode,rounds) {
    await until(async ()=>(await db(room+'/state/game/submissions/'+pk+'/status'))==='saved','receipt status saved');
    const event=game.eventIds[pk],rows=posts.filter(p=>p.eventId===event&&!p.partial);
    assert.ok(rows.length>0,'receipt for '+pupilNumber);
    for(const row of rows) {
      assert.equal(row.action,'submitTest');
      assert.equal(row.testId,testId);
      assert.equal(row.topicId,'task-03');
      assert.equal(row.taskNumber,3);
      assert.equal(row.schemaVersion,5);
      assert.equal(row.roomCode,'currentSession');
      assert.equal(row.studentCode,'PUPIL'+pupilNumber);
      assert.equal(row.studentId,'fixture-'+pupilNumber);
      assert.equal(row.programId,'EGE_MATH');
      assert.equal(row.score,score);
      assert.equal(row.maxScore,total);
      assert.equal(row.scorePercent,percent);
      assert.equal(row.answeredCount,total);
      assert.equal(row.mode,mode);
      assert.equal(row.roundsAssigned,5);
      assert.equal(row.roundsCompleted,rounds);
      assert.equal(row.pairsPerRound,4);
    }
  }
  async function sharedLink(page){
    const link=page.locator('#links .link-path').first();
    await link.waitFor({state:'attached'});
    // A matched row can be exactly horizontal. SVG strokes still render
    // when the geometric path has a zero-height Playwright visibility box.
    assert.equal(await link.evaluate(el=>{
      const style=getComputedStyle(el);
      return el.getTotalLength()>0&&parseFloat(style.strokeWidth)>0&&style.stroke!=='none'&&style.visibility==='visible'&&el.ownerSVGElement.getBoundingClientRect().width>0;
    }),true,'matched SVG path is styled and on screen');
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
  const queueClient=await visit(file,true);
  await queueClient.locator('#authScreen h1').filter({hasText:'СВЯЗИ'}).waitFor();
  await until(async ()=>(await queueClient.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length,queueKey))===0,'historical outbox drains');
  assert.deepEqual(posts.filter(p=>p.eventId===queuedId),[queuedPayload]);
  assert.equal(await db(room),null,'standalone landing creates no room');
  await queueClient.context().close();

  downloadFolder=await mkdtemp(join(tmpdir(),'ege3-links-file-'));
  const downloaded=join(downloadFolder,'dragon-links.html');
  await writeFile(downloaded,docs[file]);
  const localPage=await visit(file,false,pathToFileURL(downloaded).href);
  await localPage.locator('#lessonJoinBtn').click();
  await localPage.locator('#teacherRoleBtn').waitFor();
  assert.equal(await db(room),null,'opening downloaded page loads shared module without creating a room');
  await localPage.context().close();

  const host=await visit(file),p1=await visit(file),p2=await visit(file);
  await pupil(p1,1);
  await p1.locator('#startScreen h1').filter({hasText:'ЖДЁМ'}).waitFor();
  await teacher(host,2);
  await readyPlayers(room,1);
  await pupil(p2,2);
  const game=await start(host,2),[first,second]=game.playerOrder;
  assert.equal(game.players[first].studentId,'fixture-1');
  assert.equal(game.players[second].studentId,'fixture-2');
  await p1.locator('.card:not(:disabled)').first().waitFor();
  assert.equal(await host.locator('.card:not(:disabled)').count(),0);
  assert.equal(await p2.locator('.card:not(:disabled)').count(),0);
  assert.equal(await db(room+'/meta/schemaVersion'),5);
  const missed=await match(p1,first,true);
  for(const page of [host,p1,p2]) {
    await page.locator('#feedbackTitle').filter({hasText:'Карточки не соединяются'}).waitFor();
    assert.equal(await page.locator('#links .link-path').count(),0);
  }
  assert.equal(await db(room+'/state/game/turnKey'),first);
  await match(p1,first);
  assert.equal(await db(room+'/state/game/rounds/0/matched/'+missed+'/firstCorrect'),false);
  for(const page of [host,p1,p2])await sharedLink(page);
  for(let i=1;i<4;i++)await match(p1,first);
  assert.equal(await p2.locator('#nextBtn').isDisabled(),true);
  await advance(p1,1,second);
  await match(p2,second);

  await host.locator('#boardColor').fill('#1265b8');
  const width=host.locator('#boardWidth');await width.press('End');
  for(let i=0;i<3;i++)await width.press('ArrowLeft');
  assert.equal(await width.inputValue(),'9');
  await draw(host);
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline[stroke="#1265b8"]').waitFor();
  await until(async ()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.color==='#1265b8'&&s.width===9&&s.points.length>=2),'old nested board keeps styled shared stroke');
  assert.equal(await db(room+'/strokes'),null);
  await host.reload();
  await teacher(host,2,true);
  assert.equal(await db(room+'/meta/sessionId'),game.sessionId);
  assert.deepEqual(await db(room+'/state/game/eventIds'),game.eventIds);
  await sharedLink(host);
  await host.locator('#sharedBoard polyline[stroke="#1265b8"]').waitFor();
  await host.keyboard.press('Control+z');
  await until(async ()=>(await db(room+'/state/strokes'))===null,'teacher can undo own historical stroke after restore');
  for(const page of [host,p1,p2])await page.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await draw(host);
  await until(async ()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done),'new stroke durable');
  const epoch=await db(room+'/state/boardEpoch');
  await host.locator('#boardClear').click();
  await until(async ()=>(await db(room+'/state/boardEpoch'))===epoch+1&&(await db(room+'/state/strokes'))===null,'teacher clear keeps board epoch contract');
  host.once('dialog',d=>d.accept());
  await host.locator('#panelFinishLesson').click();
  await grade(game,first,1,3,4,75,'two',1);
  await grade(game,second,2,1,1,100,'two',0);
  await Promise.all([host.context().close(),p1.context().close(),p2.context().close()]);
  console.log('Dragon Links: paired wrong/clean matching, visible shared links, alternation, undo/restore/clear and original uneven early receipts');

  const soloHost=await visit(file),soloPupil=await visit(file);
  await teacher(soloHost,1);
  await pupil(soloPupil,1);
  const solo=await start(soloHost,1),pk=solo.turnKey;
  assert.notEqual(solo.sessionId,game.sessionId);
  assert.notEqual(solo.eventIds[pk],game.eventIds[first]);
  for(let round=0;round<5;round++) {
    for(let i=0;i<4;i++)await match(soloPupil,pk);
    if(round<4)await advance(soloPupil,round+1,pk);
    else await soloPupil.locator('#nextBtn:not(.hidden):not(:disabled)').click();
  }
  await grade(solo,pk,1,20,20,100,'one',5);
  assert.deepEqual(new Set(verified),new Set(['PUPIL1','PUPIL2']));
  assert.ok(touched.has('shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.ok(touched.has('shared/interactive/v1/drawing-transport.js'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('Dragon Links: full five-round solo 20/20 receipt, downloaded single-file entry, original nested queue replay, no production requests');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  if(downloadFolder)await rm(downloadFolder,{recursive:true,force:true});
}

