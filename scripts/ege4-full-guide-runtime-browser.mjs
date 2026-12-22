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
const deps=process.argv[2],port=19064,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8794';
const project='demo-ega4-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/4/gaid.html';
const room='sharedGuides/ege04-probability-cars-guide-v1/currentSession';
const queueKey='ege04-probability-cars-guide-v1:practice-results-queue';
const teacherCode='SYNTHETIC-EGE4-'+randomUUID().toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'8b6beb6a6f6ce5772b8f02ea28b541a216cc8d7bde039078931fa9b567dfd246');
assert.equal(digest(raw.slice(raw.indexOf('</script>',start))),'b7b3d624fe390953047d9d73b20b355234828135bb63125756ff07584d7855fa');
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+digest(teacherCode)+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(digest(teacherCode))&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega4-probability-'));
const standalone=join(temp,'probability.html');
await writeFile(standalone,fixture);
const posts=[],auth=[],errors=[],unexpected=[],modules=new Set();
let mismatch=true,stopDiskModule=false;
const pupils={
  SYNTHETICA:{studentId:'fixture-a',fullName:'Фикстура Альфа'},
  SYNTHETICB:{studentId:'fixture-b',fullName:'Фикстура Бета'},
  SYNTHETICC:{studentId:'fixture-c',fullName:'Фикстура Гамма'}
};
const legacy={eventId:'legacy-fixture-probability',studentId:'fixture-legacy',studentCode:'SYNTHETICOLD',
  testId:'EGE-04-GUIDE-STAT',testDate:'2026-03-08',topicId:'task-04',topicName:'Вероятность · Статистика',
  taskNumber:4,correctCount:1,totalCount:2,scorePercent:50,startedAt:'2026-03-08T10:00:00.000Z',
  finishedAt:'2026-03-08T10:00:30.000Z',durationSeconds:30,schemaVersion:2};
