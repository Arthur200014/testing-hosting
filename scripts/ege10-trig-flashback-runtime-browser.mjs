import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

const {chromium} = createRequire(import.meta.url)('playwright');
const path = 'EGA/10/флэшбэк7.html';
const key = 'egePendingTestResults';
const testId = 'EGE-07-TRIGONOMANIYA-PRIVEDENIE-DVOINOI-UGOL';
const studentId = 'fictional-ege10-trig-student';
const code = 'FAKE-EGE10-TRIG';
const scopedKey = key + ':' + testId + ':' + studentId;
const payloadBase = {action:'submitTest',testId,studentId,taskNumber:7,scorePercent:85,durationSeconds:31,schemaVersion:1};
const old = {...payloadBase,eventId:'already-copied'};
const fresh = {...payloadBase,eventId:'still-flat'};
const unrelated = [{...payloadBase,eventId:'other-game',testId:'EGE-12-ANGRY-DERIVATIVES-30'},
  {...payloadBase,eventId:'other-student',studentId:'unrelated-fictional-student'},null,'broken historical value'];
const temp = await mkdtemp(join(tmpdir(),'ege10-trig-'));
const singleFile = join(temp,'trig.html');
await copyFile(path,singleFile);
const raw=await readFile(path,'utf8');
const startBank=raw.indexOf('const GAME =');
const endBank=raw.indexOf('/* ===== СЛУЧАЙНЫЙ ПОСЛЕДОВАТЕЛЬНЫЙ МАРШРУТ',startBank);
assert(startBank>=0 && endBank>startBank);
const bank=JSON.parse(runInNewContext(raw.slice(startBank,endBank)+'\nJSON.stringify(GAME);',{},{timeout:1000}));
const sectionLabels={
  reduction:'Формулы приведения',
  sine:'Синус двойного угла',
  cosine:'Косинус двойного угла'
};
const answerKey=new Map();
for(const [section,{tasks}] of Object.entries(bank)) {
  assert.equal(tasks.length,10,section);
  for(const entry of tasks){
    const key=[sectionLabels[section],entry.expr,entry.task].join('|');
    assert(!answerKey.has(key),'ambiguous question key '+key);
    assert.equal(entry.o.filter(option=>option.pick===true).length,1);
    answerKey.set(key,entry.o.find(option=>option.pick===true).t);
  }
}
assert.equal(answerKey.size,30);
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
      assert.match(cb,/^__egeTrig7_\d+_\w+$/);
      auth.push(entered);
      const response=entered===code?{ok:true,result:{studentId,studentName:'Вымышленный профиль'}}:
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
  await page.locator('#authScreen:not(.hidden)').waitFor();
  assert(await page.locator('#startScreen').isHidden(),'cold anonymous load must not enter the game');
  assert.deepEqual(posts,[]);
  await page.goto(host+'/'+path+'?code=WRONG-FIXTURE');
  await page.waitForFunction(()=>document.querySelector('#authError')?.textContent==='Тестовый отказ по коду');
  await page.evaluate(({key,scopedKey,rows,old})=>{
    localStorage.setItem(key,JSON.stringify(rows));
    localStorage.setItem(scopedKey,JSON.stringify([{payload:old,playerKey:''}]));
  },{key,scopedKey,rows:[old,...unrelated,fresh],old});
  await page.locator('#studentCode').fill(code);
  await page.locator('#loginBtn').click();
  await page.waitForFunction(()=>document.querySelector('#studentName')?.textContent==='👤 Вымышленный профиль' && document.querySelector('#authScreen')?.classList.contains('hidden'));
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[old,fresh]);
  assert.deepEqual(await queue(key),unrelated);
  assert.deepEqual(auth,['WRONG-FIXTURE',code]);
  assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(requests.includes('/shared/interactive/v1/platform-data.js'));
  assert(requests.includes('/shared/interactive/v1/realtime-result-queue.js'));
  assert(!requests.some(p=>p.includes('firebase')));
  console.log('Флэшбэк №7: no guest route, code aliases, scoped legacy transfer and no Firebase dependency passed');

  await page.evaluate(()=>history.replaceState(null,'',location.pathname));
  await page.locator('#startGameBtn').click();
  const counts={};
  const seen=new Set();
  for(let n=1;n<=20;n++){
    const title=await page.locator('.qcard .qnum').textContent();
    const [position,label]=title.trim().split(' · ');
    assert.equal(position,'№ '+n+' из 20');
    const expr=await page.locator('.qcard .qexpr .big').innerHTML();
    const task=await page.locator('.qcard .qtask').innerHTML();
    const key=[label,expr,task].join('|');
    const answer=answerKey.get(key);
    assert.ok(answer,'unknown question '+key);
    assert(!seen.has(key),'repeated question '+key);
    seen.add(key);
    counts[label]=(counts[label]??0)+1;
    const options=page.locator('.qcard .opts');
    if(n===1){
      const other=(await options.getByRole('button').allTextContents()).filter(text=>text!==answer);
      await options.getByRole('button',{name:other[0],exact:true}).click();
      await options.getByRole('button',{name:other[1],exact:true}).click();
      assert.equal(await options.locator('.wrong.locked').count(),2);
      assert(await page.locator('.qcard .sequential-next').isHidden(),'incorrect answers must not advance');
    }
    await options.getByRole('button',{name:answer,exact:true}).click();
    assert.equal(await options.locator('.correct').count(),1);
    assert(await page.locator('.qcard .why.show').isVisible());
    await page.locator('.qcard .sequential-next button').click();
  }
  assert.deepEqual(counts,{[sectionLabels.reduction]:7,[sectionLabels.sine]:7,[sectionLabels.cosine]:6});
  await page.locator('#saveStatus.offline').waitFor();
  assert.equal(await page.locator('#resultCorrect').textContent(),'19 / 20');
  assert.equal(await page.locator('#resultPercent').textContent(),'95%');
  assert.equal(posts.length,3);
  const event=posts[2];
  assert.deepEqual(Object.keys(event).sort(),[
    'action','durationSeconds','eventId','schemaVersion','scorePercent','studentId','taskNumber','testDate',
    'testId','topicId','topicName'
  ].sort());
  assert.equal(event.testId,testId);
  assert.equal(event.topicId,'task-07');
  assert.equal(event.topicName,'Тригонометрия: формулы приведения и двойного угла');
  assert.equal(event.taskNumber,7);
  assert.equal(event.studentId,studentId);
  assert.equal(event.scorePercent,95);
  assert.equal(event.schemaVersion,1);
  assert(event.eventId);
  assert.deepEqual(await queue(scopedKey),[{payload:event,playerKey:''}]);
  assert.deepEqual(await queue(key),unrelated);
  refuse=false;
  await page.reload();
  await page.locator('#startScreen:not(.hidden)').waitFor();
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
  await fromDisk.locator('#startGameBtn').click();
  assert.equal(await fromDisk.locator('#studentName').textContent(),'👤 Ученик','legacy code+ID without name still restores');
  assert(await fromDisk.locator('.qcard .qnum').isVisible());
  await fromDisk.locator('.tab[data-page="p_theory"]').click();
  const priorRay=await fromDisk.locator('#ray').getAttribute('x2');
  await fromDisk.locator('#angleBtns').getByRole('button',{name:'300°',exact:true}).click();
  assert.match(await fromDisk.locator('#circQuarter').textContent(),/300°.*IV/);
  assert.notEqual(await fromDisk.locator('#ray').getAttribute('x2'),priorRay);
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('Флэшбэк №7: all 20 cards, 7/7/6 mix, first-try scoring 95%, stable task-07 payload, retry, and standalone offline theory/game passed.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
