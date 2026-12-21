import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

const {chromium} = createRequire(import.meta.url)('playwright');
const pagePath = 'EGA/12/formula.html';
const testId = 'EGE-12-ANGRY-DERIVATIVES-30';
const key = 'egePendingTestResults';
const studentId = 'fixture-ege12-one';
const schoolCode = 'SYN-EGE12-ONE';
const migratedKey = key + ':' + testId + ':' + studentId;
const sibling = {action:'submitTest',eventId:'other-game',testId:'ANOTHER-EGE-GAME',studentId};
const otherStudent = {action:'submitTest',eventId:'other-student',testId,studentId:'fixture-ege12-two'};
const legacy = {action:'submitTest',eventId:'old-ege12-result',testId,studentId,
  taskNumber:12,scorePercent:87,durationSeconds:61,schemaVersion:1};
const untouchedLegacy = {...legacy,eventId:'old-ege12-noncopied',scorePercent:80};
const unrelatedRows = [sibling,otherStudent,null,'unknown historical value',{...legacy,eventId:null}];
const temp = await mkdtemp(join(tmpdir(), 'ege12-runtime-'));
const singleFile = join(temp, 'formula.html');
await copyFile(pagePath, singleFile);
const html = await readFile(pagePath, 'utf8');
const bank = [...html.matchAll(/\{q:("(?:[^"\\]|\\.)*"), o:(\[.*?\]), c:(\d), h:/g)]
  .map(([,q,options,correct]) => [JSON.parse(q),JSON.parse(options)[Number(correct)]]);
assert.equal(bank.length, 30);
assert.deepEqual(bank[0], ['f(x) = x⁵', '5x⁴']);

const localOrigin = createServer(async (req,res) => {
  const name = new URL(req.url,'http://127.0.0.1').pathname.slice(1);
  if(name !== pagePath && !/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(name ?? '')){
    res.writeHead(404).end();
    return;
  }
  try {
    res.writeHead(200, {'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'})
      .end(await readFile(resolve(name)));
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok,reject)=>localOrigin.once('error',reject).listen(0,'127.0.0.1',ok));
const host = 'http://127.0.0.1:' + localOrigin.address().port;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const posts = [], validations = [], requestedModules = [], pageErrors = [];
  let refuseCurrent = true;
  await ctx.route(/^https?:\/\//, async route => {
    const req = route.request(), url = new URL(req.url());
    if(url.origin === host){
      if(url.pathname.endsWith('.js')) requestedModules.push(url.pathname);
      return route.continue();
    }
    if(url.hostname !== 'script.google.com') return route.abort();
    if(req.method() === 'GET'){
      assert.equal(url.searchParams.get('action'), 'validateStudent');
      const code = url.searchParams.get('code'), cb = url.searchParams.get('callback');
      assert.match(cb, /^__egeStudent_\d+_\w+$/);
      validations.push(code);
      const data = code === schoolCode
        ? {ok:true,result:{studentId,studentName:'Тестовый профиль'}}
        : {ok:false,error:'Тестовый код отклонён'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(data)+');'});
    }
    assert.equal(req.method(), 'POST');
    assert.match(req.headers()['content-type'], /^text\/plain/i);
    const payload = req.postDataJSON();
    posts.push(payload);
    const receipt = refuseCurrent && ![legacy.eventId,untouchedLegacy.eventId].includes(payload.eventId)
      ? {ok:false,error:'Тестовое сохранение временно отклонено'}
      : {ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(receipt)});
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', e => pageErrors.push(String(e)));
  const queue = (k = key) => page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'), k);
  await page.goto(host + '/' + pagePath + '?code=SYN-EGE12-BAD');
  await page.waitForFunction(()=>document.querySelector('#authMessage')?.textContent === 'Тестовый код отклонён');
  console.log('ЕГЭ №12: code refusal on hosted URL passed');
  // Simulate reload after copy succeeded but before the old entry was removed.
  await page.evaluate(({key, rows, migratedKey, legacy})=>{
    localStorage.setItem(key,JSON.stringify(rows));
    localStorage.setItem(migratedKey,JSON.stringify([{payload:legacy,playerKey:''}]));
  }, {key,rows:[legacy,...unrelatedRows,untouchedLegacy],migratedKey,legacy});
  await page.locator('#studentCode').fill(schoolCode);
  await page.locator('#loginBtn').click();
  await page.locator('#startModal.open').waitFor();
  assert.equal(await page.locator('#startStudentName').textContent(),'Тестовый профиль');
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,migratedKey);
  assert.deepEqual(posts,[legacy,untouchedLegacy]);
  assert.deepEqual(await queue(),unrelatedRows);
  assert.deepEqual(validations,['SYN-EGE12-BAD',schoolCode]);
  assert(requestedModules.includes('/shared/interactive/v1/platform-data.js'));
  assert(requestedModules.includes('/shared/interactive/v1/realtime-result-queue.js'));
  assert(!requestedModules.some(name => name.includes('firebase')));
  console.log('ЕГЭ №12: normal and interrupted queue moves delivered exactly once each; sibling unaffected');
  // Drop the URL-code deep link before reload, just as a plain return visit.
  await page.evaluate(()=>history.replaceState(null,'',location.pathname));
  await page.clock.install();
  await page.locator('#startGame').click();
  await page.locator('#opts').getByRole('button',{name:'x⁴',exact:true}).click();
  await page.clock.runFor(1000);
  assert.match(await page.locator('#score').textContent(),/✘ 1/);
  for (const [q,correct] of bank) {
    assert.equal(await page.locator('#qtext').textContent(),q);
    await page.locator('#opts').getByRole('button',{name:correct,exact:true}).click();
    await page.clock.runFor(2300);
  }
  assert.equal(await page.locator('#fPct').textContent(),'97%');
  await page.locator('#saveStatus.savepending').waitFor();
  assert.equal(posts.length,3);
  const completed = posts[2];
  assert.equal(completed.studentId,studentId);
  assert.equal(completed.scorePercent,97);
  assert.equal(completed.testId,testId);
  assert.equal(completed.action,'submitTest');
  assert.equal(completed.schemaVersion,1);
  assert.equal(completed.taskNumber,12);
  assert(/^[a-z0-9-]+$/i.test(completed.eventId));
  assert.deepEqual(await queue(),unrelatedRows,'a sibling legacy flusher sees neither new event nor current retry');
  assert.deepEqual(await queue(migratedKey),[{payload:completed,playerKey:''}]);
  console.log('ЕГЭ №12: all 30 answers; false HTTP-200 receipt retained in isolated outbox');
  refuseCurrent = false;
  await page.reload();
  await page.locator('#startModal.open').waitFor();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,migratedKey);
  assert.deepEqual(posts,[legacy,untouchedLegacy,completed,completed]);
  assert.deepEqual(await queue(),unrelatedRows);
  assert.equal(validations.length,2,'return visit must use the existing saved identity');
  assert.deepEqual(pageErrors,[]);
  await ctx.close();

  const downloaded = await browser.newContext({viewport:{width:390,height:844},offline:true});
  const unexpected = [];
  await downloaded.route(/^https?:\/\//,route=>{
    if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(new URL(route.request().url()).hostname)){
      unexpected.push(route.request().url());
    }
    return route.abort();
  });
  await downloaded.addInitScript(({studentId,schoolCode})=>{
    localStorage.setItem('egeStudentId',studentId);
    localStorage.setItem('egeStudentName','Скачанный профиль');
    localStorage.setItem('egeStudentCode',schoolCode);
  },{studentId,schoolCode});
  const offline = await downloaded.newPage();
  const offlineErrors = [];
  offline.on('pageerror', e => offlineErrors.push(String(e)));
  await offline.goto(pathToFileURL(singleFile).href);
  await offline.locator('#startModal.open').waitFor();
  await offline.locator('#startGame').click();
  assert.equal(await offline.locator('#qtext').textContent(),bank[0][0]);
  await offline.locator('#hintBtn').click();
  assert.match(await offline.locator('#hintBox').textContent(),/n·x/);
  await offline.locator('#opts').getByRole('button',{name:bank[0][1],exact:true}).click();
  await offline.waitForFunction(q=>document.querySelector('#qtext')?.textContent === q,bank[1][0]);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(offlineErrors,[]);
  await downloaded.close();
  console.log('ЕГЭ №12 formula: hosted canonical modules, GAS contract, receipt retry and flat queue coexistence; downloaded one-file gameplay without network passed.');
} finally {
  await browser.close();
  localOrigin.closeAllConnections();
  await new Promise(ok=>localOrigin.close(ok));
  await rm(temp,{recursive:true,force:true});
}
