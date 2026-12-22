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
const deps=process.argv[2],origin='http://127.0.0.1:8796',port=19085,base='http://127.0.0.1:'+port;
const project='demo-ega3-pick13-'+randomUUID().slice(0,8),file='EGA/3/выбрать13.html',subpath='/testing-hosting/';
const appId='EGE-3-DRAGON-FORMULA-ACADEMY-SHARED',room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-3-DRAGON-FORMULA-ACADEMY-FIRST-3-SHARED',teacherCode='SYNTHETIC-EGE3-'+randomUUID().toUpperCase();
const hash=createHash('sha256').update(teacherCode).digest('hex'),source=await readFile(file),raw=source.toString();
const bridge=source.indexOf(Buffer.from('<script type="module">'));
assert.equal(createHash('sha256').update(source.subarray(0,bridge)).digest('hex'),'8cca4f119f044eaa99c397189223c40a19a2040de934a3a53c291162fa92566b','layout and assets unchanged');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('function makeTask'),raw.indexOf('function newGameState'))).digest('hex'),'cb5fb5b06c74e250aed9070998764324af7b35c03faac48da054f834708f794a','original 15 types, formulas and explanations preserved');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('function makeShapeImage'),raw.indexOf('function showConnectedPanel'))).digest('hex'),'59d0bdf2b30e028d919225e15805d4e4d28fe88577e5fc08a9fcd1eb90786998','PNG diagrams and original visuals preserved');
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
const temp=await mkdtemp(join(tmpdir(),'ega3-pick13-')),standalone=join(temp,'standalone-pick13.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[], accepted=new Map();
const testName='Академия драконьих формул',topicName='Стереометрия: выбор формулы, первые три главы';
const old={eventId:'legacy-chain-event',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Исторический ученик',
  action:'submitTest',programId:'EGE_MATH',testId,testName,testDate:'2026-03-08',topicId:'task-03',topicName,taskNumber:3,
  score:1,maxScore:2,percent:50,scorePercent:50,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',
  completedAt:'2026-03-08T11:00:05.000Z',durationSeconds:5,durationSec:5,answersCount:2,attemptsCount:2,
  mode:1,studentLimit:1,schemaVersion:2,endedEarly:false,correctCount:1,totalQuestions:2};
const oldQueue=old;
const profiles={PUPILA:{id:'fixture-a',fullName:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',name:'Ученик Бета'},
  PUPILS:{studentId:'fixture-s',studentName:'Ученик Соло'},PUPILP:{id:'fixture-p',name:'Ученик Частично'}};
let refuseId='', retryOwnerEvent='';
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
  assert.equal(p.testId,testId);assert.equal(p.studentId,'fixture-p');assert.equal(p.endedEarly,true);assert.equal(p.maxScore,1);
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
    },{port,legacy,key:queueKey,old:oldQueue});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.protocol==='data:'||u.origin===base||u.origin===origin&&u.pathname==='/fixture-exit')return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^egeDragon_\d+_\w+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,data:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        if(client==='partial'&&req.postDataJSON()?.endedEarly===true)return r.continue();
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,2);
        assert.equal(p.taskNumber,3);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-03');
        assert.equal(p.testName,testName);assert.equal(p.topicName,topicName);assert.equal(p.testDate,new Date(p.finishedAt).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}));
        assert.equal(p.scorePercent,p.percent);assert.equal(p.durationSeconds,p.durationSec);
        assert.equal(p.mode,p.studentLimit);assert.equal(p.answersCount,p.maxScore);assert.equal(p.attemptsCount,p.maxScore);
        assert.equal(p.correctCount,p.score);assert.equal(p.totalQuestions,p.maxScore);assert.equal(p.completedAt,p.finishedAt);
        assert.equal(Object.hasOwn(p,'_playerKey'),false,'no local routing key is sent to the provider');
        if(p.eventId===refuseId||(p.eventId===retryOwnerEvent&&client!=='alpha'&&!accepted.has(p.eventId)))return r.fulfill({json:{ok:true,eventId:'unrelated-receipt'}});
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
  async function centerClick(l){
    await l.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));await l.click();
  }
  async function pressAction(button){await button.focus();await button.press('Enter')}
  const modal=(p,name)=>p.locator('#lessonModalActions').getByRole('button',{name,exact:true});
  async function teacherLogin(page,{resume=false,size=1,wrong=false}={}){
    await page.locator('#openLessonBtn').click();await modal(page,'Войти как учитель').click();
    const code=page.locator('#teacherCodeInput'),enter=modal(page,'Войти');
    if(wrong){await code.fill('WRONG-FIXTURE');await enter.click();await page.getByText('Неверный код учителя',{exact:true}).waitFor();assert.equal(await db(),null)}
    await code.fill(teacherCode);await enter.click();
    if(resume)await modal(page,'Восстановить прошлую игру').click();
    else{await modal(page,'Начать новую игру').click();await modal(page,size===2?'2 ученика · 30 заданий':'1 ученик · 15 заданий').click()}
    try{await page.locator('#connectionDot.online').waitFor()}catch(err){throw Error('Teacher could not connect: '+await page.locator('#lessonModal').innerText(),{cause:err})}
  }
  async function learner(page,code){
    await page.locator('#openLessonBtn').click();await modal(page,'Войти как ученик').click();
    await page.locator('#studentCodeInput').fill(code);await modal(page,'Подключиться').click();
  }
  const player=(g,code)=>Object.keys(g?.players||{}).find(k=>g.players[k]?.studentCode===code);
  async function waitForPlayer(code,studentId){
    return until(async()=>{const g=await game(),key=player(g,code);return key&&g.players[key].verifiedStudentId===studentId?key:null},'verified pupil '+code);
  }
  async function play(page,owner,{wrong=false,teacher=null,observer=null,stop=false}={}){
    const g=await game(),q=g.deck[g.index];assert.equal(g.turnKey,owner);
    await page.locator('#app').getByText(q.prompt,{exact:true}).waitFor();
    await page.waitForFunction(()=>{const img=document.querySelector('.shape-thumb img');return img?.complete&&img.naturalWidth===320&&img.naturalHeight===230});
    assert.equal(q.options.length,4);assert.equal(await page.locator('.rune-btn').count(),4);
    if(observer){
      assert.equal(await observer.locator('#nextBtn').count(),0);
      assert.equal(await observer.locator('.rune-btn:not([disabled])').count(),0);
    }
    const option=value=>page.locator('.rune-btn').filter({hasText:value});
    async function choose(value){
      const exact=page.locator('.rune-btn').filter({has:page.getByText(value,{exact:true})});
      await centerClick(await exact.count()===1?exact:option(value));
    }
    if(wrong){
      await choose(q.options.find(x=>x!==q.answer));
      await until(async()=>{const s=await game();return s.index===g.index&&!s.question.resolved&&s.question.lastCorrect===false},'wrong first rune');
      await page.locator('.rune-btn.wrong').waitFor();
      if(teacher)await teacher.locator('.rune-btn.wrong').waitFor();
      assert.equal((await game()).turnKey,owner);
    }
    await choose(q.answer);await page.locator('.rune-btn.correct').waitFor();
    await until(async()=> (await game()).question?.resolved,'correct rune accepted');
    const fresh=await game();assert.equal(fresh.stats[owner].completed,Math.ceil((g.index+1)/g.studentLimit));
    if(wrong)assert.equal(fresh.stats[owner].score,0,'no first-attempt point after retry');
    if(stop)return;
    await pressAction(page.locator('#nextBtn'));
    await until(async()=>{const state=await game();return g.index===g.deck.length-1?state.status==='finished':state.index===g.index+1},'advance in accepted state');
  }

  let teacher=await visit('teacher');const a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy flat queue replays');
  assert.deepEqual(posts.map(x=>x.p),[old]);await oldBrowser.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  await oldBrowser.context().close();

  await teacherLogin(teacher,{size:2,wrong:true});
  await learner(a,'PUPILA');const ka=await waitForPlayer('PUPILA','fixture-a');
  await learner(b,'PUPILB');const kb=await waitForPlayer('PUPILB','fixture-b');
  const firstRoom=await db(),first=firstRoom.state.game;assert.equal(firstRoom.meta.appId,appId);assert.equal(firstRoom.meta.schemaVersion,2);
  assert.deepEqual(first.playerOrder,[ka,kb]);assert.equal(first.deck.length,30);
  assert.deepEqual(Object.fromEntries(['box','prism','pyramid'].map(c=>[c,first.deck.filter(q=>q.chapter===c).length])),{box:10,prism:10,pyramid:10});
  assert.equal(posts.length,1);
  await teacher.locator('#startGameBtn:enabled').click();
  await teacher.locator('#boardLayer').waitFor();
  await a.locator('#boardLayer').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.locator('#boardColor').fill('#1266aa');await teacher.locator('#boardWidth').fill('9');
  await teacher.locator('#boardLayer').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  const rect=await teacher.locator('#boardLayer').boundingBox();
  await teacher.mouse.move(rect.x+240,Math.max(180,rect.y+180));await teacher.mouse.down();
  await teacher.mouse.move(rect.x+315,Math.max(199,rect.y+205),{steps:7});await teacher.mouse.up();
  for(const p of [teacher,a,b]){
    const ink=p.locator('#boardLayer polyline');await ink.waitFor();
    assert.equal(await ink.getAttribute('stroke'),'#1266aa');assert.equal(await ink.getAttribute('stroke-width'),'9');
  }
  await pressAction(teacher.locator('#clearBoardBtnTop'));
  await a.waitForFunction(()=>document.querySelectorAll('#boardLayer polyline').length===0);
  await play(a,ka,{wrong:true,teacher,observer:b});
  await teacher.context().close();
  teacher=await visit('teacher-restored',{disk:true});
  await teacher.locator('#openLessonBtn').waitFor();await teacher.context().setOffline(false);
  await teacherLogin(teacher,{resume:true});
  await teacher.locator('#boardLayer').waitFor();assert.equal((await game()).sessionId,first.sessionId);assert.equal((await game()).index,1);
  for(let i=1;i<30;i++)await play(i%2?b:a,i%2?kb:ka,{observer:i===1?a:null,stop:i===29});
  refuseId=(await game()).eventIds[ka];
  await pressAction(b.locator('#nextBtn'));
  await until(()=>posts.some(x=>x.p.eventId===refuseId),'result receipt attempted');
  await a.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').some(p=>p.studentId==='fixture-a'),queueKey);
  const queued=(await a.evaluate(key=>JSON.parse(localStorage.getItem(key)),queueKey)).find(p=>p.eventId===refuseId);
  assert.equal(queued._playerKey,ka);
  assert.equal(queued.score,14);assert.equal(queued.maxScore,15);assert.equal(queued.percent,93);
  assert.equal(queued.endedEarly,false);
  await a.locator('#saveStatus.bad').waitFor();
  const blockedId=refuseId;retryOwnerEvent=blockedId;refuseId='';
  await a.context().setOffline(true);await a.context().setOffline(false);
  const bid=(await game()).eventIds[kb];
  await until(()=>accepted.has(blockedId)&&accepted.has(bid),'both historical result IDs accepted');
  await a.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  const { _playerKey, ...originalPayload }=queued;
  assert.deepEqual(accepted.get(blockedId),originalPayload);
  assert(posts.filter(({client,p})=>client==='alpha'&&p.eventId===blockedId).length>=2,'the originally rejected browser retried its own exact payload');
  assert.equal(accepted.get(bid).score,15);assert.equal(accepted.get(bid).maxScore,15);assert.equal(accepted.get(bid).percent,100);
  await teacher.locator('#saveStatus.ok').waitFor();
  await a.context().close();await b.context().close();

  await teacher.locator('#againBtn').click();await modal(teacher,'1 ученик · 15 заданий').click();
  const partial=await visit('partial');await learner(partial,'PUPILP');const kp=await waitForPlayer('PUPILP','fixture-p');
  await teacher.locator('#startGameBtn:enabled').click();await until(async()=> (await game())?.status==='playing','solo begins');
  assert.equal((await game()).deck.length,15);await play(partial,kp,{stop:true});
  const pid=(await game()).eventIds[kp];
  await partial.goto(origin+'/fixture-exit');
  await until(()=>accepted.has(pid),'partial progress sent at actual page exit');
  assert.equal(posts.filter(({p})=>p.eventId===pid).length,1);
  assert.equal((await partial.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey)).find(p=>p.eventId===pid)._playerKey,kp);
  await teacher.locator('#finishEarlyBtn').click();await modal(teacher,'Завершить для всех').click();
  await teacher.locator('.result-card').getByText('ТЕКУЩИЙ ПРОГРЕСС СОХРАНЁН',{exact:true}).waitFor();
  await teacher.locator('#saveStatus.ok').waitFor();
  assert.equal((await game()).status,'finished');
  assert.equal((await game()).eventIds[kp],pid);
  assert.equal(accepted.get(pid).score,1);
  assert.deepEqual([...new Set(auth)].sort(),['PUPILA','PUPILB','PUPILP']);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('EGE 3 dragon formulas: legacy flat replay, 30 pair turns + solo, PNG, styled shared ink, downloaded restore, 14/15 and 15/15 receipts, retry and actual exit passed');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  exitServer.close();
  await rm(temp,{recursive:true,force:true});
}
