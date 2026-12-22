import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],origin='http://127.0.0.1:8793',port=19083,base='http://127.0.0.1:'+port;
const project='demo-ega11-plasma-corridor-'+randomUUID().slice(0,8),file='EGA/11/отработка2.html',subpath='/testing-hosting/';
const appId='EGE-11-PLASMA-CORRIDOR-15-SHARED-V1',room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingResults';
const testId='EGE-11-PLASMA-CORRIDOR-15-SHARED',teacherCode='SYNTHETIC-EGE11-'+randomUUID().toUpperCase();
const hash=createHash('sha256').update(teacherCode).digest('hex'),source=await readFile(file),raw=source.toString();
const bridge=source.indexOf(Buffer.from('<script type="module">'));
assert.equal(createHash('sha256').update(source.subarray(0,bridge)).digest('hex'),'a70b33f8398262b8298efd52dccc6a6ebe8882fbaa6c03f5de0302a560c25de3','UI and embedded media unchanged');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('const FAMILY_ORDER='),raw.indexOf('function makePortalChoiceTask'))).digest('hex'),'cd715e6d1dd4f8086906722d18d330f6c69eeb9070629aed3ed47bdd12267f3c','plasma-corridor bank and canvas graphs unchanged');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('const R ='),raw.indexOf('function emptyStats'))).digest('hex'),'778c2d3476ba2ffff70962d4407e61766776d7e198bc3bbdd0c7597f0947cbbf','legacy graph utilities unchanged');
assert.match(raw,/realtime\.createDrawing\(\{path:strokesPath\}\)/);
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
const temp=await mkdtemp(join(tmpdir(),'ega11-plasma-corridor-')),standalone=join(temp,'solo-plasma-corridor.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[], accepted=new Map();
const testName='Плазменный коридор · параболы и пересечения',topicName='Коэффициенты и взаимное положение графиков';
const old={_playerKey:'p1',eventId:'legacy-plasma-corridor-event',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Исторический ученик',
  testId,testName,testDate:'2026-03-08',topicId:'task-11',topicName,taskNumber:11,score:1,maxScore:2,percent:50,
  correctCount:1,totalCount:2,scorePercent:50,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',
  completedAt:'2026-03-08T11:00:05.000Z',durationSeconds:5,durationSec:5,attemptsCount:3,studentMode:1,schemaVersion:3};
const profiles={PUPILA:{id:'fixture-a',fullName:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',name:'Ученик Бета'},
  PUPILS:{studentId:'fixture-s',studentName:'Ученик Соло'},PUPILP:{id:'fixture-p',name:'Ученик Частично'}};
let refuseId='';
async function db(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
  for(let i=0;i<170;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
// Keep the real unload transport off Playwright routing: the old page/frame
// may be gone before its browser keepalive request reaches an interceptor.
const exitServer=createServer(async(req,res)=>{
  if(req.url==='/fixture-exit'&&req.method==='GET'){
    res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Fixture exit</title>');return;
  }
  if(req.url!=='/result'||req.method!=='POST'){res.writeHead(404).end();return}
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const p=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  assert.equal(p.action,'submitTest');assert.equal(p.programId,'EGE_MATH');
  assert.equal(p.testId,testId);assert.equal(p.studentId,'fixture-p');assert.equal(p._playerKey,'p1');
  posts.push({client:'partial',p});
  accepted.set(p.eventId,p);
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,eventId:p.eventId}));
});
await new Promise((ok,reject)=>exitServer.once('error',reject).listen(Number(new URL(origin).port),'127.0.0.1',ok));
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
      if(u.protocol==='file:'||u.origin===base||u.origin===origin&&u.pathname==='/fixture-exit')return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^__hyperStudent_\d+_\w+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,data:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        if(client==='partial')return r.continue();
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,3);
        assert.equal(p.taskNumber,11);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-11');
        assert.equal(p.testName,testName);assert.equal(p.topicName,topicName);assert.equal(p.testDate,new Date(p.finishedAt).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}));
        assert.equal(p.scorePercent,p.percent);assert.equal(p.durationSeconds,p.durationSec);assert.equal(p.totalCount,p.maxScore);
        if(p._playerKey)assert.equal(client,'partial','only the historic page exit payload includes the local routing key');
        if(p.eventId===refuseId)return r.fulfill({json:{ok:true,eventId:'unrelated-receipt'}});
        const duplicate=accepted.has(p.eventId);if(!duplicate)accepted.set(p.eventId,p);
        return r.fulfill({json:{ok:true,eventId:p.eventId,duplicate}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(client+': '+err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+encodeURI(file));
    return page;
  }
  const action=(page,name)=>page.locator('#lessonModalActions').getByRole('button',{name,exact:true});
  async function logTeacher(page,password=teacherCode){
    await action(page,'Войти как учитель').click();
    await page.locator('#teacherCodeInput').fill(password);
    await action(page,'Войти').click();
  }
  async function makeRoom(page,limit){
    await action(page,'Начать новую игру').click();
    await action(page,limit===1?'1 ученик · 15 секторов':'2 ученика · по 15 каждому').click();
    await page.locator('#lessonModalTitle').getByText('Лобби',{exact:true}).waitFor();
  }
  async function learner(page,code){
    await action(page,'Войти как ученик').click();
    await page.locator('#studentCodeInput').fill(code);
    await action(page,'Подключиться').click();
  }
  async function play(page,owner,{wrong=false,hint=false,observer=null}={}){
    const g=await game(),q=g.deck[g.index];
    assert.equal(g.turnKey,owner);assert.equal(q.ownerKey,owner);
    const button=index=>page.locator('.portal-option[data-i="'+index+'"]:enabled');
    await page.locator('.qtext').getByText(q.text,{exact:true}).waitFor();
    assert.equal(await page.locator('#qNum').textContent(),q.ownerSeq+'/15');
    if(observer){
      await observer.locator('.qtext').getByText(q.text,{exact:true}).waitFor();
      assert.equal(await observer.locator('.portal-option:disabled').count(),q.opts.length);
      assert.equal(await observer.locator('#next').isDisabled(),true);
    }
    await page.waitForFunction(()=>{
      const c=document.getElementById('portalPlotCanvas');
      if(c)return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x!==0);
      return document.querySelector('.portal-formula')?.textContent.length>0;
    });
    if(q.boss)await page.locator('.q.danger-sector').waitFor();
    else assert.equal(await page.locator('.q.danger-sector').count(),0);
    if(wrong){
      await button(q.opts.findIndex(x=>!x.correct)).click();
      await page.locator('.feed.bad').waitFor();
      const miss=await game();assert.equal(miss.questionDeadline,0);assert.equal(miss.turnKey,owner);
      assert.equal(miss.stats[owner].shield,75);assert.equal(miss.stats[owner].combo,0);
    }
    if(hint){
      await page.locator('#skip').click();
      await page.locator('.feed.bad').getByText('Разбор:',{exact:true}).waitFor();
      const handled=await game();assert.equal(handled.questionDeadline,0);assert.equal(handled.turnKey,owner);
    }
    await button(q.opts.findIndex(x=>x.correct)).click();
    await page.locator('.feed.good').waitFor();
    assert.equal((await game()).index,g.index,'does not advance until the pupil clicks Next');
    await page.locator('#next:enabled').click();
    await until(async()=> (await game()).index===g.index+1,'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  await teacher.locator('#lessonLauncher').click();
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy payload replays');
  const {_playerKey,...clean}=old;assert.deepEqual(posts.map(x=>x.p),[{...clean,action:'submitTest',programId:'EGE_MATH'}]);
  await oldBrowser.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  await oldBrowser.context().close();
  assert.equal(await db(),null);
  await a.locator('#lessonLauncher').click();await learner(a,'PUPILA');
  await a.getByText('Ожидание учителя',{exact:true}).waitFor();

  await logTeacher(teacher,'WRONG-FIXTURE');
  await teacher.getByText('Неверный код учителя',{exact:true}).waitFor();
  assert.equal(await db(),null);
  await teacher.locator('#teacherCodeInput').fill(teacherCode);
  await action(teacher,'Войти').click();await makeRoom(teacher,2);
  await until(async()=> (await game())?.players?.p1?.verifiedStudentId==='fixture-a','waiting pupil joins and verifies');
  await b.locator('#lessonLauncher').click();await learner(b,'PUPILB');
  await until(async()=> (await game())?.players?.p2?.verifiedStudentId==='fixture-b','second verified pupil');
  await action(teacher,'Старт полёта · 15 на ученика').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  assert.equal((await db('/state')).schemaVersion,3);assert.equal(started.deck.length,30);
  assert.equal(new Set(started.deck.map(q=>q.id)).size,30);
  assert.equal(started.questionDeadline,0);
  for(const key of ['p1','p2'])for(const family of ['parabolaFormula','parabolaProperties','twoLines','lineParabola','mixedGraphs']){
    assert.equal(started.deck.filter(x=>x.ownerKey===key&&x.family===family).length,3);
  }
  assert.equal(started.deck.filter(x=>x.ownerKey==='p1').length,15);
  for(const key of ['p1','p2'])assert.deepEqual(started.deck.filter(x=>x.ownerKey===key&&x.boss).map(x=>x.ownerSeq),[5,10,15]);

  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.locator('#boardColor').fill('#2563eb');await teacher.locator('#boardWidth').fill('11');
  const board=await teacher.locator('#boardLayer').boundingBox();assert(board);
  const x=board.x+board.width*.36,y=board.y+Math.min(300,board.height*.42);
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+110,y+38,{steps:10});await teacher.mouse.up();
  for(const p of [a,b]){
    const line=p.locator('#boardLayer path').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#2563eb');assert.equal(await line.getAttribute('stroke-width'),'11');
  }
  await teacher.locator('[data-board-tool="pencil"]').focus();await teacher.keyboard.press('Control+z');
  await b.locator('#boardLayer path').first().waitFor({state:'detached'});
  await teacher.locator('[data-board-tool="cursor"]').click();await teacher.mouse.move(x+20,y+20);
  await b.locator('#teacherCursor.show').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+115,y+40,{steps:10});await teacher.mouse.up();
  await b.locator('#boardLayer path').first().waitFor();
  const oldEpoch=(await db('/state')).boardEpoch;
  // The actual original game deliberately has no per-question timer.
  const beforeIdle=await game();
  await sleep(15500);
  const afterIdle=await game();
  assert.equal(afterIdle.questionDeadline,0);
  assert.equal(afterIdle.index,beforeIdle.index);
  assert.equal(afterIdle.stats.p1.wrong,0);
  assert.equal(afterIdle.turnKey,'p1');
  assert.equal(await a.locator('#questionTimer').count(),0);
  assert.equal(await a.locator('.portal-option:enabled').count(),afterIdle.deck[afterIdle.index].opts.length);
  await play(a,'p1',{wrong:true,observer:b});
  await b.locator('#boardLayer path').first().waitFor({state:'detached'});
  assert.equal((await db('/state')).boardEpoch,oldEpoch+1);
  await play(b,'p2',{observer:a});
  const progress=await game();
  assert.equal(progress.stats.p1.firstTryCorrect,0);assert.equal(progress.stats.p2.firstTryCorrect,1);
  refuseId=progress.eventIds.p2;
  await teacher.locator('#finishEarlyBtn').click();
  await teacher.locator('#saveStatus').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.p1?.status==='saved'&&g?.submissions?.p2?.status==='queued'},'exact ack accepted and wrong ack queued');
  const failed=posts.filter(row=>row.p.eventId===refuseId);
  assert(failed.length>=1);
  const sender={teacher,alpha:a,beta:b}[failed[0].client];assert(sender);
  const pending=await sender.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.eventId===refuseId&&row.scorePercent===100&&row._playerKey==='p2'));
  refuseId='';
  await sender.reload();
  await until(async()=>accepted.has(progress.eventIds.p2)&&(await game())?.submissions?.p2?.status==='saved','queued result and room receipt after reload');
  const retryPayloads=posts.filter(row=>row.p.eventId===progress.eventIds.p2).map(row=>row.p);
  assert(retryPayloads.length>=2);
  for(const attempt of retryPayloads)assert.deepEqual(attempt,retryPayloads[0]);
  assert.equal(accepted.get(progress.eventIds.p1).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds.p2).scorePercent,100);
  if(sender!==teacher)await teacher.reload();
  await teacher.locator('#lessonLauncher').click();await logTeacher(teacher);
  await action(teacher,'Восстановить прошлую игру').click();
  await teacher.locator('#saveStatus').waitFor();
  assert.equal((await game()).sessionId,progress.sessionId);
  await Promise.all([a.context().close(),b.context().close()]);

  await teacher.locator('#again').click();await action(teacher,'1 ученик · 15 секторов').click();
  await teacher.locator('#lessonModalTitle').getByText('Лобби',{exact:true}).waitFor();
  const solo=await visit('solo');await solo.locator('#lessonLauncher').click();await learner(solo,'PUPILS');
  await until(async()=> (await game())?.players?.p1?.verifiedStudentId==='fixture-s','solo pupil verified');
  await action(teacher,'Старт полёта · 15 на ученика').click();
  const soloGame=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo starts');
  assert.equal(soloGame.deck.length,15);
  for(let i=0;i<15;i++)await play(solo,'p1',{wrong:i===0,hint:i===1});
  await until(async()=> (await game()).submissions?.p1?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats.p1.completed,15);
  assert.equal((await game()).stats.p1.revealed,1);
  assert.equal((await game()).stats.p1.points,6500);assert.equal((await game()).stats.p1.shield,100);
  assert.equal(accepted.get(soloGame.eventIds.p1).scorePercent,87);
  assert.equal(posts.filter(({p})=>p.eventId===soloGame.eventIds.p1).length,1);
  assert.equal(accepted.size,4);

  const disk=await visit('downloaded',{disk:true});
  await disk.locator('#lessonLauncher').click();
  assert.equal(requests.filter(x=>x.client==='downloaded').length,0);
  await disk.context().setOffline(false);
  await logTeacher(disk);await action(disk,'Восстановить прошлую игру').click();
  await disk.locator('#saveStatus').waitFor();
  assert(requests.some(x=>x.client==='downloaded'&&x.name.endsWith('interactive-lesson-runtime.js')));
  assert.equal(posts.filter(({p})=>p.eventId===soloGame.eventIds.p1).length,1);
  await disk.context().close();await solo.context().close();

  await teacher.locator('#again').click();await action(teacher,'1 ученик · 15 секторов').click();
  const partial=await visit('partial');await partial.locator('#lessonLauncher').click();await learner(partial,'PUPILP');
  await until(async()=> (await game())?.players?.p1?.verifiedStudentId==='fixture-p','partial pupil verified');
  await action(teacher,'Старт полёта · 15 на ученика').click();
  await until(async()=> (await game())?.status==='playing','partial game starts');
  await play(partial,'p1');
  const partialId=(await game()).eventIds.p1;
  await partial.goto(origin+'/fixture-exit');
  await until(()=>accepted.has(partialId),'partial progress sent at actual page exit');
  assert.equal(posts.filter(({p})=>p.eventId===partialId).length,1);
  assert.equal(accepted.get(partialId).maxScore,1);
  const persisted=await partial.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert.equal(persisted.filter(p=>p.eventId===partialId).length,1);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILP','PUPILS']);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 11 plasma-corridor: waiting/pair graphs, shields, untimed turns and ink, 15 solo, legacy queue and exact receipt, early/natural/exit, room restoration and downloaded entry');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await new Promise(resolve=>exitServer.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
