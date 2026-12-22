import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2],port=19067,base='http://127.0.0.1:'+port;
const resultServer=createServer();
await new Promise((resolve,reject)=>resultServer.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+resultServer.address().port;
const part=Number(process.argv[3]||1);assert([1,2].includes(part));
const labels=part===1?'1-4':'5-9';
const project='demo-ega10-mine-'+randomUUID().slice(0,8),file=`EGA/10/найди${part===1?'14':'59'}.html`,prefix='/testing-hosting/';
const appId=`ege10-minecraft-error-mine${part===1?'':'-part2'}-v1`,room=`sharedInteractives/${appId}/currentSession`,queueKey=appId+':pendingTestResults';
const testId=`EGE-10-MINECRAFT-ERROR-MINE-PROTOTYPES-${labels}`,teacherCode='MINE-FIXTURE-'+randomUUID().toUpperCase();
const raw=await readFile(file,'utf8'),normalized=raw.replace(/\r\n/g,'\n');
const bank=normalized.split('const QUESTIONS=')[1].split('function freshState')[0];
assert.equal(createHash('sha256').update(bank).digest('hex'),part===1?'09049bac833069bcc197f8463e1af1d0056c5a4d4200a50566752d766455b671':'649dfe5e26de64dd4031c5c7a8daf5e44645e1b97f727bb639f019a6d9a46d2a');
const pool=JSON.parse(bank.split(';\nconst TYPE_META=')[0]),byId=Object.fromEntries(pool.map(q=>[q.id,q]));
assert(!raw.includes('www.gstatic.com/firebasejs')&&!raw.includes('script.google.com')&&!raw.includes('const TEACHER_CODE='));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);assert(!fixture.includes('.firebasedatabase.app'));
const hash=createHash('sha256').update(teacherCode).digest('hex');
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash)&&api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega10-mine-'));
const standalone=join(temp,'mine.html');await writeFile(standalone,fixture);
const posts=[],requests=[],auth=[],errors=[],unexpected=[],accepted=new Map();let rejectId='';
const old={eventId:'legacy-chest-result',studentId:'fixture-old',studentCode:'FIXTUREOLD',studentName:'Ученик Очередь',
  testId:appId,testDate:'2026-03-08',topicId:'old',topicName:'Старое название',taskNumber:9,
  percent:50,durationSec:5,correctCount:1,totalCount:2,schemaVersion:1,studentMode:1,_playerKey:'p_FIXTUREOLD'};
const profiles={PUPILA:{studentId:'fixture-a',studentName:'Ученица Альфа'},PUPILB:{id:'fixture-b',name:'Ученик Бета'},
  PUPILS:{userId:'fixture-s',name:'Ученик Соло'},PUPILP:{studentId:'fixture-p',name:'Ученик Частично'}};
