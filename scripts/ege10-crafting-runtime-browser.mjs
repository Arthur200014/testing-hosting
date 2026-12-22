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
const deps=process.argv[2],port=19065,base='http://127.0.0.1:'+port;
const resultServer=createServer();
await new Promise((resolve,reject)=>resultServer.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+resultServer.address().port;
const project='demo-ega10-craft-'+randomUUID().slice(0,8),file='EGA/10/mix.html',prefix='/testing-hosting/';
const appId='ege-task10-craft-table-fipi-no-complex-v4',room=`sharedInteractives/${appId}/currentSession`,queueKey=appId+':pendingTestResults';
const testId='EGE-10-TABLITSA-KRAFTA-MINECRAFT',topicName='Текстовые задачи: таблица и уравнение';
const teacherCode='CRAFT-FIXTURE-'+randomUUID().toUpperCase(),raw=await readFile(file,'utf8');
const bank=raw.replace(/\r\n/g,'\n').split('function taskDef(')[1].split('3. ЗВУКИ')[0];
assert.equal(createHash('sha256').update(bank).digest('hex'),'d22f31fa8cdf78bdc531326f19b08d480e3a1cd9b3d0437dd3f58e7c63883e4d');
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
const temp=await mkdtemp(join(tmpdir(),'ega10-craft-'));
const standalone=join(temp,'craft.html');await writeFile(standalone,fixture);
const posts=[],requests=[],auth=[],errors=[],unexpected=[],accepted=new Map();let rejectId='';
const testName='Таблица крафта — полное повторение задания №10';
const old={action:'submitTest',eventId:'legacy-craft-result',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Ученик Очередь',
 testId,testName,testDate:'2026-03-08',topicId:'task-10',topicName,taskNumber:10,correctCount:1,totalCount:2,score:1,maxScore:2,percent:50,scorePercent:50,
 startedAt:'2026-03-08T11:00:00.000Z',finishedAt:'2026-03-08T11:00:05.000Z',durationSec:5,durationSeconds:5,answeredCount:2,attemptCount:4,studentMode:1,mode:'one',schemaVersion:1,roomCode:'currentSession',programId:'EGE_MATH'};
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
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([{payload:old,playerKey: 'fixture-old-slot'}]));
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
    await page.locator('#lessonJoinBtn').click();await page.locator('#roleTeacher').click();
    await page.locator('#teacherCodeInput').fill(code);await page.locator('#teacherForm button[type="submit"]').click();
  }
  async function openRoom(page,{limit=1,restore=false,unlocked=false}={}){
    if(!unlocked)await teacherLogin(page);
    if(restore)await page.locator('#restoreTeacher').click();
    else{await page.locator('#newTeacher').click();await page.locator(`[data-limit="${limit}"]`).click()}
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function learner(page,code){
    await page.locator('#lessonJoinBtn').click();await page.locator('#roleStudent').click();
    if(code){await page.locator('#studentCodeInput').fill(code);await page.locator('#studentForm button[type="submit"]').click()}
    else await page.locator('#useSavedStudent').click();
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function start(teacher){
    await teacher.locator('#hostStartBtn:enabled').click();
    return until(async()=>{const g=await game();return g?.status==='playing'?g:null},'game starts');
  }
  const taskNow=async()=>{const g=await game();return g?.deck?.[g.index]?.task};
  const cell=(page,k)=>page.locator(`[data-key="${k}"]`);
  const tile=(page,value)=>page.locator('#bank').getByText(value,{exact:true}).and(page.locator('.tile:not(.used)')).first();
  async function drag(from,to,page){
    await from.scrollIntoViewIfNeeded();const a=await from.boundingBox(),b=await to.boundingBox();assert(a&&b);
    await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});await page.mouse.up();
  }
  async function play(page,owner,{wrong=false,useDrag=false,skip=false}={}){
    const g=await game(),i=g.index,entry=g.deck[i];assert(entry);
    assert.equal(entry.ownerKey,owner);assert.equal(g.turnKey,owner);
    const t=entry.task;
    await page.locator('#btn-check:enabled').waitFor();
    if(skip){await page.locator('#btn-skip').click();await until(async()=> (await taskNow())?.skipped,'skip confirmed');}
    else{
      const moves=t.cells.flatMap((row,ri)=>row.map((v,ci)=>({key:`${ri},${ci}`,value:String(v)})));
      if(useDrag){
        const m=moves.shift();await drag(tile(page,m.value),cell(page,m.key),page);
        await until(async()=> (await taskNow())?.fills?.[m.key]?.val===m.value,'table tile dragged');
      }
      for(const m of moves){
        await tile(page,m.value).click();await cell(page,m.key).click();
        await until(async()=> (await taskNow())?.fills?.[m.key]?.val===m.value,'table slot filled');
      }
      if(wrong){
        const a=moves[0],b=moves.find(m=>m.value!==a.value);assert(b);
        await drag(cell(page,a.key),cell(page,b.key),page);
        await until(async()=> (await taskNow())?.fills?.[b.key]?.val===a.value,'wrong table swap sent');
        await page.locator('#btn-check').click();await until(async()=> (await taskNow())?.tableHadError,'wrong table counted');
        await drag(cell(page,b.key),cell(page,a.key),page);
        await until(async()=> (await taskNow())?.fills?.[a.key]?.val===a.value,'table restored');
      }
      await page.locator('#btn-check').click();await until(async()=> (await taskNow())?.step===2,'table complete advances to equation');
      if(wrong){
        await tile(page,'=').click();await page.locator('#btn-check').click();
        await until(async()=> (await taskNow())?.eqHadError,'wrong equation counted');
        await page.locator('#btn-clear').click();await until(async()=> !(await taskNow())?.eqLine?.length,'equation cleared');
      }
      const expected=t.eq[0];for(let n=0;n<expected.length;n++){
        await tile(page,String(expected[n])).click();
        await until(async()=> (await taskNow())?.eqLine?.length===n+1,'equation token synced');
      }
      await page.locator('#btn-check').click();await until(async()=> (await taskNow())?.resolved,'equation accepted');
    }
    await page.locator('#btn-next').click();
    await until(async()=>{const live=await game();return live.index===i+1||live.status==='finished'},'confirmed advance');
  }
  const fsKey=code=>{let h=2166136261;for(const x of code){h^=x.charCodeAt(0);h=Math.imul(h,16777619)}return 'p_'+(h>>>0).toString(36)};
  const queuePage=await visit('old-queue',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy payload accepted');
  assert.deepEqual(posts.map(({p})=>p),[old]);
  await queuePage.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);await queuePage.close();

  const pairA=await visit('pair-a');await learner(pairA,'PUPILA');
  await pairA.getByRole('heading',{name:'ЖДЁМ УЧИТЕЛЯ'}).waitFor();assert.equal(await game(),null);
  let teacher=await visit('teacher');await teacherLogin(teacher,'WRONG-FIXTURE-CODE');
  await teacher.getByText('Неверный код учителя').waitFor();await teacher.locator('#teacherCodeInput').fill(teacherCode);
  await teacher.locator('#teacherForm button[type="submit"]').click();await openRoom(teacher,{limit:2,unlocked:true});
  assert.equal((await readDb('/meta')).schemaVersion,6);
  const pairB=await visit('pair-b');await learner(pairB,'PUPILB');
  const ka=fsKey('PUPILA'),kb=fsKey('PUPILB');
  await until(async()=>{const g=await game();return g?.players?.[ka]?.studentId==='fixture-a'&&g.players?.[kb]?.studentId==='fixture-b'},'both fake learners verified');
  const started=await start(teacher);assert.deepEqual(started.playerOrder,[ka,kb]);
  assert.equal(started.deck.length,30);
  for(const [i,entry] of started.deck.entries())assert.equal(entry.ownerKey,i%2?kb:ka);
  for(const key of [ka,kb]){
    const entries=started.deck.filter(e=>e.ownerKey===key);assert.equal(entries.length,15);
    assert.equal(new Set(entries.map(e=>e.task.id.split('-').slice(2,-1).join('-'))).size,15);
    assert(entries.every(e=>e.task.eq.length&&e.task.cells.length));
  }
  await teacher.mouse.move(840,340);await pairA.locator('#teacherCursor.show').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(750,320);await teacher.mouse.down();await teacher.mouse.move(870,360,{steps:7});await teacher.mouse.up();
  await pairA.locator('#sharedBoard polyline[stroke="#e53935"]').waitFor();
  await teacher.locator('#boardClear').click();await pairA.locator('#sharedBoard polyline').waitFor({state:'detached'});
  await pairB.locator('#btn-check:disabled').waitFor();
  await play(pairA,ka,{wrong:true,useDrag:true});await play(pairB,kb);
  const progress=await game();assert.equal(progress.stats[ka].firstTryCorrect,0);assert.equal(progress.stats[kb].firstTryCorrect,1);
  await teacher.reload();await openRoom(teacher,{restore:true});assert.equal((await game()).sessionId,progress.sessionId);
  await pairA.reload();await learner(pairA);assert.deepEqual((await game()).playerOrder,[ka,kb]);
  rejectId=progress.eventIds[kb];await teacher.locator('#panelFinishLesson').click();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact and mismatched receipts distinguished');
  const queueContexts=[teacher,pairB];const pending=(await Promise.all(queueContexts.map(page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey))));
  const retryPage=queueContexts[pending.findIndex(rows=>rows.some(row=>row.payload.eventId===rejectId&&row.playerKey===kb&&row.payload.scorePercent===100))];assert(retryPage);
  const retryId=rejectId;rejectId='';await retryPage.reload();
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same room and event replay saved');
  const replay=posts.filter(row=>row.p.eventId===retryId).map(row=>row.p);
  assert(replay.length>=2);for(const p of replay)assert.deepEqual(p,replay[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(retryId).scorePercent,100);assert.equal(accepted.get(retryId).totalCount,1);
  await pairA.close();await pairB.close();

  teacher=await visit('solo-teacher');await openRoom(teacher);
  const solo=await visit('solo');await learner(solo,'PUPILS');const ks=fsKey('PUPILS');
  await until(async()=> (await game())?.players?.[ks]?.studentId==='fixture-s','solo pupil verified');
  await start(teacher);await solo.locator('#btn-hint').click();await until(async()=> (await game())?.stats?.[ks]?.hints===1,'hint registered');
  for(let i=0;i<15;i++)await play(solo,ks,{skip:![0,7,14].includes(i)});
  const final=await until(async()=>{const g=await game();return g?.submissions?.[ks]?.status==='saved'?g:null},'all 15 cards saved');
  assert.equal(final.stats[ks].solved,3);assert.equal(final.stats[ks].completed,15);assert.equal(final.stats[ks].wrong,12);
  const p=accepted.get(final.eventIds[ks]);assert.equal(p.scorePercent,20);assert.equal(p.totalCount,15);assert.equal(p.answeredCount,15);
  await solo.close();

  const disk=await visit('disk',{disk:true});await disk.getByRole('heading',{name:'ТАБЛИЦА КРАФТА'}).waitFor();
  await disk.locator('#lessonJoinBtn').click();await disk.locator('#roleTeacher').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle local download makes no core request');
  assert.deepEqual(new Set(auth),new Set(['PUPILA','PUPILB','PUPILS']));assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('EGE 10 Crafting Chromium PASS: 15 prototypes per pupil, drag and table/equation correction, turn/pointer/ink/restore, old and same-ID scores, solo 15 (3 solved and 12 skipped), standalone.');
} finally {await browser?.close();emulator.kill();resultServer.closeAllConnections();resultServer.close();await rm(temp,{recursive:true,force:true});}
