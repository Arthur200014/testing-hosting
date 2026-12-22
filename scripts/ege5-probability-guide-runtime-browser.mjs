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
const origin='http://127.0.0.1:8765';
const port=19059, base='http://127.0.0.1:'+port, project='demo-ega5-guide-'+randomUUID().slice(0,8);
const file='EGA/5/gaid.html', subpath='/testing-hosting/', room='sharedGuides/ege05-probability-minion-guide-v3/currentSession';
const teacherCode='SYNTHETIC-EGE5-'+randomUUID(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('<script type="module">'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  'd946b3f1f4eb8be88a9039303aafe81eb857e74588c29f6e497758ab5e65f1ff');
const raw=original.toString('utf8');
assert.match(raw,/realtime\.createDrawing\(\{path:strokesPath\}\)/);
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
const temp=await mkdtemp(join(tmpdir(),'ega5-guide-'));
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
        assert.match(callback,/^egeGuide_\w+$/);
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
  const action=(page,name)=>page.locator('#lessonActions').getByRole('button',{name,exact:true});
  async function openRole(page,role){
    await page.locator('#joinFab').click();
    await action(page,role==='teacher'?'🖥️ Войти как учитель':'✏️ Войти как ученик').click();
  }
  async function loginTeacher(page,{restore=false,invalid=false}={}){
    await openRole(page,'teacher');
    if(invalid){
      await page.locator('#teacherCode').fill('WRONG-FIXTURE');
      await action(page,'Войти').click();
      await page.getByText('Неверный код учителя.',{exact:true}).waitFor();
      assert.equal(await db(room+'/meta'),null);
    }
    await page.locator('#teacherCode').fill(teacherCode);
    await action(page,'Войти').click();
    if(restore)await action(page,'Продолжить занятие').click();
    await page.locator('#boardToolbar.connected').waitFor();
    await page.locator('#lessonModal:not(.open)').waitFor({state:'attached'});
  }
  async function enterPupil(page,code){
    await openRole(page,'student');
    await page.locator('#studentCode').fill(code);
    await action(page,'Проверить и войти').click();
  }
  const teacher=await visit(),a=await visit(),b=await visit();
  assert.equal(await teacher.evaluate(()=>window.Probability5.BANK.length),17);
  await teacher.locator('a[href="#p1"]').first().click();
  await teacher.locator('#p1 .prob5-card[data-index="0"] .prob5-question').waitFor();
  const soloTask=await teacher.locator('#p1 .prob5-card[data-index="0"] .prob5-question').textContent();
  await teacher.locator('#p1 .bank-next').click();
  assert.notEqual(await teacher.locator('#p1 .prob5-card[data-index="0"] .prob5-question').textContent(),soloTask);
  await teacher.locator('#p1 .prob5-card[data-index="0"] .prob5-solve').click();
  await teacher.locator('#p1 .prob5-card[data-index="0"] .prob5-detail:not(.hidden)').waitFor();
  assert.deepEqual(requests,[],'ordinary guide does not fetch lesson SDK');
  assert.equal(await db(room),null);

  await enterPupil(a,'PUPIL1');
  await a.locator('#sessionPanel.show').waitFor();
  await a.getByText('учитель ещё не открыл занятие',{exact:true}).waitFor({state:'attached'});
  await a.locator('#sessionWho').getByText('Ученик Альфа',{exact:true}).waitFor({state:'attached'});
  assert.equal(await db(room),null,'waiting does not create an empty room');
  await loginTeacher(teacher,{invalid:true});
  await a.locator('#boardToolbar.connected').waitFor();
  await enterPupil(b,'PUPIL2');
  await b.locator('#boardToolbar.connected').waitFor();
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,4);
  await until(async()=>{
    const students=Object.values((await db(room+'/state/students'))||{});
    return students.some(s=>s.studentId==='fixture-1'&&s.name==='Ученик Альфа')&&students.some(s=>s.studentId==='fixture-2'&&s.name==='Ученик Бета');
  },'both verified participants in the original room');
  await until(async()=>{
    const interactions=await db(room+'/interactions');
    return [1,2,3,4,5].every(n=>interactions?.['prob5-p'+n]?.value?.tasks?.length===2);
  },'all five chapters published in the old wire shape');

  const card=p=>p.locator('#p1 .prob5-card[data-index="0"]');
  const current=await db(room+'/interactions/prob5-p1');
  await teacher.locator('#p1 .bank-next').click();
  await until(async()=> (await db(room+'/interactions/prob5-p1'))?.value?.kind!==current.value.kind,'prototype changed on shared room');
  const sessionTask=(await db(room+'/interactions/prob5-p1')).value.tasks[0];
  for(const p of [teacher,a,b])await card(p).locator('.prob5-question').getByText(sessionTask.q,{exact:true}).waitFor();
  await a.locator('a[href="#p1"]').first().click();
  await card(a).locator('.prob5-input').fill('99');
  for(const p of [teacher,b])await p.waitForFunction(()=>document.querySelector('#p1 .prob5-card[data-index="0"] .prob5-input').value==='99');
  await card(a).locator('.prob5-check').click();
  for(const p of [teacher,a,b])await card(p).locator('.prob5-feedback.bad').getByText('✕ Неверно',{exact:true}).waitFor({state:'attached'});
  await card(b).locator('.prob5-input').fill(sessionTask.a);
  await card(b).locator('.prob5-check').click();
  for(const p of [teacher,a,b])await card(p).locator('.prob5-feedback.good').getByText('✓ Верно',{exact:true}).waitFor({state:'attached'});
  const answer=(await db(room+'/interactions/prob5-answer-p1-c0-shared')).value;
  assert.equal(answer.taskKey,sessionTask.t+':'+sessionTask.signature);
  assert.equal(answer.status,'correct');assert.equal(answer.text,sessionTask.a);

  const solve=card(teacher).locator('.prob5-solve');
  if(await solve.getAttribute('aria-expanded')==='false')await solve.click();
  await card(a).locator('.prob5-detail:not(.hidden)').waitFor({state:'attached'});
  await card(teacher).locator('.p5-exp-next:enabled').click();
  await card(b).locator('.p5-explainer[data-view-step="1"]').waitFor({state:'attached'});

  await teacher.locator('a[href="#p3"]').first().click();
  await teacher.waitForURL(/#p3$/);
  await teacher.locator('#boardPull').click();
  await b.getByText('Учитель переместил вас к своему месту',{exact:true}).waitFor();

  await teacher.locator('#boardSettingsToggle').click();
  await teacher.locator('#boardColor').fill('#2563eb');
  await teacher.locator('#boardWidth').fill('11');
  await teacher.locator('#boardSettingsToggle').click();
  await teacher.locator('[data-board-tool="pen"]').click();
  async function draw(){
    const x=480,y=285;
    await teacher.mouse.move(x,y);await teacher.mouse.down();await teacher.mouse.move(x+125,y+25,{steps:10});await teacher.mouse.up();
    await until(async()=>Object.values((await db(room+'/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy root stroke');
  }
  const stroke=p=>p.locator('#globalBoard path[data-stroke-id]').first();
  await draw();
  for(const p of [a,b]){
    await stroke(p).waitFor({state:'attached'});assert.equal(await stroke(p).getAttribute('stroke'),'#2563eb');
    assert.equal(await stroke(p).getAttribute('stroke-width'),'11');
  }
  await teacher.locator('#boardUndo').click();
  await stroke(a).waitFor({state:'detached'});
  await until(async()=>await db(room+'/strokes')===null,'undo removed the root stroke');
  await draw();
  await teacher.reload();
  await teacher.locator('#boardToolbar.connected').waitFor();
  assert.equal((await db(room+'/meta')).sessionId,meta.sessionId);
  await stroke(teacher).waitFor({state:'attached'});
  await teacher.locator('#boardClear').click();
  await stroke(b).waitFor({state:'detached'});
  await until(async()=>await db(room+'/strokes')===null,'cleared root stroke after board epoch update');
  assert.equal((await db(room+'/state')).boardEpoch,1);

  const disk=await visit({disk:true});
  assert.equal(await disk.evaluate(()=>window.Probability5.BANK.length),17);
  await disk.locator('a[href="#p1"]').first().click();
  await disk.locator('#p1 .bank-next').click();
  assert.equal(requests.filter(x=>x.disk).length,0);
  await disk.context().setOffline(false);failDiskModule=true;
  await disk.locator('#joinFab').click();
  await disk.getByText('Для совместного урока нужен интернет. Гайд можно продолжить самостоятельно.',{exact:true}).waitFor();
  failDiskModule=false;
  await action(disk,'Обновить страницу').click();
  await disk.waitForURL(/#p1$/);
  await loginTeacher(disk,{restore:true});
  assert.equal((await db(room+'/meta')).sessionId,meta.sessionId);
  assert(requests.some(r=>r.disk&&r.name.endsWith('interactive-lesson-runtime.js')));
  assert.deepEqual(auth,['PUPIL1','PUPIL2']);
  assert.deepEqual(posts,[],'individual grades are not part of this guide');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 5 probability guide: unchanged 17-prototype course, waiting/verified pair, shared local answers and solutions, scroll and anchored ink, same room restoration, offline file');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
