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
const deps=process.argv[2],port=19073,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8713';
const project='demo-ega13-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/13/gaid.html';
const app='sharedGuides/ege13-guide-corporation-equations-v9/currentSession';
const teacherCode='EGE13-'+randomUUID().slice(0,8).toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'0dc3ec285c4ab1b2cb28ccdba75d7af72fe8beae895d8267fe8468f5adf007b3');
assert.equal(digest(raw.slice(raw.indexOf('</script>',start))),'4cadc88f2f2b6628914ac39f22f33002c3d927cd41c07ac7163df748805e8c19');
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig = '+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert(fixture!==raw,'replace the real Firebase configuration with the fixture before any browser starts');
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+digest(teacherCode)+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/student'");
assert(api.includes(digest(teacherCode))&&api.includes(origin+'/student'));
const temp=await mkdtemp(join(tmpdir(),'ega13-equations-'));
const standalone=join(temp,'equations.html');
await writeFile(standalone,fixture);
const auth=[],errors=[],unexpected=[],modules=new Set();
let stopDiskModule=false;
const pupils={
  SYNTHETICA:{studentId:'fixture-a',name:'Фикстура Альфа',active:true},
  SYNTHETICB:{studentId:'fixture-b',name:'Фикстура Бета',active:true}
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
  browser=await chromium.launch({executablePath:process.env.EGE13_FULL_CHROMIUM||undefined,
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
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(u.searchParams.has('_'));
        assert.match(callback,/^__egeValidate_\w+$/);auth.push(code);
        return js(callback+'('+JSON.stringify(pupils[code]?{ok:true,student:pupils[code]}:{ok:false,error:'Тестовый отказ'})+');');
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
  async function role(p,choice){
    await go(p,'sharedLessonLauncher');
    await p.locator('[data-shared-role="'+choice+'"]').click();
  }
  async function teacher(p,{restore=false,invalid=false}={}){
    await role(p,'teacher');
    if(invalid){
      await p.locator('#teacherCodeInput').fill('WRONG-FIXTURE');
      await go(p,'teacherCodeSubmit');await p.getByText('Неверный код учителя.',{exact:true}).waitFor();
      assert.equal(await db(app),null);
    }
    await p.locator('#teacherCodeInput').fill(teacherCode);await go(p,'teacherCodeSubmit');
    await go(p,restore?'teacherRestoreBtn':'teacherNewBtn');
    await p.locator('#sharedLessonPanel:not([hidden])').waitFor();
    await until(async()=>/Занятие открыто/.test(await text(p,'teacherSessionMessage')),'teacher subscribed');
  }
  async function student(p,code,{cache=false}={}){
    await role(p,'student');
    if(cache){await p.getByText('Сохранён ученик: '+pupils[code].name,{exact:true}).waitFor();await go(p,'studentConnectBtn');return;}
    await p.locator('#studentCodeInput:not(:disabled)').fill(code);await go(p,'studentConnectBtn');
  }
  const boardSelector='.layout > .page-board-layer';
  async function touchBoard(p,{draw=false}={}){
    const l=p.locator(boardSelector);await p.locator('#angleRange').scrollIntoViewIfNeeded();
    if(draw)await p.locator('[data-page-tool="pen"]').click();
    const [a,b]=await l.evaluate((svg,draw)=>{
      const r=svg.getBoundingClientRect();
      for(let y=Math.max(200,r.top+35);y<Math.min(innerHeight-155,r.bottom-20);y+=10){
        const x1=Math.max(640,r.left+75),x2=Math.min(innerWidth-200,r.right-40,x1+145);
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
    await p.mouse.move(b.x,b.y,{steps:20});
    if(draw)await p.mouse.up();
  }
  const angle='#angleRange';
  const drill='[data-practice="skill-restriction-find"] .practice-task';
  const practiceShow=p=>p.locator(drill+' [data-practice-show]').first();
  const solution=p=>p.locator(drill+' .practice-solution').first();
  const disk=await visit({disk:true});
  assert.equal(await disk.locator(angle).inputValue(),'30');
  await disk.locator('#tocNav a[href="#base"]').click();
  await go(disk,'nextAngle');assert.equal(await disk.locator(angle).inputValue(),'45');
  await disk.locator('#tocNav a[href="#restrictions"]').click();
  await practiceShow(disk).click();await solution(disk).waitFor();
  assert.equal(modules.size,0,'portable exercises need no imported runtime');
  stopDiskModule=true;
  await role(disk,'student');
  await disk.getByText(/Для совместного урока нужен интернет/).waitFor();
  stopDiskModule=false;
  await disk.context().close();
  assert.equal(await db(app),null);

  const host=await visit(),a=await visit(),b=await visit();
  await student(a,'SYNTHETICA');
  await a.getByText(/Подключимся автоматически/).waitFor();
  assert.equal(await db(app),null);assert.deepEqual(auth,[]);
  await teacher(host,{invalid:true});
  const old=await db(app+'/meta/sessionId');
  assert.match(old,/^session-[a-z0-9]+-[a-z0-9]+$/);
  await until(async()=>/подтверждён/.test(await text(a,'sharedVerify'))&&await text(a,'sharedMe')==='Фикстура Альфа','waiting pupil verifies when teacher opens');
  await student(b,'SYNTHETICB');
  await until(async()=>/подтверждён/.test(await text(b,'sharedVerify'))&&await text(b,'sharedMe')==='Фикстура Бета','second pupil verification');
  await until(async()=>/Фикстура Альфа/.test(await text(host,'sharedMembers'))&&/Фикстура Бета/.test(await text(host,'sharedMembers')),'both pupils in roster');
  assert.deepEqual(auth.sort(),['SYNTHETICA','SYNTHETICB']);

  await host.locator('#reductionTabs [data-red="pi"]').click();
  await a.locator('#reductionTabs [data-red="pi"].active').waitFor();
  await a.locator('#simpleTabs [data-simple="cos"]').click();
  await b.locator('#simpleTabs [data-simple="cos"].active').waitFor();
  await go(host,'nextAngle');
  await until(async()=>await a.locator(angle).inputValue()==='45'&&await b.locator(angle).inputValue()==='45','shared unit-circle angle');
  await go(host,'circleReferenceBtn');
  await b.locator('#circleReferenceOverlay:not([hidden])').waitFor();
  await go(host,'circleReferenceClose');
  await a.locator('#circleReferenceOverlay[hidden]').waitFor({state:'attached'});
  await practiceShow(host).click();
  await solution(a).waitFor();await solution(b).waitFor();
  assert.match(await solution(a).innerText(),/\S/);
  await a.locator('#tocNav a[href="#faq"]').click();
  await a.waitForFunction(()=>Math.abs(document.getElementById('faq').getBoundingClientRect().top)<300);
  const oldScroll=await a.evaluate(()=>window.scrollY);
  await host.locator('#angleRange').scrollIntoViewIfNeeded();
  await host.locator('[data-page-pull]').click();
  await until(async()=>Boolean(await db(app+'/messages/scrollCommand')),'teacher scroll command');
  await until(async()=>Math.abs(await a.evaluate(()=>window.scrollY)-oldScroll)>200,'pupil scrolled to teacher');

  await touchBoard(host);
  await a.locator('.teacher-remote-cursor').waitFor();
  await touchBoard(host,{draw:true});
  await until(async()=>await a.locator(boardSelector+' path').count()===1&&await b.locator(boardSelector+' path').count()===1,'shared stroke');
  await until(async()=>Object.values(await db(app+'/state/strokes/page-document')||{}).some(s=>s.meta?.done),'final stroke stored');
  const persisted=await db(app+'/state/strokes/page-document');
  const stroke=Object.values(persisted)[0];
  assert(Object.keys(stroke.segments).length>=2);
  assert(stroke.segments['000000']?.length===1);
  await until(async()=>await a.locator(boardSelector+' path').getAttribute('d')===await b.locator(boardSelector+' path').getAttribute('d'),'same visible stroke in both pupils');

  await host.reload();await teacher(host,{restore:true});
  await until(async()=>await host.locator(boardSelector+' path').count()===1&&await host.locator(angle).inputValue()==='45','same lesson restores drawing and interactive state');
  assert.equal(await db(app+'/meta/sessionId'),old);
  assert.deepEqual(await db(app+'/state/strokes/page-document'),persisted);
  await host.locator('[data-page-clear]').click();
  await until(async()=>await a.locator(boardSelector+' path').count()===0&&await b.locator(boardSelector+' path').count()===0,'clear drawing with updated epoch');
  assert.equal(await db(app+'/state/boardEpoch'),1);
  await b.reload();await student(b,'SYNTHETICB',{cache:true});
  await until(async()=>/подтверждён/.test(await text(b,'sharedVerify')),'cached pupil rejoin');
  assert.equal(auth.length,2,'already verified pupil does not repeat lookup');
  await go(host,'sharedPanelToggle');await go(host,'sharedEndLesson');
  await a.locator('#sharedEndedBanner:not([hidden])').waitFor();
  await b.locator('#sharedEndedBanner:not([hidden])').waitFor();
  assert.equal(await db(app+'/meta/status'),'ended');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  for(const name of ['interactive-lesson-runtime.js','drawing-transport.js','teacher-cursor.js','platform-data.js','identity-store.js'])
    assert(modules.has('host:shared/interactive/v1/'+name));
  console.log('EGE 13: portable equations guide, two pupils, shared tabs, drills and scroll, stable segmented ink and lesson restore/end (synthetic only) PASS');
} finally {
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
