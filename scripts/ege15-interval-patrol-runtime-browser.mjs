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

const file='EGA/15/interval.html',raw=await readFile(file,'utf8');
const checksum=s=>createHash('sha256').update(s).digest('hex');
assert.equal(checksum(raw.slice(0,raw.indexOf('\n<!-- EGE-RESULTS-RUNTIME:BEGIN -->'))),
  '522d61bb9b5d3ce0004e7c1d289332e69c1b608c6e605db512db3b1d69381201');
const source=raw.slice(raw.indexOf('    const N='),raw.indexOf('    function lineSVG'));
assert.equal(checksum(source),'e03188bfafd8bc6fa474289bf15e94b8dd0cf01e94862eff81e42de472066b5a');
const tasks=JSON.parse(runInNewContext(source+'\nJSON.stringify(TASKS)',{},{timeout:1000}));
assert.equal(tasks.length,10);
assert(tasks.every(task=>task.steps.length===3&&task.steps[1].correct.kind==='line'));
assert.equal(new Set(tasks.map(task=>task.skill)).size,4);

const testId='EGE-15-ZOOTOPIA-INTERVAL-PATROL-V2',code='Fake-Patrol-Alfa',id='fixture-interval-a',legacy='egePendingTestResults';
const codeB='Fake-Patrol-Beta',idB='fixture-interval-b';
const scoped=student=>legacy+':'+testId+':'+encodeURIComponent(student);
const prior={action:'submitTest',eventId:'legacy-interval-a',studentId:id,testId,topicId:'task-15',
  topicName:'Сложные алгебраические неравенства: метод интервалов',taskNumber:15,testDate:'2026-01-03',scorePercent:80,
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
const temp=await mkdtemp(join(tmpdir(),'ega15-interval-'));
const local=join(temp,'interval.html');await copyFile(file,local);
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.EGE15_INTERVAL_CHROMIUM||undefined,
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
  console.log('Патруль: отклонён неверный код, прежний результат отправлен один раз, посторонняя очередь не затронута.');

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));await page.locator('#startBtn').click();
  for(let i=0;i<tasks.length;i++){
    const t=tasks[i];assert.equal(await page.locator('#questionNum').textContent(),String(i+1));
    assert.equal(await page.locator('#problemText').textContent(),t.q);
    for(let j=0;j<t.steps.length;j++){
      const s=t.steps[j];
      await page.waitForFunction(n=>document.getElementById('stepHud').textContent===String(n),j+1);
      if(i===0&&j===0){
        const wrong=page.locator('.choice[data-ok="false"]').first();await wrong.click();
        assert(await wrong.isDisabled());await page.getByText('Этот вариант не подходит',{exact:true}).waitFor();
      }
      if(typeof s.correct==='object'){
        const image=page.locator('#choices').getByRole('img',{name:s.correct.label,exact:true});
        assert(await image.isVisible());assert.equal(await image.locator('circle').count(),s.correct.points.length);
        await image.click();
      }else{
        const right=page.locator('.choice[data-ok="true"]');
        assert((await right.textContent()).endsWith(s.correct));
        if(i===1&&j===0)await right.press('Enter');else await right.click();
      }
    }
    assert.equal(await page.locator('#chain .chain-step').count(),3);
    assert.equal(await page.locator('#feedbackText').textContent(),t.tip);
    await page.locator('#nextBtn').click();
    if(i<9)assert.equal(posts.length,1);
  }
  await page.locator('#saveStatus.pending').waitFor();
  assert.equal(await page.locator('#finalPercent').textContent(),'90%');
  assert.equal(await page.locator('#finalCount').textContent(),'9 из 10');
  assert.equal(await page.locator('#resultMap .dot').count(),10);
  assert.equal(await page.locator('#resultMap .dot.ok').count(),9);
  assert.equal(posts.length,2);
  const result=posts[1];assert.deepEqual(Object.keys(result).sort(),Object.keys(prior).sort());
  for(const field of ['action','studentId','testId','topicId','topicName','taskNumber','schemaVersion'])assert.equal(result[field],prior[field]);
  assert.equal(result.testDate,'2026-01-04');assert.equal(result.scorePercent,90);assert(result.durationSeconds>=1);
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
  console.log('Патруль: 10 задач × 3 шага, SVG и клавиатура, итог 9/10 (90%), исходные поля и дата, повтор с тем же ID, смена ученика.');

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
  await diskPage.locator('#startBtn').click();
  await diskPage.locator('.choice[data-ok="true"]').click();
  await diskPage.locator('#choices').getByRole('img',{name:tasks[0].steps[1].correct.label,exact:true}).click();
  await diskPage.waitForFunction(()=>document.getElementById('stepHud').textContent==='3');
  await diskPage.locator('.choice[data-ok="true"]').click();
  assert.equal(await diskPage.locator('#scoreNow').textContent(),'1');assert.deepEqual(await queue(diskPage,scoped(id)),[]);
  assert.deepEqual(outside,[]);assert.deepEqual(diskErrors,[]);await disk.close();
  console.log('Патруль: самостоятельный скачанный HTML без сети, работает 390px, незавершённое прохождение не записывается.');
} finally {
  await browser?.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));await rm(temp,{recursive:true,force:true});
}
