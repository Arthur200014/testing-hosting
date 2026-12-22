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

const file='EGA/2/флэшбэк5.html',raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('  const TASKS='),raw.indexOf('  let currentStudent='));
const diagrams=raw.slice(raw.indexOf('  function slot('),raw.indexOf('  function startGame()'));
assert.equal(createHash('sha256').update(bank).digest('hex'),'c81fe5ae27bcd9e5cdcb063d1d9af9df0eea73366d74a6229de1f59414e7803a');
assert.equal(createHash('sha256').update(diagrams).digest('hex'),'ba972c2acc82b70390e02da253e64b4501cfa7f293dfc58e25040799c1fcdf87');
const tasks=JSON.parse(runInNewContext(bank+'\nJSON.stringify(TASKS);',{}, {timeout:1000}));
assert.equal(tasks.length,15);assert.equal(new Set(tasks.map(q=>q.layout)).size,14);

const legacy='egePendingTestResults',testId='EGE-5-VILLAIN-FIXED-VISUAL-MIX-15';
const studentId='fictional-probability-alpha',code='FAKE-EGE5-A',codeB='FAKE-EGE5-B',scoped=legacy+':'+testId+':'+studentId;
const prior={action:'submitTest',eventId:'legacy-probability-result',studentId,testId,testDate:'2026-03-08',
  topicId:'task-5',topicName:'Вероятность: фиксированный визуальный микс',taskNumber:5,scorePercent:87,
  durationSeconds:19,correctCount:13,totalQuestions:15,schemaVersion:1};
