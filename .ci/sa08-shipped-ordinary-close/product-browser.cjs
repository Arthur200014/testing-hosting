'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const tls = require('node:tls');
const https = require('node:https');
const net = require('node:net');
const { once } = require('node:events');
const origin = 'https://video-preview.tas.test';
const media = 'https://media.tas.test';
const work = process.env.WORK;
const phaseFile = path.join(work, 'phase');
const seedFile = path.join(work, 'synthetic-fixture.json');
const resultFile = path.join(work, 'product-browser-evidence.private.json');
const rootPath = '/video-pilot/cabinet/';
const sdkPath = rootPath + 'lesson-video-livekit-2-18-6.mjs';
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const reqTimeout = () => AbortSignal.timeout(6000);
let phase = 'FIXED_DRIVER_MODE';
let browser;
async function progress(value) { phase = value; await fs.writeFile(phaseFile, value + '\n', {mode:0o600}); }
async function post(url, payload, status, token) {
  assert.match(url, /^\/api\/v1\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/);
  const ca = await fs.readFile(process.env.SSL_CERT_FILE);
  const body = JSON.stringify(payload);
  return await new Promise((resolve,reject)=>{
    const target = new URL(origin + url);
    const req = https.request(target,{
      method:'POST',ca,servername:target.hostname,signal:reqTimeout(),
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),
        ...(token ? {Authorization:'Bearer '+token} : {})},
    }, response=>{
      if(response.statusCode!==status){response.resume();reject(Error('UNEXPECTED_PRODUCT_STATUS'));return;}
      const chunks=[]; let length=0;
      response.on('error',reject);
      response.on('aborted',()=>reject(Error('INCOMPLETE_PRODUCT_RESPONSE')));
      response.on('data',chunk=>{
        length+=chunk.length;
        if(length>32768)response.destroy(Error('PRODUCT_RESPONSE_TOO_LARGE'));
        else chunks.push(chunk);
      });
      response.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch(e){reject(e);}});
    });
    req.on('error',reject);
    req.end(body);
  });
}
function decode(token) {
  assert.equal(typeof token, 'string');
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}
async function seed() {
  await progress('SYNTHETIC_TEACHER');
  const teacherEmail = 'synthetic-night-' + randomBytes(8).toString('hex') + '@qa.invalid';
  const teacherPassword = 'Synthetic-' + randomBytes(24).toString('hex');
  await post('/api/v1/teacher-signups', {email:teacherEmail,password:teacherPassword}, 201);
  await progress('SYNTHETIC_TEACHER_LOGIN');
  const teacher = await post('/api/v1/teacher-sessions', {email:teacherEmail,password:teacherPassword,persistent:true}, 200);
  assert.match(teacher.workspaceId, idPattern);
  assert.equal(decode(teacher.accessToken).role, 'teacher');
  await progress('SYNTHETIC_GROUP');
  const group = await post('/api/v1/teacher/groups',
    {requestId:randomUUID(),title:'SA08 synthetic group',capacity:4,autoApproveInvites:true}, 201, teacher.accessToken);
  assert.match(group.id, idPattern);
  const invite = await post('/api/v1/teacher/groups/' + group.id + '/invitation',
    {expectedRevision:group.revision,quickLink:true}, 200, teacher.accessToken);
  await progress('SYNTHETIC_PUPIL');
  const pupilLogin = 'sa08-' + randomBytes(6).toString('hex');
  const pupilPassword = 'Synthetic-' + randomBytes(24).toString('hex');
  const signUp = await post('/api/v1/student-invitations/register',
    {code:invite.code,displayName:'SA08 synthetic pupil',login:pupilLogin,password:pupilPassword,persistent:true}, 200);
  assert.equal(signUp.status, 'approved');
  const pupil = await post('/api/v1/student-sessions/login', {login:pupilLogin,password:pupilPassword,persistent:true}, 200);
  const claims = decode(pupil.accessToken);
  assert.equal(claims.workspace_id,teacher.workspaceId);
  assert.match(claims.membership_id,idPattern);
  assert.match(claims.jti,idPattern);
  assert.match(claims.credential_stamp,/^[a-f0-9]{64}$/i);
  await progress('SYNTHETIC_LESSON');
  const lesson = await post('/api/v1/teacher/lessons',{
    requestId:randomUUID(),lessonAt:new Date(Date.now()+3600000).toISOString(), groupClassId:group.id,
    title:'SA08 synthetic lesson', participants:[{membershipId:claims.membership_id,durationMinutes:60,attendanceStatus:'Unknown'}]
  }, 201, teacher.accessToken);
  assert.match(lesson.lessonId,idPattern);
  assert.equal(lesson.participantCount,1);
  await fs.writeFile(seedFile, JSON.stringify({
    teacherEmail,teacherPassword,pupilLogin,pupilPassword,
    lessonId:lesson.lessonId,groupId:group.id,workspaceId:teacher.workspaceId
  }),{mode:0o600,flag:'wx'});
}
async function reverse() {
  const server = tls.createServer({
    key:await fs.readFile(path.join(work,'private-certs/media.key')),
    cert:await fs.readFile(path.join(work,'private-certs/media.crt')),
    ALPNProtocols:['http/1.1'],minVersion:'TLSv1.2'
  }, client=>{
    const upstream = net.createConnection({host:'127.0.0.1',port:27880});
    client.on('error',()=>upstream.destroy());upstream.on('error',()=>client.destroy());
    // This is a local TLS terminator, not an API stub. Do not inspect/print HTTP,
    // WebSocket URLs, headers, room names, or credentials.
    client.pipe(upstream).pipe(client);
  });
  server.listen(24444,'127.0.0.2');
  await once(server,'listening');
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>process.exit(0)));
}
function validateRoots(browserContext) {
  return browserContext.addInitScript(()=>{
    const peers=new Set(), Original=window.RTCPeerConnection;
    window.RTCPeerConnection=new Proxy(Original,{construct(ctor,args,newTarget){
      const pc=Reflect.construct(ctor,args,newTarget); peers.add(pc); return pc;
    }});
    const callbacks=new WeakMap();
    let serial=0;
    Object.defineProperty(window,'__sa08ReadMediaCounters', {configurable:false,value:async()=>{
      const video=document.querySelector('.tas-lesson-video video');
      const audio=document.querySelector('.tas-lesson-video audio');
      const videoTrack=video?.srcObject?.getVideoTracks?.()[0];
      const audioTrack=audio?.srcObject?.getAudioTracks?.()[0];
      if(!(video instanceof HTMLVideoElement)||!(audio instanceof HTMLAudioElement)||
         videoTrack?.readyState!=='live'||audioTrack?.readyState!=='live'||video.paused||audio.paused||
         audio.muted||audio.volume===0||video.readyState<2||!video.videoWidth||!video.getClientRects().length||
         video.closest('[hidden]')||getComputedStyle(video).visibility!=='visible')return null;
      let watched=callbacks.get(video);
      if(!watched||watched.videoTrack!==videoTrack||watched.audioTrack!==audioTrack){
        watched={videoTrack,audioTrack,serial:++serial,frames:0};
        callbacks.set(video,watched);
        const presented=()=>{
          if(callbacks.get(video)!==watched||!video.isConnected||
             video.srcObject?.getVideoTracks?.()[0]!==videoTrack)return;
          watched.frames++;
          video.requestVideoFrameCallback(presented);
        };
        video.requestVideoFrameCallback(presented);
      }
      const totals={audioPackets:0,audioSamples:0,videoPackets:0,framesDecoded:0,renderedFrames:watched.frames};
      for(const pc of peers){
        if(pc.connectionState==='closed')continue;
        for(const receiver of pc.getReceivers()){
          if(receiver.track!==audioTrack&&receiver.track!==videoTrack)continue;
          for(const metric of (await receiver.getStats()).values()){
            if(metric.type!=='inbound-rtp'||!(metric.bytesReceived>0))continue;
            if(receiver.track===audioTrack&&metric.totalSamplesReceived>0){
              totals.audioPackets=Math.max(totals.audioPackets,metric.packetsReceived||0);
              totals.audioSamples=Math.max(totals.audioSamples,metric.totalSamplesReceived);
            }
            if(receiver.track===videoTrack&&metric.framesDecoded>0){
              totals.videoPackets=Math.max(totals.videoPackets,metric.packetsReceived||0);
              totals.framesDecoded=Math.max(totals.framesDecoded,metric.framesDecoded);
            }
          }
        }
      }
      totals.renderedFrames=watched.frames;
      return {serial:watched.serial,totals};
    }});
  });
}
const button = (page,name) => page.getByRole('button',{name,exact:true});
const pane = page => page.locator('.tas-lesson-video');
async function waitState(page, state) {
  await pane(page).locator(`[data-call-state="${state}"]`).or(page.locator(`.tas-lesson-video[data-call-state="${state}"]`)).first().waitFor({timeout:15000});
}
async function joinedDevices(page) {
  await waitState(page,'connected');
  for(const name of ['Микрофон','Камера']){
    await button(page,name).click();
    await page.waitForFunction(n=>[...document.querySelectorAll('.tas-lesson-video button')]
      .some(b=>b.textContent===n&&b.getAttribute('aria-pressed')==='true'),name,{timeout:10000});
  }
}
async function observe(page) {
  await pane(page).locator('video').first().waitFor({state:'attached',timeout:18000});
  await pane(page).locator('audio').first().waitFor({state:'attached',timeout:18000});
  const until=Date.now()+15000;
  let earliest=null;
  for(;Date.now()<until;){
    if(await button(page,'Включить звук собеседника').isVisible())await button(page,'Включить звук собеседника').click();
    const n=await page.evaluate(()=>window.__sa08ReadMediaCounters());
    if(n!==null){
      if(earliest?.serial!==n.serial)earliest=n;
      const d=Object.fromEntries(Object.keys(n.totals).map(k=>[k,n.totals[k]-earliest.totals[k]]));
      if(d.audioPackets>=5&&d.audioSamples>=1&&d.videoPackets>=5&&d.framesDecoded>=4&&d.renderedFrames>=4)return d;
    }else earliest=null;
    await delay(400);
  }
  throw Error('REAL_MEDIA_COUNTERS_STALLED');
}
async function runBrowser(shipped=false) {
  if(shipped && process.env.TAS_SA08_SHIPPED_ORDINARY_CLOSE!=='1')throw Error('SHIPPED_CLOSE_OPT_IN_REQUIRED');
  const witness=shipped?require('./ordinary-close-observer.cjs'):null;
  await progress('CHROMIUM_TRUST');
  const {chromium} = require(path.join(work,'driver/node_modules/playwright'));
  const fixture = JSON.parse(await fs.readFile(seedFile,'utf8'));
  for(const name of ['groupId','lessonId','workspaceId'])assert.match(fixture[name],idPattern);
  browser = await chromium.launch({executablePath:process.env.SA08_CHROMIUM,args:[
    '--no-sandbox','--disable-background-networking','--no-proxy-server',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--allow-loopback-in-peer-connection'
  ]});
  const routes=[], external=[], badPage=[];
  const contexts=[];
  async function page(role) {
    const c=await browser.newContext({permissions:['microphone','camera'],viewport:{width:1440,height:870}});
    contexts.push(c);
    await validateRoots(c);
    if(witness)await witness.installStockCloseObservation(c);
    await c.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin===origin||u.origin===media)return r.continue();
      external.push(true); return r.abort();
    });
    const p=await c.newPage();p.setDefaultTimeout(12000);
    p.on('pageerror',()=>badPage.push(true));
    p.on('response',r=>{
      const u=new URL(r.url()), parent=r.request().method();
      if(u.origin===origin&&u.pathname.startsWith('/api/v1/')&&u.pathname.includes('video-call'))
        routes.push({role,method:parent,join:u.pathname.endsWith('/join'),status:r.status()});
    });
    return p;
  }
  const teacher=await page('teacher'), pupil=await page('student');
  await progress('TEACHER_LOGIN');
  const teacherPage = await teacher.goto(origin+rootPath+'teacher.html');
  assert.equal(teacherPage.status(),200);
  assert.equal(await teacher.locator('meta[name=tas-video-call-preview]').count(),1);
  await teacher.locator('#loginForm input[name=email]').fill(fixture.teacherEmail);
  await teacher.locator('#loginForm input[name=password]').fill(fixture.teacherPassword);
  const teacherLogin = teacher.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/teacher-sessions'&&r.request().method()==='POST');
  await teacher.locator('#loginForm button[type=submit]').click();
  assert.equal((await teacherLogin).status(),200);
  await progress('TEACHER_LESSON_SELECTION');
  await teacher.locator('[data-nav-primary][data-view=overview]').click();
  await teacher.locator(`[data-open-class="${fixture.groupId}"]`).click();
  await teacher.locator('[data-class-detail-tab=schedule]').first().click();
  await teacher.locator(`[data-open-class-lesson="${fixture.lessonId}"]`).click();
  await teacher.locator(`[data-lesson-video-call-slot="${fixture.lessonId}"]`).waitFor({state:'visible'});
  await progress('TEACHER_START_CONTROL');
  const startedSdk=teacher.waitForResponse(r=>new URL(r.url()).pathname===sdkPath);
  await button(teacher,'Начать звонок').click();
  assert.equal((await startedSdk).status(),200);
  await joinedDevices(teacher);
  await button(teacher,'Ссылка ученику').click();
  const share=await teacher.getByRole('textbox',{name:'Ссылка ученику на звонок'}).inputValue();
  assert.equal(share,origin+rootPath+'student.html#lesson-call='+fixture.lessonId);
  await progress('PUPIL_LOGIN');
  const pupilEntry = await pupil.goto(share);
  assert.equal(pupilEntry.status(),200);
  assert.equal(await pupil.locator('meta[name=tas-video-call-preview]').count(),1);
  await pupil.locator('#inviteLogin').fill(fixture.pupilLogin);
  await pupil.locator('#invitePassword').fill(fixture.pupilPassword);
  const pupilLogin = pupil.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/student-sessions/login'&&r.request().method()==='POST');
  await pupil.locator('#inviteSubmit').click();
  assert.equal((await pupilLogin).status(),200);
  await progress('PUPIL_JOIN_CONTROL');
  await button(pupil,'Подключиться').click();
  await joinedDevices(pupil);
  await progress('BOTH_ROLE_MEDIA');
  const [teacherInitial,pupilInitial]=await Promise.all([observe(teacher),observe(pupil)]);
  if(witness){
    await progress('SHIPPED_BROWSER_READY');
    const action='Завершить для всех';
    const cabinetUrls=[teacher.url(),pupil.url()];
    assert.equal(await button(pupil,action).count(),0);
    assert.ok(await button(teacher,action).isVisible());
    await witness.armStockClosePair(teacher,pupil);
    await witness.waitForTrustedCloseController(process.stdin,process.stdout);
    await progress('SHIPPED_END_POST');
    const expectedUrl=origin+'/api/v1/teacher/lessons/'+fixture.lessonId+'/video-call/end';
    const pending=teacher.waitForResponse(r=>r.url()===expectedUrl&&r.request().method()==='POST',{timeout:24000});
    await button(teacher,action).click();
    const response=await pending;
    assert.equal(response.status(),200);
    const request=response.request().postDataJSON();
    assert.deepEqual(Object.keys(request).sort(),['expectedGeneration','sessionId']);
    assert.match(request.sessionId,idPattern);
    assert.equal(request.expectedGeneration,1);
    assert.deepEqual(await response.json(),{state:'ended',session:{id:request.sessionId,generation:1}});
    await progress('SHIPPED_SDK_EVENTS');
    const disconnects=await witness.waitForShippedDisconnects(teacher,pupil);
    await Promise.all([teacher,pupil].map(async p=>{
      await waitState(p,'ended');
      await pane(p).locator('video,audio').first().waitFor({state:'detached',timeout:12000});
      assert.equal(await pane(p).locator('.tas-lesson-video-end').count(),p===teacher?1:0);
      assert.equal(await button(p,action).isVisible(),false);
    }));
    const writes=routes.filter(r=>r.method==='POST');
    assert.deepEqual(writes,[
      {role:'teacher',method:'POST',join:false,status:200},
      {role:'teacher',method:'POST',join:true,status:200},
      {role:'student',method:'POST',join:true,status:200},
      {role:'teacher',method:'POST',join:false,status:200}
    ]);
    assert.equal(badPage.length,0);
    assert.equal(external.length,0);
    assert.deepEqual([teacher.url(),pupil.url()],cabinetUrls);
    for(const context of contexts)await context.close();
    await browser.close(); browser=undefined;
    await fs.writeFile(path.join(work,'shipped-close-browser.private.json'),JSON.stringify({
      schema:1,teacherInitial,pupilInitial,joins:2,teacherStarts:1,pupilStarts:0,teacherEndPosts:1,
      ...disconnects,remoteMediaDetached:2,bothShowEnded:true,cabinetsStayedOpen:true
    }),{mode:0o600,flag:'wx'});
    return;
  }
  await progress('PUPIL_REJOIN');
  await button(pupil,'Выйти из звонка').click();
  await waitState(pupil,'ready');
  await pane(pupil).locator('video,audio').first().waitFor({state:'detached',timeout:12000});
  await pane(teacher).locator('video,audio').first().waitFor({state:'detached',timeout:12000});
  await waitState(teacher,'connected');
  await button(pupil,'Подключиться').click();
  await joinedDevices(pupil);
  const [teacherAgain,pupilAgain]=await Promise.all([observe(teacher),observe(pupil)]);
  await button(pupil,'Выйти из звонка').click();
  await waitState(pupil,'ready');
  await button(teacher,'Выйти из звонка').click();
  await waitState(teacher,'ready');
  assert.deepEqual(routes.filter(r=>r.method==='POST'&&!r.join),[{role:'teacher',method:'POST',join:false,status:200}]);
  assert.deepEqual(routes.filter(r=>r.method==='POST'&&r.join).map(x=>[x.role,x.status]),[['teacher',200],['student',200],['student',200]]);
  assert.equal(badPage.length,0);
  if(external.length)throw Error('UNEXPECTED_EXTERNAL_REQUEST');
  for(const context of contexts)await context.close();
  await browser.close(); browser=undefined;
  await fs.writeFile(resultFile,JSON.stringify({
    teacherInitial,pupilInitial,teacherAgain,pupilAgain,teacherStarts:1,pupilStarts:0,joins:3
  }),{mode:0o600,flag:'wx'});
}
(async()=>{
  try {
    assert.ok(work && path.isAbsolute(work));
    if(process.argv[2]==='seed') await seed();
    else if(process.argv[2]==='tls-reverse') await reverse();
    else if(process.argv[2]==='browser') await runBrowser();
    else if(process.argv[2]==='shipped-close-browser') await runBrowser(true);
    else throw Error('unsupported');
  }catch{
    // Do not render exceptions, test selectors, identifiers, credentials or raw logs in hosted CI.
    console.error('SA08_PRODUCT_BLOCKED ' + phase);
    process.exitCode=1;
  }finally{
    if(browser)await browser.close();
  }
})();
