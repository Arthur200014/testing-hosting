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
const port=19048,base='http://127.0.0.1:'+port,project='demo-ega8-marathon-'+randomUUID().slice(0,8);
const file='EGA/8/mix.html',subpath='/testing-hosting/',appId='EGE08-PVZ-MARATHON-SHARED-V3';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingResults',personalKey='egePendingTestResults';
const testId='EGE08-PVZ-MARATHON-SHARED-15';
const teacherCode='SYNTHETIC-MARATHON8-'+randomUUID().toUpperCase(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('function SH_randSeed'),raw.indexOf('function SH_currentSpec'));
assert.equal(createHash('sha256').update(bank).digest('hex'),'c2c8521fab058ec67357ca9efc751007880753f4f4cca4f7ae31081f6e39af91');
assert.match(bank,/SH_playerSpecs/);
assert.match(raw,/SH_realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const SH_FIREBASE_CONFIG=\{[^;]*\};/,'const SH_FIREBASE_CONFIG='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app')&&!fixture.includes('script.google.com'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/, "teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega8-marathon-'));
const standalone=join(temp,'solo-marathon.html');await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={action:'submitTest',eventId:'legacy-marathon-event',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Ученик Очередь',
  testId,testName:'ЕГЭ №8 · Итоговый марафон',testDate:'2026-03-08',topicId:'task-08',
  topicName:'Производная и первообразная',taskNumber:8,scorePercent:50,
  durationSeconds:5,
  score:1,maxScore:2,percent:50,correctCount:1,totalCount:2,schemaVersion:1,programId:'EGE_MATH'};
