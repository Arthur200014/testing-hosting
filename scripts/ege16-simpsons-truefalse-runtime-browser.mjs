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
const deps=process.argv[2],port=19088,emulatorBase='http://127.0.0.1:'+port,subpath='/testing-hosting/',file='EGA/16/correct.html';
const project='demo-ega16tf-'+randomUUID().slice(0,8),teacherCode='EGE16-'+randomUUID().slice(0,8).toUpperCase();
const alpha={code:'TRUEFALSEA',studentId:'fixture-alpha',name:'Фикстура Альфа'},beta={code:'TRUEFALSEB',studentId:'fixture-beta',name:'Фикстура Бета'};
const appId='ege16-simpsons-truefalse-shared-v1',testId='EGE-16-SIMPSONS-TRUEFALSE-V1';
const room='sharedInteractives/'+appId+'/currentSession', queue=appId+':pendingResults';
const raw=await readFile(file,'utf8'),line=raw.match(/^const CATS=.*$/m)[0];
assert.equal(createHash('sha256').update(line).digest('hex'),'cb879d804d595a8dc622f52ce8b7054c99148b50c3a8e554017e653c1b2bd94e');
assert.equal(createHash('sha256').update(raw.split('<script type="module">')[0]).digest('hex'),'be3c4ae04a6edce5b92740cc72e35ab5aefc81fcb47c37e1594581b8de2a6fb6');
const cards=JSON.parse(line.split(',POOL=')[1].split(',byId=')[0]);
const questions=Object.fromEntries(cards.map(q=>[q.id,q]));assert.equal(Object.keys(questions).length,cards.length);
assert(!/gstatic\.com\/firebasejs|script\.google\.com\/macros/.test(raw));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';').replace(/const TEACHER_CODE="[^"]+"/,'const TEACHER_CODE="'+teacherCode+'"');
assert(!fixture.includes('.firebasedatabase.app')&&fixture.includes('const TEACHER_CODE="'+teacherCode+'"'));
const historical={action:'submitTest',eventId:'fixture-old-attempt',studentId:'fictional-earlier',
  studentCode:'OLD-FIXTURE',testId,testDate:'2026-12-22',topicId:'task-16',topicName:'Экономические задачи',taskNumber:16,scorePercent:85,
  durationSeconds:34,schemaVersion:1,programId:'EGE_MATH',_playerKey:''};
