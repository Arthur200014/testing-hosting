import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],port=19089,emulatorBase='http://127.0.0.1:'+port,subpath='/testing-hosting/',file='EGA/16/mix.html';
const project='demo-ega16mix-'+randomUUID().slice(0,8),teacherCode='EGE16-'+randomUUID().slice(0,8).toUpperCase();
const alpha={code:'MIX-A',studentId:'fixture-alpha',name:'Фикстура Альфа'},beta={code:'MIX-B',studentId:'fixture-beta',name:'Фикстура Бета'};
const appId='ege16-simpsons-table-model-all-prototypes-v7-worksheet-bank',testId='EGE-16-SIMPSONS-TABLE-MODEL-ALL-4';
const room='sharedInteractives/'+appId+'/currentSession', queue=appId+':pendingTestResults';
const raw=await readFile(file,'utf8'),bank=raw.slice(raw.indexOf('function taskDef('),raw.indexOf('function readRecentWorksheetSources('));
assert.equal(createHash('sha256').update(bank).digest('hex'),'f92904046a15ff543a7b82dd33c7b97023f36009dfbfb126f15a1a9020e5937e');
assert.equal(createHash('sha256').update(raw.split('<script type="module">')[0]).digest('hex'),'44b81ac9ab0eb5019dbcd861385562a0cba7851b7af0b4f82d478458e8805d8b');
assert(!/gstatic\.com\/firebasejs|script\.google\.com\/macros/.test(raw));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE='[^']+'/,'const TEACHER_CODE="'+teacherCode+'"');
assert(!fixture.includes('.firebasedatabase.app')&&fixture.includes('const TEACHER_CODE="'+teacherCode+'"'));
const historical={playerKey:'',payload:{action:'submitTest',eventId:'fixture-old-attempt',studentId:'fictional-earlier',studentName:'Старый тест',
  studentCode:'OLD-FIXTURE',testId,testDate:'2026-12-22',topicId:'task-16',topicName:'Экономические задачи: все 4 прототипа',
  taskNumber:16,scorePercent:75,correctCount:3,totalCount:4,roomCode:'currentSession',durationSeconds:34,schemaVersion:1,programId:'EGE_MATH'}};
