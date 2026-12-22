import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],port=19396,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8796';
const project='demo-ega13-review-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/13/mix.html';
const app='sharedInteractives/ege13-monster-full-9-prototypes-review-10-v23/currentSession';
const queueKey='ege13-monster-full-9-prototypes-review-10-v23:pendingTestResults';
const teacherCode='EGE13-ALL-PROTOTYPES-'+randomUUID().slice(0,7).toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'07af1898a69cb962ccd3712157033e79c7d69cf7fa128b82ff0e12382894afe3');
assert.equal(digest(raw.slice(raw.indexOf('</script>',start))),'fc837380d9f5351ff0a5776c8e1f523bb2107106f2ac860e0e76535377ec5b78');
assert.equal(digest(raw.slice(raw.indexOf('    const TASKS=['),raw.indexOf('  let role='))),'97a7a4735c4c073b12b2e79815b98391038f7ce8df74c142e1703a4a1fc4b758');
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert(fixture!==raw&&!fixture.includes('.firebasedatabase.app'),'synthetic database config before any page opens');
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+digest(teacherCode)+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/student'");
assert(api.includes(digest(teacherCode))&&api.includes(origin+'/student'));
const temp=await mkdtemp(join(tmpdir(),'ega13-all-prototypes-'));
const standalone=join(temp,'главная-смена.html');
await writeFile(standalone,fixture);
const auth=[],posts=[],errors=[],unexpected=[],modules=new Set();
let stopDiskModule=false,mismatch=true,unblockSecond;
const secondGate=new Promise(r=>{unblockSecond=r});
const pupils={
  SYNTHETICA:{studentId:'fixture-a',name:'Фикстура Альфа',active:true},
  SYNTHETICB:{studentId:'fixture-b',name:'Фикстура Бета',active:true}
};
const legacy={action:'submitTest',programId:'EGE_MATH',eventId:'legacy-fixture-all-prototypes',studentCode:'SYNTHETICOLD',
  studentId:'fixture-old',taskNumber:13,topicId:'task-13',testId:'EGE-13-MONSTER-FULL-9-PROTOTYPES-REVIEW-10-V23',
  testDate:'2026-03-08',correctCount:4,totalCount:5,scorePercent:80,durationSeconds:120,schemaVersion:1,gameSchemaVersion:23};
