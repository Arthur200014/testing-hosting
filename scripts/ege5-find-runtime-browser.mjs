import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import {chromium} from 'playwright';

const deps=process.argv[2], port=19039;
const origin='http://127.0.0.1:8739', root=origin+'/testing-hosting/', base='http://127.0.0.1:'+port;
const entry='EGA/5/найди.html', app='EGE-5-ERROR-LAB-SHARED-V2', testId='EGE-5-ERROR-LAB-10-SHARED';
const prefix='/sharedInteractives/'+app+'/currentSession', queue=app+':pendingResults';
const ns='demo-find5-'+randomUUID().slice(0,8), teacherCode='FIXTURE-'+randomUUID().slice(0,8).toUpperCase();
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const bank=runInNewContext(html.match(/const TASKS=(\[[\s\S]*?\n\]);/)[1]);
assert.ok(bank.length>=10);
const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/TEACHER_CODE='[^']+'/, 'TEACHER_CODE='+JSON.stringify(teacherCode));
assert.ok(fixture.includes(teacherCode)&&!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const blocked=[], errors=[], posts=[], validates=[], modules=new Map(), confirmed=new Set();
const finishGates=new Map();
const profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'};
let permitB=false, offlineResult='';
const other={eventId:'other-session-event',testId,studentId:'other-session-profile'};
async function db(path=''){
 const r=await fetch(base+prefix+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2000)});
 assert.equal(r.status,200);return r.json();
}
async function until(check,label){
 for(let i=0;i<120;i++){if(await check())return;await sleep(100)}
 throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
// A real loopback document gives Chromium the local address space during a
// network transition; a route-fulfilled document has unknown address space.
const pageServer=createServer((req,res)=>{
 if(req.method!=='GET'||decodeURIComponent(req.url)!=='/testing-hosting/'+entry){res.writeHead(404).end();return}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fixture);
});
let browser;
try{
 pageServer.listen(Number(new URL(origin).port),'127.0.0.1');
 await once(pageServer,'listening');
 await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
 browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function visit(client){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:940},reducedMotion:'reduce'});
  c.setDefaultTimeout(12000);
  modules.set(client,new Set());
  if(client==='teacher'||client==='natural-A'){
   const gate={armed:false,release:null};
   finishGates.set(client,gate);
   await c.routeWebSocket(u=>u.hostname==='127.0.0.1'&&u.port===String(port),socket=>{
    const emulatorSocket=socket.connectToServer();
    socket.onMessage(message=>{
     let frame;
     try{frame=JSON.parse(String(message))}catch{}
     const wire=frame?.d?.b;
     if(gate.armed&&frame?.d?.a==='p'&&wire?.p===prefix+'/state/game'&&wire?.d?.status==='finished'){
      assert.equal(gate.release,null,'unexpected second final write before release');
      gate.release=()=>{gate.armed=false;emulatorSocket.send(message)};
      return;
     }
     emulatorSocket.send(message);
    });
   });
  }

  await c.addInitScript(({port,seed,queue,other,pending})=>{
   window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
   if(seed)Math.random=()=>.99999;
   if(pending&&!localStorage.getItem(queue))localStorage.setItem(queue,JSON.stringify([other]));
  },{port,seed:client==='teacher',pending:['teacher','natural-A'].includes(client),queue,other});
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice('/testing-hosting/'.length));
   const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   if(u.origin===base)return r.continue();
   if(u.origin===origin&&name===entry)return r.continue();
   if(u.origin===origin&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)){
    modules.get(client).add(name);
    return js(name.endsWith('/platform-api.js')?api:await readFile(name));
   }
   if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href)){
    modules.get(client).add('firebase-sdk');
    return js(await readFile(join(deps,u.pathname.split('/').pop())));
   }
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='GET'){
    const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
    assert.match(callback,/^[A-Za-z_]\w*$/);
    assert.equal(u.searchParams.get('action'),'validateStudent');
    validates.push(code);
    if(code==='INVALID')return js(callback+'({"ok":false,"valid":false,"error":"Код не найден"});');
    assert.ok(Object.hasOwn(profiles,code));
    return js(callback+'('+JSON.stringify({ok:true,result:{studentId:'id-'+code,studentName:profiles[code]}})+');');
   }
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='POST'){
    const payload=req.postDataJSON();posts.push({client,payload});
    if(payload.eventId===offlineResult)return r.abort('internetdisconnected');
    if(payload.studentId==='id-PUPILB'&&!permitB)
     return r.fulfill({json:{ok:true,saved:true,eventId:'other-receipt'}});
    if(confirmed.has(payload.eventId))return r.fulfill({json:{ok:true,saved:false,duplicate:true,eventId:payload.eventId}});
    confirmed.add(payload.eventId);
    return r.fulfill({json:{ok:true,saved:false,keptBest:true,eventId:payload.eventId}});
   }
   if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
   if(!['fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net'].includes(u.hostname))
    blocked.push(u.origin===origin?u.pathname:u.hostname);
   return r.abort();
  });
  const p=await c.newPage();
  p.on('pageerror',e=>{errors.push(client+': '+e.message);console.error(client,e.message)});
  p.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))blocked.push('websocket')});
  await p.goto(root+entry);
  return p;
 }
 const button=(p,name)=>p.locator('#lessonModalActions').getByRole('button',{name,exact:true});
 const storage=p=>p.evaluate(queue=>JSON.parse(localStorage.getItem(queue)||'[]'),queue);
 async function teacherGate(p){
  await p.locator('#lessonLauncher').click();
  await button(p,'Учитель').click();
  await p.locator('#teacherCode').fill(teacherCode);
  await button(p,'Продолжить').click();
 }
 async function studentGate(p,code){
  await p.locator('#lessonLauncher').click();
  await button(p,'Ученик').click();
  await p.locator('#studentCode').fill(code);
  await button(p,'Подключиться').click();
 }
 const teacher=await visit('teacher');
 assert.equal(modules.get('teacher').size,0,'idle page loaded lesson modules');
 assert.deepEqual(await storage(teacher),[other]);
 assert.equal(posts.length,0);
 await teacherGate(teacher);
 assert.equal(modules.get('teacher').size,0,'teacher decision read the provider early');
 assert.equal(await db(),null);

 const a=await visit('A'), b=await visit('B');
 await studentGate(a,'PUPILA');
 await a.getByText('Ожидание учителя',{exact:true}).waitFor();
 assert.equal(posts.length,0);
 assert.deepEqual(validates,[]);
 await button(teacher,'Новая игра').click();
 await button(teacher,'2 ученика').click();
 const state=()=>db('/state/game');
 await until(async()=>Object.values((await state())?.players||{}).some(p=>p.name===profiles.PUPILA&&p.verified),'waiter automatically joins original room');
 await studentGate(b,'INVALID');
 await until(async()=>Object.values((await state())?.players||{}).some(p=>p.studentCode==='INVALID'&&p.verificationStatus==='invalid'),'an invalid response stops verification without removing the seat');
 assert.deepEqual(validates,['PUPILA','INVALID']);
 await b.locator('#switchStudentBtn').click();
 await b.locator('#studentCode').fill('PUPILB');
 await button(b,'Подключиться').click();
 await until(async()=>Object.values((await state())?.players||{}).some(p=>p.name===profiles.PUPILB&&p.verified),'replacement pupil joins and verifies');
 assert.deepEqual(validates,['PUPILA','INVALID','PUPILB']);
 const stable=await state();
 assert.equal((await db('/meta')).schemaVersion,3);
 assert.equal((await db('/meta')).appId,app);
 await button(teacher,'Начать игру').click();
 await until(async()=>(await state()).status==='playing','start 20-card paired game');
 const deck=(await state()).deck;
 assert.equal(deck.length,20);
 assert.equal(deck.filter(x=>x.ownerKey==='p1').length,10);
 assert.equal(deck.filter(x=>x.ownerKey==='p2').length,10);
 assert.equal(deck[0].ownerKey,'p1');
 assert.equal(deck[1].ownerKey,'p2');

 await teacher.locator('[data-board-tool="pencil"]').click();
 await teacher.mouse.move(380,420);
 await teacher.mouse.down();
 await teacher.mouse.move(525,455,{steps:10});
 for(const p of [a,b])await p.locator('#boardLayer polyline').first().waitFor({state:'attached'});
 await teacher.mouse.up();
 await until(async()=>Object.values(await db('/pads/strokes')||{}).some(s=>s.done&&s.points.length>1),'sole legacy stroke path');
 assert.ok(await db('/messages/teacherCursor'),'legacy cursor path');
 await teacher.locator('[data-board-tool="cursor"]').click();

 async function play(p,item,{makeWrong=false,moveNext=true}={}){
  const task=bank[item.templateIndex];
  await p.locator('[data-step]:enabled').first().waitFor();
  if(makeWrong){
   const wrong=task.error%4+1;
   await p.locator('[data-step="'+wrong+'"]:enabled').click();
   await p.getByText('Не этот шаг',{exact:true}).waitFor();
   await p.locator('[data-step="'+wrong+'"].wrong-picked:disabled').waitFor();
  }
  await p.locator('[data-step="'+task.error+'"]:enabled').click();
  await p.getByText(makeWrong?'Сбой найден после исправления.':'Точно! Сбой найден с первой попытки.',{exact:true}).waitFor();
  if(moveNext)await p.locator('#nextBtn:enabled').click();
 }
 assert.equal(await db('/state/game/attempts'),null,'Firebase removes cold empty attempt branches');
 await play(a,deck[0],{makeWrong:true});
 await until(async()=>(await state()).index===1,'first turn advances');
 await play(b,deck[1]);
 await until(async()=>(await state()).index===2,'second turn advances');
 const progress=await state();
 assert.equal(progress.stats.p1.completed,1);
 assert.equal(progress.stats.p2.completed,1);
 assert.equal(progress.stats.p1.firstTryCorrect,0);
 assert.equal(progress.stats.p1.wrong,1);
 assert.equal(progress.stats.p2.firstTryCorrect,1);
 await b.context().close();

 async function commitFinish(p,label,action){
  const gate=finishGates.get(label),before=posts.length;
  gate.armed=true;
  await action();
  await until(()=>!!gate.release,label+' final Firebase write held');
  try{
   assert.equal((await state()).status,'playing',label+' server is still playing');
   await sleep(220);
   assert.equal(await p.locator('#stage .result-card').count(),0,label+' must not render an optimistic finish');
   assert.equal(posts.length,before,label+' must not POST a grade before server ACK');
  }finally{gate.release()}
 }
 teacher.once('dialog',d=>d.accept());
 await commitFinish(teacher,'teacher',()=>teacher.locator('#finishEarlyBtn').click());
 await until(async()=>(await state()).submissions?.p1?.status==='saved'&&(await state()).submissions?.p2?.status==='queued','valid receipt saved, wrong receipt queued for disconnected pupil');
 let pending=await storage(teacher);
 assert.ok(pending.some(p=>p.eventId===progress.eventIds.p2));
 assert.deepEqual(pending.find(p=>p.eventId===other.eventId),other);
 for(const {payload} of posts){
  assert.equal(payload.programId,'EGE_MATH');
  assert.equal(payload.action,'submitTest');
  assert.equal(payload.testId,testId);
  assert.equal(payload.scorePercent,payload.studentId==='id-PUPILA'?0:100);
  assert.ok(Object.values(progress.eventIds).includes(payload.eventId));
 }
 const preRestore=posts.filter(x=>x.payload.eventId===progress.eventIds.p1).length;
 permitB=true;
 await teacher.reload();
 await teacherGate(teacher);
 await button(teacher,'Восстановить').click();
 await until(async()=>(await state()).submissions?.p2?.status==='saved','restore replays the same pending event');
 assert.equal((await state()).sessionId,stable.sessionId);
 assert.equal(posts.filter(x=>x.payload.eventId===progress.eventIds.p1).length,preRestore);
 assert.deepEqual(await storage(teacher),[other]);
 assert.ok(confirmed.has(progress.eventIds.p2));
 await a.context().close();
 await teacher.context().close();

 const naturalTeacher=await visit('natural-teacher');
 await teacherGate(naturalTeacher);
 await button(naturalTeacher,'Новая игра').click();
 await button(naturalTeacher,'1 ученик').click();
 await until(async()=>{const g=await state();return g?.status==='lobby'&&g.sessionId!==stable.sessionId},'new single-pupil room');
 const naturalA=await visit('natural-A');
 await studentGate(naturalA,'PUPILA');
 await until(async()=>Object.values((await state())?.players||{}).some(p=>p.name===profiles.PUPILA&&p.verified),'natural pupil verified');
 await button(naturalTeacher,'Начать игру').click();
 await until(async()=>(await state()).status==='playing','start full ten-card game');
 const natural=await state(),lastIndex=natural.deck.length-1;
 assert.equal(natural.deck.length,10);
 for(const [i,t] of natural.deck.entries()){
  await play(naturalA,t,{moveNext:i<lastIndex});
  if(i<lastIndex)await until(async()=>(await state()).index===i+1,'natural turn '+i);
 }
 await naturalTeacher.context().close(); // No teacher fallback can mask the pupil's offline retry.
 const naturalEvent=natural.eventIds.p1;
 offlineResult=naturalEvent;
 await commitFinish(naturalA,'natural-A',()=>naturalA.locator('#nextBtn:enabled').click());
 await until(async()=>(await state()).submissions?.p1?.status==='queued','natural result queued after fetch loses connectivity');
 const attempts=()=>posts.filter(x=>x.payload.eventId===naturalEvent);
 assert.equal(attempts().length,1);
 assert.equal(attempts()[0].client,'natural-A');
 const first=attempts()[0].payload;
 const queued=await storage(naturalA);
 assert.deepEqual(queued.find(p=>p.eventId===naturalEvent),Object.fromEntries(
  Object.entries(first).filter(([k])=>k!=='action'&&k!=='programId')));
 assert.deepEqual(queued.find(p=>p.eventId===other.eventId),other);
 assert.equal(confirmed.has(naturalEvent),false);
 const queuedStatus=(await state()).submissions.p1;
 assert.equal(queuedStatus.status,'queued');
 assert.equal(queuedStatus.eventId,naturalEvent);
 await naturalA.locator('#stage .result-card').waitFor();
 const reloadSentinel=randomUUID();
 await naturalA.evaluate(value=>{window.find5WindowIdentity=value},reloadSentinel);
 await naturalA.context().setOffline(true);
 await naturalA.waitForFunction(()=>navigator.onLine===false);
 assert.equal(attempts().length,1);
 const countBeforeOnline=posts.length;
 offlineResult='';
 await naturalA.context().setOffline(false);
 await naturalA.waitForFunction(()=>navigator.onLine===true);
 await until(async()=>(await state()).submissions?.p1?.status==='saved','same-window online retries the queued natural result');
 const savedStatus=(await state()).submissions.p1;
 assert.equal(savedStatus.eventId,naturalEvent);
 assert.equal(await naturalA.evaluate(()=>window.find5WindowIdentity),reloadSentinel);
 assert.equal(await naturalA.locator('#stage .result-card').count(),1);
 await naturalA.context().setOffline(true);
 await naturalA.waitForFunction(()=>navigator.onLine===false);
 await naturalA.context().setOffline(false);
 await naturalA.waitForFunction(()=>navigator.onLine===true);
 await sleep(250);
 assert.equal(posts.length,countBeforeOnline+1,'only the current pending grade may be replayed, and not again after receipt');
 assert.deepEqual(attempts(),[{client:'natural-A',payload:first},{client:'natural-A',payload:first}]);
 assert.deepEqual((await state()).submissions.p1,savedStatus,'the existing saved status must not be rewritten');
 assert.deepEqual(await storage(naturalA),[other]);
 const final=await state(),naturalResult=first;
 assert.equal(final.sessionId,natural.sessionId);
 assert.ok(!final.early);
 assert.equal(final.stats.p1.completed,10);
 assert.equal(naturalResult?.maxScore,10);
 assert.equal(naturalResult?.scorePercent,100);
 assert.ok(confirmed.has(natural.eventIds.p1));
 assert.deepEqual(blocked,[]);
 assert.deepEqual(errors,[]);
 console.log('PASS EGE 5 find: lazy room, waiting/invalid/replaced pupil, paired first-try scoring and original ink/cursor, committed-only early and natural finishes, wrong receipt, explicit restore and same-window online retry of the exact old event; one saved status and no unrelated queue sweep.');
}finally{
 await browser?.close();
 pageServer.close();
 emulator.kill('SIGTERM');
}
