import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],port=19079,emulatorBase='http://127.0.0.1:'+port,subpath='/testing-hosting/',file='EGA/16/gaid.html';
const project='demo-ega16-'+randomUUID().slice(0,8),teacherCode='EGE16-'+randomUUID().slice(0,8).toUpperCase();
const alpha={code:'SIMPSONSA',studentId:'fixture-alpha',name:'Фикстура <Альфа>'};
const beta={code:'SIMPSONSB',studentId:'fixture-beta',name:'Фикстура Бета'};
const app='sharedGuides/ege16-simpsons-guide-v5-realbank/currentSession';
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('const FIREBASE_CONFIG='),end=raw.indexOf('baselineState=defaultDoc();');
assert.equal(digest(raw.slice(0,start)), 'eee1a1feb7a00cf6c7cdd4e71c406c8a2e0e690b439bcfff83a5e884c779d8f9');
assert.equal(digest(raw.slice(end+'baselineState=defaultDoc();'.length)), 'e8ff3d3893f109ebf934dc1df3febc6b40cc85a57e73931b6586e629a74e8e67');
assert(!/gstatic\.com\/firebasejs|script\.google\.com\/macros/.test(raw));
const fixture=raw.replace(/const FIREBASE_CONFIG\s*=\s*\{[^;]*\};/,'const FIREBASE_CONFIG='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/TEACHER_CODE='[^']+'/,"TEACHER_CODE='"+teacherCode+"'");
assert(!fixture.includes('.firebasedatabase.app')&&fixture.includes("TEACHER_CODE='"+teacherCode+"'"));
const server=createServer();
await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const temp=await mkdtemp(join(tmpdir(),'ega16-simpsons-'));
const standalone=join(temp,'simpsons.html');
await writeFile(standalone,fixture);
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/student'");
assert(api.includes(origin+'/student'));
const auth=[],errors=[],unexpected=[],modules=new Set();
let blockDiskModules=false;

