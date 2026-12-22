import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const deps=process.argv[2], port=+process.env.EGE_FORMULA_FIXTURE_PORT||19162;
const hostedCore='https://arthur200014.github.io';
const origin='http://127.0.0.1:'+(port+1), base='http://127.0.0.1:'+port, root=origin+'/testing-hosting/';
const entry='EGA/2/formula.html', app='ege2-dragon-vector-runes', testId='EGE-2-DRAGON-VECTOR-THEORY-20-OF-30';
const prefix='/sharedInteractives/'+app+'/currentSession', queue=app+':pendingTestResults';
const ns='demo-vector-runes-'+randomUUID().slice(0,8),teacherCode='FIXTURE-'+randomUUID().slice(0,8).toUpperCase();
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const digest=s=>createHash('sha256').update(s).digest('hex');
assert.equal(digest(html.slice(0,html.indexOf('<script type="module">'))),'0140bfce77a0652a4561384e12e09f6b4ad88869edf88cdfebeda8ca0a8f2e3e');
assert.equal(digest(html.slice(html.indexOf('  const CHAPTER_META='),html.indexOf('  function clone('))),'9ee9e10fdb39c3230a139df8103ddf71c3a1db07e7cd6c39565b284cab16c847');
const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE=[^;]+;/,'const TEACHER_CODE='+JSON.stringify(teacherCode)+';');
assert.ok(fixture.includes(teacherCode)&&!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
 .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const blocked=[],errors=[],posts=[],validates=[],modules=new Map();
const profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'};
const old={eventId:'legacy-rune-score',action:'submitTest',programId:'EGE_MATH',testId,studentId:'id-PUPILA',studentCode:'PUPILA',maxScore:5,score:4};
const other={...old,eventId:'unrelated-test',testId:'UNRELATED'};
const wrongOwner={...old,eventId:'unrelated-pupil',studentId:'id-OTHER',studentCode:'OTHER'};
let rejectEvent='';
const pageServer=createServer(async(req,res)=>{
 const path=decodeURIComponent(req.url);
 if(req.method==='GET'&&path==='/testing-hosting/'+entry)return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fixture);
 if(req.method==='GET'&&path==='/away')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Away</title>');
 if(req.method==='POST'&&path==='/validate'){
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  try{
   assert.match(req.headers['content-type'],/^text\/plain/i);
   const payload=JSON.parse(Buffer.concat(chunks).toString());assert.equal(payload.programId,'EGE_MATH');
   assert.equal(payload.action,'submitTest');assert.equal(payload.testId,testId);
   const refused=payload.eventId===rejectEvent;posts.push({payload,refused});
   return res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,eventId:refused?'unrelated-receipt':payload.eventId,saved:true}));
  }catch(e){errors.push(String(e));return res.writeHead(400).end();}
 }
 return res.writeHead(404).end();
});
async function db(path=''){
 const r=await fetch(base+prefix+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2500)});
 assert.equal(r.status,200);return r.json();
}
const state=()=>db('/state/game');
async function until(check,label){
 for(let i=0;i<140;i++){if(await check())return;await sleep(100)}
 throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser, fileFixtureDir;
try{
 pageServer.listen(Number(new URL(origin).port),'127.0.0.1');
 await once(pageServer,'listening');
 await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
 browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function visit(client,url=root+entry){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:940},reducedMotion:'reduce',timezoneId:'Europe/Moscow'});
  context.setDefaultTimeout(12000);
  modules.set(client,new Set());
  await context.addInitScript(({port,queue,seed,rows})=>{
   window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
   if(seed&&!sessionStorage.getItem('fixture-seeded')){
    localStorage.setItem(queue,JSON.stringify(rows));sessionStorage.setItem('fixture-seeded','true');
   }
  },{port,queue,rows:[old,other,wrongOwner],seed:client==='A'});
  await context.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice('/testing-hosting/'.length));
   const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   if(u.origin===base||u.protocol==='file:'&&u.href===url)return r.continue();
   if(u.origin===origin&&(name===entry||u.pathname==='/away'||u.pathname==='/validate'&&req.method()==='POST'))return r.continue();
   if((u.origin===origin||u.origin===hostedCore)&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)){
    modules.get(client).add(name);return js(name.endsWith('/platform-api.js')?api:await readFile(name));
   }
   if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href)){
    modules.get(client).add('firebase-sdk');return js(await readFile(join(deps,u.pathname.split('/').pop())));
   }
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='GET'){
    const cb=u.searchParams.get('callback'),code=u.searchParams.get('code');
    assert.match(cb,/^__egeDragon_\d+_/);assert.equal(u.searchParams.get('action'),'validateStudent');validates.push(code);
    const reply=Object.hasOwn(profiles,code)?{ok:true,result:{studentId:'id-'+code,studentName:profiles[code]}}:
      {ok:false,valid:false,error:'Тестовый код не найден'};
    return js(cb+'('+JSON.stringify(reply)+');');
   }
   if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
   if(!['fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net'].includes(u.hostname))blocked.push(u.origin===origin?u.pathname:u.hostname);
   return r.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',e=>{errors.push(client+': '+e.message);console.error(client,e.stack||e.message)});
  page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))blocked.push('websocket')});
  await page.goto(url);return page;
 }
 const storage=p=>p.evaluate(queue=>JSON.parse(localStorage.getItem(queue)||'[]'),queue);
 const modal=(p,name)=>p.locator('#lessonModalActions').getByRole('button',{name,exact:true});
 async function teacherGate(p,negative=false){
  await p.locator('#lessonLauncher').click();await modal(p,'Войти как учитель').click();
  if(negative){
   await p.locator('#teacherCodeInput').fill('WRONG-FIXTURE');
   await modal(p,'Войти').click();await p.locator('#lessonModalMessage').getByText('Неверный код учителя').waitFor();
  }
  await p.locator('#teacherCodeInput').fill(teacherCode);await modal(p,'Войти').click();
 }
 async function studentGate(p,code){
  await p.locator('#lessonLauncher').click();await modal(p,'Войти как ученик').click();
  await p.locator('#studentCodeInput').fill(code);await modal(p,'Подключиться').click();
 }
 async function teacherNew(p,limit){await modal(p,'Начать новую игру').click();await modal(p,limit===1?'1 ученик':'2 ученика').click()}
 async function choose(p,g,correct){
  await p.locator('#questionNum').getByText(String(g.index+1),{exact:true}).waitFor();
  assert.equal(await p.locator('#questionText').textContent(),g.deck[g.index].question);
  const i=g.deck[g.index].options.findIndex(x=>Boolean(x.correct)===correct);assert.ok(i>=0);
  await p.locator('[data-option="'+i+'"]:enabled').click();
  await p.locator('#feedbackTitle').getByText(correct?'Руна восстановлена!':'Выбрано другое правило',{exact:true}).waitFor();
 }
 const teacher=await visit('teacher');
 assert.equal(modules.get('teacher').size,0,'landing must not start Firebase or GAS');
 await teacherGate(teacher,true);
 assert.equal(await db('/state'),null);
 const a=await visit('A'),b=await visit('B');
 await studentGate(a,'PUPILA');
 await a.getByText('Учитель ещё не открыл занятие. Ожидаем общую сессию…').waitFor();
 assert.equal(await db('/state'),null);assert.deepEqual(validates,[]);assert.deepEqual(posts,[]);
 await teacherNew(teacher,2);
 const ak='s_PUPILA',bk='s_PUPILB';
 await until(async()=>(await state())?.players?.[ak]?.name===profiles.PUPILA,'waiting pupil verifies in room');
 await studentGate(b,'PUPILB');
 await until(async()=>(await state())?.players?.[bk]?.name===profiles.PUPILB,'second pupil verified');
 const meta=await db('/meta');
 assert.equal(meta.appId,app);assert.equal(meta.schemaVersion,2);
 assert.deepEqual(Object.keys((await state()).players).sort(),[ak,bk]);
 assert.deepEqual(validates,['PUPILA','PUPILB']);
 await a.evaluate(()=>window.dispatchEvent(new Event('online')));
 await until(()=>posts.filter(x=>x.payload.eventId===old.eventId).length===1,'old grade exact retry');
 assert.deepEqual(posts.find(x=>x.payload.eventId===old.eventId).payload,old);
 assert.deepEqual(await storage(a),[other,wrongOwner]);

 await teacher.locator('#startBtn:enabled').click();
 await until(async()=>(await state()).status==='playing','start paired worksheet');
 const game=await state();
 assert.equal(game.deck.length,20);assert.deepEqual(game.playerOrder,[ak,bk]);
 assert.equal(game.turnKey,ak);
 assert.deepEqual(Object.values(game.deck.reduce((o,t)=>(o[t.chapter]=(o[t.chapter]||0)+1,o),{})),[4,4,4,4,4]);
 await b.locator('#gameScreen:not(.hidden)').waitFor();
 assert.equal(await b.locator('[data-option]:enabled').count(),0);
 await teacher.mouse.move(350,440);
 await a.locator('#teacherCursor.show').waitFor({state:'attached'});
 await teacher.locator('[data-board-tool="pen"]').click();
 await teacher.mouse.move(350,440);await teacher.mouse.down();
 await teacher.mouse.move(550,469,{steps:10});await teacher.mouse.up();
 await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.points.length>1),'existing live stroke path');
 for(const p of [a,b])await p.locator('#boardLayer path').first().waitFor({state:'attached'});
 // Restore the same room and board after a genuine navigation without a completed answer.
 await b.reload();await b.locator('#boardLayer path').first().waitFor({state:'attached'});
 assert.equal((await state()).sessionId,game.sessionId);
 await teacher.locator('[data-board-tool="cursor"]').click();

 await choose(a,game,false);await a.locator('#nextBtn:enabled').click();
 await until(async()=>(await state()).index===1,'rotate to B and clear board');
 assert.equal(await db('/state/strokes'),null);
 await choose(b,await state(),true);
 const paired=await state(),eventA=paired.eventIds[ak],eventB=paired.eventIds[bk];
 assert.equal(paired.stats[ak].score,0);assert.equal(paired.stats[ak].completed,1);
 assert.equal(paired.stats[bk].score,1);
 assert.equal(posts.length,1);
 // Real tab exit uses the native loopback receiver; the two exit events remain one POST.
 await b.goto(origin+'/away');
 await until(()=>posts.filter(x=>x.payload.eventId===eventB).length===1,'one partial exit beacon');
 assert.equal(posts.find(x=>x.payload.eventId===eventB).payload.maxScore,1);
 assert.equal((await storage(b)).find(x=>x.eventId===eventB)?.eventId,eventB);
 await b.goto(root+entry);
 await b.locator('#gameScreen:not(.hidden)').waitFor();
 rejectEvent=eventA;
 await teacher.locator('#finishEarlyBtn').click();await modal(teacher,'Завершить для всех').click();
 await until(async()=>(await state()).status==='finished','early finish');
 await a.getByText('Нет связи: результат поставлен в очередь',{exact:true}).waitFor();
 for(const p of [teacher,a,b]){
  assert.equal(await p.locator('#resultMap .result-dot.ok').count(),1);
  assert.equal(await p.locator('#resultMap .result-dot.bad').count(),1);
  assert.equal(await p.locator('#resultMap .result-dot.pending').count(),18);
 }
 const refused=posts.find(x=>x.payload.eventId===eventA&&x.refused)?.payload;
 assert(refused);assert.equal(refused.scorePercent,0);assert.equal(refused.maxScore,1);assert.equal(refused.endedEarly,true);
 assert.equal(refused.schemaVersion,2);assert.equal(refused.studentId,'id-PUPILA');
 assert.match(refused.testDate,/^\d{4}-\d{2}-\d{2}$/);
 assert.deepEqual((await storage(a)).find(x=>x.eventId===eventA),refused);
 rejectEvent='';
 await a.evaluate(()=>window.dispatchEvent(new Event('online')));
 await until(async()=>(await state()).submissions?.[ak]?.status==='saved','matching receipt stored');
 await until(async()=>!(await storage(a)).some(x=>x.eventId===eventA),'confirmed pending row removed');
 assert.deepEqual(posts.find(x=>x.payload.eventId===eventA&&!x.refused).payload,refused);
 assert.deepEqual(await storage(a),[other,wrongOwner]);
 await until(async()=>(await state()).submissions?.[bk]?.status==='saved','second result saved');
 await a.context().close();await b.context().close();

 await teacher.locator('#againBtn').click();await modal(teacher,'1 ученик').click();
 const solo=await visit('solo');await studentGate(solo,'PUPILA');
 await until(async()=>(await state())?.players?.[ak]?.name===profiles.PUPILA,'solo pupil verified');
 await teacher.locator('#startBtn:enabled').click();
 await solo.locator('#gameScreen:not(.hidden)').waitFor();
 const soloStart=await state(),soloEvent=soloStart.eventIds[ak];
 assert.equal(soloStart.deck.length,20);
 for(let i=0;i<20;i++){
  const g=await state();assert.equal(g.index,i);
  await choose(solo,g,i!==0);await solo.locator('#nextBtn:enabled').click();
  await until(async()=>i===19?(await state()).status==='finished':(await state()).index===i+1,'solo advance '+i);
 }
 await until(async()=>(await state()).submissions?.[ak]?.status==='saved','natural finish receipt');
 const final=posts.find(x=>x.payload.eventId===soloEvent)?.payload;
 assert(final);assert.equal(final.score,19);assert.equal(final.maxScore,20);assert.equal(final.percent,95);
 assert.equal(final.endedEarly,false);assert.equal(final.taskNumber,2);assert.equal(final.mode,1);
 assert.equal(posts.filter(x=>x.payload.eventId===soloEvent).length,1);

 fileFixtureDir=await mkdtemp(join(tmpdir(),'ege2-vector-runes-'));
 const standalone=join(fileFixtureDir,'lesson.html');await writeFile(standalone,fixture);
 const disk=await visit('disk',pathToFileURL(standalone).href);
 assert.equal(modules.get('disk').size,0);
 await disk.locator('#lessonLauncher').click();await modal(disk,'Войти как ученик').waitFor();
 assert.ok(modules.get('disk').has('shared/interactive/v1/interactive-lesson-runtime.js'));
 assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
 console.log('PASS EGE 2 vector school: 20 from original 30, five chapters, two-pupil and solo 20, real board/cursor and restore, native exit, scoped flat queue and exact receipt, downloadable HTML');
}finally{
 await browser?.close();
 if(fileFixtureDir)await rm(fileFixtureDir,{recursive:true,force:true});
 await new Promise(resolve=>pageServer.close(resolve));
 emulator.kill('SIGTERM');
 if(emulator.exitCode===null&&emulator.signalCode===null)await Promise.race([once(emulator,'exit'),sleep(3000)]);
}

