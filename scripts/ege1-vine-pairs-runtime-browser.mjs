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
import {runInNewContext} from 'node:vm';
const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2];assert(deps,'Pinned Firebase fixture directory is required');
const file='EGA/1/formula.html',raw=await readFile(file,'utf8'),prefix='/testing-hosting/';
const sha=value=>createHash('sha256').update(value).digest('hex');
assert.equal(sha(raw.slice(0,raw.indexOf('  <script type="module">'))),'5ac45c4402a3e8ba37571c5bdd33256c5657d19e5592bd2fb8760d4e62d3a868');
const course=raw.slice(raw.indexOf('  const DB=['),raw.indexOf('const DB_BY_ID'));
assert.equal(sha(course),'4eefaf7f2ed0398894a2f173b90e96617c37f0043b188012d75638f7b8a72a92');
assert.match(raw,/drawing=realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs')&&!raw.includes('script.google.com'));
const bank=JSON.parse(runInNewContext(course.slice(0,course.indexOf('  function shuffle'))+'\nJSON.stringify(DB);',{}, {timeout:1000}));
assert.equal(bank.length,32);assert.equal(new Set(bank.map(q=>q.s)).size,9);
const byId=new Map(bank.map(q=>[q.id,q]));

const appId='ege-task01-madagascar-vine-pairs-v2',room='sharedInteractives/'+appId+'/currentSession';
const testId='EGE-01-MADAGASCAR-VINE-PAIRS-15-OF-32',queueKey=appId+':pendingTestResults';
const project='demo-ega1-vines-'+randomUUID().slice(0,8),teacherCode='FICTION-VINES-'+randomUUID();
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE='[^']+';/,'const TEACHER_CODE='+JSON.stringify(teacherCode)+';');
assert(!fixture.includes('.firebasedatabase.app')&&!fixture.includes('script.google.com')&&fixture.includes(teacherCode));
const posts=[],auth=[],requests=[],errors=[],unexpected=[],accepted=new Map();
const profiles={PUPILA:{studentID:'vines-fiction-a',fullName:'Альфа Лианы',active:true},
 PUPILB:{student_id:'vines-fiction-b',studentName:'Бета Лианы'},PUPILS:{id:'vines-fiction-s',name:'Соло Лианы'}};