const unrelated=[{...prior,eventId:'other-game',testId:'fake-other'},{...prior,eventId:'other-student',studentId:'other-fictional'},null];
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file&&!/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path))return res.writeHead(404).end();
  try{
    const body=await readFile(resolve(path));
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const host='http://127.0.0.1:'+server.address().port,temp=await mkdtemp(join(tmpdir(),'ege2-flashback5-'));
const standalone=join(temp,'solo.html');await copyFile(file,standalone);
let browser;
const chip=(page,value)=>page.locator('#numberBank .number-chip').filter({hasText:new RegExp('^'+value.replace(/[.*+?^\$\{\}()|[\]\\]/g,'\\$&')+'$')}).first();
const slot=(page,name)=>page.locator('.drop-slot[data-slot="'+name+'"]');
const clickPlace=async(page,name,value)=>{await chip(page,value).click();await slot(page,name).click();};
try{
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({timezoneId:'Europe/Moscow',viewport:{width:1280,height:960},serviceWorkers:'block'});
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
      assert.match(cb,/^__egeDragLab_\d+_\w+$/);auth.push(entered);
      const answer=entered===code?{ok:true,student:{studentId,name:'Тест Альфа'}}:
        entered===codeB?{ok:true,data:{id:'fictional-probability-beta',name:'Тест Бета'}}:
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
  const url=host+'/'+encodeURI(file);
  await page.goto(url);
  await login('WRONG-FIXTURE');
  await page.getByText('Тестовый отказ по коду',{exact:true}).waitFor();
  await page.evaluate(({legacy,scoped,prior,unrelated,studentId})=>{
    localStorage.setItem('egeStudentId',studentId);localStorage.setItem('egeStudentName','Старый ID без кода');
    localStorage.removeItem('egeStudentCode');localStorage.setItem(legacy,JSON.stringify([prior,...unrelated]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{legacy,scoped,prior,unrelated,studentId});
  await page.reload();await page.locator('#loginBtn:enabled').waitFor();
  assert(await page.locator('#startScreen').isHidden());assert.deepEqual(posts,[]);
  await page.goto(url+'?code='+encodeURIComponent(codeB));
  await page.locator('#startStudent').getByText('Тест Бета',{exact:true}).waitFor();
  assert.deepEqual(await queue(legacy),[prior,...unrelated]);assert.deepEqual(posts,[]);
  await page.locator('#changeStudentStart').click();await login(code);
  await page.locator('#startStudent').getByText('Тест Альфа',{exact:true}).waitFor();
  await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(auth,['WRONG-FIXTURE',codeB,code]);assert.deepEqual(await queue(legacy),unrelated);
  assert.deepEqual(posts,[prior]);assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));
  await page.locator('#startBtn').click();
  await page.locator('[data-sound]').click();
  for(let i=0;i<tasks.length;i++){
    const task=tasks[i];
    assert.equal((await page.locator('#conditionText').textContent()).trim(),task.condition);
    assert.equal(await page.locator('#questionNum').textContent(),String(i+1));
    assert.deepEqual(await page.locator('.drop-slot').evaluateAll(nodes=>nodes.map(el=>el.dataset.slot).sort()),Object.keys(task.slots).sort());
    assert.deepEqual((await page.locator('#numberBank .number-chip').allTextContents()).sort(),[...task.bank].sort());
    assert(await page.locator('#checkBtn').isDisabled());
    for(const [name,value] of Object.entries(task.slots)){
      if(i===0&&name==='a'){
        // Real pointer movement exercises the geometric drop, not a JS callback.
        const origin=chip(page,value),target=slot(page,name);
        await origin.scrollIntoViewIfNeeded();await target.scrollIntoViewIfNeeded();
        const a=await origin.boundingBox(),b=await target.boundingBox();
        assert(a&&b&&b.width>0);await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
        await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});await page.mouse.up();
        await target.getByText(value,{exact:true}).waitFor();
        await page.waitForFunction(()=>!document.querySelector('.drag-ghost'));
        // Allow the existing temporary click-suppression after the real drop.
        await page.waitForTimeout(100);
      }else await clickPlace(page,name,i===0&&name==='result'?'0,12':value);
    }
    await page.locator('#checkBtn').click();
    assert.equal(await page.locator('#feedbackText').textContent(),task.explain);
    assert.equal(await page.locator('.slot-bad').count(),i===0?1:0);
    assert.equal(await page.locator('.slot-ok').count(),Object.keys(task.slots).length-(i===0?1:0));
    if(i===0)await slot(page,'result').getByText('верно: 0,7',{exact:true}).waitFor();
    await page.locator('#nextBtn').press('Enter');
  }
  await page.locator('#resultScreen:not(.hidden)').waitFor();
  await page.getByText('Нет связи: результат сохранён на устройстве и отправится позже',{exact:true}).waitFor();
  assert.equal(await page.locator('#finalScore').textContent(),'14/15');
  assert.equal(await page.locator('#resultMap .result-dot.ok').count(),14);
  assert.equal(posts.length,2);
  const payload=posts[1];assert.equal(payload.scorePercent,93);assert.equal(payload.studentId,studentId);
  assert.match(payload.eventId,/^[\da-f-]{36}$/);
  assert.equal(payload.testDate,'2026-01-04','Moscow local calendar date, not UTC or ISO timestamp');
  assert.equal(payload.testId,testId);assert.equal(payload.topicId,'task-5');assert.equal(payload.topicName,prior.topicName);
  assert.equal(payload.taskNumber,5);assert.equal(payload.correctCount,14);assert.equal(payload.totalQuestions,15);
  assert(payload.durationSeconds>=0);assert.equal(payload.schemaVersion,1);
  assert.deepEqual(Object.keys(payload).sort(),Object.keys(prior).sort());
  assert.deepEqual(await queue(scoped),[{payload,playerKey:''}]);
  refuse=false;
  // A URL containing B's code intentionally re-authenticates B. Reopen the ordinary link to resume A.
  await page.goto(url);await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(posts,[prior,payload,payload]);assert.deepEqual(await queue(legacy),unrelated);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);

  const offline=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:390,height:844}}),disk=await offline.newPage();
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
  for(const task of tasks.slice(0,7)){
    assert.equal(await disk.locator('#conditionText').textContent(),task.condition);
    for(const [name,value] of Object.entries(task.slots))await clickPlace(disk,name,value);
    await disk.locator('#checkBtn').click();
    assert.equal(await disk.locator('.slot-ok').count(),Object.keys(task.slots).length);
    await disk.locator('#nextBtn').press('Enter');
  }
  assert(!diskRequests.includes('script.google.com')&&!diskRequests.includes('arthur200014.github.io'));assert.deepEqual(errors,[]);
  console.log('PASS EGE 2 probability flashback: 15 original probability diagrams, real pointer drop, 14/15 → 93%, EGE 5 Moscow date, scoped historical queue and exact retry, offline single file');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}

