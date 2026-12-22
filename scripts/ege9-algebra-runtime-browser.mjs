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
const origin='http://127.0.0.1:8776';
const port=19029, base='http://127.0.0.1:'+port, project='demo-ega9-algebra-'+randomUUID().slice(0,8);
const file='EGA/9/алгебра.html', subpath='/testing-hosting/', room='sharedGuides/ege9-algebra-bikini-bottom-guide-v2/currentSession';
const teacherCode='SYNTHETIC-EGE9-'+randomUUID(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('<script type="module">\n'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  'f57adb2ca675b50cd35e3ad42a5bc4069b8cfd33858e1db8359621190f3b25b8');
const bank=original.indexOf(Buffer.from('// Фоновые пузыри'),bridge);
assert(bank>bridge);
assert.equal(createHash('sha256').update(original.subarray(bank)).digest('hex'),
  '60bbaa9e461c18b7265a5c8ee4b38f24d20f069f1828ee1c7e5ac1640e917fc6');
const raw=original.toString('utf8');
assert.match(raw,/realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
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
const temp=await mkdtemp(join(tmpdir(),'ega9-algebra-'));
const standalone=join(temp,'algebra.html');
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
  browser=await chromium.launch({executablePath:process.env.EGE9_ALGEBRA_CHROMIUM||undefined,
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
        assert.match(callback,/^__egeValidate_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        auth.push(code);
        const responses={PUPIL1:{ok:true,student:{studentId:'fixture-1',studentName:'Ученик Альфа'}},
          PUPIL2:{ok:true,student_id:'fixture-2',student_name:'Ученик Бета'}};
        return js(callback+'('+JSON.stringify(responses[code]||{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        posts.push(req.postDataJSON());return r.fulfill({json:{ok:true}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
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
  const launch=page=>page.locator('#collabLaunch').click();
  async function openRole(page,role){
    await launch(page);
    await page.locator(role==='teacher'?'#roleTeacher':'#roleStudent').click();
  }
  async function loginTeacher(page,{restore=false,invalid=false}={}){
    await openRole(page,'teacher');
    const enter=async code=>{
      await page.locator('#teacherCode').fill(code);
      await page.locator('#teacherForm button[type=submit]').click();
    };
    if(invalid){
      await enter('WRONG-FIXTURE');
      await page.getByText('Неверный код учителя.').waitFor();
      assert.equal(await db(room),null);
    }
    await enter(teacherCode);
    await page.locator(restore?'#teacherContinue':'#teacherNew').click();
    await page.locator('#boardToolbar:not(.hidden)').waitFor();
    await page.locator('#teacherChoiceOverlay.hidden').waitFor({state:'attached'});
  }
  async function enterPupil(page,code){
    await openRole(page,'student');
    await page.locator('#studentCode').fill(code);
    await page.locator('#studentForm button[type=submit]').click();
  }
  const station=(page,name)=>page.locator('#stationGrid .station').filter({hasText:name}).click();
  const mode=(page,id)=>page.locator('.modeBtn[data-mode='+id+']').click();
  const stroke=page=>page.locator('#sharedBoardSvg path[data-stroke-id]').first();
  const toolbar=page=>page.locator('#boardToolbar:not(.hidden)');
  const formula=page=>page.locator('#mainLesson .formulaStage').innerText();
  const balance='Весы Мистера Крабса';
  async function sameFormula(a,b){
    await until(async()=>await a.locator('#mainLesson .formulaStage').count()&&
      await b.locator('#mainLesson .formulaStage').count()&&await formula(a)===await formula(b),'same formula on both pages');
  }
  const teacher=await visit(), pupil=await visit(), second=await visit();
  await station(teacher,balance);
  await teacher.locator('#nextDemo').click();
  assert.match(await teacher.locator('.stepCaption').innerText(),/Вычитаем|Делим|Прибавляем|Убираем|Сначала/);
  assert.deepEqual(requests,[],'the standalone station does not fetch the lesson SDK');
  assert.equal(await db(room),null);

  await enterPupil(pupil,'BAD-FIXTURE');
  await pupil.getByText('Тестовый отказ').waitFor();
  assert.equal(await db(room),null);
  await pupil.locator('#studentCode').fill('PUPIL1');
  await pupil.locator('#studentForm button[type=submit]').click();
  await pupil.getByText('Учитель ещё не открыл занятие. Жду открытия…').waitFor();
  await loginTeacher(teacher,{invalid:true});
  await toolbar(pupil).waitFor();
  await pupil.locator('#collabWho').getByText('Ученик Альфа',{exact:true}).waitFor();
  await enterPupil(second,'PUPIL2');
  await toolbar(second).waitFor();
  await second.locator('#collabWho').getByText('Ученик Бета',{exact:true}).waitFor();
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,2);
  assert.equal(meta.appId,'ege9-algebra-bikini-bottom-guide-v2');
  await until(async()=>{
    const students=await db(room+'/state/guide/students');
    return students?.['s_fixture-1']?.studentId==='fixture-1'&&students?.['s_fixture-2']?.studentId==='fixture-2';
  },'verified legacy identity seats');
  await teacher.locator('#participantsBtn').click();
  for(const name of ['Учитель','Ученик Альфа','Ученик Бета'])
    await teacher.locator('#memberList').getByText(name,{exact:true}).waitFor();
  await teacher.locator('#participantsClose').click();
  assert.equal(await pupil.locator('#boardClear').isVisible(),false);
  assert.equal(await teacher.locator('#boardClear').isVisible(),true);

  await station(teacher,balance);
  await pupil.locator('#stationTitle').getByText(balance,{exact:true}).waitFor();
  await second.locator('#stationTitle').getByText(balance,{exact:true}).waitFor();
  await sameFormula(teacher,pupil);
  const initial=await formula(teacher);
  await teacher.locator('#nextDemo').click();
  await until(async()=>(await db(room+'/state/ui'))?.demoStep===1,'first explained step recorded');
  await sameFormula(teacher,pupil);
  assert.notEqual(await formula(pupil),initial);
  await mode(teacher,'guided');
  await pupil.locator('.modeBtn[data-mode=guided].active').waitFor();
  await sameFormula(teacher,pupil);
  const ui=await db(room+'/state/ui');
  assert.equal(ui.mode,'guided');
  assert.equal(ui.practiceItems.length,1);
  const q=ui.practiceItems[0];
  const options=second.locator('#optionGrid .option');
  const indexFor=async expected=>options.evaluateAll((buttons,expected)=>buttons.findIndex(b=>b.dataset.value===expected),expected);
  const wrong=q.options.find(value=>value!==q.correct);
  await options.nth(await indexFor(wrong)).click();
  await teacher.locator('#feedback.bad').waitFor();
  await options.nth(await indexFor(q.correct)).click();
  for(const page of [teacher,pupil,second])await page.locator('#feedback.good').waitFor();
  assert.deepEqual((await db(room+'/state/ui')).choice.value,q.correct);
  assert.deepEqual((await db(room+'/state/ui')).updatedBy,'s_fixture-2');

  await teacher.mouse.move(350,310);
  await pupil.locator('#teacherCursor.show').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(300,375);await teacher.mouse.down();
  await teacher.mouse.move(510,393,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy stroke');
  for(const page of [teacher,pupil,second]){
    await stroke(page).waitFor({state:'attached'});
    assert.equal(await stroke(page).getAttribute('stroke'),'#e53935');
    assert.equal(await stroke(page).getAttribute('stroke-width'),'5');
  }
  const wireStroke=Object.values(await db(room+'/state/strokes'))[0];
  assert.equal(wireStroke.anchorId,'document');
  assert.equal(wireStroke.authorId,'teacher');
  assert(wireStroke.points[0][0]>100,'original absolute document coordinates');

  await teacher.reload();
  await loginTeacher(teacher,{restore:true});
  await stroke(teacher).waitFor({state:'attached'});
  assert.equal((await db(room+'/meta')).sessionId,meta.sessionId);
  await sameFormula(teacher,pupil);
  await teacher.locator('#feedback.good').waitFor();
  assert.equal(await stroke(pupil).getAttribute('d'),await stroke(teacher).getAttribute('d'));
  const epoch=await db(room+'/state/boardEpoch');
  await teacher.locator('#boardClear').click();
  for(const page of [teacher,pupil,second])await stroke(page).waitFor({state:'detached'});
  assert.equal(await db(room+'/state/boardEpoch'),epoch+1);
  assert.equal(await db(room+'/state/strokes'),null);

  await second.locator('#changeStudentBtn').click();
  await second.locator('#studentCode').waitFor();
  await until(async()=>Object.values((await db(room+'/members'))||{}).some(x=>x.studentId==='fixture-2'&&x.online===false),'normal change-student presence');
  // Normal saved-identity re-entry must use the historical shape and does not
  // ask for the student's code again.
  await second.reload();
  await openRole(second,'student');
  await second.locator('#useSavedStudent').click();
  await toolbar(second).waitFor();
  await second.locator('#collabWho').getByText('Ученик Бета',{exact:true}).waitFor();
  assert.deepEqual(await second.evaluate(()=>JSON.parse(localStorage.getItem('ege9-algebra-bikini-bottom-guide-v2:student'))),
    {id:'fixture-2',name:'Ученик Бета',code:'PUPIL2'});
  assert.deepEqual(auth,['BAD-FIXTURE','PUPIL1','PUPIL2']);

  const disk=await visit({disk:true}), ctx=disk.context();
  await station(disk,'Паром через знак =');
  await mode(disk,'guided');
  await disk.locator('#dragTerm').dragTo(disk.locator('#rightDrop'));
  await disk.locator('#feedback.good').waitFor();
  await mode(disk,'self');
  assert.equal(await disk.locator('.counter').innerText(),'Пример 1 из 15');
  assert(requests.every(x=>!x.disk),'offline file does not look for adjacent runtime');
  await ctx.setOffline(false);
  failDiskModule=true;
  await openRole(disk,'student');
  await disk.getByText('Для совместного урока нужен интернет.',{exact:false}).waitFor();
  failDiskModule=false;
  await disk.reload();
  await openRole(disk,'student');
  await disk.locator('#studentCode').fill('PUPIL1');
  await disk.locator('#studentForm button[type=submit]').click();
  await toolbar(disk).waitFor();
  assert(requests.some(r=>r.disk&&r.hostname==='arthur200014.github.io'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal((await db(room+'/meta')).sessionId,meta.sessionId);
  assert.deepEqual(posts,[],'algebra practice must not send grades');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №9 Алгебра: автономная практика и перетаскивание, ожидание и два ученика, общая формула/ответы, курсор и штрихи, продолжение комнаты, смена ученика; ни одной отправки результата.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
