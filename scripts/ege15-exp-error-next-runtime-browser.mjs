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

const file='EGA/15/найдипок2.html',raw=await readFile(file,'utf8');
const checksum=s=>createHash('sha256').update(s).digest('hex');
assert.equal(checksum(raw.slice(0,raw.indexOf('\n<!-- EGE-RESULTS-RUNTIME:BEGIN -->'))),
  '48dd8f7a45cfaef6e07b3b444a86ed7dee25c0284d49841b8a8eb608633994b5');
const source=raw.slice(raw.indexOf('    const $='),raw.indexOf('    let student='));
assert.equal(checksum(source),'1671d4476b389f0e1483d37f3d7951ddbe445e2bf93d1a98d40fcbbd19c4f23a');
const banks=JSON.parse(runInNewContext(source+'\nJSON.stringify({active:TASKS,unused:UNUSED_TASKS,basic:BASIC_TASKS})',{},{timeout:1000}));
const tasks=banks.active;
assert.equal(tasks.length,15);
assert(tasks.every(t=>t.steps.length===5&&t.error>=0&&t.error<6&&t.line&&t.correctLine));
assert.deepEqual([banks.unused.length,banks.basic.length],[20,15]);
assert.equal(new Set(tasks.map(task=>task.skill)).size,5);
assert.deepEqual(tasks[0].line.segments,[[2,3]]);
assert.deepEqual(tasks[0].correctLine.segments,[[null,2],[3,null]]);

