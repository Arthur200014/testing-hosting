import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
const {chromium} = createRequire(import.meta.url)('playwright');

const file = 'EGA/9/флэшбэк6.html';
const raw = await readFile(file,'utf8');
const bank = raw.slice(raw.indexOf('const QUESTIONS='),raw.indexOf('let STUDENT='));
const questions = JSON.parse(runInNewContext(bank+'\nJSON.stringify(QUESTIONS);',{}, {timeout:1000}));
assert.equal(questions.length,10);
assert(questions.every(q=>q.options.includes(q.answer)));
const mixed = 'egePendingTestResults';
const testId = 'EGE-06-PODVODNYI-BLITZ-MIX';
const studentId = 'fictional-ege9-blitz-alfa';
const code = 'FAKE-EGE9-ALFA', codeB = 'FAKE-EGE9-BETA';
const scoped = mixed+':'+testId+':'+studentId;
const prior = {action:'submitTest',eventId:'legacy-alfa',studentId,testId,
  taskNumber:6,scorePercent:20,durationSeconds:19,testDate:'2026-01-03',schemaVersion:1};
const unrelated = [{...prior,eventId:'other-game',testId:'fake-other'},
  {...prior,eventId:'other-student',studentId:'other-fictional'},null];
const server = createServer(async (req,res)=>{
  const path = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file && !/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path)) return res.writeHead(404).end();
  try {
    const body = await readFile(resolve(path));
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const host = 'http://127.0.0.1:'+server.address().port;
const temp = await mkdtemp(join(tmpdir(),'ege9-bubble-'));
const standalone=join(temp,'solo.html');
await copyFile(file,standalone);
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({timezoneId:'Europe/Moscow',viewport:{width:1280,height:840}});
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
      assert.match(cb,/^__ege9_\d+_\w+$/);
      auth.push(entered);
      const response=entered===code?{ok:true,studentId,studentName:'Тест Альфа'}:
        entered===codeB?{ok:true,studentId:'fictional-ege9-blitz-beta',studentName:'Тест Бета'}:
        {ok:false,error:'Тестовый отказ по коду'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(response)+');'});
    }
    assert.equal(req.method(),'POST');
    assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();
    posts.push(payload);
    const answer=refuse && payload.eventId!==prior.eventId
      ? {ok:false,error:'Тестовый отказ записи'}
      : {ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(String(err)));
  const queue=k=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),k);
  await page.goto(host+'/'+file+'?code=WRONG-FIXTURE');
  await page.getByText('Тестовый отказ по коду').waitFor();
  await page.evaluate(({mixed,scoped,prior,unrelated,studentId})=>{
    localStorage.setItem('egeStudentId',studentId);
    localStorage.setItem('egeStudentName','Старый ID без кода');
    localStorage.removeItem('egeStudentCode');
    localStorage.setItem(mixed,JSON.stringify([prior,...unrelated]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{mixed,scoped,prior,unrelated,studentId});
  await page.goto(host+'/'+file);
  await page.locator('#loginScreen:not(.hidden)').waitFor();
  assert(await page.locator('#startScreen').isHidden());
  assert.deepEqual(posts,[]);
  await page.locator('#studentCode').fill(codeB.toLowerCase());
  await page.locator('#loginBtn').click();
  await page.locator('#studentName').getByText('Тест Бета',{exact:true}).waitFor();
  assert.deepEqual(posts,[]);
  assert.deepEqual(await queue(mixed),[prior,...unrelated]);
  await page.locator('#changeStudentBtn').click();
  await page.locator('#studentCode').fill(code);
  await page.locator('#studentCode').press('Enter');
  await page.locator('#studentName').getByText('Тест Альфа',{exact:true}).waitFor();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scoped);
  assert.deepEqual(posts,[prior]);
  assert.deepEqual(await queue(mixed),unrelated);
  assert.deepEqual(auth,['WRONG-FIXTURE',codeB,code]);
  assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(requests.includes('/shared/interactive/v1/platform-data.js'));
  assert(!requests.some(p=>p.includes('firebase')));
  console.log('Подводный блиц: учтён исторический результат, не выполнена отправка без кода или за другого ученика');

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));
  await page.locator('#startBtn').click();
  const button = value => page.getByRole('button',{name:'Иголка: '+value,exact:true});
  for(let i=0;i<questions.length;i++){
    const q=questions[i];
    await page.waitForFunction(text=>document.getElementById('questionCount').textContent===text,`${i+1} из 10`);
    await page.locator('#problemBubble:not(.hidden)').waitFor();
    assert.equal(await page.locator('#prototype').textContent(),q.prototype);
    if(i===0){
      await page.locator('#hintBtn').click();
      await page.locator('#hintBox.show').waitFor();
      await button(q.options.find(x=>x!==q.answer)).press('Enter');
      await page.getByText('Эта иголка не подходит — пузырь не лопнул').waitFor();
      const bounds=await button(q.answer).boundingBox(), target=await page.locator('#problemBubble').boundingBox();
      assert(bounds && target);
      await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
      await page.mouse.down();
      await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:10});
      await page.mouse.up();
    }else{
      await button(q.answer).press('Enter');
    }
    await page.locator('#problemBubble.pop').waitFor();
  }
  await page.locator('#finishScreen:not(.hidden)').waitFor();
  await page.locator('#saveStatus.queued').waitFor();
  assert.equal(await page.locator('#finalCorrect').textContent(),'9/10');
  assert.equal(await page.locator('#finalPercent').textContent(),'90%');
  assert.equal(posts.length,2);
  const event=posts[1];
  assert.deepEqual(Object.keys(event).sort(),[
    'action','durationSeconds','eventId','schemaVersion','scorePercent','studentId','taskNumber','testDate',
    'testId','topicId','topicName'
  ].sort());
  assert.equal(event.testId,testId);
  assert.equal(event.topicId,'task-06');
  assert.equal(event.topicName,'Простейшие уравнения · микс прототипов');
  assert.equal(event.taskNumber,6);
  assert.equal(event.studentId,studentId);
  assert.equal(event.scorePercent,90);
  assert.equal(event.schemaVersion,1);
  assert.equal(event.testDate,'2026-01-03'); // Historic UTC date, already Jan 4 in Moscow.
  assert.match(event.eventId,/^EVT-TEST-/);
  assert(event.durationSeconds>0);
  assert.deepEqual(await queue(scoped),[{payload:event,playerKey:''}]);
  refuse=false;
  await page.reload();
  await page.locator('#startScreen:not(.hidden)').waitFor();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scoped);
  assert.deepEqual(posts,[prior,event,event]);
  assert.deepEqual(await queue(mixed),unrelated);
  assert.equal(auth.length,3);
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
  await fromDisk.goto(pathToFileURL(standalone).href);
  await fromDisk.locator('#startBtn').click();
  await fromDisk.getByRole('button',{name:'Иголка: '+questions[0].answer,exact:true}).press('Enter');
  await fromDisk.waitForFunction(()=>document.getElementById('questionCount').textContent==='2 из 10');
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('Подводный блиц: 10 вопросов, подсказка и перетаскивание, 90%, прежний формат, повтор с тем же ID, скачанный HTML без сети.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
