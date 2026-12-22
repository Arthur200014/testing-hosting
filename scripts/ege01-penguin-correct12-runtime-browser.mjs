import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const gameVersion=Number(process.argv[3]??12);
assert([12,35,67,89].includes(gameVersion));
const manual=gameVersion===89,court=gameVersion===67||manual;
const deps=process.argv[2],port={12:19094,35:19095,67:19096,89:19097}[gameVersion],emulatorBase='http://127.0.0.1:'+port,subpath='/testing-hosting/',file='EGA/1/correct'+gameVersion+'.html';
const project='demo-ega01penguin-'+randomUUID().slice(0,8),teacherCode='EGE01-'+randomUUID().slice(0,8).toUpperCase();
const alpha={code:'PENGUIN-A',studentId:'fixture-alpha',name:'Фикстура Альфа'},beta={code:'PENGUIN-B',studentId:'fixture-beta',name:'Фикстура Бета'};
const {appId,testId,topicName,headerHash,otherAppId,bankHash='9f098f9c4468b791820c02b5e41da901db6a0497009b6427606cac482df2a352',schema=3}={
  12:{appId:'ege01-penguin-bridge-basic-planimetry-v3',testId:'EGE-01-PENGUIN-BRIDGE-BASIC-FACTS',
    topicName:'Планиметрия: базовые факты',headerHash:'1739ee32c825070a1499466b4d49e87e9d255edb7848b07e843bf793fba7dfd1',otherAppId:'ege01-penguin-bridge-basic-planimetry-game-35-v1'},
  35:{appId:'ege01-penguin-bridge-basic-planimetry-game-35-v1',testId:'EGE-01-PENGUIN-BRIDGE-BASIC-FACTS-GAME-35',
    topicName:'Планиметрия: базовые факты (игра 3–5)',headerHash:'9bb3c8cf3d94d8b81bf1397c4d57db0be194797d806c50ebd27f2a56ecb3dab8',otherAppId:'ege01-penguin-bridge-basic-planimetry-v3'},
  67:{appId:'ege01-julien-basefacts-6-7-v1',testId:'EGE-01-MADAGASCAR-JULIEN-BASEFACTS-6-7',schema:2,
    topicName:'Планиметрия: базовые факты 6–7',headerHash:'bef8d83a81f22fb496b852a78ab81eb178772559906994f24c51e80279d926f7',bankHash:'8dc4d5deec67fe18aaf2f6734a818cfc0f2a4dea0058266f07846466d33946a8',otherAppId:'ege01-penguin-bridge-basic-planimetry-game-35-v1'},
  89:{appId:'ege-task01-ch08-09-julien-game2-v2',testId:'EGE-01-MADAGASCAR-JULIEN-THEORY-GAME-2-CH08-09',schema:2,
    topicName:'Планиметрия: вписанный четырёхугольник, теоремы синусов и косинусов',
    headerHash:'92fa1a471492ecb43a5fd4752f1ea356193c3dbd33aa95ae26af46291b5cd2ca',bankHash:'48071e0ff85e7f4153411c81203fc415d54ca4d0858e2adddc1387517c4a42f0',
    otherAppId:'ege01-julien-basefacts-6-7-v1'}
}[gameVersion];
const room='sharedInteractives/'+appId+'/currentSession', queue=appId+':pendingTestResults';
const raw=await readFile(file,'utf8'),bank=raw.slice(raw.indexOf(manual?'const FACT_PAIRS=[':'  const facts=['),raw.indexOf(manual?'function uuid(':'  function uuid('));
assert.equal(createHash('sha256').update(bank).digest('hex'),bankHash);
assert.equal(createHash('sha256').update(raw.split('<script type="module">')[0]).digest('hex'),headerHash);
const source=bank.slice(bank.indexOf('=[')+1,bank.indexOf(manual?'];':'].map(')+1);
const authored=runInNewContext(source,Object.create(null),{timeout:1000});
const facts=manual?Array.from(authored.flat()):Array.from(authored,([id,chapter,truth,text,formula])=>({id,chapter,truth,text,formula}));
const fact=entry=>manual?facts.find(q=>q.id===entry):facts[entry];
assert.equal(facts.length,20);
assert(!/gstatic\.com\/firebasejs|script\.google\.com\/macros/.test(raw));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE='[^']+'/,'const TEACHER_CODE="'+teacherCode+'"');
assert(!fixture.includes('.firebasedatabase.app')&&fixture.includes('const TEACHER_CODE="'+teacherCode+'"'));
const queueField=manual?'playerKey':'key';
const historical={[queueField]:'',payload:{action:'submitTest',eventId:'fixture-old-attempt',studentId:'fictional-earlier',studentName:'Старый тест',
  studentCode:'OLD-FIXTURE',testId,testDate:'2026-12-22',topicId:'task-01',topicName,
  taskNumber:1,scorePercent:80,answeredCount:10,durationSeconds:34,schemaVersion:schema,programId:'EGE_MATH'}};
