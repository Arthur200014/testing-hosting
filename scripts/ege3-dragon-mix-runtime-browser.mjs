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
const deps=process.argv[2],origin='http://127.0.0.1:8795',port=19084,base='http://127.0.0.1:'+port;
const project='demo-ega3-dragonmix-'+randomUUID().slice(0,8),file='EGA/3/mix.html',subpath='/testing-hosting/';
const appId='EGE-3-DRAGON-MIX-METHOD-SHARED-V3',room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='ege3-dragon-mix-method-shared-v3',teacherCode='SYNTHETIC-EGE3-'+randomUUID().toUpperCase();
const hash=createHash('sha256').update(teacherCode).digest('hex'),source=await readFile(file),raw=source.toString();
const bridge=source.indexOf(Buffer.from('<script type="module">'));
assert.equal(createHash('sha256').update(source.subarray(0,bridge)).digest('hex'),'64747f371c016c70d723b39ac11e19cfbe74493eb8df5a5258ec5abd855fbafb','layout and assets unchanged');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('function mkTask'),raw.indexOf('function newGameState'))).digest('hex'),'1c4f68a59545e311d8ecc7580d0fa303e134ae6305529b42c856fcf69f482fab','original curriculum, formulas and diagrams preserved');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('function diagramPng'),raw.indexOf('function newQuestion'))).digest('hex'),'fb44342f51e86a6af8d1adb1c41942eb186b827ebb52d47700e84814fc6e2d6c','PNG diagrams and original visuals preserved');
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
const temp=await mkdtemp(join(tmpdir(),'ega3-dragonmix-')),standalone=join(temp,'standalone-dragonmix.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[], accepted=new Map();
const testName='Большой драконий микс: способ и ответ',topicName='ЕГЭ №3. Стереометрия: распознавание прототипов';
const old={eventId:'legacy-chain-event',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Исторический ученик',
  action:'submitTest',programId:'EGE_MATH',testId,testName,testDate:'2026-03-08',topicId:'ege-3-solid-geometry-mix',topicName,taskNumber:3,
  score:1,maxScore:2,percent:50,scorePercent:50,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',
  completedAt:'2026-03-08T11:00:05.000Z',durationSeconds:5,durationSec:5,answersCount:2,attemptsCount:2,
  mode:1,studentLimit:1,schemaVersion:3,endedEarly:false,correctCount:1,totalQuestions:2};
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
      let seed=0x5EEDC0DE;
      Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return (seed>>>0)/4294967296};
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
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^egeValidate_\d+_\w+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,data:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        if(client==='partial'&&req.postDataJSON()?.endedEarly===true)return r.continue();
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,3);
        assert.equal(p.taskNumber,3);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'ege-3-solid-geometry-mix');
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
  async function pressAction(button){await button.focus();await button.press('Enter')}
  const modal=(p,name)=>p.locator('#lessonModalActions').getByRole('button',{name,exact:true});
  async function teacherLogin(page,{resume=false,size=1,wrong=false}={}){
    await page.locator('#openLessonBtn').click();await modal(page,'Войти как учитель').click();
    const code=page.locator('#teacherCodeInput'),enter=page.locator('#teacherLoginForm button.primary');
    if(wrong){await code.fill('WRONG-FIXTURE');await enter.click();await page.getByText('Неверный код учителя',{exact:true}).waitFor();assert.equal(await db(),null)}
    await code.fill(teacherCode);await enter.click();
    if(resume)await modal(page,'Восстановить прошлую игру').click();
    else{await modal(page,'Начать новую игру').click();await modal(page,size===2?'2 ученика · 20 задач':'1 ученик · 10 задач').click()}
    try{await page.locator('#connectionDot.online').waitFor()}catch(err){throw Error('Teacher could not connect: '+await page.locator('#lessonModal').innerText(),{cause:err})}
  }
  async function learner(page,code){
    await page.locator('#openLessonBtn').click();await modal(page,'Войти как ученик').click();
    await page.locator('#studentCodeInput').fill(code);await page.locator('#studentLoginForm button.primary').click();
  }
  const player=(g,code)=>Object.keys(g?.players||{}).find(k=>g.players[k]?.studentCode===code);
  async function waitForPlayer(code,studentId){
    return until(async()=>{const g=await game(),key=player(g,code);return key&&g.players[key].studentId===studentId&&g.players[key].verified===true?key:null},'verified pupil '+code);
  }
  let exercisedChain=false,exercisedMethod=false;
  async function play(page,owner,{wrong=false,teacher=null,observer=null,stop=false}={}){
    const g=await game(),q=g.deck[g.index];assert.equal(g.turnKey,owner);
    await page.waitForFunction(n=>document.querySelector('.mission-no')?.textContent.endsWith('· '+n),g.index+1);
    await page.waitForFunction(()=>{const img=document.querySelector('.diagram-card img');return img?.complete&&img.naturalWidth>100&&img.naturalHeight>100});
    if(observer){
      await observer.waitForFunction(n=>document.querySelector('.mission-no')?.textContent.endsWith('· '+n),g.index+1);
      assert.equal(await observer.locator('#nextBtn').count(),0);
      assert.equal(await observer.locator('[data-method]:enabled,[data-chain-bank]:enabled,[data-chain-slot]:enabled,#answerInput:enabled').count(),0);
    }
    if(q.kind==='chain'){
      const steps=q.chainSteps.slice().sort((x,y)=>x.correctIndex-y.correctIndex);
      const slot=i=>page.locator('[data-chain-slot="'+i+'"]');
      const bank=id=>page.locator('[data-chain-bank="'+id+'"]');
      const placed=(i,id)=>until(async()=>{const state=await game();return (state.question.chainSlots?.[i]||null)===id},'chain slot '+i+' receives '+id);
      async function place(i,id){await pressAction(bank(id));await pressAction(slot(i));await placed(i,id)}
      if(!exercisedChain){
        await pressAction(page.locator('#checkChainBtn'));
        await page.getByText('Цепочка не собрана',{exact:true}).waitFor();
        assert.equal((await game()).question.firstTry,true);
      }
      for(let i=0;i<steps.length;i++)await place(i,steps[i].id);
      if(!exercisedChain){
        const i=steps.length-1;
        await pressAction(slot(i));await pressAction(page.locator('#returnChainBtn'));await placed(i,null);
        await place(i,steps[i].id);
        await pressAction(slot(0));await pressAction(slot(1));await placed(0,steps[1].id);
        await pressAction(slot(0));await pressAction(slot(1));await placed(0,steps[0].id);
        exercisedChain=true;
      }
      await pressAction(page.locator('#checkChainBtn'));
      await page.getByText('Цепочка собрана верно',{exact:true}).waitFor();
    }else{
      const answer=q.methods.findIndex(x=>x.correct);
      assert(answer>=0);
      if(!exercisedMethod){assert.equal(await page.locator('[data-method]').count(),q.methods.length);exercisedMethod=true;}
      await pressAction(page.locator('[data-method="'+answer+'"]'));
      await page.getByText('Способ выбран верно',{exact:true}).waitFor();
    }
    await until(async()=> (await game()).question?.stage==='answer','numeric stage');
    const input=page.locator('#answerInput');
    if(wrong){
      await input.fill('9876543210');await input.press('Enter');
      await page.getByText('Ответ неверный',{exact:true}).waitFor();
      if(teacher)await teacher.getByText('Ответ неверный',{exact:true}).waitFor();
      const miss=await game();assert.equal(miss.question.firstTry,false);assert.equal(miss.turnKey,owner);
    }
    await input.fill(String(q.answer).replace('.',','));await input.press('Enter');
    await page.getByText(wrong?'Задача решена':'Точное решение с первой попытки!',{exact:true}).waitFor();
    await until(async()=> (await game()).question?.resolved,'number accepted');
    const fresh=await game();assert.equal(fresh.stats[owner].completed,Math.ceil((g.index+1)/g.studentLimit));
    assert.equal(fresh.stats[owner].topic[q.chapter].total>=1,true);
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

  await learner(a,'PUPILA');await a.getByText('УЧИТЕЛЬ ЕЩЁ НЕ ОТКРЫЛ УРОК',{exact:true}).waitFor();
  await teacherLogin(teacher,{size:2,wrong:true});
  const ka=await waitForPlayer('PUPILA','fixture-a');
  await learner(b,'PUPILB');const kb=await waitForPlayer('PUPILB','fixture-b');
  const firstRoom=await db(),first=firstRoom.state.game;assert.equal(firstRoom.meta.appId,appId);assert.equal(firstRoom.meta.schemaVersion,3);
  assert.deepEqual(first.playerOrder,[ka,kb]);assert.equal(first.deck.length,20);
  assert.equal(new Set(first.deck.map(q=>q.prototypeId)).size,20);
  assert.deepEqual([...new Set(first.deck.map(q=>q.kind))].sort(),['chain','method']);
  assert.deepEqual(first.deck.map(q=>q.slot),Array.from({length:20},(_,i)=>i%2+1));
  assert.equal(posts.length,1);
  await teacher.locator('#startGameBtn:enabled').click();
  await teacher.locator('#boardLayer').waitFor();
  await a.locator('#boardLayer').waitFor();
  await teacher.locator('[data-board-tool="pen"]').click();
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
  for(let i=1;i<20;i++)await play(i%2?b:a,i%2?kb:ka,{observer:i===1?a:null,stop:i===19});
  assert(exercisedChain&&exercisedMethod);
  refuseId=(await game()).eventIds[ka];
  await pressAction(b.locator('#nextBtn'));
  await until(()=>posts.some(x=>x.p.eventId===refuseId),'result receipt attempted');
  await a.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').some(p=>p.studentId==='fixture-a'),queueKey);
  const queued=(await a.evaluate(key=>JSON.parse(localStorage.getItem(key)),queueKey)).find(p=>p.eventId===refuseId);
  assert.equal(queued._playerKey,ka);
  assert.equal(queued.score,9);assert.equal(queued.maxScore,10);assert.equal(queued.percent,90);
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
  assert.equal(accepted.get(bid).score,10);assert.equal(accepted.get(bid).maxScore,10);assert.equal(accepted.get(bid).percent,100);
  await teacher.locator('#saveStatus.ok').waitFor();
  await a.context().close();await b.context().close();

  await teacher.locator('#againBtn').click();await modal(teacher,'1 ученик · 10 задач').click();
  const partial=await visit('partial');await learner(partial,'PUPILP');const kp=await waitForPlayer('PUPILP','fixture-p');
  await teacher.locator('#startGameBtn:enabled').click();await until(async()=> (await game())?.status==='playing','solo begins');
  assert.equal((await game()).deck.length,10);await play(partial,kp,{stop:true});
  const pid=(await game()).eventIds[kp];
  await partial.goto(origin+'/fixture-exit');
  await until(()=>accepted.has(pid),'partial progress sent at actual page exit');
  assert.equal(posts.filter(({p})=>p.eventId===pid).length,1);
  assert.equal((await partial.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey)).find(p=>p.eventId===pid)._playerKey,kp);
  await teacher.locator('#finishEarlyBtn').click();await modal(teacher,'Завершить для всех').click();
  await teacher.locator('.result-card').waitFor();
  await teacher.locator('#saveStatus.ok').waitFor();
  assert.equal((await game()).status,'finished');
  assert.equal((await game()).eventIds[kp],pid);
  assert.equal(accepted.get(pid).score,1);
  assert.deepEqual([...new Set(auth)].sort(),['PUPILA','PUPILB','PUPILP']);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('EGE 3 dragon mix: 20 alternated chain and method missions, solo, PNG, styled shared ink, downloaded restore, 9/10 and 10/10 exact receipt retry and actual exit passed');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  exitServer.close();
  await rm(temp,{recursive:true,force:true});
}
