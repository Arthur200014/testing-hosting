import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
import {getWorksheetQuestions} from '../EGA/17/picture-consequences.js';

const deps=process.argv[2], port=19027;
const origin='http://127.0.0.1:8727', root=origin+'/testing-hosting/', base='http://127.0.0.1:'+port;
const entry='EGA/17/picture.html', app='ege-task17-geometry-freehand-v2';
const url=root+entry, prefix='/sharedInteractives/'+app+'/currentSession';
const ns='demo-picture-'+randomUUID().slice(0,8), teacherCode='FIXTURE-'+randomUUID().slice(0,8);
const html=await readFile(entry,'utf8');
assert.equal((html.match(/interactive-lesson-runtime\.js/g)||[]).length,1);
assert.ok(!/gstatic\.com\/firebasejs|script\.google\.com\/macros\//.test(html));
const fixture=html.replace(/const JCONFIG=\{[^;]*\};/,'const JCONFIG='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';').replace(/\.value\.trim\(\)!=='[^']+'/,'.value.trim()!=='+JSON.stringify(teacherCode));
assert.ok(fixture.includes(teacherCode) && !fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(origin+'/validate'));
const blocked=[], errors=[], posts=[], validates=[], modules=new Map();
const profiles={PUPILA:'Первый профиль',PUPILB:'Второй профиль'};
let rejectWorksheet=true;
async function db(path=''){
  const r=await fetch(base+prefix+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2000)});
  assert.equal(r.status,200);
  return r.json();
}
async function until(check,label){
  for(let i=0;i<120;i++){
    if(await check())return;
    await sleep(100);
  }
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'RTDB fixture ready');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit(client,{legacyPending=false,tas=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1500,height:950},reducedMotion:'reduce'});
    c.setDefaultTimeout(12000);
    modules.set(client,new Set());
    await c.addInitScript(({port,legacyPending,app})=>{
      window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
      if(legacyPending)localStorage.setItem(app+':pendingTestResults',JSON.stringify([{
        action:'submitTest',eventId:'legacy-retry-1',testId:'EGE-17-CONSTRUCTION-CONSEQUENCES',
        studentId:'fixture-pending',roomCode:'currentSession'
      }]));
    },{port,legacyPending,app});
    await c.route('**/*',async r=>{
      const req=r.request(), u=new URL(req.url()), name=u.pathname.slice('/testing-hosting/'.length);
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.origin===base)return r.continue();
      if(u.origin===origin&&name===entry)return r.fulfill({contentType:'text/html',body:fixture});
      if(u.origin===origin&&(name==='EGA/17/picture-consequences.js'||/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name))){
        modules.get(client).add(name);
        return js(name.endsWith('/platform-api.js')?api:await readFile(name));
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href)){
        modules.get(client).add('firebase-sdk');
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      }
      if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.match(callback,/^[A-Za-z_]\w*$/);
        assert.equal(u.searchParams.get('action'),'validateStudent');
        assert.ok(Object.hasOwn(profiles,code));
        validates.push(code);
        return js(callback+'('+JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:profiles[code]}})+');');
      }
      if(u.origin===origin&&u.pathname==='/validate'&&req.method()==='POST'){
        const payload=req.postDataJSON();
        posts.push({client,payload});
        const isWorksheet=payload.testId?.includes('-WORKSHEET-');
        const receipt=isWorksheet&&rejectWorksheet?{ok:true,saved:true,eventId:'other-event'}
          :{ok:true,saved:false,keptBest:true,eventId:payload.eventId};
        return r.fulfill({json:receipt});
      }
      if(!['fonts.googleapis.com','fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net'].includes(u.hostname))
        blocked.push(u.origin===origin?u.pathname:u.hostname);
      return r.abort();
    });
    const p=await c.newPage();
    p.on('pageerror',e=>errors.push(client+': '+e.message));
    p.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))blocked.push('websocket')});
    await p.goto(url+(tas?'?tas=1':''));
    return p;
  }
  const lacksRoom=client=>![...modules.get(client)].some(x=>x==='firebase-sdk'||x.endsWith('/interactive-lesson-runtime.js'));
  const storage=(p,key)=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'null'),key);
  const draw=async(p,onMove=async()=>{})=>{
    await p.locator('[data-jtool="pen"]').click();
    const box=await p.locator('#joint-ink').boundingBox();
    assert.ok(box&&box.width>80&&box.height>80);
    const x=box.x+box.width*.33,y=box.y+box.height*.52;
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x+95,y+25,{steps:10});
    await onMove();
    await p.mouse.up();
    await p.locator('#joint-ink path').first().waitFor({state:'attached'});
  };
  const solo=await visit('solo');
  await solo.locator('#joint-tools.active').waitFor();
  await solo.locator('#next').click();
  await solo.locator('#worksheet-quiz-toggle:visible').waitFor();
  await draw(solo);
  assert.ok(lacksRoom('solo'),'solo initialized shared room');
  assert.equal(posts.length,0);
  await solo.reload();
  await solo.locator('#next').click();
  await solo.locator('#joint-ink path').first().waitFor({state:'attached'});
  await solo.context().close();

  const queued=await visit('queued',{legacyPending:true});
  await until(()=>posts.some(x=>x.client==='queued'&&x.payload.eventId==='legacy-retry-1'),'retry prior result without room');
  await until(async()=>(await storage(queued,app+':pendingTestResults'))?.length===0,'clear acknowledged old result');
  assert.equal((await storage(queued,app+':saved'))['legacy-retry-1'],true);
  assert.ok(lacksRoom('queued'),'result retry initialized Firebase');
  await queued.context().close();

  const tas=await visit('tas',{legacyPending:true,tas:true});
  await tas.locator('[data-tas-status]').waitFor();
  assert.ok(lacksRoom('tas'),'TAS loaded legacy room');
  assert.ok(![...modules.get('tas')].some(x=>x.endsWith('/platform-data.js')), 'TAS loaded legacy data');
  assert.ok(!posts.some(x=>x.client==='tas'),'TAS attempted legacy POST');
  await tas.context().close();

  const teacher=await visit('teacher');
  await teacher.locator('#shared-launch').click();
  await teacher.locator('#j-teacher').click();
  await teacher.locator('#j-code').fill('WRONG');
  await teacher.locator('#j-enter').click();
  await teacher.getByText('Неверный код.',{exact:true}).waitFor();
  assert.equal(await db(),null);
  await teacher.locator('#j-code').fill(teacherCode);
  await teacher.locator('#j-enter').click();
  await teacher.locator('#j-new').click();
  await teacher.locator('#j-two').click();
  await until(async()=>!!(await db('/state'))?.sessionId,'create paired fixed room');
  const sessionId=(await db('/state')).sessionId;
  assert.equal((await db('/meta')).appId,app);
  const a=await visit('A'), b=await visit('B');
  for(const [p,code] of [[a,'PUPILA'],[b,'PUPILB']]){
    await p.locator('#shared-launch').click();
    await p.locator('#j-student').click();
    await p.locator('#j-code').fill(code);
    await p.locator('#j-join').click();
    await p.locator('#j-change:visible').waitFor();
    await until(async()=>Object.values((await db('/state')).players||{}).some(p=>p.name===profiles[code]&&p.verified),'verify '+code);
  }
  assert.deepEqual(validates,['PUPILA','PUPILB']);
  await teacher.locator('#j-start:enabled').click();
  await until(async()=>(await db('/state')).status==='playing','start lesson');
  await teacher.locator('#next').click();
  await until(async()=>(await db('/state')).page===2,'teacher navigation');
  for(const p of [a,b])await p.locator('#worksheet-quiz-toggle:visible').waitFor();
  await draw(teacher,async()=>{
    for(const p of [a,b])await p.locator('#joint-ink path').first().waitFor({state:'attached'});
  });
  assert.equal((await db('/state')).sessionId,sessionId);
  assert.equal((await db('/state')).inkProtocol,'live-v2');
  await a.locator('#worksheet-quiz-toggle').click();
  assert.equal(await b.locator('.worksheet-quiz:visible').count(),0,'private quiz appeared for other student');
  const questions=getWorksheetQuestions(2,1);
  assert.ok(questions.length>0);
  for(const question of questions){
    await a.locator('[data-quiz-action="'+(question.answer?'yes':'no')+'"]:visible').click();
    await a.locator('.worksheet-quiz-feedback:visible').filter({hasText:'Ответ верный'}).waitFor();
    await a.locator('[data-quiz-action="next"]:visible').click();
  }
  await until(()=>posts.some(x=>x.client==='A'),'worksheet result post');
  const payload=posts.find(x=>x.client==='A').payload;
  assert.equal(payload.testId,'EGE-17-CONSTRUCTION-CONSEQUENCES-WORKSHEET-2');
  assert.equal(payload.studentId,'id-PUPILA');
  assert.equal(payload.studentMode,2);
  assert.equal(payload.scorePercent,100);
  assert.ok(payload.eventId.startsWith(sessionId+'-worksheet-2-1-p_'));
  await until(async()=>(await storage(a,app+':pendingTestResults'))?.some(x=>x.eventId===payload.eventId),'wrong receipt retains same flat event');
  rejectWorksheet=false;
  await a.evaluate(()=>window.dispatchEvent(new Event('online')));
  await until(async()=>(await storage(a,app+':saved'))?.[payload.eventId]===true&&!(await storage(a,app+':pendingTestResults'))?.length,'retry acknowledges');
  await a.evaluate(()=>window.dispatchEvent(new Event('online')));
  await sleep(220);
  assert.deepEqual(posts.filter(x=>x.client==='A').map(x=>x.payload.eventId),[payload.eventId,payload.eventId]);
  assert.ok(!posts.some(x=>['teacher','B','solo','tas'].includes(x.client)));
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS picture #17: solo ink and reload, TAS isolation, shared fixed room, paired presence, live remote ink, private worksheet result and original flat queue retry.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
}
