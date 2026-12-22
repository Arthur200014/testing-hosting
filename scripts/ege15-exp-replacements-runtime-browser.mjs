import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
const {chromium}=createRequire(import.meta.url)('playwright');

const deps=process.argv[2],port=19115,base='http://127.0.0.1:'+port;
const resultServer=createServer();
await new Promise((ok,reject)=>resultServer.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+resultServer.address().port;
const project='demo-ega15-exp-replacements-'+randomUUID().slice(0,8),file='EGA/15/3шагап.html',prefix='/testing-hosting/';
const appId='ege15-zootopia-exponential-substitution-factory-v3',room=`sharedInteractives/${appId}/currentSession`,queueKey=appId+':pendingTestResults';
const testId='EGE-15-ZOOTOPIA-EXP-SUBSTITUTION-FACTORY-V3',topicName='Показательные неравенства: замена, интервалы и обратный переход';
const teacherCode='EXP-FACTORY-FIXTURE-'+randomUUID().toUpperCase(),raw=await readFile(file,'utf8');
const digest=s=>createHash('sha256').update(s).digest('hex');
const mathText=value=>value.replace(/<span class="(?:frac|num|den)">|<\/span>/g,'');
assert.equal(digest(raw.slice(0,raw.indexOf("<script>\n'use strict';"))),'d34cdb1de5943775253431fe55d10aec9d1c9578b96663ebaa98cffbffef1869');
const bank=raw.slice(raw.indexOf('const esc='),raw.indexOf('function safeUuid('));
assert.equal(digest(bank),'86ec65d3f1ade8d1ba6a1eb90db8ee452628b23eda0bafdcfeeb025865c1410e');
const tasks=JSON.parse(runInNewContext(bank+'\nJSON.stringify(TASKS)',{},{timeout:1000}));
const distribution=raw.slice(raw.indexOf('function hashSeed('),raw.indexOf('function freshGame('));
assert.equal(digest(distribution),'e3c95437f5b003744e6693a018d832353b8503fa7f99448c400c99c0ea9c0c98');
assert.equal(tasks.length,20);assert(tasks.every(t=>t.steps.length===4&&t.steps[2].kind==='interval'&&t.steps.every(s=>s.options.length===3&&s.options[s.correct])));
assert(!raw.includes('www.gstatic.com/firebasejs')&&!raw.includes('script.google.com')&&!raw.includes('const TEACHER_CODE='));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);assert(!fixture.includes('.firebasedatabase.app'));
const hash=digest(teacherCode);
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega15-exp-replacements-'));
const standalone=join(temp,'factory.html');await writeFile(standalone,fixture);
const posts=[],requests=[],auth=[],errors=[],unexpected=[],accepted=new Map();let rejectId='';
const old={eventId:'legacy-exp-factory-result',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Ранее сыграл',
 testId,testName:'Фабрика замен: интервалы',testDate:'2026-03-08',topicId:'task-15',topicName,taskNumber:15,
 score:1,maxScore:4,percent:25,durationSec:5,startedAt:1,finishedAt:5001,completedAt:5001,completedAnswers:1,attemptedQuestions:1,studentMode:1,early:false};
const unrelated={...old,eventId:'unrelated',testId:'foreign-fixture'};
const profiles={PUPILA:{data:{student:{id:'fixture-a',name:'Ученица Альфа'}}},PUPILB:{student:{studentId:'fixture-b',studentName:'Ученик Бета'}},
 PUPILS:{student:{id:'fixture-s',name:'Ученик Один'}}};