const oldPersonal={action:'submitTest',eventId:'legacy-personal-event',studentId:'fixture-personal',testId:'EGE08-PVZ-GEOMETRIC-B',testDate:'2026-03-08T11:00:05.000Z',topicId:'task-08',topicName:'Производная и первообразная',taskNumber:8,scorePercent:40,durationSeconds:5,schemaVersion:1};
const otherPersonal={...oldPersonal,testId:'EGE-99-OTHER-PAGE',eventId:'unrelated-personal-event'};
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
    await c.addInitScript(({port,legacy,key,old,personalKey,oldPersonal,otherPersonal})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([old]));
        localStorage.setItem(personalKey,JSON.stringify([oldPersonal,otherPersonal]));
      }
    },{port,legacy,key:queueKey,old,personalKey,oldPersonal,otherPersonal});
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
        assert.match(callback,/^[A-Za-z0-9_]+$/);
        if(u.searchParams.get('action')==='checkTestSubmission'){
          const eventId=u.searchParams.get('eventId');return js(callback+'('+JSON.stringify({ok:true,eventId,confirmed:accepted.has(eventId)})+');');
        }
        assert.equal(u.searchParams.get('action'),'validateStudent');
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,studentId:profiles[code].studentId||profiles[code].id,studentName:profiles[code].studentName||profiles[code].name})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.schemaVersion,1);
        if(p.testId===oldPersonal.testId){assert.deepEqual(p,oldPersonal);accepted.set(p.eventId,p);return r.fulfill({json:{ok:true,eventId:p.eventId}});}
        assert.equal(p.testId,testId);
        assert.equal(p.taskNumber,8);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-08');
        assert(Number(p.durationSeconds)>=1);assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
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
  const modalButton=(page,text)=>page.locator('#shModalActions').getByRole('button',{name:text,exact:true});
  async function learner(page,code){
    await page.locator('#btnStudent').click();await modalButton(page,'Ученик').click();
    await page.locator('#shStudentCode').fill(code);await modalButton(page,'Подключиться').click();
  }
  async function unlock(page,code=teacherCode){
    await page.locator('#btnStudent').click();await modalButton(page,'Учитель').click();
    await page.locator('#shTeacherCode').fill(code);await modalButton(page,'Продолжить').click();
  }
  async function openRoom(page,{restore=false,limit=1,alreadyUnlocked=false}={}){
    if(!alreadyUnlocked)await unlock(page);
    if(restore)await modalButton(page,'Восстановить прошлую').click();
    else{
      await modalButton(page,'Начать новую').click();
      await modalButton(page,limit===1?'1 ученик':'2 ученика').click();
    }
  }
  async function start(teacher){
    await teacher.locator('#shStartGame:enabled').click();
    return until(async()=>{const g=await game();return g?.status==='playing'?g:null},'game starts');
  }
  async function play(page,owner,{wrong=false}={}){
    const before=await game(),i=before.index||0,spec=before.deck[i];assert(spec);
    assert.equal(before.turnKey,owner);assert.equal(spec.ownerKey,owner);
    const task=await page.evaluate(spec=>SH_materialize(spec),spec);
    const right=task.opts.findIndex(o=>Math.abs(Number(o)-Number(task.ans))<1e-8);
    assert(right>=0,'the chosen generated problem includes the answer');
    const button=index=>page.locator('[data-sh-opt="'+index+'"]:enabled');
    if(wrong){
      await button((right+1)%task.opts.length).click();
      await page.locator('.sh-feedback.bad').getByText('этот же ученик исправляет',{exact:false}).waitFor();
      assert.equal((await game()).turnKey,owner);
    }
    await button(right).click();await page.locator('#shNext').click();
    await until(async()=>{const g=await game();return g.index===i+1||g.status==='finished'},'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId)&&accepted.has(oldPersonal.eventId),'both legacy payloads replay through their separate queues');
  assert.equal(accepted.has(otherPersonal.eventId),false);
  assert.deepEqual(posts.map(x=>x.p).sort((a,b)=>a.eventId.localeCompare(b.eventId)),
    [{...old,action:'submitTest',programId:'EGE_MATH'},oldPersonal].sort((a,b)=>a.eventId.localeCompare(b.eventId)));
  await oldBrowser.waitForFunction(({key,personalKey,other})=>localStorage.getItem(key)==='[]'&&
    JSON.stringify(JSON.parse(localStorage.getItem(personalKey)))===JSON.stringify([other]),{key:queueKey,personalKey,other:otherPersonal});
  await oldBrowser.context().close();

  await learner(a,'PUPILA');
  await a.locator('#shModalTitle').getByText('Ожидание учителя',{exact:true}).waitFor();
  assert.equal(await db(),null);
  await unlock(teacher,'WRONG-FIXTURE');
  await teacher.locator('#shModalStatus').getByText('Неверный код.',{exact:false}).waitFor();
  assert.equal(await db(),null);
  await teacher.locator('#shTeacherCode').fill(teacherCode);await modalButton(teacher,'Продолжить').click();
  await modalButton(teacher,'Начать новую').waitFor();
  assert.equal(await db(),null,'valid gate is side-effect-free until a room is chosen');
  await openRoom(teacher,{limit:2,alreadyUnlocked:true});
  await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return Object.values(g?.players||{}).filter(x=>x.verifiedStudentId).length===2},'two verified pupils');
  await teacher.locator('#shConn.ok').getByText('онлайн',{exact:true}).waitFor();
  const started=await start(teacher);
  const [ka,kb]=started.playerOrder,first=started.players[ka].studentCode==='PUPILA'?a:b,second=first===a?b:a;
  assert.equal((await db('/meta')).schemaVersion,3);
  assert.equal(started.deck.length,30);
  for(const key of [ka,kb]){
    const assigned=started.deck.filter(x=>x.ownerKey===key);assert.equal(assigned.length,15);
    assert.equal(new Set(assigned.map(x=>x.id)).size,15);
    for(const gen of ['gen1','gen2','gen3','genTangentC','genPhysics','genAntiderivative'])assert(assigned.some(x=>x.gen===gen));
  }
  assert(started.deck.every((x,i)=>x.ownerKey===started.playerOrder[i%2]));
  await second.locator('[data-sh-opt]:disabled').first().waitFor();
  await teacher.mouse.move(380,190,{steps:10});await first.locator('#shTeacherCursor').waitFor();
  await teacher.locator('[data-sh-tool="pencil"]').click();
  await teacher.locator('#shBoardColor').fill('#2563eb');
  const width=teacher.locator('#shBoardWidth');await width.focus();await width.press('End');
  const board=await teacher.locator('#shBoard').boundingBox();assert(board);
  const x=board.x+board.width*.36,y=board.y+Math.min(160,board.height*.28);
  assert(await teacher.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id==='shBoard',{x,y}));
  await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+110,y+38,{steps:10});await teacher.mouse.up();
  for(const p of [first,second]){
    const line=p.locator('#shBoard polyline').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#2563eb');assert.equal(await line.getAttribute('stroke-width'),'12');
  }
  await teacher.reload();await openRoom(teacher,{restore:true});
  assert.equal((await game()).sessionId,started.sessionId);
  await teacher.locator('#shBoard polyline').first().waitFor();
  await teacher.locator('#shClear').click();
  await first.locator('#shBoard polyline').first().waitFor({state:'detached'});
  await play(first,ka,{wrong:true});await play(second,kb);
  const progress=await game();
  assert.equal(progress.stats[ka].firstTryCorrect,0);assert.equal(progress.stats[kb].firstTryCorrect,1);
  refuseId=progress.eventIds[kb];
  await teacher.locator('#shFinishBtn').click();
  await teacher.locator('#screen-result.on').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact ack accepted and wrong ack queued');
  const pendingOwners=await Promise.all([teacher,second].map(page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey)));
  const pendingIndex=pendingOwners.findIndex(list=>list.some(row=>row.eventId===refuseId&&row.scorePercent===100&&!Object.hasOwn(row,'_playerKey')));
  assert(pendingIndex>=0,'the exact stable payload is stored in whoever claimed the send');
  refuseId='';
  const pendingOwner=[teacher,second][pendingIndex];
  await pendingOwner.reload();
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same event acknowledged on real reload');
  if(pendingOwner===teacher)await openRoom(teacher,{restore:true});
  const retryPayloads=posts.filter(row=>row.p.eventId===progress.eventIds[kb]).map(row=>row.p);
  assert(retryPayloads.length>=2);
  for(const attempt of retryPayloads)assert.deepEqual(attempt,retryPayloads[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds[kb]).scorePercent,100);

  await teacher.locator('#shNewBtn').click();await modalButton(teacher,'1 ученик').click();
  const replacement=await until(async()=>{const g=await game();return g?.status==='lobby'&&g.sessionId!==progress.sessionId?g:null},'new clean room');
  assert.deepEqual(Object.keys(replacement.players||{}),[]);
  assert.deepEqual(Object.keys(replacement.submissions||{}),[]);
  await first.locator('#shModalTitle').getByText('Началась новая игра',{exact:true}).waitFor().catch(async error=>{console.log({errors,replaced:replacement.sessionId,first:await first.evaluate(()=>({role:SH_role,sessionId:SH_game?.sessionId,attached:SH_attachedSessionId,dialog:document.querySelector('#shModalTitle').textContent,modalClass:document.querySelector('#shModal').className}))});throw error});
  await Promise.all([a.context().close(),b.context().close()]);

  const solo=await visit('solo');await learner(solo,'PUPILS');
  await until(async()=>Object.values((await game())?.players||{}).some(p=>p.verifiedStudentId==='fixture-s'),'solo pupil verified');
  const soloGame=await start(teacher),sk=soloGame.playerOrder[0];assert.equal(soloGame.deck.length,15);
  for(let i=0;i<15;i++)await play(solo,sk,{wrong:i===0});
  await until(async()=> (await game()).submissions?.[sk]?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats[sk].completed,15);
  assert.equal(accepted.get(soloGame.eventIds[sk]).scorePercent,93);
  assert.equal(accepted.size,5);
  await solo.context().close();
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILS']);

  const disk=await visit('disk',{disk:true});await disk.locator('#screen-home.on').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle standalone loads no core');
  await disk.context().setOffline(false);await unlock(disk);await modalButton(disk,'Восстановить прошлую').click();
  await disk.locator('#screen-result.on').waitFor();
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('EGE 8 Marathon Chromium PASS: 15 questions per pupil, correction, teacher pointer and board, same room restoration and clean replacement, solo 15, exact separate queues and score retries, standalone.');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
