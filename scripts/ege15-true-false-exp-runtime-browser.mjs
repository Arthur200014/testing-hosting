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
const deps=process.argv[2],port=19504,emulatorBase='http://127.0.0.1:'+port,origin='http://127.0.0.1:8754';
const project='demo-ega15-exp-'+randomUUID().slice(0,8),subpath='/testing-hosting/',file='EGA/15/correctpok.html';
const app='sharedInteractives/ege15-truefalse-exponential-v2/currentSession';
const queueKey='ege15-truefalse-exponential-v2:pendingTestResults';
const teacherCode='EGE15-TRUE-FALSE-EXP-'+randomUUID().slice(0,7).toUpperCase();
const digest=s=>createHash('sha256').update(s).digest('hex');
const raw=await readFile(file,'utf8'),start=raw.indexOf('<script type="module">');
assert.equal(digest(raw.slice(0,start)),'02713a2484cd0880b240e603f6918fb7ce917c39573ab92fa07c219c9927581e');
assert.equal(digest(raw.slice(raw.indexOf('</script>',start))),'5ef8e7f5bce199ec86ee41b8610546f32ffd0d87e672ce1fb125fefc0f0d91db');
assert.equal(digest(raw.slice(raw.indexOf('const TEST_META='),raw.indexOf('const $='))),'bcece4393d7c190b534e197a8261b67ed071a47eb14c6e0f15ec99ca678b8f7a');
const bank=JSON.parse(raw.split(',TASKS=')[1].split(',SKILL_NAMES=')[0]);
assert.equal(bank.length,30);
assert.deepEqual([...new Set(bank.map(q=>q.skill))].sort(),['format','homogeneous','intervals','monotonic','rational','substitution']);
assert(!raw.includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig\s*=\s*\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert(fixture!==raw&&!fixture.includes('.firebasedatabase.app'),'synthetic database config before any page opens');
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+digest(teacherCode)+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/student'");
assert(api.includes(digest(teacherCode))&&api.includes(origin+'/student'));
const dbTransport=(await readFile('shared/interactive/v1/firebase-transport.js','utf8')).replace(
  'transaction: (path, change, options) => runTransaction(at(path), change, options),',
  `transaction: async (path, change, options) => {
    // Reproduce an SDK cold cache: before a server compare/retry, the first update callback sees null.
    if(path==='state'&&window.__fixtureColdVerification){
      window.__fixtureColdVerification=false;
      window.__fixtureColdVerificationProbes=(window.__fixtureColdVerificationProbes||0)+1;
      if(change(null)===undefined)return {committed:false,snapshot:await get(at(path))};
    }
    return runTransaction(at(path), change, options);
  },`);
assert(dbTransport.includes('__fixtureColdVerificationProbes'));

const temp=await mkdtemp(join(tmpdir(),'ega15-truefalse-exp-'));
const standalone=join(temp,'correctpok.html');
await writeFile(standalone,fixture);
const auth=[],posts=[],errors=[],unexpected=[],modules=new Set();
let stopDiskModule=false,mismatch=true,unblockSecond;
const secondGate=new Promise(r=>{unblockSecond=r});
const pupils={
  SYNTHETICA:{studentId:'fixture-a',name:'Фикстура Альфа',active:true},
  SYNTHETICB:{studentId:'fixture-b',name:'Фикстура Бета',active:true}
};
const legacy={eventId:'legacy-fixture-ege15-true',studentCode:'SYNTHETICOLD',studentId:'fixture-old',
  taskNumber:15,topicId:'task-15',testId:'EGE-15-TRUEFALSE-EXP-V2',testDate:'2026-03-08',
  score:4,maxScore:5,percent:80,durationSec:120,completedAnswers:5,studentMode:1,early:false};
const ambiguous={...legacy,eventId:'legacy-early-may-be-unfinished',early:true};
async function db(path=''){
  const output=await fetch(emulatorBase+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(output.status,200);return output.json();
}
async function until(fn,label){
  for(let i=0;i<110;i++){if(await fn())return;await sleep(100)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'emulator');
  browser=await chromium.launch({executablePath:process.env.EGE15_TRUE_FALSE_EXP_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false,staleIdentity=false,legacyQueue=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},reducedMotion:'reduce'});
    c.setDefaultTimeout(11000);
    await c.addInitScript(({port,staleIdentity,legacyQueue,queueKey,legacy,pupils})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(staleIdentity&&!localStorage.getItem('fixture-identity-seeded')){
        localStorage.setItem('fixture-identity-seeded','true');
        localStorage.setItem('egeStudentCode','SYNTHETICA');
        localStorage.setItem('egeStudentId',pupils.SYNTHETICA.studentId);
        localStorage.setItem('egeStudentName',pupils.SYNTHETICA.name);
      }
      if(legacyQueue&&!localStorage.getItem('fixture-legacy-seeded')){
        localStorage.setItem('fixture-legacy-seeded','true');
        localStorage.setItem(queueKey,JSON.stringify([legacy,{...legacy,eventId:'legacy-early-may-be-unfinished',early:true}]));
      }
    },{port,staleIdentity,legacyQueue,queueKey,legacy,pupils});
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
        if(name==='shared/interactive/v1/firebase-transport.js')return js(dbTransport);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/student'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');assert(!u.searchParams.has('_'));
        assert.match(callback,/^egeV_\w+$/);auth.push(code);
        if(code==='SYNTHETICB')await secondGate;
        const cold=code==='SYNTHETICA'?'window.__fixtureColdVerification=true;':'';
        return js(cold+callback+'('+JSON.stringify(pupils[code]?{ok:true,data:{student:pupils[code]}}:{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/student'&&req.method()==='POST'){
        const result=req.postDataJSON();
        assert.equal(result.action,'submitTest');assert.equal(result.programId,'EGE_MATH');
        assert.equal(result.taskNumber,15);assert.equal(result.topicId,'task-15');
        assert.equal(result.testId,'EGE-15-TRUEFALSE-EXP-V2');
        assert(!Object.hasOwn(result,'_playerKey')&&!Object.hasOwn(result,'_final'));
        posts.push(result);
        return r.fulfill({json:{ok:true,eventId:mismatch&&result.studentId==='fixture-b'?'wrong-event':result.eventId},
          headers:{'Access-Control-Allow-Origin':'*'}});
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
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+encodeURI(file));
    return page;
  }
  const go=async(p,id)=>p.locator('#'+id).click();
  const text=(p,id)=>p.locator('#'+id).textContent();
  const game=()=>db(app+'/state/game');
  const pending=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),queueKey);
  async function role(p,choice){
    await go(p,'openJointMain');await go(p,choice==='teacher'?'asTeacher':'asStudent');
  }
  async function teacher(p){
    await role(p,'teacher');
    await p.locator('#teacherCode').fill('WRONG-FIXTURE');
    await go(p,'teacherGo');await p.getByText('Неверный код',{exact:true}).waitFor();
    assert.equal(await db(app),null);
    await p.locator('#teacherCode').fill(teacherCode);
    await go(p,'teacherGo');await go(p,'newBtn');await go(p,'twoBtn');
    await p.locator('#startScreen:not(.hidden)').waitFor();
    await until(async()=>(await db(app+'/meta'))?.schemaVersion===5,'exact historic schema');
  }
  async function student(p,code,{cache=false}={}){
    await role(p,'student');
    if(cache){await p.getByText('Сохранённый ученик: '+pupils[code].name,{exact:true}).waitFor();}
    else await p.locator('#joinCode').fill(code);
    await go(p,'joinBtn');
  }

  const disk=await visit({disk:true});
  await disk.locator('#authScreen:not(.hidden)').waitFor();
  assert.equal(modules.size,0,'portable opening screen needs no imports');
  stopDiskModule=true;await role(disk,'student');
  await disk.getByText('Для совместного урока нужен интернет.',{exact:true}).waitFor();
  stopDiskModule=false;await disk.context().close();
  assert.equal(await db(app),null);

  const host=await visit(),a=await visit(),b=await visit({staleIdentity:true});
  await student(a,'SYNTHETICA');
  await a.getByText(/Учитель ещё не открыл занятие/).waitFor();
  assert.equal(await db(app),null);assert.deepEqual(auth,[]);
  await teacher(host);
  await until(async()=>{
    const g=await game(),verified=(await text(a,'lessonConn')).includes('подтверждён');
    if(!verified)return false;
    assert.equal(g?.players?.p1?.verifiedStudentId,pupils.SYNTHETICA.studentId,'successful label requires a committed verified identity');
    assert.equal(g?.players?.p1?.name,pupils.SYNTHETICA.name);
    return true;
  },'first fictional pupil is verified after cold-cache retry');
  assert.equal(await a.evaluate(()=>window.__fixtureColdVerificationProbes),1,'cold cache was exercised exactly once');
  assert(await host.locator('#startBtn').isDisabled());
  await student(b,'SYNTHETICB');
  await until(()=>auth.includes('SYNTHETICB'),'second pupil asks for verification');
  const reserved=(await game()).players.p2;
  assert.equal(reserved.studentCode,'SYNTHETICB');
  assert(!reserved.verifiedStudentId&&reserved.name!=='Фикстура Альфа','different code does not inherit cached pupil');
  unblockSecond();
  await until(async()=>{
    const g=await game();return (await text(b,'lessonConn')).includes('подтверждён')&&g?.players?.p2?.name===pupils.SYNTHETICB.name;
  },'second fictional pupil is verified');
  await until(async()=>/Фикстура Альфа/.test(await text(host,'lobbyBox'))&&/Фикстура Бета/.test(await text(host,'lobbyBox')),'both in the roster');
  assert.deepEqual(auth.sort(),['SYNTHETICA','SYNTHETICB']);

  await go(host,'startBtn');
  await until(async()=>(await game())?.status==='playing','game starts');
  const start=(await game()),run=start.sessionId;
  assert.equal(start.deck.length,30);
  assert.equal(new Set(start.deck.map(d=>d.taskIndex)).size,30,'no repeated card for the pair');
  const allSkills=[...new Set(bank.map(q=>q.skill))].sort();
  for(const key of ['p1','p2']){
    const items=start.deck.filter(d=>d.owner===key);
    assert.deepEqual(items.map(d=>d.n),Array.from({length:15},(_,i)=>i+1));
    assert.deepEqual([...new Set(items.map(d=>bank[d.taskIndex].skill))].sort(),allSkills);
  }
  assert.equal(await a.locator('#caseMap .case-dot').count(),15);
  assert.equal(await a.locator('#caseMap .case-dot.current').count(),1);
  assert.equal(await b.locator('#gates .gate:enabled').count(),0,'observer cannot choose');
  await host.locator('[data-tool="pen"]').click();
  const bounds=await host.locator('#boardLayer').boundingBox();
  assert(bounds&&bounds.width>200&&bounds.height>120);
  await host.mouse.move(bounds.x+110,bounds.y+670);
  await host.mouse.down();await host.mouse.move(bounds.x+220,bounds.y+685,{steps:10});await host.mouse.up();
  await until(async()=>await a.locator('#boardSvg path').count()===1&&await b.locator('#boardSvg path').count()===1,'same stroke reached both pupils');
  await until(async()=>Object.values(await db(app+'/state/strokes')||{}).some(s=>s.done),'final stroke stored');
  await go(host,'boardClear');
  await until(async()=>await a.locator('#boardSvg path').count()===0&&await b.locator('#boardSvg path').count()===0,'clear drawing');
  assert.equal(await db(app+'/state/boardEpoch'),1);

  const byKey={p1:a,p2:b},choose=(p,v)=>p.locator('#gates .gate[data-value="'+v+'"]:enabled');
  for(let i=0;i<start.deck.length;i++){
    const item=start.deck[i],p=byKey[item.owner],q=bank[item.taskIndex];
    const active=choose(p,q.truth);
    await active.waitFor();
    await p.evaluate(({expression,claim})=>{
      const plain=s=>new DOMParser().parseFromString(s,'text/html').body.textContent;
      if(document.getElementById('expression').textContent!==plain(expression)||document.getElementById('claim').textContent!==plain(claim))
        throw Error('Displayed exponential assertion differs from the original question bank');
    },q);
    if(i===0){
      await choose(p,!q.truth).click();
      await p.getByText('Есть ошибка — проверь ещё раз',{exact:true}).waitFor();
      assert(await p.locator('#gates .gate[data-value="'+!q.truth+'"]').isDisabled());
      assert.equal(posts.length,0);
    }
    await active.click();
    await p.locator('#nextBtn:enabled').waitFor();
    await p.evaluate(({explain,rule})=>{
      const plain=s=>new DOMParser().parseFromString(s,'text/html').body.textContent;
      if(document.getElementById('feedbackText').textContent!==plain(explain)||document.getElementById('feedbackRule').textContent!==plain(rule))
        throw Error('Displayed explanation differs from the original question bank');
    },q);
    if(i===1){
      // A real reload during a scored game must not upload the in-progress attempt.
      await a.reload();await student(a,'SYNTHETICA',{cache:true});
      await until(async()=>/Фикстура Альфа/.test(await text(a,'lessonWho')),'cached pupil re-enters same game');
      assert.equal((await game()).sessionId,run);assert.deepEqual(posts,[]);
    }
    if(i===start.deck.length-1)await host.context().close();
    await go(p,'nextBtn');
    await until(async()=>{const g=await game();return i===start.deck.length-1?g.status==='finished':g.index===i+1},'move to next question '+i);
  }
  await until(()=>posts.length===2,'two independent finished results');
  const first=posts.find(p=>p.studentId==='fixture-a'),second=posts.find(p=>p.studentId==='fixture-b');
  assert(first&&second);
  assert.deepEqual([first.studentCode,first.score,first.maxScore,first.percent,first.completedAnswers],['SYNTHETICA',14,15,93,15]);
  assert.deepEqual([second.studentCode,second.score,second.maxScore,second.percent,second.completedAnswers],['SYNTHETICB',15,15,100,15]);
  assert.notEqual(first.eventId,second.eventId);
  await until(async()=>{const g=await game();return g.submissions?.p1?.status==='saved'&&g.submissions?.p2?.status==='queued'},'exact result acknowledged, mismatched receipt remains queued');
  const queue=await pending(b);
  assert.equal(queue.length,1);assert.equal(queue[0].eventId,second.eventId);
  mismatch=false;
  await b.reload();
  await until(()=>posts.length===3,'restart retries only the queued result');
  assert.deepEqual(posts[2],second);
  await until(async()=>!(await pending(b)).length&&(await game()).submissions?.p2?.status==='saved','correct receipt confirms the existing attempt');
  assert.equal(auth.length,2,'already verified pupil does not repeat lookup');
  const old=await visit({legacyQueue:true});
  await until(()=>posts.length===4,'preexisting unwrapped queue delivered');
  assert.deepEqual(posts[3],{...legacy,action:'submitTest',programId:'EGE_MATH'});
  await until(async()=>{const q=await pending(old);return q.length===1&&q[0].eventId===ambiguous.eventId},'the finished legacy record is removed and the ambiguous early record stays local');
  assert.equal(new Set(posts.map(p=>p.eventId)).size,3);
  for(const sibling of ['ege15-truefalse-all-prototypes-v2','ege15-truefalse-logarithmic-v2'])
    assert.equal(await db('sharedInteractives/'+sibling+'/currentSession'),null,'exponential drill does not touch either sibling room');
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  for(const name of ['interactive-lesson-runtime.js','drawing-transport.js','teacher-cursor.js','platform-data.js','identity-store.js','realtime-result-queue.js'])
    assert(modules.has('host:shared/interactive/v1/'+name));
  console.log('EGE 15 exponential true/false: 30 distinct cards across both pupils and 6 skills, distinct verified pupils, shared ink, no partial score, exact results and durable retry (synthetic only) PASS');
} finally {
  unblockSecond();
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
