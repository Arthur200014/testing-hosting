import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {copyFile, mkdtemp, readFile, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
const {chromium} = createRequire(import.meta.url)('playwright');

const file = 'EGA/12/найди ошибку.html';
const raw = await readFile(file, 'utf8');
const helper = raw.slice(raw.indexOf('const ri='),raw.indexOf('function birdSvg'));
const bank = raw.slice(raw.indexOf('function wrongify'), raw.indexOf('\nfunction buildErrorTasks('));
const baselineBank = raw.slice(raw.indexOf('function buildBasicErrorTasks()'), raw.indexOf('\nfunction buildErrorTasks('));
assert.equal(createHash('sha256').update(baselineBank).digest('hex'),
  'feaa39497e0550d026aa304e18fb49be53874e42bf66faf27f54527e1078eb0b');
function gameRandom(seed) {
  let x = seed;
  return () => (x = (Math.imul(x,1664525) + 1013904223) >>> 0) / 4294967296;
}
const seed = 12042026;
const math = Object.create(Math);
math.random = gameRandom(seed);
const tasks = JSON.parse(runInNewContext(helper + bank + '\nJSON.stringify(buildBasicErrorTasks());', {Math:math}, {timeout:1000}));
assert.equal(tasks.length, 20);
assert.equal(new Set(tasks.map(q=>q.proto)).size,4);
assert(tasks.every(q=>q.steps.length===4 && q.badIndex>=0 && q.badIndex<4));

const mixed = 'egePendingTestResults', testId = 'EGE-12-FIND-FIRST-ERROR-PROTOTYPES-1-4';
const studentId = 'fictional-first-error-alpha', otherId = 'fictional-first-error-beta';
const code = 'FAKE-EGE12-ALPHA', otherCode = 'FAKE-EGE12-BETA';
const scoped = mixed + ':' + testId + ':' + studentId;
const prior = {action:'submitTest',eventId:'legacy-first-error-event',studentId,testId,testDate:'2026-01-02',
  topicId:'task-12',topicName:'Экстремумы: поиск ошибок в базовых прототипах',taskNumber:12,scorePercent:85,durationSeconds:31,schemaVersion:1};
const stillFlat = {...prior,eventId:'legacy-first-error-flat'};
const unrelated = [{...prior,eventId:'other-game',testId:'fake-other'}, {...prior,eventId:'other-pupil',studentId:otherId+'-different'},null];

const server = createServer(async (req,res)=>{
  const path = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file && !/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path)) return res.writeHead(404).end();
  try{
    const body = await readFile(resolve(path));
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const host = 'http://127.0.0.1:' + server.address().port;
const temp = await mkdtemp(join(tmpdir(),'ege12-first-error-'));
const standalone = join(temp,'first-error.html');
await copyFile(file,standalone);

let browser;
try{
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context = await browser.newContext({timezoneId:'Europe/Moscow',viewport:{width:1280,height:840},serviceWorkers:'block'});
  const posts=[], requests=[], auth=[], errors=[], unexpected=[];
  let refuseCurrent = true;
  await context.route(/^https?:\/\//, async route=>{
    const req = route.request(), url = new URL(req.url());
    if(url.origin===host){
      if(url.pathname.endsWith('.js')) requests.push(url.pathname);
      return route.continue();
    }
    if(url.hostname!=='script.google.com' || !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)){
      if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)) unexpected.push(url.hostname);
      return route.abort();
    }
    if(req.method()==='GET'){
      assert.equal(url.searchParams.get('action'),'validateStudent');
      const cb=url.searchParams.get('callback'), entered=url.searchParams.get('code');
      assert.match(cb,/^egeValidate_\d+_\w+$/);
      assert.equal(url.searchParams.has('_'),false);
      auth.push(entered);
      const response=entered===code?{ok:true,data:{id:studentId,fullName:'Тест Альфа'}}:
        entered===otherCode?{ok:true,student:{studentId:otherId,name:'Тест Бета'}}:
        {valid:false,message:'Тестовый отказ по коду'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(response)+');'});
    }
    assert.equal(req.method(),'POST');
    assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();
    posts.push(payload);
    const oldIds=[prior.eventId,stillFlat.eventId];
    const response=refuseCurrent && !oldIds.includes(payload.eventId)
      ? {ok:true,saved:true,eventId:'different-receipt'}
      : {ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(response)});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(String(err)));
  const queue=k=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),k);
  const login=async value=>{
    await page.locator('#codeInput:enabled').fill(value);
    await page.locator('#loginBtn').click();
  };
  await page.goto(host+'/'+encodeURI(file));
  await login('BAD-FIXTURE');
  await page.locator('#loginStatus').getByText('Тестовый отказ по коду',{exact:true}).waitFor();
  await page.evaluate(({mixed,scoped,prior,stillFlat,unrelated,studentId})=>{
    localStorage.setItem('egeStudentId',studentId);
    localStorage.setItem('egeStudentName','Старый ID без кода');
    localStorage.removeItem('egeStudentCode');
    localStorage.setItem(mixed,JSON.stringify([prior,stillFlat,...unrelated]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{mixed,scoped,prior,stillFlat,unrelated,studentId});
  await page.reload();
  await page.locator('#codeInput').waitFor();
  assert(await page.locator('#startBtn').isHidden());
  assert.deepEqual(posts,[]);
  await login(otherCode);
  await page.locator('#studentName').getByText('Тест Бета',{exact:true}).waitFor();
  assert.deepEqual(await queue(mixed),[prior,stillFlat,...unrelated]);
  assert.deepEqual(posts,[]);
  await page.locator('#switchBtn').click();
  await login('  '+code+'  ');
  await page.locator('#studentName').getByText('Тест Альфа',{exact:true}).waitFor();
  await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(auth,['BAD-FIXTURE',otherCode,code]);
  assert.deepEqual(await queue(mixed),unrelated);
  assert.deepEqual(posts,[prior,stillFlat]);
  assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(requests.includes('/shared/interactive/v1/platform-data.js'));

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));
  // Seed the existing random bank without altering code, answers, or timers.
  await page.evaluate('Math.random = (' + gameRandom.toString() + ')(' + seed + ')');
  await page.locator('#muteBtn').click();
  await page.locator('#startBtn').click();
  for(let n=0;n<tasks.length;n++){
    const q=tasks[n], right=n!==0 && n!==11;
    await page.locator('#counter').getByText((n+1)+' / 20',{exact:true}).waitFor();
    assert.equal(await page.locator('.proto').textContent(),q.proto);
    assert.equal(await page.locator('.formula').innerHTML(),q.problem);
    const steps=page.locator('.solution-step');
    assert.equal(await steps.count(),4);
    for(let i=0;i<4;i++) assert.equal(await steps.nth(i).locator('span').nth(1).innerHTML(),q.steps[i]);
    await steps.nth(right?q.badIndex:(q.badIndex+1)%4).click();
    assert.equal(await page.locator('.solution-step:disabled').count(),4);
    assert.equal(await page.locator('.correct-pick').count(),right?1:0);
    assert.equal(await page.locator('.wrong-pick').count(),right?0:1);
    if(!right) assert.equal(await page.locator('.solution-step.reveal').getAttribute('data-index'),String(q.badIndex));
    assert.equal(await page.locator('#feedback small').innerHTML(),q.explain);
  }
  await page.locator('.result .score').getByText('90%',{exact:true}).waitFor();
  await page.locator('#saveStatus').getByText(/результат сохранён на устройстве/).waitFor();
  assert.equal(await page.locator('.stat b').first().textContent(),'18 из 20');
  assert.equal(posts.length,3);
  const result=posts[2];
  assert.deepEqual(Object.keys(result).sort(),Object.keys(prior).sort());
  assert.deepEqual({...result,eventId:prior.eventId},{...prior,testDate:'2026-01-04',scorePercent:90,durationSeconds:1});
  assert(result.eventId && result.eventId!==prior.eventId);
  assert.deepEqual(await queue(scoped),[{payload:result,playerKey:''}]);
  await page.locator('#againBtn').click();
  await page.locator('#counter').getByText('1 / 20',{exact:true}).waitFor();
  assert.equal(await page.locator('#live').textContent(),'0');
  refuseCurrent=false;
  await page.reload();
  await page.locator('#studentName').getByText('Тест Альфа',{exact:true}).waitFor();
  await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(posts,[prior,stillFlat,result,result]);
  assert.deepEqual(await queue(mixed),unrelated);
  assert.equal(auth.length,3);

  const offline=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:390,height:844}});
  const diskRequests=[];
  await offline.route(/^https?:\/\//,route=>{diskRequests.push(new URL(route.request().url()).hostname);return route.abort()});
  await offline.addInitScript(({studentId,code})=>{
    localStorage.setItem('egeStudentId',studentId);
    localStorage.setItem('egeStudentName','Автономный ученик');
    localStorage.setItem('egeStudentCode',code);
  },{studentId,code});
  const disk=await offline.newPage();
  disk.on('pageerror',err=>errors.push(String(err)));
  await disk.goto(pathToFileURL(standalone).href);
  await disk.locator('#studentName').getByText('Автономный ученик',{exact:true}).waitFor();
  await disk.locator('#muteBtn').click();
  await disk.locator('#startBtn').click();
  await disk.locator('.solution-step').first().click();
  await disk.locator('#counter').getByText('2 / 20',{exact:true}).waitFor();
  assert(diskRequests.every(h=>['fonts.googleapis.com','fonts.gstatic.com'].includes(h)));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log('PASS EGE 12 first error: 20 problems, four prototypes, 18/20, local date, isolated identity/queue, exact receipt retry and offline HTML');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
