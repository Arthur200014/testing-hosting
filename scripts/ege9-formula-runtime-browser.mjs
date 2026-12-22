import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],origin='http://127.0.0.1:8789';
const port=19039,base='http://127.0.0.1:'+port,project='demo-ega9-formula-'+randomUUID().slice(0,8);
const file='EGA/9/correct.html',subpath='/testing-hosting/',appId='ege09-marine-applied-theory-shared-v1';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingResults';
const testId='EGE-09-MARINE-FORMULA-THEORY-V2';
const teacherCode='SYNTHETIC-EGE9-'+randomUUID(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('const CATS='),raw.indexOf('const clone='));
assert.equal(createHash('sha256').update(bank).digest('hex'),'766dd0e6cc133ee56d7df6489334d27e420d8caf9a786b924334a83a617db940');
const pool=JSON.parse(runInNewContext(bank+'\nJSON.stringify(POOL)',{}, {timeout:1000}));
assert(pool.length>=30);const byId=Object.fromEntries(pool.map(q=>[q.id,q]));
assert.match(raw,/realtime\.createDrawing\(\{path:'strokes'\}\)/);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega9-formula-'));
const standalone=join(temp,'solo-formula.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={action:'submitTest',eventId:'legacy-fixture-result',studentCode:'SYNTHETICOLD',studentId:'fixture-old',
  testId,testDate:'2026-03-08',topicId:'task-09',topicName:'Вычисления по формуле',
  taskNumber:9,scorePercent:20,durationSeconds:30,schemaVersion:1,programId:'EGE_MATH'};
const profiles={PUPILA:{studentId:'fixture-a',studentName:'Ученица Альфа'},PUPILB:{studentId:'fixture-b',studentName:'Ученик Бета'},
  PUPILS:{studentId:'fixture-s',studentName:'Ученик Соло'}};
