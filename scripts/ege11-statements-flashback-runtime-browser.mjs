import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

const {chromium} = createRequire(import.meta.url)('playwright');
const path = 'EGA/12/флэшбэк11.html';
const key = 'egePendingTestResults';
const testId = 'EGE11-PVZ-STATEMENTS-20';
const studentId = 'fixture-ege11-pvz';
const code = 'FIXTURE-PVZ-11';
const scopedKey = key + ':' + testId + ':' + studentId;
const historical = {action:'submitTest',eventId:'pvz-old',studentId,testId,testDate:'2026-01-02T03:04:05.000Z',
  topicId:'task-11',topicName:'Графики функций',taskNumber:11,scorePercent:85,durationSeconds:31,schemaVersion:1};
const stillFlat = {...historical,eventId:'pvz-flat'};
const others = [{...historical,eventId:'another-game',testId:'EGE-11-GRAPH-CONSTRUCTOR-FIRST-5-PROTOTYPES-15'},
  {...historical,eventId:'another-student',studentId:'other-fixture'},null,'previous malformed row'];
const raw = await readFile(path,'utf8');
const bank = raw.slice(raw.indexOf('const Q=['),raw.indexOf('function graph(q)'));
const tasks = JSON.parse(runInNewContext(bank+'\nJSON.stringify(Q);',{}, {timeout:1000}));
assert.equal(tasks.length,20);
assert.equal(new Set(tasks.map(task=>task.p)).size,11);
const temp = await mkdtemp(join(tmpdir(),'ege11-statements-'));
const singleFile = join(temp,'statements.html');
await copyFile(path,singleFile);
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
  let refuseCurrent = true;
  await context.route(/^https?:\/\//,async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin===host){
      if(url.pathname.endsWith('.js')) requests.push(url.pathname);
      return route.continue();
    }
    if(url.hostname!=='script.google.com' || !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)) return route.abort();
    if(req.method()==='GET'){
      assert.equal(url.searchParams.get('action'),'validateStudent');
      const cb=url.searchParams.get('callback'), entered=url.searchParams.get('code');
      assert.match(cb,/^pvz11_\d+_\w+$/);
      auth.push(entered);
      const response=entered===code?{ok:true,student:{studentId,studentName:'<Ученик теста>'}}:
        {ok:false,message:'Тестовый отказ по коду'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(response)+');'});
    }
    assert.equal(req.method(),'POST');
    assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();
    posts.push(payload);
    const response=refuseCurrent && ![historical.eventId,stillFlat.eventId].includes(payload.eventId)
      ? {ok:false,error:'Тестовый отказ записи'}
      : {ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(response)});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(String(err)));
  const queue=k=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),k);
  await page.goto(host+'/'+path);
  await page.locator('#start:not(.hidden)').waitFor();
  assert(await page.locator('#begin').isHidden(),'cold anonymous load must not enter the game');
  assert.deepEqual(posts,[]);
  await page.locator('#code').fill('bad-code');
  await page.locator('#code').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#err').textContent==='Тестовый отказ по коду');
  await page.evaluate(({key,scopedKey,rows,dup})=>{
    localStorage.setItem(key,JSON.stringify(rows));
    localStorage.setItem(scopedKey,JSON.stringify([{payload:dup,playerKey:''}]));
  },{key,scopedKey,rows:[historical,...others,stillFlat],dup:historical});
  await page.locator('#code').fill('  '+code.toLowerCase()+'  ');
  await page.locator('#check').click();
  await page.locator('#begin').waitFor();
  assert.equal(await page.locator('#known b').textContent(),'<Ученик теста>');
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[historical,stillFlat]);
  assert.deepEqual(await queue(key),others);
  assert.deepEqual(auth,['BAD-CODE',code]);
  for(const name of ['personal-game-results','platform-data','realtime-result-queue'])
    assert(requests.includes('/shared/interactive/v1/'+name+'.js'));
  console.log('ГАЗОН ГРАФИКОВ: no guest entry, exact fixture auth, and one-time scoped recovery of historical attempts passed');

  await page.locator('#begin').click();
  assert.equal(await page.locator('#user').textContent(),'<Ученик теста>');
  for(let n=0;n<tasks.length;n++){
    const task=tasks[n];
    const good=n>=5;
    await page.waitForFunction(count=>document.querySelector('#count').textContent===count,(n+1)+' / 20');
    assert.equal(await page.locator('#proto').textContent(),task.p);
    assert.equal(await page.locator('#question').textContent(),task.q);
    const answers=page.locator('.ans');
    assert.deepEqual(await answers.allTextContents(),task.c);
    assert.equal(await page.locator('#graph path').count(),task.f.length);
    await answers.nth(good?task.a:(task.a+1)%task.c.length).click();
    assert.equal(await page.locator('.ans:disabled').count(),task.c.length);
    assert.equal(await page.locator('.ans.correct').count(),1);
    assert.equal(await page.locator('.ans.wrong').count(),good?0:1);
    assert.match(await page.locator('#explain.show b').textContent(),good?/Верно!/:/Неверно./);
    assert((await page.locator('#explain.show').textContent()).includes(task.e));
    if(n===5) assert.equal(await page.locator('#mowers .off').count(),5,'fifth mistake does not end the game');
    await page.locator('#explain.show .next').click();
  }
  await page.locator('#result:not(.hidden)').waitFor();
  assert.equal(await page.locator('#result #rs').textContent(),'15/20');
  assert.equal(await page.locator('#result #rp').textContent(),'75%');
  assert.match(await page.locator('#result #weak').textContent(),/Линейная функция.*Обратная пропорциональность.*Показательная функция/);
  await page.waitForFunction(()=>document.querySelector('#send').textContent.includes('сохранён в браузере'));
  assert.equal(posts.length,3);
  const event=posts[2];
  assert.deepEqual(Object.keys(event).sort(),Object.keys(historical).sort());
  assert.deepEqual({...event,eventId:historical.eventId,testDate:historical.testDate,durationSeconds:historical.durationSeconds},
    {...historical,scorePercent:75});
  assert(event.eventId && event.eventId!==historical.eventId);
  assert.equal(new Date(event.testDate).toISOString(),event.testDate);
  assert(event.durationSeconds>0 && Number.isInteger(event.durationSeconds));
  assert.deepEqual(await queue(scopedKey),[{payload:event,playerKey:''}]);
  assert.deepEqual(await queue(key),others);
  await page.locator('#again').click();
  assert.equal(await page.locator('#count').textContent(),'1 / 20');
  assert.equal(await page.locator('#score').textContent(),'Верно: 0');
  assert.equal(await page.locator('#mowers .off').count(),0);
  refuseCurrent=false;
  await page.reload();
  await page.locator('#begin').waitFor();
  assert.equal(await page.locator('#known').textContent(),'Ученик: <Ученик теста> · код '+code);
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[historical,stillFlat,event,event]);
  assert.deepEqual(await queue(key),others);
  assert.equal(auth.length,2);
  assert.deepEqual(errors,[]);
  await context.close();

  const offline=await browser.newContext({viewport:{width:390,height:844},offline:true});
  const external=[], localErrors=[];
  await offline.route(/^https?:\/\//,route=>{external.push(route.request().url());return route.abort()});
  await offline.addInitScript(({studentId,code})=>{
    localStorage.setItem('egeStudentId',studentId);
    localStorage.setItem('egeStudentCode',code);
  },{studentId,code});
  const fromDisk=await offline.newPage();
  fromDisk.on('pageerror',err=>localErrors.push(String(err)));
  await fromDisk.goto(pathToFileURL(singleFile).href);
  await fromDisk.locator('#begin').click();
  assert.equal(await fromDisk.locator('#graph path').count(),tasks[0].f.length);
  assert.equal(await fromDisk.locator('#known b').textContent(),'Ученик');
  await fromDisk.locator('.ans').nth(tasks[0].a).click();
  await fromDisk.locator('#explain.show .next').click();
  await fromDisk.waitForFunction(()=>document.querySelector('#count').textContent==='2 / 20');
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('ГАЗОН ГРАФИКОВ: 20 questions, 11 prototypes, no early loss, 75%, stable task-11 retry, portable mobile HTML passed');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
