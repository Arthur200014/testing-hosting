import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

const {chromium} = createRequire(import.meta.url)('playwright');
const path = 'EGA/12/выбрать утверждение.html';
const key = 'egePendingTestResults';
const testId = 'EGE-12-THREE-TOWERS-PROTOTYPES-5-7';
const studentId = 'fixture-towers-original';
const code = 'Fixture-Towers-Original';
const alternateId = 'fixture-towers-alternate';
const alternateCode = 'Fixture-Towers-Alternate';
const scopedKey = key + ':' + testId + ':' + studentId;
const historical = {action:'submitTest',eventId:'towers-old',studentId,testId,testDate:'2025-12-28',
  topicId:'task-12',topicName:'Экстремумы: сложные прототипы',taskNumber:12,scorePercent:83,durationSeconds:31,schemaVersion:1};
const stillFlat = {...historical,eventId:'towers-flat'};
const others = [{...historical,eventId:'another-game',testId:'EGE-12-ANGRY-DERIVATIVES-30'},
  {...historical,eventId:'unclaimed-student',studentId:'unclaimed-fixture'},null,'previous malformed row'];
const raw = await readFile(path,'utf8');
const bank = raw.slice(raw.indexOf('const towerNames='),raw.indexOf('function uuid()'));
function chooseRandomSequence() {
  let state=1484776621;
  Math.random=()=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  };
}
const tasks=JSON.parse(runInNewContext('('+chooseRandomSequence.toString()+')();\n'+bank+'\nJSON.stringify(buildQuestions());',{}, {timeout:1000}));
assert.equal(tasks.length,12);
assert.deepEqual(tasks.map(t=>t.tower),[0,0,0,0,1,1,1,1,2,2,2,2]);
const temp = await mkdtemp(join(tmpdir(),'ege12-towers-'));
const singleFile = join(temp,'towers.html');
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
const href = host+'/'+encodeURI(path);
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({reducedMotion:'reduce',timezoneId:'Europe/Moscow'});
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
      assert.match(cb,/^egeValidate_\d+_\w+$/);
      auth.push(entered);
      const response=entered===code?{ok:true,data:{id:studentId,fullName:'Вымышленный первый ученик'}}:
        entered===alternateCode?{ok:true,student:{studentId:alternateId,studentName:'Вымышленный второй ученик'}}:
          {valid:false,message:'Тестовый отказ по коду'};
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
  await page.goto(href);
  await page.locator('#loginForm').waitFor();
  assert.equal(await page.locator('#startBtn').count(),0);
  const oldRows=[historical,...others,stillFlat];
  await page.evaluate(({key,scopedKey,oldRows,historical})=>{
    localStorage.setItem('egeStudentId',historical.studentId);
    localStorage.setItem('egeStudentName','Старое непроверенное имя');
    localStorage.removeItem('egeStudentCode');
    localStorage.setItem(key,JSON.stringify(oldRows));
    localStorage.setItem(scopedKey,JSON.stringify([{payload:historical,playerKey:''}]));
  },{key,scopedKey,oldRows,historical});
  await page.goto(href+'?code=wrong-fixture');
  await page.waitForFunction(()=>document.querySelector('#loginStatus')?.textContent==='Тестовый отказ по коду');
  await page.goto(href);
  await page.locator('#loginForm').waitFor();
  assert(await page.locator('#studentBox').isHidden());
  assert.equal(await page.locator('#startBtn').count(),0,'bare local ID must not re-open the old player');
  assert.deepEqual(posts,[]);
  assert.deepEqual(await queue(key),oldRows);
  await page.locator('#codeInput').fill('  '+alternateCode+'  ');
  await page.locator('#loginBtn').click();
  await page.locator('#startBtn').waitFor();
  assert.equal(await page.locator('#studentName').textContent(),'Вымышленный второй ученик');
  assert.deepEqual(await queue(key),oldRows);
  assert.deepEqual(await queue(scopedKey),[{payload:historical,playerKey:''}]);
  assert.deepEqual(posts,[]);
  await page.locator('#switchBtn').click();
  await page.locator('#loginForm').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('egeStudentId')),null);
  await page.goto(href+'?code='+encodeURIComponent(code));
  await page.locator('#startBtn').waitFor();
  assert.equal(await page.locator('#studentName').textContent(),'Вымышленный первый ученик');
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[historical,stillFlat]);
  assert.deepEqual(await queue(key),others);
  assert.deepEqual(auth,['wrong-fixture',alternateCode,code]);
  for(const name of ['personal-game-results','platform-data','realtime-result-queue'])
    assert(requests.includes('/shared/interactive/v1/'+name+'.js'));
  console.log('Штурм трёх башен: stale ID prompts, another verified student has no access to pending events, original verified student retries each once');

  await page.evaluate(()=>history.replaceState(null,'',location.pathname));
  await page.clock.install({time:new Date('2026-01-01T22:30:00Z')});
  await page.evaluate(chooseRandomSequence);
  await page.locator('#muteBtn').click();
  await page.locator('#startBtn').click();
  assert(await page.locator('#switchBtn').isDisabled());
  for(let n=0;n<tasks.length;n++){
    const task=tasks[n];
    await page.waitForFunction(counter=>document.querySelector('#counter').textContent===counter,(n+1)+' / 12');
    assert.equal(await page.locator('.proto').textContent(),task.proto);
    assert.equal(await page.locator('.tower.active').getAttribute('data-tower'),String(task.tower));
    assert.equal(await page.locator('.tower.active .brick.gone').count(),n%4);
    for(let i=0;i<task.stages.length;i++){
      const stage=task.stages[i],wrong=n===0&&i===1;
      assert.equal(await page.locator('.prompt').textContent(),stage.prompt);
      assert.deepEqual(await page.locator('[data-value]').evaluateAll(choices=>choices.map(b=>b.dataset.value)),stage.options.map(o=>o.id));
      const answer=wrong?stage.options.find(o=>o.id!==stage.answer).id:stage.answer;
      const button=page.locator('[data-value="'+answer+'"]');
      if(n===4 && stage.kind==='lane'){
        const source=await page.locator('#iceBird').boundingBox(),target=await button.boundingBox();
        await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
        await page.mouse.down();
        await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:4});
        await page.mouse.up();
      }else await button.click();
      assert(await page.locator('#feedback.'+(wrong?'bad':'good')).isVisible());
      await page.clock.runFor(i===0?1100:(n%4===3?2600:2000));
    }
  }
  await page.locator('.result').waitFor();
  assert.equal(await page.locator('.score b').textContent(),'92%');
  assert.equal(await page.locator('.stats .stat b').first().textContent(),'11 из 12');
  await page.waitForFunction(()=>document.querySelector('#saveStatus')?.textContent.includes('сохранён на устройстве'));
  assert.equal(posts.length,3);
  const event=posts[2];
  assert.deepEqual(Object.keys(event).sort(),Object.keys(historical).sort());
  assert.deepEqual({...event,eventId:historical.eventId,durationSeconds:historical.durationSeconds},
    {...historical,scorePercent:92,testDate:'2026-01-02'});
  assert(event.eventId && event.eventId!==historical.eventId);
  assert(event.durationSeconds>0 && Number.isInteger(event.durationSeconds));
  assert.deepEqual(await queue(scopedKey),[{payload:event,playerKey:''}]);
  assert.deepEqual(await queue(key),others);
  refuseCurrent=false;
  await page.reload();
  await page.locator('#startBtn').waitFor();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[historical,stillFlat,event,event]);
  assert.deepEqual(await queue(key),others);
  assert.equal(auth.length,3);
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
  await fromDisk.clock.install();
  await fromDisk.locator('#muteBtn').click();
  await fromDisk.locator('#startBtn').click();
  assert.match(await fromDisk.locator('.proto').textContent(),/^Прототип 5/);
  await fromDisk.locator('[data-value="ok"]').click();
  await fromDisk.clock.runFor(1100);
  assert.match(await fromDisk.locator('.prompt').textContent(),/^Шаг 2/);
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('Штурм трёх башен: 12 attacks/24 steps, drag action, 92%, Moscow local date, stable retry and portable mobile HTML passed');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
