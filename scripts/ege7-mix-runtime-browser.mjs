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
const port=19047,base='http://127.0.0.1:'+port,project='demo-ega7-mix-'+randomUUID().slice(0,8);
const file='EGA/7/mix.html',subpath='/testing-hosting/',appId='EGE-07-SHREK-SWAMP-MIX24-SHARED';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-07-TOP-ZADACH-SWAMP-ARCADE';
const teacherCode='SYNTHETIC-MIX7-'+randomUUID().toUpperCase(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('const Q=['),raw.indexOf('];',raw.indexOf('const Q=['))+2);
assert.equal(createHash('sha256').update(bank).digest('hex'),'3d8047e4f94805f364503814c8ade924e7bf6bb318cd652af6d0520423731600');
const pool=JSON.parse(runInNewContext(bank+'\nJSON.stringify(Q)',{}, {timeout:1000}));
assert.equal(pool.length,10);
assert.match(raw,/realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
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
const temp=await mkdtemp(join(tmpdir(),'ega7-mix-'));
const standalone=join(temp,'solo-mix.html');await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={eventId:'legacy-mix-event',studentId:'fixture-old',studentName:'Ученик Очередь',studentCode:'FIXTUREOLD',
  testId,testName:'Топь Задач №7 · болото Шрека',testDate:'2026-03-08',topicId:'task-07',
  topicName:'Вычисление значений выражений',taskNumber:7,score:1,maxScore:2,percent:50,scorePercent:50,
  durationSec:5,durationSeconds:5,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',completedAt:'2026-03-08T11:00:05.000Z',
  answersCount:3,attemptsCount:3,mode:1,studentLimit:1,endedEarly:false,correctCount:1,totalQuestions:2,schemaVersion:2};
const profiles={PUPILA:{id:'fixture-a',name:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',name:'Ученик Бета'},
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
        return js(callback+'('+JSON.stringify({ok:true,result:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,2);
        assert.equal(p.taskNumber,7);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-07');
        assert.equal(p.scorePercent,p.percent);assert.equal(p.durationSeconds,p.durationSec);assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
        assert.equal(Object.hasOwn(p,'_playerKey'),false);assert.equal(p.answerCount,undefined);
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
  const modalButton=(page,text)=>page.locator('#lessonModalActions').getByRole('button',{name:text,exact:true});
  async function learner(page,code){
    await page.locator('#lessonLauncher').click();
    await modalButton(page,'Войти как ученик').click();
    await page.locator('#studentCodeInput').fill(code);
    await modalButton(page,'Подключиться').click();
  }
  async function unlock(page,code=teacherCode){
    await page.locator('#lessonLauncher').click();
    await modalButton(page,'Войти как учитель').click();
    await page.locator('#teacherCodeInput').fill(code);
    await modalButton(page,'Войти').click();
  }
  async function openRoom(page,{restore=false,limit=1,alreadyUnlocked=false}={}){
    if(!alreadyUnlocked)await unlock(page);
    if(restore)await modalButton(page,'Восстановить прошлую игру').click();
    else{
      await modalButton(page,'Начать новую игру').click();
      await modalButton(page,limit===1?'1 ученик · 10 заданий':'2 ученика · по 10 каждому').click();
    }
  }
  async function start(teacher){
    await teacher.locator('#btnStart:enabled').click();
    return until(async()=>{const g=await game();return g?.status==='playing'?g:null},'game starts');
  }
  async function play(page,owner,{wrong=false}={}){
    const before=await game(),i=before.index||0,entry=before.deck[i],q=pool[entry.qIndex];assert(q);
    assert.equal(before.turnKey,owner);assert.equal(entry.playerKey,owner);
    const option=index=>page.locator('#answers .opt').nth(entry.optionOrder.indexOf(index));
    await page.locator('#qtext .expr').getByText('\\displaystyle '+q.q,{exact:true}).waitFor();
    if(wrong){
      await option((q.a+1)%q.o.length).locator('.face').click();
      await page.locator('#answers .opt.wrong').waitFor();
      await page.locator('#donkey.up').waitFor();
      assert.equal((await game()).turnKey,owner);
    }
    await option(q.a).locator('.face').click();
    await until(async()=>{const g=await game();return g.index===i+1||g.status==='finished'},'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await oldBrowser.context().setOffline(true);await oldBrowser.waitForFunction(()=>navigator.onLine===false);
  await oldBrowser.context().setOffline(false);
  await until(()=>accepted.has(old.eventId),'legacy payload replays on actual reconnection');
  assert.deepEqual(posts.map(x=>x.p),[{...old,action:'submitTest',programId:'EGE_MATH'}]);
  await oldBrowser.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  await oldBrowser.context().close();
  await learner(a,'PUPILA');
  await a.locator('#ovStart').getByText('Ждём учителя',{exact:true}).waitFor();
  assert.equal(await db('/meta'),null);
  await unlock(teacher,'WRONG-FIXTURE');
  await teacher.locator('#lessonModalMessage').getByText('Неверный код учителя',{exact:false}).waitFor();
  assert.equal(await db('/meta'),null);
  await teacher.locator('#teacherCodeInput').fill(teacherCode);await modalButton(teacher,'Войти').click();
  await openRoom(teacher,{limit:2,alreadyUnlocked:true});
  await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return Object.values(g?.players||{}).filter(x=>x.verifiedStudentId).length===2},'two verified pupils');
  const started=await start(teacher);
  const [ka,kb]=started.playerOrder,first=started.players[ka].studentCode==='PUPILA'?a:b,second=first===a?b:a;
  assert.equal((await db('/meta')).schemaVersion,2);
  assert.equal(started.deck.length,20);
  assert.equal(new Set(started.deck.filter(x=>x.playerKey===ka).map(x=>x.qIndex)).size,10);
  assert.equal(new Set(started.deck.filter(x=>x.playerKey===kb).map(x=>x.qIndex)).size,10);
  assert(started.deck.every((x,i)=>x.playerKey===started.playerOrder[i%2]));
  await second.locator('#answers .opt.locked').first().waitFor();
  const stage=await teacher.locator('.stage[data-board-anchor]').boundingBox();assert(stage);
  await teacher.mouse.move(stage.x+stage.width*.36,stage.y+Math.min(100,stage.height*.25),{steps:5});
  await first.locator('#teacherCursor.show').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.locator('#boardColor').fill('#2563eb');
  const width=teacher.locator('#boardWidth');await width.focus();await width.press('End');
  const board=await teacher.locator('#boardLayer').boundingBox();assert(board);
  const x=board.x+board.width*.36,y=board.y+Math.min(100,board.height*.25);
  assert(await teacher.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id==='boardLayer',{x,y}));
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+110,y+38,{steps:10});await teacher.mouse.up();
  for(const p of [first,second]){
    const line=p.locator('#boardLayer polyline[data-stroke-id]').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#2563eb');assert.equal(await line.getAttribute('stroke-width'),'14');
  }
  await teacher.reload();await openRoom(teacher,{restore:true});
  assert.equal((await game()).sessionId,started.sessionId);
  await teacher.locator('#boardLayer polyline[data-stroke-id]').first().waitFor();
  await teacher.locator('#clearBoardBtnTop').click();
  await first.locator('#boardLayer polyline[data-stroke-id]').first().waitFor({state:'detached'});
  await play(first,ka,{wrong:true});await play(second,kb);
  const progress=await game();
  assert.equal(progress.stats[ka].firstTryCorrect,0);assert.equal(progress.stats[kb].firstTryCorrect,1);
  refuseId=progress.eventIds[kb];
  await teacher.locator('#finishEarlyBtn').click();
  await modalButton(teacher,'Завершить для всех').click();
  await teacher.locator('#ovEnd:not(.hide)').waitFor();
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
  await Promise.all([a.context().close(),b.context().close()]);

  await teacher.locator('#leaveSessionBtn').click();await openRoom(teacher);
  const solo=await visit('solo');await learner(solo,'PUPILS');
  await until(async()=> Object.values((await game())?.players||{}).some(p=>p.verifiedStudentId==='fixture-s'),'solo pupil verified');
  const soloGame=await start(teacher),sk=soloGame.playerOrder[0];assert.equal(soloGame.deck.length,10);
  for(let i=0;i<10;i++)await play(solo,sk,{wrong:i===0});
  await until(async()=> (await game()).submissions?.[sk]?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats[sk].completed,10);
  assert.equal(accepted.get(soloGame.eventIds[sk]).scorePercent,90);
  assert.equal(accepted.size,4);
  await solo.context().close();

  await teacher.locator('#leaveSessionBtn').click();await openRoom(teacher);
  const partial=await visit('partial');await learner(partial,'PUPILP');
  await until(async()=>Object.values((await game())?.players||{}).some(p=>p.verifiedStudentId==='fixture-p'),'partial pupil verified');
  const pg=await start(teacher),pk=pg.playerOrder[0];
  await play(partial,pk);
  const partialId=pg.eventIds[pk];await partial.goto('about:blank');
  await until(()=>accepted.has(partialId),'partial progress sent at actual page exit');
  assert.equal(posts.filter(({p})=>p.eventId===partialId).length,1);
  assert.equal(accepted.get(partialId).maxScore,1);
  assert.equal(accepted.get(partialId).endedEarly,true);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILP','PUPILS']);

  const disk=await visit('disk',{disk:true});await disk.locator('#lessonLauncher').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle standalone loads no core');
  await disk.context().setOffline(false);await unlock(disk);await modalButton(disk,'Восстановить прошлую игру').waitFor();
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('EGE 7 Swamp Mix Chromium PASS: alternating turns and correction, pointer and ink, same room restore, 10 solo concepts, exact old/final/exit results and standalone.');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
