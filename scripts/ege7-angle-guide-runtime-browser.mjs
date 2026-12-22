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
const deps=process.argv[2], katex=process.argv[3]||'node_modules/katex/dist';
const origin='http://127.0.0.1:8789';
const port=19038, base='http://127.0.0.1:'+port, project='demo-ega7-angle-'+randomUUID().slice(0,8);
const file='EGA/7/привидение.html', subpath='/testing-hosting/', room='sharedGuides/ege07-mud-academy-trig-any-angle-guide/currentSession';
const teacherCode='SYNTHETIC-EGE7-'+randomUUID().toUpperCase(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('<script type="module">\n'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  '709f6e4771b6cd10bb667fe436dd2e4463a4dd8fedb6d60b7daef385cda4f46d');
const raw=original.toString('utf8');
const bank=raw.slice(raw.indexOf('const QUESTIONS = ['),raw.indexOf('function chooseOption('));
assert.equal(createHash('sha256').update(bank).digest('hex'),'2795d74469d524f5e2b158cb2d460a73eacf55e934b6fffc126fed14ed70162d');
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
const temp=await mkdtemp(join(tmpdir(),'ega7-angle-guide-'));
const standalone=join(temp,'angle-guide.html');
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
  browser=await chromium.launch({executablePath:process.env.EGE7_ANGLE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(10000);
    await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port}},port);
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
        assert.match(callback,/^__g_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        auth.push(code);
        if(code==='PUPIL1')await sleep(600);
        const responses={PUPIL1:{ok:true,student:{studentId:'fixture-1',studentName:'Ученик Альфа'}},
          PUPIL2:{valid:true,id:'fixture-2',name:'Ученик Бета'}};
        return js(callback+'('+JSON.stringify(responses[code]||{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        posts.push(req.postDataJSON());return r.fulfill({json:{ok:true}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      const katexPrefix='/npm/katex@0.16.9/dist/';
      if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.startsWith(katexPrefix)){
        const asset=u.pathname.slice(katexPrefix.length);
        if(disk)return r.abort();
        if(asset==='katex.min.js'||asset==='contrib/auto-render.min.js')return js(await readFile(join(katex,asset)));
        if(asset==='katex.min.css')return r.fulfill({contentType:'text/css',body:await readFile(join(katex,asset))});
        if(/^fonts\/[A-Za-z0-9_-]+\.woff2?$/.test(asset))
          return r.fulfill({contentType:'font/'+asset.split('.').at(-1),headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(katex,asset))});
      }
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  const launch=page=>page.locator('#lessonFab').click();
  async function openRole(page,role){
    await launch(page);
    await page.locator(role==='teacher'?'#asT':'#asS').click();
  }
  async function loginTeacher(page,{restore=false,invalid=false}={}){
    await openRole(page,'teacher');
    const enter=async code=>{
      await page.locator('#tc').fill(code);
      await page.locator('#te').click();
    };
    if(invalid){
      await enter('WRONG-FIXTURE');
      await page.getByText('Неверный код.',{exact:true}).waitFor();
      assert.equal(await db(room),null);
    }
    await enter(teacherCode.toLowerCase());
    await page.locator(restore?'#restore':'#fresh').click();
    await page.locator('#boardToolbar:not(.hidden)').waitFor();
    await page.locator('#lessonModal.hidden').waitFor({state:'attached'});
  }
  async function enterPupil(page,code,{open=true}={}){
    if(open)await openRole(page,'student');
    await page.locator('#sc').fill(code);
    await page.locator('#sj').click();
  }
  const toolbar=page=>page.locator('#boardToolbar:not(.hidden)');
  const readout=(page,id)=>page.locator(id).innerText();
  const angle=page=>page.locator('#angleSlider');
  const stroke=page=>page.locator('#station1 .shared-board-layer path').first();
  const practiceOption=(page,name)=>page.locator('#options').getByRole('button',{name,exact:true});
  async function answerFirstQuestion(page,{hasKatex=false}={}){
    await practiceOption(page,'5π/6 = π − π/6').click();
    await practiceOption(page,'+').click();
    await practiceOption(page,'Нет, функция остаётся').click();
    if(hasKatex){
      const opts=page.locator('#options .option');
      await opts.first().locator('annotation').waitFor({state:'attached'});
      const i=await opts.evaluateAll(nodes=>nodes.findIndex(el=>el.querySelector('annotation')?.textContent==='\\tfrac12'));
      assert(i>=0);await opts.nth(i).click();
    }else await practiceOption(page,'frac12').click();
    await page.locator('#nextQuestionBtn').waitFor();
  }
  const teacher=await visit(), learner=await visit(), second=await visit();
  await teacher.locator('#startJourneyBtn').click();
  await angle(teacher).press('ArrowRight');
  assert.equal(await readout(teacher,'#angleBig'),'165°');
  assert.equal(await readout(teacher,'#quadrantCard'),'II четверть');
  assert.deepEqual(requests,[],'solo navigation does not fetch collaborative modules');
  assert.equal(await db(room),null);

  await enterPupil(learner,'PUPIL1');
  await learner.getByText('Учитель ещё не открыл совместный урок.',{exact:true}).waitFor();
  assert.equal(await db(room),null,'opening before teacher must not create an empty room');
  assert.deepEqual(auth,[],'no student auth until the shared room is available');
  await loginTeacher(teacher,{invalid:true});
  await enterPupil(learner,'pupil1',{open:false});
  await toolbar(learner).waitFor();
  await learner.locator('#lessonRole').getByText(/Ученик Альфа/).waitFor();
  await enterPupil(second,'PUPIL2');
  await toolbar(second).waitFor();
  assert.match(await readout(learner,'#lessonRole'),/Ученик Альфа/);
  await second.locator('#lessonRole').getByText(/Ученик Бета/).waitFor();
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,1);
  assert.equal(meta.appId,'ege07-mud-academy-trig-any-angle-guide');
  const seats=await db(room+'/state/guide/participants');
  assert.deepEqual(['PUPIL1','PUPIL2'].map(k=>seats?.['code-'+k]?.verifiedStudentId),['fixture-1','fixture-2']);
  assert.equal(await learner.locator('#toolClear').isVisible(),false);
  assert.equal(await teacher.locator('#toolClear').isVisible(),true);
  await teacher.locator('#lessonPeople').click();
  for(const name of ['Учитель','Ученик Альфа','Ученик Бета'])
    await teacher.locator('#participantsList').getByText(name,{exact:true}).waitFor();
  await teacher.locator('#lessonClose').click();

  await teacher.locator('#startJourneyBtn').click();
  await learner.locator('#journey.active').waitFor();
  await second.locator('#journey.active').waitFor();
  await angle(teacher).press('End');
  await until(async()=>await readout(second,'#angleBig')==='720°','slider propagated to both pupils');
  assert.equal(await readout(learner,'#normalizedAngle'),'0°');
  assert.equal((await db(room+'/state/guide/s1')).angle,720);
  await learner.locator('.bridge-step[data-step="2"]').click();
  await teacher.locator('.bridge-step[data-step="2"].active').waitFor();
  await second.locator('.qsign[data-q="3"]').click();
  await teacher.locator('.qsign[data-q="3"].active').waitFor();
  await learner.locator('.gate[data-gate="odd"]').click();
  await second.locator('.gate[data-gate="odd"].active').waitFor();

  await angle(teacher).scrollIntoViewIfNeeded();
  const box=await angle(teacher).boundingBox(),x=box.x+box.width*.3,y=box.y+box.height*.35;
  let cursorX=x;
  await until(async()=>{
    await teacher.mouse.move(++cursorX,y);
    return await second.locator('#station1 .teacher-cursor:not(.hidden)').count()===1;
  },'teacher cursor on the same station');
  assert.equal((await db(room+'/messages/teacherCursor')).anchorId,'station1');
  await teacher.locator('#toolPen').click();
  await teacher.mouse.move(x,y);await teacher.mouse.down();
  await teacher.mouse.move(x+72,y+22,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db(room+'/pads/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy stroke');
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'attached'});
  const wireStroke=Object.values(await db(room+'/pads/strokes'))[0];
  assert.equal(wireStroke.anchorId,'station1');
  assert.equal(wireStroke.authorId,'teacher');
  assert(wireStroke.points[0].x>=0&&wireStroke.points[0].x<=1,'reuses normalized worksheet coordinates');

  await teacher.locator('#toolOff').click();
  await teacher.locator('#startExamBtn').click();
  await learner.locator('#examShell:not([hidden])').waitFor();
  await learner.locator('#questionMath annotation').waitFor({state:'attached'});
  await answerFirstQuestion(learner,{hasKatex:true});
  await until(async()=>(await db(room+'/state/guide/exam'))?.currentStep===4,'completed step is persisted');
  for(const page of [teacher,learner,second]){
    await page.locator('#nextQuestionBtn').waitFor();
    assert.equal(await page.locator('#options .option:enabled').count(),0);
    assert.equal(await page.locator('#formulaTrail .trail-chip').count(),6);
  }
  await learner.locator('#nextQuestionBtn').click();
  await teacher.locator('#progressLabel').getByText('Пример 2 из 20',{exact:true}).waitFor();
  assert.equal((await db(room+'/state/guide/exam')).questionIndex,1);

  await until(async()=>await teacher.evaluate(()=>!!JSON.parse(localStorage.getItem('ege07-mud-academy-trig-any-angle-guide:host'))?.state?.guide),'legacy teacher backup saved');
  await teacher.reload();
  await loginTeacher(teacher,{restore:true});
  await stroke(teacher).waitFor({state:'attached'});
  assert.deepEqual(await db(room+'/meta'),meta);
  assert.equal(await readout(teacher,'#angleBig'),'720°');
  assert.equal(await readout(teacher,'#progressLabel'),'Пример 2 из 20');
  assert.equal(await stroke(second).getAttribute('d'),await stroke(teacher).getAttribute('d'));
  await teacher.locator('#toolClear').click();
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'detached'});
  assert.equal(await db(room+'/pads/boardEpoch'),1);
  assert.equal(Object.keys(await db(room+'/pads/strokes')).length,1);

  await second.reload();
  await openRole(second,'student');
  await second.locator('#savedJoin').click();
  await toolbar(second).waitFor();
  assert.match(await readout(second,'#lessonRole'),/Ученик Бета/);
  assert.deepEqual(await second.evaluate(()=>JSON.parse(localStorage.getItem('ege07-mud-academy-trig-any-angle-guide:student'))),
    {id:'fixture-2',name:'Ученик Бета',code:'PUPIL2'});
  await second.locator('#lessonIdentity').click();
  await second.locator('#asS').waitFor();
  assert.equal(await second.evaluate(()=>localStorage.getItem('egeStudentId')),null);
  assert.deepEqual(auth,['PUPIL1','PUPIL2']);

  const disk=await visit({disk:true}), ctx=disk.context();
  await disk.locator('#startJourneyBtn').click();
  await angle(disk).press('Home');
  assert.equal(await readout(disk,'#angleBig'),'-360°');
  assert.equal(await readout(disk,'#normalizedAngle'),'0°');
  await disk.locator('#startExamBtn').click();
  await answerFirstQuestion(disk);
  assert(requests.every(x=>!x.disk),'offline file does not look for adjacent runtime');
  await ctx.setOffline(false);
  failDiskModule=true;
  await openRole(disk,'student');
  await disk.getByText('Для совместного урока нужен интернет.',{exact:false}).waitFor();
  failDiskModule=false;
  await disk.reload();
  await enterPupil(disk,'PUPIL1');
  await toolbar(disk).waitFor();
  assert(requests.some(r=>r.disk&&r.hostname==='arthur200014.github.io'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(await db(room+'/meta'),meta);
  assert.deepEqual(posts,[],'angle guide must not send grades');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №7 Грязевая академия: автономный круг и практика, два ученика и прежняя комната, четыре общие станции, переход между примерами, курсор и штрихи, восстановление без отправки оценок.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
