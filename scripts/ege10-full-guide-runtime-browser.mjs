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
const port=19071, base='http://127.0.0.1:'+port, project='demo-ega10-guide-'+randomUUID().slice(0,8);
const file='EGA/10/gaid.html', subpath='/testing-hosting/', room='sharedGuides/ege10-minecraft-guide-v15-stable-ui-systems/currentSession';
const teacherCode='SYNTHETIC-EGE10-'+randomUUID().toUpperCase(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file),marker=Buffer.from('<script type="module">');
const bridge=original.indexOf(marker);assert(bridge>0);
// Preserve the #521 protected prefix, admitting only the exact reviewed additions
// made by RT-05 (37c5e8e) and the TAS-only pointer fix. Verify placement and uniqueness.
const approvedTasAdditions=[
  [224174, "37c5e8e RT-05 practice reset callback", Buffer.from("    if(window.__minecraftTasMode)lab.__tasClearEquation=()=>{eqOK=false;$$('.eq-choice',lab).forEach(x=>x.classList.remove('selected','correct','wrong'));$('.practice-finish',lab)?.classList.remove('show');eqMsg.className='practice-msg eq-msg';eqMsg.textContent='Сначала сделай всю таблицу зелёной.';refresh()};\n")],
  [61454, "TAS-only passive collaboration pointer CSS", Buffer.from("\n/* TAS-only: passive collaboration chrome must not block lesson controls. */\n#collabPanel:has(>[data-tas-status]){pointer-events:none}#collabPanel:has(>[data-tas-status]) button{pointer-events:auto}")],
  [41, "37c5e8e RT-05 hosted handshake bootstrap", Buffer.from("<script>\nwindow.__minecraftTasMode=new URLSearchParams(location.search).get('tas')==='1';\nwindow.__minecraftEarlyTas=null;\nwindow.__minecraftCaptureTas=e=>{if(!window.__minecraftEarlyTas&&e.source===parent&&['https://arthur200014-testing-hosting-8c4e.twc1.net','http://127.0.0.1:18081'].includes(e.origin)&&e.data?.type==='tas:interactive-channel'&&e.data.protocolVersion===1&&e.ports?.length===1)window.__minecraftEarlyTas=e};\nif(window.__minecraftTasMode)addEventListener('message',window.__minecraftCaptureTas);\n</script>\n")],
];
let originalPrefix=original.subarray(0,bridge);
// Descending offsets ensure removal never moves a not-yet-checked addition.
for(const [at,label,bytes] of approvedTasAdditions){
  assert.equal(originalPrefix.indexOf(bytes),at,label+' placement');
  assert.equal(originalPrefix.lastIndexOf(bytes),at,label+' uniqueness');
  originalPrefix=Buffer.concat([originalPrefix.subarray(0,at),originalPrefix.subarray(at+bytes.length)]);
}
assert.equal(createHash('sha256').update(originalPrefix).digest('hex'),'2d96fc2818962e065f920b2fcd7919922ce9986ab7be620cc7445ca93fd6d2cd');
const moduleEnd=original.indexOf(Buffer.from('</script>'),bridge);assert(moduleEnd>bridge);
assert.equal(createHash('sha256').update(original.subarray(moduleEnd+9)).digest('hex'),'abd842f49fe7cc6893456c6faac04a1e02c4b5f0b6200a07692f7f950fc84692');
const raw=original.toString('utf8');
assert.match(raw,/realtime\.createDrawing\(\{path:STROKES\}\)/);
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
const temp=await mkdtemp(join(tmpdir(),'ega10-full-guide-'));
const standalone=join(temp,'minecraft-guide.html');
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
          PUPIL2:{ok:true,student:{id:'fixture-2',name:'Ученик Бета'}}};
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
  const launch=page=>page.locator('#collabLauncher').click();
  async function enterPupil(page,code){
    await launch(page);await page.locator('#chooseStudent').click();
    if(code){await page.locator('#studentPersonalCode').fill(code);await page.locator('#studentJoinBtn').click();}
    else await page.locator('#useCachedStudent').click();
  }
  async function teacherLogin(page,code=teacherCode){
    await launch(page);await page.locator('#chooseTeacher').click();
    await page.locator('#teacherCodeInput').fill(code);await page.locator('#teacherLoginBtn').click();
  }
  async function openRoom(page,{resume=false,unlocked=false}={}){
    if(!unlocked)await teacherLogin(page);
    await page.locator(resume?'#teacherContinueBtn':'#teacherNewBtn').click();
    await page.locator('#collabPanel:not([hidden])').waitFor();
  }
  const practice=page=>page.locator('[data-practice-carousel="p1"]');
  const slide=page=>practice(page).locator('.practice-condition');
  const stepCount=page=>practice(page).locator('.practice-solution-step.show').count();
  const stroke=page=>page.locator('#sharedBoardLayer path[data-stroke-id]');
  const panel=page=>page.locator('#collabPanel:not([hidden])');
  const schema=()=>db(room+'/state');
  const learner=await visit(),second=await visit(),teacher=await visit();
  await teacher.locator('#pricePct').press('End');
  await teacher.getByText('70%',{exact:true}).first().waitFor();
  const originalProblem=await slide(teacher).textContent();
  await practice(teacher).locator('[data-practice-dir="1"]').click();
  assert.notEqual(await slide(teacher).textContent(),originalProblem);
  assert.deepEqual(requests,[],'local practice has no collaborative network dependency');
  assert.equal(await db(room),null);

  await enterPupil(learner,'PUPIL1');
  await learner.locator('#studentMsg').getByText(/Учитель ещё не открыл/).waitFor();
  assert.equal(await db(room),null,'waiting learner does not create a room');
  await teacherLogin(teacher,'WRONG-FIXTURE');
  await teacher.getByText('Неверный код учителя.',{exact:true}).waitFor();
  await teacher.locator('#teacherCodeInput').fill(teacherCode);await teacher.locator('#teacherLoginBtn').click();
  await openRoom(teacher,{unlocked:true});
  await panel(learner).waitFor();await enterPupil(second,'PUPIL2');await panel(second).waitFor();
  await until(async()=>{const s=await schema();const ids=Object.values(s?.guide?.students||{}).map(v=>v.studentId);return ids.includes('fixture-1')&&ids.includes('fixture-2')},'both pupils verified');
  assert.equal((await schema()).schemaVersion,4);const sid=(await schema()).sessionId;
  await teacher.locator('#collabMembers').getByText(/Ученик Альфа/).waitFor();
  await teacher.locator('#collabMembers').getByText(/Ученик Бета/).waitFor();

  await teacher.locator('#pricePct').press('Home');
  await until(async()=> (await learner.locator('#pricePct').inputValue())==='1'&&(await second.locator('#pricePct').inputValue())==='1','price slider synchronized to both');
  await teacher.locator('#eqStackNext').click();
  await until(async()=> (await learner.locator('#eqStackState').inputValue())==='2','equation step unlocked remotely');
  const slate=await slide(teacher).textContent();await practice(teacher).locator('[data-practice-dir="1"]').click();
  await until(async()=>{const p=await slide(teacher).textContent();return p!==slate&&(await slide(learner).textContent())===p&&(await slide(second).textContent())===p},'same practice variant on all screens');
  const select=practice(teacher).locator('select[data-answer]').first(),answer=await select.getAttribute('data-answer');
  const wrong=(await select.locator('option').evaluateAll(list=>list.map(x=>x.value))).find(value=>value&&value!==answer);
  assert(wrong);await select.selectOption(wrong);
  await practice(learner).locator('select.bad').first().waitFor();
  await select.selectOption(answer);await practice(learner).locator('select.good').first().waitFor();
  await practice(teacher).locator('.practice-solution-next').click();
  await until(async()=> (await stepCount(learner))===1&&(await stepCount(second))===1,'worked solution mirrored');

  async function positionChapter(page,id){
    // Arrange viewport before the tested teacher-pull button. Sticky TOC padding
    // is not part of this test and differs with the height of the current labs.
    await page.locator('#'+id).evaluate(el=>window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-105,behavior:'instant'}));
    await until(async()=>page.locator('#'+id).evaluate(el=>Math.abs(el.getBoundingClientRect().top-105)<85),'position '+id);
  }
  await positionChapter(learner,'p1');await positionChapter(teacher,'p7');
  await teacher.locator('#pullStudentsBtn').click();
  await until(async()=>learner.evaluate(()=>Math.abs(document.getElementById('p7').getBoundingClientRect().top)<220),'pupil pulled to same chapter');
  const pull=await db(room+'/messages/teacherPull');assert.equal(pull.anchorId,'p7');assert(Number.isFinite(pull.at));
  await teacher.mouse.move(900,260);await learner.locator('#teacherCursor:not([hidden])').waitFor();
  await teacher.locator('#toggleBoardBtn').click();await teacher.locator('[data-board-tool="pencil"]').click();
  const point=await teacher.locator('#p7').evaluate(el=>{const r=el.getBoundingClientRect();return{x:Math.min(innerWidth-120,r.left+r.width*.6),y:Math.max(230,Math.min(innerHeight-140,r.top+200))}});
  await teacher.mouse.move(point.x,point.y);await teacher.mouse.down();await teacher.mouse.move(point.x+95,point.y+40,{steps:10});await teacher.mouse.up();
  await stroke(learner).first().waitFor({state:'attached'});await stroke(second).first().waitFor({state:'attached'});
  await until(async()=>Object.values((await schema()).strokes||{}).some(s=>s.done&&s.color==='#e53935'&&s.points?.length>2),'styled normalized stroke persisted');
  await teacher.locator('#boardClearAll').click();await stroke(learner).first().waitFor({state:'detached'});

  await teacher.reload();await openRoom(teacher,{resume:true});assert.equal((await schema()).sessionId,sid);
  await until(async()=> (await teacher.locator('#pricePct').inputValue())==='1'&&(await stepCount(teacher))===1,'restored guide rehydrates input and worked solution').catch(async error=>{
    console.error('restore fixture',{value:await teacher.locator('#pricePct').inputValue(),steps:await stepCount(teacher),variant:await slide(teacher).textContent(),records:Object.values(await db(room+'/interactions')||{}).map(r=>[r.type,r.key,r.value])});throw error;
  });
  await teacher.locator('#leaveCollabBtn').click();await launch(teacher);await teacher.locator('#chooseTeacher').click();
  await teacher.locator('#teacherCodeInput').fill(teacherCode);await teacher.locator('#teacherLoginBtn').click();await openRoom(teacher,{unlocked:true});
  await until(async()=> (await schema()).sessionId!==sid,'new room incarnation cleanly replaces old');
  await learner.locator('#cachedStudentBox:not([hidden]) #cachedStudentName').getByText('Ученик Альфа',{exact:true}).waitFor();
  await learner.locator('#useCachedStudent').click();await panel(learner).waitFor();
  await until(async()=>Object.values((await schema()).guide.students||{}).some(x=>x.studentId==='fixture-1'),'same cached student rejoins clean room');
  assert.equal(await db(room+'/interactions'),null);

  const disk=await visit({disk:true});await disk.locator('#pricePct').press('End');
  assert.equal(await disk.locator('#pricePct').inputValue(),'70');
  await practice(disk).locator('[data-practice-dir="1"]').click();await slide(disk).waitFor();
  assert(requests.every(x=>!x.disk),'local single HTML uses no external module for math');
  failDiskModule=true;await teacherLogin(disk);
  await disk.getByText('Не удалось загрузить совместный урок.',{exact:true}).waitFor();
  assert(requests.some(r=>r.disk&&r.hostname==='arthur200014.github.io'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(auth.sort(),['PUPIL1','PUPIL2']);assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log('EGE 10 Guide Chromium PASS: two pupils, live slider and equation step, practice variant/correction/solution, anchored ink/cursor/pull, restore/replacement, standalone, and no score submission.');
} finally {await browser?.close();emulator.kill();await rm(temp,{recursive:true,force:true});}
