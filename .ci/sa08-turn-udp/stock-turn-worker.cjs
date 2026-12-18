'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const tls = require('node:tls');
const https = require('node:https');
const net = require('node:net');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { makeSelectedRelayGate } = require('./relay-stats.cjs');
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
async function progress(value) { phase = value; if(!process.argv[2]?.startsWith('worker-'))await fs.writeFile(phaseFile, value + '\n', {mode:0o600}); }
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
  server.listen(24444,'10.77.0.3');
  await once(server,'listening');
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>process.exit(0)));
}
function validateRoots(browserContext) {
  return browserContext.addInitScript(()=>{
    const peers=new Set(), Original=window.RTCPeerConnection;
    window.RTCPeerConnection=new Proxy(Original,{construct(ctor,args,newTarget){
      const pc=Reflect.construct(ctor,args,newTarget); peers.add(pc); return pc;
    }});
    Object.defineProperty(window,'__sa08PrivatePeers',{value:()=>Array.from(peers)});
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

function installTurnGate(context){
  return context.addInitScript({content:
    'Object.defineProperty(window,"__sa08RelayGate",{value:('+
      makeSelectedRelayGate.toString()+')({turnUrl:"turns:turn.tas.test:443?transport=tcp"})});'});
}
async function tick(page) {
  return page.evaluate(async () => {
    const gate=window.__sa08RelayGate;
    const visible=await window.__sa08ReadMediaCounters();
    const area=document.querySelector('.tas-lesson-video');
    const remote={
      audio:area?.querySelector('audio')?.srcObject?.getAudioTracks()[0],
      video:area?.querySelector('video')?.srcObject?.getVideoTracks()[0]
    };
    const pcs=window.__sa08PrivatePeers().filter(p=>p.connectionState==='connected');
    const lists={inboundAudio:[],inboundVideo:[],outboundAudio:[],outboundVideo:[]};
    for (const pc of pcs) {
      const report=await pc.getStats();
      const collect=async (entry,key,type,kind) => {
        const stats=await entry.getStats();
        const valid=[...stats.values()].filter(s=>{
          const mime=report.get(s.codecId)?.mimeType?.toLowerCase();
          return s.type===type&&s.kind===kind&&s.active!==false&&!mime?.endsWith('/rtx')&&
             (type==='inbound-rtp'?s.packetsReceived:s.packetsSent)>0&&report.has(s.id);
        }).sort((a,b)=>a.id.localeCompare(b.id));
        if(valid.length)lists[key].push({key,pc,report,streamId:valid[0].id,
          renderedFrames:key==='inboundVideo'?visible?.totals?.renderedFrames:0});
      };
      for(const kind of ['audio','video']){
        const cap=kind==='audio'?'Audio':'Video';
        if(visible&&remote[kind]?.readyState==='live'){
          for(const row of pc.getReceivers().filter(x=>x.track===remote[kind]))
            await collect(row,'inbound'+cap,'inbound-rtp',kind);
        }
        for(const row of pc.getSenders().filter(x=>x.track?.kind===kind&&x.track.readyState==='live'&&x.track.enabled))
          await collect(row,'outbound'+cap,'outbound-rtp',kind);
      }
    }
    for(const [key,yes] of Object.entries(lists))gate.observe(yes.length===1?yes[0]:{key});
    return gate.verdict();
  });
}
function frame(event, value) { process.stdout.write(JSON.stringify(value===undefined?{event}:{event,value})+'\n'); }
async function roleWorker(role) {
  assert.equal(process.env.SA08_PRIVATE_TURN_PROBE,'1');
  assert.match(process.env.SA08_BROWSER_NETNS,/^net:\[[0-9]+\]$/);
  assert.notEqual(process.env.SA08_BROWSER_NETNS,process.env.SA08_HOST_NETNS);
  assert.equal(await fs.readlink('/proc/self/ns/net'),process.env.SA08_BROWSER_NETNS);
  const credentials=await fs.lstat(seedFile);
  if(!credentials.isFile()||credentials.uid!==process.getuid()||(credentials.mode&0o777)!==0o600||credentials.size>4096)
    throw Error('SEED_NOT_PRIVATE');
  const fixture=JSON.parse(await fs.readFile(seedFile,'utf8'));
  for(const name of ['groupId','lessonId','workspaceId'])assert.match(fixture[name],idPattern);
  const {chromium}=require(path.join(work,'driver/node_modules/playwright'));
  browser=await chromium.launch({executablePath:process.env.SA08_CHROMIUM,args:[
    '--no-sandbox','--disable-background-networking','--no-proxy-server',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'
  ]});
  assert.equal(browser.version(),'141.0.7390.37');
  const context=await browser.newContext({permissions:['microphone','camera'],
    viewport:{width:1440,height:870},serviceWorkers:'block'});
  await installTurnGate(context);await validateRoots(context);
  const routes=[];let external=0,badPage=0;
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin===origin||u.origin===media)return r.continue();
    external++;return r.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);
  page.on('pageerror',()=>badPage++);
  page.on('websocket',ws=>{
    const u=new URL(ws.url());
    if(u.origin!=='wss://media.tas.test')external++;
  });
  page.on('response',r=>{
    const u=new URL(r.url());
    if(u.origin===origin&&r.request().method()==='POST'&&u.pathname.startsWith('/api/v1/')&&
       u.pathname.includes('video-call')) routes.push({join:u.pathname.endsWith('/join'),status:r.status()});
  });
  const share=origin+rootPath+'student.html#lesson-call='+fixture.lessonId;
  if(role==='teacher'){
    phase='TEACHER_LOGIN';
    assert.equal((await page.goto(origin+rootPath+'teacher.html')).status(),200);
    assert.equal(await page.locator('meta[name=tas-video-call-preview]').count(),1);
    await page.locator('#loginForm input[name=email]').fill(fixture.teacherEmail);
    await page.locator('#loginForm input[name=password]').fill(fixture.teacherPassword);
    const login=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/teacher-sessions'&&r.request().method()==='POST');
    await page.locator('#loginForm button[type=submit]').click();
    assert.equal((await login).status(),200);
    phase='TEACHER_START';
    await page.locator('[data-nav-primary][data-view=overview]').click();
    await page.locator('[data-open-class="'+fixture.groupId+'"]').click();
    await page.locator('[data-class-detail-tab=schedule]').first().click();
    await page.locator('[data-open-class-lesson="'+fixture.lessonId+'"]').click();
    await page.locator('[data-lesson-video-call-slot="'+fixture.lessonId+'"]').waitFor({state:'visible'});
    const sdk=page.waitForResponse(r=>new URL(r.url()).pathname===sdkPath);
    await button(page,'Начать звонок').click();
    assert.equal((await sdk).status(),200);await joinedDevices(page);
    await button(page,'Ссылка ученику').click();
    assert.equal(await page.getByRole('textbox',{name:'Ссылка ученику на звонок'}).inputValue(),share);
    assert.deepEqual(routes,[{join:false,status:200},{join:true,status:200}]);
  }else{
    phase='PUPIL_LOGIN';
    assert.equal((await page.goto(share)).status(),200);
    assert.equal(await page.locator('meta[name=tas-video-call-preview]').count(),1);
    await page.locator('#inviteLogin').fill(fixture.pupilLogin);
    await page.locator('#invitePassword').fill(fixture.pupilPassword);
    const login=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/student-sessions/login'&&r.request().method()==='POST');
    await page.locator('#inviteSubmit').click();
    assert.equal((await login).status(),200);
    phase='PUPIL_JOIN';
    await button(page,'Подключиться').click();await joinedDevices(page);
    assert.deepEqual(routes,[{join:true,status:200}]);
  }
  assert.equal(external+badPage,0);
  frame('JOINED');
  phase='RELAY_MEDIA';
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await (const name of lines) {
    if(name==='RESET') {
      if(await button(page,'Включить звук собеседника').isVisible())
        await button(page,'Включить звук собеседника').click();
      await tick(page);
      const ready=await page.evaluate(()=>window.__sa08RelayGate.resetWindow());
      assert.equal(external+badPage,0);frame('BASELINE',ready);continue;
    }
    if(name==='SAMPLE') {
      if(await button(page,'Включить звук собеседника').isVisible())
        await button(page,'Включить звук собеседника').click();
      const result=await tick(page);
      assert.equal(external+badPage,0);frame('SAMPLE',result);continue;
    }
    if(name==='STOP') {
      phase='CLEAN_LEAVE';
      await button(page,'Выйти из звонка').click();
      await waitState(page,'ready');
      await pane(page).locator('video,audio').first().waitFor({state:'detached',timeout:12000});
      assert.equal(external+badPage,0);lines.close();
      await context.close();await browser.close();browser=undefined;
      frame('CLEAN');return;
    }
    throw Error('CONTROL_INPUT');
  }
  throw Error('CONTROL_EOF');
}
(async()=>{
  try{
    assert.ok(work&&path.isAbsolute(work));
    const mode=process.argv[2];
    if(mode==='seed')await seed();
    else if(mode==='tls-reverse')await reverse();
    else if(mode==='worker-teacher'||mode==='worker-pupil')await roleWorker(mode.slice(7));
    else throw Error('CONTROL_MODE');
  }catch{
    // Do not publish raw process details, browser state, path, candidates or identities.
    console.error('SA08_TURN_WORKER_FAILED '+phase);process.exitCode=1;
  }finally{if(browser)await browser.close();}
})();