const posts=[],auth=[],errors=[],unexpected=[],modules=new Set();let refused='',kept='';
const provider=createServer(async (req,res)=>{
  assert.equal(req.method,'POST');assert.match(req.headers['content-type'],/^text\/plain/i);
  let body='';for await(const chunk of req)body+=chunk;
  const p=JSON.parse(body);posts.push(p);
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'})
    .end(JSON.stringify({ok:true,keptBest:p.eventId===kept,saved:p.eventId!==kept,eventId:p.eventId===refused?'wrong-receipt':p.eventId}));
});
await new Promise((ok,reject)=>provider.once('error',reject).listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+provider.address().port,temp=await mkdtemp(join(tmpdir(),'ega16-truefalse-')),standalone=join(temp,'mining.html');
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
        assert.match(callback,/^__egeCb_\d+_\w+$/);auth.push(code);
        const profile=[alpha,beta].find(p=>p.code===code);
        const res=profile?{ok:true,studentId:profile.studentId,studentName:profile.name,programId:"EGE_MATH"}:{ok:false,error:'Тестовый отказ'};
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
  async function teacher(p,{limit=2,restore=false,invalid=false}={}){
    await go(p,'roleTeacher');
    if(invalid){
      await p.locator('#teacherCode').fill('WRONG-FIXTURE');
      await go(p,'teacherLogin');
      await p.locator('#teacherMsg').getByText('Неверный код учителя.',{exact:true}).waitFor();
      assert.equal(await db(room+'/state'),null);
    }
    await p.locator('#teacherCode').fill(teacherCode);await go(p,'teacherLogin');
    await go(p,restore?'restoreSessionBtn':'createSessionBtn');
    await p.locator('#boardTools.show').waitFor();
    if(!restore&&limit===2){
      await p.locator('[data-limit="2"]').click();
      await until(async()=>(await game())?.studentLimit===2,'pair limit confirmed');
    }
  }
  async function student(p,profile,{wait=true}={}){
    await go(p,'roleStudent');await p.locator('#studentCode').fill(profile.code.toLowerCase());await go(p,'studentLogin');
    await p.locator('#boardTools.show').waitFor();
    if(wait)await p.locator('#sessionChip').getByText(profile.name+' · ✓ подтверждён',{exact:true}).waitFor().catch(async error=>{
      console.error({chip:await p.locator('#sessionChip').textContent(),lobby:await p.locator('#lobbyMsg').textContent(),auth,errors,unexpected,players:(await game())?.players});
      throw error;
    });
  }
  async function drag(p,q,answer,observers=[]){
    const target=p.locator('#card:not(.locked)'),destination=p.locator(answer?'#dockYes .plank':'#dockNo .plank');
    await target.getByText(q.t,{exact:true}).waitFor();
    await destination.waitFor();
    const [from,to]=await Promise.all([target.boundingBox(),destination.boundingBox()]);
    assert(from&&to);
    const sx=from.x+from.width/2,sy=from.y+from.height/2;
    const point=await destination.evaluate(el=>{
      const r=el.getBoundingClientRect();
      for(const fy of [.35,.2,.6,.8])for(const fx of [.5,.3,.7,.15,.85]){
        const x=r.left+r.width*fx,y=r.top+r.height*fy;
        const hit=document.elementsFromPoint(x,y).find(node=>!node.closest('#card'));
        if(hit?.closest('.dock')===el.closest('.dock'))return {x,y};
      }
      return null;
    });
    assert(point,'a real unobstructed drop target');
    await p.mouse.move(sx,sy);await p.mouse.down();await p.mouse.move(point.x,point.y,{steps:10});
    if(observers.length){
      await until(async()=>(await db(room+'/interactions/cardDrag'))?.active===true,'card drag streamed');
      for(const observer of observers)await observer.locator('#card.dragging').waitFor();
    }
    await p.mouse.up();
  }
  async function playOne(p,pk,{wrong=false,observers=[]}={}){
    const g=await game(),i=g.indexes[pk],q=questions[g.decks[pk][i]];
    assert.equal(g.turnKey,pk);assert(q);
    if(wrong){
      await drag(p,q,!q.ok,observers);
      await until(async()=>(await game())?.question?.[pk]?.[i]?.wrong===1,'wrong response recorded');
      await p.locator('#card:not(.dragging):not(.snap)').waitFor();
      assert.equal((await game()).indexes[pk],i);
      assert.equal((await game()).stats[pk].completed,0);
    }
    await drag(p,q,q.ok);
    await p.locator('#explainText').getByText(q.why,{exact:true}).waitFor().catch(async error=>{
      console.error({expected:q.id,answer:q.ok,prompt:await p.locator('#prompt').textContent(),explanation:await p.locator('#explainText').textContent(),
        question:(await game())?.question?.[pk]?.[i],drag:await db(room+'/interactions/cardDrag'),errors,unexpected});
      throw error;
    });
    assert.equal((await game()).question[pk][i].resolved,true);
    await p.locator('#nextBtn:enabled').click();
    await until(async()=>(await game())?.indexes?.[pk]>i,'next question');
  }
  function assertDeck(deck){
    assert.equal(deck.length,15);assert.equal(new Set(deck).size,15);
    const truths=deck.filter(id=>questions[id].ok).length;
    assert(truths>=6&&truths<=9);
    for(const category of ['deposit','equal','different','arith','formula','mistake'])
      assert(deck.filter(id=>questions[id].cat===category).length>=2);
  }

  const disk=await visit({disk:true});
  await disk.locator('#roleTeacher').waitFor();await disk.locator('#roleStudent').waitFor();
  assert.equal(modules.size,0,'opening a downloaded HTML does not contact the backend');
  await disk.context().close();
  const t=await visit({legacy:true}),a=await visit(),b=await visit();
  await until(()=>posts.length===1,'historical record replayed');
  const {_playerKey,...old}=historical;assert.deepEqual(posts[0],old);
  await student(a,alpha,{wait:false});
  assert.equal(await db(room+'/state'),null);
  await a.locator('#lobbyMsg').getByText(/Учитель ещё не открыл/).waitFor();
  await teacher(t,{invalid:true,limit:2});
  await a.locator('#sessionChip').getByText(alpha.name+' · ✓ подтверждён',{exact:true}).waitFor();
  assert.equal(await t.locator('#startBtn').isDisabled(),true);
  await student(b,beta);
  await until(async()=>Object.keys((await game())?.players||{}).length===2,'pair roster');
  assert.equal((await db(room+'/state')).schemaVersion,8);
  await go(t,'startBtn');await until(async()=>(await game())?.status==='playing','first game started');
  const pair=await game(),[ak,bk]=pair.playerOrder;
  assert.equal(pair.players[ak].studentId,alpha.studentId);assert.equal(pair.players[bk].studentId,beta.studentId);
  assertDeck(pair.decks[ak]);assertDeck(pair.decks[bk]);
  await b.locator('#waitCard').waitFor();await b.locator('#card.locked').waitFor();
  await playOne(a,ak,{wrong:true,observers:[t,b]});
  await a.locator('#waitCard').waitFor();
  await playOne(b,bk);
  assert.equal((await db(room+'/interactions/cardDrag')),null);
  await t.locator('[data-board-tool="pen"]').click();
  await t.mouse.move(820,330);await t.mouse.down();await t.mouse.move(970,375,{steps:10});await t.mouse.up();
  await until(async()=>Object.values((await db(room+'/strokes'))||{}).some(s=>s.done&&s.points.length>2),'line persisted');
  for(const p of [a,b])await p.locator('#boardLayer path').first().waitFor();
  assert.equal(await a.locator('#boardLayer path').first().getAttribute('d'),await b.locator('#boardLayer path').first().getAttribute('d'));
  await t.reload();await teacher(t,{restore:true});
  assert.equal((await game()).sessionId,pair.sessionId);assert.equal((await game()).turnKey,ak);
  await t.locator('#boardLayer path').first().waitFor();await go(t,'clearBoard');
  await a.locator('#boardLayer path').first().waitFor({state:'detached'});
  refused=pair.eventIds[bk];await go(t,'endBtn');
  await until(async()=>(await game())?.submissions?.[ak]?.status==='saved'&&(await game())?.submissions?.[bk]?.status==='queued','wrong receipt was not accepted');
  const alphaPost=posts.find(p=>p.eventId===pair.eventIds[ak]),betaPost=posts.find(p=>p.eventId===pair.eventIds[bk]);
  assert.equal(alphaPost?.scorePercent,0);assert.equal(betaPost?.scorePercent,100);
  assert.equal(betaPost?.studentId,beta.studentId);assert.equal(betaPost?.studentCode,beta.code);
  assert.equal(betaPost?.testId,testId);assert.equal(betaPost?.programId,'EGE_MATH');assert.equal(betaPost?.taskNumber,16);
  assert.equal(betaPost?.schemaVersion,1);assert.equal(betaPost?.action,'submitTest');assert.match(betaPost?.testDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(posts.filter(p=>p.eventId===refused).length,1);kept=refused;refused='';
  await t.context().setOffline(true);await t.waitForFunction(()=>navigator.onLine===false);await t.context().setOffline(false);
  await until(()=>posts.filter(p=>p.eventId===betaPost.eventId).length===2,'same event retried once');
  assert.deepEqual(posts.filter(p=>p.eventId===betaPost.eventId),[betaPost,betaPost]);
  await until(async()=>{
    const r=(await game())?.submissions?.[bk];return r?.status==='saved'&&r.keptBest===true&&r.serverSaved===false;
  },'matching receipt kept the best historical attempt');
  for(const p of [a,b])await p.locator('#finalResults').getByText(/оставлена лучшая попытка/).waitFor();
  await a.context().close();await b.context().close();await t.context().close();

  const soloT=await visit(),soloP=await visit();await teacher(soloT,{limit:1});await student(soloP,alpha);
  await go(soloT,'startBtn');await until(async()=>(await game())?.status==='playing','single pupil game started');
  const single=await game(),pk=single.playerOrder[0];assert.notEqual(single.sessionId,pair.sessionId);assertDeck(single.decks[pk]);
  for(let i=0;i<15;i++)await playOne(soloP,pk,{wrong:i===0});
  await until(async()=>(await game())?.submissions?.[pk]?.status==='saved','single pupil result saved');
  const solo=posts.filter(p=>p.eventId===single.eventIds[pk]);
  assert.equal(solo.length,1);assert.equal(solo[0].scorePercent,93);
  assert.equal((await game()).stats[pk].completed,15);assert.equal((await game()).stats[pk].score,14);
  assert.deepEqual(auth.sort(),[alpha.code,alpha.code,beta.code].sort());
  assert(modules.has('host:shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS EGE 16 True/False: exact card bank and decks, alternating turns and mirrored drag, corrections, shared drawing/restore, old queue and receipt retry, all fifteen solo cards');
}finally{
  await browser?.close();emulator.kill('SIGTERM');
  await new Promise(resolve=>provider.close(resolve));
  await rm(temp,{recursive:true,force:true});
}
