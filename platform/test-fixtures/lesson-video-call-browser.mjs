import assert from 'node:assert/strict';
import https from 'node:https';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {studentVideoLessonId,videoAvailability} from '../lesson-video-call.mjs';

const here=createRequire(import.meta.url);
const {chromium}=here(process.env.TAS_TEST_PLAYWRIGHT_MODULE||'playwright');
const chromiumPath=process.env.TAS_TEST_CHROMIUM||undefined;
const lesson='532a23e2-68e9-4eb8-a0e3-44c19810f082';
const lessonOther='ab2b4d34-cf44-41d1-8839-23ba752cac4d';
const room='c96951cd-d1c3-448e-ba18-9ef08f92e173';
for(const role of ['teacher','student']){
  const stock=await readFile(new URL('../'+role+'.html',import.meta.url),'utf8');
  assert.match(stock,new RegExp('location[.]replace[(]\'https://[^/]+/board-pilot/cabinet/'+role+'[.]html'));
}
assert.equal(studentVideoLessonId('#lesson-call='+lesson),lesson);
for(const hash of ['', '#board='+lesson,'#lesson-call='+lesson+'&anything=1','#lesson-call=00000000-0000-0000-0000-000000000000'])
  assert.equal(studentVideoLessonId(hash),null);
assert.equal(videoAvailability({available:true,canStart:true},'teacher'),null);
assert.deepEqual(videoAvailability({available:true,canStart:true,session:{id:room,generation:1}},'student'),
  {canStart:false,session:{id:room,generation:1}});

