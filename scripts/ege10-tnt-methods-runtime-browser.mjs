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

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],port=19064,base='http://127.0.0.1:'+port;
const resultServer=createServer();
await new Promise((resolve,reject)=>resultServer.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+resultServer.address().port;
const project='demo-ega10-tnt-'+randomUUID().slice(0,8),file='EGA/10/способ47.html',prefix='/testing-hosting/';
const appId='ege-task10-tnt-methods-proto4-7-v2',room=`sharedInteractives/${appId}/currentSession`,queueKey=appId+':pendingTestResults';
const testId='EGE-10-TNT-METHODS-4-7',topicName='Текстовые задачи: выбор способа решения — прототипы 4–7';
const teacherCode='TNT-FIXTURE-'+randomUUID().toUpperCase(),raw=await readFile(file,'utf8');
const bank=raw.replace(/\r\n/g,'\n').split('function card(')[1].split('function newGameState')[0];
assert.equal(createHash('sha256').update(bank).digest('hex'),'794c78cfb4bec7cf89af66fba60a403a9930f97b871d603fa8170a476760d724');
assert(!raw.includes('www.gstatic.com/firebasejs')&&!raw.includes('script.google.com')&&!raw.includes('const TEACHER_CODE='));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);assert(!fixture.includes('.firebasedatabase.app'));
const hash=createHash('sha256').update(teacherCode).digest('hex');
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega10-tnt-'));
const standalone=join(temp,'tnt.html');await writeFile(standalone,fixture);
const posts=[],requests=[],auth=[],errors=[],unexpected=[],accepted=new Map();let rejectId='';
const old={action:'submitTest',eventId:'legacy-tnt-result',studentId:'fixture-old',studentCode:'FIXTUREOLD',
 testId,testDate:'2026-03-08',topicId:'task-10',topicName,taskNumber:10,scorePercent:50,durationSeconds:5,schemaVersion:1,programId:'EGE_MATH'};
const profiles={PUPILA:{studentId:'fixture-a',studentName:'Ученица Альфа'},PUPILB:{id:'fixture-b',name:'Ученик Бета'},
  PUPILS:{student:{id:'fixture-s',name:'Ученик Соло'}},PUPILP:{studentId:'fixture-p',name:'Ученик Частично'}};