const testId='EGE-15-ZOOTOPIA-COMPLEX-EXPONENTIAL-ERROR-STEP-V1',code='Fake-ComplexExpError-Alfa',id='fixture-complex-exp-error-a',legacy='egePendingTestResults';
const codeB='Fake-ComplexExpError-Beta',idB='fixture-complex-exp-error-b';
const scoped=student=>legacy+':'+testId+':'+encodeURIComponent(student);
const prior={action:'submitTest',eventId:'legacy-complex-exp-error-a',studentId:id,testId,topicId:'task-15',
  topicName:'Задание 15: ошибочный шаг в сложном показательном неравенстве',taskNumber:15,testDate:'2026-01-03',scorePercent:80,
  durationSeconds:98,schemaVersion:1};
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
const temp=await mkdtemp(join(tmpdir(),'ega15-exp-error-complex-'));
const local=join(temp,'complex-exp-error.html');await copyFile(file,local);
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.EGE15_COMPLEX_EXP_ERROR_CHROMIUM||undefined,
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
      assert.match(cb,/^egeValidate_\d+_\w+$/);auth.push(entered);
      const result=entered===code?{data:{student:{id,name:'Тест Альфа'}}}:
        entered===codeB?{student:{studentId:idB,studentName:'Тест Бета'}}:{valid:false,message:'Тестовый код не найден'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(result)+');'});
    }
    assert.equal(req.method(),'POST');assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();posts.push(payload);
    const answer=rejectNew&&payload.eventId!==prior.eventId&&payload.eventId!==otherStudent.eventId
      ? {ok:false,error:'Тестовая ошибка записи'}:{ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await context.newPage();page.setDefaultTimeout(7500);page.on('pageerror',err=>errors.push(String(err)));
  const waitQueue=(page,key,count)=>page.waitForFunction(([key,count])=>JSON.parse(localStorage.getItem(key)||'[]').length===count,[key,count]);
  const queue=(page,key)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),key);
  const enter=async (page,code)=>{
    await page.waitForFunction(()=>!document.getElementById('loginBtn').disabled);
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
  console.log('Показательные II: отклонён неверный код, прежний результат отправлен один раз, посторонняя очередь не затронута.');

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));await page.locator('#startBtn').click();
  const diagram=async(page,spec)=>{
    const line=page.locator('.line-step .number-line');
    if(spec.invalid){assert.equal(await line.locator('.invalid-line span').textContent(),spec.invalid);return;}
    const svg=line.getByRole('img',{name:'Числовая прямая: '+spec.caption,exact:true});
    assert.equal(await svg.locator('.line-caption').textContent(),spec.caption);
    assert.equal(await svg.locator('.axis-name').textContent(),spec.axis);
    assert.deepEqual(await svg.locator('.axis-label').allTextContents(),spec.points.map(p=>String(p[1])));
    assert.equal(await svg.locator('.point-closed').count(),spec.points.filter(p=>p[2]).length);
    assert.equal(await svg.locator('.point-open').count(),spec.points.filter(p=>!p[2]).length);
    assert.equal(await svg.locator('.chosen-segment').count(),spec.segments.length);
  };
  for(let i=0;i<tasks.length;i++){
    const t=tasks[i];assert.equal(await page.locator('#taskNow').textContent(),String(i+1));
    assert.equal(await page.locator('#expression').textContent(),t.expression);
    assert.equal(await page.locator('#type').textContent(),t.type);
    assert.deepEqual(await page.locator('#solutionBoard .step-text').allTextContents(),t.steps);
    assert.equal(await page.locator('#solutionBoard .step-btn').count(),6);
    await diagram(page,t.line);
    if(i===0){
      assert.equal(t.error,4);
      const wrong=page.locator('.step-btn[data-index="5"]');
      await wrong.click();assert(await wrong.isDisabled());assert(await page.locator('#feedback').isHidden());
      await page.getByText('Ошибка появилась раньше. Найди первый неверный переход.',{exact:true}).waitFor();
    }
    const right=page.locator(`.step-btn[data-index="${t.error}"]`);
    if(i===1)await right.press('Enter');else await right.click();
    assert(await right.evaluate(el=>el.classList.contains('found')));
    await diagram(page,t.correctLine);
    assert.equal(await page.locator('#feedbackText').textContent(),t.why);
    assert.equal(await page.locator('#feedbackFix').textContent(),t.fix);
    assert.equal(await page.locator('#feedbackRule').textContent(),t.rule);
    await page.locator('#nextBtn').click();
    if(i<14)assert.equal(posts.length,1);
  }
  const skillOrder=['quadratic','factor','substitution','algebraic','rational'];
  const count=skill=>tasks.filter(t=>t.skill===skill).length;
  assert.deepEqual(await page.locator('#skillSummary b').allTextContents(),skillOrder.map(skill=>`${count(skill)-(skill===tasks[0].skill?1:0)}/${count(skill)}`));
  await page.locator('#saveStatus.pending').waitFor();
  assert.equal(await page.locator('#finalPercent').textContent(),'93%');
  assert.equal(await page.locator('#finalCount').textContent(),'14 из 15');
  assert.equal(await page.locator('#resultMap .dot').count(),15);
  assert.equal(await page.locator('#resultMap .dot.ok').count(),14);
  assert.equal(posts.length,2);
  const result=posts[1];assert.deepEqual(Object.keys(result).sort(),Object.keys(prior).sort());
  for(const field of ['action','studentId','testId','topicId','topicName','taskNumber','schemaVersion'])assert.equal(result[field],prior[field]);
  assert.equal(result.testDate,'2026-01-04');assert.equal(result.scorePercent,93);assert(result.durationSeconds>=1);
  assert.match(result.eventId,/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  assert.deepEqual(await queue(page,scoped(id)),[{payload:result,playerKey:''}]);
  rejectNew=false;await page.reload();await page.locator('#startScreen:not(.hidden)').waitFor();
  await waitQueue(page,scoped(id),0);assert.deepEqual(posts,[prior,result,result]);
  await page.locator('#changeStudentStart').click();await page.locator('#authScreen:not(.hidden)').waitFor();
  assert.deepEqual(await page.evaluate(()=>['egeStudentId','egeStudentName','egeStudentCode'].map(k=>localStorage.getItem(k))),[null,null,null]);
  await enter(page,codeB);await page.locator('#startScreen').getByText('Тест Бета',{exact:true}).waitFor();
  await waitQueue(page,scoped(idB),0);assert.deepEqual(posts,[prior,result,result,otherStudent]);
  assert.deepEqual(await queue(page,legacy),[otherGame]);assert.deepEqual(auth,['Wrong-Fixture',code,codeB]);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);await context.close();
  console.log('Показательные II: 15 решений, 6 выбираемых строк, исправления, в первой задаче внутренний интервал заменён двумя внешними, клавиатура и итог 14/15 (93%), исходные поля и дата, повтор с тем же ID, смена ученика.');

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
  await diskPage.goto(pathToFileURL(local).href);
  try { await diskPage.locator('#startScreen:not(.hidden)').waitFor(); } catch(err) {
    console.error('Standalone boot:', {diskErrors,outside,state:await diskPage.evaluate(()=>({name:document.getElementById('startStudent').textContent,legacy:localStorage.getItem('egeStudentId'),shown:[...document.querySelectorAll('main section')].filter(s=>!s.classList.contains('hidden')).map(s=>s.id)}))});
    throw err;
  }
  assert.equal(await diskPage.locator('#startStudent').textContent(),'Офлайн Альфа');
  await diskPage.locator('#startBtn').click();
  await diskPage.locator(`.step-btn[data-index="${tasks[0].error}"]`).click();
  await diskPage.locator('#feedback:not(.hidden)').waitFor();
  await diagram(diskPage,tasks[0].correctLine);
  assert.equal(await diskPage.locator('#scoreNow').textContent(),'1');assert.deepEqual(await queue(diskPage,scoped(id)),[]);
  assert.deepEqual(outside,[]);assert.deepEqual(diskErrors,[]);await disk.close();
  console.log('Показательные II: самостоятельный скачанный HTML без сети, работает 390px, незавершённое прохождение не записывается.');
} finally {
  await browser?.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(temp,{recursive:true,force:true});
}
