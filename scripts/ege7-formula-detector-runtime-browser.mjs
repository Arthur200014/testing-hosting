import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],origin='http://127.0.0.1:8787';
const port=19037,base='http://127.0.0.1:'+port,project='demo-ega7-detector-'+randomUUID().slice(0,8);
const file='EGA/7/correct.html',subpath='/testing-hosting/',appId='ege07-formula-detector-correct3-v3-fullboard';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-07-VYCHISLENIYA-SVOYSTVA-TRUE-FALSE';
const teacherCode='SYNTHETIC-EGE7-'+randomUUID().toUpperCase(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('window.FORMULA_ITEMS='),raw.indexOf('for(let i=0;i<13;'));
assert.equal(createHash('sha256').update(bank).digest('hex'),'f07af6dd5f0e63947b995f6ab3a43f3b6ef887dca615905927a016835ca1655a');
const bankFixture={window:{}};runInNewContext(bank,bankFixture,{timeout:1000});
const pool=bankFixture.window.FORMULA_ITEMS;
assert(pool.length>=40);const byId=Object.fromEntries(pool.map(q=>[q.id,q]));
assert.match(raw,/realtime\.createDrawing\(\{path:"state\/strokes"\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app')&&!fixture.includes('script.google.com'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/, "teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega7-detector-'));
const standalone=join(temp,'solo-detector.html');await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={eventId:'legacy-detector-event',studentId:'fixture-old',studentName:'Ученик Очередь',studentCode:'FIXTUREOLD',
  testId,testName:'Детектор формул · Верно или неверно · задание 7',testDate:'2026-03-08',topicId:'task-07',
  topicName:'Вычисления и преобразования: свойства выражений',taskNumber:7,score:1,maxScore:2,percent:50,scorePercent:50,
  durationSec:5,durationSeconds:5,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',completedAt:'2026-03-08T11:00:05.000Z',
  answersCount:2,attemptsCount:3,studentMode:'1_student',sessionId:'old-session',partial:false,schemaVersion:4};
const profiles={PUPILA:{id:'fixture-a',fullName:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',name:'Ученик Бета'},
  PUPILS:{studentId:'fixture-s',studentName:'Ученик Соло'},PUPILP:{studentId:'fixture-p',name:'Ученик Частично'}};
let refuseId='';
async function db(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
  for(let i=0;i<140;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk,timezoneId:'Europe/Moscow'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([old]));
      }
    },{port,legacy,key:queueKey,old});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^[A-Za-z0-9_]+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,data:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,4);
        assert.equal(p.taskNumber,7);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-07');
        assert.equal(p.scorePercent,p.percent);assert.equal(p.durationSeconds,p.durationSec);assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
        assert.equal(Object.hasOwn(p,'_playerKey'),false);
        if(p.eventId===refuseId)return r.fulfill({json:{ok:true,eventId:'unrelated-receipt'}});
        const duplicate=accepted.has(p.eventId);if(!duplicate)accepted.set(p.eventId,p);
        return r.fulfill({json:{ok:true,eventId:p.eventId,duplicate}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.startsWith('/npm/katex@0.16.9/dist/')){
        if(u.pathname.endsWith('.js'))return js('window.katex={render(tex,element){element.textContent=tex}}');
        return r.fulfill({contentType:'text/css',body:''});
      }
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(client+': '+err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  async function learner(page,code){
    await page.locator('#sharedStart').click();
    await page.locator('#openStudent').click();
    await page.locator('#sharedStudentCode').fill(code);
    await page.locator('#validateStudent').click();
  }
  async function unlock(page,code=teacherCode){
    await page.locator('#sharedStart').click();
    await page.locator('#openTeacher').click();
    await page.locator('#teacherCode').fill(code);
    await page.locator('#teacherUnlock').click();
  }
  async function openRoom(page,{restore=false,limit=1,alreadyUnlocked=false}={}){
    if(!alreadyUnlocked)await unlock(page);
    if(restore)await page.locator('#restoreTeacher').click();
    else{
      await page.locator('#newTeacher').click();
      await page.locator('[data-limit="'+limit+'"]').click();
      await page.locator('#createSession:enabled').click();
    }
    await page.locator('#sharedGate.shared-hidden').waitFor({state:'attached'});
  }
  async function play(page,owner,{wrong=false,drag=false,observer}={}){
    const before=await game(),i=before.indices[owner]||0,q=byId[before.decks[owner][i]];
    assert.equal(before.turnKey,owner);assert(q);
    await page.locator('#statement').getByText(q.f,{exact:true}).waitFor();
    const button=value=>page.locator((value?'#trueBin':'#falseBin')+':enabled');
    if(wrong){
      await button(!q.v).click();
      await page.locator('#feedback.wrong').waitFor();
      assert.equal((await game()).turnKey,owner);
    }
    if(drag){
      await button(q.v).waitFor();
      const statement=page.locator('#statement');
      await statement.scrollIntoViewIfNeeded();
      const card=await statement.boundingBox();
      assert(card);const x=card.x+card.width*.5,y=card.y+card.height*.5;
      assert(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('#statement')?.id==='statement',{x,y}),'pointer starts over the real statement');
      await page.mouse.move(x,y);await page.mouse.down();
      await page.locator('#statement.dragging').waitFor();
      await page.mouse.move(x+(q.v?140:-140),y,{steps:10});
      if(observer){
        await until(async()=> (await db('/interactions/cardDrag'))?.playerKey===owner,'real drag synchronized to the room');
        await observer.waitForFunction(()=>document.querySelector('#statement').style.transform.includes('translateX'));
      }
      await page.mouse.up();
    }else await button(q.v).click();
    await until(async()=> (await game()).indices?.[owner]===i+1,'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy payload replays');
  assert.deepEqual(posts.map(x=>x.p),[{...old,action:'submitTest',programId:'EGE_MATH'}]);
  await oldBrowser.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  await oldBrowser.context().close();
  await learner(a,'PUPILA');
  await a.locator('#studentAuthMsg').getByText('Учитель ещё не открыл занятие',{exact:false}).waitFor();
  assert.equal(await db('/meta'),null);
  await unlock(teacher,'WRONG-FIXTURE');
  await teacher.locator('#teacherMsg').getByText('Неверный код учителя.',{exact:false}).waitFor();
  assert.equal(await db('/meta'),null);
  await teacher.locator('#teacherCode').fill(teacherCode);
  await teacher.locator('#teacherUnlock').click();
  await openRoom(teacher,{limit:2,alreadyUnlocked:true});
  await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return g?.players?.student_PUPILA?.studentId==='fixture-a'&&g.players?.student_PUPILB?.studentId==='fixture-b'},'two verified pupils with old data/fullName alias');
  await teacher.locator('#startBtn:enabled').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  const [ka,kb]=started.playerOrder,first=ka==='student_PUPILA'?a:b,second=kb==='student_PUPILA'?a:b;
  assert.equal((await db('/meta')).schemaVersion,4);
  assert.equal(started.decks[ka].length,20);assert.equal(started.decks[kb].length,20);
  assert.equal(new Set([...started.decks[ka],...started.decks[kb]]).size,40);
  await second.locator('#trueBin:disabled').waitFor();
  await teacher.locator('[data-tool="pen"]').click();
  await teacher.locator('[data-color="#2563eb"]').click();
  await teacher.locator('[data-width="11"]').click();
  const board=await teacher.locator('.board-layer').boundingBox();assert(board);
  const x=board.x+board.width*.36,y=board.y+Math.min(300,board.height*.42);
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+110,y+38,{steps:10});await teacher.mouse.up();
  for(const p of [first,second]){
    const line=p.locator('.board-layer path[data-stroke-id][opacity="1"]').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#2563eb');assert.equal(await line.getAttribute('stroke-width'),'11');
  }
  await first.locator('.teacher-pointer').waitFor();
  await teacher.locator('#clearBoard').click();
  await first.locator('.board-layer path[data-stroke-id]').first().waitFor({state:'detached'});
  await teacher.locator('[data-tool="pointer"]').click();
  await play(first,ka,{wrong:true});await play(second,kb,{drag:true,observer:first});
  const progress=await game();
  assert.equal(progress.stats[ka].score,0);assert.equal(progress.stats[kb].score,1);
  refuseId=progress.eventIds[kb];
  await teacher.locator('#teacherFinish').click();
  await teacher.locator('#result.show').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact ack accepted and wrong ack queued');
  const pending=await second.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.eventId===refuseId&&row.scorePercent===100&&!Object.hasOwn(row,'_playerKey')));
  refuseId='';
  await second.reload();
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same event acknowledged after restore');
  const retryPayloads=posts.filter(row=>row.p.eventId===progress.eventIds[kb]).map(row=>row.p);
  assert(retryPayloads.length>=2);
  for(const attempt of retryPayloads)assert.deepEqual(attempt,retryPayloads[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds[kb]).scorePercent,100);
  await teacher.reload();
  await openRoom(teacher,{restore:true});
  assert.equal((await game()).sessionId,progress.sessionId);
  assert.equal((await game()).status,'finished');
  const before=posts.length;
  await first.reload();
  await Promise.all([a.context().close(),b.context().close()]);
  assert.equal(posts.length,before,'finished pages do not send another result');

  await teacher.locator('#leaveSession').click();
  await openRoom(teacher);
  const solo=await visit('solo');
  await learner(solo,'PUPILS');
  await until(async()=> (await game()).players?.student_PUPILS?.studentId==='fixture-s','solo pupil verified');
  await teacher.locator('#startBtn:enabled').click();
  const soloGame=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo starts');
  assert.equal(soloGame.decks.student_PUPILS.length,20);
  for(let i=0;i<20;i++)await play(solo,'student_PUPILS',{wrong:i===0});
  await until(async()=> (await game()).submissions?.student_PUPILS?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats.student_PUPILS.completed,20);
  assert.equal(accepted.get(soloGame.eventIds.student_PUPILS).scorePercent,95);
  assert.equal(accepted.size,4);
  await solo.context().close();

  await teacher.locator('#leaveSession').click();await openRoom(teacher);
  const partial=await visit('partial');await learner(partial,'PUPILP');
  await until(async()=> (await game()).players?.student_PUPILP?.studentId==='fixture-p','partial pupil verified');
  await teacher.locator('#startBtn:enabled').click();
  await until(async()=> (await game())?.status==='playing','partial game starts');
  await play(partial,'student_PUPILP');
  const partialId=(await game()).eventIds.student_PUPILP;
  await partial.goto('about:blank');
  await until(()=>accepted.has(partialId),'partial progress sent at actual page exit');
  assert.equal(posts.filter(({p})=>p.eventId===partialId).length,1);
  assert.equal(accepted.get(partialId).partial,true);
  assert.equal(accepted.get(partialId).maxScore,1);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILP','PUPILS']);

  const disk=await visit('disk',{disk:true});
  await disk.locator('#sharedStart').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle standalone loads no core');
  await disk.context().setOffline(false);await unlock(disk);
  await disk.locator('#restoreTeacher:visible').waitFor();
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('EGE 7 Formula Detector Chromium PASS: paired wait/turns/drag/ink, 20 solo cards, stable legacy/partial/final results, restore and standalone.');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
