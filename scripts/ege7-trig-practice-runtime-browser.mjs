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
const deps=process.argv[2],origin='http://127.0.0.1:8784';
const port=19036,base='http://127.0.0.1:'+port,project='demo-ega7-trig-'+randomUUID().slice(0,8);
const file='EGA/7/триг-теория-прак.html',subpath='/testing-hosting/',appId='EGE-07-REDUCTION-BUBBLE-SWAMP-SHARED-V1';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-07-REDUCTION-BUBBLE-SWAMP-V1';
const teacherCode='SYNTHETIC-EGE7-'+randomUUID(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
function digest(s){return createHash('sha256').update(s).digest('hex')}
const html=raw.slice(0,raw.indexOf('<script type="module">'));
const bank=raw.slice(raw.indexOf('const FN='),raw.indexOf('let latestState='));
assert.equal(digest(html),'c81df66a4f975882dcd7d9df2a4cb3f14b3ec5120645263c009c56b4147dfb6f');
assert.equal(digest(bank),'7bea140564dd760cb6e01001a4c14cb5adb9017bd01d0b6ba3e195829280d6d0');
assert.match(raw,/realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega7-trig-'));
const standalone=join(temp,'trig-bubbles.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={_playerKey:'p1',action:'submitTest',eventId:'legacy-fixture-result',studentCode:'SYNTHETICOLD',studentId:'fixture-old',
  testId,testDate:'2026-03-08',topicId:'task-07',topicName:'Формулы приведения и упрощение углов',
  taskNumber:7,scorePercent:20,durationSeconds:30,schemaVersion:2,programId:'EGE_MATH'};
const profiles={PUPILA:{studentId:'fixture-a',studentName:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',studentName:'Ученик Бета'},
  PUPILS:{studentId:'fixture-s',studentName:'Ученик Соло'}};
let refuseId='',diskOffline=true;
async function db(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
  for(let i=0;i<130;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
  browser=await chromium.launch({executablePath:process.env.EGE7_TRIG_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([old]));
      }
    },{port,legacy,key:queueKey,old});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({client,name});if(disk&&diskOffline)return r.abort();
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^__bubbleStudent_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        if(code==='PUPILB')await sleep(650);
        return js(callback+'('+JSON.stringify({ok:true,programId:'EGE_MATH',...profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);
        assert.equal(p.taskNumber,7);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-07');
        if(p.eventId===refuseId)return r.fulfill({json:{ok:true,eventId:'unrelated-receipt'}});
        const duplicate=accepted.has(p.eventId);if(!duplicate)accepted.set(p.eventId,p);
        return r.fulfill({json:{ok:true,eventId:p.eventId,duplicate}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(client+': '+err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  const button=(page,name)=>page.locator('#lessonModalActions').getByRole('button',{name,exact:true});
  async function chooseRole(page,role){
    if(await page.locator('#lessonModal').evaluate(el=>el.classList.contains('sys-hidden')))await page.locator('#lessonLauncher').click();
    await button(page,role==='teacher'?'Войти как учитель':'Войти как ученик').click();
  }
  async function learner(page,code,{saved=false}={}){
    await chooseRole(page,'student');
    if(!saved)await page.locator('#studentCodeSys').fill(code);
    await button(page,'Подключиться').click();
    await page.locator('#boardToolbar:not(.sys-hidden)').waitFor();
  }
  async function teach(page,{restore=false,limit=2}={}){
    await chooseRole(page,'teacher');
    await page.locator('#teacherCodeSys').fill(teacherCode);
    await button(page,'Войти').click();
    if(restore)await button(page,'Восстановить прошлую игру').click();
    else{
      await button(page,'Начать новую игру').click();
      await button(page,limit===1?'1 ученик · 10 заданий':'2 ученика · по 10 каждому').click();
    }
    await page.locator('#boardToolbar:not(.sys-hidden)').waitFor();
  }
  async function begin(page){
    await button(page,'Начать игру · 10 на ученика').click();
    await until(async()=>(await game())?.status==='playing','game started by teacher');
  }
  const stroke=page=>page.locator('#boardLayer polyline[data-stroke-id]').first();
  async function visibleBubblePoint(page){
    return page.locator('#bubbleLayer .bubble-choice:not(.locked)').evaluateAll(els=>{
      for(const el of els){
        const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
        if(x>24&&y>95&&x<innerWidth-24&&y<innerHeight-100&&document.elementFromPoint(x,y)?.closest('.bubble-choice')===el)return [x,y];
      }
      return null;
    });
  }
  async function play(page,owner,{wrong=false,peer=null}={}){
    const before=await game(),i=before.index,q=before.deck[i];
    assert.equal(before.turnKey,owner);
    assert.equal(q.ownerKey,owner);
    await until(async()=>{
      if((await game()).attempts?.[owner]?.[q.id]?.opened)return true;
      const at=await visibleBubblePoint(page);if(at)await page.mouse.click(...at);
      return false;
    },'real pointer opens current bubble');
    const card=page.locator('#taskCard:not(.hidden)'),answers=page.locator('#answers .answer');
    await card.waitFor();
    await answers.first().waitFor();
    if(peer){
      await peer.locator('#taskCard:not(.hidden)').waitFor();
      assert.equal(await peer.locator('#answers .answer:not(.locked)').count(),0);
    }
    const idx=await answers.evaluateAll((els,expected)=>els.findIndex(el=>el.innerHTML===expected),q.correct);
    assert(idx>=0);
    if(wrong){
      await answers.nth((idx+1)%q.options.length).click();
      await until(async()=>(await game()).attempts?.[owner]?.[q.id]?.hadMistake,'wrong answer stays in same turn');
      assert.equal((await game()).turnKey,owner);
      await page.locator('#feedback.bad').waitFor();
    }
    await answers.nth(idx).click();
    await until(async()=>(await game()).index===i+1,'correct answer advances exactly once');
    return await game();
  }

  const teacher=await visit('teacher',{legacy:true});
  await until(async()=>accepted.has(old.eventId),'legacy flat retry acknowledged');
  assert.deepEqual(accepted.get(old.eventId),old);
  assert.deepEqual(await teacher.evaluate(key=>JSON.parse(localStorage.getItem(key)),queueKey),[]);
  assert.equal(await game(),null);
  const a=await visit('a'),b=await visit('b');
  await teach(teacher);
  assert.equal(await button(teacher,'Начать игру · 10 на ученика').isEnabled(),false);
  await learner(a,'pupila');
  await until(async()=>(await game())?.players?.p1?.verified,'first pupil verification');
  assert.equal(await button(teacher,'Начать игру · 10 на ученика').isEnabled(),false);
  await learner(b,'pupilb');
  assert.equal((await game()).players.p2.studentCode,'PUPILB');
  await until(async()=>(await game()).players?.p2?.verified,'second pupil verified in background');
  await teacher.locator('#lessonModalBody').getByText(/Ученик Бета/).waitFor();
  assert.equal((await game()).studentLimit,2);
  assert.deepEqual((await game()).playerOrder,['p1','p2']);
  await begin(teacher);
  const initial=await game();
  assert.equal(initial.deck.length,20);
  assert.equal(new Set(initial.deck.map(q=>q.id)).size,20);
  for(const key of initial.playerOrder){
    assert.equal(initial.deck.filter(q=>q.ownerKey===key).length,10);
    assert.equal(new Set(initial.deck.filter(q=>q.ownerKey===key).map(q=>q.proto)).size,10);
  }

  await a.locator('#bubbleLayer .bubble-choice.can-pop').first().waitFor({state:'attached'});
  let cursorX=400;
  await until(async()=>{
    await teacher.mouse.move(++cursorX,370);
    return await a.locator('#teacherCursor.show').count()===1;
  },'teacher cursor after playing state reaches the pupil');
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(310,330);await teacher.mouse.down();
  await teacher.mouse.move(460,380,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db('/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy board stroke');
  for(const p of [teacher,a,b]){
    await stroke(p).waitFor({state:'attached'});
    assert.equal(await stroke(p).getAttribute('stroke'),'#e9b83c');
    assert.equal(await stroke(p).getAttribute('stroke-width'),'6');
  }
  assert.equal(await stroke(a).getAttribute('points'),await stroke(teacher).getAttribute('points'));
  await teacher.locator('#clearBoardBtnTop').click();
  for(const p of [teacher,a,b])await stroke(p).waitFor({state:'detached'});
  assert.equal(await db('/state/boardEpoch'),1);
  await play(a,'p1',{wrong:true,peer:b});
  await play(b,'p2',{peer:a});
  const partial=await game(), reportedId=partial.eventIds.p2;
  refuseId=reportedId;
  await teacher.locator('#finishEarlyBtn').click();
  for(const p of [teacher,a,b])await p.locator('#finishCard:not(.hidden)').waitFor();
  await until(async()=>accepted.has(partial.eventIds.p1)&&posts.some(({p})=>p.eventId===reportedId),'one accepted and one refused result');
  const attempted=posts.find(({p})=>p.eventId===reportedId)?.p;
  assert.equal((await game()).submissions.p2.status,'');
  assert.equal(attempted.testDate,attempted.finishedAt.slice(0,10));
  assert.deepEqual([attempted.studentCode,attempted.studentId,attempted._playerKey,attempted.correctCount,attempted.totalCount,attempted.scorePercent],['PUPILB','fixture-b','p2',1,1,100]);
  const first=accepted.get(partial.eventIds.p1);
  assert.deepEqual([first.studentCode,first.studentId,first._playerKey,first.correctCount,first.totalCount,first.scorePercent],['PUPILA','fixture-a','p1',0,1,0]);
  assert.equal((await game()).endedEarly,true);
  await until(async()=>await teacher.evaluate(({key,eventId})=>JSON.parse(localStorage.getItem(key)||'[]').some(p=>p.eventId===eventId),{key:queueKey,eventId:reportedId}),'exact refused payload retained');
  refuseId='';
  await teacher.reload();
  await teach(teacher,{restore:true});
  await until(async()=>(await game()).submissions?.p2?.status==='saved','retry acknowledges the same result and room badge');
  assert.deepEqual(accepted.get(reportedId),attempted);
  assert.deepEqual((await game()).eventIds,partial.eventIds);

  const solo=await visit('solo');
  await teacher.locator('#newSessionBtn').click();
  await button(teacher,'1 ученик · 10 заданий').click();
  await learner(solo,'PUPILS');
  await until(async()=>(await game()).players?.p1?.verified,'solo pupil verified');
  await begin(teacher);
  const one=await game();
  assert.equal(one.deck.length,10);
  assert.equal(new Set(one.deck.map(q=>q.proto)).size,10);
  for(let i=0;i<10;i++)await play(solo,'p1',{wrong:i===0});
  await solo.locator('#finishCard:not(.hidden)').waitFor();
  await until(async()=>(await game())?.submissions?.p1?.status==='saved','solo score saved');
  const completed=accepted.get(one.eventIds.p1);
  assert.deepEqual([completed.correctCount,completed.totalCount,completed.scorePercent],[9,10,90]);
  assert.equal(completed.studentId,'fixture-s');
  assert.deepEqual(auth,['PUPILA','PUPILB','PUPILS']);
  assert.equal(accepted.size,4,'two pair results, one solo result and one recovered legacy record');

  const disk=await visit('disk',{disk:true});
  assert.equal(await disk.locator('#bubbleLayer .bubble-choice').count(),10);
  assert.equal(await disk.locator('#turnPill').innerText(),'Ожидание');
  assert(requests.every(x=>x.client!=='disk'),'unnamed offline file does not look for the lesson module');
  await chooseRole(disk,'teacher');
  await disk.locator('#teacherCodeSys').fill(teacherCode);
  await button(disk,'Войти').click();
  await disk.getByText('Для совместной игры нужен интернет.',{exact:false}).waitFor();
  diskOffline=false;await disk.context().setOffline(false);await disk.reload();
  await teach(disk,{restore:true});
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal((await game()).eventIds.p1,one.eventIds.p1);

  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №7 Болотные пузыри: два ученика, очередность и ошибки, полная серия 10/10, доска и восстановление, исторический формат очереди, неизменный повтор оценки, офлайн-оболочка.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
