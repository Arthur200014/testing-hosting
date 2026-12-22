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
const deps=process.argv[2];
const origin='http://127.0.0.1:8789';
const port=19079, base='http://127.0.0.1:'+port, project='demo-ega11-functions-'+randomUUID().slice(0,8);
const file='EGA/11/gaid.html', subpath='/testing-hosting/', room='sharedGuides/ege11-graph-holocron-shared-guide-v1/currentSession';
const teacherCode='SYNTHETIC-EGE11-'+randomUUID(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('\n<script>'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  '91b0cfc135c7404cc6beea6d3baa4201df11c74ce9a04f4ec0ee5b65935f33b1');
const raw=original.toString('utf8');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('const PROTOS'),raw.indexOf('let ui=freshUi()'))).digest('hex'),'3c2f1083c373138cc7a9daac5d340b8c99a1b4d3cffdc271e6a5a14c255762de');
assert.equal(createHash('sha256').update(raw.slice(raw.indexOf('function guideSolutionSteps'),raw.indexOf('function pairRoot'))).digest('hex'),'2c606a5db586cc750c63610a2890a239b356c18eb6a83d2614363adda6f812eb');
assert.match(raw,/realtime\.createDrawing\(\{path:'pads\/strokes'\}\)/);
assert(!raw.slice(bridge).includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash) && api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega11-functions-'));
const standalone=join(temp,'solo-guide.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
let failDiskModule=false;
async function db(path=''){
  const res=await fetch(base+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(res.status,200);
  return res.json();
}
async function until(fn,label){
  for(let i=0;i<100;i++){if(await fn())return;await sleep(100)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'start emulator');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(10000);
    await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};window.fixtureNotices=[];window.showToast=text=>window.fixtureNotices.push(text)},port);
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({disk,name,hostname:u.hostname});
        if(disk&&failDiskModule&&name==='shared/interactive/v1/interactive-lesson-runtime.js')return r.abort();
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');
        assert.match(callback,/^__guide11_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        auth.push(code);
        const responses={PUPIL1:{ok:true,student:{studentId:'fixture-1',studentName:'Ученик Альфа'}},
          PUPIL2:{ok:true,data:{id:'fixture-2',fullName:'Ученик Бета'}}};
        return js(callback+'('+JSON.stringify(responses[code]||{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        posts.push(req.postDataJSON());return r.fulfill({json:{ok:true}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.href==='https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js')return js(''); // Existing static typesetter is outside the runtime test.
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  const action=(page,name)=>page.locator('#lessonModalActions').getByRole('button',{name,exact:true});
  async function logTeacher(page,{fresh=false,wrong=false}={}){
    await page.locator('#lessonFab').click();await action(page,'Я учитель').click();
    if(wrong){
      await page.locator('#teacherCode').fill('WRONG-FIXTURE');await action(page,'Войти').click();
      await page.getByText('Неверный код',{exact:true}).waitFor();assert.equal(await db(room),null);
    }
    await page.locator('#teacherCode').fill(teacherCode);await action(page,'Войти').click();
    await action(page,fresh?'Начать новый урок':'Восстановить прошлый урок').click();
    await page.locator('#lessonMini').waitFor();
  }
  async function learner(page,code){
    await page.locator('#lessonFab').click();await action(page,'Я ученик').click();
    await page.locator('#studentCode').fill(code);await action(page,'Подключиться').click();
  }
  const slotSelect=slot=>slot==='b'?'[data-slot="b"]':':not([data-slot="b"])';
  const task=(p,slot)=>p.locator('[data-new-task="linear"]'+slotSelect(slot));
  const reveal=(p,slot)=>p.locator('[data-reveal-next="linear"]'+slotSelect(slot));
  const check=(p,slot)=>p.locator('[data-check="linear"]'+slotSelect(slot));
  const center=el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  async function clickContent(control){await control.evaluate(center);await control.click()}
  async function fillContent(control,value){await control.evaluate(center);await control.fill(value)}
  const canvasPainted=(p,id)=>p.waitForFunction(value=>{const el=document.getElementById(value);return el?.getContext('2d').getImageData(0,0,el.width,el.height).data.some(x=>x!==0)},id);
  const a=await visit(),b=await visit(),teacher=await visit();
  assert.equal(await teacher.locator('#protoNav .nav-chip').count(),11);
  assert.equal(await teacher.locator('input[id^="answer-"]').count(),22);
  await canvasPainted(teacher,'model-linear');
  const soloGraph=await teacher.locator('#practice-canvas-linear-b').evaluate(el=>el.toDataURL());
  await clickContent(task(teacher,'b'));
  assert.notEqual(await teacher.locator('#practice-canvas-linear-b').evaluate(el=>el.toDataURL()),soloGraph);
  await clickContent(reveal(teacher,'b'));
  await teacher.locator('#solution-linear-b .solution-line').first().waitFor();
  await teacher.locator('#protoNav [data-proto="log"]').click();
  await teacher.locator('#protoNav [data-proto="log"].active').waitFor();
  assert.equal(requests.length,0,'standalone guide lazily connects only when beginning entry');

  await learner(a,'PUPIL1');
  await a.getByText('Учитель ещё не начал совместный урок.',{exact:true}).waitFor();
  assert.equal(await db(room),null);
  await logTeacher(teacher,{fresh:true,wrong:true});
  const meta=await db(room+'/meta');assert.equal(meta.schemaVersion,1);
  await a.locator('#studentCode').fill('PUPIL1');await action(a,'Подключиться').click();
  await a.locator('#lessonMini').waitFor();
  await learner(b,'PUPIL2');await b.locator('#lessonMini').waitFor();
  await until(async()=>{
    const participants=await db(room+'/state/participants');
    return participants?.code_PUPIL1?.verifiedStudentId==='fixture-1'&&participants?.code_PUPIL2?.verifiedStudentId==='fixture-2';
  },'both verified participants in the exact former namespace and slot keys');
  await teacher.locator('#lessonPeople').click();
  await teacher.locator('#participantsList').getByText('Ученик Бета',{exact:true}).waitFor();
  await action(teacher,'Закрыть').click();
  await teacher.locator('#protoNav [data-proto="linear"]').click();
  await fillContent(teacher.locator('#sl-linear-k'),'3');
  await b.waitForFunction(()=>document.querySelector('#sl-linear-k').value==='3');
  assert.equal(await db(room+'/state/ui/models/linear/k'),3);

  const first=(await db(room+'/state/ui/practice/linear')).task;
  const second=(await db(room+'/state/ui/practicePair/linear')).task;
  assert.notDeepEqual(first.p,second.p);
  await clickContent(task(teacher,'a'));
  await until(async()=>{
    assert.deepEqual(await teacher.evaluate(()=>window.fixtureNotices),[], 'unexpected guide notice');
    const row=await db(room+'/state/ui/practice/linear');
    return JSON.stringify(first)!==JSON.stringify(row.task);
  },'new shared pair task');
  const next=(await db(room+'/state/ui/practice/linear')).task;
  assert.deepEqual((await db(room+'/state/ui/practicePair/linear')).task,second,'other pupil task does not change');
  for(const p of [teacher,a,b]){
    await p.locator('#question-linear').getByText(next.q,{exact:true}).waitFor();
    await canvasPainted(p,'practice-canvas-linear');
  }
  await fillContent(a.locator('#answer-linear'),'9999');await clickContent(check(a,'a'));
  await b.locator('#feedback-linear.bad').waitFor();
  await fillContent(b.locator('#answer-linear'),String(next.answer));await b.locator('#answer-linear').press('Enter');
  for(const p of [teacher,a,b])await p.locator('#feedback-linear.good').waitFor();
  assert.equal(await db(room+'/state/ui/practice/linear/answerText'),String(next.answer));
  assert.equal(await reveal(b,'a').isDisabled(),true);
  await clickContent(reveal(teacher,'a'));
  await b.locator('#solution-linear .solution-line').first().waitFor();
  assert.equal(await db(room+'/state/ui/practice/linear/reveal'),1);

  await teacher.locator('#toolColor').fill('#2563eb');
  await teacher.locator('#toolWidth').fill('11');
  await teacher.locator('#toolPen').click();
  const stroke=p=>p.locator('#globalBoardSurface path').first();
  async function draw(){
    const x=503,y=289;
    await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+150,y+40,{steps:10});await teacher.mouse.up();
    await until(async()=>Object.values((await db(room+'/pads\/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy stroke');
  }
  await draw();
  for(const p of [a,b]){
    await stroke(p).waitFor({state:'attached'});assert.equal(await stroke(p).getAttribute('stroke'),'#2563eb');
    assert.equal(await stroke(p).getAttribute('stroke-width'),'11');
  }
  await b.locator('#toolClear').click();
  await stroke(b).waitFor({state:'attached'});
  assert.equal(await db(room+'/pads/boardEpoch'),0);
  await teacher.locator('#toolUndo').click();
  await stroke(b).waitFor({state:'detached'});
  await until(async()=>await db(room+'/pads\/strokes')===null,'undo removed the stroke');

  await draw();
  await teacher.reload();await logTeacher(teacher);
  assert.deepEqual(await db(room+'/meta'),meta);
  await teacher.locator('#feedback-linear.good').waitFor();
  await stroke(teacher).waitFor({state:'attached'});
  await teacher.locator('#toolClear').click();
  await stroke(b).waitFor({state:'detached'});
  assert.equal(await db(room+'/pads/boardEpoch'),1);
  await teacher.locator('#toolOff').click();
  const model=teacher.locator('#model-linear');
  await model.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const ownedPoint=()=>{
    const r=document.querySelector('[data-board-anchor="model-linear"]').getBoundingClientRect();
    for(const dy of [.4,.5,.6,.7,.3])for(const dx of [.5,.4,.6,.3,.7]){
      const x=Math.round(r.left+r.width*dx),y=Math.round(r.top+r.height*dy);
      if(document.elementFromPoint(x,y)?.closest('[data-board-anchor]')?.dataset.boardAnchor==='model-linear')return{x,y};
    }
    return null;
  };
  await teacher.waitForFunction(ownedPoint);
  const hits=await teacher.evaluate(ownedPoint);
  assert(hits,'the pointer lands on the actual model, not the fixed toolbar, sticky bar or page overlay');
  await teacher.mouse.move(110,40);await sleep(75);
  await Promise.all([
    b.locator('[data-board-anchor="model-linear"] .teacher-cursor:not(.hidden)').waitFor({state:'attached'}),
    until(async()=> (await db(room+'/messages/teacherCursor'))?.anchorId==='model-linear','cursor published for model'),
    teacher.mouse.move(hits.x,hits.y)
  ]);

  const disk=await visit({disk:true});
  await canvasPainted(disk,'model-log');
  await clickContent(task(disk,'a'));
  assert.equal(requests.filter(x=>x.disk).length,0);
  await disk.context().setOffline(false);failDiskModule=true;
  await disk.locator('#lessonFab').click();await action(disk,'Я учитель').click();
  await disk.locator('#teacherCode').fill(teacherCode);await action(disk,'Войти').click();
  await disk.getByText('Для совместного урока нужен интернет. Гайд можно продолжить самостоятельно.',{exact:true}).waitFor();
  failDiskModule=false;await disk.reload();
  await logTeacher(disk);assert.deepEqual(await db(room+'/meta'),meta);
  assert(requests.some(r=>r.disk&&r.name.endsWith('interactive-lesson-runtime.js')));
  assert.deepEqual(auth.sort(),['PUPIL1','PUPIL2']);
  assert.deepEqual(posts,[],'this guide must never submit a result');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 11 functions guide: 11 models and 22 practice cards, student pair, shared graph/answers/solution, styled ink/limits/cursor and restored lesson, standalone HTML');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
