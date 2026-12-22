import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2];assert(deps,'Pinned Firebase fixture directory is required');
const file='EGA/1/собери79.html',raw=await readFile(file,'utf8'),prefix='/testing-hosting/';
const sha=value=>createHash('sha256').update(value).digest('hex');
assert.equal(sha(raw.slice(0,raw.indexOf('  <script type="module">'))),'675b2beb053c782b0641b4497bb8b6322881368b372cf6c101bb81166753a060');
const course=raw.slice(raw.indexOf('  const Z='),raw.indexOf('\nfunction playerKey('));
const payloadBuilder=raw.slice(raw.indexOf('function resultPayload('),raw.indexOf('\nfunction matchingResult('));
assert.equal(sha(course),'e95eba8ac55140acfcb96890a6c63ac6345cb987cc5e8c170c993ad4db5b5c19');
assert.equal(sha(payloadBuilder),'e3c24f6f573cd9a5ce10fbfcdeadd42d2dda00636bdaf07354d43b0a45bc9c94');
assert(raw.includes("drawing=realtime.createDrawing({path:'state/strokes'})"));
assert(!raw.includes('www.gstatic.com/firebasejs')&&!raw.includes('script.google.com'));

const appId='ege-task01-madagascar-jungle-court-ch7-9-v2',room='sharedInteractives/'+appId+'/currentSession';
const testId='EGE-01-MADAGASCAR-JUNGLE-COURT-ERROR-CH7-9-V2',queueKey=appId+':pendingTestResults';
const project='demo-ega1-court-'+randomUUID().slice(0,8),teacherCode='FICTION-COURT-'+randomUUID();
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE='[^']+';/,'const TEACHER_CODE='+JSON.stringify(teacherCode)+';');
assert(!fixture.includes('.firebasedatabase.app')&&!fixture.includes('script.google.com')&&fixture.includes(teacherCode));
const posts=[],auth=[],requests=[],errors=[],unexpected=[],accepted=new Map();
const profiles={PUPILA:{studentId:'court-fiction-a',fullName:'Альфа Суд',active:true},
 PUPILB:{studentId:'court-fiction-b',studentName:'Бета Суд'},PUPILS:{id:'court-fiction-s',name:'Соло Суд'}};
const legacyPayload={action:'submitTest',eventId:'legacy-court-exact-row',testId,studentId:'court-fiction-old',
  testDate:'2026-03-08',score:4,maxScore:5,scorePercent:80,taskNumber:1,schemaVersion:2};
