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
const origin='http://127.0.0.1:8796';
const port=19044, base='http://127.0.0.1:'+port, project='demo-ega8-full-'+randomUUID().slice(0,8);
const file='EGA/8/gaid.html', subpath='/testing-hosting/', room='sharedGuides/ege08-pvz-derivative-theory-full-actions-v97/currentSession';
const teacherCode='SYNTHETIC-EGE8-'+randomUUID().toUpperCase(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const raw=original.toString('utf8');
const head=raw.slice(0,raw.indexOf('const PVZ_GUIDE_APP_ID='));
const middle=raw.slice(raw.indexOf('\r\nconst H ='),raw.indexOf('<script type="module">'))
  .replace('  storePendingControlCode(code);\r\n  student=currentResultStudent()',
           '  localStorage.setItem(STUDENT_KEYS.code,code);\r\n  student=currentResultStudent()');
const tail=raw.slice(raw.indexOf('</script>',raw.indexOf('<script type="module">')));
const digest=s=>createHash('sha256').update(s).digest('hex');
assert.equal(digest(head),'903bd9f9f8328f2e81295ed27a921fc8b3bb11e634a459bc7a2ad166face490d');
assert.equal(digest(middle),'e7cb6b94fff71bbbfc8b74f7b032ad85602fdcc3a24b7c23c90ee0f922868f75');
assert.equal(digest(tail),'109c3205bf490883e7697e229413b52a4d41ed7e9919bf3a9bc9c463f9c1fc33');
assert.match(raw,/realtime\.createDrawing\(\{path:'pads\/strokes'\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const FIREBASE_CONFIG=\{[^;]*\};/,'const FIREBASE_CONFIG='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash) && api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega8-full-guide-'));
const standalone=join(temp,'derivative-guide.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], receipts=[], errors=[], unexpected=[];
const queueKey='ege08PvzStationPendingResultsV3';
const legacy={eventId:'legacy-fixture-derivative',taskNumber:8,topicId:'task-08',testId:'EGE08-PVZ-GEOMETRIC-B',testDate:'2026-03-08',
  studentId:'fixture-legacy',studentCode:'SYNTHETICOLD',scorePercent:20,durationSeconds:30,schemaVersion:1};
const accepted=new Map();
let deniedReceipt='';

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
  browser=await chromium.launch({executablePath:process.env.EGE8_FULL_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false,legacyQueue=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(10000);
    await c.addInitScript(({port,legacyQueue,queueKey,legacy})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      const nativeFetch=window.fetch;
      window.fixturePostModes=[];
      window.fetch=function(input,options){
        if(options?.method==='POST')window.fixturePostModes.push(new Request(input,options).mode);
        return nativeFetch.call(this,input,options);
      };
      if(legacyQueue&&!localStorage.getItem('fixture-queue-seeded')){
        localStorage.setItem('fixture-queue-seeded','true');
        localStorage.setItem(queueKey,JSON.stringify([legacy]));
      }
    },{port,legacyQueue,queueKey,legacy});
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
        const callback=u.searchParams.get('callback'),action=u.searchParams.get('action');
        if(action==='checkTestSubmission'){
          const id=u.searchParams.get('eventId'),stored=accepted.get(id);receipts.push(id);
          assert.match(callback,/^pvzResultCheck_\w+$/);
          assert(u.searchParams.has('requestId'));
          for(const field of ['studentCode','studentId','testId','testDate','scorePercent','durationSeconds'])
            assert.equal(u.searchParams.get(field),String(stored?.[field]),'matching result receipt field '+field);
          return js(callback+'('+JSON.stringify({ok:true,eventId:id===deniedReceipt?'a-different-event':id,confirmed:!!stored})+');');
        }
        const code=u.searchParams.get('code');
        assert.equal(action,'validateStudent');
        assert.match(callback,/^(?:__pvzGuide|pvzCb)_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        auth.push({code,shared:callback.startsWith('__pvzGuide')});
        const responses={PUPIL1:{ok:true,student:{studentId:'fixture-1',studentName:'Ученик Альфа'}},
          PUPIL2:{ok:true,data:{studentId:'fixture-2',studentName:'Ученик Бета'}},
          SOLO:{ok:true,student:{studentId:'fixture-solo',studentName:'Ученик Соло'}}};
        return js(callback+'('+JSON.stringify(responses[code]||{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const result=req.postDataJSON();
        assert.equal(result.action,'submitTest');assert.equal(result.programId,'EGE_MATH');
        assert.equal(result.taskNumber,8);assert.equal(result.topicId,'task-08');
        assert.equal(Object.hasOwn(result,'_playerKey'),false);
        posts.push(result);accepted.set(result.eventId,result);
        return r.fulfill({status:204});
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
  const launch=page=>page.locator('#lessonFab').click();
  const button=(page,name)=>page.locator('#lessonModalActions').getByRole('button',{name,exact:true});
  async function openRole(page,role){
    await launch(page);
    await button(page,role==='teacher'?'Я учитель':'Я ученик').click();
  }
  async function enterPupil(page,code){
    await openRole(page,'student');
    await page.locator('#studentCodeShared').fill(code);
    await button(page,'Подключиться').click();
  }
  async function enterTeacher(page,{restore=false,invalid=false}={}){
    await openRole(page,'teacher');
    const enter=async code=>{
      await page.locator('#teacherCodeShared').fill(code);
      await button(page,'Войти').click();
    };
    if(invalid){
      await enter('WRONG-FIXTURE');
      await page.getByText('Неверный код.',{exact:true}).waitFor();
      assert.equal(await db(room),null);
    }
    await enter(teacherCode);
    await button(page,restore?'Восстановить прошлый урок':'Начать новый урок').click();
    await page.locator('#lessonMini:not(.hidden)').waitFor();
  }
  const station=(page,id)=>page.locator('#lawn [data-open="'+id+'"]');
  const seat=(page,code)=>page.locator('#lessonModalBody').locator('[data-person="code_'+code+'"][data-access=approve]');
  const admission=page=>page.locator('#lessonApprovalOverlay:not(.hidden)');
  const stroke=page=>page.locator('.screen.on .shared-board-layer [data-stroke-id]').first();
  const currentQuestion=page=>page.locator('#qCard .qtext');
  const teacher=await visit(), learner=await visit(), second=await visit();
  assert.equal(await teacher.locator('#lawn [data-open]').count(),6);
  await teacher.locator('#btnTheory').click();
  await teacher.locator('#theoryOverlay:not(.hidden)').getByText('📚 Теория по заданию №8',{exact:true}).waitFor();
  assert.equal(await teacher.locator('#theoryOverlayBody').innerText().then(s=>s.includes('Производная')),true);
  assert.deepEqual(requests,[],'opening theory does not load data/room SDK');
  assert.equal(await db(room),null);

  await teacher.locator('#theoryOverlayClose').click();
  await enterPupil(learner,'PUPIL1');
  await learner.getByText('Учитель ещё не открыл урок. Ожидаем…',{exact:true}).waitFor();
  assert.equal(await db(room),null);
  await enterTeacher(teacher,{invalid:true});
  await admission(learner).waitFor();
  await enterPupil(second,'PUPIL2');
  await admission(second).waitFor();
  await until(async()=>{
    const p=(await db(room+'/state/participants'));
    return p?.code_PUPIL1?.verifiedStudentId==='fixture-1'&&p?.code_PUPIL2?.verifiedStudentId==='fixture-2';
  },'both names verified in background without approving');
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,3);
  assert.equal(meta.appId,'ege08-pvz-derivative-theory-full-actions-v97');
  await teacher.locator('#lessonPeople').click();
  await teacher.locator('[data-person="code_PUPIL1"][data-access=deny]').click();
  await learner.getByText('Учитель отклонил заявку',{exact:true}).waitFor();
  await seat(teacher,'PUPIL1').click();
  await seat(teacher,'PUPIL2').click();
  for(const p of [learner,second])await admission(p).waitFor({state:'detached'});
  await button(teacher,'Закрыть').click();
  await teacher.locator('#lessonWho').getByText('Учитель',{exact:true}).waitFor();

  await station(teacher,1).click();
  for(const p of [teacher,learner,second])
    await p.locator('#screen-station.on [data-game="B"]').waitFor();
  assert.equal((await db(room+'/state/nav')).stationId,1);
  await teacher.locator('#btnPad').click();
  await teacher.locator('#padText').fill('Синтетическая заметка: касательная');
  await until(async()=>(await db(room+'/state/notes'))==='Синтетическая заметка: касательная','shared notes stored');
  assert.equal(await learner.locator('#padText').inputValue(),'Синтетическая заметка: касательная');
  await teacher.locator('#padClose').click();

  await teacher.locator('#toolPen').click();
  const visibleStation=teacher.locator('#screen-station.on #stationBody');
  const rect=await visibleStation.boundingBox(),x=rect.x+Math.min(180,rect.width*.30),y=Math.max(210,rect.y+25);
  await teacher.mouse.move(x,y);await teacher.mouse.down();
  await teacher.mouse.move(x+115,y+20,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db(room+'/pads/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy guide stroke');
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'attached'});
  assert.equal(Object.values(await db(room+'/pads/strokes'))[0].authorId,'teacher');
  const originalEpoch=await db(room+'/pads/boardEpoch');
  await teacher.reload();
  await enterTeacher(teacher,{restore:true});
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'attached'});
  assert.equal(await db(room+'/pads/boardEpoch'),originalEpoch);
  assert.deepEqual(await db(room+'/meta'),meta);
  await teacher.locator('#toolClear').click();
  for(const page of [teacher,learner,second])await stroke(page).waitFor({state:'detached'});
  assert.equal(await db(room+'/pads/boardEpoch'),originalEpoch+1);
  await until(async()=>await db(room+'/pads/strokes')===null,'manual clear removes remote stroke records after the epoch advances');
  assert.deepEqual(posts,[],'only practice and annotation never send grades');

  await teacher.locator('#screen-station.on [data-game="B"]').click();
  const picker=teacher.locator('#lessonControlPicker input[type=checkbox]');
  await picker.nth(0).check();await picker.nth(1).check();
  await button(teacher,'Начать контроль').click();
  for(const page of [teacher,learner,second])await currentQuestion(page).waitFor();
  const before=await db(room+'/state/nav');
  assert.equal(before.key,'B');
  assert.deepEqual(before.controlPlayers.map(p=>p.participantId),['code_PUPIL1','code_PUPIL2']);
  await learner.locator('#qOpts .opt').first().click();
  await learner.locator('#qEx .next button').click();
  await until(async()=>(await db(room+'/state/nav'))?.turnIndex===1,'first answer moves control turn to second pupil');
  await second.locator('#qOpts .opt').first().click();
  await until(async()=>+(await db(room+'/state/nav'))?.controlStats?.code_PUPIL2?.completed===1,'second real control answer recorded');
  const answering=await db(room+'/state/nav');
  deniedReceipt=answering.controlEventIds.code_PUPIL2;
  await teacher.locator('#lessonFinishGame').click();
  await until(async()=>posts.some(p=>p.studentId==='fixture-1')&&posts.some(p=>p.studentId==='fixture-2'),'both actual answers produce personal synthetic scores');
  for(const page of [learner,second])assert.deepEqual(await page.evaluate(()=>window.fixturePostModes),['no-cors']);
  await until(async()=>receipts.includes(deniedReceipt)&&receipts.includes(answering.controlEventIds.code_PUPIL1),'each result is confirmed through portable receipt query');
  await learner.locator('#screen-result.on .submit-state.ok').waitFor();
  const rejected=posts.find(p=>p.eventId===deniedReceipt);
  assert.equal(rejected.maxScore,1);
  assert.equal(rejected.early,true);
  assert.equal(rejected.mode,'shared-alternating-station-control');
  assert.equal(rejected.studentCode,'PUPIL2');
  assert.equal(rejected.testId,'EGE08-PVZ-GEOMETRIC-B');
  await second.locator('#screen-result.on .submit-state.wait').getByText(/подтверждение ещё не получено/).waitFor();
  assert(await second.evaluate(({key,eventId})=>JSON.parse(localStorage.getItem(key)||'[]').some(p=>p.eventId===eventId),{key:queueKey,eventId:deniedReceipt}));
  deniedReceipt='';
  await second.reload();
  await until(async()=>posts.filter(p=>p.eventId===rejected.eventId).length>=2,'same queued payload sent again after reload');
  assert.deepEqual(posts.filter(p=>p.eventId===rejected.eventId).at(-1),rejected);
  await until(async()=>await second.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length===0,queueKey),'matching portable receipt clears the pending result');

  const legacyPage=await visit({legacyQueue:true});
  await until(async()=>accepted.has(legacy.eventId),'standalone old plain queue retries');
  await until(async()=>await legacyPage.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length===0,queueKey),'standalone known result becomes confirmed');
  assert.deepEqual(accepted.get(legacy.eventId),{...legacy,action:'submitTest',programId:'EGE_MATH'});
  const solo=await visit();
  await station(solo,1).click();
  await solo.locator('#screen-station.on [data-game="B"]').click();
  await solo.locator('#studentCode').fill('SOLO');
  await solo.locator('#btnLogin').click();
  await currentQuestion(solo).waitFor();
  await until(async()=>await solo.evaluate(()=>localStorage.getItem('egeStudentId'))==='fixture-solo','standalone provisional login verified');
  assert(auth.some(x=>x.code==='SOLO'&&!x.shared),'standalone auth uses the common data bridge');
  assert.deepEqual(auth.filter(x=>x.shared).map(x=>x.code),['PUPIL1','PUPIL2']);

  const disk=await visit({disk:true}), ctx=disk.context();
  await disk.locator('#btnTheory').click();
  await disk.locator('#theoryOverlay:not(.hidden)').getByText('📚 Теория по заданию №8',{exact:true}).waitFor();
  await disk.locator('#theoryOverlayClose').click();
  assert(requests.every(x=>!x.disk),'offline file does not look for adjacent runtime');
  await ctx.setOffline(false);
  failDiskModule=true;
  await openRole(disk,'teacher');
  await disk.locator('#teacherCodeShared').fill(teacherCode);
  await button(disk,'Войти').click();
  await button(disk,'Восстановить прошлый урок').click();
  await disk.getByText(/Для совместного урока нужен интернет/).waitFor();
  failDiskModule=false;
  await disk.reload();
  await enterTeacher(disk,{restore:true});
  assert(requests.some(r=>r.disk&&r.hostname==='arthur200014.github.io'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(await db(room+'/meta'),meta);

  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №8: автономная теория, допуск двух учеников и доска, очередность контроля, два личных результата, подтверждение и точный повтор, старая очередь и восстановление прежней комнаты.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
