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
const deps=process.argv[2],origin='http://127.0.0.1:8779';
const port=19029,base='http://127.0.0.1:'+port,project='demo-ega9-mix-'+randomUUID().slice(0,8);
const file='EGA/9/mix.html',subpath='/testing-hosting/',appId='ege09-underwater-method-answer-10-v1';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-09-PODVODNYI-METHOD-ANSWER-10';
const teacherCode='SYNTHETIC-EGE9-'+randomUUID(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('const QUESTIONS='),raw.indexOf('let role='));
assert.equal(createHash('sha256').update(bank).digest('hex'),'2603eecc5b86d895911590991a396dc705add063ed943d2d5ac5facd828d9294');
const answers=JSON.parse(runInNewContext(bank+'\nJSON.stringify(ANSWER_BANK)',{}, {timeout:1000}));
assert.equal(Object.keys(answers).length,15);
assert.match(raw,/realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega9-mix-'));
const standalone=join(temp,'solo-mix.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={action:'submitTest',eventId:'legacy-fixture-result',studentCode:'SYNTHETICOLD',studentId:'fixture-old',
  testId,testDate:'2026-03-08',topicId:'task-09',topicName:'Прикладные задачи: способ решения и конечный ответ',
  taskNumber:9,scorePercent:20,durationSeconds:30,schemaVersion:1,programId:'EGE_MATH'};
const profiles={PUPILA:{studentID:'fixture-a',fullName:'Ученица Альфа'},PUPILB:{studentID:'fixture-b',fullName:'Ученик Бета'},
  PUPILS:{studentID:'fixture-s',fullName:'Ученик Соло'}};
let refuseId='',holdId='',heldClient='',releaseReceipt=null;
async function db(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
  for(let i=0;i<130;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([{payload:old,playerKey:'student_SYNTHETICOLD'}]));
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
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^egeStudentCallback_\w+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,data:profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);
        assert.equal(p.taskNumber,9);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-09');
        if(p.eventId===refuseId)return r.fulfill({json:{ok:true,eventId:'unrelated-receipt'}});
        if(p.eventId===holdId&&!releaseReceipt){heldClient=client;await new Promise(resolve=>{releaseReceipt=resolve})}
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
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  async function learner(page,code){
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#roleStudent').click();
    await page.locator('#studentCodeInput').fill(code);
    await page.locator('#studentForm button').click();
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function teach(page,limit,{restore=false}={}){
    await page.locator('#lessonJoinBtn').click();
    await page.locator('#roleTeacher').click();
    await page.locator('#teacherCodeInput').fill(teacherCode);
    await page.locator('#teacherForm button').click();
    await page.locator(restore?'#restoreTeacher':'#newTeacher').click();
    if(!restore)await page.locator(`[data-limit="${limit}"]`).click();
    await page.locator('#lobbyScreen:not(.hidden),#finishScreen:not(.hidden)').waitFor();
  }
  async function play(page,entry,{wrong=false,hint=false,advance=true}={}){
    const opt=value=>page.locator('.needle').filter({visible:true})
      .and(page.locator('[data-choice='+JSON.stringify(value)+']'));
    await page.locator('#phaseBadge').getByText('Этап 1/2 · способ',{exact:true}).waitFor();
    if(hint){
      await page.locator('#hintBtn').click();
      await page.locator('#hintBox.show').waitFor();
    }
    if(wrong){
      await opt('wrong0').press('Enter');
      await until(async()=> (await game()).feedback?.type==='badMethod','wrong method persists same turn');
      assert.equal((await game()).turnKey,entry.ownerKey);
    }
    await opt('correct').press('Enter');
    await page.locator('#phaseBadge').getByText('Этап 2/2 · ответ',{exact:true}).waitFor();
    await opt(answers[entry.questionId].answer).press('Enter');
    await until(async()=> (await game()).stats?.[entry.ownerKey]?.completed>=entry.ownerTask,'solved item commits');
    if(advance)await until(async()=>{const g=await game();return g.status==='finished'||g.deck[g.index].id!==entry.id},'next turn commits');
  }
  const teacher=await visit('teacher'), a=await visit('alpha'), b=await visit('beta');
  assert.equal(requests.length,0); assert.equal(posts.length,0); assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy nested queue replays');
  assert.deepEqual(posts.map(x=>x.p),[old]);await oldBrowser.context().close();
  await learner(a,'PUPILA');
  await a.locator('#lobbyScreen:not(.hidden)').getByText('ЖДЁМ УЧИТЕЛЯ',{exact:true}).waitFor();
  assert.equal(await db('/meta'),null);
  await teach(teacher,2);
  await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return g?.players?.student_PUPILA?.studentId==='fixture-a'&&g.players?.student_PUPILB?.studentId==='fixture-b'},'both verified');
  await teacher.locator('#startGame:enabled').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  const [ka,kb]=started.playerOrder;
  const first=ka==='student_PUPILA'?a:b, second=kb==='student_PUPILA'?a:b;
  assert.equal(started.deck.length,20);
  assert.equal(new Set(started.deck.filter(e=>e.ownerKey===ka).map(e=>e.questionId)).size,10);
  assert.equal(new Set(started.deck.filter(e=>e.ownerKey===kb).map(e=>e.questionId)).size,10);
  await second.locator('#problemBubble:not(.hidden)').waitFor();
  assert.equal(await second.locator('.needle:enabled').count(),0,'peer can see the turn but cannot answer');
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(260,295);await teacher.mouse.down();await teacher.mouse.move(530,314,{steps:10});await teacher.mouse.up();
  for(const p of [a,b]){
    const line=p.locator('#sharedBoard polyline').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#e53935');
  }
  await teacher.locator('#boardClear').click();
  await a.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await play(first,started.deck[0],{wrong:true});
  await first.locator('.needle:disabled').first().waitFor();
  await play(second,started.deck[1]);
  const progress=await game();
  assert.equal(progress.stats[ka].firstTryCorrect,0);
  assert.equal(progress.stats[kb].firstTryCorrect,1);
  refuseId=progress.eventIds[kb];
  await teacher.locator('#panelFinish').click();
  await teacher.locator('#finishScreen:not(.hidden)').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact receipt accepted and wrong receipt queued');
  const pending=await second.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.payload.eventId===refuseId&&row.payload.scorePercent===100));
  const retries=posts.filter(row=>row.p.eventId===refuseId);assert(retries.length>=1);
  refuseId='';
  await second.context().setOffline(true);await second.context().setOffline(false);
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same event acknowledged after reconnect');
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds[kb]).scorePercent,100);
  const retryPayloads=posts.filter(x=>x.p.eventId===progress.eventIds[kb]).map(x=>x.p);
  assert(retryPayloads.length>=2);
  assert.equal(retryPayloads[0].studentId,progress.players[kb].studentId);
  for(const payload of retryPayloads)assert.deepEqual(payload,retryPayloads[0]);
  await until(async()=>second.evaluate(key=>!JSON.parse(localStorage.getItem(key)||'[]').length,queueKey),'pending receipt removed in the student browser');
  const beforeStudentReload=posts.length;
  await second.reload();
  await second.locator('#publicScreen:not(.hidden)').waitFor();
  assert.equal(posts.length,beforeStudentReload,'no new beacon when leaving a finished game');
  await teacher.reload();
  await teach(teacher,2,{restore:true});
  assert.equal((await game()).sessionId,progress.sessionId);
  assert.equal((await game()).status,'finished');
  const counts=posts.length;
  await Promise.all([a.context().close(),b.context().close()]);
  assert.equal(posts.length,counts,'no extra result when leaving a finished game');

  await teacher.locator('#finalNew').click();
  await teacher.locator('[data-limit="1"]').click();
  const solo=await visit('solo');
  await learner(solo,'PUPILS');
  await until(async()=> (await game()).players?.student_PUPILS?.studentId==='fixture-s','solo pupil verified');
  await teacher.locator('#startGame:enabled').click();
  const soloGame=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo starts');
  assert.equal(soloGame.deck.length,10);
  for(const [i,entry] of soloGame.deck.entries()) await play(solo,entry,{hint:i===0});
  await until(async()=> (await game()).submissions?.student_PUPILS?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats.student_PUPILS.completed,10);
  assert.equal(accepted.get(soloGame.eventIds.student_PUPILS).scorePercent,90);
  assert.equal(accepted.size,4);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILS']);

  const disk=await visit('disk',{disk:true});
  await disk.locator('#publicScreen:not(.hidden)').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle standalone loads no core');
  await disk.context().setOffline(false);
  await disk.locator('#lessonJoinBtn').click();
  await disk.locator('#roleTeacher').waitFor();
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal((await game()).sessionId,soloGame.sessionId);

  // The pupil stays in the session across new games. Delay a genuine GAS
  // acknowledgement until after the teacher opens a different session.
  await teacher.locator('#finalNew').click();
  await teacher.locator('[data-limit="1"]').click();
  await until(async()=>{const g=await game();return g.sessionId!==soloGame.sessionId&&g?.players?.student_PUPILS?.studentId==='fixture-s'},'pupil keeps identity in next lobby');
  await teacher.locator('#startGame:enabled').click();
  const late=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'next game starts');
  holdId=late.eventIds.student_PUPILS;
  await play(solo,late.deck[0]);
  await teacher.locator('#panelFinish').click();
  await until(()=>releaseReceipt,'a real receipt is held');
  await teacher.locator('#finalNew').click();
  await teacher.locator('[data-limit="1"]').click();
  const newer=await until(async()=>{const g=await game();return g.sessionId!==late.sessionId?g:null},'new room acknowledged before stale receipt');
  assert.equal(newer.status,'lobby');
  const recipient=heldClient==='solo'?solo:teacher;
  const response=recipient.waitForResponse(r=>r.url()===origin+'/result'&&r.request().method()==='POST'&&r.request().postDataJSON().eventId===holdId);
  releaseReceipt();
  await response;
  await until(()=>accepted.has(holdId),'transport accepted the old result');
  const afterLate=await game();
  assert.equal(afterLate.sessionId,newer.sessionId);
  assert.equal(afterLate.status,'lobby');
  assert.equal(afterLate.submissions??null,null,'late acknowledgement never marks the new game');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №9: ожидание, 20 парных позиций, 10 сольных задач, способ и ответ, рисунок, оба финиша, точный повтор, запоздалое подтверждение не меняет новую комнату, скачанный HTML.');
}finally{
  await browser?.close();emulator.kill('SIGTERM');await rm(temp,{recursive:true,force:true});
}
