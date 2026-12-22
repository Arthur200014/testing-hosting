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
const part=Number(process.argv[3]??1);assert([1,2].includes(part));
const deps=process.argv[2],port=19079+part,emulatorBase='http://127.0.0.1:'+port,subpath='/testing-hosting/',file='EGA/16/найди'+part+'.html';
const project='demo-ega16err-'+randomUUID().slice(0,8),teacherCode='EGE16-'+randomUUID().slice(0,8).toUpperCase();
const alpha={code:'ERRORSA',studentId:'fixture-alpha',name:'Фикстура Альфа'},beta={code:'ERRORSB',studentId:'fixture-beta',name:'Фикстура Бета'};
const {appId,testId,schema,bankHash,otherAppId}={
  1:{appId:'ege16-simpsons-error-find-v4-holds',testId:'EGE-16-SIMPSONS-ERROR-FIND-V4-HOLDS',schema:7,
    bankHash:'76d68aaa80138b32bdc924dfd3115f300a100bd6f8c8113d41f289b0f5f3fc99',otherAppId:'ege16-simpsons-error-find-part2-v3-ap-holds'},
  2:{appId:'ege16-simpsons-error-find-part2-v3-ap-holds',testId:'EGE-16-SIMPSONS-ERROR-FIND-PART2-V3-AP-HOLDS',schema:8,
    bankHash:'d923c11f8cbee9d59fbe699f6972383794fccadec33cd70df2075901958f892a',otherAppId:'ege16-simpsons-error-find-v4-holds'}
}[part];
const room='sharedInteractives/'+appId+'/currentSession', queue=appId+':pendingTestResults';
const raw=await readFile(file,'utf8'),bank=raw.slice(raw.indexOf('const QUESTIONS='),raw.indexOf('const TYPE_META='));
assert.equal(createHash('sha256').update(bank).digest('hex'),bankHash);
const cards=JSON.parse(bank.slice('const QUESTIONS='.length).trim().replace(/;$/,''));
const questions=Object.fromEntries(cards.map(q=>[q.id,q]));assert.equal(cards.length,10);
assert(!/gstatic\.com\/firebasejs|script\.google\.com\/macros/.test(raw));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE="[^"]+"/,'const TEACHER_CODE="'+teacherCode+'"');
assert(!fixture.includes('.firebasedatabase.app')&&fixture.includes('const TEACHER_CODE="'+teacherCode+'"'));
const historical={eventId:'fixture-old-attempt',studentId:'fictional-earlier',studentName:'Старый тест',
  studentCode:'OLD-FIXTURE',testId,topicId:'task-16',topicName:'Экономические задачи',taskNumber:16,scorePercent:85,
  durationSeconds:34,schemaVersion:1,programId:'EGE_MATH',_playerKey:''};