const posts=[],auth=[],errors=[],unexpected=[],modules=new Set();let refused='';
const provider=createServer(async (req,res)=>{
  assert.equal(req.method,'POST');assert.match(req.headers['content-type'],/^text\/plain/i);
  let body='';for await(const chunk of req)body+=chunk;
  const p=JSON.parse(body);posts.push(p);
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,saved:true,eventId:p.eventId===refused?'wrong-receipt':p.eventId}));
});
await new Promise((ok,reject)=>provider.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+provider.address().port,temp=await mkdtemp(join(tmpdir(),'ega01-penguin-')),standalone=join(temp,'correct'+gameVersion+'.html');
await writeFile(standalone,fixture);
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/student'");
assert(api.includes(origin+'/student'));
async function db(path=''){
  const output=await fetch(emulatorBase+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(output.status,200);return output.json();
}
const game=()=>db(room+'/state/game');
async function until(fn,label){
  for(let i=0;i<100;i++){if(await fn())return;await sleep(100)}
  throw new Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'emulator');
  browser=await chromium.launch({executablePath:process.env.EGE01_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(15000);
    await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port}},port);
    if(legacy)await c.addInitScript(({queue,historical})=>{
      if(!localStorage.getItem('fixture-seeded')){localStorage.setItem(queue,JSON.stringify([historical]));localStorage.setItem('fixture-seeded','yes')}
    },{queue,historical});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===emulatorBase)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        modules.add((disk?'disk:':'host:')+name);
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/student'){
        if(req.method()==='POST')return r.continue();
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(u.searchParams.get('_'),/^\d+$/);
        assert.match(callback,/^egeValidate_\d+_\w+$/);auth.push(code);
        const profile=[alpha,beta].find(p=>p.code===code);
        const res=profile?{ok:true,studentId:profile.studentId,studentName:profile.name}:{ok:false,error:'Тестовый отказ'};
        return js(callback+'('+JSON.stringify(res)+');');
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(req.method()+' '+u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+encodeURI(file));
    return page;
  }
  const ids=manual?{
    lessonLaunch:'lessonJoinBtn',asTeacher:'teacherRoleBtn',teacherCode:'teacherCodeInput',teacherForm:'teacherLoginForm',
    teacherStatus:'teacherLoginStatus',restoreLesson:'continueBtn',newLesson:'newBtn',lessonPanel:'sessionPanel',
    asStudent:'studentRoleBtn',useSaved:'savedStudentBtn',studentCode:'studentCodeInput',studentForm:'studentLoginForm',
    studentStatus:'studentLoginStatus',startSharedBtn:'hostStartBtn',boardLayer:'sharedBoard',clearBoard:'boardClear',
    earlyFinishBtn:'finishEarlyBtn'
  }:{};
  const sel=id=>'#'+(ids[id]||id),go=(p,id)=>p.locator(sel(id)).click();
  const identityLabel=p=>p.locator(sel('lessonPanel')+'.show '+(manual?'b':'#participantLabel'));
  const verifiedLabel=p=>p.locator(sel('lessonPanel')+' '+(manual?'small':'#verificationText')).getByText(/✓ подтверждён/);
  const start=p=>p.locator(sel('startSharedBtn'));
  const line=p=>p.locator(sel('boardLayer')+' polyline').first();
  const saved=p=>p.locator(manual?'.result-card em':'.final-player .save-pill').getByText(/✓ результат сохранён/i);
  async function teacher(p,{limit=2,restore=false,invalid=false}={}){
    await go(p,'lessonLaunch');await go(p,'asTeacher');
    if(invalid){
      await p.locator(sel('teacherCode')).fill('WRONG-FIXTURE');
      await p.locator(sel('teacherForm')+' button').click();
      await p.locator(sel('teacherStatus')).getByText('Неверный код учителя',{exact:true}).waitFor();
      assert.equal(await db(room+'/state'),null);
    }
    await p.locator(sel('teacherCode')).fill(teacherCode);await p.locator(sel('teacherForm')+' button').click();
    if(restore)await go(p,'restoreLesson');
    else{await go(p,'newLesson');await p.locator('[data-limit="'+limit+'"]').click();}
    await identityLabel(p).getByText('Учитель',{exact:true}).waitFor();
  }
  async function student(p,profile,{saved=false,wait=true,invalid=false}={}){
    await go(p,'lessonLaunch');await go(p,'asStudent');
    if(saved){
      await p.locator('#lessonModal').getByText(profile.name,{exact:true}).waitFor();
      await go(p,'useSaved');
    }else{
      if(invalid){
        await p.locator(sel('studentCode')).fill(teacherCode);await p.locator(sel('studentForm')+' button').click();
        await p.locator(sel('studentStatus')).getByText('Код учителя нельзя использовать для входа ученика',{exact:true}).waitFor();
        assert.equal(await db(room+'/state'),null);
      }
      if(manual&&invalid){
        const unknown='UNKNOWN-FIXTURE';
        await p.locator(sel('studentCode')).fill(unknown);await p.locator(sel('studentForm')+' button').click();
        await p.locator(sel('studentStatus')).getByText('Тестовый отказ',{exact:true}).waitFor();
        assert.equal(await db(room),null,'unverified code neither occupies a seat nor creates a room');
        assert.equal(await p.evaluate(key=>localStorage.getItem(key),appId+':student'),null);
      }
      await p.locator(sel('studentCode')).fill(profile.code);await p.locator(sel('studentForm')+' button').click();
    }
    if(wait){
      await identityLabel(p).getByText(profile.name,{exact:true}).waitFor().catch(async e=>{
        console.error({profile,session:await p.locator(sel('lessonPanel')).textContent(),auth,errors,unexpected,players:(await game())?.players});throw e;
      });
      await verifiedLabel(p).waitFor();
    }
  }
  function assertDeck(g,n){
    assert.equal(g.deck.length,10*n);
    assert.equal(new Set(g.deck).size,10*n);
    const ids=g.deck.map(i=>manual?fact(i).pair:fact(i).id);assert.equal(new Set(ids).size,10);
    if(n===2)for(const id of new Set(ids))assert.equal(ids.filter(i=>i===id).length,2);
  }
  async function swipe(p,law){
    const card=p.locator(manual?'#claim:not(.locked)':'#claim.turn');await card.scrollIntoViewIfNeeded();
    const box=await card.boundingBox();assert(box);
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await p.mouse.move(x,y);await p.mouse.down();
    await p.mouse.move(x+(law?150:-150),y,{steps:10});await p.mouse.up();
  }
  async function solve(p,pk,{wrong=false,spectator=null,swipeCorrect=false}={}){
    const g=await game(),i=g.index,q=fact(g.deck[i]);
    assert.equal(g.turnKey,pk);assert(q);
    const wrongText=court?'Вердикт пока неверный':'Ответ пока неверный';
    const wrongIndicator=p=>manual?p.locator('.retry-note'):p.locator('#feedback').getByText(wrongText,{exact:true});
    await p.locator(court?'#claim':'.statement').getByText(q.text,{exact:true}).waitFor();
    if(court){
      const shape=p.locator('.diagram svg[role="img"]');
      await shape.waitFor();assert(await shape.locator('path,circle,polygon').count()>0);
    }else{
      await p.waitForFunction(()=>Array.from(document.querySelectorAll('.diagram img')).some(img=>img.complete&&img.naturalWidth===780));
    }
    if(wrong){
      if(court)await swipe(p,!q.truth);
      else await p.locator('.answer[data-value="'+(!q.truth)+'"]:enabled').click();
      await wrongIndicator(p).waitFor();
      if(spectator)await wrongIndicator(spectator).waitFor();
      assert.equal((await game()).turnKey,pk);
      if(!manual){await go(p,'retryBtn');await p.locator('#retryBtn').waitFor({state:'detached'});}
    }
    if(court&&swipeCorrect)await swipe(p,q.truth);
    else await p.locator('.answer[data-value="'+q.truth+'"]:enabled').click();
    await p.locator('#feedback .formula').getByText(q.formula,{exact:true}).waitFor();
    if(manual){
      assert.equal((await game()).index,i,'teacher and learner see the explanation until the active learner advances');
      await go(p,'nextBtn');
    }
    await until(async()=>{const r=await game();return r.index>i||r.status==='finished'},'next task');
    assert.equal((await game()).stats[pk].firstTryCorrect,g.stats[pk].firstTryCorrect+(wrong?0:1));
  }

  const disk=await visit({disk:true});
  await disk.locator(sel('lessonLaunch')).waitFor();assert.equal(modules.size,0,'downloaded shell starts without network');
  if(gameVersion===35){assert.match(await disk.title(),/игра 3–5/);await disk.locator('#app').getByText('Базовые факты · игра 3–5',{exact:true}).waitFor();}
  if(gameVersion===67){assert.match(await disk.title(),/Суд Джулиана/);await disk.locator('#app').getByText('Базовые факты 6–7',{exact:true}).waitFor();}
  if(manual){assert.match(await disk.title(),/Джулиан/);await disk.locator('#app').getByText('Игра 2 · главы VIII–IX',{exact:true}).waitFor();}
  await disk.context().close();
  const t=await visit({legacy:true}),a=await visit(),b=await visit();
  await until(()=>posts.length===1,'old nested record replayed');
  assert.deepEqual(posts[0],historical.payload);
  await student(a,alpha,{wait:false,invalid:true});
  if(manual)await a.getByRole('heading',{name:'Ждём учителя',exact:true}).waitFor();
  else await a.locator('#lessonModal').getByText('Учитель ещё не открыл занятие',{exact:true}).waitFor();
  assert.equal(await db(room+'/state'),null);assert.deepEqual(auth,manual?['UNKNOWN-FIXTURE',alpha.code]:[]);
  await teacher(t,{limit:2,invalid:true});
  await identityLabel(a).getByText(alpha.name,{exact:true}).waitFor();
  await verifiedLabel(a).waitFor();
  assert.equal(await start(t).isDisabled(),true);
  await student(b,beta);
  await t.locator(sel('startSharedBtn')+':enabled').waitFor();
  assert.equal((await db(room+'/state')).schemaVersion,schema);
  await go(t,'startSharedBtn');await until(async()=>(await game())?.status==='playing','pair game started');
  const pair=await game(),[ak,bk]=pair.playerOrder;
  assert.equal(pair.players[ak].verifiedStudentId,alpha.studentId);assert.equal(pair.players[bk].verifiedStudentId,beta.studentId);
  assertDeck(pair,2);
  await b.locator('.answer:disabled').first().waitFor();
  assert.equal(await b.locator('.answer:enabled').count(),0,'other learner cannot answer the turn');
  await t.locator(manual?'[data-board-tool="pencil"]':'[data-tool="pencil"]').click();
  await t.mouse.move(900,280);await t.mouse.down();await t.mouse.move(980,320,{steps:10});await t.mouse.up();
  await until(async()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'line persisted on original path');
  await line(a).waitFor();
  await t.reload();await teacher(t,{restore:true});
  assert.equal((await game()).sessionId,pair.sessionId);assert.equal((await game()).turnKey,ak);
  await line(t).waitFor();
  await t.mouse.move(850,260,{steps:10});await a.locator('#teacherCursor.show').waitFor();
  await go(t,'clearBoard');await line(a).waitFor({state:'detached'});
  await solve(a,ak,{wrong:true,spectator:t});
  await a.reload();await student(a,alpha,{saved:true});assert.equal((await game()).turnKey,bk);
  await until(()=>posts.some(p=>p.eventId===pair.eventIds[ak]&&p.answeredCount===1),'native tab-exit progress');
  const partial=posts.find(p=>p.eventId===pair.eventIds[ak]&&p.answeredCount===1);
  assert.equal(partial.scorePercent,0);if(manual)assert.equal(partial.partial,true);
  assert.notEqual((await game()).submissions?.[ak]?.status,'saved','partial receipt never closes unfinished game');
  await solve(b,bk,{swipeCorrect:true});
  await until(async()=>(await game())?.turnKey===ak,'turn alternates after correct choice');
  if(manual){
    // The existing movable drawing palette can cover the bottom-row action.
    const handle=await t.locator('#boardDragHandle').boundingBox();assert(handle);
    await t.mouse.move(handle.x+18,handle.y+handle.height/2);await t.mouse.down();
    await t.mouse.move(handle.x+18,handle.y+handle.height/2-180,{steps:10});await t.mouse.up();
  }else await t.locator('#panelToggle').click();
  refused=pair.eventIds[bk];await go(t,'earlyFinishBtn');
  await until(async()=>(await game())?.submissions?.[ak]?.status==='saved'&&(await game())?.submissions?.[bk]?.status==='queued','wrong receipt was not accepted');
  const finishedAt=new Date((await game()).finishedAt).toISOString();
  const earlyA=posts.find(p=>p.eventId===pair.eventIds[ak]&&p.finishedAt===finishedAt),earlyB=posts.find(p=>p.eventId===pair.eventIds[bk]&&p.finishedAt===finishedAt);
  assert.equal(earlyA?.scorePercent,0);assert.equal(earlyB?.scorePercent,100);assert.equal(earlyB?.maxScore,1);
  assert.equal(earlyA?.studentId,alpha.studentId);assert.equal(earlyB?.studentId,beta.studentId);
  assert.equal(earlyA?.testId,testId);assert.equal(earlyA?.topicName,topicName);assert.equal(earlyA?.programId,'EGE_MATH');assert.equal(earlyA?.taskNumber,1);
  assert.equal(earlyA?.schemaVersion,schema);assert.equal(earlyA?.action,'submitTest');assert.equal(earlyB?.studentMode,'2_students');
  assert.equal(posts.filter(p=>p.eventId===refused).length,1);refused='';
  const owners=[];
  for(const p of [t,a,b]){
    if(await p.evaluate(({key,eventId,playerKey,field})=>JSON.parse(localStorage.getItem(key)||'[]').some(x=>x[field]===playerKey&&x.payload?.eventId===eventId),{key:queue,eventId:earlyB.eventId,playerKey:bk,field:queueField}))owners.push(p);
  }
  assert.equal(owners.length,1,'legacy nested queue retains one result owner');
  const owner=owners[0];await owner.reload();
  if(owner===t)await teacher(owner,{restore:true});
  else await student(owner,owner===a?alpha:beta,{saved:true});
  await until(()=>posts.filter(p=>p.eventId===earlyB.eventId).length===2,'same event retried once');
  assert.deepEqual(posts.filter(p=>p.eventId===earlyB.eventId),[earlyB,earlyB]);
  await until(async()=>(await game())?.submissions?.[bk]?.status==='saved','matching receipt observed');
  for(const p of [a,b])await saved(p).nth(1).waitFor();
  await a.context().close();await b.context().close();await t.context().close();

  const soloT=await visit(),soloP=await visit();await teacher(soloT,{limit:1});await student(soloP,alpha);
  await go(soloT,'startSharedBtn');await until(async()=>(await game())?.status==='playing','single pupil game started');
  const single=await game(),pk=single.playerOrder[0];assert.notEqual(single.sessionId,pair.sessionId);assertDeck(single,1);
  for(let i=0;i<10;i++)await solve(soloP,pk,{wrong:i===0});
  await until(async()=>(await game())?.submissions?.[pk]?.status==='saved','all ten tasks saved');
  const full=posts.filter(p=>p.eventId===single.eventIds[pk]);
  assert.equal(full.length,1);assert.equal(full[0].scorePercent,90);
  assert.equal(full[0].maxScore,10);assert.equal(full[0].score,9);assert.equal(full[0].studentMode,'1_student');
  assert.deepEqual(auth.sort(),[alpha.code,alpha.code,beta.code,...(manual?['UNKNOWN-FIXTURE']:[])].sort());
  assert(modules.has('host:shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal(await db('sharedInteractives/'+otherAppId),null,'sibling game room remains independent');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 1 basic facts game '+gameVersion+': intact illustrated bank, two pupils and alternating turns, correction and all ten solo cards, restored board/cursor, partial-on-close, original nested queue and matching receipt retry');
}finally{
  await browser?.close();emulator.kill('SIGTERM');
  await new Promise(resolve=>provider.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
