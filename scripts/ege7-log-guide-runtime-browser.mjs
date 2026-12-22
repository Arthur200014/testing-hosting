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
const origin='http://127.0.0.1:8779';
const port=19031, base='http://127.0.0.1:'+port, project='demo-ega7-log-'+randomUUID().slice(0,8);
const file='EGA/7/лог-теория.html', subpath='/testing-hosting/', room='sharedGuides/ege06-log-academy-shrek-guide/currentSession';
const teacherCode='SYNTHETIC-EGE7-'+randomUUID().toUpperCase(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('<script type="module">\n'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  '74bb4cbf4d4aab525eeaca2bea2db3acac147a1299fae1e50b094c35788e9972');
const raw=original.toString('utf8');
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
const temp=await mkdtemp(join(tmpdir(),'ega7-log-guide-'));
const standalone=join(temp,'log-guide.html');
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
  browser=await chromium.launch({executablePath:process.env.EGE7_LOG_CHROMIUM||undefined,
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
        assert.match(callback,/^__guideStudent_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        auth.push(code);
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
    await page.locator(role==='teacher'?'#asTeacher':'#asStudent').click();
  }
  async function loginTeacher(page,{restore=false,invalid=false}={}){
    await openRole(page,'teacher');
    const enter=async code=>{
      await page.locator('#teacherCode').fill(code);
      await page.locator('#teacherEnter').click();
    };
    if(invalid){
      await enter('WRONG-FIXTURE');
      await page.getByText('Неверный код.',{exact:true}).waitFor();
      assert.equal(await db(room),null);
    }
    await enter(teacherCode.toLowerCase());
    await page.locator(restore?'#restoreLesson':'#newLesson').click();
    await page.locator('#boardToolbar:not(.hidden)').waitFor();
    await page.locator('#lessonModal.hidden').waitFor({state:'attached'});
  }
  async function enterPupil(page,code){
    await openRole(page,'student');
    await page.locator('#studentJoinCode').fill(code);
    await page.locator('#studentJoin').click();
  }
  const toolbar=page=>page.locator('#boardToolbar:not(.hidden)');
  const readout=(page,id)=>page.locator(id).innerText();
  const go=(page,id)=>page.locator('#chip-'+id).click();
  const baseButton=(page,n)=>page.locator('#s1base button[data-v="'+n+'"]');
  const formula=page=>page.locator('#s1pow annotation').textContent();
  const stroke=page=>page.locator('#s1 .shared-board-layer path[data-stroke]').first();
  async function dragBrick(page){
    const from=page.locator('#s2brick'),to=page.locator('#s2drop');
    await from.scrollIntoViewIfNeeded();
    await to.scrollIntoViewIfNeeded();
    const [a,b]=await Promise.all([from.boundingBox(),to.boundingBox()]);
    const fx=a.x+a.width/2, fy=a.y+a.height/2, tx=b.x+b.width/2,ty=b.y+b.height/2;
    await page.mouse.move(fx,fy);await page.mouse.down();
    await page.mouse.move(tx,ty,{steps:10});
    await page.locator('#s2drop.hot').waitFor();
    await page.mouse.up();
  }
  const teacher=await visit(), learner=await visit(), second=await visit();
  assert.equal(await teacher.locator('#map .mchip').count(),7);
  await go(teacher,'s1');
  await baseButton(teacher,5).click();
  assert.equal(await formula(teacher),'5^{0}=1');
  assert.deepEqual(requests,[],'solo navigation does not fetch collaborative modules');
  assert.equal(await db(room),null);

  await enterPupil(learner,'BAD-FIXTURE');
  await learner.getByText('Тестовый отказ').waitFor();
  assert.equal(await db(room),null);
  await learner.locator('#studentJoinCode').fill('pupil1');
  await learner.locator('#studentJoin').click();
  await learner.getByText('Учитель ещё не открыл совместный урок.',{exact:false}).waitFor();
  await loginTeacher(teacher,{invalid:true});
  await toolbar(learner).waitFor();
  await enterPupil(second,'PUPIL2');
  await toolbar(second).waitFor();
  assert.match(await readout(learner,'#lessonRole'),/Ученик Альфа/);
  assert.match(await readout(second,'#lessonRole'),/Ученик Бета/);
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,1);
  assert.equal(meta.appId,'ege06-log-academy-shrek-guide');
  const seats=await db(room+'/state/guide/participants');
  assert.equal(seats?.['fixture-1']?.studentId,'fixture-1');
  assert.equal(seats?.['fixture-2']?.studentId,'fixture-2');
  assert.equal(await learner.locator('#toolClear').isVisible(),false);
  assert.equal(await teacher.locator('#toolClear').isVisible(),true);
  await teacher.locator('#lessonPeople').click();
  for(const name of ['Учитель','Ученик Альфа','Ученик Бета'])
    await teacher.locator('#participantsList').getByText(name,{exact:true}).waitFor();
  await teacher.locator('#lessonClose').click();

  await baseButton(teacher,10).click();
  await learner.locator('#s1base [data-v="10"].on').waitFor();
  await second.locator('#s1base [data-v="10"].on').waitFor();
  assert.equal(await formula(second),'10^{0}=1');
  assert.equal((await db(room+'/state/guide/s1')).a,10);
  await go(learner,'s2');
  await dragBrick(learner);
  await until(async()=>await readout(teacher,'#s2n')==='1'&&await readout(second,'#s2n')==='1','student drag shared to both peers');
  assert.equal((await db(room+'/state/guide/s2')).n,1);
  assert.equal(await teacher.locator('#s2b annotation').textContent(),'b=2^{1}=2');

  await go(teacher,'s1');await go(second,'s1');
  await teacher.locator('#s1 .note').scrollIntoViewIfNeeded();
  const box=await teacher.locator('#s1 .note').boundingBox();
  const x=box.x+box.width*.3,y=box.y+box.height*.35;
  await teacher.mouse.move(x,y);
  await second.locator('#s1 .teacher-cursor:not(.hidden)').waitFor({state:'attached'});
  assert.equal((await db(room+'/messages/teacherCursor')).anchorId,'s1');
  await teacher.locator('#toolPen').click();
  await teacher.mouse.move(x,y);await teacher.mouse.down();
  await teacher.mouse.move(x+100,y+22,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db(room+'/pads/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy stroke');
  for(const page of [teacher,learner,second]){
    await stroke(page).waitFor({state:'attached'});
    assert.equal(await stroke(page).getAttribute('stroke'),'#e8551e');
    assert.equal(await stroke(page).getAttribute('stroke-width'),'4');
  }
  const wireStroke=Object.values(await db(room+'/pads/strokes'))[0];
  assert.equal(wireStroke.anchorId,'s1');
  assert.equal(wireStroke.authorId,'teacher');
  assert(wireStroke.points[0].x>=0&&wireStroke.points[0].x<=1,'reuses normalized worksheet coordinates');

  await until(async()=>await teacher.evaluate(()=>!!JSON.parse(localStorage.getItem('ege06-log-academy-shrek-guide:host'))?.state?.guide),'legacy teacher backup saved');
  await teacher.reload();
  await loginTeacher(teacher,{restore:true});
  await stroke(teacher).waitFor({state:'attached'});
  assert.deepEqual(await db(room+'/meta'),meta);
  assert.equal(await formula(teacher),'10^{0}=1');
  assert.equal(await readout(teacher,'#s2n'),'1');
  assert.equal(await stroke(second).getAttribute('d'),await stroke(teacher).getAttribute('d'));
  await teacher.locator('#toolClear').click();
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'detached'});
  assert.equal(await db(room+'/pads/boardEpoch'),1);
  // Clearing previously advanced the epoch without deleting old stroke history.
  assert.equal(Object.keys(await db(room+'/pads/strokes')).length,1);

  await second.reload();
  await openRole(second,'student');
  await second.locator('#studentSaved').click();
  await toolbar(second).waitFor();
  assert.match(await readout(second,'#lessonRole'),/Ученик Бета/);
  assert.deepEqual(await second.evaluate(()=>JSON.parse(localStorage.getItem('ege06-log-academy-shrek-guide:student'))),
    {id:'fixture-2',name:'Ученик Бета',code:'PUPIL2'});
  await second.locator('#lessonIdentity').click();
  await second.locator('#asStudent').waitFor();
  await until(async()=>!(await db(room+'/state/guide/participants'))?.['fixture-2']&&
    Object.values((await db(room+'/members'))||{}).some(x=>x.studentId==='fixture-2'&&x.online===false),'student identity releases the existing seat and presence');
  assert.equal(await second.evaluate(()=>localStorage.getItem('egeStudentId')),null);
  assert.deepEqual(auth,['BAD-FIXTURE','PUPIL1','PUPIL2']);

  const disk=await visit({disk:true}), ctx=disk.context();
  await go(disk,'s1');await baseButton(disk,3).click();
  assert.equal(await readout(disk,'#s1pow'),'3^{0}=1','plain TeX fallback when external KaTeX is unavailable');
  await go(disk,'s2');await dragBrick(disk);
  assert.equal(await readout(disk,'#s2n'),'1');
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
  assert.deepEqual(posts,[],'logarithm theory must not send grades');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №7 Логарифмы: KaTeX, автономные станции и перетаскивание, ожидание и два ученика, общая формула, доска и курсор, продолжение комнаты и смена ученика; записей результатов нет.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
