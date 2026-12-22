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

const file='EGA/15/obr.html', raw=await readFile(file,'utf8');
const checksum=s=>createHash('sha256').update(s).digest('hex');
assert.equal(checksum(raw.slice(0,raw.indexOf('\n<!-- EGE-RESULTS-RUNTIME:BEGIN -->'))),
  '651257cc4351215cb5af8766dbcdee6992f5cc7bbaad24f238a357ce77980a63');
const bank=raw.slice(raw.indexOf('    const cases='),raw.indexOf('    const $='));
assert.equal(checksum(bank),'aab5f1fb4b4cc234056abb771b0776a584ab2b58268c23008cc5f1bd43c59cac');
const cases=JSON.parse(runInNewContext(bank+'\nJSON.stringify(cases)',{},{timeout:1000}));
assert.equal(cases.length,15);
assert(cases.every(c=>c.tc.includes(c.valid)&&c.xc.includes(c.x)));

const legacy='egePendingTestResults', testId='EGE-15-INVERSE-SUBSTITUTION-PORTAL-V1';
const studentId='fictional-portal-alfa', code='FAKE-EGE15-ALFA', unknown='FAKE-EGE15-WRONG';
const scoped=id=>legacy+':'+testId+':'+encodeURIComponent(id);
const prior={action:'submitTest',eventId:'legacy-portal-1',studentId,testId,
  topicId:'task-15',topicName:'Неравенства — обратная замена и интервалы',taskNumber:15,
  testDate:'2026-01-03',scorePercent:80,durationSeconds:55,schemaVersion:1};
const byCode={...prior,eventId:'legacy-offline-portal-1',studentId:code};
const unrelated=[{...prior,eventId:'different-game',testId:'fake-other'},
  {...prior,eventId:'different-student',studentId:'other-fictional'},null];