const posts=[],auth=[],errors=[],unexpected=[],modules=new Set();let refused='';
const provider=createServer(async (req,res)=>{
  assert.equal(req.method,'POST');assert.match(req.headers['content-type'],/^text\/plain/i);
  let body='';for await(const chunk of req)body+=chunk;
  const p=JSON.parse(body);posts.push(p);
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,saved:true,eventId:p.eventId===refused?'wrong-receipt':p.eventId}));
});
await new Promise((ok,reject)=>provider.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+provider.address().port,temp=await mkdtemp(join(tmpdir(),'ega16-errors-one-')),standalone=join(temp,'mining.html');
await writeFile(standalone,fixture);
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/student'");
assert(api.includes(origin+'/student'));
async function db(path=''){
  const output=await fetch(emulatorBase+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(output.status,200);return output.json();
}
const game=()=>db(room+'/state/game');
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
  async function visit({disk=false,legacy=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port}},port);
    if(legacy)await c.addInitScript(({queue,historical})=>{
      if(!localStorage.getItem('fixture-seeded')){localStorage.setItem(queue,JSON.stringify([historical]));localStorage.setItem('fixture-seeded','yes')}
    },{queue,historical});
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===emulatorBase)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        modules.add((disk?'disk:':'host:')+name);
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/student'){
        if(req.method()==='POST')return r.continue();
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(!u.searchParams.has('_'));
        assert.match(callback,/^__egecb_\d+_\w+$/);auth.push(code);
        const profile=[alpha,beta].find(p=>p.code===code);
        const res=profile?{ok:true,studentId:profile.studentId,studentName:profile.name}:{ok:false,error:'Тестовый отказ'};
        return js(callback+'('+JSON.stringify(res)+');');
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(req.method()+' '+u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('dialog',dialog=>dialog.accept());page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+encodeURI(file));
    return page;
  }
  const go=(p,id)=>p.locator('#'+id).click();
  async function role(p, who){
    const join=p.locator('#joinChip');
    if(await join.isVisible())await join.click();else await go(p,'homeJoin');
    await go(p,who==='teacher'?'roleTeacher':'roleStudent');
  }
  async function teacher(p,{limit=2,restore=false,invalid=false}={}){
    await role(p,'teacher');
    if(invalid){
      await p.locator('#teacherCode').fill('WRONG-FIXTURE');
      await go(p,'teacherLogin');await p.locator('#joinMsg').getByText('Неверный код учителя.',{exact:true}).waitFor();
      assert.equal(await db(room+'/state'),null);
    }
    await p.locator('#teacherCode').fill(teacherCode);await go(p,'teacherLogin');
    if(restore)await go(p,'teacherRestore');
    else{await go(p,'teacherNew');await p.locator('[data-new-limit="'+limit+'"]').click();}
    await p.locator('#sessionPanel.show').waitFor();
  }
  async function student(p,profile,{wait=true}={}){
    await role(p,'student');await p.locator('#studentCode').fill(profile.code);await go(p,'studentLogin');
    await p.locator('#sessionPanel.show').waitFor();
    if(wait)await p.locator('#sessionName').getByText(profile.name+' · ✓ подтверждён',{exact:true}).waitFor();
  }
  async function chooseRepair(p,option){
    await option.waitFor({state:'visible'});
    assert(await option.isEnabled());
    await option.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    for(let i=0;i<20;i++){
      const point=await option.evaluate(el=>{
        const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        return el.contains(document.elementFromPoint(x,y))?{x,y}:null;
      });
      if(point){
        await p.mouse.move(point.x,point.y);
        if(await option.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),point)){
          await p.mouse.click(point.x,point.y);
          return;
        }
      }
      await sleep(50);
    }
    throw new Error('The rendered repair option never became an actual pointer target');
  }
  async function playOne(p,pk,{wrong=false}={}){
    const g=await game(),q=questions[g.decks[pk][g.indexes[pk]]];
    assert.equal(g.turnKey,pk);assert(q);
    let inject=wrong;
    const norm=s=>String(s??'').replace(/−/g,'-').replace(/\s+/g,'').replace(/,/g,'.');
    for(let i=0;i<q.steps.length;i++){
      const step=q.steps[i];
      for(const block of step.blocks.filter(b=>norm(b.shown)!==norm(b.correct))){
        const btn=p.locator('.mine-block[data-block="'+block.id+'"]:enabled');
        await btn.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await btn.click({delay:780});
        await p.locator('#repairBack.show').waitFor();
        const opts=p.locator('#repairOptions [data-opt]');
        if(inject){
          const bad=block.options.find(x=>norm(x)!==norm(block.correct));assert(bad);
          await chooseRepair(p,opts.and(p.locator('[data-opt="'+encodeURIComponent(bad)+'"]')));
          await p.locator('#repairMsg').getByText(/вариант неверный/).waitFor();inject=false;
        }
        await chooseRepair(p,opts.and(p.locator('[data-opt="'+encodeURIComponent(block.correct)+'"]')));
        await p.locator('#repairBack').waitFor({state:'hidden'});
      }
      if(i+1<q.steps.length)await p.locator('#advanceSolutionStep:enabled').click();
    }
    assert.equal(inject,false);
    await p.locator('#nextQuestion:enabled').click();
    await until(async()=>(await game())?.indexes?.[pk]>g.indexes[pk],'question advanced');
  }

  const disk=await visit({disk:true});
  await disk.locator('#homeJoin').waitFor();assert.equal(modules.size,0,'downloaded opening screen does not connect');
  await disk.context().close();
  const t=await visit({legacy:true}),b=await visit();let a=await visit();
  await until(()=>posts.length===1,'historical record replayed');
  const {_playerKey,...old}=historical;assert.deepEqual(posts[0],{...old,action:'submitTest'});
  await student(a,alpha,{wait:false});assert.equal(await db(room+'/state'),null);
  await teacher(t,{invalid:true,limit:2});
  await a.locator('#sessionName').getByText(alpha.name+' · ✓ подтверждён',{exact:true}).waitFor().catch(async e=>{
    console.error({sessionName:await a.locator('#sessionName').textContent(),hint:await a.locator('#lobbyHint').textContent(),auth,errors,unexpected,players:(await game())?.players});throw e;
  });await student(b,beta);
  await until(async()=>Object.keys((await game())?.players||{}).length===2,'pair roster');
  assert.equal((await db(room+'/state')).schemaVersion,schema);const oldSession=(await game()).sessionId;
  await go(t,'startGame');await until(async()=>(await game())?.status==='playing','first game started');
  const pair=await game(),[ak,bk]=pair.playerOrder;
  assert.equal(pair.players[ak].studentId,alpha.studentId);assert.equal(pair.players[bk].studentId,beta.studentId);
  assert(pair.playerOrder.every(pk=>pair.decks[pk].length===10&&new Set(pair.decks[pk]).size===10));
  await playOne(a,ak,{wrong:true});await playOne(b,bk);
  if(part===2){
    // Disconnect a real browser mid-hold: the teacher sees the transient
    // preview, the scoped disconnect cleanup removes it, and progress resumes.
    assert.equal((await game()).turnKey,ak);
    const target=a.locator('.mine-block:enabled').first();
    await target.scrollIntoViewIfNeeded();
    const box=await target.boundingBox();assert(box);
    await a.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await a.mouse.down();
    await t.locator('.mine-block.remote-holding').first().waitFor({timeout:650});
    await a.context().close();
    await until(async()=>await db(room+'/messages/holds/'+ak)===null,'disconnect removed preview');
    await t.locator('.mine-block.remote-holding').waitFor({state:'detached'});
    a=await visit();await student(a,alpha);
    assert.equal((await game()).indexes[ak],1);assert.equal((await game()).turnKey,ak);
  }
  await t.locator('[data-tool="pen"]').click();
  await t.mouse.move(820,330);await t.mouse.down();await t.mouse.move(970,375,{steps:10});await t.mouse.up();
  await until(async()=>Object.values((await db(room+'/strokes'))||{}).some(s=>s.done&&s.points.length>2),'line persisted');
  for(const p of [a,b])await p.locator('#boardLayer path').first().waitFor();
  assert.equal(await a.locator('#boardLayer path').first().getAttribute('d'),await b.locator('#boardLayer path').first().getAttribute('d'));
  await t.locator('[data-tool="cursor"]').click();await t.mouse.move(900,415,{steps:8});
  await a.locator('#teacherCursor').waitFor();await t.reload();await teacher(t,{restore:true});
  assert.equal((await game()).sessionId,oldSession);await t.locator('#boardLayer path').first().waitFor();await go(t,'clearBoard');
  await a.locator('#boardLayer path').first().waitFor({state:'detached'});
  refused=pair.eventIds[bk];await go(t,'endBtn');
  await until(async()=>(await game())?.submissions?.[ak]?.status==='saved'&&(await game())?.submissions?.[bk]?.status==='queued','one rejected receipt retained');
  const priorAlpha=posts.find(p=>p.eventId===pair.eventIds[ak]),priorBeta=posts.find(p=>p.eventId===pair.eventIds[bk]);
  assert.equal(priorAlpha?.scorePercent,0);assert.equal(priorBeta?.scorePercent,100);
  assert.equal(priorBeta?.totalCount,1);assert.equal(priorBeta?.studentId,beta.studentId);
  assert.equal(priorBeta?.testId,testId);assert.equal(priorBeta?.programId,'EGE_MATH');assert.equal(priorBeta?.taskNumber,16);assert.equal(priorBeta?.studentMode,2);
  assert.equal(priorBeta?.action,'submitTest');assert.match(priorBeta?.testDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(posts.filter(p=>p.eventId===refused).length,1);refused='';
  await t.context().setOffline(true);await t.waitForFunction(()=>navigator.onLine===false);await t.context().setOffline(false);
  await until(()=>posts.filter(p=>p.eventId===priorBeta.eventId).length===2,'same event retried once');
  assert.deepEqual(posts.filter(p=>p.eventId===priorBeta.eventId),[priorBeta,priorBeta]);
  await until(async()=>(await game())?.submissions?.[bk]?.status==='saved','matching receipt stored');
  for(const p of [a,b])await p.locator('#results .result-card').getByText(/Результат сохранён/).nth(1).waitFor();
  await a.context().close();await b.context().close();await t.context().close();

  const soloT=await visit(),soloP=await visit();await teacher(soloT,{limit:1});await student(soloP,alpha);
  await go(soloT,'startGame');await until(async()=>(await game())?.status==='playing','single pupil game started');
  const single=await game(),pk=single.playerOrder[0];assert.notEqual(single.sessionId,oldSession);
  for(let i=0;i<10;i++)await playOne(soloP,pk,{wrong:i===0});
  await until(async()=>(await game())?.submissions?.[pk]?.status==='saved','single pupil result saved');
  const solo=posts.filter(p=>p.eventId===single.eventIds[pk]);
  assert.equal(solo.length,1);assert.equal(solo[0].scorePercent,90);assert.equal(solo[0].totalCount,10);assert.equal(solo[0].studentMode,1);
  assert.deepEqual(auth.sort(),[alpha.code,alpha.code,beta.code,...(part===2?[alpha.code]:[])].sort());
  assert.equal(await db('sharedInteractives/'+otherAppId),null,'other part room untouched');
  assert(modules.has('host:shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 16 Error Lab part '+part+': pair, real holds'+(part===2?' and disconnect cleanup':'')+', corrections, drawing/cursor/restore, old queue, exact early receipt retry and all ten solo tasks');
}finally{
  await browser?.close();emulator.kill('SIGTERM');
  await new Promise(resolve=>provider.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
