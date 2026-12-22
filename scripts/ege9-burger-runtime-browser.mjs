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
const deps=process.argv[2],origin='http://127.0.0.1:8799';
const port=19049,base='http://127.0.0.1:'+port,project='demo-ega9-error-'+randomUUID().slice(0,8);
const file='EGA/9/найди ошибку.html',subpath='/testing-hosting/',appId='ege9-burger-error-steps-v1';
const room='sharedInteractives/'+appId+'/currentSession', queueKey=appId+':pendingTestResults';
const testId='EGE-09-BURGER-ERROR-STEPS-10';
const teacherCode='SYNTHETIC-EGE9-'+randomUUID(),hash=createHash('sha256').update(teacherCode).digest('hex');
const raw=await readFile(file,'utf8');
const bank=raw.slice(raw.indexOf('const B='),raw.indexOf('function freshState'));
const learning=raw.slice(raw.indexOf('const PROTO_META='),raw.indexOf('function freshState'));
assert.equal(createHash('sha256').update(learning).digest('hex'),'dd0b98bc7f917579819a29e38f07e4a128695d0e09d356c8f39104aefb9bbddd');
const pool=JSON.parse(runInNewContext(bank+'\nJSON.stringify(QUESTIONS)',{}, {timeout:1000}));
assert.equal(pool.length,10);const byId=Object.fromEntries(pool.map(q=>[q.id,q]));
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
const temp=await mkdtemp(join(tmpdir(),'ega9-error-'));
const standalone=join(temp,'solo-burger.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
const accepted=new Map();
const old={action:'submitTest',eventId:'legacy-fixture-result',studentCode:'SYNTHETICOLD',studentId:'fixture-old',
  testId,testDate:'2026-03-08',topicId:'task-09',topicName:'Задание 9',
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
        assert.equal(u.searchParams.get('action'),'validateStudent');assert.match(callback,/^__egecb_\w+$/);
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
    await page.locator('#homeJoin').click();
    await page.locator('#roleStudent').click();
    await page.locator('#studentCode').fill(code);
    await page.locator('#studentLogin').click();
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function teach(page,{restore=false}={}){
    await page.locator('#homeJoin').click();
    await page.locator('#roleTeacher').click();
    await page.locator('#teacherCode').fill(teacherCode);
    await page.locator('#teacherLogin').click();
    await page.locator(restore?'#restoreSession':'#createSession').click();
    await page.locator('#sessionPanel.show').waitFor();
  }
  const normalized=value=>String(value??'').replace(/<[^>]+>/g,'').replace(/−/g,'-').replace(/\s+/g,'').replace(/,/g,'.');
  async function play(page,owner,{wrong=false,peer=null}={}){
    const before=await game(),i=before.indexes[owner],q=byId[before.decks[owner][i]];
    assert.equal(before.turnKey,owner);assert(q);
    const broken=q.blocks.filter(b=>normalized(b.shown)!==normalized(b.correct));
    assert(broken.length>0);
    for(const [index,block] of broken.entries()){
      await page.locator('[data-step='+JSON.stringify(block.id)+']:enabled').click();
      const options=page.locator('#repairOptions .repair-option');
      await options.first().waitFor();
      if(index===0&&peer){
        await peer.locator('#repairPanel.show').waitFor();
        assert.equal(await peer.locator('#repairOptions .repair-option:enabled').count(),0);
      }
      const values=await options.evaluateAll(nodes=>nodes.map(el=>el.innerHTML));
      const right=values.findIndex(v=>normalized(v)===normalized(block.correct));
      assert(right>=0);
      if(wrong&&index===0){
        assert(values.length>1);
        await options.nth((right+1)%values.length).click();
        await until(async()=> (await game()).question?.[owner]?.[i]?.wrongTouches===1,'wrong correction stays in this turn');
        assert.equal((await game()).turnKey,owner);
        await page.locator('body.shake-screen').waitFor({state:'detached'});
      }
      await options.nth(right).click();
      await until(async()=> (await game()).question?.[owner]?.[i]?.fixed?.[block.id]===block.correct,'correction saved');
    }
    await page.locator('#answerReveal.show #nextQuestion:enabled').click();
    await until(async()=> (await game()).indexes?.[owner]===i+1,'confirmed advance');
  }

  const teacher=await visit('teacher'),a=await visit('alpha'),b=await visit('beta');
  assert.equal(requests.length,0);assert.equal(posts.length,0);assert.equal(await db(),null);
  const oldBrowser=await visit('legacy',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy flat queue replays');
  assert.deepEqual(posts.map(x=>x.p),[old]);await oldBrowser.context().close();
  await learner(a,'PUPILA');
  assert.equal(await db('/meta'),null);
  await teach(teacher);
  await teacher.locator('[data-limit="2"]').click();
  await until(async()=> (await game())?.studentLimit===2,'pair size confirmed');
  await learner(b,'PUPILB');
  await until(async()=>{const g=await game();return g?.players?.p_PUPILA?.studentId==='fixture-a'&&g.players?.p_PUPILB?.studentId==='fixture-b'},'two verified pupils');
  await teacher.locator('#startGame:enabled').click();
  const started=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'pair starts');
  const [ka,kb]=started.playerOrder,first=ka==='p_PUPILA'?a:b,second=kb==='p_PUPILA'?a:b;
  assert.equal((await db('/meta')).schemaVersion,1);
  assert.equal(new Set(started.decks[ka]).size,10);assert.equal(new Set(started.decks[kb]).size,10);
  await second.locator('#spectatorNote:visible').waitFor();
  assert.equal(await second.locator('[data-step]:enabled').count(),0);
  await teacher.locator('.tool[data-tool="pen"]').click();
  await teacher.mouse.move(640,320);await teacher.mouse.down();await teacher.mouse.move(790,370,{steps:10});await teacher.mouse.up();
  for(const p of [first,second]){
    const line=p.locator('#boardLayer path:not(#tempStroke)').first();
    await line.waitFor();assert.equal(await line.getAttribute('stroke'),'#ffd24a');
  }
  await teacher.locator('#clearBoard').click();
  await a.locator('#boardLayer path:not(#tempStroke)').first().waitFor({state:'detached'});
  await play(first,ka,{wrong:true,peer:second});
  await play(second,kb,{peer:first});
  const progress=await game();
  assert.equal(progress.stats[ka].score,0);assert.equal(progress.stats[kb].score,1);
  refuseId=progress.eventIds[kb];
  await teacher.locator('#sessionEnd').click();
  await teacher.locator('#screenFinal.active').waitFor();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact ack accepted and wrong ack queued');
  const pending=await teacher.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.eventId===refuseId&&row.scorePercent===100&&row._playerKey===kb));
  refuseId='';
  // The result provider recovers independently of the already separate
  // lesson transport. Reload the actual entry point to retry its flat queue.
  await teacher.reload();
  await until(()=>accepted.has(progress.eventIds[kb]),'same event reaches the recovered grade provider');
  await teach(teacher,{restore:true});
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','same event acknowledged when restoring the room');
  const retryPayloads=posts.filter(row=>row.p.eventId===progress.eventIds[kb]).map(row=>row.p);
  assert(retryPayloads.length>=2);
  for(const attempt of retryPayloads)assert.deepEqual(attempt,retryPayloads[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(progress.eventIds[kb]).scorePercent,100);
  assert.equal((await game()).sessionId,progress.sessionId);
  assert.equal((await game()).status,'finished');
  const before=posts.length;
  await first.reload();
  await Promise.all([a.context().close(),b.context().close()]);
  assert.equal(posts.length,before,'finished pages do not send another result');

  await teacher.locator('#finalNew').click();
  await teacher.locator('[data-limit="1"]').click();
  await until(async()=> (await game())?.studentLimit===1,'solo limit');
  const solo=await visit('solo');
  await learner(solo,'PUPILS');
  await until(async()=> (await game()).players?.p_PUPILS?.studentId==='fixture-s','solo pupil verified');
  await teacher.locator('#startGame:enabled').click();
  const soloGame=await until(async()=>{const g=await game();return g?.status==='playing'?g:null},'solo starts');
  assert.equal(soloGame.decks.p_PUPILS.length,10);
  for(let i=0;i<10;i++)await play(solo,'p_PUPILS');
  await until(async()=> (await game()).submissions?.p_PUPILS?.status==='saved','natural finish receipt');
  assert.equal((await game()).stats.p_PUPILS.completed,10);
  assert.equal(accepted.get(soloGame.eventIds.p_PUPILS).scorePercent,100);
  assert.equal(accepted.size,4);
  assert.deepEqual(auth.sort(),['PUPILA','PUPILB','PUPILS']);

  const disk=await visit('disk',{disk:true});
  await disk.locator('#homeJoin').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle standalone loads no core');
  await disk.context().setOffline(false);
  await disk.locator('#homeJoin').click();
  await disk.locator('#roleTeacher').click();
  await disk.locator('#teacherCode').fill(teacherCode);
  await disk.locator('#teacherLogin').click();
  await disk.locator('#restoreSession:visible').waitFor();
  assert(requests.some(r=>r.client==='disk'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal((await game()).sessionId,soloGame.sessionId);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №9 Бургер ошибок: ожидание, 20 парных позиций, все 10 сольных задач, шаг и исправление, общая доска, оба финиша, очередь с тем же ID, скачанный HTML.');
}finally{
  await browser?.close();emulator.kill('SIGTERM');await rm(temp,{recursive:true,force:true});
}