resultServer.on('request',async(req,res)=>{
  if(req.method==='GET'&&req.url==='/departure'){res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Fixture exit</title>');return}
  if(req.method!=='POST'||req.url!=='/result'){res.writeHead(404).end();return}
  try{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const p=JSON.parse(Buffer.concat(chunks).toString());posts.push({p});
    assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,1);
    assert.equal(p.taskNumber,10);assert.equal(p.topicId,'task-10');assert.equal(p.programId,'EGE_MATH');
    assert.equal(p.topicName,topicName);assert(!Object.hasOwn(p,'playerKey'));
    for(const key of Object.keys(old))assert(Object.hasOwn(p,key));
    assert(Number(p.durationSeconds)>=1);assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
    const wrong=p.eventId===rejectId,duplicate=accepted.has(p.eventId);
    if(!wrong&&!duplicate)accepted.set(p.eventId,p);
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ok:true,eventId:wrong?'wrong-receipt':p.eventId,saved:true,duplicate}));
  }catch(e){errors.push(e.message);res.writeHead(400).end(JSON.stringify({ok:false}));}
});
async function readDb(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>readDb('/state/game');
async function until(fn,label){
  for(let i=0;i<140;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await readDb()===null}catch{return false}},'loopback fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk,timezoneId:'Europe/Moscow'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([{payload:old,playerKey: 'student_FIXTUREOLD'}]));
      }
    },{port,legacy,key:queueKey,old});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(prefix.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base||u.origin===origin&&u.pathname==='/departure')return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      if((u.origin===origin||disk&&u.hostname==='arthur200014.github.io')&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.match(callback,/^[A-Za-z0-9_]+$/);assert.equal(u.searchParams.get('action'),'validateStudent');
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
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(disk?pathToFileURL(standalone).href:origin+prefix+file);
    return page;
  }
  async function teacherLogin(page,code=teacherCode){
    await page.locator('#lessonJoinBtn').click();await page.locator('#teacherRoleBtn').click();
    await page.locator('#teacherCodeInput').fill(code);await page.locator('#teacherLoginForm button').click();
  }
  async function openRoom(page,{limit=1,restore=false,unlocked=false}={}){
    if(!unlocked)await teacherLogin(page);
    if(restore)await page.locator('#resumeBtn').click();
    else{await page.locator('#newBtn').click();await page.locator(`#mode${limit}`).click()}
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function learner(page,code){
    await page.locator('#lessonJoinBtn').click();await page.locator('#studentRoleBtn').click();
    if(code){await page.locator('#studentCodeInput').fill(code);await page.locator('#studentLoginForm button').click()}
    else await page.locator('#useSavedStudent').click();
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function start(teacher){
    await teacher.locator('#hostStartBtn:enabled').click();
    return until(async()=>{const g=await game();return g?.status==='playing'?g:null},'game starts');
  }
  async function play(page,owner,{wrong=false,observer}={}){
    const g=await game(),i=g.index,entry=g.entries[i];assert(entry);
    assert.equal(entry.ownerKey,owner);assert.equal(g.turnKey,owner);
    await page.waitForFunction(value=>document.querySelector('.task-text')?.textContent===value,entry.task.text);
    assert.equal(await page.locator('[data-choice]').count(),4);
    if(observer)assert.equal(await observer.locator('[data-choice]:enabled').count(),0);
    const right=entry.task.correctIndex;
    if(wrong){
      const incorrect=(right+1)%4;await page.locator(`[data-choice="${incorrect}"]:enabled`).click();
      await page.locator(`[data-choice="${incorrect}"].used-wrong:disabled`).waitFor();
      assert.equal((await game()).turnKey,owner);assert.equal((await game()).index,i);
    }
    await page.locator(`[data-choice="${right}"]:enabled`).click();
    await page.locator('.tnt-option.correct').waitFor();
    await page.locator('#blastNextBtn:enabled').click();
    await until(async()=>{const live=await game();return live.index===i+1||live.status==='finished'},'confirmed advance');
  }

  const queuePage=await visit('old-queue',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy payload accepted');
  assert.deepEqual(posts.map(({p})=>p),[old]);
  await queuePage.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);await queuePage.close();

  const pairA=await visit('pair-a');await learner(pairA,'PUPILA');
  await pairA.locator('.waiting-card,.lobby-card').first().waitFor();
  assert.equal(await game(),null);
  let teacher=await visit('teacher');await teacherLogin(teacher,'WRONG-FIXTURE-CODE');
  await teacher.getByText('Неверный код учителя').waitFor();await teacher.locator('#teacherCodeInput').fill(teacherCode);
  await teacher.locator('#teacherLoginForm button').click();await openRoom(teacher,{limit:2,unlocked:true});
  assert.equal((await readDb('/meta')).schemaVersion,5);
  const pairB=await visit('pair-b');await learner(pairB,'PUPILB');
  const ka='student_PUPILA',kb='student_PUPILB';
  await until(async()=>{const g=await game();return g?.players?.[ka]?.studentId==='fixture-a'&&g.players?.[kb]?.studentId==='fixture-b'},'both fake learners verified');
  const started=await start(teacher);assert.deepEqual(started.playerOrder,[ka,kb]);
  assert.equal(started.entries.length,30);
  for(const [i,entry] of started.entries.entries())assert.equal(entry.ownerKey,i%2?kb:ka);
  for(const key of [ka,kb]){
    const entries=started.entries.filter(e=>e.ownerKey===key);assert.equal(entries.length,15);
    assert.deepEqual(new Set(entries.map(e=>e.task.proto)),new Set([4,5,6,7]));
    assert(entries.every(e=>e.task.options.length===4));
  }
  await teacher.mouse.move(840,340);await pairA.locator('#teacherCursor.show').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(750,320);await teacher.mouse.down();await teacher.mouse.move(870,360,{steps:7});await teacher.mouse.up();
  await pairA.locator('#sharedBoard polyline[stroke="#e53935"]').waitFor();
  await teacher.locator('#boardClear').click();await pairA.locator('#sharedBoard polyline').waitFor({state:'detached'});
  await play(pairA,ka,{wrong:true,observer:pairB});await play(pairB,kb,{observer:pairA});
  const progress=await game();assert.equal(progress.stats[ka].firstTryCorrect,0);assert.equal(progress.stats[kb].firstTryCorrect,1);
  await teacher.reload();await openRoom(teacher,{restore:true});assert.equal((await game()).sessionId,progress.sessionId);
  await pairA.reload();await learner(pairA);assert.deepEqual((await game()).playerOrder,[ka,kb]);
  rejectId=progress.eventIds[kb];await teacher.locator('#panelFinishLesson').click();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact and mismatched receipts distinguished');
  const pending=(await Promise.all([teacher,pairB].map(page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey)))).flat();
  assert(pending.some(row=>row.payload.eventId===rejectId&&row.playerKey===kb&&row.payload.scorePercent===100));
  const retryId=rejectId;rejectId='';await pairB.locator('[data-retry-save]').click();
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same room and event replay saved');
  const replay=posts.filter(row=>row.p.eventId===retryId).map(row=>row.p);
  assert(replay.length>=2);for(const p of replay)assert.deepEqual(p,replay[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(retryId).scorePercent,100);
  await pairA.close();await pairB.close();

  teacher=await visit('solo-teacher');await openRoom(teacher);
  const solo=await visit('solo');await learner(solo,'PUPILS');const ks='student_PUPILS';
  await until(async()=> (await game())?.players?.[ks]?.studentId==='fixture-s','solo pupil verified');
  await start(teacher);for(let i=0;i<15;i++)await play(solo,ks,{wrong:i===0});
  const final=await until(async()=>{const g=await game();return g?.submissions?.[ks]?.status==='saved'?g:null},'all 15 cards saved');
  assert.deepEqual(final.stats[ks],{firstTryCorrect:14,completed:15,attemptCount:16});assert.equal(accepted.get(final.eventIds[ks]).scorePercent,93);
  await solo.close();

  teacher=await visit('partial-teacher');await openRoom(teacher);
  const partial=await visit('partial');await learner(partial,'PUPILP');const kp='student_PUPILP';
  await until(async()=> (await game())?.players?.[kp]?.studentId==='fixture-p','partial pupil verified');
  await start(teacher);await play(partial,kp);const partialId=(await game()).eventIds[kp];
  await partial.goto(origin+'/departure');await until(()=>accepted.has(partialId),'partial result sent on actual same-origin navigation');
  assert.equal(posts.filter(({p})=>p.eventId===partialId).length,1);assert.equal(accepted.get(partialId).partial,true);

  const disk=await visit('disk',{disk:true});await disk.getByRole('heading',{name:'TNT — выбор способа'}).waitFor();
  await disk.locator('#publicEnterBtn').click();await disk.locator('#teacherRoleBtn').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle local download makes no core request');
  assert.deepEqual(new Set(auth),new Set(Object.keys(profiles)));assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('EGE 10 TNT Chromium PASS: 15 per pupil, prototypes 4–7, turn and corrected choice, live pointer/ink, restore, old queue and same-ID retry, solo 15, one exit score, standalone.');
} finally {await browser?.close();emulator.kill();resultServer.closeAllConnections();resultServer.close();await rm(temp,{recursive:true,force:true});}