const posts=[],auth=[],errors=[],unexpected=[],modules=new Set();let refused='';
const provider=createServer(async (req,res)=>{
  assert.equal(req.method,'POST');assert.match(req.headers['content-type'],/^text\/plain/i);
  let body='';for await(const chunk of req)body+=chunk;
  const p=JSON.parse(body);posts.push(p);
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,saved:true,eventId:p.eventId===refused?'wrong-receipt':p.eventId}));
});
await new Promise((ok,reject)=>provider.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+provider.address().port,temp=await mkdtemp(join(tmpdir(),'ega16-mixed-')),standalone=join(temp,'mix.html');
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
  browser=await chromium.launch({executablePath:process.env.EGE16_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(16000);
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
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(!u.searchParams.has('_'));
        assert.match(callback,/^egeStudentCallback_\d+_\w+$/);auth.push(code);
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
  const go=(p,id)=>p.locator('#'+id).click();
  async function teacher(p,{limit=2,restore=false,invalid=false}={}){
    await go(p,'lessonJoinBtn');await go(p,'roleTeacher');
    if(invalid){
      await p.locator('#teacherCodeInput').fill('WRONG-FIXTURE');
      await p.locator('#teacherForm button[type=submit]').click();
      await p.locator('#teacherLoginStatus').getByText('Неверный код учителя',{exact:true}).waitFor();
      assert.equal(await db(room+'/state'),null);
    }
    await p.locator('#teacherCodeInput').fill(teacherCode);
    await p.locator('#teacherForm button[type=submit]').click();
    if(restore)await go(p,'restoreTeacher');
    else{await go(p,'newTeacher');await p.locator('[data-limit="'+limit+'"]').click();}
    await p.locator('#sessionPanel.show').getByText('Учитель',{exact:true}).waitFor();
  }
  async function student(p,profile,{saved=false,wait=true}={}){
    await go(p,'lessonJoinBtn');await go(p,'roleStudent');
    if(saved){
      await p.locator('#lessonModal').getByText(profile.name,{exact:true}).waitFor();
      await go(p,'useSavedStudent');
    }else{
      await p.locator('#studentCodeInput').fill(profile.code);
      await p.locator('#studentForm button[type=submit]').click();
    }
    await p.locator('#sessionPanel.show').waitFor();
    if(wait)await p.locator('#sessionPanel').getByText(profile.name,{exact:true}).waitFor().catch(async e=>{
      console.error({profile,session:await p.locator('#sessionPanel').textContent(),screen:(await p.locator('#screen-start').textContent()).slice(0,250),auth,errors,unexpected,players:(await game())?.players});throw e;
    });
  }
  async function choose(p,label){
    await p.locator('#choicePickerGrid button').getByText(String(label),{exact:true}).click();
    await p.locator('#lessonModal').waitFor({state:'hidden'});
  }
  async function chooseCell(p,row,col,label){
    await p.locator(`#table .choice-cell[data-key="${row},${col}"]`).click();
    await choose(p,label);
  }
  function assertDeck(g,n){
    const families=['arithmetic','deposit','different','equal'];
    assert.equal(g.deck.length,4*n);
    const order=g.playerOrder;assert.equal(order.length,n);
    for(const pk of order){
      const tasks=g.deck.filter(entry=>entry.ownerKey===pk).map(x=>x.task);
      assert.deepEqual(tasks.map(t=>t.family).sort(),families);
    }
    if(n===2){
      assert.deepEqual(g.deck.map(t=>t.ownerKey),Array.from({length:4},()=>order).flat());
      for(const family of families){
        const sourceIds=g.deck.filter(x=>x.task.family===family).map(x=>x.task.sourceId);
        assert.equal(new Set(sourceIds).size,2,'not the same worksheet source in the pair');
      }
    }
  }
  async function solve(p,pk,{wrongTable=false,wrongEq=false,observer=null}={}){
    const g=await game(),i=g.index,task=g.deck[i].task;
    assert.equal(g.turnKey,pk);assert.equal(g.deck[i].ownerKey,pk);
    await p.locator('#task-text').getByText(task.text,{exact:true}).waitFor();
    if(wrongTable){
      const mismatch=task.bank.find(x=>x.val!==task.cells[0][0]);assert(mismatch);
      await chooseCell(p,0,0,mismatch.val);
      await p.locator('#table .instant-bad[data-key="0,0"]').waitFor();
      await until(async()=>(await game())?.deck?.[i]?.task?.stepErrors?.[1]===true,'table error recorded');
    }
    for(let row=0;row<task.cells.length;row++)for(let col=0;col<task.cells[row].length;col++){
      await chooseCell(p,row,col,task.cells[row][col]);
      await p.locator(`#table .instant-ok[data-key="${row},${col}"]`).waitFor();
    }
    if(observer){
      const finalCell=observer.locator('#table .instant-ok[data-key="0,0"]');
      await finalCell.waitFor();assert.equal(await finalCell.textContent(),task.cells[0][0]);
      assert.equal(await observer.locator('#btn-check').isDisabled(),true);
    }
    await p.locator('#btn-check:enabled').click();
    await p.locator('#step2.active').waitFor();
    if(wrongEq){
      await p.locator('#bank .choice-add-btn').click();await choose(p,'>');
      await p.locator('#btn-check:enabled').click();
      await until(async()=>(await game())?.deck?.[i]?.task?.stepErrors?.[2]===true,'expression error recorded');
      await go(p,'btn-clear');
      await p.locator('#eq-line .eq-empty-pick').waitFor();
    }
    for(const token of task.eq[0]){
      await p.locator('#bank .choice-add-btn').click();await choose(p,token);
    }
    await p.locator('#btn-check:enabled').click();
    await p.locator('#btn-next:enabled').waitFor();
    const recorded=await game();
    assert.equal(recorded.deck[i].task.resolved,true);
    assert.equal(recorded.stats[pk].firstTryCorrect,g.stats[pk].firstTryCorrect+(wrongTable&&wrongEq?0:1));
    await p.locator('#btn-next:enabled').click();
    await until(async()=>{const r=await game();return r.index>i||r.status==='finished'},'next task');
  }

  const disk=await visit({disk:true});
  await disk.locator('#lessonJoinBtn').waitFor();assert.equal(modules.size,0,'downloaded shell starts without network');
  await disk.context().close();
  const t=await visit({legacy:true}),a=await visit(),b=await visit();
  await until(()=>posts.length===1,'old nested record replayed');
  assert.deepEqual(posts[0],historical.payload);
  await student(a,alpha,{wait:false});
  assert.equal(await db(room+'/state'),null);
  await a.locator('#screen-start').getByText('ЖДЁМ УЧИТЕЛЯ',{exact:true}).waitFor();
  await teacher(t,{limit:2,invalid:true});
  await a.locator('#sessionPanel').getByText(alpha.name,{exact:true}).waitFor();
  assert.equal(await t.locator('#hostStartBtn').isDisabled(),true);
  await student(b,beta);
  await t.locator('#hostStartBtn:enabled').waitFor();
  assert.equal((await db(room+'/state')).schemaVersion,9);
  await go(t,'hostStartBtn');await until(async()=>(await game())?.status==='playing','pair game started');
  const pair=await game(),[ak,bk]=pair.playerOrder;
  assert.equal(pair.players[ak].studentId,alpha.studentId);assert.equal(pair.players[bk].studentId,beta.studentId);
  assertDeck(pair,2);
  await a.reload();await student(a,alpha,{saved:true});assert.equal((await game()).turnKey,ak);
  await a.locator('#btn-check:enabled').waitFor();
  await t.locator('#btn-check:disabled').waitFor();await t.locator('#game').waitFor();
  await b.locator('#btn-check:disabled').waitFor();
  assert.equal(await b.locator('#table .choice-cell').count(),0,'other learner cannot answer the turn');
  await t.locator('[data-board-tool="pencil"]').click();
  await t.mouse.move(900,280);await t.mouse.down();await t.mouse.move(980,320,{steps:10});await t.mouse.up();
  await until(async()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'line persisted on original path');
  await a.locator('#sharedBoard polyline').first().waitFor();
  await t.reload();await teacher(t,{restore:true});
  assert.equal((await game()).sessionId,pair.sessionId);assert.equal((await game()).turnKey,ak);
  await t.locator('#sharedBoard polyline').first().waitFor();
  await t.mouse.move(850,260,{steps:10});await a.locator('#teacherCursor.show').waitFor();
  await go(t,'boardClear');await a.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await solve(a,ak,{wrongTable:true,observer:t});
  await b.locator('#btn-skip:enabled').click();await b.locator('#btn-next:enabled').click();
  await until(async()=>(await game())?.turnKey===ak,'turn alternates after skip');
  refused=pair.eventIds[bk];await go(t,'teacherFinishInline');
  await until(async()=>(await game())?.submissions?.[ak]?.status==='saved'&&(await game())?.submissions?.[bk]?.status==='queued','wrong receipt was not accepted');
  const earlyA=posts.find(p=>p.eventId===pair.eventIds[ak]),earlyB=posts.find(p=>p.eventId===pair.eventIds[bk]);
  assert.equal(earlyA?.scorePercent,100);assert.equal(earlyB?.scorePercent,0);
  assert.equal(earlyA?.totalCount,1);assert.equal(earlyB?.totalCount,1);
  assert.equal(earlyA?.testId,testId);assert.equal(earlyA?.programId,'EGE_MATH');assert.equal(earlyA?.taskNumber,16);
  assert.equal(earlyA?.studentMode,2);assert.equal(earlyA?.roomCode,'currentSession');
  assert.equal(posts.filter(p=>p.eventId===refused).length,1);refused='';
  const owners=[];
  for(const p of [t,a,b]){
    if(await p.evaluate(({key,eventId})=>JSON.parse(localStorage.getItem(key)||'[]').some(x=>x.payload?.eventId===eventId),{key:queue,eventId:earlyB.eventId}))owners.push(p);
  }
  assert.equal(owners.length,1,'one browser owns the unchanged pending event');
  const owner=owners[0];
  // Restart the actual owning browser tab. The same durable event is replayed
  // on startup and its receipt must survive the independent Firebase sign-in.
  await owner.reload();
  if(owner===t)await teacher(owner,{restore:true});
  else await student(owner,owner===a?alpha:beta,{saved:true});
  await until(()=>posts.filter(p=>p.eventId===earlyB.eventId).length===2,'same event retried once');
  assert.deepEqual(posts.filter(p=>p.eventId===earlyB.eventId),[earlyB,earlyB]);
  await until(async()=>(await game())?.submissions?.[bk]?.status==='saved','matching receipt observed').catch(async e=>{
    console.error({submissions:(await game())?.submissions,queue:await owner.evaluate(key=>localStorage.getItem(key),queue),errors,unexpected});
    throw e;
  });
  for(const p of [a,b])await p.locator('#screen-end .result-card em').getByText('✓ результат сохранён',{exact:true}).nth(1).waitFor();
  await go(t,'newAfterFinish');await t.locator('[data-limit="1"]').click();
  await a.locator('#joinNextSessionBtn').waitFor();await b.locator('#joinNextSessionBtn').waitFor();
  assert.equal(Object.keys((await game()).players||{}).length,0,'finished pupils do not enter new lesson silently');
  await a.context().close();await b.context().close();await t.context().close();

  const soloT=await visit(),soloP=await visit();await teacher(soloT,{limit:1});await student(soloP,alpha);
  await go(soloT,'hostStartBtn');await until(async()=>(await game())?.status==='playing','single pupil game started');
  const single=await game(),pk=single.playerOrder[0];assert.notEqual(single.sessionId,pair.sessionId);assertDeck(single,1);
  for(let i=0;i<4;i++)await solve(soloP,pk,{wrongTable:i===0,wrongEq:i===0});
  await until(async()=>(await game())?.submissions?.[pk]?.status==='saved','all four tasks saved');
  const full=posts.filter(p=>p.eventId===single.eventIds[pk]);
  assert.equal(full.length,1);assert.equal(full[0].scorePercent,75);assert.equal(full[0].totalCount,4);
  assert.equal(full[0].correctCount,3);assert.equal(full[0].studentMode,1);
  assert.deepEqual(auth.sort(),[alpha.code,alpha.code,beta.code].sort());
  assert(modules.has('host:shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 16 mixed worksheet: all four prototypes, two pupils with distinct worksheet sources, exact resume, shared drawing/cursor, early and full scores, legacy nested queue and exact receipt retry');
}finally{
  await browser?.close();emulator.kill('SIGTERM');
  await new Promise(resolve=>provider.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