const legacyPayload={action:'submitTest',eventId:'legacy-vines-exact-row',testId,studentId:'vines-fiction-old',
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
      assert.match(cb,/^egeStudentCallback_\d+_\w+$/);
      assert(Object.hasOwn(profiles,code));auth.push(code);
      const result=code==='PUPILB'?{ok:true,data:profiles[code]}:{ok:true,student:profiles[code]};
      return res.writeHead(200,{'Content-Type':'text/javascript','Access-Control-Allow-Origin':'*'}).end(cb+'('+JSON.stringify(result)+');');
    }
    if(u.pathname==='/left')return res.writeHead(200,{'Content-Type':'text/html'}).end('<p>Фикстура выхода</p>');
    if(u.pathname.startsWith(prefix)&&path===file)return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(fixture);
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
const temp=await mkdtemp(join(tmpdir(),'ega1-vines-fixture-'));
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
  await page.goto(disk?pathToFileURL(standalone).href:host+prefix+file);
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
 async function playPair(p,pk,{wrong=false,observer=null}={}){
  const before=await game(),r=before.rounds[before.roundIndex];
  assert.equal(before.turnKey,pk);assert(r.ids.every(id=>byId.has(id)));
  const id=r.ids.find(k=>!Object.hasOwn(r.matched||{},k));assert(id);
  const a=p.locator('.start-card[data-id="'+id+'"]:enabled'),end=p.locator('.answer-card[data-id="'+id+'"]:enabled');
  assert.equal(await a.locator(':scope > span').last().textContent(),byId.get(id).start);
  if(observer)await observer.locator('.start-card[disabled]').first().waitFor();
  await a.press('Enter');
  await until(async()=> (await game()).selectedId===id,'selected prefix '+id);
  if(wrong){
   const other=r.ids.find(k=>k!==id&&!Object.hasOwn(r.matched||{},k));assert(other);
   await p.locator('.answer-card[data-id="'+other+'"]:enabled').press('Enter');
   await until(async()=>{const g=await game();return g.retryId===id&&g.turnKey===pk},'retry remains on same pupil');
  }
  await end.press('Enter');
  await until(async()=>{const g=await game();return g.rounds[before.roundIndex]?.matched?.[id]?.by===pk},'successful pair '+id);
  await p.locator('[data-vine="'+id+'"]').waitFor({state:'attached'});
 }
 const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
 assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
 const old=await visit('old browser',{legacy:true});
 await until(()=>accepted.has(legacyPayload.eventId),'historical nested outbox');
 assert.deepEqual(posts,[legacyPayload]);await old.waitForFunction(k=>localStorage.getItem(k)==='[]',queueKey);
 await old.context().close();assert.equal(await db(),null);

 await studentLogin(a,'PUPILA');
 await a.getByRole('heading',{name:'Ждём учителя',exact:true}).waitFor();assert.equal(await db(),null);
 await teacherLogin(teacher,'WRONG-FIXTURE');
 await teacher.getByText('Неверный код учителя',{exact:true}).waitFor();assert.equal(await db(),null);
 await teacher.locator('#teacherCodeInput').fill(teacherCode);await teacher.locator('#teacherCodeInput').press('Enter');
 await teacher.locator('#newBtn').press('Enter');await teacher.locator('[data-limit="2"]').press('Enter');
 await until(async()=> (await game())?.playerOrder?.length===1,'first waited pupil joins');
 await studentLogin(b,'PUPILB');
 const verified=await until(async()=>{
  const g=await game(),players=Object.values(g?.players||{});
  return players.length===2&&players.some(p=>p.verifiedStudentId==='vines-fiction-a'&&p.name==='Альфа Лианы')&&
    players.some(p=>p.verifiedStudentId==='vines-fiction-b'&&p.name==='Бета Лианы')?g:null;
 },'both pupils verified');
 const [pa,pb]=verified.playerOrder,roomId=verified.sessionId;
 assert.deepEqual(verified.playerOrder.map(k=>verified.players[k].code),['PUPILA','PUPILB']);
 assert.deepEqual(auth,['PUPILA','PUPILB']);
 await ready(teacher);await teacher.locator('#hostStartBtn:enabled').press('Enter');
 const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
 assert.equal((await db('/state')).schemaVersion,2);
 assert.equal(started.rounds.length,3);assert(started.rounds.every(r=>r.ids.length===5&&r.left.length===5&&r.right.length===5));
 const ids=started.rounds.flatMap(r=>r.ids);assert.equal(new Set(ids).size,15);assert.equal(new Set(ids.map(id=>byId.get(id).s)).size,9);

 await teacher.locator('[data-board-tool="pencil"]').press('Enter');
 await teacher.locator('#boardColor').fill('#2563eb');await teacher.locator('#boardWidth').fill('10');
 const bounds=await teacher.locator('#sharedBoard').boundingBox();assert(bounds);
 const x=bounds.x+bounds.width*.38,y=bounds.y+Math.min(280,bounds.height*.3);
 await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+92,y+24,{steps:10});await teacher.mouse.up();
 await until(async()=>Object.values(await db('/state/strokes')||{}).some(s=>s.done&&s.color==='#2563eb'&&s.width===10),'single styled stroke');
 for(const p of [a,b]){
  const line=p.locator('#sharedBoard polyline[stroke="#2563eb"][stroke-width="22"]');
  await line.waitFor({state:'attached'});
 }

 await playPair(a,pa,{wrong:true,observer:b});
 const devices=new Map([[pa,a],[pb,b]]);
 for(let i=1;i<15;i++){
  const g=await game(),p=devices.get(g.turnKey);assert(p);
  assert.equal(g.turnKey,i%2===0?pa:pb);
  await playPair(p,g.turnKey,{observer:p===a?b:a});
  if(i<14&&i%5===4){
   const next=await game(),prevIndex=next.roundIndex;
   await devices.get(next.turnKey).locator('#roundBtn:enabled').press('Enter');
   await until(async()=> (await game()).roundIndex===prevIndex+1,'next section');
  }
 }
 const beforeFinal=await game();assert.equal(beforeFinal.stats[pa].completed,8);assert.equal(beforeFinal.stats[pb].completed,7);
 refused=beforeFinal.eventIds[pa];
 await devices.get(beforeFinal.turnKey).locator('#roundBtn:enabled').press('Enter');
 await until(async()=>{const g=await game();return g.submissions?.[pa]?.status==='queued'&&g.submissions?.[pb]?.status==='saved'},'pair results queued and saved');
 const attempted=posts.find(p=>p.eventId===refused),other=accepted.get(beforeFinal.eventIds[pb]);
 assert(attempted&&other);
 for(const [p,id,name,code,count,score,percent,tries] of [[attempted,'vines-fiction-a','Альфа Лианы','PUPILA',8,7,88,9],[other,'vines-fiction-b','Бета Лианы','PUPILB',7,7,100,7]]){
  assert.equal(p.action,'submitTest');assert.equal(p.programId,'EGE_MATH');assert.equal(p.testId,testId);assert.equal(p.studentId,id);
  assert.equal(p.studentName,name);assert.equal(p.studentCode,code);assert.equal(p.answeredCount,count);
  assert.equal(p.score,score);assert.equal(p.maxScore,count);assert.equal(p.scorePercent,percent);assert.equal(p.attemptCount,tries);
  assert.equal(p.mode,'two');assert.equal(p.studentMode,2);assert.equal(p.roomCode,'currentSession');assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
 }
 const rejectedId=refused;refused='';
 await a.reload();await until(async()=> accepted.has(rejectedId)&&(await game()).submissions?.[pa]?.status==='saved','same event retry and matching room receipt');
 assert.deepEqual(posts.filter(p=>p.eventId===rejectedId),[attempted,attempted]);
 await a.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);
 await studentLogin(a);await a.getByRole('heading',{name:'Результаты занятия'}).waitFor();
 assert.equal((await game()).eventIds[pa],started.eventIds[pa]);assert.equal(auth.filter(code=>code==='PUPILA').length,1);
 assert.equal(posts.filter(p=>p.eventId===beforeFinal.eventIds[pb]).length,1);
 console.log('PASS pair: all 15 real matches in 3 sections, all 9 topics, 8/7 turns, distinct 88% and 100%, old outbox and exact retry');

 await teacher.reload();await teacherLogin(teacher);await teacher.locator('#continueBtn').press('Enter');
 await teacher.getByRole('heading',{name:'Результаты занятия'}).waitFor();
 assert.equal((await game()).sessionId,roomId);
 await teacher.locator('#sharedBoard polyline[stroke="#2563eb"]').waitFor({state:'attached'});
 await teacher.locator('#boardClear').press('Enter');
 await until(async()=>await db('/state/strokes')===null,'teacher clears restored board');
 await a.context().close();await b.context().close();
 await teacher.locator('#newAfterBtn').press('Enter');await teacher.locator('[data-limit="1"]').press('Enter');
 const newer=await until(async()=>{const g=await game();return g?.sessionId&&g.sessionId!==roomId?g:null},'fresh one-pupil room');
 assert.equal(newer.studentLimit,1);
 const solo=await visit('solo');await studentLogin(solo,'PUPILS');
 await until(async()=> (await game()).players?.[(await game()).playerOrder?.[0]]?.verifiedStudentId==='vines-fiction-s','single pupil verified');
 await ready(teacher);await teacher.locator('#hostStartBtn:enabled').press('Enter');
 const one=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo lesson starts');
 const p1=one.turnKey;
 await playPair(solo,p1,{wrong:true});await playPair(solo,p1);
 const beforeExit=posts.length;
 await solo.goto(host+'/left');
 await until(()=>posts.length>beforeExit,'real page exit result');
 const partial=posts.find(p=>p.eventId===one.eventIds[p1]);
 assert(partial?.partial);assert.equal(partial.score,1);assert.equal(partial.maxScore,2);assert.equal(partial.scorePercent,50);assert.equal(partial.mode,'one');
 assert.equal(posts.filter(p=>p.eventId===one.eventIds[p1]).length,1);
 await solo.waitForFunction(({key,id})=>JSON.parse(localStorage.getItem(key)||'[]').some(row=>row.payload?.eventId===id),{key:queueKey,id:one.eventIds[p1]});
 const preDisk=requests.length,disk=await visit('disk',{disk:true});
 await disk.getByRole('heading',{name:'Соедини лианами',exact:true}).waitFor();
 assert.equal(requests.length,preDisk,'standalone landing should not load remote modules until explicitly connecting');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 console.log('PASS single: original partial-on-exit payload and queue; two-role board restore/clear and offline standalone landing');
}finally{
 await browser?.close();
 if(emulator.exitCode===null){emulator.kill('SIGTERM');await once(emulator,'exit')}
 await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true});
}
