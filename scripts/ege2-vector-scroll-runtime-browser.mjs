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

const deps=process.argv[2], port=+process.env.EGE_SCROLL_FIXTURE_PORT||19220;
const hostedCore='https://arthur200014.github.io';
const origin='http://127.0.0.1:'+(port+1), base='http://127.0.0.1:'+port, root=origin+'/testing-hosting/';
const entry='EGA/2/for.html', app='dragon-scroll-vectors-game-v9-main-menu-entry', testId='EGE-02-KUNG-FU-PANDA-DRAGON-SCROLL-VECTOR-FORMULAS-15';
const prefix='/sharedInteractives/'+app+'/currentSession', queue='egePendingTestResults';
const ns='demo-dragon-scroll-'+randomUUID().slice(0,8),teacherCode='FIXTURE-'+randomUUID().slice(0,8).toUpperCase();
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const digest=s=>createHash('sha256').update(s).digest('hex');
assert.equal(digest(html.slice(0,html.indexOf('<script type="module">'))),'febfeb36c0352caecce0c13c7ba7a3f0be372b6adb5b6597185b10b6994934e5');
assert.equal(digest(html.slice(html.indexOf('const TASKS=['),html.indexOf('      const $='))),'ecd37bcff67c8dd821070f73f63628b49855e35eeefb76c7313b840748ebdb7b');
assert.equal(digest(html.split('\n').find(line=>line.startsWith('      function resultPayload('))),'fe0a66f9d58133aeff7b99e49665c66d021ace3b7609d5095e1a6d0ee5aa0c10');
assert.equal(digest(html.slice(html.indexOf('      function vectorSvg('),html.indexOf('      const Sound='))),'a8a950134e58d872e2c4b92ee74649a343ff1c715024ed2364d470926f2c9444');
const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE=[^;]+;/,'const TEACHER_CODE='+JSON.stringify(teacherCode)+';');
assert.ok(fixture.includes(teacherCode)&&!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
 .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const blocked=[],errors=[],posts=[],validates=[],modules=new Map();
const profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'};
const old={eventId:'legacy-scroll-score',testId,studentId:'id-PUPILA',studentCode:'PUPILA',maxScore:5,score:4};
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
    assert.match(cb,/^egeGameValidate_\d+_/);assert.equal(u.searchParams.get('action'),'validateStudent');validates.push(code);
    const reply=Object.hasOwn(profiles,code)?{ok:true,student:{studentId:'id-'+code,studentName:profiles[code]}}:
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


 async function teacherGate(page,negative=false){
  await page.locator('#cbStart').click();await page.locator('#cbOpenTeacher').click();
  if(negative){
   await page.locator('#cbTeacherCode').fill('WRONG-FIXTURE');
   await page.locator('#cbTeacherUnlock').click();
   await page.locator('#cbTeacherMessage').getByText('Неверный код.',{exact:true}).waitFor();
  }
  await page.locator('#cbTeacherCode').fill(teacherCode);await page.locator('#cbTeacherUnlock').click();
 }
 async function startRoom(page,size){
  await page.locator('#cbRestoreClean').click();
  await page.locator('[data-cb-player-limit="'+size+'"]').click();await page.locator('#cbCreateRoom').click();
  await page.locator('#lobbyScreen.active').waitFor();
 }
 async function studentGate(page,code){
  await page.locator('#cbStart').click();await page.locator('#cbOpenJoin').click();
  await page.locator('#cbStudentCode').fill(code);await page.locator('#cbStudentValidate').click();
 }
 async function turn(page,g,wrong=false){
  await page.locator('#counter').getByText('Свиток '+(g.index+1)+' из '+g.deck.length,{exact:true}).waitFor();
  assert.ok(await page.locator('#expression').innerHTML());
  assert.equal(await page.locator('#visual svg').count(),1);
  const order=g.deck[g.index].order,correct=order.indexOf(0),incorrect=order.findIndex(i=>i!==0);
  assert.ok(correct>=0&&incorrect>=0);
  if(wrong){
   const badChoice=page.locator('#answers .answer').nth(incorrect);
   await badChoice.click();
   await page.locator('#feedback').getByText('Неверно. В результат уже записана первая попытка.',{exact:true}).waitFor();
   assert.ok(await badChoice.isDisabled());
  }
  await page.locator('#answers .answer').nth(correct).click();
  await page.locator('#feedback').getByText('Верно! Ход выполнен.',{exact:true}).waitFor();
 }
 const teacher=await visit('teacher');assert.equal(modules.get('teacher').size,0);
 await teacherGate(teacher,true);assert.equal(await db(),null);
 const a=await visit('A'),b=await visit('B');
 await studentGate(a,'PUPILA');await a.locator('#cbJoinMessage').getByText('Сначала учитель должен открыть игру.',{exact:true}).waitFor();
 assert.equal(await db(),null);assert.deepEqual(validates,[]);assert.deepEqual(posts,[]);
 await startRoom(teacher,2);
 await teacher.locator('#lobbyText').getByText('1 из 2 учеников готовы.',{exact:true}).waitFor();
 assert.ok(await teacher.locator('#startGameBtn').isDisabled());
 await studentGate(b,'PUPILB');
 const keyOf=code=>{let h=2166136261;for(const c of code){h^=c.codePointAt(0);h=Math.imul(h,16777619)}return 'p'+(h>>>0).toString(36)};
 const ak=keyOf('PUPILA'),bk=keyOf('PUPILB');
 await until(async()=>{const g=await state();return g?.players?.[ak]?.verifiedStudentId==='id-PUPILA'&&g.players?.[bk]?.verifiedStudentId==='id-PUPILB'},'two verified fixture profiles');
 await until(async()=>posts.some(p=>p.payload.eventId===old.eventId&&!p.refused),'historical shared queue retry');
 assert.deepEqual(await storage(a),[other,wrongOwner]);
 const room=await db();assert.equal(room.meta.appId,app);assert.equal(room.meta.studentLimit,2);
 assert.equal(room.state.game.players[ak].slot,1);assert.equal(room.state.game.players[bk].slot,2);
 assert.deepEqual(validates.sort(),['PUPILA','PUPILB']);
 await teacher.locator('[data-cb-tool=pen]').click();
 const bounds=await teacher.locator('#lobbyScreen .cb-board-layer').boundingBox();
 assert.ok(bounds?.width>100&&bounds?.height>100);
 const x=bounds.x+bounds.width*.40,y=bounds.y+bounds.height*.34;
 await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+90,y+35,{steps:10});await teacher.mouse.up();
 await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.points.length>4),'shared stroke committed');
 await a.locator('#lobbyScreen .cb-board-layer path[data-stroke-id]').first().waitFor({state:'attached'});
 await teacher.locator('[data-cb-tool=pointer]').click();await teacher.mouse.move(x,y+3);
 await until(async()=>await a.locator('#lobbyScreen .cb-pointer').first().isVisible(),'appended teacher cursor rendered');
 assert.ok(Object.values(await db('/messages')||{}).some(m=>m.payload?.type==='cursor'&&m.senderId&&m.clientAt&&m.serverAt));
 teacher.once('dialog',dialog=>dialog.accept());await teacher.locator('#cbClearAll').click();
 await until(async()=>await a.locator('#lobbyScreen .cb-board-layer path[data-stroke-id]').count()===0,'clear shared board');
 await teacher.locator('#startGameBtn').click();await until(async()=>(await state()).status==='playing','paired tournament started');
 let g=await state();assert.equal(g.deck.length,14);
 const aId=g.eventIds[ak],bId=g.eventIds[bk];rejectEvent=aId;
 for(let i=0;i<14;i++){
  await until(async()=>(await state()).index===i,'shared index '+i);
  g=await state();const active=i%2?b:a,observer=i%2?a:b;
  assert.equal(g.turnKey,i%2?bk:ak);
  if(i===0){await observer.locator('#gameScreen.active').waitFor();assert.equal(await observer.locator('#answers .answer:enabled').count(),0)}
  await turn(active,g,i===0);
 }
 await teacher.locator('#resultGrid').getByText('6/7 · 86%',{exact:true}).waitFor();
 await teacher.locator('#resultGrid').getByText('7/7 · 100%',{exact:true}).waitFor();
 await until(async()=>{
  const game=await state();return game.submissions?.[ak]?.status==='queued'&&game.submissions?.[bk]?.status==='saved';
 },'incorrect receipt rejected without losing the exact event');
 const queued=(await storage(a)).find(row=>row.eventId===aId);
 assert.equal(queued.studentId,'id-PUPILA');assert.equal(queued.score,6);
 assert.equal(queued.maxScore,7);assert.equal(queued.roomCode,'currentSession');
 assert.equal(queued.gameMode,'two-player');assert.equal(queued.schemaVersion,1);
 assert.equal(queued.taskNumber,2);assert.equal(queued.topicId,'task-2');
 assert.equal(queued.answersCount,7);assert.equal(queued.scorePercent,86);
 assert.equal(queued.testDate,queued.finishedAt.slice(0,10));
 rejectEvent='';await a.evaluate(()=>window.dispatchEvent(new Event('online')));
 await until(async()=>(await state()).submissions[ak].status==='saved','same-event accepted');
 assert.deepEqual(posts.filter(p=>p.payload.eventId===aId).map(p=>p.refused),[true,false]);
 assert.equal(posts.filter(p=>p.payload.eventId===bId).length,1);
 assert.deepEqual(await storage(a),[other,wrongOwner]);
 await teacher.reload();await teacherGate(teacher);await teacher.locator('#cbRestore').click();
 await teacher.getByText('6/7 · 86%',{exact:true}).waitFor();
 await b.context().close();await a.context().close();
 await teacher.locator('#againBtn').click();
 await teacher.locator('[data-cb-player-limit="1"]').click();await teacher.locator('#cbCreateRoom').click();
 await teacher.locator('#lobbyScreen.active').waitFor();
 const solo=await visit('solo');await studentGate(solo,'PUPILA');
 await until(async()=>(await state())?.players?.[ak]?.verifiedStudentId==='id-PUPILA','single profile verified');
 await teacher.locator('#startGameBtn').click();
 await until(async()=>(await state()).status==='playing','single player started');
 g=await state();assert.equal(g.deck.length,15);assert.equal(new Set(g.deck.map(row=>row.taskIndex)).size,15);
 for(let i=0;i<15;i++){await until(async()=>(await state()).index===i,'single index '+i);await turn(solo,await state(),i===1)}
 await solo.getByText('14/15 · 93%',{exact:true}).waitFor();
 const singleId=(await state()).eventIds[ak];
 await until(async()=>posts.some(p=>p.payload.eventId===singleId&&!p.refused),'single player result');
 const single=posts.find(p=>p.payload.eventId===singleId).payload;
 assert.equal(single.maxScore,15);assert.equal(single.score,14);assert.equal(single.gameMode,'one-player');
 fileFixtureDir=await mkdtemp(join(tmpdir(),'vector-scroll-file-'));
 const filePath=join(fileFixtureDir,'for.html');await writeFile(filePath,fixture);
 const file=await visit('downloaded',pathToFileURL(filePath).href);
 await file.locator('#roleScreen.active').waitFor();
 assert.equal(modules.get('downloaded').size,0);
 await file.locator('#cbStart').click();await file.locator('#cbOpenTeacher:enabled').waitFor();
 assert.ok(modules.get('downloaded').has('shared/interactive/v1/interactive-lesson-runtime.js'));
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
 console.log('PASS EGE-02 Dragon Scroll: original educational bytes, hosted and downloaded entry, 14 paired and all 15 solo turns, actual RTDB drawing/cursor/restore, unchanged shared flat queue and exact submitTest retry; loopback synthetic data only.');
}finally{
 if(browser)await browser.close();
 emulator.kill('SIGTERM');
 if(emulator.exitCode===null&&emulator.signalCode===null)await once(emulator,'exit');
 await new Promise(resolve=>pageServer.close(resolve));
 if(fileFixtureDir)await rm(fileFixtureDir,{recursive:true,force:true});
}