async function db(path=''){
  const output=await fetch(emulatorBase+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(output.status,200);return output.json();
}
async function until(fn,label){
  for(let i=0;i<100;i++){if(await fn())return;await sleep(100)}
  throw new Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'emulator');
  browser=await chromium.launch({executablePath:process.env.EGE16_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});

  async function visit({disk=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port}},port);
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===emulatorBase)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        modules.add((disk?'disk:':'host:')+name);
        if(disk&&blockDiskModules)return r.abort();
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/student'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(!u.searchParams.has('_'));
        assert.match(callback,/^ege16_\d+_\w+$/);auth.push(code);
        const profile=[alpha,beta].find(p=>p.code===code);
        const response=profile?{ok:true,student:{studentId:profile.studentId,name:profile.name}}:{ok:false,error:'Тестовый отказ'};
        return js(callback+'('+JSON.stringify(response)+');');
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(req.method()+' '+u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  const go=(p,id)=>p.locator('#'+id).click();
  async function open(p,role){
    await go(p,'collabLauncher');
    await go(p,role==='teacher'?'chooseTeacher':'chooseStudent');
  }
  async function student(p,profile,{cached=false}={}){
    await open(p,'student');
    if(cached){
      await p.locator('#cachedStudentName').getByText(profile.name,{exact:true}).waitFor();
      await go(p,'useCachedStudent');
      return;
    }
    await p.locator('#studentPersonalCode').fill(profile.code);
    await go(p,'studentJoinBtn');
  }
  async function teacher(p,{restore=false,invalid=false}={}){
    await open(p,'teacher');
    if(invalid){
      await p.locator('#teacherCodeInput').fill('WRONG-FIXTURE');
      await go(p,'teacherLoginBtn');await p.locator('#teacherMsg').getByText('Неверный код учителя.',{exact:true}).waitFor();
      assert.equal(await db(app),null);
    }
    await p.locator('#teacherCodeInput').fill(teacherCode);await go(p,'teacherLoginBtn');
    await go(p,restore?'teacherContinueBtn':'teacherNewBtn');
    await p.locator('#collabPanel:not([hidden])').waitFor();
    await p.locator('#collabStatus').getByText('Синхронизация включена',{exact:true}).waitFor();
  }
  const layer='#sharedBoardLayer';
  async function pointer(p,{draw=false,y=340}={}){
    const svg=p.locator(layer);
    await p.evaluate(()=>scrollTo(0,0));
    if(draw){
      if(await p.locator('#boardToolbar').isHidden())await go(p,'toggleBoardBtn');
      await p.locator('[data-board-tool="pencil"]').click();
    }
    const ends=await svg.evaluate((el,{draw,y})=>{
      for(let j=y;j<innerHeight-100;j+=20)for(let x=360;x<innerWidth-340;x+=30){
        if([0,1,2].every(k=>{const target=document.elementFromPoint(x+k*70,j+k*14);
          return draw?target===el:target&&!target.closest('#collabRoot');}))return[{x,y:j},{x:x+140,y:j+28}];
      }
      return [];
    },{draw,y});
    assert.equal(ends.length,2,'two visible guide targets');
    await p.mouse.move(ends[0].x,ends[0].y);
    if(draw)await p.mouse.down();
    await p.mouse.move(ends[1].x,ends[1].y,{steps:15});
    if(draw){await p.mouse.up();await p.locator('[data-board-tool="cursor"]').click();}
  }

  const disk=await visit({disk:true});
  await disk.locator('#pBase').fill('800');
  await disk.locator('#pOut').getByText(/920/).waitFor();
  assert.equal(modules.size,0,'standalone exercises never load the common network module on their own');
  blockDiskModules=true;
  await open(disk,'student');
  await disk.locator('#studentMsg').getByText(/Для совместного урока нужен интернет/).waitFor();
  await disk.context().close();
  blockDiskModules=false;

  const a=await visit(),t=await visit(),b=await visit();
  await student(a,alpha);
  await a.locator('#studentMsg').getByText(/Учитель ещё не открыл урок/).waitFor();
  assert.equal(await db(app),null,'an early pupil must not create the room');
  await teacher(t,{invalid:true});
  await a.locator('#collabName').getByText(alpha.name,{exact:true}).waitFor();
  await student(b,beta);
  await b.locator('#collabName').getByText(beta.name,{exact:true}).waitFor();
  await until(async()=>{const x=await db(app);return x?.state?.schemaVersion===2 && Object.keys(x.state.students||{}).length===2 &&
    Object.keys(x.members||{}).length===3},'same room and both player identities');
  for(const p of [t,a,b]){
    await p.locator('#collabMembers').getByText(/Фикстура <Альфа>/).waitFor();
    await p.locator('#collabMembers').getByText(/Фикстура Бета/).waitFor();
    assert.equal(await p.locator('#collabMembers alpha').count(),0);
  }
  const first=(await db(app)).state.sessionId;
  assert.equal((await db(app)).meta.sessionId,first);
  await t.locator('#pBase').fill('900');
  for(const p of [a,b])await p.locator('#pOut').getByText(/1035/).waitFor();

  // An ordinary exercise input and feedback, not a result sent to the journal.
  const trigger=t.locator('[data-choice-id="dep3-r0c1"] .choice-trigger');
  await trigger.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await t.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await trigger.click();
  await t.locator('#choicePortal:not([hidden])').waitFor();
  await t.locator('#choicePortal [data-value="X"]').click();
  await t.locator('.check-practice[data-practice="dep3"]').click();
  for(const p of [a,b])await p.locator('#dep3-status').getByText(/Пока верно 1 из/).waitFor();
  assert.equal(await b.locator('#dep3-r0c1').inputValue(),'X');
  await until(async()=>(await db(app+'/messages/practiceVerdict'))?.session===first,'practice verdict message');

  await pointer(t);
  await a.locator('#teacherCursor:not([hidden])').waitFor();
  await pointer(t,{draw:true});
  await until(async()=>Object.values((await db(app+'/state/board/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final drawn line');
  for(const p of [a,b])await p.locator(layer+' path').first().waitFor();
  assert.equal(await a.locator(layer+' path').first().getAttribute('d'),await b.locator(layer+' path').first().getAttribute('d'));
  await go(t,'boardUndo');
  await a.locator(layer+' path').first().waitFor({state:'detached'});
  await pointer(t,{draw:true,y:390});
  await until(async()=>Object.values((await db(app+'/state/board/strokes'))||{}).some(s=>s.done&&s.points.length>2),'replacement line persisted');

  await t.reload();
  await teacher(t,{restore:true});
  assert.equal((await db(app)).state.sessionId,first);
  assert.equal(await t.locator('#pBase').inputValue(),'900');
  await t.locator(layer+' path').first().waitFor();
  await b.reload();
  await student(b,beta,{cached:true});
  await b.locator('#collabName').getByText(beta.name,{exact:true}).waitFor();
  assert.equal(await b.locator('#pBase').inputValue(),'900');
  if(await t.locator('#boardToolbar').isHidden())await go(t,'toggleBoardBtn');
  await go(t,'boardClearAll');
  await a.locator(layer+' path').first().waitFor({state:'detached'});
  await go(t,'newLessonLiveBtn');
  await a.locator('#collabLauncher:not([hidden])').waitFor();
  await b.locator('#collabLauncher:not([hidden])').waitFor();
  await until(async()=>{const x=await db(app);return x?.state?.sessionId && x.state.sessionId!==first},'new session created');
  assert.equal(Object.keys((await db(app)).state.students||{}).length,0);
  assert.deepEqual(auth.sort(),[alpha.code,beta.code].sort());
  assert(modules.has('host:shared/interactive/v1/interactive-lesson-runtime.js'));
  assert(modules.has('host:shared/interactive/v1/platform-data.js'));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS EGE 16 Simpsons guide: two fictional pupils, shared finance models, exercise choices/verdict, cursor, ink, undo/clear, room restoration/replacement and portable offline guide; no result writes');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
