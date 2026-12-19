'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const tls = require('node:tls');
const https = require('node:https');
const net = require('node:net');
const { once } = require('node:events');
const origin = 'https://arthur200014-testing-hosting-stand-adfd.twc1.net';
const media = 'https://media.tas.test';
const work = process.env.WORK;
const phaseFile = path.join(work, 'phase');
const seedFile = path.join(work, 'synthetic-fixture.json');
const resultFile = path.join(work, 'combined-browser-evidence.private.json');
const gateFile = path.join(work,'pilot-secret');
const gateCookieName='__Host-tas-pilot';
let gateCookie;
const rootPath = '/video-pilot/cabinet/';
const sdkPath = rootPath + 'lesson-video-livekit-2-18-6.mjs';
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const reqTimeout = () => AbortSignal.timeout(6000);
let phase = 'FIXED_DRIVER_MODE';
let browser;
async function progress(value) { phase = value; await fs.writeFile(phaseFile, value + '\n', {mode:0o600}); }
async function admitApi(){
  const target=new URL('/pilot-access',origin);
  const ca=await fs.readFile(process.env.SSL_CERT_FILE);
  const secret=(await fs.readFile(gateFile,'utf8')).trim();
  assert.match(secret,/^[0-9a-f]{64}$/);
  const body=new URLSearchParams({access:secret}).toString();
  gateCookie=await new Promise((resolve,reject)=>{
    const req=https.request(target,{method:'POST',ca,signal:reqTimeout(),
      headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)}},res=>{
      res.resume();
      const names=res.headers['set-cookie']??[];
      const token=names.find(v=>v.startsWith(gateCookieName+'='))?.split(';')[0];
      if(res.statusCode!==302||!token){reject(Error('GATE_NOT_ADMITTED'));return;}
      resolve(token);
    });
    req.on('error',reject);req.end(body);
  });
}
async function post(url, payload, status, token) {
  assert.match(url, /^\/api\/v1\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/);
  const ca = await fs.readFile(process.env.SSL_CERT_FILE);
  const body = JSON.stringify(payload);
  return await new Promise((resolve,reject)=>{
    const target = new URL(origin + url);
    const req = https.request(target,{
      method:'POST',ca,servername:target.hostname,signal:reqTimeout(),
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),Cookie:gateCookie,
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
  await admitApi();
  const teacherEmail = 'sa08-pilot-' + randomBytes(16).toString('hex') + '@qa.invalid';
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
    Object.defineProperty(window,'__sa08ReadBoardAudio',{configurable:false,value:async()=>{
      const area=document.querySelector('dialog[open] .tas-board-work-area[data-workspace-view=board]');
      const audio=area?.querySelector('.tas-lesson-video audio');
      const video=area?.querySelector('.tas-lesson-video video');
      const track=audio?.srcObject?.getAudioTracks?.()[0];
      if(!(audio instanceof HTMLAudioElement)||audio.paused||audio.muted||audio.volume===0||
          track?.readyState!=='live'||video?.getClientRects().length!==0)return null;
      const counters={packets:0,samples:0,clock:audio.currentTime};
      for(const pc of peers){
        if(pc.connectionState==='closed')continue;
        for(const receiver of pc.getReceivers()){
          if(receiver.track!==track)continue;
          for(const row of (await receiver.getStats()).values()){
            if(row.type!=='inbound-rtp'||!(row.bytesReceived>0))continue;
            counters.packets=Math.max(counters.packets,row.packetsReceived||0);
            counters.samples=Math.max(counters.samples,row.totalSamplesReceived||0);
          }
        }
      }
      return counters;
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
async function observeBoardAudio(page){
  const until=Date.now()+15000;let first=null;
  for(;Date.now()<until;){
    if(await button(page,'Включить звук собеседника').isVisible())await button(page,'Включить звук собеседника').click();
    const snapshot=await page.evaluate(()=>window.__sa08ReadBoardAudio());
    if(snapshot){
      first??=snapshot;
      const audioPackets=snapshot.packets-first.packets,audioSamples=snapshot.samples-first.samples;
      const advancing=snapshot.clock>first.clock+.1;
      if(audioPackets>=5&&audioSamples>0&&advancing)return {audioPackets,audioSamples,audioClockAdvanced:true,videoHidden:true};
    }
    await delay(400);
  }
  throw Error('REAL_BOARD_AUDIO_COUNTERS_STALLED');
}
const boardPath='/board-pilot/board/';
const hubPath='/board-pilot/hubs/board';
const isDurable = ws => ws.targets.has('Join');
const snapshot=()=>window.__BOARD_EDITOR.getSceneElements().filter(e=>!e.isDeleted).map(
  e=>({id:e.id,type:e.type,points:e.points,strokeColor:e.strokeColor,strokeWidth:e.strokeWidth,opacity:e.opacity}));
async function openBoard(page){
  const mediaNodes=page.locator('.tas-lesson-video video,.tas-lesson-video audio');
  assert.equal(await mediaNodes.count(),2);
  await page.evaluate(()=>window.__sa08OriginalMedia=[...document.querySelectorAll('.tas-lesson-video video,.tas-lesson-video audio')]);
  await button(page,'Открыть доску').click();
  const modal=page.locator('dialog[open]');
  await modal.waitFor();
  const frame=page.frames().find(f=>f.url()===origin+boardPath)??await page.waitForEvent('framenavigated',{
    predicate:f=>f.url()===origin+boardPath, timeout:12000});
  assert.equal(await frame.locator('meta[name=tas-board-transport]').getAttribute('content'),'signalr');
  await frame.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено'&&
    window.__BOARD_EDITOR?.getSceneElements().length===0,null,{timeout:15000});
  assert.ok(await page.evaluate(()=>window.__sa08OriginalMedia.every(x=>x.isConnected&&
    x.closest('dialog[open] .tas-board-companion')!==null)));
  assert.equal(await mediaNodes.count(),2);
  return {page,modal,frame};
}
async function checkWorkspaceViews(board,expected,role,width,height){
  const {page,modal,frame}=board;
  await page.setViewportSize({width,height});
  const group=modal.locator('.tas-board-work-area');
  const room=modal.getByRole('button',{name:'Комната',exact:true});
  const drawing=modal.getByRole('button',{name:'Доска',exact:true});
  const iframe=modal.locator('iframe');
  assert.equal(await group.getAttribute('data-workspace-view'),'board');
  assert.equal(await drawing.getAttribute('aria-pressed'),'true');
  await modal.evaluate(dialog=>{const frame=dialog.querySelector('iframe');
    window.__sa08WorkspaceFrame=[frame,frame.contentWindow];
  });
  const canvas=await iframe.boundingBox();
  const footer=await modal.locator('.tas-board-workspace-footer').boundingBox();
  assert.ok(canvas&&footer&&canvas.height>height*.66&&canvas.width>=width-2);
  assert.ok(canvas.y+canvas.height<=footer.y+1,'controls must not overlay the canvas');
  assert.equal(await modal.locator('video:visible').count(),0);
  const aboard=await observeBoardAudio(page);
  const max=await modal.evaluate(d=>d.scrollWidth);
  assert.equal(max,width);
  const proof=path.join(work,'safe-room-views');
  await fs.mkdir(proof,{mode:0o700,recursive:true});
  // Crop only the isolated lesson dialog and hide its synthetic shared URL.
  const capture=name=>modal.screenshot({path:path.join(proof,role+'-'+name+'.png'),
    animations:'disabled',style:'.tas-lesson-video-dock input[type=url]{visibility:hidden!important}',timeout:8000});
  await capture('board');
  if(role==='teacher')await room.click(); else await room.press('Enter');
  assert.equal(await group.getAttribute('data-workspace-view'),'room');
  assert.equal(await room.getAttribute('aria-pressed'),'true');
  assert.equal(await iframe.isVisible(),false);
  assert.equal(await modal.evaluate(d=>d.scrollWidth),width);
  assert.equal(await button(page,'Микрофон').getAttribute('aria-pressed'),'true');
  assert.equal(await button(page,'Камера').getAttribute('aria-pressed'),'true');
  assert.equal(await button(page,'Завершить для всех').count(),role==='teacher'?1:0);
  const duringRoom=await observe(page);
  await capture('room');
  await drawing.press('Space');
  assert.equal(await group.getAttribute('data-workspace-view'),'board');
  assert.equal(await drawing.getAttribute('aria-pressed'),'true');
  assert.ok(await modal.evaluate(dialog=>{
    const f=dialog.querySelector('iframe');
    const original=window.__sa08WorkspaceFrame;
    const media=[...dialog.querySelectorAll('.tas-lesson-video video,.tas-lesson-video audio')];
    return original[0]===f&&original[1]===f.contentWindow&&media.length===2&&
      window.__sa08OriginalMedia.every((n,i)=>n===media[i]&&n.isConnected)&&!media.find(n=>n.tagName==='AUDIO').paused;
  }));
  assert.deepEqual(await frame.evaluate(snapshot),expected);
  await page.setViewportSize({width:1440,height:870});
  return {duringRoom,aboard};
}
async function boardStroke(writer,peer,sequence){
  const tool=sequence===2?'Синее перо':'Чёрное перо';
  await writer.frame.getByRole('button',{name:tool,exact:true}).click();
  await writer.frame.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  const box=await writer.modal.locator('iframe').boundingBox();
  assert.ok(box?.width>600&&box.height>430);
  const x=box.x+box.width*(.29+(.12*(sequence-1))), y=box.y+box.height*.52;
  await writer.page.mouse.move(x,y); await writer.page.mouse.down();
  try{
    await writer.page.mouse.move(x+110,y+44,{steps:10});
    await peer.frame.waitForFunction(()=>document.querySelector('[data-testid=board-preview-overlay] path')?.getAttribute('d')?.includes('L'),
      null,{timeout:7000});
    assert.equal((await peer.frame.evaluate(snapshot)).length,sequence-1,'Preview must appear before the new durable geometry exists');
  } finally {await writer.page.mouse.up();}
  for(const x of [writer,peer])await x.frame.waitForFunction(n=>
    document.querySelector('#status')?.textContent==='Сохранено'&&window.__BOARD_EDITOR?.getSceneElements().length===n&&
    !document.querySelector('[data-testid=board-preview-overlay] path'),sequence,{timeout:12000});
  const scenes=await Promise.all([writer,peer].map(x=>x.frame.evaluate(snapshot)));
  assert.deepEqual(...scenes);
  assert.ok(scenes[0].every(e=>e.type==='freedraw'&&e.points.length>4));
  return scenes[0];
}
const browserNetworkFailure = error => {
  const match=String(error?.message??'').match(/net::(ERR_[A-Z0-9_]+)/);
  const known=['ERR_CERT_AUTHORITY_INVALID','ERR_CERT_COMMON_NAME_INVALID','ERR_CERT_DATE_INVALID',
    'ERR_CERT_INVALID','ERR_NAME_NOT_RESOLVED','ERR_DNS_TIMED_OUT','ERR_CONNECTION_REFUSED',
    'ERR_CONNECTION_RESET','ERR_HTTP_RESPONSE_CODE_FAILURE','ERR_EMPTY_RESPONSE','ERR_SSL_PROTOCOL_ERROR'];
  return known.includes(match?.[1])?match[1]:'BROWSER_OTHER';
};
const statusLabel = status => [200,302,400,401,403,404,429,500,502,503,504].includes(status)?status:'OTHER';
async function browserHealth(page){
  await progress('BROWSER_TLS_HEALTH');
  let status;
  try {
    status=(await page.goto(origin+'/health/live')).status();
  } catch(error) {
    await progress('TLS_HEALTH_'+browserNetworkFailure(error));
    throw error;
  }
  if(status!==200){
    await progress('BROWSER_HEALTH_'+statusLabel(status));
    throw Error('BROWSER_HEALTH_STATUS');
  }
}

async function gateBrowser(page,role){
  await browserHealth(page);
  // An empty denial page need not be commit-able as a document. Native fetch
  // from the already trusted same-origin health page observes the HTTP status.
  await progress('GATE_UNADMITTED_'+role);
  const status=await page.evaluate(async path=>
    (await fetch(path,{credentials:'same-origin',cache:'no-store',redirect:'error'})).status,
    rootPath+'teacher.html');
  if(status!==403){
    await progress('GATE_UNADMITTED_'+role+'_'+statusLabel(status));
    throw Error('BROWSER_GATE_UNADMITTED_STATUS');
  }
  await progress('GATE_FORM_'+role);
  const gate=await page.goto(origin+'/pilot-access');
  if(gate.status()!==200){
    await progress('GATE_FORM_'+role+'_'+statusLabel(gate.status()));
    throw Error('BROWSER_GATE_FORM_STATUS');
  }
  const secret=(await fs.readFile(gateFile,'utf8')).trim();
  assert.match(secret,/^[0-9a-f]{64}$/);
  await page.locator('input[name=access]').fill(secret);
  const sent=page.waitForResponse(r=>r.url()===origin+'/pilot-access'&&r.request().method()==='POST');
  await progress('GATE_POST_'+role);
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  const response=await sent;
  const code=response.status();
  if(code!==302){
    // Only the enumerated statuses are exposed; never log wire headers or input.
    await progress('GATE_POST_'+role+'_'+statusLabel(code));
    throw Error('BROWSER_GATE_POST_NOT_ADMITTED');
  }
  await progress('GATE_POST_ORIGIN_'+role);
  assert.equal(await response.request().headerValue('origin'),origin);
  await progress('GATE_REDIRECT_'+role);
  await page.locator('a[href="'+rootPath+'teacher.html"]').waitFor();
}

async function runBrowser() {
  if(process.env.TAS_SA08_REAL_COMBINED!=='1')throw Error('REAL_COMBINED_OPT_IN_REQUIRED');
  const witness=require('./ordinary-close-observer.cjs');
  await progress('BROWSER_WORKER_INPUT');
  const {chromium} = require(path.join(work,'driver/node_modules/playwright'));
  const fixture = JSON.parse(await fs.readFile(seedFile,'utf8'));
  for(const name of ['groupId','lessonId','workspaceId'])assert.match(fixture[name],idPattern);
  await progress('CHROMIUM_LAUNCH');
  browser = await chromium.launch({executablePath:process.env.SA08_CHROMIUM,args:[
    '--no-sandbox','--disable-background-networking','--no-proxy-server',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--allow-loopback-in-peer-connection'
  ]});
  const routes=[], external=[], badPage=[];
  const contexts=[],boardSockets=new Map();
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
    const sockets=[];boardSockets.set(p,sockets);
    p.on('websocket',ws=>{
      const u=new URL(ws.url());
      if(u.protocol!=='wss:'||u.host!==new URL(origin).host||u.pathname!==hubPath)return;
      const targets=new Set();sockets.push({ws,targets});
      ws.on('framesent',({payload})=>{
        if(typeof payload!=='string')return;
        for(const raw of payload.split('\u001e').filter(Boolean))
          try{const x=JSON.parse(raw);if(x.type===1&&['Join','JoinPreview','SubmitLegacy'].includes(x.target))targets.add(x.target);}catch{}
      });
    });
    p.on('pageerror',()=>badPage.push(true));
    p.on('response',r=>{
      const u=new URL(r.url()), parent=r.request().method();
      if(u.origin===origin&&u.pathname.startsWith('/api/v1/')&&u.pathname.includes('video-call'))
        routes.push({role,method:parent,join:u.pathname.endsWith('/join'),status:r.status()});
    });
    return p;
  }
  await progress('BROWSER_CONTEXTS');
  const teacher=await page('teacher'), pupil=await page('student');
  await gateBrowser(teacher,'TEACHER');
  await gateBrowser(pupil,'PUPIL');
  await progress('TEACHER_LOGIN');
  const teacherPage = await teacher.goto(origin+rootPath+'teacher.html');
  assert.equal(teacherPage.status(),200);
  assert.equal(await teacher.locator('meta[name=tas-video-call-preview]').count(),1);
  assert.equal(await teacher.locator('meta[name=tas-video-private-access]').count(),1);
  assert.equal(await teacher.locator('meta[name=tas-board-hosted]').getAttribute('content'),origin);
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
  assert.equal(await pupil.locator('meta[name=tas-video-private-access]').count(),1);
  assert.equal(await pupil.locator('meta[name=tas-board-hosted]').getAttribute('content'),origin);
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
    await progress('ACTUAL_HOSTED_BOARD');
    const [teacherBoard,pupilBoard]=await Promise.all([openBoard(teacher),openBoard(pupil)]);
    const boardPair=[teacher,pupil].map(p=>{
      const hits=boardSockets.get(p).filter(isDurable);
      assert.equal(hits.length,1);assert.equal(hits[0].ws.isClosed(),false);return hits[0];
    });
    await progress('TEACHER_STROKE_WHILE_CONNECTED');
    const first=await boardStroke(teacherBoard,pupilBoard,1);
    await progress('DESKTOP_AND_MOBILE_WORKSPACE_SWITCH');
    const [teacherViews,pupilViews]=await Promise.all([
      checkWorkspaceViews(teacherBoard,first,'teacher',1440,870),
      checkWorkspaceViews(pupilBoard,first,'student',390,760),
    ]);
    assert.ok([teacher,pupil].every((p,index)=>{
      const hits=boardSockets.get(p).filter(isDurable);
      return hits.length===1&&hits[0]===boardPair[index]&&!hits[0].ws.isClosed();
    }));
    await progress('PUPIL_STROKE_WHILE_CONNECTED');
    const second=await boardStroke(pupilBoard,teacherBoard,2);
    assert.deepEqual(first,second.filter(x=>x.id===first[0].id));
    const [teacherDuring,pupilDuring]=await Promise.all([observeBoardAudio(teacher),observeBoardAudio(pupil)]);
    await progress('SHIPPED_BROWSER_READY');
    const action='Завершить для всех';
    const cabinetUrls=[teacher.url(),pupil.url()];
    assert.equal(await button(pupil,action).count(),0);
    assert.ok(await button(teacher,action).isVisible());
    await witness.armStockClosePair(teacher,pupil);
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
      await p.locator('.tas-lesson-video-dock[data-call-state=ended]').waitFor();
      await pane(p).locator('video,audio').first().waitFor({state:'detached',timeout:12000});
      assert.equal(await p.locator('.tas-lesson-video-dock .tas-lesson-video-end').count(),p===teacher?1:0);
      assert.equal(await button(p,action).isVisible(),false);
    }));
    await progress('BOARD_SURVIVES_CALL_CLOSE');
    const third=await boardStroke(teacherBoard,pupilBoard,3);
    assert.deepEqual(second,third.filter(x=>second.some(previous=>previous.id===x.id)));
    assert.ok([teacher,pupil].every((p,index)=>{
      const hits=boardSockets.get(p).filter(isDurable);
      return hits.length===1&&hits[0]===boardPair[index]&&!hits[0].ws.isClosed();
    }));
    assert.ok(await teacherBoard.modal.isVisible()&&await pupilBoard.modal.isVisible());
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
    await fs.writeFile(resultFile,JSON.stringify({
      schema:1,teacherInitial,pupilInitial,teacherInRoom:teacherViews.duringRoom,pupilInRoom:pupilViews.duringRoom,
      teacherBoardAudio:teacherViews.aboard,pupilBoardAudio:pupilViews.aboard,teacherDuring,pupilDuring,
      desktopAndMobileWorkspaceSwitch:true,sameMediaAndBoardFrameAfterSwitch:true,
      joins:2,teacherStarts:1,pupilStarts:0,teacherEndPosts:1,
      ...disconnects,remoteMediaDetached:2,bothShowEnded:true,cabinetsStayedOpen:true,
      visibleBeforePointerUp:3,postCallStroke:true,sameDurableBoardSockets:true
    }),{mode:0o600,flag:'wx'});
    return;
  }
  throw Error('REAL_COMBINED_REQUIRED');
}

(async()=>{
  try {
    assert.ok(work && path.isAbsolute(work));
    if(process.argv[2]==='seed') await seed();
    else if(process.argv[2]==='tls-reverse') await reverse();
    else if(process.argv[2]==='browser') await runBrowser();
    else throw Error('unsupported');
  }catch{
    // Do not render exceptions, test selectors, identifiers, credentials or raw logs in hosted CI.
    console.error('SA08_PRODUCT_BLOCKED ' + phase);
    process.exitCode=1;
  }finally{
    if(browser)await browser.close();
  }
})();
