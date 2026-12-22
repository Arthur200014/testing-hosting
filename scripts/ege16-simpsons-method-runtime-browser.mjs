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
const deps=process.argv[2],port=19091,emulatorBase='http://127.0.0.1:'+port,subpath='/testing-hosting/',file='EGA/16/способрешения.html';
const project='demo-ega16method-'+randomUUID().slice(0,8),teacherCode='EGE16-'+randomUUID().slice(0,8).toUpperCase();
const alpha={code:'METHOD-A',studentId:'fixture-alpha',name:'Фикстура Альфа'},beta={code:'METHOD-B',studentId:'fixture-beta',name:'Фикстура Бета'};
const appId='ege16-simpsons-method-choice-v5-guide-algorithms',testId='EGE-16-SIMPSONS-METHOD-CHOICE-V5';
const room='sharedInteractives/'+appId+'/currentSession', queue=appId+':pendingTestResults';
const raw=await readFile(file,'utf8'),bank=raw.slice(raw.indexOf('function card('),raw.indexOf('function newGameState('));
assert.equal(createHash('sha256').update(bank).digest('hex'),'22e1134cd8a6d305048448c8892c0d4c4cc2ec7098c3f26d0f52694f9a1fc75f');
assert.equal(createHash('sha256').update(raw.split('<script type="module">')[0]).digest('hex'),'ad454c703a33f29e38536f074bb290687b5c5184fa3db5167e760ab9f463eb5c');
assert(!/gstatic\.com\/firebasejs|script\.google\.com\/macros/.test(raw));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE='[^']+'/,'const TEACHER_CODE="'+teacherCode+'"');
assert(!fixture.includes('.firebasedatabase.app')&&fixture.includes('const TEACHER_CODE="'+teacherCode+'"'));
const historical={playerKey:'',payload:{action:'submitTest',eventId:'fixture-old-attempt',studentId:'fictional-earlier',
  studentCode:'OLD-FIXTURE',testId,testDate:'2026-12-22',topicId:'task-16',topicName:'Экономические задачи: выбор способа решения',
  taskNumber:16,scorePercent:80,durationSeconds:34,schemaVersion:1,programId:'EGE_MATH'}};
