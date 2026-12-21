import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {mkdtemp, copyFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

const {chromium} = createRequire(import.meta.url)('playwright');
const path = 'EGA/12/флэшбэк.html';
const key = 'egePendingTestResults';
const testId = 'EGE-08-BIRDS-OR-PIG-TRUE-FALSE-20';
const studentId = 'fictional-ege12-flash-student';
const code = 'FAKE-EGE12-FLASH';
const scopedKey = key + ':' + testId + ':' + studentId;
const payloadBase = {action:'submitTest',testId,studentId,taskNumber:8,scorePercent:85,durationSeconds:31,schemaVersion:1};
const old = {...payloadBase,eventId:'already-copied'};
const fresh = {...payloadBase,eventId:'still-flat'};
const unrelated = [{...payloadBase,eventId:'other-game',testId:'EGE-12-ANGRY-DERIVATIVES-30'},
  {...payloadBase,eventId:'other-student',studentId:'unrelated-fictional-student'},null,'broken historical value'];
const temp = await mkdtemp(join(tmpdir(),'ege12-flashback-'));
const singleFile = join(temp,'flashback.html');
await copyFile(path,singleFile);
const raw=await readFile(path,'utf8');
const generator=raw.slice(raw.indexOf('const rnd '),raw.indexOf('const NS=')) +
  raw.slice(raw.indexOf('function buildDeck()'),raw.indexOf('const S={'));
assert(generator.includes('function buildDeck()'));
const seed=52289;
const math=Object.create(Math);
let state=seed;
math.random=() => {
  state=(1664525*state+1013904223)>>>0;
  return state/2**32;
};
// Use the authors' unchanged generator for a deterministic fixture. The browser
// code itself is served byte-for-byte, and only its DOM interactions score.
const deck=JSON.parse(runInNewContext(generator+'\nJSON.stringify(buildDeck());',{Math:math},{timeout:1000}));
assert.equal(deck.filter(q=>q.kind==='ТЕОРИЯ').length,10);
assert.equal(deck.filter(q=>q.kind==='ЗАДАЧА').length,10);
assert.equal(new Set(deck.filter(q=>q.kind==='ЗАДАЧА').map(q=>q.proto)).size,7);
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
      assert.match(cb,/^__egeBirdPig_\d+_\w+$/);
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
  await page.goto(host+'/'+path+'?code=WRONG-FIXTURE');
  await page.waitForFunction(()=>document.querySelector('#authMessage')?.textContent==='Тестовый отказ по коду');
  await page.evaluate(({key,scopedKey,rows,old})=>{
    localStorage.setItem(key,JSON.stringify(rows));
    localStorage.setItem(scopedKey,JSON.stringify([{payload:old,playerKey:''}]));
  },{key,scopedKey,rows:[old,...unrelated,fresh],old});
  await page.locator('#studentCode').fill(code);
  await page.locator('#loginBtn').click();
  await page.waitForFunction(()=>document.querySelector('#studentTop')?.textContent==='Вымышленный профиль' && !document.querySelector('#authScreen')?.classList.contains('show'));
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[old,fresh]);
  assert.deepEqual(await queue(key),unrelated);
  assert.deepEqual(auth,['WRONG-FIXTURE',code]);
  assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(requests.includes('/shared/interactive/v1/platform-data.js'));
  assert(requests.includes('/shared/interactive/v1/realtime-result-queue.js'));
  assert(!requests.some(p=>p.includes('firebase')));
  console.log('ЕГЭ №12 flashback: code aliases, legacy transfer and no Firebase dependency passed');

  await page.evaluate(()=>history.replaceState(null,'',location.pathname));
  async function begin(){
    await page.locator('#btnStart').evaluate((button,seed)=>{
      button.addEventListener('click',()=>{
        let state=seed;
        const prior=Math.random;
        Math.random=()=>{
          state=(1664525*state+1013904223)>>>0;
          return state/2**32;
        };
        setTimeout(()=>{Math.random=prior;},0);
      },{capture:true,once:true});
    },seed);
    await page.locator('#btnStart').click();
    assert.equal(await page.locator('#lives svg.life.dead').count(),0);
  }
  async function play(n, expectedRight, dead){
    const q=deck[n-1];
    assert.equal(await page.locator('#proto').textContent(),n+'. '+q.proto);
    assert.equal(await page.locator('#kind').textContent(),q.kind);
    await page.keyboard.press(q.truth===expectedRight?'ArrowLeft':'ArrowRight');
    await page.locator('#review.show').waitFor();
    assert.equal(await page.locator('#verdict').evaluate(el=>el.classList.contains('ok')),expectedRight);
    assert.equal(await page.locator('#lives svg.life.dead').count(),dead);
    assert((await page.locator('#whyText').textContent()).trim().length>0);
    await page.keyboard.press('Enter');
  }
  const stat=label=>page.getByText(label,{exact:true}).locator('..').locator('td').nth(1).textContent();
  function assertEvent(event,score){
    assert.deepEqual(Object.keys(event).sort(),[
      'action','durationSeconds','eventId','schemaVersion','scorePercent','studentId','taskNumber','testDate',
      'testId','topicId','topicName'
    ].sort());
    assert.equal(event.testId,testId);
    assert.equal(event.topicId,'task-08');
    assert.equal(event.topicName,'Производная и первообразная. Исследование функций по графику');
    assert.equal(event.taskNumber,8);
    assert.equal(event.studentId,studentId);
    assert.equal(event.scorePercent,score);
    assert.equal(event.schemaVersion,1);
    assert(event.eventId);
  }
  await begin();
  await play(1,true,0);
  await play(2,false,1);
  await play(3,false,2);
  await play(4,false,3);
  assert.equal(await stat('Пройдено вопросов'),'4 из 20');
  assert.equal(await stat('Осталось птиц'),'0');
  assert.equal(await stat('С первой попытки'),'5%','early finish keeps denominator 20');
  await page.locator('#saveStatus.save-pending').waitFor();
  assert.equal(posts.length,3);
  const event=posts[2];
  assertEvent(event,5);
  assert.deepEqual(await queue(scopedKey),[{payload:event,playerKey:''}]);
  assert.deepEqual(await queue(key),unrelated);
  refuse=false;
  await page.reload();
  await page.locator('#btnStart').waitFor();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'[]').length===0,scopedKey);
  assert.deepEqual(posts,[old,fresh,event,event]);
  assert.deepEqual(await queue(key),unrelated);
  assert.equal(auth.length,2);
  console.log('ЕГЭ №12 flashback: early defeat after three mistakes retains denominator 20 and retries the same event');

  await begin();
  for(let n=1;n<=20;n++) await play(n,true,0);
  await page.locator('#saveStatus.save-ok').waitFor();
  assert.equal(await stat('Пройдено вопросов'),'20 из 20');
  assert.equal(await stat('Осталось птиц'),'3');
  assert.equal(await stat('С первой попытки'),'100%');
  assert.equal(posts.length,5);
  assertEvent(posts[4],100);
  assert.notEqual(posts[4].eventId,event.eventId);
  assert.deepEqual(await queue(scopedKey),[]);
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
  await fromDisk.locator('#btnStart').click();
  assert.equal(await fromDisk.locator('#studentTop').textContent(),'Ученик','legacy code+ID without name still restores');
  await fromDisk.locator('#btnTrue').click();
  await fromDisk.locator('#next').click();
  await fromDisk.waitForFunction(()=>document.querySelector('#tNum')?.textContent==='2');
  assert.deepEqual(external,[]);
  assert.deepEqual(localErrors,[]);
  await offline.close();
  console.log('ЕГЭ №12 flashback: full 20/20 game, all 7 prototypes, scoring, stable task-8 payload, offline one-file game passed.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