async function db(path=''){
  const output=await fetch(emulatorBase+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(output.status,200);return output.json();
}
async function until(fn,label){
  for(let i=0;i<100;i++){if(await fn())return;await sleep(100)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'emulator');
  browser=await chromium.launch({executablePath:process.env.EGE4_FULL_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false,legacyQueue=false,selftest=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacyQueue,queueKey,legacy})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacyQueue&&!localStorage.getItem('fixture-queue-seeded')){
        localStorage.setItem('fixture-queue-seeded','true');
        localStorage.setItem(queueKey,JSON.stringify([legacy]));
      }
    },{port,legacyQueue,queueKey,legacy});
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
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(u.searchParams.has('_'));
        assert.match(callback,/^egeGuide_\w+$/);auth.push(code);
        return js(callback+'('+JSON.stringify(pupils[code]?{ok:true,result:pupils[code]}:{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const result=req.postDataJSON();
        assert.equal(result.action,'submitTest');assert.equal(result.programId,'EGE_MATH');
        assert.equal(result.taskNumber,4);assert.equal(result.topicId,'task-04');
        for(const key of ['_studentKey','_topic','_playerKey'])assert(!Object.hasOwn(result,key));
        posts.push(result);
        return r.fulfill({json:{ok:true,eventId:mismatch&&result.studentId==='fixture-b'?'wrong-event':result.eventId},
          headers:{'Access-Control-Allow-Origin':'*'}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file+(selftest?'?selftest=1':''));
    return page;
  }
  const action=(p,name)=>p.locator('#lessonActions').getByRole('button',{name,exact:true});
  async function openRole(p,role){await p.locator('#joinFab').click();await action(p,role==='teacher'?'Войти как учитель':'Войти как ученик').click()}
  async function teacher(p,restore=false,invalid=false){
    await openRole(p,'teacher');
    if(invalid){
      await p.locator('#teacherCode').fill('WRONG-FIXTURE');
      await action(p,'Войти').click();
      await p.getByText('Неверный код учителя.',{exact:true}).waitFor();
      assert.equal(await db(room),null);
    }
    await p.locator('#teacherCode').fill(teacherCode);
    await action(p,'Войти').click();
    await action(p,restore?'Восстановить прошлый урок':'Начать новый урок').click();
    await p.locator('#sessionPanel.show').waitFor();
  }
  async function student(p,code){
    await openRole(p,'student');
    await p.locator('#studentCode').fill(code);
    await action(p,'Подключиться').click();
  }
  async function select(p,topic,n){await p.locator('[data-practice-topic="'+topic+'"][data-practice-index="'+n+'"] button').click()}
  async function answer(p,id,value){
    const input=p.locator('[data-answer-input="'+id+'"]');
    await input.fill(value);await input.press('Enter');
  }
  async function panel(p,id){return p.locator('#'+id).textContent()}
  const boardSelector='[data-anchor-id="theory-ratio"]';
  async function pen(p){
    await p.locator('[data-board-tool="pen"]').click();
    const l=p.locator(boardSelector);
    // The supersized lesson frame scrolls internally; use two viewport points
    // proven to hit its ink layer rather than points relative to its top.
    await p.locator('#ratioFormula').scrollIntoViewIfNeeded();
    const [a,b]=await l.evaluate((svg,selector)=>{
      const r=svg.getBoundingClientRect(), points=[];
      for(let y=Math.max(200,r.top+20);y<Math.min(innerHeight-135,r.bottom-20);y+=10){
        const x1=Math.max(240,r.left+125),x2=Math.min(innerWidth-300,r.right-40,x1+145);
        if(x2-x1>=70&&[x1,(x1+x2)/2,x2].every(x=>document.elementFromPoint(x,y)===svg)){
          points.push({x:x1,y},{x:x2,y});break;
        }
      }
      return points;
    },boardSelector);
    assert(a&&b,'visible ink overlay hit targets');
    await p.mouse.move(a.x,a.y);await p.mouse.down();await p.mouse.move(b.x,b.y,{steps:10});await p.mouse.up();
  }
  async function queue(p){return p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey)}

  const direct=await visit({selftest:true});
  const inventory=JSON.parse(await direct.locator('html').getAttribute('data-selftest'));
  assert.equal(inventory.taskCount,36);assert(inventory.answersFinite&&inventory.idsUnique&&inventory.stepsValid);
  assert.deepEqual(Object.values(inventory.topicCounts),[6,6,6,6,6,6]);
  assert.equal(modules.size,0,'standalone route does not need shared modules');
  await answer(direct,'ratio-1','0,2');
  await direct.locator('[data-task-id="ratio-1"].solved').waitFor();
  assert.equal((await db(room)),null);assert.deepEqual(posts,[]);
  await direct.context().close();

  const disk=await visit({disk:true});
  await disk.locator('#rouletteZero').click();
  await disk.locator('#rouletteNum').fill('1');
  await disk.locator('#rouletteCheck').click();
  assert.match(await panel(disk,'rouletteScore'),/1 \/ 1/);
  stopDiskModule=true;
  await openRole(disk,'student');
  await disk.locator('#lessonMessage').getByText(/нужен интернет/).waitFor();
  stopDiskModule=false;
  await disk.context().close();
  assert.equal(await db(room),null);assert.deepEqual(posts,[]);

  const a=await visit(),host=await visit(),b=await visit();
  await student(a,'SYNTHETICA');
  await a.getByText('учитель ещё не открыл занятие',{exact:true}).waitFor();
  assert.equal(await db(room),null);
  await teacher(host,false,true);
  await until(async()=>await panel(a,'sessionWho')==='Фикстура Альфа','first pupil validated');
  await student(b,'SYNTHETICB');
  await until(async()=>await panel(b,'sessionWho')==='Фикстура Бета','second pupil validated');
  await until(async()=>/2\/2/.test(await panel(host,'sessionCount')),'both active');
  assert.deepEqual(auth,['SYNTHETICA','SYNTHETICB']);
  assert.deepEqual(posts,[]);

  await host.locator('[data-nav="theory-ratio"]').click();
  await host.locator('#ratioGood').press('ArrowRight');
  await until(async()=>await a.locator('#ratioGood').inputValue()==='4'&&await b.locator('#ratioGood').inputValue()==='4','slider travels to both pupils');
  await host.locator('[data-example-next="ratio"]').click();
  await until(async()=>await a.locator('[data-example="ratio"] .example-step.visible').count()===2,'example step sync');
  await pen(host);
  await until(async()=>await a.locator(boardSelector+' .board-stroke').count()===1&&await b.locator(boardSelector+' .board-stroke').count()===1,'stroke visible in both browsers');
  const previous=await db(room+'/state/strokes');
  assert.equal(Object.values(previous)[0].done,true);
  await host.reload();await teacher(host,true);
  await until(async()=>await host.locator(boardSelector+' .board-stroke').count()===1,'restore preserves stroke');
  assert.deepEqual(await db(room+'/state/strokes'),previous);
  await host.locator('#boardClear').click();
  await until(async()=>await a.locator(boardSelector+' .board-stroke').count()===0&&await b.locator(boardSelector+' .board-stroke').count()===0,'clear both boards');
  assert.equal(await db(room+'/state/strokes'),null);

  await select(a,'ratio',0);
  await a.locator('[data-answer-input="ratio-1"]').fill('0,7');
  await b.waitForFunction(()=>document.querySelector('[data-answer-input="ratio-1"]').value==='0,7');
  await a.locator('[data-answer-input="ratio-1"]').press('Enter');
  await a.locator('[data-task-id="ratio-1"].failed').waitFor();
  assert.equal(posts.length,0);
  const responses=['0,2','0,32','0,25','0,25','0,36','0,1'];
  for(let i=0;i<responses.length;i++){
    await select(a,'ratio',i);
    await answer(a,'ratio-'+(i+1),responses[i]);
    await a.locator('[data-task-id="ratio-'+(i+1)+'"].solved').waitFor();
  }
  await until(()=>posts.length===1,'complete topic posts automatically');
  const first=posts[0];
  assert.deepEqual([first.studentId,first.studentCode,first.testId,first.correctCount,first.totalCount,first.scorePercent],
    ['fixture-a','SYNTHETICA','EGE-04-GUIDE-RATIO',6,6,100]);
  await until(async()=>/6\/6.*100%.*✓/.test(await panel(host,'classProgress')),'teacher sees acknowledged result');
  await answer(b,'complement-1','0,32');
  await b.locator('[data-task-id="complement-1"].solved').waitFor();
  await until(async()=>/Событие «не» · 1\/1/.test(await panel(host,'classProgress')),'second pupil topic reaches teacher');
  assert.equal(posts.length,1);
  await host.locator('#finishLessonBtn').click();
  await until(()=>posts.length===2,'teacher submits partial practice');
  const second=posts[1];
  assert.deepEqual([second.studentId,second.studentCode,second.testId,second.correctCount,second.totalCount,second.scorePercent],
    ['fixture-b','SYNTHETICB','EGE-04-GUIDE-COMPLEMENT',1,1,100]);
  assert.notEqual(first.eventId,second.eventId);
  await until(async()=>Object.values(await db(room+'/results')).some(row=>row.complement?.submittedStatus==='queued'),'mismatched receipt remains queued');
  const pending=await queue(host);
  assert.equal(pending.length,1);assert.equal(pending[0].eventId,second.eventId);
  mismatch=false;
  await host.reload();
  await until(()=>posts.length===3,'historical queue retries on reload');
  assert.deepEqual(posts[2],second);
  await until(async()=>(await queue(host)).length===0,'matching receipt removes queue item');
  const sheet=await db(room+'/results');
  assert.equal(Object.values(sheet).find(row=>row.complement).complement.submittedStatus,'saved');
  const old=await visit({legacyQueue:true});
  await until(()=>posts.length===4,'preexisting unwrapped queue');
  assert.deepEqual(posts[3],{...legacy,action:'submitTest',programId:'EGE_MATH'});
  await until(async()=>(await queue(old)).length===0,'legacy queue removed');
  assert.equal(new Set(posts.map(p=>p.eventId)).size,3);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  for(const name of ['interactive-lesson-runtime.js','drawing-transport.js','teacher-cursor.js','platform-data.js','realtime-result-queue.js','identity-store.js'])
    assert(modules.has('host:shared/interactive/v1/'+name));
  console.log('EGE 4: 36 preserved exercises, portable probability drill, two admitted pupils, board and topic-grade retry (synthetic only) PASS');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
