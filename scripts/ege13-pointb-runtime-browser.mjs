import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {chromium} from 'playwright';

const deps=process.argv[2], port=19053, entry='EGA/13/пунктб.html';
const origin='http://127.0.0.1:8753', base='http://127.0.0.1:'+port, hosted='https://arthur200014.github.io';
const root=origin+'/testing-hosting/', app='ege13-pointb-interval-dispatch-10-select-v23', testId='EGE-13-POINTB-INTERVALS-RANDOM-10-SELECT-V23';
const prefix='/sharedInteractives/'+app+'/currentSession', queue=app+':pendingTestResults';
const ns='demo-pointb-'+randomUUID().slice(0,8),teacherCode='FIXTURE-'+randomUUID();
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const bank=runInNewContext(html.match(/const TASKS=(\[[\s\S]*?\]\.map\(\(t,i\)=>\(\{\.\.\.t,id:'pb'\+\(i\+1\)\}\)\));/)[1]);
assert.equal(bank.length,10);
const fixture=html.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/TEACHER_CODE_HASH='[a-f0-9]+'/,'TEACHER_CODE_HASH='+JSON.stringify(createHash('sha256').update(teacherCode).digest('hex')));
assert.ok(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
 .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const pageServer=createServer((req,res)=>{
 if(req.method!=='GET'||decodeURIComponent(req.url)!=='/testing-hosting/'+entry){res.writeHead(404).end();return}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fixture);
});
const blocked=[],errors=[],posts=[],profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'},validates=[],gates=new Map(),traffic=new Map();
const other={eventId:'other-event',testId:'UNRELATED',studentCode:'FIXTURE-OLD'};
let rejectEvent='';
async function db(path=''){
 const r=await fetch(base+prefix+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2000)});
 assert.equal(r.status,200);return r.json();
}
const state=()=>db('/state/game');
async function putRoom(value){
 const r=await fetch(base+prefix+'.json?ns='+ns,{method:'PUT',body:JSON.stringify(value),signal:AbortSignal.timeout(2000)});
 assert.equal(r.status,200);await r.json();
}
async function until(check,label){
 for(let i=0;i<140;i++){if(await check())return;await sleep(75)}
 throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser,dir;
try{
 pageServer.listen(Number(new URL(origin).port),'127.0.0.1');await once(pageServer,'listening');
 await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
 browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function visit(client,target=root+entry){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:940},reducedMotion:'reduce'});
  context.setDefaultTimeout(12000);traffic.set(client,[]);
  if(['teacher','natural-A'].includes(client)){
   const gate={armed:false,mode:'finish',release:null,ack:null,requestId:null};gates.set(client,gate);
   await context.routeWebSocket(u=>u.hostname==='127.0.0.1'&&u.port===String(port),socket=>{
    const emulatorSocket=socket.connectToServer();
    const frame=message=>{try{return JSON.parse(String(message))}catch{return null}};
    socket.onMessage(message=>{
     const m=frame(message),wire=m?.d?.b,g=wire?.d?.game;
     const match=gate.mode==='finish'?g?.status==='finished':g?.submissions?.player1?.status==='saved';
     if(gate.armed&&m?.d?.a==='p'&&wire?.p===prefix+'/state'&&match){
      assert.equal(gate.release,null);gate.requestId=m.d.r;
      gate.release=()=>{gate.armed=false;emulatorSocket.send(message)};return;
     }
     emulatorSocket.send(message);
    });
    emulatorSocket.onMessage(message=>{
     const m=frame(message);if(gate.requestId!==null&&m?.d?.r===gate.requestId)gate.ack=m?.d?.b?.s;
     socket.send(message);
    });
   });
  }
  await context.addInitScript(({port,queue,other,seed})=>{
   window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
   if(seed&&!localStorage.getItem(queue))localStorage.setItem(queue,JSON.stringify([other]));
  },{port,queue,other,seed:['teacher','natural-A'].includes(client)});
  await context.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice('/testing-hosting/'.length));
   const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   if(u.protocol==='file:')return u.href===target?r.continue():r.abort();
   traffic.get(client).push(u.href);
   if(u.origin===base)return r.continue();
   if(u.origin===origin&&name===entry)return r.continue();
   if((u.origin===origin||u.origin===hosted)&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name))
    return js(name.endsWith('/platform-api.js')?api:await readFile(name));
   if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
    return js(await readFile(join(deps,u.pathname.split('/').pop())));
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='GET'){
    const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
    assert.match(callback,/^egeValidate_\d+_/);assert.equal(u.searchParams.get('action'),'validateStudent');assert.equal(u.searchParams.has('_'),false);
    validates.push(code);
    if(code==='INVALID')return js(callback+'({"ok":false,"valid":false,"message":"Код не найден"});');
    assert.ok(Object.hasOwn(profiles,code));return js(callback+'('+JSON.stringify({ok:true,data:{student:{id:'id-'+code,name:profiles[code]}}})+');');
   }
   if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='POST'){
    const p=req.postDataJSON();posts.push({client,p});
    assert.equal(p.action,'submitTest');assert.equal(p.programId,'EGE_MATH');assert.equal(p.testId,testId);
    if(p.eventId===rejectEvent)return r.fulfill({json:{ok:true,saved:true,eventId:'unrelated-receipt'}});
    return r.fulfill({json:{ok:true,saved:false,keptBest:true,eventId:p.eventId}});
   }
   if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
   if(!['fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net'].includes(u.hostname))blocked.push(u.origin===origin?u.pathname:u.hostname);
   return r.abort();
  });
  const p=await context.newPage();
  p.on('pageerror',e=>{errors.push(client+': '+e.message);console.error(client,e.message)});
  p.on('websocket',ws=>{traffic.get(client).push(ws.url());if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))blocked.push('websocket')});
  await p.goto(target);return p;
 }
 const store=p=>p.evaluate(queue=>JSON.parse(localStorage.getItem(queue)||'[]'),queue);
 async function teacherGate(p){
  await p.locator('#lessonLauncher').click();await p.locator('#roleTeacher').click();
  await p.locator('#teacherCode').fill(teacherCode);await p.locator('#teacherLoginBtn').click();
  await p.locator('#teacherChoiceStep:not(.hidden)').waitFor();
 }
 async function teacherNew(p,limit){await p.locator('#newGameChoiceBtn').click();await p.locator(`#modeStep [data-mode="${limit}"]`).click()}
 async function studentGate(p,code,existing=false){
  if(!existing){await p.locator('#lessonLauncher').click();await p.locator('#roleStudent').click()}
  await p.locator('#studentCode').fill(code);await p.locator('#studentConnectBtn').click();
 }
 function arm(client,mode='finish'){
  const gate=gates.get(client);Object.assign(gate,{armed:true,release:null,ack:null,mode,requestId:null});return gate;
 }
 async function holdFinish(page,client,action){
  const gate=arm(client),count=posts.length;await action();
  await until(()=>!!gate.release,'final operation held for '+client);
  try{
   assert.equal((await state()).status,'running');await sleep(150);
   assert.equal(await page.locator('#resultScreen:not(.hidden)').count(),0,'no optimistic result');
   assert.equal(posts.length,count,'no POST before Firebase acknowledges the finish');
  }finally{gate.release()}
 }
 const t=await visit('teacher');
 assert.ok(!traffic.get('teacher').some(u=>/shared\/interactive|firebasejs|\/validate/.test(u)));
 assert.deepEqual(await store(t),[other]);
 await teacherGate(t);assert.equal(await db(),null);assert.ok(!traffic.get('teacher').some(u=>/shared\/interactive|firebasejs|\/validate/.test(u)));
 const a=await visit('A'),b=await visit('B');
 await studentGate(a,'PUPILA');await a.locator('#studentMessage').filter({hasText:'Ждём'}).waitFor();
 await teacherNew(t,2);
 await until(async()=>(await state())?.players?.player1?.name===profiles.PUPILA,'waiting pupil verifies');
 await studentGate(b,'INVALID');await b.locator('#sessionStatus').filter({hasText:'код не найден'}).waitFor();
 await b.locator('#changeStudentBtn').click();await studentGate(b,'PUPILB',true);
 await until(async()=>(await state())?.players?.player2?.name===profiles.PUPILB,'switched pupil verifies');
 assert.deepEqual(validates,['PUPILA','INVALID','PUPILB']);
 const meta=await db('/meta');assert.equal(meta.APP_ID,app);assert.equal(meta.schemaVersion,23);
 await t.locator('#startSharedBtn:enabled').click();
 await until(async()=>(await state()).status==='running','paired lesson started');
 const paired=await state();assert.equal(paired.deck.length,20);
 assert.deepEqual(paired.deck.slice(0,2).map(d=>d.playerKey),['player1','player2']);
 assert.ok(await b.locator('#checkBtn').isDisabled());

 await t.locator('[data-tool="pencil"]').click();
 const box=await t.locator('#boardSvg').boundingBox();
 await t.mouse.move(box.x+box.width*.15,box.y+box.height*.16);await t.mouse.down();
 await t.mouse.move(box.x+box.width*.3,box.y+box.height*.2,{steps:10});
 for(const peer of [a,b])await peer.locator('#boardSvg path[data-stroke-id]').first().waitFor({state:'attached'});
 await t.mouse.up();
 await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.points.length>1),'legacy strokes retained');
 await t.locator('[data-tool="cursor"]').click();
 await t.locator('#boardSvg').dispatchEvent('pointermove',{clientX:240,clientY:200});
 await until(async()=>!!await db('/messages/teacherCursor'),'legacy cursor retained');

 const norm=v=>((v%2)+2)%2;
 async function play(p,item,{wrong=false,next=true}={}){
  const q=bank.find(x=>x.id===item.questionId);assert.ok(q);
  const work=async()=>((await state()).attempts?.[item.playerKey]?.[String(item.playerTaskNo)]?.work||{});
  const clickWork=async (selector,check)=>{await p.locator(selector).click();await until(async()=>check(await work()),selector)};
  const clickMarker=(which,closed)=>clickWork(`[data-marker="${which}"][data-closed="${closed}"]`,w=>w[which+'Closed']===closed);
  async function clickAngle(which,radians){
   const radiansOnCircle=norm(radians);
   // Full-turn intervals put both endpoints at the same physical point.
   const angle=await p.locator('#circleBox .candidate').evaluateAll((nodes,value)=>nodes
    .map(node=>node.dataset.angle).filter(angle=>Math.abs(Number(angle)-value)<1e-6).at(-1),radiansOnCircle);
   assert.notEqual(angle,undefined);
   await clickWork(`#circleBox [data-angle="${angle}"]`,w=>typeof w[which]==='number'&&Math.abs(w[which]-radiansOnCircle)<1e-6);
  }
  await p.locator('#checkBtn:enabled').waitFor();
  await clickAngle('start',q.left);
  await clickWork('#modeRow [data-mode="end"]',w=>w.mode==='end');
  await clickAngle('end',q.right);
  await clickMarker('start',wrong?!q.leftClosed:q.leftClosed);await clickMarker('end',q.rightClosed);
  await clickWork(`[data-arc="${q.arc}"]`,w=>w.arc===q.arc);
  for(const root of q.roots)await clickWork(`[data-root-value="${root}"]`,w=>w.roots?.includes(root));
  await p.locator('#checkBtn:enabled').click();
  if(wrong){
   await p.locator('#startMarkCheckBlock.check-error').waitFor();
   assert.ok(!(await p.locator('#taskFeedback').innerText()).includes(q.roots[0]+'π'));
   await clickMarker('start',q.leftClosed);await p.locator('#checkBtn:enabled').click();
  }
  await p.locator('#nextBtn:visible:enabled').waitFor();
  if(next)await p.locator('#nextBtn').click();
 }
 await play(a,paired.deck[0],{wrong:true});await until(async()=>(await state()).index===1,'first paired turn');
 await play(b,paired.deck[1]);await until(async()=>(await state()).index===2,'second paired turn');
 const played=await state();assert.equal(played.stats.player1.score,0);assert.equal(played.stats.player2.score,1);
 await b.context().close(); // first-try completed work may be queued on legacy exit; teacher remains responsible for final status.
 await holdFinish(t,'teacher',()=>t.locator('#finishLessonBtn').click());
 await until(async()=>{const g=await state();return g.submissions?.player1?.status==='saved'&&g.submissions?.player2?.status==='saved'},'student and teacher backup accepted');
 assert.equal((await state()).submissions.player2.by,'teacher');
 const grade=key=>posts.filter(x=>x.p.eventId===played.eventIds[key]);
 assert.ok(grade('player1').some(x=>x.p.scorePercent===0&&x.p.maxScore===1));
 assert.ok(grade('player2').some(x=>x.client==='teacher'&&x.p.scorePercent===100&&x.p.maxScore===1));
 await t.locator('#reviewBtn').click();await t.locator('#reviewDialog[open] .solution').first().waitFor();await t.locator('#closeReview').click();
 await a.context().close();await t.context().close();

 const teacher=await visit('new-teacher');await teacherGate(teacher);await teacherNew(teacher,1);
 await until(async()=>{const g=await state();return g.status==='lobby'&&g.sessionId!==paired.sessionId},'new solo room');
 const n=await visit('natural-A');await studentGate(n,'PUPILA');
 await until(async()=>(await state())?.players?.player1?.name===profiles.PUPILA,'solo pupil verified');
 await teacher.locator('#startSharedBtn:enabled').click();await until(async()=>(await state()).status==='running','solo started');
 const natural=await state(),event=natural.eventIds.player1;rejectEvent=event;
 assert.equal(natural.deck.length,10);await teacher.context().close();
 for(const [i,t] of natural.deck.entries()){
  await play(n,t,{next:i<natural.deck.length-1});
  if(i<natural.deck.length-1)await until(async()=>(await state()).index===i+1,'solo turn '+i);
 }
 await holdFinish(n,'natural-A',()=>n.locator('#nextBtn').click());
 await until(async()=>(await state()).submissions?.player1?.status==='queued','wrong receipt did not confirm');
 const pp=()=>posts.filter(x=>x.p.eventId===event);
 const p=pp()[0].p;
 assert.equal(p.score,10);assert.equal(p.maxScore,10);assert.equal(p.scorePercent,100);
 assert.deepEqual(await store(n),[other,p]);
 const token=randomUUID();await n.evaluate(token=>window.pointBWindow=token,token);
 await n.context().setOffline(true);await n.waitForFunction(()=>navigator.onLine===false);
 rejectEvent='';await n.context().setOffline(false);await n.waitForFunction(()=>navigator.onLine===true);
 await until(async()=>(await state()).submissions?.player1?.status==='saved','same-window online keeps the exact pending ID');
 assert.equal(await n.evaluate(()=>window.pointBWindow),token);
 const final=await db('/state');assert.deepEqual(pp().map(x=>x.p),[p,p]);assert.deepEqual(await store(n),[other]);
 await n.context().setOffline(true);await n.waitForFunction(()=>navigator.onLine===false);
 await n.context().setOffline(false);await n.waitForFunction(()=>navigator.onLine===true);
 await sleep(220);assert.equal(pp().length,2);assert.deepEqual((await state()).submissions,final.game.submissions);
 await n.context().close();

 dir=await mkdtemp(join(tmpdir(),'pointb-download-'));const saved=join(dir,'pointb.html');await writeFile(saved,fixture);
 const downloaded=await visit('downloaded',pathToFileURL(saved).href);
 assert.ok(!traffic.get('downloaded').some(u=>/shared\/interactive|firebasejs|\/validate/.test(u)));
 await teacherGate(downloaded);await downloaded.locator('#restoreBtn').click();
 await downloaded.locator('#resultScreen:not(.hidden)').waitFor();
 assert.equal((await state()).sessionId,natural.sessionId);
 assert.ok(traffic.get('downloaded').includes(hosted+'/testing-hosting/shared/interactive/v1/interactive-lesson-runtime.js'));
 await downloaded.context().close();
 const raceTeacher=await visit('teacher');await teacherGate(raceTeacher);
 const seed=()=>{
  const st=structuredClone(final);Object.assign(st.game,{sessionId:randomUUID(),finishedAt:0,status:'running',index:0,turnKey:'player1',awaitingNext:false,eventIds:{player1:randomUUID()},submissions:{}});
  st.ui.screen='game';delete st.game.feedback;
  return {meta:{...meta,sessionId:st.game.sessionId},state:st};
 };
 await putRoom(seed());await raceTeacher.locator('#restoreBtn').click();
 const count=posts.length;
 for(const replacement of [seed(),null]){
  const gate=arm('teacher');await raceTeacher.locator('#finishLessonBtn').click();
  await until(()=>!!gate.release,'stale final intercepted');
  try{await putRoom(replacement)}finally{gate.release()}
  await until(()=>gate.ack==='datastale','provider rejected stale write');await sleep(300);
  if(replacement){const g=await state();assert.equal(g.sessionId,replacement.state.game.sessionId);assert.equal(g.status,'running');assert.ok(!g.submissions?.player1);}
  else assert.equal(await db(),null,'a late final must not recreate the deleted room');
 }
 assert.equal(posts.length,count);assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
 console.log('PASS EGE 13 point B: exact old rooms, waiting/switch, pair and 10-task solo, real circle/markers/arcs/root checks, first-try score, live ink, early/natural commits, restore, one queued-event retry, downloaded HTML and stale room rejection.');
}finally{
 await browser?.close();pageServer.close();emulator.kill('SIGTERM');if(dir)await rm(dir,{recursive:true,force:true});
}
