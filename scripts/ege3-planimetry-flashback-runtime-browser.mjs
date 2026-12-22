import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
const {chromium}=createRequire(import.meta.url)('playwright');

const file='EGA/3/флэшбэк1.html',raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('  const CHAPTERS='),raw.indexOf('  function svg('));
const drawings=raw.slice(raw.indexOf('  function svg('),raw.indexOf('  const S='));
assert.equal(createHash('sha256').update(bank).digest('hex'),'5da7b1e7ada7081f9692c75863e05ce9ab00cae8643b4c602d08ab00c96beea6');
assert.equal(createHash('sha256').update(drawings).digest('hex'),'8f538be806471f60a72ef5ca3ba4f170f2ef4dd821f70a94c830b75180633d74');
const tasks=JSON.parse(runInNewContext(bank.slice(0,bank.indexOf('  const dragonSVG='))+'\nJSON.stringify(TASKS);',{}, {timeout:1000}));
assert.equal(tasks.length,15);assert(tasks.every(t=>t.stages.length===3));assert.equal(new Set(tasks.map(q=>q.ch)).size,9);

const old='egePendingResultsV1',legacy='egePendingTestResults',testId='ege1-planimetry-island-flight-v1';
const studentId='fictional-islands-alfa',code='FAKE-EGE1-A',codeB='FAKE-EGE1-B',scoped=legacy+':'+testId+':'+studentId;
const prior={action:'submitTest',eventId:'legacy-island-result',studentId,testId,testDate:'2026-03-08',
  topicId:testId,topicName:'ЕГЭ №1. Полёт над островами планиметрии',taskNumber:1,scorePercent:87,
  durationSeconds:19,correctCount:13,totalQuestions:15,schemaVersion:1};
