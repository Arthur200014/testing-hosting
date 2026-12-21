import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

const {chromium} = createRequire(import.meta.url)('playwright');
const path = 'EGA/11/сбор.html';
const key = 'egePendingTestResults';
const testId = 'EGE-11-GRAPH-CONSTRUCTOR-FIRST-5-PROTOTYPES-15';
const studentId = 'fictional-ege11-constructor-student';
const code = 'FAKE-EGE11-CONSTRUCTOR';
const scopedKey = key + ':' + testId + ':' + studentId;
const payloadBase = {action:'submitTest',testId,studentId,taskNumber:11,scorePercent:85,durationSeconds:31,schemaVersion:1};
const old = {...payloadBase,eventId:'already-copied'};
const fresh = {...payloadBase,eventId:'still-flat'};
const unrelated = [{...payloadBase,eventId:'other-game',testId:'EGE-12-ANGRY-DERIVATIVES-30'},
  {...payloadBase,eventId:'other-student',studentId:'unrelated-fictional-student'},null,'broken historical value'];
const temp = await mkdtemp(join(tmpdir(),'ege11-constructor-'));
const singleFile = join(temp,'constructor.html');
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
      assert.match(cb,/^__egeConstructor_\d+_\w+$/);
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
  assert(await page.locator('#gameScreen').isHidden(),'no anonymous play was provided');
  assert.deepEqual(posts,[]);
  await page.goto(host+'/'+path+'?code=WRONG-FIXTURE');
  await page.waitForFunction(()=>document.querySelector('#authMessage')?.textContent==='Тестовый отказ по коду');
  await page.evaluate(({key,scopedKey,rows,old})=>{
    localStorage.setItem(key,JSON.stringify(rows));
    localStorage.setItem(scopedKey,JSON.stringify([{payload:old,playerKey:''}]));
  },{key,scopedKey,rows:[old,...unrelated,fresh],old});
  await page.locator('#studentCode').fill(code);
  await page.locator('#loginBtn').click();
  await page.waitForFunction(()=>document.querySelector('#startStudent')?.textContent==='Вымышленный профиль' && document.querySelector('#authScreen')?.classList.contains('hidden'));
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[old,fresh]);
  assert.deepEqual(await queue(key),unrelated);
  assert.deepEqual(auth,['WRONG-FIXTURE',code]);
  assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(requests.includes('/shared/interactive/v1/platform-data.js'));
  assert(requests.includes('/shared/interactive/v1/realtime-result-queue.js'));
  assert(!requests.some(p=>p.includes('firebase')));
  console.log('ЕГЭ №11 constructor: no guest route, code aliases, scoped legacy transfer and no Firebase dependency passed');

  // Independent expected coefficients for the fifteen authored equations.
  const expected=new Map([
    ['f(x) = 2·x + 1',['linear',{k:2,b:1}]],
    ['f(x) = −x + 2',['linear',{k:-1,b:2}]],
    ['f(x) = x − 2',['linear',{k:1,b:-2}]],
    ['f(x) = 1/x',['hyperbola',{k:1}]],
    ['f(x) = −2/x',['hyperbola',{k:-2}]],
    ['f(x) = 3/x',['hyperbola',{k:3}]],
    ['f(x) = 2<sup>x</sup>',['exponential',{a:2}]],
    ['f(x) = 3<sup>x</sup>',['exponential',{a:3}]],
    ['f(x) = 4<sup>x</sup>',['exponential',{a:4}]],
    ['f(x) = √x',['root',{k:1}]],
    ['f(x) = 2·√x',['root',{k:2}]],
    ['f(x) = −√x',['root',{k:-1}]],
    ['f(x) = log<sub>2</sub>x',['logarithm',{a:2}]],
    ['f(x) = log<sub>3</sub>x',['logarithm',{a:3}]],
    ['f(x) = log<sub>4</sub>x',['logarithm',{a:4}]]
  ]);
  await page.evaluate(()=>history.replaceState(null,'',location.pathname));
  await page.locator('#startBtn').click();
  const familyCounts={};
  for(let n=1;n<=15;n++){
    await page.waitForFunction(n=>document.querySelector('#moduleNum')?.textContent===String(n),n);
    const equation=await page.locator('#targetEquation').innerHTML();
    const known=expected.get(equation);
    assert.ok(known,'unknown or repeated equation '+equation);
    expected.delete(equation);
    const [family,values]=known;
    familyCounts[family]=(familyCounts[family]??0)+1;
    assert.equal(await page.locator('.family-node.active').getAttribute('data-family'),family);
    const inputs=page.locator('#controls input[data-param]');
    assert.equal(await inputs.count(),Object.keys(values).length);
    if(n===1){
      const initial=inputs.first();
      const K=await initial.getAttribute('data-param');
      const current=Number(await initial.inputValue());
      const min=Number(await initial.getAttribute('min'));
      const max=Number(await initial.getAttribute('max'));
      const move=current!==min && values[K]!==min ? 'Home' :
        current!==max && values[K]!==max ? 'End' : current===max ? 'ArrowLeft':'ArrowRight';
      const canvas=page.locator('#graph');
      const before=await canvas.evaluate(node=>node.toDataURL());
      await initial.press(move);
      assert.notEqual(Number(await initial.inputValue()),current);
      assert.notEqual(await canvas.evaluate(node=>node.toDataURL()),before,'keyboard slider repaints the actual canvas');
      assert(await page.locator('#matchFlash:not(.show)').count(),'nonmatching slider must not complete the module');
    }
    for(const [key,value] of Object.entries(values)){
      await inputs.and(page.locator('[data-param="'+key+'"]')).evaluate((input,value)=>{
        input.value=String(value);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      },value);
    }
    assert.equal(await page.locator('#syncValue').textContent(),'100%');
    await page.locator('#matchFlash.show').waitFor();
  }
  assert.equal(expected.size,0);
  assert.deepEqual(familyCounts,{linear:3,hyperbola:3,exponential:3,root:3,logarithm:3});
  await page.locator('#resultScreen:not(.hidden)').waitFor();
  assert.equal(await page.locator('#finalBuilt').textContent(),'15/15');
  assert.equal(await page.locator('#finalPct').textContent(),'100%');
  assert.equal(await page.locator('#familyResults .mastered').count(),5);
  await page.locator('#saveStatus.pending').waitFor();
  assert.equal(posts.length,3);
  const event=posts[2];
  assert.deepEqual(Object.keys(event).sort(),[
    'action','durationSeconds','eventId','schemaVersion','scorePercent','studentId','taskNumber','testDate',
    'testId','topicId','topicName'
  ].sort());
  assert.equal(event.testId,testId);
  assert.equal(event.topicId,'task-11');
  assert.equal(event.topicName,'Конструктор графиков: линейная, гипербола, показательная, корневая и логарифмическая');
  assert.equal(event.taskNumber,11);
  assert.equal(event.studentId,studentId);
  assert.equal(event.scorePercent,100);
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
  await fromDisk.locator('#startBtn').click();
  assert.equal(await fromDisk.locator('#startStudent').textContent(),'Ученик','legacy code+ID without name still restores');
  assert(await fromDisk.locator('#gameScreen:not(.hidden)').isVisible());
  const slider=fromDisk.locator('#controls input').first();
  const current=Number(await slider.inputValue());
  const max=Number(await slider.getAttribute('max'));
  await slider.press(current===max?'ArrowLeft':'ArrowRight');
  assert.notEqual(Number(await slider.inputValue()),current);
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('ЕГЭ №11 constructor: canvas slider, all 15 graphs in five families, stable 100% task-11 payload, retry, and standalone offline passed.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
