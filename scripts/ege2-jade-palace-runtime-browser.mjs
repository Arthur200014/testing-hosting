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

const deps=process.argv[2], port=+process.env.EGE_JADE_FIXTURE_PORT||19180;
const hostedCore='https://arthur200014.github.io';
const origin='http://127.0.0.1:'+(port+1), base='http://127.0.0.1:'+port, root=origin+'/testing-hosting/';
const entry='EGA/2/correct.html', app='ege-02-jade-palace-truth-v2', testId='EGE-02-JADE-PALACE-TRUE-FALSE-20';
const prefix='/sharedInteractives/'+app+'/currentSession', queue=app+':pendingTestResults';
const ns='demo-jade-palace-'+randomUUID().slice(0,8),teacherCode='FIXTURE-'+randomUUID().slice(0,8).toUpperCase();
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const digest=s=>createHash('sha256').update(s).digest('hex');
assert.equal(digest(html.slice(0,html.indexOf('<script type="module">'))),'69cad9b6cea891142c5a62892cc0f43263c5a0f9c52f9840f47adef6966fa820');
assert.equal(digest(html.slice(html.indexOf('  function pandaModel('),html.indexOf('  function storedStudent('))),'128b7f5b2149ccd58adaa11a4653df16bdb418efcbf7457602b53824219fc906');
assert.equal(digest(html.split('\n').find(line=>line.startsWith('  function resultPayload('))),'a3b619387b196ed8f9494bfccd9004377cf169dee8d20f50e0e8db2a50534f9f');
const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE=[^;]+;/,'const TEACHER_CODE='+JSON.stringify(teacherCode)+';');
assert.ok(fixture.includes(teacherCode)&&!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
 .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const blocked=[],errors=[],posts=[],validates=[],modules=new Map();
const profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'};
const old={eventId:'legacy-jade-score',testId,studentId:'id-PUPILA',studentCode:'PUPILA',maxScore:5,score:4};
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
  },{port,queue,rows:[old,other,wrongOwner].map(payload=>({payload,key:"fixture-historical-key"})),seed:client==='A'});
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
    assert.match(cb,/^egeValidate_\d+_/);assert.equal(u.searchParams.get('action'),'validateStudent');validates.push(code);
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
 const retained=[other,wrongOwner].map(payload=>({payload,key:'fixture-historical-key'}));

 async function teacherGate(page,negative=false){
  await page.locator('#lessonFab').click();await page.locator('#roleTeacher').click();
  if(negative){
   await page.locator('#teacherCode').fill('WRONG-FIXTURE');
   await page.locator('#teacherForm button').click();
   await page.locator('#teacherStatus').getByText('Неверный код учителя').waitFor();
  }
  await page.locator('#teacherCode').fill(teacherCode);await page.locator('#teacherForm button').click();
 }
 async function studentGate(page,code){
  await page.locator('#lessonFab').click();await page.locator('#roleStudent').click();
  if(await page.locator('#useSaved').isVisible()){await page.locator('#useSaved').click();return}
  await page.locator('#studentCode').fill(code);await page.locator('#studentLoginBtn').click();
 }
 async function turn(page,g,wrong=false){
  await page.locator('.round').getByText('Свиток '+(g.index+1)+' / 20',{exact:true}).waitFor();
  assert.ok(await page.locator('#diagram').innerHTML());
  const truth=String(g.deck[g.index].truth);
  const option=v=>page.locator('.gong-btn[data-answer="'+v+'"]');
  if(wrong){
   const badChoice=option(String(!g.deck[g.index].truth));await badChoice.click();
   await page.locator('.feedback').getByText('✕ Первый удар неверный').waitFor();
   assert.ok(await badChoice.isDisabled());
  }
  await option(truth).click();await page.locator('.feedback').getByText(wrong?'✓ Свиток пройден после исправления':'✓ Верно с первой попытки').waitFor();
  await page.locator('#nextBtn').click();
 }
 const teacher=await visit('teacher');assert.equal(modules.get('teacher').size,0);
 await teacherGate(teacher,true);assert.equal(await db(),null);
 const a=await visit('A'),b=await visit('B');
 await studentGate(a,'PUPILA');await a.getByText('Учитель ещё не открыл занятие',{exact:true}).waitFor();
 assert.equal(await db(),null);assert.deepEqual(validates,[]);assert.deepEqual(posts,[]);
 await teacher.locator('#newTwo').click();
 await teacher.locator('.rules').getByText('1/2',{exact:true}).waitFor();
 assert.ok(await teacher.locator('#startBtn').isDisabled());
 await studentGate(b,'PUPILB');
 const keyOf=code=>'p_'+Buffer.from(code).toString('base64url'),ak=keyOf('PUPILA'),bk=keyOf('PUPILB');
 await until(async()=>{const g=await state();return g?.players?.[ak]?.verifiedStudentId==='id-PUPILA'&&g.players?.[bk]?.verifiedStudentId==='id-PUPILB'},'two verified fixture profiles');
 await until(async()=>posts.some(p=>p.payload.eventId===old.eventId&&!p.refused),'historical nested queue retry');
 assert.deepEqual(await storage(a),retained);
 const room=await db();assert.equal(room.meta.appId,app);assert.equal(room.state.schemaVersion,2);
 assert.equal(room.state.game.players[ak].slot,1);assert.equal(room.state.game.players[bk].slot,2);
 assert.deepEqual(validates.sort(),['PUPILA','PUPILB']);
 await teacher.locator('#boardCollapse').click();await teacher.locator('[data-tool=pen]').click();
 await teacher.mouse.move(600,280);await teacher.mouse.down();await teacher.mouse.move(710,310,{steps:10});await teacher.mouse.up();
 await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.points.length>4),'shared stroke committed');
 await a.locator('#boardSvg path').first().waitFor({state:'attached'});
 await until(async()=>await a.locator('#teacherCursor').isVisible(),'teacher cursor');
 await teacher.locator('#clearBoard').click();
 await until(async()=>await a.locator('#boardSvg path').count()===0,'clear shared board');
 await teacher.locator('[data-tool=cursor]').click();
 await teacher.locator('#startBtn').click();await until(async()=>(await state()).status==='playing','paired tournament started');
 let g=await state();assert.equal(g.deck.length,20);
 const aId=g.eventIds[ak],bId=g.eventIds[bk],pairSession=g.sessionId;rejectEvent=aId;
 for(let i=0;i<20;i++){
  await until(async()=>(await state()).index===i,'shared index '+i);
  g=await state();const active=i%2?b:a,observer=i%2?a:b;
  assert.equal(g.turnKey,i%2?bk:ak);
  if(i===0){await observer.locator('.round').waitFor();assert.equal(await observer.locator('.gong-btn:enabled').count(),0)}
  await turn(active,g,i===0);
 }
 await teacher.locator('.final-player-grid').getByText('9 из 10 · 90%',{exact:true}).waitFor();
 await teacher.locator('.final-player-grid').getByText('10 из 10 · 100%',{exact:true}).waitFor();
 await until(async()=>{
  const game=await state();return game.submissions?.[ak]?.status==='queued'&&game.submissions?.[bk]?.status==='saved';
 },'incorrect receipt rejected without losing the exact event');
 const queued=(await storage(a)).find(row=>row.payload.eventId===aId);
 assert.equal(queued.key,ak);assert.equal(queued.payload.sessionId,pairSession);
 assert.equal(queued.payload.studentId,'id-PUPILA');assert.equal(queued.payload.score,9);
 assert.equal(queued.payload.maxScore,10);assert.equal(queued.payload.roomCode,'currentSession');
 assert.equal(queued.payload.mode,'two-students');assert.equal(queued.payload.schemaVersion,2);
 assert.equal(queued.payload.taskNumber,2);assert.equal(queued.payload.topicId,'task-02');
 assert.equal(queued.payload.answersCount,10);assert.equal(queued.payload.scorePercent,90);
 const moscowDate=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});assert.equal(queued.payload.testDate,moscowDate);
 rejectEvent='';await a.evaluate(()=>window.dispatchEvent(new Event('online')));
 await until(async()=>(await state()).submissions[ak].status==='saved','same-event accepted');
 assert.deepEqual(posts.filter(p=>p.payload.eventId===aId).map(p=>p.refused),[true,false]);
 assert.equal(posts.filter(p=>p.payload.eventId===bId).length,1);
 assert.deepEqual(await storage(a),retained);
 await teacher.reload();await teacherGate(teacher);await teacher.locator('#continueLesson').click();
 await teacher.getByText('9 из 10 · 90%',{exact:true}).waitFor();
 await b.context().close();await a.context().close();
 await teacher.locator('#switchBtn').click();await teacherGate(teacher);await teacher.locator('#newOne').click();
 const solo=await visit('solo');await studentGate(solo,'PUPILA');
 await until(async()=>(await state())?.players?.[ak]?.verifiedStudentId==='id-PUPILA','single profile verified');
 await teacher.locator('#startBtn').click();
 await until(async()=>(await state()).status==='playing','single player started');
 for(let i=0;i<20;i++){await until(async()=>(await state()).index===i,'single index '+i);await turn(solo,await state(),i===1)}
 await solo.getByText('19 из 20 · 95%',{exact:true}).waitFor();
 const singleId=(await state()).eventIds[ak];
 await until(async()=>posts.some(p=>p.payload.eventId===singleId&&!p.refused),'single player result');
 const single=posts.find(p=>p.payload.eventId===singleId).payload;
 assert.equal(single.maxScore,20);assert.equal(single.score,19);assert.equal(single.mode,'one-student');
 fileFixtureDir=await mkdtemp(join(tmpdir(),'jade-palace-file-'));
 const filePath=join(fileFixtureDir,'correct.html');await writeFile(filePath,fixture);
 const file=await visit('downloaded',pathToFileURL(filePath).href);
 await file.getByText('Испытание Дракона',{exact:true}).waitFor();
 assert.equal(modules.get('downloaded').size,0);
 await file.locator('#lessonFab').click();await file.locator('#roleTeacher').waitFor();
 assert.ok(modules.get('downloaded').has('shared/interactive/v1/interactive-lesson-runtime.js'));
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
 console.log('PASS EGE-02 Jade Palace: original educational bytes, hosted and downloaded entry, paired and solo modes, actual RTDB drawing/cursor/restore, stored legacy queue and exact submitTest retry; loopback synthetic data only.');
}finally{
 if(browser)await browser.close();
 emulator.kill('SIGTERM');
 if(emulator.exitCode===null&&emulator.signalCode===null)await once(emulator,'exit');
 await new Promise(resolve=>pageServer.close(resolve));
 if(fileFixtureDir)await rm(fileFixtureDir,{recursive:true,force:true});
}