resultServer.on('request',async(req,res)=>{
  if(req.method==='GET'&&req.url==='/departure'){res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Fixture exit</title>');return}
  if(req.method!=='POST'||req.url!=='/result'){res.writeHead(404).end();return}
  try{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const p=JSON.parse(Buffer.concat(chunks).toString());posts.push({p});
    assert.equal(p.action,'submitTest');assert.equal(p.testId,testId);assert.equal(p.schemaVersion,1);
    assert.equal(p.taskNumber,10);assert.equal(p.topicId,'task-10');assert.equal(p.programId,'EGE_MATH');
    assert.equal(p.topicName,'Текстовые задачи');assert(!Object.hasOwn(p,'_playerKey'));
    assert(Number(p.durationSeconds)>=1);assert.match(p.testDate,/^\d{4}-\d{2}-\d{2}$/);
    const wrong=p.eventId===rejectId,duplicate=accepted.has(p.eventId);
    if(!wrong&&!duplicate)accepted.set(p.eventId,p);
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ok:true,eventId:wrong?'wrong-receipt':p.eventId,saved:true,duplicate}));
  }catch(e){errors.push(e.message);res.writeHead(400).end(JSON.stringify({ok:false}));}
});
async function readDb(path=''){
  const r=await fetch(base+'/'+room+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(r.status,200);return r.json();
}
const game=()=>readDb('/state/game');
async function until(fn,label){
  for(let i=0;i<140;i++){const value=await fn();if(value)return value;await sleep(85)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await readDb()===null}catch{return false}},'loopback fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk,timezoneId:'Europe/Moscow'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,legacy,key,old})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacy&&!localStorage.getItem('fixture-legacy-set')){
        localStorage.setItem('fixture-legacy-set','1');localStorage.setItem(key,JSON.stringify([old]));
      }
    },{port,legacy,key:queueKey,old});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(prefix.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base||u.origin===origin&&u.pathname==='/departure')return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      if((u.origin===origin||disk&&u.hostname==='arthur200014.github.io')&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name)){
        requests.push({client,name});if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.match(callback,/^[A-Za-z0-9_]+$/);assert.equal(u.searchParams.get('action'),'validateStudent');
        assert(Object.hasOwn(profiles,code));auth.push(code);
        return js(callback+'('+JSON.stringify({ok:true,...profiles[code]})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST')return r.continue();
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
    await page.goto(disk?pathToFileURL(standalone).href:origin+prefix+file);
    return page;
  }
  async function teacherLogin(page,code=teacherCode){
    await page.locator('#homeJoin').click();await page.locator('#roleTeacher').click();
    await page.locator('#teacherCode').fill(code);await page.locator('#teacherLogin').click();
  }
  async function openRoom(page,{limit=1,restore=false,unlocked=false}={}){
    if(!unlocked)await teacherLogin(page);
    if(restore)await page.locator('#teacherRestore').click();
    else{await page.locator('#teacherNew').click();await page.locator(`[data-new-limit="${limit}"]`).click()}
    await page.locator('#sessionPanel.show').waitFor();
  }
  async function learner(page,code){
    await page.locator('#homeJoin').click();await page.locator('#roleStudent').click();
    if(code)await page.locator('#studentCode').fill(code);
    await page.locator('#studentLogin').click();await page.locator('#sessionPanel.show').waitFor();
  }
  async function start(teacher){
    await teacher.locator('#startGame:enabled').click();
    return until(async()=>{const g=await game();return g?.status==='playing'?g:null},'game starts');
  }
  const norm=s=>String(s??'').replace(/−/g,'-').replace(/\s+/g,'').replace(/,/g,'.');
  async function play(page,owner,{wrong=false,observer}={}){
    const g=await game(),i=g.indexes[owner],q=byId[g.decks[owner][i]];assert(q);assert.equal(g.turnKey,owner);
    await page.waitForFunction(value=>document.querySelector('#qTitle')?.textContent===value,q.title);
    if(observer)await observer.locator('[data-block]:disabled').first().waitFor();
    const qs=async()=> (await game()).question?.[owner]?.[i];
    let didWrong=false;
    for(const [index,step] of q.steps.entries()){
      for(const block of step.blocks.filter(b=>norm(b.shown)!==norm(b.correct))){
        await page.locator(`[data-block="${block.id}"]:enabled`).first().click({delay:750});
        const option=value=>page.locator(`[data-opt="${encodeURIComponent(value)}"]`);
        if(wrong&&!didWrong){
          const spare=block.options.find(o=>norm(o)!==norm(block.correct));assert(spare);
          await option(spare).click();await page.locator('#repairMsg.bad').waitFor();
          await until(async()=> (await qs())?.wrongTouches===1,'wrong repair counted');didWrong=true;
        }
        await option(block.correct).click();
        await until(async()=> norm((await qs())?.repairs?.[block.id])===norm(block.correct),'block fixed');
        await page.locator('#repairBack.show').waitFor({state:'hidden'});
      }
      if(index+1<q.steps.length){await page.locator('#advanceSolutionStep:enabled').click();
        await until(async()=> (await qs())?.revealedStep===index+1,'next solution step unlocked');}
    }
    await page.locator('#answerReveal.show #nextQuestion:enabled').click();
    await until(async()=> (await game()).indexes[owner]===i+1,'confirmed advance');
  }

  const queuePage=await visit('old-queue',{legacy:true});
  await until(()=>accepted.has(old.eventId),'legacy payload accepted');
  const {_playerKey:discard,...legacy}=old;
  assert.deepEqual(posts.map(({p})=>p),[{...legacy,action:'submitTest',testId,topicId:'task-10',topicName:'Текстовые задачи',taskNumber:10,scorePercent:50,durationSeconds:5,programId:'EGE_MATH'}]);
  await queuePage.waitForFunction(key=>localStorage.getItem(key)==='[]',queueKey);await queuePage.close();

  let teacher=await visit('teacher');await teacherLogin(teacher,'WRONG-FIXTURE-CODE');
  await teacher.getByText('Неверный код учителя.').waitFor();await teacher.locator('#teacherCode').fill(teacherCode);
  await teacher.locator('#teacherLogin').click();await openRoom(teacher,{limit:2,unlocked:true});
  assert.equal((await readDb('/meta')).schemaVersion,3);
  const pairA=await visit('pair-a'),pairB=await visit('pair-b');
  await learner(pairA,'PUPILA');await learner(pairB,'PUPILB');
  const ka='p_PUPILA',kb='p_PUPILB';
  await until(async()=>{const g=await game();return g?.players?.[ka]?.studentId==='fixture-a'&&g.players?.[kb]?.studentId==='fixture-b'},'both fake learners verified');
  const started=await start(teacher);assert.deepEqual(started.playerOrder,[ka,kb]);
  for(const key of [ka,kb]){
    assert.equal(started.decks[key].length,12);
    const counts={};for(const id of started.decks[key])counts[byId[id].type]=(counts[byId[id].type]||0)+1;
    if(part===1)assert.deepEqual(counts,{percent:3,mix:3,alloy:3,move:3});
    else{
      assert.deepEqual(Object.keys(counts).sort(),['complex','joint','productivity','train','water']);
      assert.deepEqual(Object.values(counts).sort(),[2,2,2,3,3]);
    }
    assert.equal(new Set(started.decks[key]).size,12);
  }
  await teacher.mouse.move(840,340);await pairA.locator('#teacherCursor').waitFor();
  await teacher.locator('[data-tool="pen"]').click();
  await teacher.mouse.move(850,320);await teacher.mouse.down();await teacher.mouse.move(950,370,{steps:7});await teacher.mouse.up();
  await pairA.locator('#boardLayer path[stroke="#ffd24a"]').waitFor();
  await teacher.locator('#clearBoard').click();await pairA.locator('#boardLayer path').waitFor({state:'detached'});
  await play(pairA,ka,{wrong:true,observer:pairB});await play(pairB,kb,{observer:pairA});
  const progress=await game();assert.equal(progress.stats[ka].score,0);assert.equal(progress.stats[kb].score,1);
  await teacher.reload();await openRoom(teacher,{restore:true});assert.equal((await game()).sessionId,progress.sessionId);
  await pairA.reload();await learner(pairA);assert.deepEqual((await game()).playerOrder,[ka,kb]);
  rejectId=progress.eventIds[kb];await teacher.locator('#endBtn').click();
  await until(async()=>{const g=await game();return g?.submissions?.[ka]?.status==='saved'&&g?.submissions?.[kb]?.status==='queued'},'exact and mismatched receipts distinguished');
  const pending=await teacher.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  assert(pending.some(row=>row.eventId===rejectId&&row._playerKey===kb&&row.scorePercent===100));
  const retryId=rejectId;rejectId='';await teacher.reload();
  await until(async()=> (await game()).submissions?.[kb]?.status==='saved','cold queue marks matching room and event');
  const replay=posts.filter(row=>row.p.eventId===retryId).map(row=>row.p);
  assert(replay.length>=2);for(const p of replay)assert.deepEqual(p,replay[0]);
  assert.equal(accepted.get(progress.eventIds[ka]).scorePercent,0);
  assert.equal(accepted.get(retryId).scorePercent,100);
  await openRoom(teacher,{restore:true});await teacher.locator('#screenFinal.active').waitFor();
  await pairA.close();await pairB.close();

  teacher=await visit('solo-teacher');await openRoom(teacher);
  const solo=await visit('solo');await learner(solo,'PUPILS');const ks='p_PUPILS';
  await until(async()=> (await game())?.players?.[ks]?.studentId==='fixture-s','solo pupil verified');
  await start(teacher);for(let i=0;i<12;i++)await play(solo,ks,{wrong:i===0});
  const final=await until(async()=>{const g=await game();return g?.submissions?.[ks]?.status==='saved'?g:null},'all 12 questions saved');
  assert.deepEqual(final.stats[ks],{score:11,completed:12});assert.equal(accepted.get(final.eventIds[ks]).scorePercent,92);
  assert.equal(accepted.get(final.eventIds[ks]).studentMode,1);await solo.close();

  teacher=await visit('partial-teacher');await openRoom(teacher);
  const partial=await visit('partial');await learner(partial,'PUPILP');const kp='p_PUPILP';
  await until(async()=> (await game())?.players?.[kp]?.studentId==='fixture-p','partial pupil verified');
  await start(teacher);await play(partial,kp);const partialId=(await game()).eventIds[kp];
  await partial.goto(origin+'/departure');await until(()=>accepted.has(partialId),'partial result sent on actual same-origin navigation');
  assert.equal(posts.filter(({p})=>p.eventId===partialId).length,1);assert.equal(accepted.get(partialId).totalCount,1);

  const disk=await visit('disk',{disk:true});await disk.getByRole('heading',{name:part===1?/^ШАХТА\s*ОШИБОК$/:/^ШАХТА\s*ОШИБОК II$/}).waitFor();
  await disk.locator('#howBtn').click();await disk.locator('#howBox').waitFor();
  assert(requests.every(x=>x.client!=='disk'),'idle local download makes no core request');
  assert.deepEqual(new Set(auth),new Set(Object.keys(profiles)));assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(`EGE 10 Error Mine part ${part} Chromium PASS: 12 problems per pupil, prototypes ${labels}, real hold/repair/steps, turn, pointer/ink/restore, old and same-ID scores, solo 12, one exit score, standalone.`);
} finally {await browser?.close();emulator.kill();resultServer.closeAllConnections();resultServer.close();await rm(temp,{recursive:true,force:true});}
