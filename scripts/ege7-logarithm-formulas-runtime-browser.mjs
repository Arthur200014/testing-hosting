import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],origin='http://127.0.0.1:8787',port=19057,base='http://127.0.0.1:'+port;
const project='demo-ega7-log-'+randomUUID().slice(0,8),file='EGA/7/лог-формулы.html',subpath='/testing-hosting/';
const appId='EGE-06-LOG-FORMULA-SWAMP-SHARED-V2',room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-06-LOG-SWAMP-DOOR',teacherCode='SYNTHETIC-EGE7-'+randomUUID().toUpperCase();
const hash=createHash('sha256').update(teacherCode).digest('hex'),raw=await readFile(file,'utf8');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('const PROPERTIES='),raw.indexOf('function blankStats'))).digest('hex'),'e09e3b54e609a95496741aea4919dd2763dd754583b9ad9bee8a251785825440','formula bank and generated curriculum unchanged');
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
const temp=await mkdtemp(join(tmpdir(),'ega7-logarithms-'));
const standalone=join(temp,'solo-logarithms.html');await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[], accepted=new Map();
const testName='Болотный туалет · формулы логарифмов вразброс',topicName='Свойства логарифмов: выбор формулы';
const old={_playerKey:'p1',eventId:'legacy-log-event',studentId:'fixture-old',studentCode:'FIXTUREOLD',
  testId,testName,testDate:'2026-03-08',topicId:'task-06',topicName,taskNumber:6,correctCount:1,totalCount:2,
  scorePercent:50,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',durationSeconds:5,schemaVersion:2};
const profiles={PUPILA:{id:'fixture-a',name:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',name:'Ученик Бета'},
  PUPILS:{studentId:'fixture-s',studentName:'Ученик Соло'}};
let refuseId='';
async function db(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
  for(let i=0;i<150;i++){const value=await fn();if(value)return value;await sleep(85)}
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
        return js(callback+'('+JSON.stringify({ok:true,student:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,2);
        assert.equal(p.taskNumber,6);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-06');
        assert.equal(p.testName,testName);assert.equal(p.topicName,topicName);assert.match(p._playerKey,/^p[12]$/);
        assert.equal(p.testDate,p.finishedAt.slice(0,10));
        assert.equal(p.scorePercent,p.totalCount?Math.round(p.correctCount/p.totalCount*100):0);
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
    await page.locator('#teacherCodeSys').fill(password);
    await action(page,'Войти').click();
  }
  async function makeRoom(page,limit){
    await action(page,'Начать новую игру').click();
    await action(page,limit===1?'1 ученик · 15 заданий':'2 ученика · по 15 каждому').click();
    await page.locator('#lessonModalTitle').getByText('Лобби',{exact:true}).waitFor();
  }
  async function learner(page,code=null){
    await action(page,'Войти как ученик').click();
    if(code)await page.locator('#studentCodeSys').fill(code);
    await action(page,'Подключиться').click();
  }
  async function play(page,owner,{wrong=false,hint=false,observer=null}={}){
    const g=await game(),q=g.deck[g.index];
    assert.equal(g.turnKey,owner);assert.equal(q.ownerKey,owner);
    const choices=page.locator('button.choice');
    const choicesFor=async()=>await choices.evaluateAll(items=>items.map(b=>b.innerHTML));
    const findChoice=async wanted=>{
      let j=-1;
      await until(async()=>{const v=await choicesFor();j=v.indexOf(wanted);return j>=0},'formula is rendered');
      return choices.nth(j);
    };
    if(observer){
      assert.equal(await observer.locator('#turnBanner').textContent(),await page.locator('#turnBanner').textContent());
      await observer.locator('.choice.locked').first().waitFor();
    }
    if(wrong){
      await (await findChoice(q.options.find(x=>x!==q.correct))).click();
      await page.locator('#message.bad').waitFor();
      assert.equal((await game()).turnKey,owner);
    }
    if(hint){
      await page.locator('#hintBtn').click();
      await page.locator('#message .hint-note').waitFor();
      assert.equal((await game()).stats[owner].hints,1);
    }
    await (await findChoice(q.correct)).click();
    await page.locator('#door.open').waitFor();
    await until(async()=> (await game()).index===g.index+1,'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy payload replays');
  assert.deepEqual(posts.map(x=>x.p),[{...old,action:'submitTest',programId:'EGE_MATH'}]);
  await oldBrowser.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  await oldBrowser.context().close();
  assert.equal(await db(),null);

  await logTeacher(teacher,'WRONG-FIXTURE');
  await teacher.getByText('Неверный код учителя',{exact:true}).waitFor();
  assert.equal(await db(),null);
  await teacher.locator('#teacherCodeSys').fill(teacherCode);
  await action(teacher,'Войти').click();
  await makeRoom(teacher,2);
  await learner(a,'PUPILA');await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return g?.players?.p1?.verifiedStudentId==='fixture-a'&&g.players?.p2?.verifiedStudentId==='fixture-b'},'both pupils verified').catch(async e=>{console.error({players:(await game())?.players,a:await a.locator('#lessonModalMessage').textContent(),b:await b.locator('#lessonModalMessage').textContent(),auth,errors,unexpected});throw e});
  await action(teacher,'Начать игру · 15 на ученика').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  assert.equal((await db('/state')).schemaVersion,2);
  assert.equal(started.deck.length,30);
  assert.equal(new Set(started.deck.map(q=>q.id)).size,30);
  assert.equal(new Set(started.deck.filter(x=>x.ownerKey==='p1').map(q=>q.property)).size,9);
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.locator('#boardColor').fill('#2563eb');await teacher.locator('#boardWidth').fill('11');
  const board=await teacher.locator('#boardLayer').boundingBox();assert(board);
  const x=board.x+board.width*.36,y=board.y+Math.min(300,board.height*.42);
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+110,y+38,{steps:10});await teacher.mouse.up();
  for(const p of [a,b]){
    const line=p.locator('#boardLayer polyline').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#2563eb');assert.equal(await line.getAttribute('stroke-width'),'11');
  }
  await teacher.locator('[data-board-tool="pencil"]').focus();
  await teacher.keyboard.press('Control+z');
  await a.locator('#boardLayer polyline').first().waitFor({state:'detached'});
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+50,y+30,{steps:6});await teacher.mouse.up();
  await b.locator('#boardLayer polyline').first().waitFor();
  await teacher.locator('#clearBoardBtnTop').click();
  await b.locator('#boardLayer polyline').first().waitFor({state:'detached'});
  await teacher.locator('[data-board-tool="cursor"]').click();
  await teacher.mouse.move(x+13,y+20);
  await b.locator('#teacherCursor.show').waitFor();
  await play(a,'p1',{wrong:true,observer:b});await play(b,'p2',{observer:a});
  const progress=await game();
  assert.equal(progress.stats.p1.firstTryCorrect,0);assert.equal(progress.stats.p2.firstTryCorrect,1);
  refuseId=progress.eventIds.p2;
  await teacher.locator('#finishEarlyBtn').click();
  await teacher.locator('#finishScreen:not(.hidden)').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.p1?.status==='saved'&&g?.submissions?.p2?.status==='queued'},'exact ack accepted and wrong ack queued');
  const failed=posts.filter(row=>row.p.eventId===refuseId);
  assert.equal(failed.length,1,'one browser owns each live result delivery');
  const sender={teacher,alpha:a,beta:b}[failed[0].client];assert(sender);
  const pending=await sender.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.eventId===refuseId&&row.scorePercent===100&&row._playerKey==='p2'));
  refuseId='';
  await sender.reload();
  await until(async()=>accepted.has(progress.eventIds.p2)&&(await game())?.submissions?.p2?.status==='saved','queued result and room receipt after reload');
  const retryPayloads=posts.filter(row=>row.p.eventId===progress.eventIds.p2).map(row=>row.p);
  assert.equal(retryPayloads.length,2);
  for(const attempt of retryPayloads)assert.deepEqual(attempt,retryPayloads[0]);
  assert.equal(accepted.get(progress.eventIds.p1).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds.p2).scorePercent,100);
  if(sender!==teacher)await teacher.reload();
  await logTeacher(teacher);
  await action(teacher,'Восстановить прошлую игру').click();
  await teacher.locator('#finishScreen:not(.hidden)').waitFor();
  assert.deepEqual((await game()).eventIds,progress.eventIds);
  await Promise.all([a.context().close(),b.context().close()]);

  await teacher.locator('#againBtn').click();
  await action(teacher,'1 ученик · 15 заданий').click();
  await teacher.locator('#lessonModalTitle').getByText('Лобби',{exact:true}).waitFor();
  const solo=await visit('solo');await learner(solo,'PUPILS');
  await until(async()=> (await game()).players?.p1?.verifiedStudentId==='fixture-s','solo pupil verified');
  await action(teacher,'Начать игру · 15 на ученика').click();
  const soloGame=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo starts');
  assert.equal(soloGame.deck.length,15);
  for(let i=0;i<15;i++)await play(solo,'p1',{hint:i===0});
  await until(async()=> (await game()).submissions?.p1?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats.p1.completed,15);
  assert.equal(accepted.get(soloGame.eventIds.p1).scorePercent,93);
  assert.equal(posts.filter(({p})=>p.eventId===soloGame.eventIds.p1).length,1);
  assert.equal(accepted.size,4);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILS']);

  const disk=await visit('downloaded',{disk:true});
  await disk.getByText('Совместная игра',{exact:true}).first().waitFor();
  assert.equal(requests.filter(x=>x.client==='downloaded').length,0);
  await disk.context().setOffline(false);
  await logTeacher(disk);await action(disk,'Восстановить прошлую игру').click();
  await disk.locator('#finishScreen:not(.hidden)').waitFor();
  assert(requests.some(x=>x.client==='downloaded'&&x.name.endsWith('interactive-lesson-runtime.js')));
  assert.equal(posts.filter(({p})=>p.eventId===soloGame.eventIds.p1).length,1);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 7 logarithm formulas: preserved formula generators, pair/mistake/ink/cursor, all 15 solo with hint, old format + exact retry, restore and downloaded entry');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
