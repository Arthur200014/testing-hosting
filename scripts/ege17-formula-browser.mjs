// Exercise the real #17 HTML in isolated browser contexts. Only the disposable
// RTDB emulator receives traffic. Teacher, pupils and GAS receipts are fixtures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const deps = process.argv[2], port = 19017;
const origin = 'http://127.0.0.1:8717', root = origin + '/testing-hosting/';
const hostedSharedRoot = 'https://arthur200014.github.io/testing-hosting/shared/interactive/v1/';
const url = root + 'EGA/17/formula.html', base = 'http://127.0.0.1:' + port;
const app = 'ege-task17-planimetry-kitchen-v1';
const prefix = '/sharedInteractives/' + app + '/currentSession';
const ns = 'demo-formula-' + randomUUID().slice(0, 8);
const teacherCode = 'SYNTHETIC-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const html = await readFile('EGA/17/formula.html', 'utf8');
const cards = JSON.parse(html.match(/const cards=(\[.*?\]);\n/)[1]);
assert.ok(/\bcreateInteractiveLessonRuntime\s*\(/.test(html),'Missing shared runtime');
assert.equal(html.match(/interactive-lesson-runtime\.js/g)?.length, 1, 'Expected one shared import');
assert.ok(!/www\.gstatic\.com\/firebasejs|script\.google\.com/.test(html),'Unexpected direct dependency');
const fixture = html.replace(/const JCONFIG=\{[^;]*\};/, 'const JCONFIG=' + JSON.stringify({
  projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com'
}) + ';');
assert.ok(fixture !== html && !fixture.includes('.firebasedatabase.app'), 'No live DB config allowed');
const api = (await readFile('shared/interactive/v1/platform-api.js', 'utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/, "teacherCodeHash: '" + hash + "'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/validate'");
assert.ok(api.includes(hash) && api.includes(origin + '/validate'));
const blocked = [], errors = [], verified = [], posts = [];
const names = {PUPIL1:'Тест Первый', PUPIL2:'Тест Второй'};
const db = async (path = '') => {
  const request = await fetch(base + prefix + path + '.json?ns=' + ns, {signal:AbortSignal.timeout(3000)});
  assert.equal(request.status,200);
  return request.json();
};
async function until(query, label) {
  for (let i = 0; i < 120; i++) {
    if (await query()) return;
    await sleep(100);
  }
  throw Error('Timed out: ' + label);
}
const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'),
  '--host', '127.0.0.1', '--port', String(port)], {stdio:'inherit'});
let browser, fileFixtureDir;
const requestsByClient = new Map();
try {
  await until(async () => {
    assert.equal(emulator.exitCode,null);
    try { return await db() === null; } catch { return false; }
  }, 'start RTDB emulator');
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client, target = url, offline = false) {
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1500,height:950},
      reducedMotion:client==='PUPIL2'?'reduce':'no-preference'});
    context.setDefaultTimeout(12000);
    if (offline) await context.setOffline(true);
    const requests=[];requestsByClient.set(client,requests);
    await context.addInitScript(port => {window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};}, port);
    await context.route('**/*', async r => {
      const u = new URL(r.request().url()), name = u.pathname.slice('/testing-hosting/'.length);
      const js = body => r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if (u.protocol==='file:') return u.href===target ? r.continue() : r.abort();
      if (/^https?:$/.test(u.protocol)) requests.push(u.href);
      if (u.origin===base) return r.continue();
      if (u.href===url) return r.fulfill({contentType:'text/html',body:fixture});
      if ((u.href.startsWith(root) || u.href.startsWith(hostedSharedRoot)) && /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)) {
        return js(name.endsWith('/platform-api.js') ? api : await readFile(name));
      }
      if (/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps, u.pathname.split('/').pop())));
      if (u.origin===origin && u.pathname==='/validate' && r.request().method()==='GET') {
        const callback = u.searchParams.get('callback'), code = u.searchParams.get('code');
        if (/^[A-Za-z_]\w*$/.test(callback) && u.searchParams.get('action')==='validateStudent') {
          if (code==='INVALID') return js(callback + '({"ok":false,"error":"Код не найден"});');
          if (Object.hasOwn(names,code)) {
            verified.push(code);
            return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:names[code]}}) + ');');
          }
        }
      }
      if (u.origin===origin && u.pathname==='/validate' && r.request().method()==='POST') {
        const payload = JSON.parse(r.request().postData()), {eventId} = payload;
        posts.push({client,payload});
        // A receipt for an unrelated event must not silently clear the queue.
        if (client==='PUPIL2' && posts.filter(p=>p.client===client).length===1)
          return r.fulfill({json:{ok:true,saved:true,eventId:'other-event'}});
        if (client==='PUPIL2') return r.fulfill({json:{ok:true,saved:false,keptBest:true,eventId}});
        return r.fulfill({json:{ok:true,saved:true,eventId}});
      }
      blocked.push(u.origin===origin ? u.pathname : u.hostname);
      return r.abort();
    });
    const page = await context.newPage();
    page.on('console',message=>{if(message.text().startsWith('Export PDF'))console.error(message.text().slice(0,120));});
    page.on('pageerror', e => { errors.push(e.name); console.error(client,e.name,e.message.slice(0,100)); });
    page.on('websocket', ws => { requests.push(ws.url());if (!ws.url().startsWith('ws://127.0.0.1:' + port + '/')) blocked.push('websocket'); });
    await page.goto(target);
    return page;
  }
  const action = (p,name) => p.locator('#lessonActions').getByRole('button',{name,exact:true}).click();
  async function host(p,restore=false) {
    await p.locator('#shared-launch').click();
    await action(p,'Войти как учитель');
    if (!restore) {
      await p.locator('#teacherCode').fill('WRONG');
      await p.keyboard.press('Enter');
      await p.locator('#lessonMessage').filter({hasText:'Неверный код'}).waitFor();
      assert.equal(await db(),null,'invalid teacher code created a room');
    }
    await p.locator('#teacherCode').fill(teacherCode);
    await p.keyboard.press('Enter');
    if (restore) return p.locator('#j-restore').click();
    await p.locator('#j-new').click();
    await p.locator('#j-two').click();
    await p.locator('#j-start:disabled').waitFor();
  }
  async function student(p,code) {
    await p.locator('#shared-launch').click();
    await action(p,'Войти как ученик');
    assert.equal(await p.locator('#studentCode').getAttribute('type'),'password');
    await p.locator('#studentCode').fill(code);
    await action(p,'Подключиться');
    await p.locator('#j-change').waitFor();
  }
  async function presence(p) {
    await p.locator('#sessionCount').filter({hasText:'2/2'}).waitFor();
    for (const name of [names.PUPIL1,names.PUPIL2])
      await p.locator('#sessionMembers').filter({hasText:name}).waitFor();
    await p.locator('#boardToolbar.connected').waitFor();
    for (const id of ['sessionPanel','boardToolbar','lessonModal'])
      assert.equal(await p.locator('#'+id).count(),1,id);
    assert.equal(await p.locator('#joint-tools').isVisible(),false,'duplicate drawing tools');
  }
  // #17 fits each 16:9 worksheet to the window. The kitchen has its own
  // centred 1440x920 canvas. Neither fit may reserve space for lesson panels.
  const viewports = [[1500,950],[2048,1160],[844,390],[320,568],[390,810]];
  const solo = new Map();
  function sameRect(actual,expected,label) {
    for (const key of ['x','y','width','height'])
      assert.ok(Math.abs(actual[key]-expected[key])<=1,
        label+' '+key+': '+actual[key]+' vs '+expected[key]);
  }
  async function checkScene(p,game,joint=false) {
    const {width,height}=p.viewportSize();
    const label=(game?'kitchen ':'sheet 2 ')+width+'x'+height;
    // The ink layer follows the host via a resize / animation frame callback.
    const {scene,ink,panels}=await p.evaluate(async ({game,joint})=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
      const box=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        scene:box(game?'#fq.open .k-shell':'.slide.active[data-page-key="2"]'),
        ink:box('#joint-ink'),
        panels:joint?['#sessionPanel','#boardToolbar'].map(box):[]
      };
    },{game,joint});
    if (!joint) {
      const [w,h]=game?[1440,920]:[1600,900];
      const scale=Math.min(width/w,height/h)*(game ? .985 : 1);
      sameRect(scene,{x:(width-w*scale)/2,y:game?(height-h*scale)/2:0,
        width:w*scale,height:h*scale},'solo '+label);
      solo.set(label,scene);
    } else {
      sameRect(scene,solo.get(label),'lesson '+label);
      for (const r of panels)
        assert.ok(r.width>0 && r.height>0 && r.left>=-1 && r.top>=-1 &&
          r.right<=width+1 && r.bottom<=height+1,'clipped controls '+label);
    }
    sameRect(ink,scene,'ink '+label);
  }
  async function checkFit(p,game,joint=false) {
    for (const [width,height] of viewports) {
      await p.setViewportSize({width,height});
      await checkScene(p,game,joint);
      if (!joint) continue;
      const handle=p.locator('#boardCollapse');
      assert.equal(await handle.getAttribute('aria-expanded'),String(!game));
      for (const expanded of [game,!game]) {
        await handle.click();
        await p.locator('#boardTools').waitFor({state:expanded?'visible':'hidden'});
        await checkScene(p,game,true);
        if (expanded) await p.locator('[data-board-tool="pen"]').click({trial:true});
      }
      if (game) {
        const options=await p.locator('#k-options .k-option:enabled').all();
        assert.equal(options.length,4);
        for (const option of options) await option.click({trial:true});
        const ingredients=await p.locator('#k-shelf button:enabled').all();
        assert.ok(ingredients.length>0);
        for (const ingredient of ingredients) await ingredient.click({trial:true});
      } else {
        await p.locator('.slide.active .statement-select').click({trial:true});
        await p.locator('.slide.active .mini-hint button').first().click({trial:true});
      }
    }
    await p.setViewportSize({width:1500,height:950});
    await checkScene(p,game,joint);
  }
  async function draw(p,peers,n) {
    await p.locator('[data-board-tool="pen"]').click();
    const box = await p.locator('#joint-ink').boundingBox();
    const x = box.x+box.width*.4, y = box.y+box.height*.4+n*20;
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x+85,y+40,{steps:6});
    // Observe remote ink while the author is still holding the pointer.
    for (const peer of peers) await peer.locator('#joint-ink path[data-stroke]').nth(n-1).waitFor({state:'attached'});
    await p.mouse.up();
    await p.locator('[data-board-tool="cursor"]').click();
  }
  async function answer(p,correct) {
    await p.locator('#k-options .k-option:enabled').first().waitFor();
    const {card,options} = await db('/state');
    const key = cards.find(c=>c.id===card).a;
    const i = options.findIndex(option => (option===key)===correct);
    assert.ok(i>=0);
    await p.locator('#k-options .k-option').nth(i).click();
    await p.locator(correct?'#k-feedback:not(.bad)':'#k-feedback.bad').waitFor();
    return {card,options};
  }
  const queued = p => p.evaluate(app=>JSON.parse(localStorage.getItem(app+':pendingTestResults')||'[]'),app);
  const saved = (p,id) => p.evaluate(([app,id])=>JSON.parse(localStorage.getItem(app+':saved')||'{}')[id],[app,id]);
  const online = p => p.evaluate(()=>window.dispatchEvent(new Event('online')));
  const t = await visit('teacher');
  assert.ok(!requestsByClient.get('teacher').some(url=>/interactive-lesson-runtime|firebasejs|\/validate|\.ws[?]/.test(url)),'hosted page auto-started the online lesson');
  await t.locator('#next').click();
  assert.equal(await t.locator('#page').inputValue(),'2');
  await checkFit(t,false);
  await t.locator('#formula-launch').click();
  await checkFit(t,true);
  await t.locator('#k-joint').click();
  await t.locator('#lessonModal[open]').waitFor();
  // The shared entry form should inherit the guide's own palette, not the diary theme.
  assert.equal(await t.locator('#lessonModal').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 247, 231)');
  await action(t,'Войти как ученик');
  const field = t.locator('#studentCode');
  await field.pressSequentially('a1234B');
  assert.equal(await field.inputValue(),'a1234B','game intercepted the student code');
  await t.keyboard.press('Escape');
  await t.locator('#lessonModal').waitFor({state:'hidden'});
  await t.locator('#fq.open').waitFor();
  assert.equal(await t.locator('#k-options button:enabled').count(),4,'game answered while typing');
  await t.locator('#k-options button').first().click();
  await t.locator('#k-feedback').waitFor();
  await t.locator('#fq-close').click();
  assert.equal(await db(),null);
  assert.deepEqual(posts,[]);
  console.log('PASS solo worksheets and formula game, no room or result');
  await host(t);
  const a = await visit('PUPIL1'), b = await visit('PUPIL2');
  await student(a,'INVALID');
  await a.locator('#j-status').filter({hasText:'код не найден'}).waitFor();
  assert.deepEqual(posts,[]);
  await a.locator('#j-change').click();
  await a.locator('#studentCode').fill('PUPIL1');
  await action(a,'Подключиться');
  await t.locator('.joint-slot').filter({hasText:names.PUPIL1}).waitFor();
  assert.equal(await t.locator('#j-start').isEnabled(),false);
  await student(b,'PUPIL2');
  await t.locator('.joint-slot').filter({hasText:names.PUPIL2}).waitFor();
  const extra = await visit('extra');
  await extra.locator('#shared-launch').click();
  await action(extra,'Войти как ученик');
  await extra.locator('#studentCode').fill('PUPIL3');
  await action(extra,'Подключиться');
  await extra.locator('#lessonMessage').filter({hasText:'Все места заняты'}).waitFor();
  await extra.context().close();
  await t.locator('#j-start').click();
  for (const p of [t,a,b]) await presence(p);
  assert.equal(await t.locator('#changeStudentBtn').isVisible(),false);
  for (const p of [a,b]) {
    assert.equal(await p.locator('#changeStudentBtn').isVisible(),true);
    assert.equal(await p.locator('#boardClear').isVisible(),false);
  }
  assert.deepEqual(verified,['PUPIL1','PUPIL2']);
  const start = await db('/state');
  assert.equal(start.status,'playing');
  assert.equal(start.order.length,2);
  assert.deepEqual(start.order.map(key=>start.players[key].name),[names.PUPIL1,names.PUPIL2]);
  assert.ok(!JSON.stringify(await db()).includes('PUPIL'),'student code in shared state');
  console.log('PASS incorrect codes, teacher + two verified pupils, full room and roles');
  await t.locator('#next').click();
  for (const p of [t,a,b]) await p.waitForFunction(()=>document.querySelector('#page').value==='2');
  await checkFit(t,false,true);
  await checkFit(b,false,true);
  console.log('PASS full-size sheet 2 in solo, teacher and pupil views at five viewport sizes');
  // Moving the floating toolbar must not pan the worksheet or advance a page.
  const handle=t.locator('#boardCollapse'), before=await handle.boundingBox();
  await handle.press('ArrowRight');
  assert.ok((await handle.boundingBox()).x>before.x);
  await checkScene(t,false,true);
  await handle.press('ArrowLeft');
  // The actual worksheet buttons must download real, self-contained PDFs
  // without moving the group, publishing any results, or clearing the drawing.
  assert.equal(await a.locator('.teacher-export-all:visible').count(),0);
  await a.locator('#export-all-hud').evaluate(button=>button.click());
  await a.locator('#joint-export-theory').click();
  await a.locator('#lesson-notice').filter({hasText:'нет листов с записями'}).waitFor();
  await t.locator('#boardColor').fill('#ff00ff');
  await t.locator('#boardWidth').fill('8');
  await draw(t,[a,b],1);
  await draw(a,[t,b],2);
  await a.locator('#boardUndo').click();
  for (const p of [t,a,b]) {
    await p.locator('#joint-ink path[data-stroke]').nth(1).waitFor({state:'detached'});
    assert.equal(await p.locator('#joint-ink path[data-stroke]').count(),1);
  }
  async function checkPdf(page,selector,count,samplePage,withInk) {
    const [download]=await Promise.all([
      page.waitForEvent('download',{timeout:count>1?240000:30000}),page.locator(selector).click()
    ]);
    const bytes=await readFile(await download.path());
    const body=bytes.toString('latin1');
    assert.ok(body.startsWith('%PDF-1.') && body.endsWith('%%EOF\n'));
    assert.equal(Number(body.match(/\/Count (\d+) /)?.[1]),count);
    const images=[...body.matchAll(/\/DCTDecode \/Length (\d+) >>\nstream\n/g)];
    assert.equal(images.length,count);
    const image=images[samplePage-1],start=image.index+image[0].length;
    // Inspect the actual exported bitmap, not the page's live SVG or adapter.
    const ink=await page.evaluate(async src=>{
      const img=new Image();img.src=src;await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,img.width,img.height).data;
      let magenta=0;
      for(let i=0;i<data.length;i+=4) if(data[i]>195&&data[i+1]<65&&data[i+2]>195) magenta++;
      return magenta;
    },'data:image/jpeg;base64,'+bytes.subarray(start,start+Number(image[1])).toString('base64'));
    assert.equal(ink>30,withInk,'Expected the teacher stroke only in notes');
    if(process.env.GUIDE_PDF_QA_DIR)await download.saveAs(join(process.env.GUIDE_PDF_QA_DIR,'planimetry-'+(page===t?'teacher-':'student-')+count+'.pdf'));
    await download.delete();
  }
  await checkPdf(a,'#joint-export-theory',1,1,true);
  await checkPdf(t,'#joint-export-theory',1,1,true);
  console.log('PASS #17 actual teacher/pupil notes with the expected stroke color');
  const completeGuideSheetCount=(html.match(/<section\b[^>]*\bdata-page-key="\d+"/g)||[]).length;
  assert.ok(completeGuideSheetCount>98,'the expanded guide must include new real sheets');
  assert.equal(await t.locator('#deck > .slide').count(),completeGuideSheetCount);
  await checkPdf(t,'#export-all-hud',completeGuideSheetCount,2,false);
  for(const p of [t,a,b]) {
    assert.equal(await p.locator('#page').inputValue(),'2');
    assert.equal(await p.locator('#joint-ink path[data-stroke]').count(),1);
  }
  assert.deepEqual(posts,[]);
  console.log(`PASS #17 actual teacher/pupil notes with ink, clean ${completeGuideSheetCount} sheets, unchanged lesson`);
  await t.reload();
  await host(t,true);
  await presence(t);
  await t.waitForFunction(()=>document.querySelector('#page').value==='2');
  await t.locator('#joint-ink path[data-stroke]').waitFor({state:'attached'});
  assert.equal((await db('/state')).sessionId,start.sessionId);
  console.log('PASS synchronized page, pre-release teacher and pupil strokes, undo, teacher restore');
  await t.locator('#joint-back-kitchen').click();
  await t.locator('#j-recipe-start').click();
  for (const p of [t,a,b]) {
    await p.locator('#fq.open').waitFor();
    assert.equal(await p.locator('#controls').isVisible(),false,'navigation overlaps game');
  }
  await a.locator('#k-options .k-option:enabled').first().waitFor();
  await checkFit(a,true,true);
  console.log('PASS full-size kitchen, clickable answers, ingredients and floating lesson tools');
  for (const p of [t,b]) assert.equal(await p.locator('#k-options button:enabled').count(),0);
  const first = await answer(a,false);
  for (const [width,height] of viewports) {
    await a.setViewportSize({width,height});
    await checkScene(a,true,true);
    await a.locator('#k-continue').click({trial:true});
  }
  await a.setViewportSize({width:1500,height:950});
  await t.locator('#k-continue').click({trial:true});
  await a.locator('#k-continue').click();
  assert.deepEqual(await answer(a,true),first,'retry must keep question and option order');
  await a.locator('#k-continue').click();
  await answer(b,true);
  assert.equal(await a.locator('#k-options button:enabled').count(),0);
  assert.deepEqual(posts,[]);
  t.once('dialog',d=>d.accept());
  await t.locator('#j-finish').click();
  await until(()=>posts.length>=2,'two distinct results');
  const round = await db('/state');
  assert.equal(round.status,'finished');
  for (const [i,client] of ['PUPIL1','PUPIL2'].entries()) {
    const expected = {studentId:'id-'+client,studentCode:client,studentName:names[client],
      action:'submitTest',eventId:round.roundId+'-'+start.order[i],testId:'EGE-17-KITCHEN-FORMULAS',
      taskNumber:17,topicId:'task-17',programId:'EGE_MATH',mode:'two',studentMode:2,
      attemptCount:i===0?2:1,correct:i,total:1,score:i,maxScore:1,correctCount:i,answeredCount:1,totalCount:1,percent:100*i,scorePercent:100*i};
    const payload = posts.find(p=>p.client===client)?.payload;
    assert.ok(payload);
    for (const [field,value] of Object.entries(expected)) assert.equal(payload[field],value,field);
    assert.ok(!JSON.stringify(payload).includes(i===0?'PUPIL2':'PUPIL1'));
  }
  const retry = posts.find(p=>p.client==='PUPIL2').payload;
  await a.locator('#sessionStatus').filter({hasText:'Результат принят'}).waitFor();
  assert.equal(await saved(a,round.roundId+'-'+start.order[0]),true);
  assert.deepEqual(await queued(a),[]);
  assert.equal((await queued(b))[0].eventId,retry.eventId);
  assert.ok(!await saved(b,retry.eventId));
  await b.locator('#sessionStatus').filter({hasText:'в очереди'}).waitFor();
  await online(b);
  await until(()=>saved(b,retry.eventId),'retry accepted with same event');
  await b.locator('#sessionStatus').filter({hasText:'Результат принят'}).waitFor();
  assert.deepEqual(await queued(b),[]);
  await online(a); await online(b);
  await t.locator('#fq-close').click();
  await a.locator('#fq.open').waitFor({state:'hidden'});
  await b.locator('#fq.open').waitFor({state:'hidden'});
  for (const p of [t,a,b]) await p.locator('#boardTools').waitFor({state:'visible'});
  await a.locator('#changeStudentBtn').click();
  await a.locator('#studentCode').waitFor();
  assert.equal(await a.locator('#studentCode').inputValue(),'');
  await t.locator('#sessionCount').filter({hasText:'1/2'}).waitFor();
  const current = await t.locator('#sessionMembers').innerText();
  assert.ok(current.includes(names.PUPIL2) && !current.includes(names.PUPIL1));
  assert.deepEqual(posts.filter(p=>p.client==='PUPIL2').map(x=>x.payload),[retry,retry]);
  assert.equal(posts.length,3,'unexpected teacher or repeated submission');

  // A single saved HTML has no companion JS on disk. Local theory and ink must
  // still run without HTTP, while explicitly requested features use Pages.
  fileFixtureDir=await mkdtemp(join(tmpdir(),'ege17-formula-download-'));
  const downloadedFile=join(fileFixtureDir,'formula.html');
  await writeFile(downloadedFile,fixture);
  const download=await visit('downloaded',pathToFileURL(downloadedFile).href,true);
  const traffic=requestsByClient.get('downloaded');
  await download.locator('#next').click();
  assert.equal(await download.locator('#page').inputValue(),'2');
  await download.locator('#joint-color').fill('#ff00ff');
  await download.locator('[data-jtool="pen"]').click();
  const localInk=await download.locator('#joint-ink').boundingBox();
  await download.mouse.move(localInk.x+localInk.width*.4,localInk.y+localInk.height*.4);
  await download.mouse.down();
  await download.mouse.move(localInk.x+localInk.width*.46,localInk.y+localInk.height*.47,{steps:6});
  await download.mouse.up();
  await download.locator('#joint-ink path[data-stroke]').waitFor({state:'attached'});
  await download.locator('[data-jtool="cursor"]').click();
  assert.deepEqual(traffic,[],'downloaded guide must navigate and draw offline with no HTTP or WebSocket');

  await download.context().setOffline(false);
  await download.waitForFunction(()=>navigator.onLine===true);
  await checkPdf(download,'#export-pdf',1,1,true);
  assert.ok(traffic.includes(hostedSharedRoot+'interactive-lesson-ui.js'));
  assert.ok(!traffic.some(url=>/\/firebasejs\/|interactive-lesson-runtime|^wss?:/.test(url)),'PDF must not connect to Firebase');
  const expectedState=await db('/state');
  await host(download,true);
  await download.locator('#sessionPanel').waitFor({state:'visible'});
  await download.waitForFunction(()=>document.querySelector('#page').value==='2');
  assert.ok(traffic.includes(hostedSharedRoot+'interactive-lesson-runtime.js'));
  assert.equal((await db('/state')).sessionId,expectedState.sessionId,'downloaded restore must use the existing room');
  assert.deepEqual((await db('/state')).players,expectedState.players);
  assert.equal(posts.length,3,'downloaded teacher must not send a result');
  console.log('PASS downloaded #17 standalone formula: offline theory and ink, opted-in PDF and existing shared lesson');
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS first-attempt scoring 0% and 100%, isolated journal receipts, idempotent retry and sign-out');
} finally {
  try { await browser?.close(); } finally { emulator.kill();if(fileFixtureDir)await rm(fileFixtureDir,{recursive:true,force:true}); }
}