async function db(path=''){
  const output=await fetch(emulatorBase+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(output.status,200);return output.json();
}
async function until(fn,label){
  for(let i=0;i<110;i++){if(await fn())return;await sleep(100)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'emulator');
  browser=await chromium.launch({executablePath:process.env.EGE13_ALL_PROTOTYPES_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false,staleIdentity=false,legacyQueue=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,staleIdentity,legacyQueue,queueKey,legacy,pupils})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(staleIdentity&&!localStorage.getItem('fixture-identity-seeded')){
        localStorage.setItem('fixture-identity-seeded','true');
        localStorage.setItem('egeStudentCode','SYNTHETICA');
        localStorage.setItem('egeStudentId',pupils.SYNTHETICA.studentId);
        localStorage.setItem('egeStudentName',pupils.SYNTHETICA.name);
      }
      if(legacyQueue&&!localStorage.getItem('fixture-legacy-seeded')){
        localStorage.setItem('fixture-legacy-seeded','true');
        localStorage.setItem(queueKey,JSON.stringify([legacy]));
      }
    },{port,staleIdentity,legacyQueue,queueKey,legacy,pupils});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===emulatorBase)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        modules.add((disk?'disk:':'host:')+name);
        if(disk&&stopDiskModule)return r.abort();
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/student'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(!u.searchParams.has('_'));
        assert.match(callback,/^egeValidate_\w+$/);auth.push(code);
        if(code==='SYNTHETICB')await secondGate;
        return js(callback+'('+JSON.stringify(pupils[code]?{ok:true,data:{student:pupils[code]}}:{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/student'&&req.method()==='POST'){
        const result=req.postDataJSON();
        assert.equal(result.action,'submitTest');assert.equal(result.programId,'EGE_MATH');
        assert.equal(result.taskNumber,13);assert.equal(result.topicId,'task-13');
        assert.equal(result.testId,'EGE-13-MONSTER-FULL-9-PROTOTYPES-REVIEW-10-V23');
        assert(!Object.hasOwn(result,'_playerKey'));
        posts.push(result);
        return r.fulfill({json:{ok:true,eventId:mismatch&&result.studentId==='fixture-b'?'wrong-event':result.eventId},
          headers:{'Access-Control-Allow-Origin':'*'}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(req.method()+' '+u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+encodeURI(file));
    return page;
  }
  const go=async(p,id)=>p.locator('#'+id).click();
  const text=(p,id)=>p.locator('#'+id).textContent();
  const game=()=>db(app+'/state/game');
  const pending=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  async function role(p,choice){
    await go(p,'lessonLauncher');await go(p,choice==='teacher'?'roleTeacher':'roleStudent');
  }
  async function teacher(p){
    await role(p,'teacher');
    await p.locator('#teacherCode').fill('WRONG-FIXTURE');
    await go(p,'teacherLoginBtn');await p.getByText('Неверный код учителя',{exact:true}).waitFor();
    assert.equal(await db(app),null);
    await p.locator('#teacherCode').fill(teacherCode);
    await go(p,'teacherLoginBtn');await go(p,'newGameChoiceBtn');
    await p.locator('[data-mode="2"]').click();
    await p.locator('#lobbyScreen:not(.hidden)').waitFor();
  }
  async function student(p,code,{cache=false}={}){
    await role(p,'student');
    if(cache){await p.getByText('Сохранён ученик: '+pupils[code].name,{exact:true}).waitFor();}
    else await p.locator('#studentCode:not(:disabled)').fill(code);
    await go(p,'studentConnectBtn');
  }

  const disk=await visit({disk:true});
  await disk.locator('#welcomeScreen:not(.hidden)').waitFor();
  assert.equal(modules.size,0,'portable opening screen needs no imports');
  stopDiskModule=true;await role(disk,'student');
  await disk.getByText('Для совместного урока нужен интернет.',{exact:true}).waitFor();
  stopDiskModule=false;await disk.context().close();
  assert.equal(await db(app),null);

  const host=await visit(),a=await visit(),b=await visit({staleIdentity:true});
  await student(a,'SYNTHETICA');
  await a.getByText(/Учитель ещё не открыл занятие/).waitFor();
  assert.equal(await db(app),null);assert.deepEqual(auth,[]);
  await teacher(host);
  await until(async()=>{
    const error=a.locator('#studentMessage.error');
    if(await error.count())throw Error('Synthetic first pupil: '+await error.textContent());
    if(errors.length)throw Error('Synthetic page error: '+errors.join('; '));
    const g=await game(),members=await db(app+'/members');
    return /Фикстура Альфа.*подтверждён/.test(await text(a,'sessionStatus'))&&
      g?.players?.player1?.name===pupils.SYNTHETICA.name&&g.players.player1.verifiedStudentId===pupils.SYNTHETICA.studentId&&
      Object.values(members||{}).some(m=>m.studentId===pupils.SYNTHETICA.studentId&&m.name===pupils.SYNTHETICA.name);
  },'waiting first pupil verifies').catch(async error=>{
    const gameState=await game(),members=await db(app+'/members');
    console.error(JSON.stringify({msg:await text(a,'studentMessage'),status:await text(a,'sessionStatus'),
      firstVerified:!!gameState?.players?.player1?.verifiedStudentId,players:Object.keys(gameState?.players||{}),
      roles:Object.values(members||{}).map(m=>m.role),authCount:auth.length,errors,unexpected}));
    throw error;
  });
  assert(await host.locator('#startSharedBtn').isDisabled());
  await student(b,'SYNTHETICB');
  await until(()=>auth.includes('SYNTHETICB'),'second pupil asks for verification');
  const reserved=(await game()).players.player2;
  assert.equal(reserved.studentCode,'SYNTHETICB');
  assert(!reserved.verifiedStudentId&&reserved.name!=='Фикстура Альфа','different code does not inherit cached pupil');
  unblockSecond();
  await until(async()=>/Фикстура Бета.*подтверждён/.test(await text(b,'sessionStatus')),'second pupil verified');
  await until(async()=>/Фикстура Альфа/.test(await text(host,'sessionParticipants'))&&/Фикстура Бета/.test(await text(host,'sessionParticipants')),'both in the roster');
  assert.deepEqual(auth.sort(),['SYNTHETICA','SYNTHETICB']);

  await go(host,'startSharedBtn');
  await until(async()=>(await game())?.status==='running','game starts');
  const start=(await game()),run=start.sessionId;
  assert.equal(start.deck.length,20);
  for(const key of ['player1','player2']){
    const items=start.deck.filter(d=>d.playerKey===key);
    assert.equal(new Set(items.map(d=>d.taskIndex)).size,10);
    assert.deepEqual([...new Set(items.map(d=>d.prototype))].sort(),[1,2,3,4,5,6,7,8,9]);
  }
  assert.notDeepEqual(start.deck.filter(d=>d.playerKey==='player1').map(d=>d.taskIndex),start.deck.filter(d=>d.playerKey==='player2').map(d=>d.taskIndex));
  await a.locator('#choices [data-choice-key="0"]:enabled').waitFor();
  assert.equal(await b.locator('#choices [data-choice-key]:enabled').count(),0,'pupils alternate, other pupil cannot answer');
  for(const item of start.deck){
    assert.equal(item.taskId,'task-'+(item.taskIndex+1),'persistent original task identity');
    assert.equal(item.prototype,Math.floor(item.taskIndex/2)+1);
    assert.equal(item.optionOrders.length,8,'four solution plus four interval steps');
    for(const order of item.optionOrders)assert.deepEqual([...order].sort(),[0,1,2]);
  }
  await host.locator('[data-tool="pencil"]').click();
  const bounds=await host.locator('#boardSvg').boundingBox();
  assert(bounds&&bounds.width>200&&bounds.height>120);
  await host.mouse.move(bounds.x+210,bounds.y+180);
  await host.mouse.down();await host.mouse.move(bounds.x+390,bounds.y+205,{steps:10});await host.mouse.up();
  await until(async()=>await a.locator('#boardSvg path').count()===1&&await b.locator('#boardSvg path').count()===1,'same stroke reached both pupils');
  await until(async()=>Object.values(await db(app+'/state/strokes')||{}).some(s=>s.done),'final stroke stored');
  await go(host,'clearBoard');
  await until(async()=>await a.locator('#boardSvg path').count()===0&&await b.locator('#boardSvg path').count()===0,'clear drawing');
  assert.equal(await db(app+'/state/boardEpoch'),1);

  const byKey={player1:a,player2:b};
  const rootCounts=[3,3,2,2,3,2,2,2,2,3,2,2,3,4,3,3,1,2];
  for(let i=0;i<start.deck.length;i++){
    const item=start.deck[i],p=byKey[item.playerKey],choice=p.locator('#choices [data-choice-key="0"]');
    const viz=p.locator('#viz svg');
    for(let n=0;n<8;n++){
      await choice.waitFor();
      assert.equal(await text(p,'partLabel'),n<4?'ПУНКТ А':'ПУНКТ Б');
      assert.equal(await viz.getAttribute('aria-label'),item.prototype===9?'Числовая прямая':'Единичная окружность');
      assert.equal(await viz.locator('.endpoint').count(),n<5?0:Math.min(2,n-4));
      assert.equal(await viz.locator('.arc, .segment').count(),n>=7?1:0);
      assert.equal(await viz.locator('.root').count(),0,'roots remain hidden until the final B step');
      if(i===0&&(n===0||n===4)){
        await p.locator('#choices [data-choice-key="1"]').click();
        await p.locator('#feedback.bad').waitFor();
        assert(await p.locator('#choices [data-choice-key="1"]').isDisabled());
        assert.equal(await p.locator('#chain .chain-step').count(),n);
        assert.equal(posts.length,0);
      }
      await choice.click();
      await p.locator('#chain .chain-step').nth(n).waitFor();
      assert.equal(await p.locator('#chain .chain-step').count(),n+1);
    }
    await p.locator('#feedback.good').waitFor();
    assert.equal(await p.locator('#chain .chain-step.part-b').count(),4);
    assert.equal(await viz.locator('.endpoint').count(),2);
    assert.equal(await viz.locator('.arc, .segment').count(),1);
    assert.equal(await viz.locator('.root').count(),rootCounts[item.taskIndex]);
    if(i===1){
      // A real reload during a scored game must not upload the in-progress attempt.
      await a.reload();await student(a,'SYNTHETICA',{cache:true});
      await until(async()=>/Фикстура Альфа/.test(await text(a,'sessionWho')),'cached pupil re-enters same game');
      assert.equal((await game()).sessionId,run);assert.deepEqual(posts,[]);
    }
    if(i===start.deck.length-1)await host.context().close();
    await go(p,'nextBtn');
    await until(async()=>{const g=await game();return i===start.deck.length-1?g.status==='finished':g.index===i+1},'move to next question '+i);
  }
  await until(()=>posts.length===2,'two independent finished results');
  const first=posts.find(p=>p.studentId==='fixture-a'),second=posts.find(p=>p.studentId==='fixture-b');
  assert(first&&second);
  assert.deepEqual([first.studentCode,first.correctCount,first.totalCount,first.scorePercent,first.attemptsCount],['SYNTHETICA',78,80,98,82]);
  assert.deepEqual([second.studentCode,second.correctCount,second.totalCount,second.scorePercent,second.attemptsCount],['SYNTHETICB',80,80,100,80]);
  const finalStats=(await game()).stats;
  for(const [key,score] of [['player1',78],['player2',80]]){
    const groups=Object.values(finalStats[key].proto).filter(Boolean);
    assert.equal(groups.length,9);
    assert.equal(groups.reduce((sum,p)=>sum+p.tasks,0),10);
    assert.equal(groups.reduce((sum,p)=>sum+p.completed,0),80);
    assert.equal(groups.reduce((sum,p)=>sum+p.score,0),score);
  }
  assert.notEqual(first.eventId,second.eventId);
  await until(async()=>{const g=await game();return g.submissions?.player1?.status==='saved'&&g.submissions?.player2?.status==='queued'},'exact result acknowledged, mismatched receipt remains queued');
  const queue=await pending(b);
  assert.equal(queue.length,1);assert.equal(queue[0].eventId,second.eventId);
  mismatch=false;
  await b.reload();
  await until(()=>posts.length===3,'restart retries only the queued result');
  assert.deepEqual(posts[2],second);
  await until(async()=>!(await pending(b)).length&&(await game()).submissions?.player2?.status==='saved','correct receipt confirms the existing attempt');
  assert.equal(auth.length,2,'already verified pupil does not repeat lookup');
  const old=await visit({legacyQueue:true});
  await until(()=>posts.length===4,'preexisting unwrapped queue delivered');
  assert.deepEqual(posts[3],legacy);
  await until(async()=>!(await pending(old)).length,'legacy queue removed');
  assert.equal(new Set(posts.map(p=>p.eventId)).size,3);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  for(const name of ['interactive-lesson-runtime.js','drawing-transport.js','teacher-cursor.js','platform-data.js','identity-store.js','realtime-result-queue.js'])
    assert(modules.has('host:shared/interactive/v1/'+name));
  console.log('EGE 13 all prototypes: 20 full problems, 160 steps, both interval renderers, distinct verified pupils, shared ink, no partial score, exact results and durable retry (synthetic only) PASS');
} finally {
  unblockSecond();
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
