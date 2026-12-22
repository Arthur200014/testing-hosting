import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {copyFile,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
const {chromium}=createRequire(import.meta.url)('playwright');

const file='EGA/15/собратьл2.html',raw=await readFile(file,'utf8');
const checksum=s=>createHash('sha256').update(s).digest('hex');
assert.equal(checksum(raw.split('<!-- EGE-RESULTS-RUNTIME:BEGIN -->')[0]),'bbf7a69fcdc659205f89b43d93d76fae20ac492cd8893f4c160d05d184eafbd3','layout and inline assets match original');
const source=raw.slice(raw.indexOf('  const CONFIG='),raw.indexOf('\n  const TEST_META='));
assert.equal(checksum(source),'7b8ccc7dc2859fa15641b04ac90898e418c9046fcdd08e413c60e8e6fe693e25','all original equations, choices, answers and unlock tokens preserved');
const {tasks,doorCode}=JSON.parse(runInNewContext(source+'\nJSON.stringify(CONFIG)',{},{timeout:1000}));
assert.equal(tasks.length,5);assert(tasks.every(task=>task.steps.length===5&&task.steps.every(step=>step.options.length===3&&step.correct>=0&&step.correct<3)));
assert.equal(doorCode,tasks.map(t=>t.token).join(''));
assert(!/https:\/\/script\.google\.com\//.test(raw));

const testId='EGE-15-ZOOTOPIA-LOG-ADV-FOX-ESCAPE-V1',code='Fake-AdvancedLogCode-Alfa',id='fixture-log-code-advanced-a',legacy='egePendingTestResults';
const codeB='Fake-AdvancedLogCode-Beta',idB='fixture-log-code-advanced-b';
const scoped=student=>legacy+':'+testId+':'+encodeURIComponent(student);
const prior={action:'submitTest',eventId:'legacy-log-code-advanced-a',studentId:id,testId,topicId:'task-15',
  topicName:'Логарифмические неравенства: сборка решения',taskNumber:15,testDate:'2026-01-03',scorePercent:80,
  durationSeconds:98,schemaVersion:2};
const otherGame={...prior,eventId:'fixture-other-page',testId:'fake-other'};
const otherStudent={...prior,eventId:'fixture-other-login',studentId:idB};
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file&&!/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path))return res.writeHead(404).end();
  try{const content=await readFile(path);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(content);}
  catch{res.writeHead(404).end();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const temp=await mkdtemp(join(tmpdir(),'ega15-log-error-next-'));
const local=join(temp,'log-code-advanced.html');await copyFile(file,local);
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.EGE15_ADV_LOG_CODE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',timezoneId:'Europe/Moscow',viewport:{width:1360,height:840}});
  const posts=[],auth=[],scripts=[],errors=[],unexpected=[];
  let rejectNew=true;
  await context.route(/^https?:\/\//,async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===origin){if(u.pathname.endsWith('.js'))scripts.push(u.pathname);return route.continue();}
    if(u.hostname==='fonts.googleapis.com')return route.fulfill({contentType:'text/css',body:''});
    if(u.hostname==='fonts.gstatic.com')return route.abort();
    if(u.hostname!=='script.google.com'){unexpected.push(u.hostname);return route.abort();}
    if(req.method()==='GET'){
      const cb=u.searchParams.get('callback'),entered=u.searchParams.get('code');
      assert.equal(u.searchParams.get('action'),'validateStudent');assert.equal(u.searchParams.has('_'),false);
      assert.match(cb,/^egeCb_\d+_\w+$/);auth.push(entered);
      const result=entered===code?{data:{student:{id,name:'Тест Альфа'}}}:
        entered===codeB?{student:{studentId:idB,studentName:'Тест Бета'}}:{valid:false,message:'Тестовый код не найден'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(result)+');'});
    }
    assert.equal(req.method(),'POST');assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();posts.push(payload);
    const answer=rejectNew&&payload.eventId!==prior.eventId&&payload.eventId!==otherStudent.eventId
      ? {ok:true,saved:true,eventId:'foreign-ack'}:{ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await context.newPage();page.setDefaultTimeout(7500);page.on('pageerror',err=>errors.push(String(err)));
  const waitQueue=(page,key,count)=>page.waitForFunction(([key,count])=>JSON.parse(localStorage.getItem(key)||'[]').length===count,[key,count]);
  const queue=(page,key)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),key);
  const enter=async (page,code)=>{
    await page.waitForFunction(()=>!document.getElementById('loginButton').disabled);
    await page.locator('#studentCode').fill(code);
    await page.locator('#studentCode').press('Enter');
  };
  await page.goto(origin+'/'+file);await page.locator('#authScreen:not(.hidden)').waitFor();
  await page.evaluate(({legacy,prior,otherGame,otherStudent,scoped})=>{
    localStorage.setItem(legacy,JSON.stringify([prior,otherGame,otherStudent]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{legacy,prior,otherGame,otherStudent,scoped:scoped(id)});
  await page.reload();await enter(page,'Wrong-Fixture');await page.getByText('Тестовый код не найден').waitFor();
  assert.deepEqual(posts,[]);assert.deepEqual(await queue(page,legacy),[prior,otherGame,otherStudent]);
  await enter(page,' '+code+' ');await page.locator('#startScreen').getByText('Тест Альфа',{exact:true}).waitFor();
  await waitQueue(page,scoped(id),0);assert.deepEqual(posts,[prior]);assert.deepEqual(await queue(page,legacy),[otherGame,otherStudent]);
  assert(scripts.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(scripts.includes('/shared/interactive/v1/platform-data.js'));
  console.log('Сложный логарифмический код: отклонён неверный код, прежний результат отправлен один раз, посторонняя очередь не затронута.');

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));await page.locator('#startButton').click();
  for(let i=0;i<tasks.length;i++){
    const task=tasks[i];assert.equal(await page.locator('#taskNow').textContent(),String(i+1));
    assert.equal(await page.locator('#category').textContent(),task.category);
    assert.equal(await page.locator('#taskHint').textContent(),task.hint);
    for(let j=0;j<task.steps.length;j++){
      const step=task.steps[j];
      assert.equal(await page.locator('#stepNow').textContent(),String(j+1));
      assert.equal(await page.locator('#question').textContent(),step.question);
      assert.equal(await page.locator('.choice').count(),3);
      assert(await page.locator('#commitStep').isDisabled());
      if(i===0&&j===0){
        const wrong=page.locator('.choice[data-choice="'+((step.correct+1)%3)+'"]');
        await wrong.click();assert(await wrong.isDisabled());assert(await page.locator('#commitStep').isDisabled());
        await page.locator('#gameNotice.bad').getByText(/Ошибка/).waitFor();
      }
      const correct=page.locator('.choice[data-choice="'+step.correct+'"]');
      if(j===1)await correct.press('Enter');else await correct.click();
      assert(await correct.evaluate(el=>el.classList.contains('right')));
      assert.equal(await page.locator('#choiceNow').textContent(),String(i*5+j+1));
      await page.locator('#commitStep').click();
      assert.equal(posts.length,1,'no submission before explicit finish');
    }
  }
  await page.locator('#reviewScreen:not(.hidden)').waitFor();
  assert.equal(await page.locator('#folders .folder').count(),5);
  await page.locator('#submitButton').click();await page.getByText('Нет связи: результат сохранён на устройстве и отправится позже',{exact:true}).waitFor();
  assert.equal(await page.locator('#finalPercent').textContent(),'80%');
  assert.equal(await page.locator('#finalSteps').textContent(),'24 из 25');
  assert.equal(await page.locator('#finalTasks').textContent(),'4 из 5');
  assert(await page.locator('#openDoor').isDisabled());
  assert.equal(posts.length,2);
  const result=posts[1];assert.deepEqual(Object.keys(result).sort(),Object.keys(prior).sort());
  for(const field of ['action','studentId','testId','topicId','topicName','taskNumber','schemaVersion'])assert.equal(result[field],prior[field]);
  assert.equal(result.testDate,'2026-01-04');assert.equal(result.scorePercent,80);assert(result.durationSeconds>=1);
  assert.match(result.eventId,/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  assert.deepEqual(await queue(page,scoped(id)),[{payload:result,playerKey:''}]);
  await page.locator('#showSolutions').click();
  assert.equal(await page.locator('#solutions .solution').count(),5);
  assert.deepEqual(await page.locator('.code-slot').allTextContents(),doorCode.split(''));
  await page.locator('#openDoor').click();assert.equal(await page.locator('#doorStatus').textContent(),'ОТКРЫТА');
  rejectNew=false;await page.reload();await page.locator('#startScreen:not(.hidden)').waitFor();
  await waitQueue(page,scoped(id),0);assert.deepEqual(posts,[prior,result,result]);
  await page.locator('#changeStudentStart').click();await page.locator('#authScreen:not(.hidden)').waitFor();
  assert.deepEqual(await page.evaluate(()=>['egeStudentId','egeStudentName','egeStudentCode'].map(k=>localStorage.getItem(k))),[null,null,null]);
  await page.goto(origin+'/'+file+'?'+new URLSearchParams({code:codeB}));
  await page.locator('#startScreen').getByText('Тест Бета',{exact:true}).waitFor();
  await waitQueue(page,scoped(idB),0);assert.deepEqual(posts,[prior,result,result,otherStudent]);assert.deepEqual(await queue(page,legacy),[otherGame]);
  assert.deepEqual(auth,['Wrong-Fixture',code,codeB]);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  await context.close();

  const disk=await browser.newContext({serviceWorkers:'block',offline:true,viewport:{width:390,height:844}});
  const outside=[],diskErrors=[];
  await disk.route(/^https?:\/\//,route=>{
    const hostname=new URL(route.request().url()).hostname;
    if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(hostname))outside.push(hostname);
    return route.abort();
  });
  await disk.addInitScript(({id,code})=>{
    localStorage.setItem('egeStudentId',id);localStorage.setItem('egeStudentName','Офлайн Альфа');localStorage.setItem('egeStudentCode',code);
  },{id,code});
  const diskPage=await disk.newPage();diskPage.setDefaultTimeout(7500);diskPage.on('pageerror',err=>diskErrors.push(String(err)));
  await diskPage.goto(pathToFileURL(local).href);await diskPage.getByText('Офлайн Альфа',{exact:true}).waitFor();
  await diskPage.locator('#startButton').click();
  await diskPage.locator('.choice[data-choice="'+tasks[0].steps[0].correct+'"]').click();
  assert.equal(await diskPage.locator('#choiceNow').textContent(),'1');
  assert.deepEqual(await queue(diskPage,scoped(id)),[]);
  assert.deepEqual(outside,[]);assert.deepEqual(diskErrors,[]);await disk.close();
  console.log('EGE 15 advanced logarithmic code: 5 original equations × 5 steps, first-try 24/25 and 4/5, explicit submission and solutions/door, foreign receipt retry, scoped legacy results, offline single file passed');
}finally{
  await browser?.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(temp,{recursive:true,force:true});
}
