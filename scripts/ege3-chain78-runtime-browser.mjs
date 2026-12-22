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
const deps=process.argv[2],origin='http://127.0.0.1:8798',port=19088,base='http://127.0.0.1:'+port;
const project='demo-ega3-chain78-'+randomUUID().slice(0,8),file='EGA/3/собрать78.html',subpath='/testing-hosting/';
const appId='ege-task03-dragon-chain-vii-viii-current-v2',room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-03-DRAGON-CHAIN-VII-VIII-V2',teacherCode='SYNTHETIC-EGE3-'+randomUUID().toUpperCase();
const hash=createHash('sha256').update(teacherCode).digest('hex'),source=await readFile(file),raw=source.toString();
const bridge=source.indexOf(Buffer.from('<script type="module">'));
assert.equal(createHash('sha256').update(source.subarray(0,bridge)).digest('hex'),'9234e66b309ba04b2d85cd27c386fd5de78c881ae4ebe41309c783e6e6a74098','layout and assets unchanged');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('const META='),raw.indexOf('function uuid'))).digest('hex'),'5ce69e3df21ea96c68b7487c2caa17ca91ccc0b5c78dec7922ad3b79615dcc98','chain bank and visual assets preserved');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('function drawBox'),raw.indexOf('function newGameState'))).digest('hex'),'b0ec602cf3fd5c8b658fa92dc52af3436f768f8430e4a580ac7c855b129e7ac8','geometry drawing and fixed deck preserved');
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
const temp=await mkdtemp(join(tmpdir(),'ega3-chain78-')),standalone=join(temp,'standalone-chain78.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[], accepted=new Map();
const testName='Собери цепочку — вписанные и описанные тела',topicName='Стереометрия: главы VII–VIII — цепочки решения';
const old={eventId:'legacy-chain-event',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Исторический ученик',
  action:'submitTest',programId:'EGE_MATH',testId,testName,testDate:'2026-03-08',topicId:'task-03',topicName,taskNumber:3,
  score:1,maxScore:2,percent:50,scorePercent:50,startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',
  completedAt:'2026-03-08T11:00:05.000Z',durationSeconds:5,durationSec:5,answeredCount:2,attemptCount:8,
  studentMode:1,mode:'one',schemaVersion:3,roomCode:'currentSession'};
const oldQueue={payload:old,playerKey:'p_legacy'};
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
  assert.equal(p.testId,testId);assert.equal(p.studentId,'fixture-p');assert.equal(p.partial,true);assert.equal(p.roomCode,'currentSession');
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
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^egeValidate_\d+_\w+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,data:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        if(client==='partial')return r.continue();
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,3);
        assert.equal(p.taskNumber,3);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-03');
        assert.equal(p.testName,testName);assert.equal(p.topicName,topicName);assert.equal(p.testDate,new Date(p.finishedAt).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'}));
        assert.equal(p.scorePercent,p.percent);assert.equal(p.durationSeconds,p.durationSec);assert.equal(p.roomCode,'currentSession');assert.equal(p.mode,p.studentMode===2?'two':'one');assert(p.answeredCount<=p.maxScore);
        assert.equal(Object.hasOwn(p,'_playerKey'),false,'no local routing key is sent to the provider');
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
  async function centerClick(l){
    await l.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));await l.click();
  }
  async function pressAction(button){await button.focus();await button.press('Enter')}
  async function teacherLogin(page,{resume=false,size=1,wrong=false}={}){
    await page.locator('#lessonJoinBtn').click();await page.locator('#teacherRoleBtn').click();
    const code=page.locator('#teacherCodeInput'),enter=page.locator('#teacherLoginForm button.primary');
    if(wrong){await code.fill('WRONG-FIXTURE');await enter.click();await page.getByText('Неверный код учителя',{exact:true}).waitFor();assert.equal(await db(),null)}
    await code.fill(teacherCode);await enter.click();
    if(resume)await page.locator('#restoreGameBtn').click();
    else{await page.locator('#startFreshBtn').click();await page.locator('[data-limit="'+size+'"]').click();}
    try{await page.locator('#sessionPanel.show').waitFor()}catch(err){throw Error('Teacher could not connect: '+await page.locator('#lessonModal').innerText(),{cause:err})}
  }
  async function learner(page,code){
    await page.locator('#lessonJoinBtn').click();await page.locator('#studentRoleBtn').click();
    await page.locator('#studentCodeInput').fill(code);await page.locator('#studentLoginForm button.primary').click();
  }
  const bank=(p,i)=>p.locator('#puzzleBank [data-step="'+i+'"]');
  const slot=(p,i)=>p.locator('.puzzle-slot[data-target-pos="'+i+'"]');
  const player=(g,code)=>Object.keys(g?.players||{}).find(k=>g.players[k]?.studentCode===code);
  async function waitForPlayer(code,studentId){
    return until(async()=>{const g=await game(),key=player(g,code);return key&&g.players[key].verifiedStudentId===studentId?key:null},'verified pupil '+code);
  }
  async function moved(step,target){
    await until(async()=> (await game()).chainOrder?.[target]===step,'step '+step+' placed at '+target);
  }
  async function play(page,owner,{wrong=false,teacher=null,observer=null,exerciseDnD=false}={}){
    const g=await game(),q=g.deck[g.index];assert.equal(g.turnKey,owner);
    await page.locator('.statement-text').getByText(q.prompt,{exact:true}).waitFor();
    assert(q.steps.length>=2);
    await page.waitForFunction(()=>{const c=document.getElementById('taskDiagramCanvas');return c&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x!==0)});
    if(observer){
      assert.equal(await observer.locator('#nextBtn').count(),0);
      if(await observer.locator('#puzzleBank').count())assert.equal(await observer.locator('#puzzleBank [draggable="true"]').count(),0);
    }
    const position=async(step,target,drag=false)=>{
      if(drag){
        await bank(page,step).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await bank(page,step).dragTo(slot(page,target));
      }else{
        await centerClick(bank(page,step));await centerClick(slot(page,target));
      }
      await moved(step,target);
    };
    if(wrong){
      await position(1,0,exerciseDnD);
      if(exerciseDnD){
        await slot(page,0).dragTo(page.locator('#puzzleBank'));
        await until(async()=>!(await game()).chainOrder?.some(Number.isInteger),'return placed step to the bank');
        await position(1,0,true);
      }
      await position(0,1);
      for(let i=2;i<q.steps.length;i++)await position(i,i);
      await page.locator('.feedback.bad').getByText('Порядок пока неверный',{exact:true}).waitFor();
      if(teacher)await teacher.locator('.feedback.bad').getByText('Порядок пока неверный',{exact:true}).waitFor();
      assert.equal((await game()).turnKey,owner);assert.equal((await game()).index,g.index);
      await centerClick(slot(page,0));await centerClick(slot(page,1));await moved(1,1);
    }else{
      for(let i=0;i<q.steps.length;i++)await position(i,i,exerciseDnD&&i===0);
    }
    await page.locator('.feedback.good').getByText(wrong?'Цепочка восстановлена':'Собрано с первой попытки!',{exact:true}).waitFor();
    assert.equal((await game()).index,g.index);
    await pressAction(page.locator('#nextBtn'));
    await until(async()=>{const fresh=await game();return g.index===g.deck.length-1?fresh.status==='finished':fresh.index===g.index+1},'advance in accepted state');
  }

  let teacher=await visit('teacher');const a=await visit('alpha'),b=await visit('beta');
  for(const p of [teacher,a,b])p.on('dialog',d=>d.accept());
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy nested queue replays');
  assert.deepEqual(posts.map(x=>x.p),[old]);
  await oldBrowser.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
  await oldBrowser.context().close();
  await learner(a,'PUPILA');await a.getByText('Ожидание занятия',{exact:true}).waitFor();
  assert.equal(await db(),null,'a waiting pupil cannot create a session');
  await teacherLogin(teacher,{size:2,wrong:true});
  const p1=await waitForPlayer('PUPILA','fixture-a');
  await learner(b,'PUPILB');const p2=await waitForPlayer('PUPILB','fixture-b');
  assert.notEqual(p1,p2);
  await teacher.locator('#hostStartBtn:enabled').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  assert.equal((await db('/state')).schemaVersion,3);
  assert.equal(started.deck.length,20);assert.deepEqual(started.playerOrder,[p1,p2]);
  assert(started.deck.some(q=>q.chapter==='insideCylinder')&&started.deck.some(q=>q.chapter==='insideSphere'));
  assert(started.deck.every(q=>q.steps.length>=2&&q.steps.length<=4),'the compact VII–VIII chain design is preserved');

  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.locator('#boardColor').fill('#2563eb');await teacher.locator('#boardWidth').fill('11');
  const visibleBoard=await teacher.locator('#sharedBoard').boundingBox();assert(visibleBoard);
  const x=visibleBoard.x+visibleBoard.width*.36,y=visibleBoard.y+Math.min(280,visibleBoard.height*.36);
  async function draw(){
    await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+110,y+38,{steps:10});await teacher.mouse.up();
    await until(async()=>Object.values((await db('/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'styled stroke committed');
  }
  await draw();
  const stroke=p=>p.locator('#sharedBoard polyline').first();
  for(const p of [a,b]){
    const line=stroke(p);await line.waitFor({state:'attached'});assert.equal(await line.getAttribute('stroke'),'#2563eb');
    assert(Math.abs(Number(await line.getAttribute('stroke-width'))-24.2)<.01);
  }
  await teacher.locator('[data-board-tool="pencil"]').focus();await teacher.keyboard.press('Control+z');
  await stroke(b).waitFor({state:'detached'});
  await teacher.locator('[data-board-tool="cursor"]').click();await teacher.mouse.move(x+20,y+20);
  await b.locator('#teacherCursor.show').waitFor({state:'attached'});
  await teacher.locator('[data-board-tool="pencil"]').click();await draw();
  await teacher.locator('[data-board-tool="cursor"]').click();

  const epoch=(await db('/state')).boardEpoch;
  await play(a,p1,{wrong:true,teacher,observer:b,exerciseDnD:true});
  await stroke(b).waitFor({state:'detached'});assert.equal((await db('/state')).boardEpoch,epoch+1);
  await play(b,p2,{teacher,observer:a});
  const progress=await game();assert.equal(progress.stats[p1].firstTryCorrect,0);assert.equal(progress.stats[p2].firstTryCorrect,1);
  refuseId=progress.eventIds[p2];
  await pressAction(teacher.locator('#teacherFinishBtn'));
  await until(async()=>{const g=await game();return g?.submissions?.[p1]?.status==='saved'&&g?.submissions?.[p2]?.status==='queued'},'exact and mismatched receipts distinguished');
  const failed=posts.filter(row=>row.p.eventId===refuseId);assert(failed.length>=1);
  const sender={teacher,alpha:a,beta:b}[failed[0].client];assert(sender);
  const pending=await sender.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.payload.eventId===refuseId&&row.payload.scorePercent===100&&row.playerKey===p2));
  refuseId='';
  await sender.context().setOffline(true);await sender.context().setOffline(false);
  await until(async()=>accepted.has(progress.eventIds[p2])&&(await game())?.submissions?.[p2]?.status==='saved','same nested payload replayed online');
  const retry=posts.filter(row=>row.p.eventId===progress.eventIds[p2]).map(row=>row.p);
  assert(retry.length>=2);for(const payload of retry)assert.deepEqual(payload,retry[0]);
  assert.equal(accepted.get(progress.eventIds[p1]).maxScore,1);
  assert.equal(accepted.get(progress.eventIds[p1]).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds[p2]).scorePercent,100);
  await teacher.context().close();
  teacher=await visit('teacher-resumed');teacher.on('dialog',d=>d.accept());
  await teacherLogin(teacher,{resume:true});
  assert.equal((await game()).sessionId,progress.sessionId);
  await Promise.all([a.context().close(),b.context().close()]);

  await pressAction(teacher.locator('#newAfterBtn'));await teacher.locator('[data-limit="1"]').click();
  const solo=await visit('solo');await learner(solo,'PUPILS');const soloKey=await waitForPlayer('PUPILS','fixture-s');
  await teacher.locator('#hostStartBtn:enabled').click();
  const soloGame=await until(async()=>{const fresh=await game();return fresh?.status==='playing'?fresh:null},'solo starts');
  assert.equal(soloGame.deck.length,10);
  for(let i=0;i<10;i++)await play(solo,soloKey,{wrong:i===0});
  await until(async()=> (await game()).submissions?.[soloKey]?.status==='saved','normal finish receipt');
  assert.equal((await game()).stats[soloKey].completed,10);
  assert.equal(accepted.get(soloGame.eventIds[soloKey]).scorePercent,90);
  assert.equal(posts.filter(({p})=>p.eventId===soloGame.eventIds[soloKey]).length,1);

  const disk=await visit('downloaded',{disk:true});
  assert.equal(await disk.locator('#lessonJoinBtn').isVisible(),true);
  assert.equal(requests.filter(x=>x.client==='downloaded').length,0);
  await disk.context().setOffline(false);await teacherLogin(disk,{resume:true});
  assert(requests.some(x=>x.client==='downloaded'&&x.name.endsWith('interactive-lesson-runtime.js')));
  assert.equal((await game()).sessionId,soloGame.sessionId);
  await disk.context().close();await solo.context().close();
  assert.equal(accepted.size,4);

  await pressAction(teacher.locator('#newAfterBtn'));await teacher.locator('[data-limit="1"]').click();
  const partial=await visit('partial');await learner(partial,'PUPILP');const partialKey=await waitForPlayer('PUPILP','fixture-p');
  await teacher.locator('#hostStartBtn:enabled').click();await until(async()=> (await game())?.status==='playing','partial game begins');
  await play(partial,partialKey);
  const partialId=(await game()).eventIds[partialKey];
  await partial.goto(origin+'/fixture-exit');
  await until(()=>accepted.has(partialId),'partial progress sent at actual page exit');
  assert.equal(posts.filter(({p})=>p.eventId===partialId).length,1);
  assert.equal(accepted.get(partialId).maxScore,1);
  assert.equal(accepted.get(partialId).partial,true);
  const persisted=await partial.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert.equal(persisted.filter(({payload,playerKey})=>payload.eventId===partialId&&playerKey===partialKey).length,1);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILP','PUPILS']);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 3 Chain VII–VIII: waiting, two pupils, shared drag/return/swap and diagrams, styled ink and turn clear, 10 solo, exact nested result retry, early/natural/exit and same-room standalone restore');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await new Promise(resolve=>exitServer.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
