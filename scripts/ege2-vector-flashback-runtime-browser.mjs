import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {copyFile, mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
const {chromium}=createRequire(import.meta.url)('playwright');

const file='EGA/1/флэшбэк2.html',raw=await readFile(file,'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
const teaching=raw.slice(raw.indexOf('  const CHAPTER_META='),raw.indexOf('  let currentStudent=null;'));
assert.equal(sha(raw.slice(0,raw.indexOf('<!-- EGE-RESULTS-RUNTIME:BEGIN -->'))),'230440a053dec6a6114d81f008391433fbceb5107a26c448058a218412a298db');
assert.equal(sha(teaching),'d1f6f4d43c9bb6dfaa12a6bf6cb304b4b4d11a304294234a736bd01fa52a86db');
assert(!raw.includes('script.google.com'),'No copied Apps Script client in the page');
const bank=JSON.parse(runInNewContext(raw.slice(raw.indexOf('  const VECTOR_BANK='),raw.indexOf('  function toVectorTask('))+
  '\nJSON.stringify(VECTOR_BANK);',{}, {timeout:1000}));
assert.equal(bank.length,30);
const families=['coords','operations','length','scalar','diagram'];
for(const name of families)assert.equal(bank.filter(row=>row[0]===name).length,6);
assert.equal(new Set(bank.map(row=>row[2])).size,30);

const old='egePendingTestResults',testId='EGE-2-DRAGON-VECTOR-THEORY-20-OF-30';
const id='fictional-vector-a',codeA='FAKE-EGE2-A',codeB='FAKE-EGE2-B',idB='fictional-vector-b';
const scoped=old+':'+testId+':'+id;
const prior={action:'submitTest',eventId:'legacy-vector-result',studentId:id,testId,testDate:'2026-03-08',
  topicId:'task-2',topicName:'Векторы: теория и формулы ЕГЭ',taskNumber:2,scorePercent:85,
  durationSeconds:19,correctCount:17,totalQuestions:20,schemaVersion:1};
const unrelated=[{...prior,eventId:'other-game',testId:'fake-other'},{...prior,eventId:'other-pupil',studentId:'unselected-fictional'},null];
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file&&!/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path))return res.writeHead(404).end();
  try{
    const body=await readFile(resolve(path));
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const host='http://127.0.0.1:'+server.address().port,temp=await mkdtemp(join(tmpdir(),'ege2-vector-'));
const standalone=join(temp,'solo.html');await copyFile(file,standalone);

async function play(page,wrongAt=-1){
  await page.locator('#startBtn').press('Enter');
  const sound=page.locator('#gameScreen [data-sound]');
  if((await sound.textContent()).includes('♫'))await sound.press('Enter');
  const seen=new Set(),counts=Object.fromEntries(families.map(name=>[name,0]));
  const norm=text=>text.replaceAll('&lt;','<');
  for(let i=0;i<20;i++){
    const current=(await page.locator('#questionText').textContent()).trim(),task=bank.find(row=>row[2]===current);
    assert(task&& !seen.has(current));seen.add(current);counts[task[0]]++;
    assert.equal(await page.locator('#questionNum').textContent(),String(i+1));
    await page.locator('#shapeThumb svg').waitFor();
    const options=page.locator('#runes .rune-copy>span');
    const choices=(await options.allTextContents()).map(text=>text.trim());
    assert.deepEqual([...choices].sort(),[task[3],...task[4]].map(norm).sort());
    const correct=choices.indexOf(norm(task[3]));
    const chosen=page.locator('[data-option="'+(i===wrongAt?(correct+1)%choices.length:correct)+'"]');
    await chosen.press('Enter');
    assert(await chosen.isDisabled());
    await page.locator('#feedbackTitle').getByText(i===wrongAt?'Выбрано другое правило':'Тропа открыта!',{exact:true}).waitFor();
    assert((await page.locator('#feedbackText').textContent()).endsWith(task[5]));
    await page.locator('#nextBtn').press('Enter');
  }
  assert.equal(seen.size,20);
  assert.deepEqual(Object.values(counts),[4,4,4,4,4]);
  assert.equal(await page.locator('#chapterSummary>div').count(),5);
  assert.equal(await page.locator('#finalScore').textContent(),wrongAt>=0?'19/20':'20/20');
}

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
      assert.match(cb,/^__egeDragon_\d+_\w+$/);auth.push(entered);
      const answer=entered===codeA?{ok:true,student:{studentId:id,name:'Тест Векторы А'}}:
        entered===codeB?{ok:true,result:{id:idB,studentName:'Тест Векторы Б'}}:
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
  const pageUrl=host+'/'+encodeURI(file);
  await page.goto(pageUrl);
  await page.evaluate(({old,scoped,prior,unrelated,id})=>{
    localStorage.setItem('egeStudentId',id);localStorage.setItem('egeStudentName','Старый ID без кода');
    localStorage.removeItem('egeStudentCode');localStorage.setItem(old,JSON.stringify([prior,prior,...unrelated]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{old,scoped,prior,unrelated,id});
  await page.reload();await page.locator('#loginBtn:enabled').waitFor();
  assert(await page.locator('#startScreen').isHidden());assert.deepEqual(posts,[]);
  await login('WRONG-FIXTURE');
  await page.getByText('Тестовый отказ по коду',{exact:true}).waitFor();
  await page.evaluate(code=>localStorage.setItem('egeStudentCode',code),codeA);
  await page.goto(pageUrl+'?code='+encodeURIComponent(codeB));
  await page.locator('#startStudent').getByText('Тест Векторы Б',{exact:true}).waitFor();
  assert.deepEqual(await queue(old),[prior,prior,...unrelated]);assert.deepEqual(posts,[]);
  await page.locator('#changeStudentStart').click();await login(codeA);
  await page.locator('#startStudent').getByText('Тест Векторы А',{exact:true}).waitFor();
  await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(auth,['WRONG-FIXTURE',codeB,codeA]);assert.deepEqual(await queue(old),unrelated);
  assert.deepEqual(posts,[prior]);assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));

  await page.clock.install({time:new Date('2026-01-03T22:15:00Z')});
  await play(page,0);
  await page.getByText('Нет связи: результат сохранён на устройстве и отправится позже',{exact:true}).waitFor();
  assert.equal(posts.length,2);
  const payload=posts[1];assert.equal(payload.scorePercent,95);assert.equal(payload.studentId,id);
  assert.match(payload.eventId,/^(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|evt-[a-z0-9]+-[a-z0-9]+)$/);
  assert.equal(payload.testDate,'2026-01-04','Moscow local calendar date, not UTC or ISO timestamp');
  for(const key of ['testId','topicId','topicName','taskNumber','totalQuestions','schemaVersion'])assert.equal(payload[key],prior[key]);
  assert.equal(payload.correctCount,19);assert(Number.isInteger(payload.durationSeconds)&&payload.durationSeconds>=0);
  assert.deepEqual(Object.keys(payload).sort(),Object.keys(prior).sort());
  assert.deepEqual(await queue(scoped),[{payload,playerKey:''}]);
  refuse=false;
  // The old URL's code intentionally takes precedence over the active account.
  await page.goto(pageUrl);await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(auth,['WRONG-FIXTURE',codeB,codeA]);
  assert.deepEqual(posts,[prior,payload,payload]);assert.deepEqual(await queue(old),unrelated);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('PASS hosted: 20 original vector questions (4 per family), 19/20, old task-2/date, scoped auth and same-event receipt retry');

  const offline=await browser.newContext({offline:true,viewport:{width:390,height:840},timezoneId:'Europe/Moscow',serviceWorkers:'block'}),disk=await offline.newPage();
  const diskRequests=[];
  disk.on('request',req=>{if(/^https?:/.test(req.url()))diskRequests.push(new URL(req.url()).hostname)});
  disk.on('pageerror',err=>errors.push(String(err)));
  await offline.addInitScript(({id,codeA})=>{
    localStorage.setItem('egeStudentId',id);localStorage.setItem('egeStudentName','Автономный ученик');
    localStorage.setItem('egeStudentCode',codeA);
  },{id,codeA});
  await disk.goto(pathToFileURL(standalone).href);
  await disk.locator('#startStudent').getByText('Автономный ученик',{exact:true}).waitFor();
  await play(disk);
  await disk.getByText('Нет связи: результат сохранён на устройстве и отправится позже',{exact:true}).waitFor();
  const diskQueue=await disk.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),scoped);
  assert.equal(diskQueue.length,1);assert.equal(diskQueue[0].payload.scorePercent,100);assert.equal(diskQueue[0].payload.studentId,id);
  assert(!diskRequests.includes('script.google.com')&&!diskRequests.includes('arthur200014.github.io'));assert.deepEqual(errors,[]);
  console.log('PASS offline: one downloadable 390px HTML, all 20 questions, real scoped local result and no provider requests');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
