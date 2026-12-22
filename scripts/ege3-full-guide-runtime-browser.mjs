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
const deps=process.argv[2],port=19063,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8793';
const project='demo-ega3-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/3/gaid.html';
const app='sharedGuides/ege-stereometry-guide-59-dragon-v1/currentSession';
const teacherCode='EGE3-'+randomUUID().slice(0,8).toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'15d6858fce97cf4f41335e354b75f89f0bcddf06aa3d6be2c51b34bf8fcec66a');
assert.equal(digest(raw.slice(raw.indexOf('</script>',start))),'042bc05299654d16da94c594e198fc4dcd7a26bdb18e07ac9ebfc6e5fa98b173');
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig = \{[^;]*\};/,'const firebaseConfig = '+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+digest(teacherCode)+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/student'");
assert(api.includes(digest(teacherCode))&&api.includes(origin+'/student'));
const temp=await mkdtemp(join(tmpdir(),'ega3-stereometry-'));
const standalone=join(temp,'stereometry.html');
await writeFile(standalone,fixture);
const auth=[],errors=[],unexpected=[],modules=new Set();
let stopDiskModule=false;
const pupils={
  SYNTHETICA:{studentId:'fixture-a',fullName:'Фикстура Альфа',active:true},
  SYNTHETICB:{studentId:'fixture-b',fullName:'Фикстура Бета',active:true}
};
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
  browser=await chromium.launch({executablePath:process.env.EGE3_FULL_CHROMIUM||undefined,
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
        if(disk&&stopDiskModule)return r.abort();
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/student'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(!u.searchParams.has('_'));
        assert.match(callback,/^egeGuideValidate_\w+$/);auth.push(code);
        return js(callback+'('+JSON.stringify(pupils[code]?{ok:true,data:pupils[code]}:{ok:false,error:'Тестовый отказ'})+');');
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media'||
        (['cdn.jsdelivr.net','cdnjs.cloudflare.com'].includes(u.hostname)&&/mathjax/i.test(u.pathname)))return r.abort();
      unexpected.push(req.method()+' '+u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  const go=async(p,id)=>p.locator('#'+id).click();
  const text=(p,id)=>p.locator('#'+id).textContent();
  async function teacher(p,restore=false,invalid=false){
    await go(p,'cbStart');await go(p,'cbOpenTeacher');
    if(invalid){
      await p.locator('#cbTeacherCode').fill('WRONG-FIXTURE');
      await go(p,'cbTeacherUnlock');
      await p.getByText('Неверный код.',{exact:true}).waitFor();
      assert.equal(await db(app),null);
    }
    await p.locator('#cbTeacherCode').fill(teacherCode.toLowerCase());
    await go(p,'cbTeacherUnlock');await go(p,restore?'cbRestore':'cbRestoreClean');
    await p.locator('body.cb-connected').waitFor();
  }
  async function student(p,code,cache=false){
    await go(p,'cbStart');await go(p,'cbOpenJoin');
    if(cache){await p.getByText(pupils[code].fullName,{exact:true}).waitFor();await go(p,'cbJoinLesson');return;}
    await p.locator('#cbStudentCode').fill(code.toLowerCase());await go(p,'cbStudentValidate');
  }
  async function state(){return db(app+'/state')}
  const boardSelector='#trainer > .cb-board-layer';
  async function touchBoard(p,{draw=false}={}){
    const l=p.locator(boardSelector);await p.locator('#taskWorkspace').scrollIntoViewIfNeeded();
    if(draw)await p.locator('[data-cb-tool="pen"]').click();
    const [a,b]=await l.evaluate((svg,draw)=>{
      const r=svg.getBoundingClientRect();
      for(let y=Math.max(200,r.top+35);y<Math.min(innerHeight-155,r.bottom-20);y+=10){
        const x1=Math.max(640,r.left+75),x2=Math.min(innerWidth-200,r.right-40,x1+100);
        if(x2-x1<45)continue;
        if([x1,(x1+x2)/2,x2].every(x=>draw?document.elementFromPoint(x,y)===svg:
          document.elementFromPoint(x,y)?.closest('[data-board-anchor]')===svg.parentElement))
          return [{x:x1,y},{x:x2,y}];
      }
      return [];
    },draw);
    assert(a&&b,'visible guide targets');
    await p.mouse.move(a.x,a.y);
    if(draw)await p.mouse.down();
    await p.mouse.move(b.x,b.y,{steps:10});
    if(draw)await p.mouse.up();
  }
  const pad='#taskWorkspace';
  const disk=await visit({disk:true});
  assert.equal(await text(disk,'taskCounter'),'1 / 59');
  await disk.locator(pad).fill('Самостоятельное построение');
  await disk.reload();assert.equal(await disk.locator(pad).innerText(),'Самостоятельное построение');
  await go(disk,'nextTask');assert.equal(await text(disk,'taskCounter'),'2 / 59');
  assert.equal(modules.size,0,'portable content needs no imported runtime');
  stopDiskModule=true;
  await go(disk,'cbStart');await go(disk,'cbOpenJoin');
  await disk.getByText(/Для совместного урока нужен интернет/).waitFor();
  stopDiskModule=false;
  await disk.context().close();
  assert.equal(await db(app),null);

  const host=await visit(),a=await visit(),b=await visit();
  await student(a,'SYNTHETICA');
  await until(async()=>/Подключение произойдёт автоматически/.test(await text(a,'cbStudentReadyMessage')),'pupil waits without writes');
  assert.equal(await db(app),null);assert.deepEqual(auth,[]);
  await teacher(host,false,true);
  await until(async()=>Boolean(await db(app+'/meta/sessionId')),'teacher room write has completed');
  const old=await db(app+'/meta/sessionId');
  assert.match(old,/^lesson-\d+-[A-Z0-9]+$/);
  await until(async()=>/Фикстура Альфа.*подтверждён/.test(await text(a,'cbIdentity')),'waiting pupil verifies when teacher opens');
  await student(b,'SYNTHETICB');
  await until(async()=>/Фикстура Бета.*подтверждён/.test(await text(b,'cbIdentity')),'second pupil verification');
  await until(async()=>/Фикстура Альфа/.test(await text(host,'cbPlayers'))&&/Фикстура Бета/.test(await text(host,'cbPlayers')),'both pupils in roster');
  assert.deepEqual(auth.sort(),['SYNTHETICA','SYNTHETICB']);

  await go(host,'nextTask');
  await until(async()=>await text(a,'taskCounter')==='2 / 59'&&await text(b,'taskCounter')==='2 / 59','shared next prototype');
  await until(async()=>await text(b,'completedCount')==='1 из 59','shared progress');
  await a.locator('#task-theory-1 summary').click();
  await b.locator('#task-theory-1[open]').waitFor();
  await go(host,'openFormulas');
  await a.locator('#formulaDialog[open]').waitFor();await b.locator('#formulaDialog[open]').waitFor();
  await go(host,'formulaClose');
  await a.locator('#formulaDialog[open]').waitFor({state:'detached'});
  await go(host,'openTheoryLibrary');
  await b.locator('#theoryLibraryDialog[open]').waitFor();
  await go(host,'theoryLibraryClose');
  await b.locator('#theoryLibraryDialog[open]').waitFor({state:'detached'});
  await a.locator(pad).fill('Диагональ основания по Пифагору');
  await until(async()=>await host.locator(pad).innerText()==='Диагональ основания по Пифагору'&&
    await b.locator(pad).innerText()==='Диагональ основания по Пифагору','shared writing');

  await touchBoard(host);
  await a.locator('#trainer .cb-teacher-cursor.show').waitFor();
  await touchBoard(host,{draw:true});
  await until(async()=>await a.locator(boardSelector+' path').count()===1&&await b.locator(boardSelector+' path').count()===1,'shared stroke');
  await until(async()=>Object.values((await state()).strokes||{}).some(stroke=>stroke.done===true),'final stroke persisted');
  const before=await state();
  const board=before.strokes;
  assert.equal(Object.values(board)[0].done,true);
  await host.reload();
  await host.locator('body.cb-connected').waitFor();
  await until(async()=>await host.locator(boardSelector+' path').count()===1&&
    await host.locator(pad).innerText()==='Диагональ основания по Пифагору','same lesson reload restores pad and stroke');
  assert.equal(await db(app+'/meta/sessionId'),old);
  assert.equal((await state()).boardEpoch,before.boardEpoch);
  assert.deepEqual((await state()).strokes,board);
  await go(host,'cbClearAll');
  await until(async()=>await a.locator(boardSelector+' path').count()===0&&await b.locator(boardSelector+' path').count()===0,'clear drawing with updated epoch');
  assert.equal((await state()).boardEpoch,before.boardEpoch+1);

  await b.reload();
  await until(async()=>/Фикстура Бета.*подтверждён/.test(await text(b,'cbIdentity')),'cached pupil rejoin');
  assert.equal(auth.length,2,'already verified pupil does not repeat lookup');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  for(const name of ['interactive-lesson-runtime.js','drawing-transport.js','teacher-cursor.js','platform-data.js','identity-store.js'])
    assert(modules.has('host:shared/interactive/v1/'+name));
  console.log('EGE 3: 59 preserved exercises, two pupils, shared theory, notes and ink, same-lesson reload (synthetic only) PASS');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
