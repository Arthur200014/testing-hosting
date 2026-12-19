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
const referencePath='/sa08-isolated-reference.html';
const refHtml='<!doctype html><meta charset="utf-8"><title>Isolated media reference</title>'+
  '<section class="tas-lesson-video" data-call-state="new"><button type="button" id="start-ref">Начать reference</button>'+
  '<div id="remote"></div><button hidden id="play-ref" type="button">Включить звук собеседника</button></section>';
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
  const lessonIds=[];
  for(let i=0;i<4;i++){
    const lesson = await post('/api/v1/teacher/lessons',{
    requestId:randomUUID(),lessonAt:new Date(Date.now()+3600000+i*7200000).toISOString(), groupClassId:group.id,
    title:'SA08 quality comparison fixture '+(i+1), participants:[{membershipId:claims.membership_id,durationMinutes:60,attendanceStatus:'Unknown'}]
  }, 201, teacher.accessToken);
  assert.match(lesson.lessonId,idPattern);
    assert.equal(lesson.participantCount,1);
    lessonIds.push(lesson.lessonId);
  }
  assert.equal(new Set(lessonIds).size,4);
  await fs.writeFile(seedFile, JSON.stringify({
    teacherEmail,teacherPassword,pupilLogin,pupilPassword,
    lessonId:lessonIds[0],lessonIds,groupId:group.id,workspaceId:teacher.workspaceId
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

    const mediaFields=['id','timestamp','rid','kind','mediaType','active','bytesSent','bytesReceived',
      'packetsSent','packetsReceived','packetsLost','retransmittedPacketsSent','frames','framesPerSecond',
      'framesEncoded','framesSent','framesReceived','framesDecoded','framesDropped','frameWidth','frameHeight',
      'width','height','qualityLimitationReason','freezeCount','totalFreezesDuration','totalSamplesReceived',
      'concealedSamples','jitter','roundTripTime','jitterBufferDelay','jitterBufferEmittedCount'];
    const copy=m=>m&&Object.fromEntries(mediaFields.filter(k=>typeof m[k]==='number'||typeof m[k]==='string'||typeof m[k]==='boolean').map(k=>[k,m[k]]));
    const metricKind=m=>m.kind??m.mediaType;
    Object.defineProperty(window,'__sa08QualitySnapshot',{configurable:false,value:async()=>{
      const video=document.querySelector('.tas-lesson-video video'),audio=document.querySelector('.tas-lesson-video audio');
      if(!audio)return null;
      const videoTrack=video?.srcObject?.getVideoTracks?.()[0],audioTrack=audio.srcObject?.getAudioTracks?.()[0];
      if(!audioTrack)return null;
      const outVideo=[],outAudio=[],inVideo=[],inAudio=[],sources=[],paths=[],publisherPairs=[];
      for(const pc of peers){
        if(pc.connectionState==='closed')continue;
        const report=await pc.getStats();
        for(const m of report.values()){
          const kind=metricKind(m);
          if(m.type==='outbound-rtp'&&(kind==='audio'||kind==='video')&&m.packetsSent>0){
            (kind==='video'?outVideo:outAudio).push(copy(m));
            const source=report.get(m.mediaSourceId);
            if(kind==='video'&&source&&!sources.some(x=>x.id===source.id))sources.push(copy(source));
            const localSender=pc.getSenders().some(x=>x.track?.kind===kind&&x.track.readyState==='live');
            const transport=report.get(m.transportId);
            const pair=report.get(transport?.selectedCandidatePairId);
            const local=report.get(pair?.localCandidateId),remote=report.get(pair?.remoteCandidateId);
            if(localSender&&local&&remote){
              const value={local:local.address??local.ip,port:local.port,
                remote:remote.address??remote.ip,remotePort:remote.port,protocol:remote.protocol??local.protocol,
                kind,localType:local.candidateType,remoteType:remote.candidateType,
                rttMs:Number.isFinite(pair.currentRoundTripTime)?Math.round(1000*pair.currentRoundTripTime):null};
              publisherPairs.push(value);
            }
          }
        }
        for(const receiver of pc.getReceivers()){
          if(receiver.track!==videoTrack&&receiver.track!==audioTrack)continue;
          for(const m of (await receiver.getStats()).values()){
            if(m.type!=='inbound-rtp'||(!(m.packetsReceived>0)&&!(m.packetsLost>0)))continue;
            (receiver.track===videoTrack?inVideo:inAudio).push(copy(m));
          }
        }
        for(const t of report.values()){
          if(t.type!=='transport'||!t.selectedCandidatePairId)continue;
          const pair=report.get(t.selectedCandidatePairId),remote=report.get(pair?.remoteCandidateId);
          if(remote&&pair)paths.push({protocol:remote.protocol,
            rttMs:Number.isFinite(pair.currentRoundTripTime)?Math.round(1000*pair.currentRoundTripTime):null});
        }
      }
      const playback=video?.getVideoPlaybackQuality();
      return {outVideo,outAudio,inVideo,inAudio,sources,paths,publisherPairs,
        rendered:callbacks.get(video)?.frames??null,playbackTotal:playback?.totalVideoFrames??null,
        playbackDropped:playback?.droppedVideoFrames??null,display:video?[video.videoWidth,video.videoHeight]:[],
        videoSerial:callbacks.get(video)?.serial??null,displayValid:!!video?.isConnected&&!video.paused};
    }});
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
async function joinedDevices(page,enableCamera=true) {
  await waitState(page,'connected');
  for(const name of enableCamera?['Микрофон','Камера']:['Микрофон']){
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


const finite = n => Number.isFinite(n) ? n : null;
const round = n => Number.isFinite(n) ? Math.round(n*10)/10 : null;
const qtile = (arr,p) => {
  const values=arr.filter(Number.isFinite).sort((a,b)=>a-b);
  return values.length?round(values[Math.floor((values.length-1)*p)]):null;
};
function delta(start,end,key){
  const before=Number(start?.[key]),after=Number(end?.[key]);
  return end?.[key]===undefined||start?.[key]===undefined||!Number.isFinite(before)||!Number.isFinite(after)?null:Math.max(0,after-before);
}
function series(records,name,field,mode='sum'){
  return records.slice(1).map((next,i)=>{
    const prev=records[i],s=(next.elapsed-prev.elapsed)/1000;
    const values=next[name].map(row=>delta(prev[name].find(r=>r.id===row.id),row,field)).filter(Number.isFinite);
    return !values.length||s<=0?null:(mode==='max'?Math.max(...values):values.reduce((a,b)=>a+b,0))/s;
  });
}
function totals(records,name,field){
  const values=records.slice(1).map((next,i)=>next[name].map(row=>delta(records[i][name].find(r=>r.id===row.id),row,field)).filter(Number.isFinite)).flat();
  return values.length?values.reduce((a,b)=>a+b,0):null;
}
function statsAt(records){
  const widthLabel=row=>row?.frameWidth&&row?.frameHeight ? [row.frameWidth,row.frameHeight].join('x') : null;
  const resolutions=[...new Set(records.map(x=>x.display.length===2&&x.display.every(y=>y>0)?x.display.join('x'):null).filter(Boolean))].sort();
  const encodeRids=[...new Set(records.flatMap(x=>x.outVideo.filter(r=>r.active!==false&&r.frameWidth>0).map(r=>r.rid??'single')))];
  const layers=Object.fromEntries(encodeRids.filter(x=>['q','h','f','single'].includes(x)).map(rid=>{
    const v=records.map(x=>({...x,outVideo:x.outVideo.filter(r=>(r.rid??'single')===rid)}));
    return [rid,{fpsP50:qtile(series(v,'outVideo','framesSent'),.5),kbpsP50:qtile(series(v,'outVideo','bytesSent').map(n=>n===null?null:8*n/1000),.5),
      sizes:[...new Set(v.flatMap(x=>x.outVideo.map(widthLabel)).filter(Boolean))].sort()}];
  }));
  const present=records.slice(1).map((x,i)=>{
    const p=records[i], s=(x.elapsed-p.elapsed)/1000;
    return s<=0||x.videoSerial!==p.videoSerial||x.rendered===null||p.rendered===null?null:Math.max(0,x.rendered-p.rendered)/s;
  });
  const comparable=records.map(x=>x.inVideo[0]).filter(Boolean);
  return {
    captureFpsP50:qtile(series(records,'sources','frames','max'),.5),
    captureSizes:[...new Set(records.flatMap(x=>x.sources.map(r=>r.width>0&&r.height>0?[r.width,r.height].join('x'):null)).filter(Boolean))].sort(),
    sendBestLayerFpsP50:qtile(series(records,'outVideo','framesSent','max'),.5),
    sendTotalKbpsP50:qtile(series(records,'outVideo','bytesSent').map(n=>n===null?null:8*n/1000),.5),layers,
    sendLimits:[...new Set(records.flatMap(x=>x.outVideo.map(r=>r.qualityLimitationReason)).filter(x=>['none','cpu','bandwidth','other'].includes(x)))].sort(),
    inboundFpsP50:qtile(series(records,'inVideo','framesDecoded','max'),.5),
    inboundKbpsP50:qtile(series(records,'inVideo','bytesReceived').map(n=>n===null?null:8*n/1000),.5),
    renderedFpsP50:qtile(present,.5),renderedFpsMin:qtile(present,0),
    renderedIntervals:present.filter(Number.isFinite).length,
    renderedUnder5Fps:present.filter(n=>Number.isFinite(n)&&n<5).length,
    decodedVideoDrops:totals(records,'inVideo','framesDropped'),videoFreezeCount:totals(records,'inVideo','freezeCount'),
    videoFreezeSeconds:round(totals(records,'inVideo','totalFreezesDuration')),
    videoPacketsReceived:totals(records,'inVideo','packetsReceived'),videoPacketsLost:totals(records,'inVideo','packetsLost'),
    audioPacketsSent:totals(records,'outAudio','packetsSent'),audioPacketsReceived:totals(records,'inAudio','packetsReceived'),
    audioPacketsLost:totals(records,'inAudio','packetsLost'),audioSamplesReceived:totals(records,'inAudio','totalSamplesReceived'),
    audioConcealedSamples:totals(records,'inAudio','concealedSamples'),
    audioJitterMsP50:qtile(records.flatMap(x=>x.inAudio.map(r=>finite(1000*r.jitter))),.5),
    selectedRouteRttMsP50:qtile(records.flatMap(x=>x.paths.map(r=>r.rttMs)),.5),
    resolutions,decodedResolutions:[...new Set(comparable.map(widthLabel).filter(Boolean))].sort()
  };
}
async function signalLink(action,index,port,remotePort){
  const request=path.join(work,'quality-request'),reply=path.join(work,action+'.'+index+'.quality-ack');
  const message=action==='shape'?[action,index,port,remotePort]:[action,index];
  await fs.writeFile(request+'.tmp',message.join(',')+'\n',{mode:0o600});
  await fs.rename(request+'.tmp',request);
  const end=Date.now()+7000;
  while(Date.now()<end){
    let raw;
    try{raw=await fs.readFile(reply,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
    if(raw!==undefined)return JSON.parse(raw);
    await delay(50);
  }
  throw Error('QUALITY_LINK_CONTROL_TIMEOUT');
}

const tuple=r=>[r.port,r.remotePort,r.protocol].join('|');
class QualityStepError extends Error {
  constructor(stage){super(stage);this.stage=stage;}
}
function publisherPath(sample,label,kind='video'){
  const media=sample.publisherPairs.filter(r=>r.kind===kind);
  if(media.length===0)throw new QualityStepError(label+'_NO_OUTBOUND_ROUTE');
  const target=media.filter(r=>r.protocol==='udp');
  if(target.length===0)throw new QualityStepError(label+'_NO_UDP_PROTOCOL');
  const candidates=target.filter(r=>[r.port,r.remotePort].every(v=>Number.isInteger(v)&&v>=1024&&v<=65535)&&r.port!==r.remotePort);
  if(candidates.length===0)throw new QualityStepError(label+'_NO_VISIBLE_SOURCE_PORT');
  const tuples=[...new Set(candidates.map(tuple))];
  if(tuples.length!==1)throw new QualityStepError(label+'_AMBIGUOUS_SOURCE_PORT');
  return candidates[0];
}
async function qualityWindow(pages,periods,expectedPupil=null,pupilKind='video'){
  const originTime=performance.now(), collected=[[],[]];
  for(let i=0;i<=periods;i++){
    const t=originTime+1000*i;
    if(t>performance.now())await delay(t-performance.now());
    let rows;
    try{
      rows=await Promise.all(pages.map(async p=>{
        await p.evaluate(()=>window.__sa08ReadMediaCounters());
        return await p.evaluate(()=>window.__sa08QualitySnapshot());
      }));
    }catch{throw new QualityStepError('QUALITY_BROWSER_STATS_EXCEPTION');}
    const elapsed=performance.now()-originTime;
    if(!rows.every(Boolean))throw new QualityStepError('QUALITY_TRACKS_ABSENT_AT_SAMPLE');
    if(expectedPupil!==null){
      const pupil=publisherPath(rows[1],'QUALITY_PUPIL',pupilKind),teacher=publisherPath(rows[0],'QUALITY_TEACHER');
      if(pupil.port===teacher.port)throw new QualityStepError('QUALITY_DUPLICATE_SOURCE_PORT');
      if(expectedPupil!==null&&tuple(pupil)!==tuple(expectedPupil))throw new QualityStepError('QUALITY_PUPIL_ROUTE_CHANGED');
    }
    rows.forEach((v,j)=>collected[j].push({elapsed,...v}));
  }
  return {teacher:statsAt(collected[0]),pupil:statsAt(collected[1]),last:[collected[0].at(-1),collected[1].at(-1)],
    elapsedMs:Math.round(collected[0].at(-1).elapsed-collected[0][0].elapsed)};
}



async function receiverLayout(page){
  const box=await pane(page).locator('video').first().boundingBox();
  if(!box||box.width<60||box.height<60||box.width>1440||box.height>870)
    throw new QualityStepError('REFERENCE_DISPLAY_SIZE_INVALID');
  return {width:Math.round(box.width),height:Math.round(box.height)};
}
async function connectReference(page,wire,box){
  const url=new URL(wire?.url);
  if(url.origin!==media.replace('https:','wss:')||url.username||url.password||url.search||url.hash||
     typeof wire?.token!=='string'||wire.token.length>4096||!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(wire.token)||
     !(Date.parse(wire.expiresAt)>Date.now()))throw new QualityStepError('REFERENCE_BAD_FIXTURE_CREDENTIAL');
  if((await page.goto(origin+referencePath)).status()!==200)throw new QualityStepError('REFERENCE_PAGE_NOT_READY');
  const sdkResponse=page.waitForResponse(r=>new URL(r.url()).pathname===sdkPath);
  // No TAS cabinet code. Use the same shipped, SRI-checked SDK and equivalent
  // room, track attachment, playback and publication options as lesson-video-call.
  await page.evaluate(async ({access,box,sdkPath})=>{
    const sdk=await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=sdkPath;script.integrity='sha256-hKAFsu1a7WypbKez6fdqwagft6Bqs0cY4dhMdx6rEZs=';
      script.crossOrigin='anonymous';script.referrerPolicy='no-referrer';
      script.onload=()=>{script.remove();resolve(window.LivekitClient);};
      script.onerror=()=>{script.remove();reject(new Error());};
      document.head.append(script);
    });
    const pane=document.querySelector('.tas-lesson-video'),remote=document.querySelector('#remote');
    const play=document.querySelector('#play-ref');
    const room=new sdk.Room({adaptiveStream:false,dynacast:false});
    const nodes=new Map();
    room.on(sdk.RoomEvent.TrackSubscribed,(track,pub)=>{
      if(!['audio','video'].includes(track.kind))return;
      const previous=nodes.get(pub.trackSid);
      if(previous){previous.track.detach(previous.node);previous.node.remove();}
      const node=track.attach();node.autoplay=true;node.playsInline=true;
      if(track.kind==='video')Object.assign(node.style,{width:box.width+'px',height:box.height+'px',
        objectFit:'contain',background:'#252139',borderRadius:'12px'});
      nodes.set(pub.trackSid,{track,node});
      remote.append(node);
      node.play().catch(()=>{if(track.kind==='audio')play.hidden=false;});
    });
    room.on(sdk.RoomEvent.TrackUnsubscribed,(track,pub)=>{
      const item=nodes.get(pub.trackSid);
      if(item){track.detach(item.node);item.node.remove();nodes.delete(pub.trackSid);}
      if(!remote.querySelector('audio'))play.hidden=true;
    });
    room.on(sdk.RoomEvent.Disconnected,reason=>{
      pane.dataset.callState=reason===sdk.DisconnectReason.ROOM_DELETED?'ended':'disconnected';
    });
    play.addEventListener('click',()=>Promise.all([...remote.querySelectorAll('audio')].map(x=>x.play()))
      .then(()=>{play.hidden=true;},()=>{}));
    let granted=access;
    document.querySelector('#start-ref').addEventListener('click',async ()=>{
      const oneTime=granted;granted=null;
      try{
        await room.connect(oneTime.url,oneTime.token,{autoSubscribe:true});
        await room.localParticipant.setMicrophoneEnabled(true);
        await room.localParticipant.setCameraEnabled(true);
        if(room.state!=='connected')throw new Error();
        pane.dataset.callState='connected';
      }catch{pane.dataset.callState='referenceFailed';}
    },{once:true});
  },{access:{url:wire.url,token:wire.token},box,sdkPath});
  if((await sdkResponse).status()!==200)throw new QualityStepError('REFERENCE_PINNED_SDK_NOT_SERVED');
  await button(page,'Начать reference').click();
  await waitState(page,'connected');
}
async function setupReference(teacher,pupil,fixture,layout){
  await progress('REFERENCE_SESSIONS');
  const authT=await post('/api/v1/teacher-sessions',{email:fixture.teacherEmail,password:fixture.teacherPassword,persistent:true},200);
  const authP=await post('/api/v1/student-sessions/login',{login:fixture.pupilLogin,password:fixture.pupilPassword,persistent:true},200);
  assert.equal(authT.workspaceId,fixture.workspaceId);
  assert.equal(decode(authP.accessToken).workspace_id,fixture.workspaceId);
  const pathT='/api/v1/teacher/lessons/'+fixture.lessonId+'/video-call';
  const pathP='/api/v1/student/lessons/'+fixture.lessonId+'/video-call';
  await progress('REFERENCE_START_AND_JOIN');
  const created=await post(pathT,{},200,authT.accessToken);
  assert.match(created.id,idPattern);
  assert.equal(created.generation,1);
  const session={sessionId:created.id,expectedGeneration:created.generation};
  const credentialsT=await post(pathT+'/join',session,200,authT.accessToken);
  await connectReference(teacher,credentialsT,layout.teacher);
  // The teacher publishes audio and camera before the pupil, as in stock TAS.
  const credentialsP=await post(pathP+'/join',session,200,authP.accessToken);
  await connectReference(pupil,credentialsP,layout.pupil);
  return async()=>{
    const result=await post(pathT+'/end',session,200,authT.accessToken);
    assert.equal(result.state,'ended');
  };
}

async function measureTrial(browser,fixture,profile,index,pairedLayout){
  const external=[], contexts=[];
  async function page(role) {
    const c=await browser.newContext({permissions:['microphone','camera'],viewport:{width:1440,height:870}});
    contexts.push(c);
    await validateRoots(c);
    await c.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(profile==='reference'&&u.href===origin+referencePath&&r.request().method()==='GET')
        return r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:refHtml,
          headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
      if(u.origin===origin||u.origin===media)return r.continue();
      external.push(true); return r.abort();
    });
    const p=await c.newPage();p.setDefaultTimeout(12000);
    return p;
  }
  await progress('BROWSER_CONTEXTS');
  const teacher=await page('teacher'), pupil=await page('student');
  await gateBrowser(teacher,'TEACHER');
  await gateBrowser(pupil,'PUPIL');
  let endReference;
  if(profile==='reference'){
    if(!pairedLayout)throw new QualityStepError('REFERENCE_STOCK_LAYOUT_ABSENT');
    endReference=await setupReference(teacher,pupil,fixture,pairedLayout);
  }else{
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
  }
  await progress('REFERENCE_BOTH_ROLE_MEDIA_'+index);
  await Promise.all([observe(teacher),observe(pupil)]);
  const layout={teacher:await receiverLayout(teacher),pupil:await receiverLayout(pupil)};
  if(profile==='reference'&&JSON.stringify(layout)!==JSON.stringify(pairedLayout))
    throw new QualityStepError('REFERENCE_LAYOUT_MISMATCH');

  const pages=[teacher,pupil];
  await progress('REFERENCE_BASELINE_'+index);
  const baseline=await qualityWindow(pages,8);
  if(![baseline.teacher,baseline.pupil].every(x=>x.renderedFpsP50>=8&&x.inboundFpsP50>=8&&x.audioPacketsReceived>0))
    throw new QualityStepError('REFERENCE_BASELINE_BELOW_PRECONDITION');

  await progress('AB_QUALITY_APPLY_UPLINK_'+index);
  const pupilPath=publisherPath(baseline.last[1],'QUALITY_PUPIL');
  const teacherPath=publisherPath(baseline.last[0],'QUALITY_TEACHER');
  if(pupilPath.port===teacherPath.port)throw new QualityStepError('QUALITY_DUPLICATE_SOURCE_PORT');
  const applied=await signalLink('shape',index,pupilPath.port,pupilPath.remotePort);
  if(applied.applied!==true)throw new QualityStepError(applied.stage==='LIVEKIT_SOCKET_UNVERIFIED'?'QUALITY_LIVEKIT_SOCKET_UNVERIFIED':'QUALITY_LINK_INSTALL_FAILED');

  await delay(8000);
  await progress('AB_QUALITY_SHAPED_'+index);
  const shaped=await qualityWindow(pages,12,pupilPath);
  const shapedPathSame=tuple(publisherPath(shaped.last[1],'QUALITY_PUPIL'))===tuple(pupilPath);

  await progress('AB_QUALITY_CLEAR_UPLINK_'+index);
  const shaping=await signalLink('clear',index);
  assert.ok(shaping.packets>0&&shaping.bytes>0&&shaping.drops>0);
  await delay(8000);
  await progress('AB_QUALITY_RECOVERY_'+index);
  const recovery=await qualityWindow(pages,10);

  await progress('AB_QUALITY_END_'+index);
  if(endReference)await endReference();
  else{
    const pending=teacher.waitForResponse(r=>r.url()===origin+'/api/v1/teacher/lessons/'+fixture.lessonId+'/video-call/end'&&r.request().method()==='POST',{timeout:24000});
    await button(teacher,'Завершить для всех').click();
    assert.equal((await pending).status(),200);
  }
  await Promise.all(pages.map(p=>waitState(p,'ended')));
  assert.equal(external.length,0);
  const windowView=({teacher,pupil,elapsedMs})=>({teacher,pupil,elapsedMs});
  for(const context of contexts)await context.close();
  return {profile,layout,baseline:windowView(baseline),shaped:windowView(shaped),recovery:windowView(recovery),shaping,shapedPathSame,endedBoth:true};
}

async function runBrowser() {
  if(process.env.TAS_SA08_REAL_COMBINED!=='1')throw Error('REAL_COMBINED_OPT_IN_REQUIRED');
  await progress('AB_BROWSER_WORKER_INPUT');
  const {chromium}=require(path.join(work,'driver/node_modules/playwright'));
  const fixture=JSON.parse(await fs.readFile(seedFile,'utf8'));
  for(const name of ['groupId','workspaceId'])assert.match(fixture[name],idPattern);
  assert.equal(fixture.lessonIds.length,4);
  for(const id of fixture.lessonIds)assert.match(id,idPattern);
  assert.equal(new Set(fixture.lessonIds).size,4);
  await admitApi();
  browser=await chromium.launch({executablePath:process.env.SA08_CHROMIUM,args:[
    '--no-sandbox','--disable-background-networking','--no-proxy-server',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--allow-loopback-in-peer-connection'
  ]});
  const trials=[], order=['stock','reference','reference','stock'];
  for(const [i,profile] of order.entries()){
    const measurement=await measureTrial(browser,{...fixture,lessonId:fixture.lessonIds[i]},profile,i+1,trials[0]?.layout);
    trials.push(measurement);
    await fs.writeFile(path.join(work,'quality-ab-partial.json'),JSON.stringify(trials),{mode:0o600});
  }
  // Same fake camera, capture presets, browser and SFU. Confirm base capture
  // sizes and stock receiver layout did not change across the four rooms.
  for(const role of ['teacher','pupil']){
    const capture=trials[0].baseline[role].captureSizes.join();
    if(!capture||!trials.every(x=>x.baseline[role].captureSizes.join()===capture&&
       JSON.stringify(x.layout[role])===JSON.stringify(trials[0].layout[role])))
      throw new QualityStepError('REFERENCE_BASELINE_NOT_COMPARABLE');
  }
  await browser.close(); browser=undefined;
  await fs.writeFile(resultFile,JSON.stringify({
    schema:4, simulator:'private-loopback-netem-pupil-send-only',rateKbit:112,delayMs:35,jitterMs:8,limitPackets:16,
    sdk:'same-shipped-livekit-js-2.18.6',server:'same-isolated-livekit',optionsIdentical:true,
    boardOpen:false, trials, testDevices:'synthetic-chromium-fake-camera-audio'
  }),{mode:0o600,flag:'wx'});

}

(async()=>{
  try {
    assert.ok(work && path.isAbsolute(work));
    if(process.argv[2]==='seed') await seed();
    else if(process.argv[2]==='tls-reverse') await reverse();
    else if(process.argv[2]==='browser') await runBrowser();
    else throw Error('unsupported');
  }catch(error){
    if(error instanceof QualityStepError)await progress(error.stage);
    // Do not render exceptions, test selectors, identifiers, credentials or raw logs in hosted CI.
    console.error('SA08_PRODUCT_BLOCKED ' + phase);
    process.exitCode=1;
  }finally{
    if(browser)await browser.close();
  }
})();