const unrelated=[{...prior,eventId:'other-game',testId:'fake-other'},{...prior,eventId:'other-student',studentId:'other-fictional'},null];
const untouchedCanonical={...prior,eventId:'other-canonical-game',testId:'other-canonical'};
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file&&!/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path))return res.writeHead(404).end();
  try{
    const body=await readFile(resolve(path));
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const host='http://127.0.0.1:'+server.address().port,temp=await mkdtemp(join(tmpdir(),'ege3-flashback1-'));
const standalone=join(temp,'solo.html');await copyFile(file,standalone);
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({timezoneId:'Europe/Moscow',viewport:{width:1280,height:840},serviceWorkers:'block'});
  const posts=[],requests=[],auth=[],errors=[],unexpected=[];
  let refuse=true;
  await context.route(/^https?:\/\//,async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===host){
      if(url.pathname.endsWith('.js'))requests.push(url.pathname);
      return route.continue();
    }
    if(url.hostname!=='script.google.com'){
      if(url.hostname!=='fonts.googleapis.com'&&url.hostname!=='fonts.gstatic.com')unexpected.push(url.hostname);
      return route.abort();
    }
    if(req.method()==='GET'){
      assert.equal(url.searchParams.get('action'),'validateStudent');
      const cb=url.searchParams.get('callback'),entered=url.searchParams.get('code');
      assert.match(cb,/^egeCb_\d+_\w+$/);auth.push(entered);
      const answer=entered===code?{ok:true,student:{studentId,name:'Тест Альфа'}}:
        entered===codeB?{ok:true,data:{id:'fictional-islands-beta',name:'Тест Бета'}}:
        {ok:false,message:'Тестовый отказ по коду'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(answer)+');'});
    }
    assert.equal(req.method(),'POST');assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();posts.push(payload);
    const answer=refuse&&payload.eventId!==prior.eventId?{ok:true,eventId:'mismatched-receipt'}:{ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await context.newPage();page.setDefaultTimeout(7500);
  page.on('pageerror',err=>errors.push(String(err)));
  const queue=k=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),k);
  const login=async value=>{await page.locator('#loginBtn:enabled').waitFor();await page.locator('#studentCode').fill(value);await page.locator('#studentCode').press('Enter')};
  await page.goto(host+'/'+encodeURI(file));
  await login('WRONG-FIXTURE');
  await page.getByText('Тестовый отказ по коду',{exact:true}).waitFor();
  await page.evaluate(({old,legacy,scoped,prior,unrelated,untouchedCanonical,studentId})=>{
    localStorage.setItem('egeStudentId',studentId);localStorage.setItem('egeStudentName','Старый ID без кода');
    localStorage.removeItem('egeStudentCode');localStorage.setItem(old,JSON.stringify([prior,...unrelated]));
    localStorage.setItem(legacy,JSON.stringify([untouchedCanonical]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{old,legacy,scoped,prior,unrelated,untouchedCanonical,studentId});
  await page.reload();await page.locator('#studentCode').waitFor();
  assert(await page.locator('#startScreen').isHidden());assert.deepEqual(posts,[]);
  await login(codeB);
  await page.locator('#startStudent').getByText('Тест Бета',{exact:true}).waitFor();
  assert.deepEqual(await queue(old),[prior,...unrelated]);assert.deepEqual(posts,[]);
  await page.locator('#changeStudentStart').click();await login(code);
  await page.locator('#startStudent').getByText('Тест Альфа',{exact:true}).waitFor();
  await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(auth,['WRONG-FIXTURE',codeB,code]);assert.deepEqual(await queue(old),unrelated);
  assert.deepEqual(await queue(legacy),[untouchedCanonical]);
  assert.deepEqual(posts,[prior]);assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));

  await page.clock.install({time:new Date('2026-01-03T22:15:00Z')});
  await page.locator('#startBtn').click();
  const visited=new Set();
  for(let i=0;i<tasks.length;i++){
    const current=(await page.locator('#statement').textContent()).trim(),task=tasks.find(t=>t.text===current);
    assert(task);assert(!visited.has(task.id));visited.add(task.id);
    assert.equal(await page.locator('#questionNum').textContent(),String(i+1));
    await page.locator('#diagram svg').waitFor();
    for(let n=0;n<3;n++){
      const stage=task.stages[n];
      await page.locator('#stageTitle').getByText(stage.title,{exact:true}).waitFor();
      assert.equal(await page.locator('#answers .answer-btn').count(),stage.options.length);
      if(i===0&&n===0){
        const wrong=page.locator('[data-option="'+((stage.correct+1)%stage.options.length)+'"]');
        await wrong.click();
        await page.locator('#feedbackTitle').getByText('Этот маршрут не подходит',{exact:true}).waitFor();
        assert(await wrong.isDisabled());
      }
      await page.locator('[data-option="'+stage.correct+'"]').click();
      await page.clock.runFor(950);
    }
    await page.locator('#feedbackTitle').getByText(i===0?'Маршрут восстановлен':'Идеальный полёт!',{exact:true}).waitFor();
    await page.locator('#nextBtn').press('Enter');
  }
  assert.equal(visited.size,15);
  await page.locator('#resultScreen:not(.hidden)').waitFor();
  await page.getByText('Нет связи: результат сохранён на устройстве',{exact:true}).waitFor();
  assert.equal(await page.locator('#finalScore').textContent(),'14/15');
  assert.equal(await page.locator('#chapterSummary>div').count(),9);
  assert.equal(posts.length,2);
  const payload=posts[1];assert.equal(payload.scorePercent,93);assert.equal(payload.studentId,studentId);
  assert.match(payload.eventId,/^ege-\d{13}-[a-z0-9]+$/);
  assert.equal(payload.testDate,'2026-01-04','Moscow local calendar date, not UTC or ISO timestamp');
  assert.equal(payload.testId,testId);assert.equal(payload.topicId,testId);assert.equal(payload.taskNumber,1);
  assert.equal(payload.correctCount,14);assert.equal(payload.totalQuestions,15);
  assert(payload.durationSeconds>=40&&payload.durationSeconds<90);assert.equal(payload.schemaVersion,1);
  assert.deepEqual(Object.keys(payload).sort(),Object.keys(prior).sort());
  assert.deepEqual(await queue(scoped),[{payload,playerKey:''}]);
  refuse=false;
  await page.reload();await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(posts,[prior,payload,payload]);assert.deepEqual(await queue(old),unrelated);
  assert.deepEqual(await queue(legacy),[untouchedCanonical]);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);

  const offline=await browser.newContext({offline:true,serviceWorkers:'block'}),disk=await offline.newPage();
  const diskRequests=[];
  disk.on('request',req=>{if(/^https?:/.test(req.url()))diskRequests.push(new URL(req.url()).hostname)});
  disk.on('pageerror',err=>errors.push(String(err)));
  await offline.addInitScript(({studentId,code})=>{
    localStorage.setItem('egeStudentId',studentId);localStorage.setItem('egeStudentName','Автономный ученик');
    localStorage.setItem('egeStudentCode',code);
  },{studentId,code});
  await disk.goto(pathToFileURL(standalone).href);
  await disk.locator('#startStudent').getByText('Автономный ученик',{exact:true}).waitFor();
  await disk.locator('#startBtn').click();
  const visible=(await disk.locator('#statement').textContent()).trim();const dish=tasks.find(t=>t.text===visible);
  assert(dish);
  await disk.locator('[data-option="'+dish.stages[0].correct+'"]').click();
  await disk.locator('#stageTitle').getByText(dish.stages[1].title,{exact:true}).waitFor();
  assert(!diskRequests.includes('script.google.com')&&!diskRequests.includes('arthur200014.github.io'));assert.deepEqual(errors,[]);
  console.log('PASS EGE 3 planimetry flashback: 15 three-step tasks, 9 islands, 14/15 → 93%, EGE 1 local date, isolated legacy queue/retry, and offline single HTML');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
