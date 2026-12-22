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
const deps=process.argv[2],port=19393,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8793';
const project='demo-ega13-roots-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/13/уравнения.html';
const app='sharedInteractives/ege13-root-dispatch-balanced-8-v23/currentSession';
const queueKey='ege13-root-dispatch-balanced-8-v23:pendingTestResults';
const teacherCode='EGE13-ROOT-DISPATCH-'+randomUUID().slice(0,7).toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'c93a42029ab787bac02f22998a775f760f4ab9bf6da2fc4ead1d5e0b7d6134dd');
assert.equal(digest(raw.slice(raw.indexOf('</script>',start))),'fc837380d9f5351ff0a5776c8e1f523bb2107106f2ac860e0e76535377ec5b78');
assert.equal(digest(raw.slice(raw.indexOf('  const FORM='),raw.indexOf('  let role='))),'010bdf98adeeae3dab32be1932f55a2737ba32a602e2f69a7646ae1920b3663c');
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert(fixture!==raw&&!fixture.includes('.firebasedatabase.app'),'synthetic database config before any page opens');
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+digest(teacherCode)+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/student'");
assert(api.includes(digest(teacherCode))&&api.includes(origin+'/student'));
const temp=await mkdtemp(join(tmpdir(),'ega13-root-dispatch-'));
const standalone=join(temp,'корни.html');
await writeFile(standalone,fixture);
const auth=[],posts=[],errors=[],unexpected=[],modules=new Set();
let stopDiskModule=false,mismatch=true,unblockSecond;
const secondGate=new Promise(r=>{unblockSecond=r});
const pupils={
  SYNTHETICA:{studentId:'fixture-a',name:'Фикстура Альфа',active:true},
  SYNTHETICB:{studentId:'fixture-b',name:'Фикстура Бета',active:true}
};
const legacy={action:'submitTest',programId:'EGE_MATH',eventId:'legacy-fixture-roots',studentCode:'SYNTHETICOLD',
  studentId:'fixture-old',taskNumber:13,topicId:'task-13',testId:'EGE-13-ROOT-DISPATCH-BALANCED-8-V23',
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
  browser=await chromium.launch({executablePath:process.env.EGE13_ROOT_DISPATCH_CHROMIUM||undefined,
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
        assert.equal(result.testId,'EGE-13-ROOT-DISPATCH-BALANCED-8-V23');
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
  await until(async()=>/Фикстура Альфа.*подтверждён/.test(await text(a,'sessionStatus')),'waiting first pupil verifies');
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

  await go(host,'theoryBtn');
  await host.locator('#theoryDialog[open]').waitFor();
  assert.equal(await host.locator('#theoryDialog svg').count(),4);
  await go(host,'theoryContinue');
  await host.locator('#theoryDialog:not([open])').waitFor({state:'attached'});
  assert.deepEqual(posts,[]);
  await go(host,'startSharedBtn');
  await until(async()=>(await game())?.status==='running','game starts');
  const start=(await game()),run=start.sessionId;
  assert.equal(start.deck.length,16);
  for(const key of ['player1','player2']){
    const items=start.deck.filter(d=>d.playerKey===key);
    assert.equal(new Set(items.map(d=>d.questionId)).size,8);
    for(const fn of 'scto')assert.equal(items.filter(d=>d.questionId.startsWith(fn)).length,2);
    for(const item of items)assert.equal(new Set(item.options).size,4);
  }
  assert.notDeepEqual(start.deck.filter(d=>d.playerKey==='player1').map(d=>d.questionId),start.deck.filter(d=>d.playerKey==='player2').map(d=>d.questionId));
  const options=p=>p.locator('#answerGrid [data-answer]');
  await options(a).first().waitFor();
  assert.equal(await b.locator('#answerGrid [data-answer]:enabled').count(),0);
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

  // Independent expected angles for each numbered family, and signed root series.
  const alpha={s:[30,45,60],c:[60,45,30],t:[45,60,30],o:[45,30,60]};
  const names={30:'π/6',45:'π/4',60:'π/3',120:'2π/3',135:'3π/4',150:'5π/6',
    210:'7π/6',225:'5π/4',240:'4π/3',300:'5π/3',315:'7π/4',330:'11π/6'};
  function expected(id){
    const type=id[0],code=Number(id[1])-1,negative=code>=3,a=alpha[type][code%3];
    let angles,answer;
    if(type==='s'){
      angles=negative?[180+a,360-a]:[a,180-a];
      answer='x = '+names[angles[0]]+' + 2πn; x = '+names[angles[1]]+' + 2πn';
    }else if(type==='c'){
      const v=negative?180-a:a;
      angles=[v,360-v];
      answer='x = ±'+names[v]+' + 2πn';
    }else{
      angles=negative?[180-a,360-a]:[a,180+a];
      answer='x = '+(negative?'−':'')+names[a]+' + πn';
    }
    return {answer,angles};
  }
  const byKey={player1:a,player2:b};
  for(let i=0;i<start.deck.length;i++){
    const item=start.deck[i],p=byKey[item.playerKey],{answer,angles}=expected(item.questionId),right=item.options.indexOf(answer);
    await p.locator('#answerGrid [data-answer]:enabled').first().waitFor();
    assert(right>=0);
    assert.deepEqual(await options(p).evaluateAll(nodes=>nodes.map(el=>el.textContent)),item.options);
    if(i===0){
      const wrong=right===0?1:0;
      await options(p).nth(wrong).click();
      await p.locator('#feedback.bad').waitFor();
      assert(await options(p).nth(wrong).isDisabled());
      assert.equal(posts.length,0);
      assert.equal((await game()).index,0);
    }
    await options(p).nth(right).click();
    await p.locator('#feedback.good').waitFor();
    const points=p.locator('#quizOrb .solution-root');
    await points.nth(1).waitFor();
    const coords=await points.evaluateAll(nodes=>nodes.map(el=>[Number(el.getAttribute('cx')),Number(el.getAttribute('cy'))]));
    assert.equal(coords.length,2,'two roots are drawn on the circle');
    for(let n=0;n<2;n++){
      const angle=angles[n]*Math.PI/180;
      assert(Math.abs(coords[n][0]-(200+150*Math.cos(angle)))<1e-6);
      assert(Math.abs(coords[n][1]-(200-150*Math.sin(angle)))<1e-6);
    }
    await host.locator('#quizOrb .solution-root').nth(1).waitFor();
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
  assert.deepEqual([first.studentCode,first.correctCount,first.totalCount,first.scorePercent,first.attemptsCount],['SYNTHETICA',7,8,88,9]);
  assert.deepEqual([second.studentCode,second.correctCount,second.totalCount,second.scorePercent,second.attemptsCount],['SYNTHETICB',8,8,100,8]);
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
  console.log('EGE 13 root dispatch: 16 equations, both circle roots and correct series, distinct verified pupils, shared ink, no partial score, exact results and durable retry (synthetic only) PASS');
} finally {
  unblockSecond();
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