let refused='',host;
const json=(response,value)=>response.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'}).end(JSON.stringify(value));
const server=createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,'http://127.0.0.1'),path=decodeURIComponent(u.pathname.slice(prefix.length));
    if(u.pathname==='/result'&&req.method==='POST'){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const payload=JSON.parse(Buffer.concat(chunks).toString());posts.push(payload);
      assert.equal(req.headers['content-type'].toLowerCase(),'text/plain;charset=utf-8');
      assert.equal(payload.testId,testId);
      if(payload.eventId===refused)return json(res,{ok:true,eventId:'other-receipt'});
      if(!accepted.has(payload.eventId))accepted.set(payload.eventId,payload);
      return json(res,{ok:true,saved:true,eventId:payload.eventId});
    }
    if(u.pathname==='/result'&&req.method==='GET'){
      assert.equal(u.searchParams.get('action'),'validateStudent');
      const code=u.searchParams.get('code'),cb=u.searchParams.get('callback');
      assert.match(cb,/^egeValidate_\d+_\w+$/);
      assert(Object.hasOwn(profiles,code));auth.push(code);
      const result=code==='PUPILB'?{ok:true,data:profiles[code]}:{ok:true,student:profiles[code]};
      return res.writeHead(200,{'Content-Type':'text/javascript','Access-Control-Allow-Origin':'*'}).end(cb+'('+JSON.stringify(result)+');');
    }
    if(u.pathname==='/left')return res.writeHead(200,{'Content-Type':'text/html'}).end('<p>Фикстура выхода</p>');
    if(u.pathname.startsWith(prefix)&&path===file)return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':
      "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*"}).end(fixture);
    if(u.pathname.startsWith(prefix)&&/^shared\/interactive\/v1\/[\w.-]+\.js$/.test(path)){
      requests.push(path);
      let body=await readFile(path,'utf8');
      if(path.endsWith('/platform-api.js')){
        body=body.replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+host+"/result'");
        assert(body.includes(host+'/result')&&!body.includes('https://script.google.com/'));
      }
      return res.writeHead(200,{'Content-Type':'text/javascript','Access-Control-Allow-Origin':'*'}).end(body);
    }
    return res.writeHead(u.pathname==='/favicon.ico'?204:404).end();
  }catch(error){errors.push(String(error));return res.writeHead(500).end();}
});
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
host='http://127.0.0.1:'+server.address().port;
const reservation=createServer();
await new Promise((ok,reject)=>reservation.once('error',reject).listen(0,'127.0.0.1',ok));
const port=reservation.address().port;
await new Promise(ok=>reservation.close(ok));
const base='http://127.0.0.1:'+port;
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
const temp=await mkdtemp(join(tmpdir(),'ega1-court-fixture-'));
const standalone=join(temp,'solo.html');await writeFile(standalone,fixture);
async function db(suffix=''){
 const r=await fetch(base+'/'+room+suffix+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
 assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
 for(let i=0;i<160;i++){const value=await fn();if(value)return value;await delay(80)}
 throw Error('Timed out: '+label);
}
let browser;
try{
 await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
 browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
   args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function visit(client,{legacy=false,disk=false}={}){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk,timezoneId:'Europe/Moscow'});
  c.setDefaultTimeout(11000);
  await c.addInitScript(({port,legacy,key,payload})=>{
    window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
    if(legacy&&!localStorage.getItem('fixture-legacy-set')){
      localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([{payload,playerKey:'fiction-p-old'}]));
    }
  },{port,legacy,key:queueKey,payload:legacyPayload});
  await c.route(/^https?:\/\//,async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===host||u.origin===base)return route.continue();
    if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
      return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(deps,u.pathname.split('/').pop()))});
    if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname)&&!['image','media'].includes(req.resourceType()))unexpected.push(u.hostname+u.pathname);
    return route.abort();
  });
  const page=await c.newPage();page.on('pageerror',err=>errors.push(client+': '+err.message));
  page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
  page.on('dialog',d=>d.accept());
  await page.goto(disk?pathToFileURL(standalone).href:host+prefix+encodeURI(file));
  return page;
 }
 async function teacherLogin(page,code=teacherCode){
  await page.locator('#lessonJoinBtn').press('Enter');await page.locator('#teacherRoleBtn').press('Enter');
  await page.locator('#teacherCodeInput').fill(code);await page.locator('#teacherCodeInput').press('Enter');
 }
 async function studentLogin(page,code=null){
  await page.locator('#lessonJoinBtn').press('Enter');await page.locator('#studentRoleBtn').press('Enter');
  if(code){await page.locator('#studentCodeInput').fill(code);await page.locator('#studentCodeInput').press('Enter')}
  else await page.locator('#savedStudentBtn').press('Enter');
 }
 async function ready(page){await page.locator('#hostStartBtn:enabled').waitFor()}
 async function drawStroke(teacher,observers){
  await teacher.locator('[data-board-tool="pencil"]').press('Enter');
  await teacher.locator('#boardColor').fill('#2563eb');
  await teacher.locator('#boardWidth').fill('10');
  const bounds=await teacher.locator('#sharedBoard').boundingBox();assert(bounds);
  const x=bounds.x+bounds.width*.38,y=bounds.y+Math.min(280,bounds.height*.3);
  await teacher.mouse.move(x,y);await teacher.mouse.down();
  await teacher.mouse.move(x+92,y+24,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.color==='#2563eb'&&s.width===10),'single styled stroke');
  for(const p of observers)await p.locator('#sharedBoard polyline[stroke="#2563eb"][stroke-width="22"]').waitFor({state:'attached'});
 }
 async function playCase(p,pk,{wrong=false,observer=null,teacher=null}={}){
  const before=await game(),i=before.index,t=before.deck[i];
  assert.equal(before.turnKey,pk);assert([7,8,9].includes(t.c));assert(t.steps.length>=3);
  await p.getByText(t.text,{exact:true}).waitFor();
  await p.locator('.drawing svg').waitFor({state:'attached'});
  if(observer){await observer.getByText(t.text,{exact:true}).waitFor();assert.equal(await observer.locator('.step:enabled').count(),0)}
  if(teacher){await teacher.getByText(t.text,{exact:true}).waitFor();assert.equal(await teacher.locator('.step:enabled').count(),0)}
  if(wrong){
   const wrongIndex=t.wrong===0?1:0;
   await p.locator('.step[data-i="'+wrongIndex+'"]:enabled').click();
   await p.locator('.step[data-i="'+wrongIndex+'"].wrong-pick[disabled]').waitFor();
   await until(async()=>{const g=await game();return g.index===i&&g.turnKey===pk&&g.attempts?.[pk]?.[i]?.tries===1&&!g.taskResolved},'incorrect pick holds turn');
   assert.equal(await p.locator('#nextBtn').count(),0);
  }
  await p.locator('.step[data-i="'+t.wrong+'"]:enabled').click();
  await p.getByRole('heading',{name:'Ошибка на шаге '+(t.wrong+1),exact:true}).waitFor();
  await p.getByText(t.explain,{exact:true}).waitFor();
  const after=await until(async()=>{const g=await game();return g.index===i&&g.taskResolved?g:null},'case resolved '+i);
  assert.equal(after.results[i].clean,!wrong);
  if(observer)assert.equal(await observer.locator('#nextBtn').count(),0);
  return after;
 }
 const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
 assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
 const old=await visit('old browser',{legacy:true});
 await until(()=>accepted.has(legacyPayload.eventId),'historical nested outbox');
 assert.deepEqual(posts,[legacyPayload]);await old.waitForFunction(k=>localStorage.getItem(k)==='[]',queueKey);
 await old.context().close();assert.equal(await db(),null);

 await studentLogin(a,'PUPILA');
 await a.getByRole('heading',{name:'Учитель ещё не открыл суд',exact:true}).waitFor();
 assert.equal(await db(),null);
 await teacherLogin(teacher,'WRONG-FIXTURE');
 await teacher.getByText('Неверный код учителя',{exact:true}).waitFor();assert.equal(await db(),null);
 await teacher.locator('#teacherCodeInput').fill(teacherCode);await teacher.locator('#teacherCodeInput').press('Enter');
 await teacher.locator('#newBtn').press('Enter');await teacher.locator('[data-limit="2"]').press('Enter');
 await until(async()=> (await game())?.playerOrder?.length===1,'first waited pupil joins');
 await teacher.locator('#hostStartBtn:disabled').waitFor();
 await studentLogin(b,'PUPILB');
 const verified=await until(async()=>{
  const g=await game(),players=Object.values(g?.players||{});
  return players.length===2&&players.some(p=>p.verifiedStudentId==='court-fiction-a'&&p.name==='Альфа Суд')&&
    players.some(p=>p.verifiedStudentId==='court-fiction-b'&&p.name==='Бета Суд')?g:null;
 },'both pupils verified');
 const [pa,pb]=verified.playerOrder,roomId=verified.sessionId;
 assert.deepEqual(verified.playerOrder.map(k=>verified.players[k].code),['PUPILA','PUPILB']);
 assert.deepEqual(auth,['PUPILA','PUPILB']);
 await ready(teacher);await teacher.locator('#hostStartBtn:enabled').press('Enter');
 const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
 assert.equal((await db('/state')).schemaVersion,2);
 assert.equal(started.deck.length,20);
 assert.equal(new Set(started.deck.map(t=>t.c)).size,3);
 let refusedPayload;
 for(let i=0;i<20;i++){
  const g=await game(),player=i%2===0?a:b,other=player===a?b:a,key=i%2===0?pa:pb;
  assert.equal(g.turnKey,key);assert.equal(g.index,i);
  if(i===19)await drawStroke(teacher,[a,b]);
  const after=await playCase(player,key,{wrong:i===0,observer:other,teacher});
  if(i===19){assert.equal(after.stats[pa].completed,10);assert.equal(after.stats[pb].completed,10);refused=after.eventIds[pa]}
  await player.locator('#nextBtn:enabled').click();
  if(i<19)await until(async()=> (await game()).index===i+1,'next case '+i);
 }
 await until(async()=>{const g=await game();return g.submissions?.[pa]?.status==='queued'&&g.submissions?.[pb]?.status==='saved'},'pair results queued and saved');
 refusedPayload=posts.find(p=>p.eventId===refused);const other=accepted.get(started.eventIds[pb]);
 assert(refusedPayload&&other);
 for(const [p,id,name,code,count,score,percent,tries] of [[refusedPayload,'court-fiction-a','Альфа Суд','PUPILA',10,9,90,11],[other,'court-fiction-b','Бета Суд','PUPILB',10,10,100,10]]){
  assert.equal(p.action,'submitTest');assert.equal(p.programId,'EGE_MATH');assert.equal(p.testId,testId);assert.equal(p.studentId,id);
  assert.equal(p.studentName,name);assert.equal(p.studentCode,code);assert.equal(p.answeredCount,count);
  assert.equal(p.score,score);assert.equal(p.maxScore,count);assert.equal(p.scorePercent,percent);assert.equal(p.attemptCount,tries);
  assert.equal(p.mode,'two');assert.equal(p.studentMode,2);assert.equal(p.taskNumber,1);assert.equal(p.schemaVersion,2);
  assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);assert(Date.parse(p.finishedAt)>=Date.parse(p.startedAt));
 }
 const rejectedId=refused;refused='';
 await a.reload();await until(async()=>accepted.has(rejectedId)&&(await game()).submissions?.[pa]?.status==='saved','same event retry and matching room receipt');
 assert.deepEqual(posts.filter(p=>p.eventId===rejectedId),[refusedPayload,refusedPayload]);
 await a.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
 await studentLogin(a);await a.getByRole('heading',{name:'Вердикты вынесены'}).waitFor();
 assert.equal((await game()).eventIds[pa],started.eventIds[pa]);assert.equal(auth.filter(code=>code==='PUPILA').length,1);
 assert.equal(posts.filter(p=>p.eventId===started.eventIds[pb]).length,1);
 console.log('PASS pair: all 20 real cases in 3 chapters, alternating 10 each, 90% and 100%, original outbox and exact retry');

 await teacher.reload();await teacherLogin(teacher);await teacher.locator('#continueBtn').press('Enter');
 await teacher.getByRole('heading',{name:'Вердикты вынесены'}).waitFor();
 assert.equal((await game()).sessionId,roomId);
 await teacher.locator('#sharedBoard polyline[stroke="#2563eb"]').waitFor({state:'attached'});
 await teacher.locator('#boardClear').press('Enter');
 await until(async()=>await db('/state/strokes')===null,'teacher clears restored board');
 await a.context().close();await b.context().close();
 await teacher.locator('#hostNewBtn').click();await teacher.locator('[data-limit="1"]').click();
 const newer=await until(async()=>{const g=await game();return g?.sessionId&&g.sessionId!==roomId?g:null},'fresh one-pupil room');
 assert.equal(newer.studentLimit,1);assert.equal(newer.deck.length,10);
 const solo=await visit('solo');await studentLogin(solo,'PUPILS');
 await until(async()=>{const g=await game();return g.players?.[g.playerOrder[0]]?.verifiedStudentId==='court-fiction-s'},'single pupil verified');
 await ready(teacher);await teacher.locator('#hostStartBtn:enabled').press('Enter');
 const one=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo lesson starts');
 const p1=one.turnKey;
 await playCase(solo,p1,{wrong:true});await solo.locator('#nextBtn').click();
 await until(async()=>(await game()).index===1,'second solo case');await playCase(solo,p1);
 const beforeExit=posts.length;
 await solo.goto(host+'/left');
 await until(()=>posts.length>beforeExit,'real page exit result');
 const partial=posts.find(p=>p.eventId===one.eventIds[p1]);
 assert(partial?.partial);assert.equal(partial.score,1);assert.equal(partial.maxScore,2);assert.equal(partial.scorePercent,50);assert.equal(partial.mode,'one');
 assert.equal(posts.filter(p=>p.eventId===one.eventIds[p1]).length,1);
 await solo.waitForFunction(({key,id})=>JSON.parse(localStorage.getItem(key)||'[]').some(row=>row.payload?.eventId===id),{key:queueKey,id:one.eventIds[p1]});
 const preDisk=requests.length,disk=await visit('disk',{disk:true});
 await disk.getByRole('heading',{name:'Найди ошибку',exact:true}).waitFor();
 assert.equal(requests.length,preDisk,'standalone landing should not load remote modules until explicitly connecting');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 console.log('PASS single: preserved 10-case deck, partial on exit, board restore/clear and offline standalone landing');
}finally{
 await browser?.close();
 if(emulator.exitCode===null){emulator.kill('SIGTERM');await once(emulator,'exit')}
 await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true});
}
