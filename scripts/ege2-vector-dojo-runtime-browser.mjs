import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const deps=process.argv[2], port=19042;
const hostedCore='https://arthur200014.github.io';
const origin='http://127.0.0.1:8742', base='http://127.0.0.1:'+port, root=origin+'/testing-hosting/';
const entry='EGA/2/mix.html', app='ege02-vector-dojo-generated-shared-v47', testId='EGE-2-PANDA-VECTOR-DOJO-GENERATED-SHARED';
const prefix='/sharedInteractives/'+app+'/currentSession', queue=app+':pendingTestResults';
const ns='demo-vector2-'+randomUUID().slice(0,8), teacherCode='FIXTURE-'+randomUUID().slice(0,8).toUpperCase();
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/TEACHER_CODE="[^"]+"/, 'TEACHER_CODE='+JSON.stringify(teacherCode));
assert.ok(fixture.includes(teacherCode)&&!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
 .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const pageServer=createServer((req,res)=>{
 if(req.method!=='GET'||decodeURIComponent(req.url)!=='/testing-hosting/'+entry){res.writeHead(404).end();return}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fixture);
});
const blocked=[], errors=[], posts=[], validates=[], modules=new Map(), terminalGates=new Map();
const profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'};
const other={payload:{testId:'UNRELATED',eventId:'other-event',action:'submitTest',programId:'EGE_MATH'},key:'student-other'};
let rejectEvent='', naturalEvent='';
async function db(path=''){
 const r=await fetch(base+prefix+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2000)});
 assert.equal(r.status,200);return r.json();
}
const state=()=>db('/state/game');
async function writeFixtureRoom(value){
 const r=await fetch(base+prefix+'.json?ns='+ns,{method:'PUT',body:JSON.stringify(value),signal:AbortSignal.timeout(2000)});
 assert.equal(r.status,200);await r.json();
}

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
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:940},reducedMotion:'reduce'});
  context.setDefaultTimeout(12000);
  modules.set(client,new Set());
  if(['teacher','natural-A','race-teacher','race-A'].includes(client)){
   const gate={armed:false,release:null,mode:'finish',ack:null,requestId:null,receiptKey:''};terminalGates.set(client,gate);
   await context.routeWebSocket(u=>u.hostname==='127.0.0.1'&&u.port===String(port),socket=>{
    const emulatorSocket=socket.connectToServer();
    emulatorSocket.onMessage(message=>{
     let frame;
     try{frame=JSON.parse(String(message))}catch{}
     if(gate.requestId!==null&&frame?.d?.r===gate.requestId)gate.ack=frame?.d?.b?.s;
     socket.send(message);
    });
    socket.onMessage(message=>{
     let frame;
     try{frame=JSON.parse(String(message))}catch{}
     const wire=frame?.d?.b,g=wire?.d?.game;
     const match=gate.mode==='finish'?g?.status==='finished':g?.submissions?.[gate.receiptKey]?.status==='saved';
     if(gate.armed&&frame?.d?.a==='p'&&wire?.p===prefix+'/state'&&match){
      assert.equal(gate.release,null,'unexpected second terminal write before release');
      gate.requestId=frame.d.r;
      gate.release=()=>{gate.armed=false;emulatorSocket.send(message)};return;
     }
     emulatorSocket.send(message);
    });
   });
  }
  await context.addInitScript(({port,queue,other,seed})=>{
   window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
   if(seed&&!localStorage.getItem(queue))localStorage.setItem(queue,JSON.stringify([other]));
  },{port,queue,other,seed:client==='natural-A'||client==='teacher'});
  await context.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice('/testing-hosting/'.length));
   const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   if(u.origin===base||(u.protocol==='file:'&&u.href===url))return r.continue();
   if(u.origin===origin&&name===entry)return r.continue();
   if(u.origin===origin&&u.pathname==='/away')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Away</title>'});
   if((u.origin===origin||u.origin===hostedCore)&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)){
    modules.get(client).add(name);return js(name.endsWith('/platform-api.js')?api:await readFile(name));
   }
   if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href)){
    modules.get(client).add('firebase-sdk');return js(await readFile(join(deps,u.pathname.split('/').pop())));
   }
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='GET'){
    const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
    assert.match(callback,/^__vectorDojo_\d+_/);assert.ok(u.searchParams.get('ts'));assert.equal(u.searchParams.get('action'),'validateStudent');
    validates.push(code);
    if(code==='INVALID')return js(callback+'({"ok":false,"valid":false,"error":"Код не найден"});');
    assert.ok(Object.hasOwn(profiles,code));
    return js(callback+'('+JSON.stringify({ok:true,result:{studentId:'id-'+code,studentName:profiles[code]}})+');');
   }
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='POST'){
    const payload=req.postDataJSON();posts.push({client,payload,type:req.resourceType()});
    assert.equal(payload.programId,'EGE_MATH');assert.equal(payload.action,'submitTest');assert.equal(payload.testId,testId);
    if(payload.eventId===rejectEvent)return r.abort('internetdisconnected');
    return r.fulfill({json:{ok:true,saved:false,keptBest:true,eventId:payload.eventId}});
   }
   if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
   if(!['fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net'].includes(u.hostname))blocked.push(u.origin===origin?u.pathname:u.hostname);
   return r.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',e=>{errors.push(client+': '+e.message);console.error(client,e.message)});
  page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))blocked.push('websocket')});
  await page.goto(url);return page;
 }
 const storage=p=>p.evaluate(queue=>JSON.parse(localStorage.getItem(queue)||'[]'),queue);
 async function teacherGate(p){
  await p.locator('#lessonLaunch').click();await p.locator('#asTeacher').click();
  await p.locator('#teacherCode').fill(teacherCode);await p.locator('#teacherForm .primary').click();
 }
 async function studentGate(p,code){
  await p.locator('#lessonLaunch').click();await p.locator('#asStudent').click();
  await p.locator('#studentCode').fill(code);await p.locator('#studentForm .primary').click();
 }
 async function teacherNew(p,limit){await p.locator('#newLesson').click();await p.locator(`[data-limit="${limit}"]`).click()}
 async function choose(p,task,correct){
  const i=task.options.findIndex(x=>Boolean(x.correct)===correct);assert.ok(i>=0);
  await p.locator(`[data-option="${i}"]:enabled`).click();
 }
 async function holdFinish(p,label,action,serverStatus){
  const gate=terminalGates.get(label),postCount=posts.length;
  Object.assign(gate,{armed:true,release:null,mode:'finish',ack:null,requestId:null});await action();
  await until(()=>!!gate.release,label+' server finish held');
  try{
   assert.equal((await state()).status,serverStatus);
   await sleep(220);
   assert.equal(await p.locator('#app .result-card').count(),0,label+' must not render finish before Firebase ACK');
   assert.equal(posts.length,postCount,label+' must not POST a score before Firebase ACK');
  }finally{gate.release()}
 }
 const teacher=await visit('teacher');
 assert.equal(modules.get('teacher').size,0,'landing must not start Firebase or GAS');
 assert.deepEqual(await storage(teacher),[other]);
 await teacherGate(teacher);
 assert.equal(modules.get('teacher').size,0,'teacher decision must not start Firebase or GAS');
 assert.equal(await db(),null);
 const a=await visit('A'), b=await visit('B');
 await studentGate(a,'PUPILA');
 await a.getByText('Занятие ещё не открыто. Подключение продолжится автоматически.').waitFor();
 assert.deepEqual(validates,[]);
 await teacherNew(teacher,2);
 const ak='student-PUPILA',bk='student-PUPILB';
 await until(async()=>(await state())?.players?.[ak]?.name===profiles.PUPILA,'waiting pupil verifies in room');
 await studentGate(b,'INVALID');
 await b.locator('#participantLabel').getByText(/код не найден/).waitFor();
 assert.ok((await state()).players['student-INVALID']);
 await b.locator('#switchStudentBtn').click();
 await b.locator('#lessonLaunch').waitFor();
 await studentGate(b,'PUPILB');
 await until(async()=>(await state())?.players?.[bk]?.name===profiles.PUPILB,'switched pupil verifies in the released slot');
 assert.deepEqual(validates,['PUPILA','INVALID','PUPILB']);
 const meta=await db('/meta');
 assert.equal(meta.appId,app);assert.equal(meta.schemaVersion,4);
 assert.deepEqual(Object.keys((await state()).players).sort(),[ak,bk]);
 await teacher.locator('#startSharedBtn:enabled').click();
 await until(async()=>(await state()).status==='playing','start paired generated exercise');
 const game=await state();
 assert.equal(game.tasks.length,20);assert.deepEqual(game.playerOrder,[ak,bk]);
 assert.equal(game.turnKey,ak);
 assert.ok(game.tasks.some(t=>t.vectors?.length),'generator retained visual variants');
 assert.equal(await b.locator('[data-option]:enabled').count(),0);

 await teacher.locator('[data-tool="pencil"]').click();
 await teacher.mouse.move(350,440);await teacher.mouse.down();
 await teacher.mouse.move(530,465,{steps:10});
 for(const p of [a,b])await p.locator('#boardLayer path').first().waitFor({state:'attached'});
 await teacher.mouse.up();
 await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.points.length>1),'existing live stroke path');
 assert.ok(await db('/messages/teacherCursor'));
 await teacher.locator('[data-tool="cursor"]').click();
 await choose(a,game.tasks[0],false);await a.locator('#retryBtn:enabled').click();
 await choose(a,game.tasks[0],true);
 await until(async()=>(await state()).index===1,'retry retained ownership and completed turn');
 assert.equal(await db('/state/strokes'),null,'new question resets old board epoch');
 await choose(b,game.tasks[1],true);
 await until(async()=>(await state()).index===2,'second pupil completes own turn');
 const paired=await state(), eventA=paired.eventIds[ak],eventB=paired.eventIds[bk];
 assert.equal(paired.stats[ak].firstTryCorrect,0);assert.equal(paired.stats[ak].completed,1);
 assert.equal(paired.stats[ak].wrongAttempts,1);assert.equal(paired.stats[bk].firstTryCorrect,1);
 assert.equal(posts.length,0);
 await b.goto(origin+'/away');
 await until(()=>posts.some(x=>x.client==='B'&&x.payload.eventId===eventB),'partial result sent while leaving');
 assert.equal(posts.filter(x=>x.client==='B').length,1,'beforeunload and pagehide cannot send twice');
 assert.equal(posts.find(x=>x.client==='B').payload.maxScore,1);
 assert.ok((await storage(b)).some(x=>x.key===bk&&x.payload.eventId===eventB),'old partial queue format retained');
 teacher.once('dialog',d=>d.accept());
 await holdFinish(teacher,'teacher',()=>teacher.locator('#finishGameBtn').click(),'playing');
 await until(async()=>{const g=await state();return g.submissions?.[ak]?.status==='saved'&&g.submissions?.[bk]?.status==='saved'},'student and delayed teacher fallback finish the paired room');
 assert.ok((await state()).earlyEnded);assert.equal(posts.find(x=>x.payload.eventId===eventA).payload.scorePercent,0);
 assert.equal(posts.find(x=>x.client==='teacher'&&x.payload.eventId===eventB).payload.scorePercent,100);
 assert.equal((await state()).submissions[bk].by,'teacher');
 const receipts=(await state()).submissions;
 modules.get('B').clear();await b.goto(root+entry);
 await until(async()=>(await storage(b)).length===0,'old on-exit result replays and clears');
 assert.ok(!modules.get('B').has('firebase-sdk'),'legacy outbox does not start Firebase in idle game');
 assert.deepEqual((await state()).submissions,receipts,'history replay does not relabel or rewrite the room');
 const replayCount=posts.length;
 await teacher.reload();await teacherGate(teacher);await teacher.locator('#continueLesson').click();
 await teacher.locator('#app .result-card').waitFor();
 assert.equal((await state()).sessionId,paired.sessionId);assert.equal(posts.length,replayCount);
 await a.context().close();await b.context().close();

 await teacher.locator('#newFromFinal').click();await teacher.locator('[data-limit="1"]').click();
 await until(async()=>{const g=await state();return g.status==='lobby'&&g.sessionId!==paired.sessionId},'new single pupil room');
 const naturalA=await visit('natural-A');await studentGate(naturalA,'PUPILA');
 await until(async()=>(await state())?.players?.[ak]?.verifiedStudentId==='id-PUPILA','single pupil verified');
 await teacher.locator('#startSharedBtn:enabled').click();
 await until(async()=>(await state()).status==='playing','start solo game in original room');
 const natural=await state();naturalEvent=natural.eventIds[ak];rejectEvent=naturalEvent;
 assert.equal(natural.tasks.length,10);
 await teacher.context().close();
 for(const [i,t] of natural.tasks.entries()){
  if(i===natural.tasks.length-1)await holdFinish(naturalA,'natural-A',()=>choose(naturalA,t,true),'feedback');
  else{await choose(naturalA,t,true);await until(async()=>(await state()).index===i+1,'advance natural turn '+i)}
 }
 await until(async()=>(await state()).submissions?.[ak]?.status==='queued','natural grade queued after network error');
 const naturalPosts=()=>posts.filter(x=>x.payload.eventId===naturalEvent);
 assert.equal(naturalPosts().length,1);const original=naturalPosts()[0].payload;
 assert.equal(original.score,10);assert.equal(original.maxScore,10);assert.equal(original.scorePercent,100);
 assert.deepEqual(await storage(naturalA),[other,{payload:original,key:ak}]);
 const windowToken=randomUUID();await naturalA.evaluate(token=>window.vectorFixture=token,windowToken);
 await naturalA.context().setOffline(true);await naturalA.waitForFunction(()=>navigator.onLine===false);
 rejectEvent='';await naturalA.context().setOffline(false);await naturalA.waitForFunction(()=>navigator.onLine===true);
 await until(async()=>(await state()).submissions?.[ak]?.status==='saved','same-window exact-event online retry');
 assert.equal(await naturalA.evaluate(()=>window.vectorFixture),windowToken);
 const final=await state();assert.equal(final.sessionId,natural.sessionId);assert.equal(final.earlyEnded,false);
 assert.equal(final.stats[ak].completed,10);assert.deepEqual(naturalPosts().map(x=>x.payload),[original,original]);
 assert.deepEqual(await storage(naturalA),[other]);
 await naturalA.context().setOffline(true);await naturalA.waitForFunction(()=>navigator.onLine===false);
 await naturalA.context().setOffline(false);await naturalA.waitForFunction(()=>navigator.onLine===true);
 await sleep(250);
 assert.equal(naturalPosts().length,2);assert.deepEqual((await state()).submissions,final.submissions);
 fileFixtureDir=await mkdtemp(join(tmpdir(),'ege2-download-'));
 const downloadedPath=join(fileFixtureDir,'mix.html');
 await writeFile(downloadedPath,fixture);
 const downloaded=await visit('downloaded',pathToFileURL(downloadedPath).href);
 assert.equal(modules.get('downloaded').size,0,'download has no eager external scripts');
 await teacherGate(downloaded);await downloaded.locator('#continueLesson').click();
 await downloaded.locator('#app .result-card').waitFor();
 assert.ok(modules.get('downloaded').has('shared/interactive/v1/interactive-lesson-runtime.js'));
 assert.equal((await state()).sessionId,final.sessionId);
 await downloaded.context().close();await naturalA.context().close();

 const templateState=await db('/state');
 const seedRoom=()=>{
  const copy=structuredClone(templateState);
  delete copy.strokes;
  Object.assign(copy.game,{status:'playing',sessionId:randomUUID(),finishedAt:0,earlyEnded:false,
   index:0,turnKey:ak,eventIds:{[ak]:randomUUID()},submissions:{},question:copy.game.tasks[0]});
  delete copy.game.feedback;
  return {meta:{...meta,sessionId:copy.game.sessionId},state:copy};
 };
 async function raceWrite({player,mode='finish',action,replacement,label}){
  const w=terminalGates.get(player);
  Object.assign(w,{armed:true,mode,release:null,ack:null,requestId:null,receiptKey:ak});
  await action();await until(()=>!!w.release,label+' held at the emulator boundary');
  try{await writeFixtureRoom(replacement)}finally{w.release()}
  await until(()=>w.ack==='datastale',label+' server rejected the stale conditional write');
  await sleep(350);
  if(!replacement){assert.equal(await db(),null,label+' must not recreate a deleted room');return}
  const g=await state();
  assert.equal(g.sessionId,replacement.state.game.sessionId,label+' must keep the replacement session');
  assert.equal(g.status,'playing',label+' must not finalize the replacement room');
  assert.deepEqual(g.eventIds,replacement.state.game.eventIds,label+' must not replace the new event');
  assert.ok(!g.submissions?.[ak],label+' must not write an old receipt into the new room');
 }
 const raceTeacher=await visit('race-teacher');
 await writeFixtureRoom(seedRoom());
 await teacherGate(raceTeacher);await raceTeacher.locator('#continueLesson').click();
 const teacherFinish=async()=>{
  raceTeacher.once('dialog',d=>d.accept());await raceTeacher.locator('#finishGameBtn:visible').click();
 };
 const beforeTerminalRaces=posts.length;
 await raceWrite({player:'race-teacher',action:teacherFinish,replacement:null,label:'stale early completion after delete'});
 await writeFixtureRoom(seedRoom());
 const replacement=seedRoom();
 await raceWrite({player:'race-teacher',action:teacherFinish,replacement,label:'stale early completion after replacement'});
 assert.equal(posts.length,beforeTerminalRaces,'stale final must not create any result');

 const racePupil=await visit('race-A');await studentGate(racePupil,'PUPILA');
 await racePupil.locator('#participantLabel').getByText(/подтверждён/).waitFor();
 const oldReceipt=replacement.state.game.eventIds[ak];
 const afterReceipt=seedRoom();
 await raceWrite({player:'race-A',mode:'receipt',action:teacherFinish,replacement:afterReceipt,label:'old receipt after replacement'});
 assert.equal(posts.filter(x=>x.payload.eventId===oldReceipt).length,1,'finish sends one legitimate old event');
 assert.ok(!posts.some(x=>x.payload.eventId===afterReceipt.state.game.eventIds[ak]),'old receipt must not authorize the new event');
 await raceWrite({player:'race-A',mode:'receipt',action:teacherFinish,replacement:null,label:'old receipt after delete'});
 assert.equal(posts.filter(x=>x.payload.eventId===afterReceipt.state.game.eventIds[ak]).length,1);
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
 console.log('PASS EGE 2 vector dojo: lazy launch; waiting, verified and switched pupils; generated pair and solo turns; legacy live ink, cursor and epoch; authoritative early and natural completion; teacher fallback, original partial-on-close queue, restore and scoped same-window retry with one receipt; one downloaded HTML reconnects; stale finishes and receipts cannot recreate a deleted room or alter its replacement.');
}finally{
 await browser?.close();pageServer.close();emulator.kill('SIGTERM');
 if(fileFixtureDir)await rm(fileFixtureDir,{recursive:true,force:true});
}