resultServer.on('request',async(req,res)=>{
  if(req.method==='GET'&&req.url==='/departure'){res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Fixture exit</title>');return}
  if(req.method!=='POST'||req.url!=='/result'){res.writeHead(404).end();return}
  try{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const p=JSON.parse(Buffer.concat(chunks).toString());posts.push({p,mode:req.headers['sec-fetch-mode']});
    assert.match(req.headers['content-type'],/^text\/plain/i);
    assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.taskNumber,15);assert.equal(p.topicId,'task-15');
    assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicName,topicName);assert.equal(p.percent,Math.round(p.score/p.maxScore*100));
    assert.deepEqual(Object.keys(p).sort(),[...Object.keys(old),'action','programId'].sort());
    assert(Number(p.durationSec)>=1);assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
    const wrong=p.eventId===rejectId,duplicate=accepted.has(p.eventId);
    if(!wrong&&!duplicate)accepted.set(p.eventId,p);
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ok:true,eventId:wrong?'bad-receipt':p.eventId,saved:true,duplicate}));
  }catch(e){errors.push(e.message);res.writeHead(400).end(JSON.stringify({ok:false}));}
});
async function readDb(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>readDb('/state/game');
async function until(fn,label){
  for(let i=0;i<130;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await readDb()===null}catch{return false}},'loopback fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false,reuse}={}){
    if(reuse){const page=await reuse.newPage();page.on('pageerror',err=>errors.push(client+': '+err.message));await page.goto(origin+prefix+file);return page}
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk,timezoneId:'Europe/Moscow'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old,unrelated})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([old,unrelated]));
      }
    },{port,legacy,key:queueKey,old,unrelated});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(prefix.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base||u.origin===origin&&u.pathname==='/departure')return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html; charset=utf-8',body:fixture});
      if((u.origin===origin||disk&&u.hostname==='arthur200014.github.io')&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.match(callback,/^egeV_\d+_\w+$/);assert.equal(u.searchParams.get('action'),'validateStudent');assert.equal(u.searchParams.has('_'),false);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,...profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST')return r.continue();
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(client+': '+err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    page.on('dialog',dialog=>{errors.push(client+': '+dialog.message());return dialog.accept()});
    await page.goto(disk?pathToFileURL(standalone).href:origin+prefix+file);
    return page;
  }
  async function teacherLogin(page,code=teacherCode){
    await page.locator('#jointLaunch').click();await page.locator('#asTeacher').click();
    await page.locator('#teacherCode').fill(code);await page.locator('#teacherGo').click();
  }
  async function openRoom(page,{limit=1,restore=false,unlocked=false}={}){
    if(!unlocked)await teacherLogin(page);
    if(restore)await page.locator('#restoreBtn').click();
    else{await page.locator('#newBtn').click();await page.locator(limit===2?'#twoBtn':'#oneBtn').click()}
    await page.locator('#lessonPanel:not(.hidden)').waitFor();
    await page.locator('#boardTools:not(.hidden)').waitFor();
  }
  async function learner(page,code,{wait=true}={}){
    await page.locator('#jointLaunch').click();await page.locator('#asStudent').click();
    if(code)await page.locator('#joinCode').fill(code);
    else assert(await page.locator('#joinCode').inputValue());
    await page.locator('#joinBtn').click();
    if(wait)await page.locator('#lessonPanel:not(.hidden)').waitFor();
  }
  async function start(teacher){
    await teacher.locator('#startBtn:enabled').click();
    return until(async()=>{const g=await game();return g?.status==='playing'?g:null},'lesson starts');
  }
  async function play(page,owner,{wrong=false,observer,beforeNext}={}){
    const g=await game(),i=g.index,entry=g.deck[i];assert(entry);
    assert.equal(entry.owner,owner);assert.equal(g.turnKey,owner);
    const t=tasks[entry.taskIndex];
    await page.waitForFunction(n=>document.getElementById('taskNow').textContent===String(n),entry.n);
    assert.equal(await page.locator('#expression').textContent(),mathText(t.expression));
    if(observer){
      await observer.locator('#gameScreen.observer-lock:not(.hidden)').waitFor();
      assert.equal(await observer.locator('.choice:enabled').count(),0);
    }
    for(let j=0;j<4;j++){
      const step=t.steps[j];
      await page.waitForFunction(n=>document.getElementById('stepNow').textContent===String(n),j+1);
      assert.equal(await page.locator('#question').textContent(),mathText(step.question));
      if(step.kind==='interval'){
        assert.deepEqual(await page.locator('.choice svg.interval-svg').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label'))),step.options.map(o=>o.label));
        assert.equal(await page.locator('.choice.interval-choice').count(),3);
      }else{
        assert.deepEqual(await page.locator('.choice .formula').allTextContents(),step.options.map(mathText));
      }
      if(wrong&&j===0){
        const incorrect=(step.correct+1)%3;await page.locator(`.choice[data-index="${incorrect}"]:enabled`).click();
        await page.locator(`.choice[data-index="${incorrect}"].wrong:disabled`).waitFor();
        await until(async()=> (await game()).attempts?.[owner]?.[i]?.wrong?.[0]?.includes(incorrect),'wrong step saved');
      }
      const right=page.locator(`.choice[data-index="${step.correct}"]:enabled`);
      if(i===1&&j===0)await right.press('Enter');else await right.click();
    }
    await page.locator('#nextBtn:visible:enabled').waitFor();assert.equal(await page.locator('.chain-step.filled').count(),4);
    if(beforeNext)await beforeNext();
    await page.locator('#nextBtn:visible:enabled').click();
    await until(async()=>{const live=await game();return live.index===i+1||live.status==='finished'},'confirmed advance');
  }
  const queue=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  let pairA=await visit('pair-a');await learner(pairA,'PUPILA',{wait:false});
  await pairA.getByText('Учитель ещё не открыл занятие',{exact:true}).waitFor();
  assert.equal(await game(),null);assert.deepEqual(posts,[]);
  let teacher=await visit('teacher',{legacy:true});await teacherLogin(teacher,'WRONG-FIXTURE');
  await teacher.getByText('Неверный код',{exact:true}).waitFor();assert.deepEqual(posts,[]);
  await teacher.locator('#teacherCode').fill(teacherCode);await teacher.locator('#teacherGo').click();
  await openRoom(teacher,{limit:2,unlocked:true});assert.equal((await readDb('/meta')).schemaVersion,4);
  await until(()=>accepted.has(old.eventId),'legacy payload accepted once');
  assert.deepEqual(accepted.get(old.eventId),{...old,action:'submitTest',programId:'EGE_MATH'});
  assert.deepEqual(await queue(teacher),[unrelated]);
  const pairB=await visit('pair-b');await learner(pairB,'PUPILB');
  await until(async()=>{const g=await game();return g?.players?.p1?.verifiedStudentId==='fixture-a'&&g.players?.p2?.verifiedStudentId==='fixture-b'},'both fake learners verified');
  const started=await start(teacher);assert.deepEqual(started.playerOrder,['p1','p2']);assert.equal(started.deck.length,20);
  assert.equal(new Set(started.deck.map(x=>x.taskIndex)).size,20);
  for(const [i,entry] of started.deck.entries()){assert.equal(entry.owner,i%2?'p2':'p1');assert.equal(entry.n,Math.floor(i/2)+1);}
  await teacher.mouse.move(840,340);await pairA.locator('#teacherCursor:not(.hidden)').waitFor();
  await teacher.locator('[data-tool="pen"]').click();
  await teacher.mouse.move(110,290);await teacher.mouse.down();await teacher.mouse.move(250,380,{steps:10});await teacher.mouse.up();
  await pairA.locator('#boardSvg path[stroke="#ffd16d"]').waitFor();
  await teacher.locator('#boardUndo').click();await pairA.locator('#boardSvg path').waitFor({state:'detached'});
  await teacher.mouse.move(120,310);await teacher.mouse.down();await teacher.mouse.move(235,390,{steps:10});await teacher.mouse.up();
  await pairB.locator('#boardSvg path').waitFor();
  await teacher.locator('#boardClear').click();await pairB.locator('#boardSvg path').waitFor({state:'detached'});
  await teacher.locator('[data-tool="cursor"]').click();
  await play(pairA,'p1',{wrong:true,observer:pairB});await play(pairB,'p2',{observer:pairA});
  const progress=await game();assert.equal(progress.stats.p1.score,3);assert.equal(progress.stats.p2.score,4);
  const initialTeacher=teacher;teacher=await visit('restored-teacher');await openRoom(teacher,{restore:true});assert.equal((await game()).sessionId,progress.sessionId);
  pairA=await visit('restored-student',{reuse:pairA.context()});await learner(pairA);assert.deepEqual((await game()).playerOrder,['p1','p2']);
  assert.equal((await game()).index,2);
  rejectId=progress.eventIds.p2;
  const fixed=new Date('2099-01-03T22:15:00Z');
  for(let i=2;i<20;i++)await play(i%2?pairB:pairA,i%2?'p2':'p1',{
    observer:i%2?pairA:pairB,beforeNext:i===19?async()=>{
      for(const page of [initialTeacher,teacher,...pairA.context().pages(),pairB])await page.clock.setFixedTime(fixed);
    }:undefined
  });
  await until(async()=>{const g=await game();return g?.submissions?.p1?.status==='saved'&&g?.submissions?.p2?.status==='queued'},'exact and mismatched receipts distinguished');
  const done=await game();assert.equal(done.stats.p1.completed,10);assert.equal(done.stats.p2.completed,10);
  assert.equal(done.stats.p1.score,39);assert.equal(done.stats.p2.score,40);
  assert.equal(await pairA.locator('#finalPercent').textContent(),'98%');assert.equal(await pairB.locator('#finalPercent').textContent(),'100%');
  assert.equal(accepted.get(progress.eventIds.p1).testDate,'2099-01-03','old result date uses UTC');
  const retryId=rejectId;
  assert((await queue(pairB)).some(p=>p.eventId===retryId&&!Object.hasOwn(p,'payload')&&p.maxScore===40));
  await pairB.goto(origin+'/departure');
  await until(()=>posts.some(x=>x.p.eventId===retryId&&x.mode==='no-cors'),'same ID sent by actual pagehide beacon');
  rejectId='';await pairB.goto(origin+prefix+file);await learner(pairB);
  await until(async()=> (await game()).submissions?.p2?.status==='saved','same room and event replay saved');
  const replay=posts.filter(row=>row.p.eventId===retryId).map(row=>row.p);
  assert(replay.length>=3);for(const p of replay)assert.deepEqual(p,replay[0]);
  assert.equal(accepted.get(progress.eventIds.p1).percent,98);assert.equal(accepted.get(retryId).percent,100);
  await initialTeacher.context().close();await teacher.context().close();await pairA.context().close();await pairB.context().close();
  console.log('Фабрика: 20 неравенств × 4 шага (по 10 на ученика), все 20 числовых прямых, 98/100%, ходы, курсор и карандаш/отмена/очистка, восстановление, отказ и повтор неизменного ID, исходный UTC и поля результата.');

  teacher=await visit('solo-teacher');await openRoom(teacher);
  const solo=await visit('solo');await learner(solo,'PUPILS');
  await until(async()=> (await game())?.players?.p1?.verifiedStudentId==='fixture-s','solo pupil verified');
  const single=await start(teacher);assert.equal(single.deck.length,10);
  assert.deepEqual(new Set(single.deck.map(item=>tasks[item.taskIndex].skill)),new Set(tasks.map(t=>t.skill)));
  await play(solo,'p1');
  const soloId=single.eventIds.p1;
  await solo.goto(origin+'/departure');
  await until(()=>accepted.has(soloId),'partial beacon sent on actual departure');
  assert.equal(posts.filter(({p})=>p.eventId===soloId).length,1);
  const exiting=accepted.get(soloId);
  assert.equal(exiting.studentMode,1);assert.equal(exiting.maxScore,4);assert.equal(exiting.percent,100);
  assert.equal(exiting.completedAnswers,1);assert.equal(exiting.attemptedQuestions,1);assert.equal(exiting.early,true);
  await teacher.locator('#finishLessonBtn').click();
  await until(async()=> (await game())?.submissions?.p1?.status==='saved','partial teacher finish confirmed');
  assert.equal((await game()).early,true);assert.equal(await teacher.locator('#finalCount').textContent(),'4 из 4');
  console.log('Фабрика: по одному заданию каждого из 10 типов в режиме на одного; выход отправил один частичный результат с прежним ID, преподаватель завершил и засчитал только 4 выполненных шага.');

  const disk=await visit('disk',{disk:true});await disk.getByRole('heading',{name:'Фабрика замен'}).waitFor();
  await disk.locator('#jointLaunch').click();await disk.locator('#asStudent').click();await disk.locator('#joinCode').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle local download makes no core request');
  assert.deepEqual(new Set(auth),new Set(Object.keys(profiles)));assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('Фабрика: один скачанный HTML показывает обложку и экран входа без сети; само совместное занятие требует подключения.');
} finally {await browser?.close();emulator.kill();resultServer.closeAllConnections();resultServer.close();await rm(temp,{recursive:true,force:true});}