const posts=[],auth=[],errors=[],unexpected=[],modules=new Set();let refused='';
const provider=createServer(async (req,res)=>{
  assert.equal(req.method,'POST');assert.match(req.headers['content-type'],/^text\/plain/i);
  let body='';for await(const chunk of req)body+=chunk;
  const p=JSON.parse(body);posts.push(p);
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,saved:true,eventId:p.eventId===refused?'wrong-receipt':p.eventId}));
});
await new Promise((ok,reject)=>provider.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+provider.address().port,temp=await mkdtemp(join(tmpdir(),'ega16-method-')),standalone=join(temp,'method.html');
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
    await go(p,'publicEnterBtn');await go(p,'teacherRoleBtn');
    if(invalid){
      await p.locator('#teacherCodeInput').fill('WRONG-FIXTURE');
      await p.locator('#teacherLoginForm button').click();
      await p.locator('#teacherLoginStatus').getByText('Неверный код учителя',{exact:true}).waitFor();
      assert.equal(await db(room+'/state'),null);
    }
    await p.locator('#teacherCodeInput').fill(teacherCode);await p.locator('#teacherLoginForm button').click();
    if(restore)await go(p,'resumeBtn');
    else{await go(p,'newBtn');await go(p,'mode'+limit);}
    await p.locator('#sessionPanel.show').getByText('Учитель',{exact:true}).waitFor();
  }
  async function student(p,profile,{saved=false,wait=true}={}){
    await go(p,'publicEnterBtn');await go(p,'studentRoleBtn');
    if(saved){
      await p.locator('#lessonModal').getByText(profile.name,{exact:true}).waitFor();
      await go(p,'useSavedStudent');
    }else{
      await p.locator('#studentCodeInput').fill(profile.code);
      await p.locator('#studentLoginForm button').click();
    }
    await p.locator('#sessionPanel.show').waitFor();
    if(wait)await p.locator('#sessionPanel').getByText(profile.name,{exact:true}).waitFor().catch(async e=>{
      console.error({profile,session:await p.locator('#sessionPanel').textContent(),auth,errors,unexpected,players:(await game())?.players});throw e;
    });
  }
  function assertDeck(g,n){
    assert.equal(g.entries.length,10*n);
    const order=g.playerOrder;assert.equal(order.length,n);
    for(const pk of order){
      const tasks=g.entries.filter(entry=>entry.ownerKey===pk).map(x=>x.task);
      assert.equal(new Set(tasks.map(t=>t.text)).size,10);
      assert.deepEqual(tasks.map(t=>t.proto).sort(),[1,1,1,2,2,2,3,3,4,4]);
      for(const q of tasks){assert.equal(q.options.length,4);assert(q.options.every(o=>o.formula&&o.steps.length>0));}
    }
    if(n===2)assert.deepEqual(g.entries.map(t=>t.ownerKey),Array.from({length:10},()=>order).flat());
  }
  async function solve(p,pk,{wrong=false,spectator=null}={}){
    const g=await game(),i=g.index,task=g.entries[i].task;
    assert.equal(g.turnKey,pk);assert.equal(g.entries[i].ownerKey,pk);
    await p.locator('.task-text').getByText(task.text,{exact:true}).waitFor();
    const right=Number(task.correctIndex);
    if(wrong){
      const miss=(right+1)%4;
      await p.locator('[data-choice="'+miss+'"]:enabled').click();
      await p.locator('[data-choice="'+miss+'"].used-wrong:disabled').waitFor();
      if(spectator)await spectator.locator('[data-choice="'+miss+'"].used-wrong:disabled').waitFor();
      assert.equal((await game()).turnKey,pk);
    }
    await p.locator('[data-choice="'+right+'"]:enabled').click();
    await p.locator('#blastOverlay.show').getByText('✅ СПОСОБ ВЫБРАН ВЕРНО',{exact:true}).waitFor();
    await p.locator('#blastNextBtn:enabled').click();
    await until(async()=>{const r=await game();return r.index>i||r.status==='finished'},'next task');
    assert.equal((await game()).stats[pk].firstTryCorrect,g.stats[pk].firstTryCorrect+(wrong?0:1));
  }

  const disk=await visit({disk:true});
  await disk.locator('#publicEnterBtn').waitFor();assert.equal(modules.size,0,'downloaded shell starts without network');
  await disk.context().close();
  const t=await visit({legacy:true}),a=await visit(),b=await visit();
  await until(()=>posts.length===1,'old nested record replayed');
  assert.deepEqual(posts[0],historical.payload);
  await student(a,alpha,{wait:false});
  assert.equal(await db(room+'/state'),null);
  await a.locator('#app .lobby-card h1').getByText(/ЖДЁМ/).waitFor();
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
  assert.equal(await b.locator('[data-choice]:enabled').count(),0,'other learner cannot answer the turn');
  await t.locator('[data-board-tool="pencil"]').click();
  await t.mouse.move(900,280);await t.mouse.down();await t.mouse.move(980,320,{steps:10});await t.mouse.up();
  await until(async()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'line persisted on original path');
  await a.locator('#sharedBoard polyline').first().waitFor();
  await t.reload();await teacher(t,{restore:true});
  assert.equal((await game()).sessionId,pair.sessionId);assert.equal((await game()).turnKey,ak);
  await t.locator('#sharedBoard polyline').first().waitFor();
  await t.mouse.move(850,260,{steps:10});await a.locator('#teacherCursor.show').waitFor();
  await go(t,'boardClear');await a.locator('#sharedBoard polyline').first().waitFor({state:'detached'});
  await solve(a,ak,{wrong:true,spectator:t});
  await a.reload();await student(a,alpha,{saved:true});assert.equal((await game()).turnKey,bk);
  await until(()=>posts.some(p=>p.eventId===pair.eventIds[ak]&&p.partial===true),'native tab-exit partial submission');
  const partial=posts.find(p=>p.eventId===pair.eventIds[ak]&&p.partial===true);
  assert.equal(partial.scorePercent,0);
  assert.notEqual((await game()).submissions?.[ak]?.status,'saved','partial receipt never closes unfinished game');
  await solve(b,bk);
  await until(async()=>(await game())?.turnKey===ak,'turn alternates after correct choice');
  refused=pair.eventIds[bk];await go(t,'finishEarlyBtn');
  await until(async()=>(await game())?.submissions?.[ak]?.status==='saved'&&(await game())?.submissions?.[bk]?.status==='queued','wrong receipt was not accepted');
  const earlyA=posts.find(p=>p.eventId===pair.eventIds[ak]&&!p.partial),earlyB=posts.find(p=>p.eventId===pair.eventIds[bk]&&!p.partial);
  assert.equal(earlyA?.scorePercent,0);assert.equal(earlyB?.scorePercent,100);
  assert.equal(earlyA?.studentId,alpha.studentId);assert.equal(earlyB?.studentId,beta.studentId);
  assert.equal(earlyA?.testId,testId);assert.equal(earlyA?.programId,'EGE_MATH');assert.equal(earlyA?.taskNumber,16);
  assert.equal(earlyA?.schemaVersion,1);assert.equal(earlyA?.action,'submitTest');
  assert.match(earlyA?.testDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(posts.filter(p=>p.eventId===refused).length,1);refused='';
  await b.locator('[data-retry-save="'+bk+'"]').click();
  await until(()=>posts.filter(p=>p.eventId===earlyB.eventId).length===2,'same event retried once');
  assert.deepEqual(posts.filter(p=>p.eventId===earlyB.eventId),[earlyB,earlyB]);
  await until(async()=>(await game())?.submissions?.[bk]?.status==='saved','matching receipt observed');
  for(const p of [a,b])await p.locator('.result-grid .result-card em').getByText('✓ подтверждено сервером',{exact:true}).nth(1).waitFor();
  await a.context().close();await b.context().close();await t.context().close();

  const soloT=await visit(),soloP=await visit();await teacher(soloT,{limit:1});await student(soloP,alpha);
  await go(soloT,'hostStartBtn');await until(async()=>(await game())?.status==='playing','single pupil game started');
  const single=await game(),pk=single.playerOrder[0];assert.notEqual(single.sessionId,pair.sessionId);assertDeck(single,1);
  for(let i=0;i<10;i++)await solve(soloP,pk,{wrong:i===0});
  await until(async()=>(await game())?.submissions?.[pk]?.status==='saved','all ten tasks saved');
  const full=posts.filter(p=>p.eventId===single.eventIds[pk]);
  assert.equal(full.length,1);assert.equal(full[0].scorePercent,90);
  assert.equal((await game()).stats[pk].completed,10);assert.equal((await game()).stats[pk].firstTryCorrect,9);
  assert.deepEqual(auth.sort(),[alpha.code,alpha.code,beta.code].sort());
  assert(modules.has('host:shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 16 method choice: ten tasks and all four prototypes, two real UI turns, correction and outcome, native tab-exit partial and exact final receipt, old nested queue, restored drawing/cursor');
}finally{
  await browser?.close();emulator.kill('SIGTERM');
  await new Promise(resolve=>provider.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
