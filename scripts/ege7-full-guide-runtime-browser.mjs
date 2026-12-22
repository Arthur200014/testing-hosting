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
const origin='http://127.0.0.1:8791';
const port=19042, base='http://127.0.0.1:'+port, project='demo-ega7-full-'+randomUUID().slice(0,8);
const file='EGA/7/gaid.html', subpath='/testing-hosting/', room='sharedGuides/ege07-swamp-guide-shrek-scroll-v3/currentSession';
const teacherCode='SYNTHETIC-EGE7-'+randomUUID().toUpperCase(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('<script type="module">\r\n'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  'e969887989452b3728bb626be9c0d157eee7830999ad2da7a3f4fafbbb567113');
const moduleEnd=original.indexOf(Buffer.from('</script>'),bridge);
assert(moduleEnd>bridge);
assert.equal(createHash('sha256').update(original.subarray(moduleEnd)).digest('hex'),
  '98b73a9a3d1be9959624ca978a2b93fd1d6cc18d01ac8098d55b4633499b1ac9');
const raw=original.toString('utf8');
assert.match(raw,/realtime\.createDrawing\(\{path:'strokes'\}\)/);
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
const temp=await mkdtemp(join(tmpdir(),'ega7-full-guide-'));
const standalone=join(temp,'swamp-guide.html');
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
  browser=await chromium.launch({executablePath:process.env.EGE7_FULL_CHROMIUM||undefined,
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
          PUPIL2:{valid:true,id:'fixture-2',name:'Ученик Бета'}};
        return js(callback+'('+JSON.stringify(responses[code]||{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        posts.push(req.postDataJSON());return r.fulfill({json:{ok:true}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if((u.hostname==='cdn.jsdelivr.net'||u.hostname==='cdnjs.cloudflare.com')&&/mathjax/i.test(u.pathname))return r.abort();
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
  const launch=page=>page.locator('#joinFab').click();
  const button=(page,name)=>page.locator('#lessonActions').getByRole('button',{name,exact:true});
  async function openRole(page,role){
    await launch(page);
    await button(page,role==='teacher'?'🖥️ Войти как учитель':'✏️ Войти как ученик').click();
  }
  async function enterPupil(page,code,{open=true}={}){
    if(open)await openRole(page,'student');
    await page.locator('#studentCode').fill(code);
    await button(page,'Проверить и войти').click();
  }
  async function enterTeacher(page,code){
    await page.locator('#teacherCode').fill(code);
    await button(page,'Войти').click();
  }
  const toolbar=page=>page.locator('#boardToolbar.connected');
  const box=page=>page.locator('#sessionPanel.show');
  const status=page=>page.locator('#sessionStatus');
  const practice=page=>page.locator('#practice-powers');
  const slot=(page,key='powers-a')=>page.locator('[data-pair-slot="'+key+'"]');
  const stroke=page=>page.locator('#globalBoard path[data-stroke-id]').first();
  const active=page=>page.evaluate(()=>({
    a:window.GuidePair.active['powers-a'].tex,b:window.GuidePair.active['powers-b'].tex
  }));
  function hasTex(item){return typeof item?.item?.tex==='string'&&Number.isFinite(item.item.answer)}

  const teacher=await visit(), learner=await visit(), second=await visit();
  assert.equal(await teacher.locator('[data-pair-slot]').count(),10);
  await slot(teacher).locator('.pair-readable-math').waitFor();
  const localStart=await active(teacher);
  await slot(teacher).locator('.pair-new').click();
  const localNext=await active(teacher);
  assert.notEqual(localNext.a,localStart.a);
  assert.equal(localNext.b,localStart.b);
  assert.deepEqual(requests,[],'solo navigation does not fetch collaborative modules');
  assert.equal(await db(room),null);
  await enterPupil(learner,'PUPIL1');
  await box(learner).locator('#sessionMiniToggle').click();
  await status(learner).getByText('учитель ещё не открыл занятие',{exact:true}).waitFor();
  assert.equal(await db(room),null,'waiting learner does not create a room');

  await openRole(teacher,'teacher');
  await enterTeacher(teacher,'WRONG-FIXTURE');
  await teacher.getByText('Неверный код учителя.',{exact:true}).waitFor();
  assert.equal(await db(room),null);
  await enterTeacher(teacher,teacherCode);
  await toolbar(teacher).waitFor();
  await toolbar(learner).waitFor();
  await enterPupil(second,'PUPIL2');
  await toolbar(second).waitFor();
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,4);
  assert.equal(meta.appId,'ege07-swamp-guide-shrek-scroll-v3');
  const members=Object.values(await db(room+'/members'));
  assert(members.some(m=>m.role==='teacher'&&m.online));
  assert.deepEqual(members.filter(m=>m.role==='student').map(m=>m.studentId).sort(),['fixture-1','fixture-2']);
  await box(teacher).locator('#sessionMiniToggle').click();
  await box(teacher).getByText('2 учеников',{exact:true}).waitFor();
  assert.equal(await slot(learner).locator('.pair-solve').isEnabled(),false);
  assert.equal(await slot(teacher).locator('.pair-solve').isEnabled(),true);

  const items=async()=>await db(room+'/questions/items');
  const initial=await items();
  assert.equal(Object.keys(initial).length,10);
  assert(Object.values(initial).every(hasTex));
  await slot(teacher).locator('.pair-new').click();
  await until(async()=>(await items())['powers-a'].item.tex!==initial['powers-a'].item.tex,'single task regenerated');
  const first=await items();
  assert.equal(first['powers-b'].item.tex,initial['powers-b'].item.tex);
  await practice(teacher).locator('.pair-other-prototype').click();
  await until(async()=>(await items())['powers-b'].item.tex!==first['powers-b'].item.tex,'pair prototype regenerated');
  const bank=await items(),a=bank['powers-a'].item,b=bank['powers-b'].item;
  assert.notEqual(a.tex,b.tex);
  assert.notEqual(a.tex,first['powers-a'].item.tex);
  await until(async()=>(await active(learner)).a===a.tex&&(await active(second)).b===b.tex,'both assigned questions reach both browser pages');

  await slot(learner).locator('input').fill(String(a.answer+1));
  await slot(learner).locator('.pair-check').click();
  await slot(second).getByText(/Пока неверно/).waitFor();
  await slot(learner).locator('input').fill(String(a.answer));
  await slot(learner).locator('.pair-check').click();
  await slot(teacher).getByText(/Правильно/).waitFor();
  await slot(second).getByText(/Правильно/).waitFor();
  const answerKey=await db(room+'/interactions/pair-check-powers-a');
  assert.equal(answerKey.value.ok,true);
  assert.equal(answerKey.value.tex,a.tex);

  await slot(teacher).locator('.pair-solve').click();
  await slot(teacher).locator('.pair-next-step').click();
  await until(async()=>await slot(second).locator('.pair-step').count()===2,'second solution line travels to the pupil');
  assert.equal(await slot(second).locator('.pair-next-step').isEnabled(),false);
  assert.equal((await db(room+'/interactions/pair-solution-powers-a')).value.count,2);

  await practice(teacher).locator('h1').scrollIntoViewIfNeeded();
  await teacher.locator('#boardPull').click();
  await learner.getByText('Учитель переместил вас к своему месту',{exact:true}).waitFor();
  await second.getByText('Учитель переместил вас к своему месту',{exact:true}).waitFor();
  assert(Object.values(await db(room+'/messages')).some(x=>x.payload?.type==='pullScroll'));

  await teacher.locator('[data-board-tool="pen"]').click();
  const rect=await practice(teacher).locator('h1').boundingBox();
  const x=rect.x+Math.min(180,rect.width*.25),y=rect.y+Math.min(20,rect.height/2);
  await teacher.mouse.move(x,y);await teacher.mouse.down();
  await teacher.mouse.move(x+115,y+20,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db(room+'/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy guide stroke');
  for(const page of [teacher,learner,second]){
    await stroke(page).waitFor({state:'attached'});
    assert.equal(await stroke(page).getAttribute('stroke'),'#a13c1f');
    assert.equal(await stroke(page).getAttribute('stroke-width'),'5');
  }
  const wireStroke=Object.values(await db(room+'/strokes'))[0];
  assert.equal(wireStroke.anchorId,'practice-powers');
  assert.equal(wireStroke.authorId,'teacher');

  await teacher.reload();
  await toolbar(teacher).waitFor();
  await stroke(teacher).waitFor({state:'attached'});
  assert.deepEqual(await db(room+'/meta'),meta);
  await until(async()=>(await active(teacher)).a===a.tex,'generated condition restored');
  await slot(teacher).getByText(/Правильно/).waitFor();
  assert.equal(await slot(teacher).locator('input').inputValue(),String(a.answer));
  assert.equal(await slot(teacher).locator('.pair-step').count(),2);
  await slot(learner).locator('input').fill(String(a.answer+2));
  await until(async()=>await slot(teacher).locator('input').inputValue()===String(a.answer+2),'later unchecked edit reaches teacher');
  await teacher.reload();
  await toolbar(teacher).waitFor();
  await until(async()=>await slot(teacher).locator('input').inputValue()===String(a.answer+2),'later edit survives reload');
  assert.equal(await slot(teacher).locator('.pair-feedback').innerText(),'');
  await teacher.locator('#boardClear').click();
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'detached'});
  assert.equal(await db(room+'/state/boardEpoch'),1);
  assert.equal(await db(room+'/strokes'),null);
  assert.deepEqual(auth,['PUPIL1','PUPIL2']);

  const disk=await visit({disk:true}), ctx=disk.context();
  await slot(disk).locator('.pair-readable-math').waitFor();
  const solo=await active(disk);
  await slot(disk).locator('.pair-new').click();
  assert.notEqual((await active(disk)).a,solo.a);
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
  assert.deepEqual(posts,[],'full guide must not send grades');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №7 Болотный свиток: парные задания и индивидуальная генерация, ответы и решения, доска и переход к учителю, прежняя комната, восстановление и автономные формулы без записи оценок.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