const pageSource=marker=>`<!doctype html><html><head><meta charset="utf-8">${marker?'<meta name="tas-video-call-preview" content="1">':''}</head><body><h1>Занятие</h1><div id="board"><textarea>Неизменная доска</textarea></div><div id="slot" hidden></div><script type="module">
import {createLessonVideoMount} from './lesson-video-call.mjs';
window.initTestUi=(auth,mediaToken)=>{
delete window.initTestUi;
const role=location.pathname.endsWith('/student.html')?'student':'teacher';
let authReads=0, loads=0, connects=0, leaves=0, transitions=[],currentRoom,failNextDisconnect=false;
class FakeRoom {
  constructor(){currentRoom=this;this.state='new';this.listeners=new Map();this.localParticipant={
    setMicrophoneEnabled:async value=>transitions.push(['mic',value]),
    setCameraEnabled:async value=>transitions.push(['camera',value])
  };}
  on(type,fn){this.listeners.set(type,fn);}
  async connect(url,token){if(url!=='wss://synthetic.invalid/'||token!==mediaToken)throw Error();connects++;this.state='connected';}
  async disconnect(){if(failNextDisconnect){failNextDisconnect=false;throw Error();}leaves++;this.state='disconnected';this.listeners.get('dc')?.();}
}
const sdkLoader=async()=>{loads++;return {Room:FakeRoom,RoomEvent:{TrackSubscribed:'sub',TrackUnsubscribed:'unsub',Disconnected:'dc',Reconnecting:'reconnecting',Reconnected:'reconnected'}};};
const usePinnedSdk=new URL(location.href).searchParams.get('sdk')==='native';
const mount=createLessonVideoMount({role,getToken:()=>{authReads++;return auth;},sdkLoader:usePinnedSdk?undefined:sdkLoader});
window.testUi={
  sync:(lesson,key=1)=>mount.sync(document.getElementById('slot'),lesson,key), clear:()=>mount.clear(),
  failLeave:()=>{failNextDisconnect=true;}, network:event=>currentRoom.listeners.get(event)?.(),
  remount:(lesson)=>{const old=document.getElementById('slot');const fresh=old.cloneNode(false);old.replaceWith(fresh);mount.sync(fresh,lesson,1);},
  audit:()=>({authReads,loads,connects,leaves,transitions,local:localStorage.length,session:sessionStorage.length,
    hidden:document.getElementById('slot').hidden,board:document.querySelector('#board textarea').value,
    exposed:document.documentElement.outerHTML.includes(auth)||location.href.includes(auth)||
     document.documentElement.outerHTML.includes(mediaToken)||location.href.includes(mediaToken)})
};
};
</script></body></html>`;
const pilot='/video-pilot/cabinet/';
const pem=await mkdtemp(join(tmpdir(),'tas-video-ui-test-'));
let tls;
try {
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
    '-keyout',join(pem,'key.pem'),'-out',join(pem,'cert.pem')],{stdio:'ignore'});
  tls={key:await readFile(join(pem,'key.pem')),cert:await readFile(join(pem,'cert.pem'))};
} finally {await rm(pem,{recursive:true,force:true});}
const pending=[];
let mode='off', activeSession=false, joinFailure=false, api=[];
const server=https.createServer(tls,async(req,res)=>{
  const url=new URL(req.url,'https://127.0.0.1');
  const path=url.pathname;
  const cabinetAsset=path.startsWith(pilot)?path.slice(pilot.length):'';
  if(['teacher.html','student.html'].includes(cabinetAsset)&&!url.searchParams.has('actual'))
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(pageSource(url.searchParams.get('pilot')==='1'));
  if(/^[a-z0-9-]+\.(?:mjs|css|html)$/.test(cabinetAsset)){
    let data;
    try{data=await readFile(new URL('../'+cabinetAsset,import.meta.url));}
    catch{return res.writeHead(404).end();}
    const type=cabinetAsset.endsWith('.mjs')?'text/javascript':cabinetAsset.endsWith('.css')?'text/css':'text/html; charset=utf-8';
    return res.writeHead(200,{'Content-Type':type}).end(data);
  }
  if(!/^\/api\/v1\/(teacher|student)\/lessons\/[0-9a-f-]+\/video-call(\/join)?$/.test(path))
    return res.writeHead(404).end();
  const authorized=req.headers.authorization==='Bearer synthetic-cabinet-test-bearer';
  const role=path.split('/')[3];
  const record={path,method:req.method,authorized};api.push(record);
  const send=(status,response)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(response));
  if(!authorized)return send(401,{});
  if(req.method==='GET'){
    if(mode==='slow'){pending.push(()=>{if(!res.destroyed)send(200,{available:true,canStart:true,session:null});});return;}
    if(mode==='legacy')return send(404,{});
    if(mode==='failure')return send(503,{});
    if(mode==='off')return send(200,{available:false,canStart:false,session:null});
    return send(200,{available:true,canStart:role==='teacher',session:activeSession?{id:room,generation:1}:null});
  }
  if(req.method==='POST'&&path.endsWith('/join')){
    let body='';for await(const chunk of req)body+=chunk;
    record.data=JSON.parse(body);
    if(joinFailure)return send(503,{});
    return send(200,{url:'wss://synthetic.invalid/',token:'aaa.bbb.ccc',expiresAt:new Date(Date.now()+20000).toISOString()});
  }
  if(req.method==='POST'&&role==='teacher'){activeSession=true;return send(200,{id:room,generation:1});}
  return send(404,{});
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const origin='https://127.0.0.1:'+server.address().port;
let browser;
const errors=[];
const report=[];
const panel=page=>page.locator('.tas-lesson-video');
const audit=page=>page.evaluate(()=>window.testUi.audit());
const sync=(page,id,key=1)=>page.evaluate(([lesson,instance])=>window.testUi.sync(lesson,instance),[id,key]);
const noPanel=async page=>{
  assert.equal(await panel(page).count(),0);
  assert.equal((await audit(page)).hidden,true);
};
try{
  browser=await chromium.launch({executablePath:chromiumPath,args:['--no-sandbox','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const ctx=await browser.newContext({ignoreHTTPSErrors:true}),ctx2=await browser.newContext({ignoreHTTPSErrors:true});
  for(const c of [ctx,ctx2])await c.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  async function open(context,role,pilotEnabled=true,pinnedSdk=false) {
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+pilot+role+'.html'+(pilotEnabled?'?pilot=1'+(pinnedSdk?'&sdk=native':''):''));
    await page.waitForFunction(()=>typeof window.initTestUi==='function');
    await page.evaluate(([auth,media])=>window.initTestUi(auth,media),['synthetic-cabinet-test-bearer','aaa.bbb.ccc']);
    return page;
  }
  for(const [role,context] of [['teacher',ctx],['student',ctx2]]){
    const ordinary=await context.newPage();
    const videoRequests=[];
    ordinary.on('request',r=>{if(/lesson-video|video-call/.test(new URL(r.url()).pathname))videoRequests.push(true);});
    await ordinary.goto(origin+pilot+role+'.html?actual=1'+(role==='student'?'#lesson-call='+lesson:''));
    await ordinary.waitForLoadState('networkidle');
    assert.deepEqual(videoRequests,[]);
    assert.equal(await ordinary.locator('[data-lesson-video-call-slot],.tas-lesson-video').count(),0);
    await ordinary.close();
    const closedModule=await open(context,role,false);
    await sync(closedModule,lesson);
    await noPanel(closedModule);
    const off=await audit(closedModule);
    assert.equal(off.authReads,0);assert.equal(off.loads,0);assert.equal(api.length,0);
    assert.equal(off.board,'Неизменная доска');
    await closedModule.close();
  }
  report.push('actual teacher/pupil shells without server opt-in request no video assets or API even from an explicit pupil link; directly loaded module reads no auth');
  const teacher=await open(ctx,'teacher'),pupil=await open(ctx2,'student');
  await sync(teacher,null);
  assert.equal(api.length,0);
  assert.equal(await teacher.locator('#tas-lesson-video-css').count(),0);
  for(const [state,key] of [['off',1],['legacy',2],['failure',3]]){
    mode=state;const response=teacher.waitForResponse(r=>r.url().endsWith('/video-call'));
    await sync(teacher,lesson,key);await response;
    await noPanel(teacher);assert.equal((await audit(teacher)).loads,0);
    assert.equal(await teacher.locator('#tas-lesson-video-css').count(),0);
  }
  report.push('no explicit lesson / disabled / older 404 / unavailable 503 do not mount, load SDK, or touch board');

  mode='slow';const request=teacher.waitForRequest(r=>r.url().endsWith('/video-call'));
  await sync(teacher,lesson,4);await request;
  await teacher.evaluate(()=>window.testUi.clear());
  await new Promise(r=>setTimeout(r,30));pending.forEach(r=>r());await noPanel(teacher);
  report.push('stale lesson response cannot re-add panel after leaving');

  mode='on';await sync(pupil,lesson);await panel(pupil).waitFor();
  assert.match(await panel(pupil).getByRole('status').textContent(),/ещё не начал звонок/);
  assert.equal(await pupil.getByRole('button',{name:'Начать звонок',exact:true}).count(),0);
  await sync(teacher,lesson);await panel(teacher).waitFor();
  assert.equal((await audit(teacher)).loads,0);
  await teacher.getByRole('button',{name:'Начать звонок',exact:true}).click();
  await teacher.locator('[data-call-state=connected]').waitFor();
  assert.deepEqual((await audit(teacher)).transitions,[]);
  await teacher.getByRole('button',{name:'Микрофон',exact:true}).click();
  await teacher.waitForFunction(()=>window.testUi.audit().transitions.length===1);
  assert.deepEqual((await audit(teacher)).transitions,[['mic',true]]);
  await teacher.getByRole('button',{name:'Ссылка ученику',exact:true}).click();
  const share=await teacher.getByRole('textbox',{name:'Ссылка ученику на звонок'}).inputValue();
  assert.equal(new URL(share).hash,'#lesson-call='+lesson);
  assert.equal(new URL(share).pathname,pilot+'student.html');
  await teacher.evaluate(id=>window.testUi.remount(id),lesson);
  assert.equal((await audit(teacher)).connects,1);assert.equal((await audit(teacher)).leaves,0);
  await teacher.evaluate(()=>window.testUi.network('reconnecting'));
  await teacher.locator('[data-call-state=reconnecting]').waitFor();
  assert.equal(await teacher.getByRole('button',{name:'Микрофон',exact:true}).count(),0);
  await teacher.evaluate(()=>window.testUi.network('reconnected'));
  await teacher.locator('[data-call-state=connected]').waitFor();
  assert.equal(await teacher.getByRole('button',{name:'Микрофон',exact:true}).getAttribute('aria-pressed'),'true');
  report.push('teacher starts scoped room; no automatic devices; share is only lesson ID; re-render and SDK reconnect preserve active call');

  await pupil.getByRole('button',{name:'Проверить звонок',exact:true}).click();
  await pupil.getByRole('button',{name:'Подключиться',exact:true}).waitFor();
  assert.equal(await pupil.getByRole('button',{name:'Начать звонок',exact:true}).count(),0);
  assert.equal(await pupil.getByRole('button',{name:'Ссылка ученику',exact:true}).count(),0);
  await pupil.getByRole('button',{name:'Подключиться',exact:true}).click();
  await pupil.locator('[data-call-state=connected]').waitFor();
  await pupil.setViewportSize({width:390,height:760});
  assert.equal(await pupil.evaluate(()=>document.documentElement.scrollWidth),390);
  await pupil.evaluate(()=>window.testUi.failLeave());
  await pupil.getByRole('button',{name:'Выйти из звонка',exact:true}).click();
  await pupil.locator('[data-call-state=leaveFailed]').waitFor();
  assert.equal((await audit(pupil)).leaves,0);
  await pupil.getByRole('button',{name:'Повторить выход',exact:true}).click();
  await pupil.locator('[data-call-state=ready]').waitFor();
  assert.equal((await audit(pupil)).leaves,1);assert.equal((await audit(teacher)).leaves,0);
  for(const a of [teacher,pupil]){
    const evidence=await audit(a);
    assert.equal(evidence.board,'Неизменная доска');assert.equal(evidence.exposed,false);
    assert.equal(evidence.local,0);assert.equal(evidence.session,0);
  }
  assert.equal(api.filter(x=>x.method==='POST'&&!x.path.endsWith('/join')).length,1);
  assert.ok(api.filter(x=>x.path.endsWith('/join')).every(x=>x.authorized&&x.data.sessionId===room&&x.data.expectedGeneration===1));
  report.push('pupil joins but cannot start or invite; 390px controls fit, failed leave can retry, board remains, no auth/media secrets persisted');

  joinFailure=true;
  await pupil.getByRole('button',{name:'Подключиться',exact:true}).click();
  await pupil.waitForFunction(()=>window.testUi.audit().hidden);await noPanel(pupil);
  assert.equal((await audit(pupil)).connects,1);
  await sync(teacher,lessonOther,2);
  await teacher.waitForFunction(()=>window.testUi.audit().leaves===1);
  assert.equal((await audit(teacher)).board,'Неизменная доска');
  report.push('join 503 hides panel without starting new media; switching explicit lesson disconnects own call');

  const pinned=await open(ctx2,'student',true,true);
  const sdkPath=pilot+'lesson-video-livekit-2-18-6.mjs';
  const sdkRequests=[];
  pinned.on('request',r=>{if(new URL(r.url()).pathname===sdkPath)sdkRequests.push(r.url());});
  await sync(pinned,lesson);await panel(pinned).waitFor();
  assert.deepEqual(sdkRequests,[]);
  const sdkResponse=pinned.waitForResponse(r=>new URL(r.url()).pathname===sdkPath);
  await pinned.getByRole('button',{name:'Подключиться',exact:true}).click();
  assert.equal((await sdkResponse).status(),200);
  await pinned.waitForFunction(()=>typeof window.LivekitClient?.Room==='function');
  await pinned.waitForFunction(()=>window.testUi.audit().hidden); // test API returns 503, hence no provider connection
  assert.deepEqual(sdkRequests,[origin+sdkPath]);
  assert.deepEqual(errors,[]);
  report.push('pinned real LiveKit SDK loads same origin with browser-enforced SRI only after explicit join; no provider calls');
  console.log(JSON.stringify({status:'PASS',chromium:browser.version(),syntheticApiAndMedia:true,pinnedSdkLoading:true,scenarios:report},null,2));
}finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