const server=createServer(async (req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname.slice(1));
  if(path!==file&&!/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path))return res.writeHead(404).end();
  try{res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}).end(await readFile(path));}
  catch{res.destroy();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const temp=await mkdtemp(join(tmpdir(),'ega15-portal-'));
const local=join(temp,'obr.html');
await copyFile(file,local);
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.EGE15_PORTAL_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const main=await browser.newContext({serviceWorkers:'block',timezoneId:'Europe/Moscow',viewport:{width:1360,height:840}});
  const posts=[],auth=[],scripts=[],errors=[],unexpected=[];
  let rejectNew=true;
  await main.route(/^https?:\/\//,async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===origin){if(u.pathname.endsWith('.js'))scripts.push(u.pathname);return route.continue();}
    if(u.hostname==='fonts.googleapis.com')return route.fulfill({contentType:'text/css',body:''});
    if(u.hostname==='fonts.gstatic.com')return route.abort();
    if(u.hostname!=='script.google.com'){unexpected.push(u.hostname);return route.abort();}
    if(req.method()==='GET'){
      const cb=u.searchParams.get('callback'),entered=u.searchParams.get('code');
      assert.equal(u.searchParams.get('action'),'validateStudent');
      assert.match(cb,/^__inversePortal_\d+_\w+$/);
      assert.match(u.searchParams.get('_'),/^\d+$/);
      auth.push(entered);
      const result=entered===code?{result:{student:{id:studentId,name:'Тест Альфа'}}}:{ok:false,error:'Тестовый отказ по коду'};
      return route.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(result)+');'});
    }
    assert.equal(req.method(),'POST');
    assert.match(req.headers()['content-type'],/^text\/plain/i);
    const payload=req.postDataJSON();posts.push(payload);
    const answer=rejectNew&&payload.eventId!==prior.eventId&&payload.eventId!==byCode.eventId
      ? {ok:true,saved:true,eventId:'wrong-receipt'}:{ok:true,saved:true,eventId:payload.eventId};
    return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await main.newPage();
  page.on('pageerror',err=>errors.push(String(err)));
  page.setDefaultTimeout(7500);
  const waitQueue=(page,key,count)=>page.waitForFunction(([key,count])=>JSON.parse(localStorage.getItem(key)||'[]').length===count,[key,count]);
  const queue=(page,key)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),key);
  const pick=(page,v,s)=>page.locator('.choice').filter({has:page.getByText(v+' ∈ '+s,{exact:true})});
  const authAs=async (page,code)=>{
    await page.locator('#studentCode').fill(code.toLowerCase());
    await page.locator('#studentCode').press('Enter');
  };
  await page.goto(origin+'/'+file);
  await page.evaluate(({legacy,prior,byCode,unrelated,scoped})=>{
    localStorage.setItem(legacy,JSON.stringify([prior,byCode,...unrelated]));
    localStorage.setItem(scoped,JSON.stringify([{payload:prior,playerKey:''}]));
  },{legacy,prior,byCode,unrelated,scoped:scoped(studentId)});
  await page.reload();
  await authAs(page,unknown);
  await page.getByText('Тестовый отказ по коду').waitFor();
  assert.deepEqual(posts,[]);
  assert.deepEqual(await queue(page,legacy),[prior,byCode,...unrelated]);
  await authAs(page,code);
  await page.getByText('Тест Альфа · '+code,{exact:true}).waitFor();
  await waitQueue(page,scoped(studentId),0);
  await waitQueue(page,scoped(code),0);
  assert.deepEqual(posts.map(p=>p.eventId).sort(),[prior.eventId,byCode.eventId].sort());
  assert.deepEqual(posts.find(p=>p.eventId===prior.eventId),prior);
  assert.deepEqual(posts.find(p=>p.eventId===byCode.eventId),byCode);
  assert.deepEqual(await queue(page,legacy),unrelated);
  assert(scripts.includes('/shared/interactive/v1/personal-game-results.js'));
  assert(scripts.includes('/shared/interactive/v1/platform-data.js'));
  assert(!scripts.some(p=>p.includes('firebase')));
  console.log('Портал: отказ по коду, прежний результат по ID и прежний результат офлайн по коду; чужие записи не отправлены.');

  await page.clock.setFixedTime(new Date('2026-01-03T22:15:00Z'));
  for(let i=0;i<cases.length;i++){
    const c=cases[i];
    await page.getByText(`Маршрут ${i+1} из 15`,{exact:true}).waitFor();
    assert.equal(await page.locator('#formula').textContent(),c.f);
    if(i===0){
      await pick(page,'t',c.tc.find(s=>s!==c.valid)).click();
      await page.locator('#toast.show').waitFor();
      await page.waitForFunction(()=>!document.getElementById('toast').classList.contains('show'));
      const a=await page.locator('#ticket').boundingBox(), b=await pick(page,'t',c.valid).boundingBox();
      assert(a&&b);
      await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
      await page.mouse.down();
      await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});
      await page.mouse.up();
    }else{
      await pick(page,'t',c.valid).click();
    }
    await page.getByText('Этап 2 · обратный переход к x',{exact:true}).waitFor();
    await pick(page,'x',c.x).click();
    await page.locator('#done.show').waitFor();
    assert.equal(await page.locator('#doneText').textContent(),c.rule);
    await page.locator('#nextBtn').click();
    if(i<14)assert.equal(posts.length,2,'no result during unfinished routes');
  }
  await page.getByText('Нет связи: результат сохранён для повторной отправки.',{exact:true}).waitFor();
  assert.equal(await page.locator('#resultPercent').textContent(),'97%');
  assert.equal(await page.locator('#resultPoints').textContent(),'29/30');
  assert.equal(posts.length,3);
  const sent=posts[2];
  assert.deepEqual(Object.keys(sent).sort(),Object.keys(prior).sort());
  for(const field of ['action','studentId','testId','topicId','topicName','taskNumber','schemaVersion'])assert.equal(sent[field],prior[field]);
  assert.equal(sent.testDate,'2026-01-04','retain browser-local date, not UTC');
  assert.equal(sent.scorePercent,97);
  assert.match(sent.eventId,new RegExp('^'+testId+'-'+studentId+'-\\d+-\\w+$'));
  assert(sent.durationSeconds>=1);
  assert.deepEqual(await queue(page,scoped(studentId)),[{payload:sent,playerKey:''}]);
  rejectNew=false;
  await page.locator('#restartBtn').click();
  await page.locator('#loginOverlay').waitFor();
  await page.waitForFunction(code=>document.getElementById('studentCode').value===code,code);
  assert.equal(posts.length,3,'no retry before an identity resumes');
  await page.locator('#startBtn').click();
  await page.getByText('Тест Альфа · '+code,{exact:true}).waitFor();
  await waitQueue(page,scoped(studentId),0);
  assert.deepEqual(posts[3],sent);
  assert.equal(posts.length,4);
  assert.deepEqual(auth,[unknown,code]);
  assert.deepEqual(await queue(page,legacy),unrelated);
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  await main.close();
  console.log('Портал: 15 маршрутов × 2 этапа, перетаскивание и исправление ошибки, 29/30 (97%), старые поля и локальная дата, отказ и повтор неизменного eventId.');

  const disk=await browser.newContext({serviceWorkers:'block',offline:true,viewport:{width:390,height:844}});
  const diskErrors=[],outside=[];
  await disk.route(/^https?:\/\//,route=>{
    const u=new URL(route.request().url());
    if(!['fonts.googleapis.com','fonts.gstatic.com','script.google.com'].includes(u.hostname))outside.push(u.hostname);
    return route.abort();
  });
  const localPage=await disk.newPage();
  localPage.on('pageerror',err=>diskErrors.push(String(err)));
  await localPage.goto(pathToFileURL(local).href);
  await localPage.evaluate(()=>{
    localStorage.setItem('egeStudentId','old-other-pupil');
    localStorage.setItem('egeStudentName','Старой профиль');
    localStorage.setItem('egeStudentCode','FAKE-OLD-CODE');
  });
  await authAs(localPage,'FAKE-NEW-CODE');
  localPage.setDefaultTimeout(7500);
  await localPage.locator('#loginOverlay').waitFor({state:'hidden'});
  assert.equal(await localPage.locator('#studentLabel').textContent(),'Код FAKE-NEW-CODE');
  assert.deepEqual(await localPage.evaluate(()=>['egeStudentId','egeStudentName','egeStudentCode'].map(k=>localStorage.getItem(k))),[null,null,'FAKE-NEW-CODE']);
  await pick(localPage,'t',cases[0].valid).click();
  await pick(localPage,'x',cases[0].x).click();
  await localPage.locator('#done.show').waitFor();
  assert.equal(await localPage.locator('#score').textContent(),'2/30');
  assert.deepEqual(await queue(localPage,scoped('FAKE-NEW-CODE')),[]);
  assert.deepEqual(outside,[]);
  assert.deepEqual(diskErrors,[]);
  await disk.close();
  console.log('Портал: один открытый с диска HTML без модулей по сети; офлайн-вход не наследует чужой ID, неполное прохождение не записывается.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok=>server.close(ok));
  await rm(temp,{recursive:true,force:true});
}
