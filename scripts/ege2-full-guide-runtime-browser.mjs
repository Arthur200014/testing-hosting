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
const deps=process.argv[2],port=19062,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8792';
const project='demo-ega2-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/2/gaid.html';
const app='sharedGuides/ege-vectors-guide-v21/currentSession';
const teacherCode='EGE2-'+randomUUID().slice(0,8).toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'94717b198fc3bfef39b6b1acdff0397ea6fe92583b6ae7e1e310f2f22856a1f2');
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
const temp=await mkdtemp(join(tmpdir(),'ega2-vectors-'));
const standalone=join(temp,'vectors.html');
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
  browser=await chromium.launch({executablePath:process.env.EGE2_FULL_CHROMIUM||undefined,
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
      await p.getByText('Неверный код. Вход учителя недоступен.',{exact:true}).waitFor();
      assert.equal(await db(app),null);
    }
    await p.locator('#cbTeacherCode').fill(teacherCode.toLowerCase());
    await go(p,'cbTeacherUnlock');await go(p,restore?'cbRestore':'cbRestoreClean');
    await p.locator('body.cb-connected').waitFor();
  }
  async function student(p,code,cache=false){
    await go(p,'cbStart');await go(p,'cbOpenJoin');
    if(cache){await p.getByText(pupils[code].fullName,{exact:true}).waitFor();await go(p,'cbJoin');return;}
    await p.locator('#cbStudentCode').fill(code.toLowerCase());await go(p,'cbStudentValidate');
  }
  async function state(){return db(app+'/state')}
  const boardSelector='.cb-board-layer[data-anchor-id="guide-document"]';
  async function touchBoard(p,{draw=false}={}){
    const l=p.locator(boardSelector);await p.locator('#dotAngle').scrollIntoViewIfNeeded();
    if(draw)await p.locator('[data-cb-tool="pen"]').click();
    const [a,b]=await l.evaluate((svg,draw)=>{
      const r=svg.getBoundingClientRect();
      for(let y=Math.max(200,r.top+35);y<Math.min(innerHeight-155,r.bottom-20);y+=10){
        const x1=Math.max(650,r.left+40),x2=Math.min(innerWidth-200,r.right-40,x1+100);
        if(x2-x1<45)continue;
        if([x1,(x1+x2)/2,x2].every(x=>draw?document.elementFromPoint(x,y)===svg:
          document.elementFromPoint(x,y)?.closest('[data-board-anchor]')?.dataset.boardAnchor==='guide-document'))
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
  const pad='[data-pad-id="p1-workspace"]';
  const disk=await visit({disk:true});
  assert.equal(await disk.locator('.practice-station').count(),5);
  await disk.locator('#p1-practice .practice-toggle').click();
  await disk.locator(pad).fill('Самостоятельная запись');
  await disk.reload();await disk.locator('#p1-practice .practice-toggle').click();
  assert.equal(await disk.locator(pad).innerText(),'Самостоятельная запись');
  assert.equal(modules.size,0,'portable content needs no imported runtime');
  stopDiskModule=true;
  await go(disk,'cbStart');await go(disk,'cbOpenJoin');
  await disk.getByText(/Для совместного урока нужен интернет/).waitFor();
  stopDiskModule=false;
  await disk.context().close();
  assert.equal(await db(app),null);

  const host=await visit(),a=await visit(),b=await visit();
  await student(a,'SYNTHETICA');
  await a.getByText('Текущее занятие ещё не открыто учителем.',{exact:true}).waitFor();
  assert.equal(await db(app),null);assert.deepEqual(auth,[]);
  await a.locator('#cbGateClose').click();
  await teacher(host,false,true);
  const run=(await state()).sessionId;
  assert.match(run,/^[A-Z0-9]{20}$/);
  await student(a,'SYNTHETICA');await student(b,'SYNTHETICB');
  await until(async()=>/Фикстура Альфа.*подтверждён/.test(await text(a,'cbIdentity')),'first pupil verification');
  await until(async()=>/Фикстура Бета.*подтверждён/.test(await text(b,'cbIdentity')),'second pupil verification');
  await until(async()=>/Фикстура Альфа/.test(await text(host,'cbPlayers'))&&/Фикстура Бета/.test(await text(host,'cbPlayers')),'both pupils in roster');
  assert.deepEqual(auth.sort(),['SYNTHETICA','SYNTHETICB']);

  await host.locator('[data-world-select="sled"]').click();
  await until(async()=>await a.locator('[data-world-select="sled"]').getAttribute('aria-selected')==='true'&&
    await b.locator('[data-world-select="sled"]').getAttribute('aria-selected')==='true','shared demonstration tab');
  await host.locator('#dotAngle').press('ArrowRight');
  await until(async()=>await a.locator('#dotAngle').inputValue()==='61'&&await b.locator('#dotAngle').inputValue()==='61','shared scalar slider');
  await a.locator('#p1-practice .practice-toggle').click();
  await until(async()=>await b.locator('#p1-practice .practice-toggle').getAttribute('aria-expanded')==='true','shared workspace visibility');
  await a.locator(pad).fill('Вектор AB = (3; 4)');
  await until(async()=>await host.locator(pad).innerText()==='Вектор AB = (3; 4)'&&await b.locator(pad).innerText()==='Вектор AB = (3; 4)','shared writing');
  await host.locator('#p1-practice .practice-next').click();
  await until(async()=>(await db(app+'/interactions/practiceState/p1'))?.index===1&&
    /Пример 2 из/.test(await a.locator('#p1-practice .practice-counter').textContent()),'shared selected problem');

  await touchBoard(host);
  await a.locator('.cb-pointer-layer[data-pointer-anchor="guide-document"] .cb-pointer').waitFor();
  await touchBoard(host,{draw:true});
  await until(async()=>await a.locator(boardSelector+' path').count()===1&&await b.locator(boardSelector+' path').count()===1,'shared stroke');
  const before=await state();
  const board=await db(app+'/ink/'+run);
  assert.equal(Object.values(board)[0].done,true);
  await host.reload();
  await host.locator('body.cb-connected').waitFor();
  await until(async()=>await host.locator(boardSelector+' path').count()===1&&
    await host.locator(pad).innerText()==='Вектор AB = (3; 4)','same-lesson reload restores pad and stroke');
  assert.equal((await state()).sessionId,run);assert.equal((await state()).boardEpoch,before.boardEpoch);
  assert.deepEqual(await db(app+'/ink/'+run),board);
  await go(host,'cbClearAll');
  await until(async()=>await a.locator(boardSelector+' path').count()===0&&await b.locator(boardSelector+' path').count()===0,'clear drawing with updated epoch');
  assert.equal((await state()).boardEpoch,before.boardEpoch+1);

  await b.reload();
  await until(async()=>/Фикстура Бета/.test(await text(b,'cbIdentity')),'cached pupil rejoin');
  assert.equal(auth.length,2,'already verified pupil does not repeat lookup');
  await go(host,'cbExit');await teacher(host);
  assert.notEqual((await state()).sessionId,run);
  await a.getByText(/Старое подключение сброшено/).waitFor();
  await b.getByText(/Старое подключение сброшено/).waitFor();
  assert(Object.values((await state()).players||{}).every(m=>m.role==='teacher'),'old pupils are not automatically rejoined');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  for(const name of ['interactive-lesson-runtime.js','drawing-transport.js','teacher-cursor.js','platform-data.js','identity-store.js'])
    assert(modules.has('host:shared/interactive/v1/'+name));
  console.log('EGE 2: five vector practice stations, two pupils, shared examples/ink, same-lesson reload and no worksheet writes (synthetic only) PASS');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
