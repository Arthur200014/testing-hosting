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

const file='EGA/5/флэшбэк12.html',raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('const WAVES='),raw.indexOf('\nconst TOTAL='));
assert.equal(createHash('sha256').update(bank).digest('hex'),'319a91fca66329df50e390e04ee10845700341dc63292648b783922f6ca6e8fe');
const waves=JSON.parse(runInNewContext(bank+'\nJSON.stringify(WAVES);',{}, {timeout:1000}));
assert.deepEqual(waves.map(w=>w.pairs.length),[5,5,5,5]);
const mixed='egePendingTestResults',testId='EGE12-DESPICABLE-DERIVATIVE-PAIRS-20';
const studentId='fictional-derivatives-alfa',code='FAKE-EGE5-ALFA',codeB='FAKE-EGE5-BETA';
const scoped=mixed+':'+testId+':'+studentId;
const prior={action:'submitTest',eventId:'legacy-derivative-event',studentId,testId,testDate:'2026-02-01T22:15:00.000Z',
  topicId:'task-12',topicName:'Формулы производных',taskNumber:12,scorePercent:87,durationSeconds:19,schemaVersion:1};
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
const host='http://127.0.0.1:'+server.address().port,temp=await mkdtemp(join(tmpdir(),'ege5-derivative-'));
const standalone=join(temp,'solo.html');await copyFile(file,standalone);
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({timezoneId:'Europe/Moscow',viewport:{width:1280,height:840},serviceWorkers:'block'});
  const posts=[],requests=[],auth=[],errors=[],unexpected=[];
  let refuse=true,firstAlpha=true;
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
      assert.match(cb,/^pvz12_retry_\d+_\w+$/);auth.push(entered);
      if(entered===code&&firstAlpha){firstAlpha=false;return route.abort()}
      const answer=entered===code?{ok:true,student:{id:studentId,name:'Тест Альфа'}}:
        entered===codeB?{ok:true,studentId:'fictional-derivatives-beta',studentName:'Тест Бета'}:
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
  const login=async value=>{await page.locator('#check:enabled').waitFor();await page.locator('#code').fill(value);await page.locator('#code').press('Enter')};
  await page.goto(host+'/'+encodeURI(file));
  await login('WRONG-FIXTURE');
  await page.getByText('Тестовый отказ по коду').waitFor().catch(async e=>{console.error({requests,auth,errors,unexpected,status:await page.locator('#err').textContent()});throw e});
  await page.evaluate(({mixed,scoped,prior,unrelated,studentId})=>{
    localStorage.setItem('egeStudentId',studentId);localStorage.setItem('egeStudentName','Старый ID без кода');
    localStorage.removeItem('egeStudentCode');localStorage.setItem(mixed,JSON.stringify([prior,...unrelated]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{mixed,scoped,prior,unrelated,studentId});
  await page.reload();
  await page.locator('#code').waitFor();
  assert(await page.locator('#begin').isHidden());
  assert.deepEqual(posts,[]);
  await login(codeB.toLowerCase());
  await page.locator('#known b').getByText('Тест Бета',{exact:true}).waitFor();
  assert.deepEqual(await queue(mixed),[prior,...unrelated]);assert.deepEqual(posts,[]);
  await page.evaluate(()=>['egeStudentId','egeStudentName','egeStudentCode'].forEach(k=>localStorage.removeItem(k)));
  await page.reload();await login(code);
  await page.locator('#known b').getByText('Тест Альфа',{exact:true}).waitFor();
  await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(auth,['WRONG-FIXTURE',codeB,code,code]);assert.deepEqual(await queue(mixed),unrelated);
  assert.deepEqual(posts,[prior]);assert(requests.includes('/shared/interactive/v1/personal-game-results.js'));

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));
  await page.locator('#begin').click();
  await page.locator('#sound').click();
  for(let w=0;w<waves.length;w++){
    await page.locator('#waveTitle').getByText(waves[w].title,{exact:true}).waitFor();
    assert.equal(await page.locator('.card.f').count(),5);
    assert.equal(await page.locator('.card.d').count(),5);
    for(let i=0;i<5;i++){
      const left=page.locator('.f[data-id="'+i+'"]'),right=page.locator('.d[data-id="'+i+'"]');
      const [f,d]=waves[w].pairs[i];
      assert((await left.textContent()).endsWith(f));assert((await right.textContent()).endsWith(d));
      if(w===0&&i===0){
        await left.click();await page.locator('.d[data-id="1"]').click();
        await page.locator('#message').getByText('Сигнал тревоги!',{exact:true}).waitFor();
        await page.locator('.f.wrong').waitFor({state:'detached'});
      }
      await left.click();await right.click();
      await page.locator('.f.matched[data-id="'+i+'"]').waitFor();
    }
    await page.locator('#nextwave').click();
  }
  await page.locator('#result:not(.hidden)').waitFor();
  await page.getByText('Нет связи: результат сохранён в браузере и будет отправлен позже.',{exact:true}).waitFor();
  assert.equal(await page.locator('#rp').textContent(),'95%');
  assert.match(await page.locator('#review').textContent(),/x⁵/);
  assert.equal(posts.length,2);
  const payload=posts[1];assert.equal(payload.scorePercent,95);assert.equal(payload.studentId,studentId);
  assert.equal(payload.testDate,'2026-01-03T22:15:00.000Z');
  assert.equal(payload.testId,testId);assert.equal(payload.topicId,'task-12');assert.equal(payload.taskNumber,12);
  assert.equal(payload.durationSeconds,1);assert.equal(payload.schemaVersion,1);
  assert.deepEqual(Object.keys(payload).sort(),Object.keys(prior).sort());
  assert.deepEqual(await queue(scoped),[{payload,playerKey:''}]);
  refuse=false;
  await page.reload();await page.waitForFunction(k=>localStorage.getItem(k)==='[]',scoped);
  assert.deepEqual(posts,[prior,payload,payload]);assert.deepEqual(await queue(mixed),unrelated);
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
  await disk.locator('#known b').getByText('Автономный ученик',{exact:true}).waitFor();
  await disk.locator('#begin').click();
  await disk.locator('.f[data-id="0"]').click();await disk.locator('.d[data-id="0"]').click();
  await disk.locator('.f.matched').waitFor();
  assert(!diskRequests.includes('script.google.com')&&!diskRequests.includes('arthur200014.github.io'));assert.deepEqual(errors,[]);
  console.log('PASS EGE 5 derivative lab: 4 missions/20 formula pairs, one error → 95%, exact historical task-12 ISO result, scoped retry, offline file');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