let refuseId='';
async function db(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>db('/state/game');
async function until(fn,label){
  for(let i=0;i<130;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([{...old,_playerKey:'p_SYNTHETICOLD'}]));
      }
    },{port,legacy,key:queueKey,old});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^__egeCb_\w+$/);
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,programId:'EGE_MATH',...profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        const p=req.postDataJSON();posts.push({client,p});
        assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);
        assert.equal(p.taskNumber,9);assert.equal(p.programId,'EGE_MATH');assert.equal(p.topicId,'task-09');
        if(p.eventId===refuseId)return r.fulfill({json:{ok:true,eventId:'unrelated-receipt'}});
        const duplicate=accepted.has(p.eventId);if(!duplicate)accepted.set(p.eventId,p);
        return r.fulfill({json:{ok:true,eventId:p.eventId,duplicate}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(client+': '+err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    page.on('dialog',dialog=>dialog.accept());
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  async function learner(page,code){
    await page.locator('#roleStudent').click();
    await page.locator('#studentCode').fill(code);
    await page.locator('#studentLogin').click();
    await page.locator('#authScr.hidden').waitFor({state:'attached'});
  }
  async function teach(page,{restore=false}={}){
    await page.locator('#roleTeacher').click();
    await page.locator('#teacherCode').fill(teacherCode);
    await page.locator('#teacherLogin').click();
    await page.locator(restore?'#restoreSessionBtn':'#createSessionBtn').click();
    await page.locator('#authScr.hidden').waitFor({state:'attached'});
  }
  async function moveToolbar(page){
    const handle=page.locator('#boardDragHandle');await handle.waitFor();
    const before=await page.locator('#boardTools').boundingBox(), area=await handle.boundingBox();
    assert(before&&area);
    const x=area.x+area.width/2,y=area.y+area.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,165,{steps:10});await page.mouse.up();
    const after=await page.locator('#boardTools').boundingBox();
    assert(after&&after.y<before.y-100,'the existing toolbar is moved away from the answer dock');
  }
  async function drag(page,value){
    const from=page.locator('#card:not(.dragging):not(.snap)'),target=page.locator(value?'#dockYes':'#dockNo');
    await from.waitFor();await target.waitFor();
    const a=await from.boundingBox();
    assert(a);
    const hit=await target.evaluate(el=>{
      const r=el.getBoundingClientRect();
      for(const row of [.60,.48,.72,.26,.88])for(const col of [.5,.3,.7,.14,.86]){
        const x=r.left+r.width*col,y=r.top+r.height*row;
        if(document.elementFromPoint(x,y)?.closest('.dock')===el)return {x,y};
      }
      return null;
    });
    assert(hit,'the visible dock must have a valid pointer target');
    const {x,y}=hit;
    await page.mouse.move(a.x+a.width*.55,a.y+a.height*.54);
    await page.mouse.down();
    await page.locator('#card.dragging').waitFor();
    await page.mouse.move(x,y,{steps:10});
    assert(await target.evaluate(el=>el.classList.contains('hot')),'the active drag reached the expected dock');
    await page.mouse.up();
  }
  async function play(page,owner,{wrong=false}={}){
    const before=await game(),i=before.indexes[owner],q=byId[before.decks[owner][i]];
    assert.equal(before.turnKey,owner);assert(q);
    await page.locator('#cardText').getByText(q.t,{exact:true}).waitFor();
    if(wrong){
      await drag(page,!q.ok);
      await until(async()=> (await game()).question?.[owner]?.[i]?.wrong===1,'wrong choice stays on same turn');
      assert.equal((await game()).turnKey,owner);
      await page.locator('body.bad-hit').waitFor({state:'detached'});
    }
    await drag(page,q.ok);
    await page.locator('#nextBtn:visible').click();
    await until(async()=> (await game()).indexes?.[owner]===i+1,'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy flat queue replays');
  assert.deepEqual(posts.map(x=>x.p),[old]);await oldBrowser.context().close();
  await learner(a,'PUPILA');
  await a.locator('#lobbyMsg').getByText('Учитель ещё не открыл занятие',{exact:false}).waitFor();
  assert.equal(await db('/meta'),null);
  await teach(teacher);
  await teacher.locator('[data-limit="2"]').click();
  await until(async()=> (await game())?.studentLimit===2,'pair size confirmed');
  await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return g?.players?.p_PUPILA?.studentId==='fixture-a'&&g.players?.p_PUPILB?.studentId==='fixture-b'},'two verified pupils');
  await Promise.all([moveToolbar(a),moveToolbar(b)]);
  await teacher.locator('#startBtn:enabled').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  const [ka,kb]=started.playerOrder,first=ka==='p_PUPILA'?a:b,second=kb==='p_PUPILA'?a:b;
  assert.equal((await db('/meta')).schemaVersion,9);
  assert.equal(started.decks[ka].length,15);assert.equal(started.decks[kb].length,15);
  assert.equal(new Set([...started.decks[ka],...started.decks[kb]]).size,30);
  await second.locator('#waitCard.show').waitFor();
  await teacher.locator('[data-board-tool="pen"]').click();
  await teacher.mouse.move(640,320);await teacher.mouse.down();await teacher.mouse.move(790,370,{steps:10});await teacher.mouse.up();
  for(const p of [first,second]){
    const line=p.locator('#boardLayer path[data-stroke-id]').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#174f71');
  }
  await teacher.locator('#clearBoard').click();
  await a.locator('#boardLayer path[data-stroke-id]').first().waitFor({state:'detached'});
  await play(first,ka,{wrong:true});
  await play(second,kb);
  const progress=await game();
  assert.equal(progress.stats[ka].score,0);assert.equal(progress.stats[kb].score,1);
  refuseId=progress.eventIds[kb];
  await teacher.locator('#endBoardBtn').click();
  await teacher.locator('#finalScr:not(.hidden)').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact ack accepted and wrong ack queued');
  const pending=await teacher.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.eventId===refuseId&&row.scorePercent===100&&row._playerKey===kb));
  refuseId='';
  await teacher.context().setOffline(true);await teacher.context().setOffline(false);
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same event acknowledged after reconnect');
  const retryPayloads=posts.filter(row=>row.p.eventId===progress.eventIds[kb]).map(row=>row.p);
  assert(retryPayloads.length>=2);
  for(const attempt of retryPayloads)assert.deepEqual(attempt,retryPayloads[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds[kb]).scorePercent,100);
  await teacher.reload();
  await teach(teacher,{restore:true});
  assert.equal((await game()).sessionId,progress.sessionId);
  assert.equal((await game()).status,'finished');
  const before=posts.length;
  await first.reload();
  await Promise.all([a.context().close(),b.context().close()]);
  assert.equal(posts.length,before,'finished pages do not send another result');

  await teacher.locator('#finalNewBtn').click();
  await teacher.locator('[data-limit="1"]').click();
  await until(async()=> (await game())?.studentLimit===1,'solo limit');
  const solo=await visit('solo');
  await learner(solo,'PUPILS');
  await until(async()=> (await game()).players?.p_PUPILS?.studentId==='fixture-s','solo pupil verified');
  await moveToolbar(solo);
  await teacher.locator('#startBtn:enabled').click();
  const soloGame=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo starts');
  assert.equal(soloGame.decks.p_PUPILS.length,15);
  for(let i=0;i<15;i++)await play(solo,'p_PUPILS');
  await until(async()=> (await game()).submissions?.p_PUPILS?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats.p_PUPILS.completed,15);
  assert.equal(accepted.get(soloGame.eventIds.p_PUPILS).scorePercent,100);
  assert.equal(accepted.size,4);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILS']);

  const disk=await visit('disk',{disk:true});
  await disk.locator('#authScr:not(.hidden)').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle standalone loads no core');
  await disk.context().setOffline(false);
  await disk.locator('#roleTeacher').click();
  await disk.locator('#teacherCode').fill(teacherCode);
  await disk.locator('#teacherLogin').click();
  await disk.locator('#restoreSessionBtn:visible').waitFor();
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal((await game()).sessionId,soloGame.sessionId);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №9 Морская лаборатория: ожидание, 30 уникальных парных карточек, 15 сольных, фактическое перетаскивание, общая доска, оба финиша, очередь с тем же ID, скачанный HTML.');
}finally{
  await browser?.close();emulator.kill('SIGTERM');await rm(temp,{recursive:true,force:true});
}
