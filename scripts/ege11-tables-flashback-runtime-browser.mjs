import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

const {chromium} = createRequire(import.meta.url)('playwright');
const path = 'EGA/11/флэшбэк10.html';
const key = 'egePendingTestResults';
const testId = 'EGE10-NEON-FLASHBACK-TABLE-EQUATION';
const studentId = 'fictional-ege11-tables-student';
const code = 'FAKE-EGE11-TABLES';
const scopedKey = key + ':' + testId + ':' + studentId;
const payloadBase = {action:'submitTest',testId,studentId,taskNumber:10,scorePercent:85,durationSeconds:31,schemaVersion:1};
const old = {...payloadBase,eventId:'already-copied'};
const fresh = {...payloadBase,eventId:'still-flat'};
const unrelated = [{...payloadBase,eventId:'other-game',testId:'EGE-12-ANGRY-DERIVATIVES-30'},
  {...payloadBase,eventId:'other-student',studentId:'unrelated-fictional-student'},null,'broken historical value'];
const temp = await mkdtemp(join(tmpdir(),'ege11-tables-'));
const singleFile = join(temp,'tables.html');
await copyFile(path,singleFile);
const raw=await readFile(path,'utf8');
const startBank=raw.indexOf('const TASKS=');
const endBank=raw.indexOf('const $=',startBank);
assert(startBank>=0 && endBank>startBank);
const tasks=JSON.parse(runInNewContext(raw.slice(startBank,endBank)+'\nJSON.stringify(TASKS);',{DASH:'—'},{timeout:1000}));
assert.equal(tasks.length,10);
assert.equal(new Set(tasks.map(task=>task.title)).size,10);
for (const task of tasks) {
  const dropdowns=task.rows.flatMap(row=>row.slice(1));
  assert.equal(dropdowns.length,task.correct.length);
  assert(dropdowns.every((menu,i)=>menu.includes(task.correct[i])));
  assert(task.equations[task.answer]);
}
const server = createServer(async (req,res)=>{
  const name = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(name !== path && !/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(name)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(resolve(name));
    res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const host = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({reducedMotion:'reduce'});
  const posts=[], requests=[], auth=[], errors=[];
  let refuse=true;
  await context.route(/^https?:\/\//,async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin===host){
      if(url.pathname.endsWith('.js')) requests.push(url.pathname);
      return route.continue();
    }
    if(url.hostname!=='script.google.com') return route.abort();
    if(req.method()==='GET'){
      assert.equal(url.searchParams.get('action'),'validateStudent');
      const cb=url.searchParams.get('callback'), entered=url.searchParams.get('code');
      assert.match(cb,/^ege10cb_\d+_\w+$/);
      auth.push(entered);
      const response=entered===code?{ok:true,result:{student:{studentId,studentName:'Вымышленный профиль'}}}:
        {ok:false,message:'Тестовый отказ по коду'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(response)+');'});
    }
    assert.equal(req.method(),'POST');
    assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();
    posts.push(payload);
    const answer=refuse && ![old.eventId,fresh.eventId].includes(payload.eventId)
      ? {ok:false,error:'Тестовый отказ записи'}
      : {ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(String(err)));
  const queue=k=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),k);
  await page.goto(host+'/'+path);
  await page.locator('#loginOverlay:not(.hidden)').waitFor();
  assert(await page.locator('#gameScreen').isHidden(),'cold anonymous load must not enter the game');
  assert.deepEqual(posts,[]);
  await page.goto(host+'/'+path+'?code=WRONG-FIXTURE');
  await page.waitForFunction(()=>document.querySelector('#loginError')?.textContent==='Тестовый отказ по коду');
  await page.evaluate(({key,scopedKey,rows,old})=>{
    localStorage.setItem(key,JSON.stringify(rows));
    localStorage.setItem(scopedKey,JSON.stringify([{payload:old,playerKey:''}]));
  },{key,scopedKey,rows:[old,...unrelated,fresh],old});
  await page.locator('#studentCode').fill(code);
  await page.locator('#loginForm button').click();
  await page.waitForFunction(()=>document.querySelector('#studentLabel')?.textContent.startsWith('Вымышленный профиль') && document.querySelector('#loginOverlay')?.classList.contains('hidden'));
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[old,fresh]);
  assert.deepEqual(await queue(key),unrelated);
  assert.deepEqual(auth,['WRONG-FIXTURE',code]);
  assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(requests.includes('/shared/interactive/v1/platform-data.js'));
  assert(requests.includes('/shared/interactive/v1/realtime-result-queue.js'));
  assert(!requests.some(p=>p.includes('firebase')));
  console.log('Флэшбэк №10: nested result.student login, scoped legacy transfer and no Firebase dependency passed');

  await page.evaluate(()=>history.replaceState(null,'',location.pathname));
  await page.locator('#startBtn').click();
  for(let n=0;n<tasks.length;n++){
    const task=tasks[n];
    assert.equal(await page.locator('#missionNo').textContent(),String(n+1).padStart(2,'0'));
    assert.equal(await page.locator('#missionTitle').textContent(),task.title);
    const cells=page.locator('select[data-cell]');
    assert.equal(await cells.count(),task.correct.length);
    if(n===0){
      await page.locator('#checkTable').click();
      assert.equal(await page.locator('#feedback.bad').count(),1);
      assert.equal(await page.locator('button[data-eq]').count(),0);
    }
    for(let i=0;i<task.correct.length;i++) await cells.nth(i).selectOption({value:task.correct[i]});
    await page.locator('#checkTable').click();
    const equations=page.locator('button[data-eq]');
    await equations.first().waitFor();
    assert.equal(await equations.count(),task.equations.length);
    if(n===0){
      await equations.nth((task.answer+1)%task.equations.length).click();
      assert.equal(await page.locator('button[data-eq].wrong').count(),1);
      assert(await page.locator('#nextBtn').isHidden());
    }
    await equations.nth(task.answer).click();
    await page.locator('#nextBtn:not(.hidden)').click();
  }
  assert.equal(await page.locator('#resultScreen .score-ring b').textContent(),'90%');
  assert.deepEqual(await page.locator('#resultScreen .stats b').allTextContents(),['9/10','9/10','18/20']);
  const pending=page.locator('#submitState.queue');
  await pending.waitFor();
  assert.match(await pending.textContent(),/сохранён в браузере/);
  assert.equal(posts.length,3);
  const event=posts[2];
  assert.deepEqual(Object.keys(event).sort(),[
    'action','durationSeconds','eventId','schemaVersion','scorePercent','studentId','taskNumber','testDate',
    'testId','topicId','topicName'
  ].sort());
  assert.equal(event.testId,testId);
  assert.equal(event.topicId,'task-10');
  assert.equal(event.topicName,'Текстовые задачи: таблица и уравнение');
  assert.equal(event.taskNumber,10);
  assert.equal(event.studentId,studentId);
  assert.equal(event.scorePercent,90);
  assert.equal(event.schemaVersion,1);
  assert(event.eventId);
  assert.equal(new Date(event.testDate).toISOString(),event.testDate);
  assert.deepEqual(await queue(scopedKey),[{payload:event,playerKey:''}]);
  assert.deepEqual(await queue(key),unrelated);
  refuse=false;
  await page.reload();
  await page.locator('#loginOverlay.hidden').waitFor({state:'attached'});
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[old,fresh,event,event]);
  assert.deepEqual(await queue(key),unrelated);
  assert.equal(auth.length,2);
  assert.deepEqual(errors,[]);
  await context.close();

  const offline=await browser.newContext({viewport:{width:390,height:844},offline:true});
  const external=[];
  await offline.route(/^https?:\/\//,route=>{
    const name=new URL(route.request().url()).hostname;
    if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(name)) external.push(name);
    return route.abort();
  });
  await offline.addInitScript(({studentId,code})=>{
    localStorage.setItem('egeStudentId',studentId);
    localStorage.setItem('egeStudentCode',code);
  },{studentId,code});
  const fromDisk=await offline.newPage();
  const localErrors=[];
  fromDisk.on('pageerror',err=>localErrors.push(String(err)));
  await fromDisk.goto(pathToFileURL(singleFile).href);
  await fromDisk.locator('#startBtn').click();
  assert.equal(await fromDisk.locator('#studentLabel').textContent(),'Ученик · '+code);
  assert.equal(await fromDisk.locator('#missionTitle').textContent(),tasks[0].title);
  const fields=fromDisk.locator('select[data-cell]');
  for(let i=0;i<tasks[0].correct.length;i++) await fields.nth(i).selectOption({value:tasks[0].correct[i]});
  await fromDisk.locator('#checkTable').click();
  await fromDisk.locator('button[data-eq]').nth(tasks[0].answer).click();
  await fromDisk.locator('#nextBtn:not(.hidden)').click();
  assert.equal(await fromDisk.locator('#missionNo').textContent(),'02');
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('Флэшбэк №10: ten tables and ten equations, first-try score 18/20, stable task-10 ISO payload and same-ID retry, offline file passed.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
