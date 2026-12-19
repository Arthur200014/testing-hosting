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
    let layerRefs=null;
    Object.defineProperty(window,'__sa08LayerTrialState',{configurable:false,value:()=>{
      const refs=window.__sa08DisposablePupilTracks?.();
      if(!refs||refs.room.state!=='connected'||!refs.camera?.track||!refs.microphone?.track)return null;
      const video=refs.camera.track, audio=refs.microphone.track;
      const senders=[...peers].filter(pc=>pc.connectionState!=='closed').flatMap(pc=>pc.getSenders());
      const vs=senders.filter(s=>s.track===video.mediaStreamTrack);
      const as=senders.filter(s=>s.track===audio.mediaStreamTrack);
      if(vs.length!==1||as.length!==1)return null;
      if(!layerRefs)layerRefs={room:refs.room,camera:refs.camera,microphone:refs.microphone,video,audio,vs:vs[0],as:as[0]};
      const sameVideo=refs.room===layerRefs.room&&refs.camera===layerRefs.camera&&video===layerRefs.video&&vs[0]===layerRefs.vs;
      const sameAudio=refs.microphone===layerRefs.microphone&&audio===layerRefs.audio&&as[0]===layerRefs.as;
      const encodings=vs[0].getParameters().encodings.map(e=>({rid:e.rid,active:e.active!==false}))
        .filter(e=>['q','h','f'].includes(e.rid));
      return {sameVideo,sameAudio,micOn:!refs.microphone.isMuted&&audio.mediaStreamTrack.enabled,
        cameraOn:!refs.camera.isMuted&&video.mediaStreamTrack.enabled,
        activeRids:encodings.filter(e=>e.active).map(e=>e.rid).sort(),allRids:encodings.map(e=>e.rid).sort()};
    }});

    const mediaFields=['id','timestamp','rid','kind','mediaType','active','bytesSent','bytesReceived',
      'packetsSent','packetsReceived','packetsLost','retransmittedPacketsSent','frames','framesPerSecond',
      'framesEncoded','framesSent','framesReceived','framesDecoded','framesDropped','frameWidth','frameHeight',
      'width','height','qualityLimitationReason','freezeCount','totalFreezesDuration','totalSamplesReceived',
      'concealedSamples','jitter','roundTripTime','jitterBufferDelay','jitterBufferEmittedCount'];
    const copy=m=>m&&Object.fromEntries(mediaFields.filter(k=>typeof m[k]==='number'||typeof m[k]==='string'||typeof m[k]==='boolean').map(k=>[k,m[k]]));
    const metricKind=m=>m.kind??m.mediaType;
    Object.defineProperty(window,'__sa08QualitySnapshot',{configurable:false,value:async()=>{
      const video=document.querySelector('.tas-lesson-video video'),audio=document.querySelector('.tas-lesson-video audio');
      if(!video||!audio)return null;
      const videoTrack=video.srcObject?.getVideoTracks?.()[0],audioTrack=audio.srcObject?.getAudioTracks?.()[0];
      if(!videoTrack||!audioTrack)return null;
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
      const playback=video.getVideoPlaybackQuality();
      return {outVideo,outAudio,inVideo,inAudio,sources,paths,publisherPairs,
        rendered:callbacks.get(video)?.frames??null,playbackTotal:playback.totalVideoFrames,
        playbackDropped:playback.droppedVideoFrames,display:[video.videoWidth,video.videoHeight],
        videoSerial:callbacks.get(video)?.serial??null,displayValid:video.isConnected&&!video.paused};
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
  const resolutions=[...new Set(records.map(x=>x.display.every(y=>y>0)?x.display.join('x'):null).filter(Boolean))].sort();
  const encodeRids=[...new Set(records.flatMap(x=>x.outVideo.filter(r=>r.frameWidth>0).map(r=>r.rid??'single')))];
  const wireRids=encodeRids.filter(rid=>{
    const v=records.map(x=>({...x,outVideo:x.outVideo.filter(r=>(r.rid??'single')===rid)}));
    return (totals(v,'outVideo','framesSent')??0)>0;
  }).filter(x=>['q','h','f','single'].includes(x)).sort();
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
    sendBestLayerFpsP50:qtile(series(records,'outVideo','framesSent','max'),.5),
    sendTotalKbpsP50:qtile(series(records,'outVideo','bytesSent').map(n=>n===null?null:8*n/1000),.5),layers,wireRids,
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
async function signalLink(action,port,remotePort){
  const request=path.join(work,'quality-request'),reply=path.join(work,action+'.quality-ack');
  await fs.writeFile(request+'.tmp',action==='shape'?String(port)+','+String(remotePort)+'\n':'clear\n',{mode:0o600});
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
function publisherPath(sample,label){
  const media=sample.publisherPairs.filter(r=>r.kind==='video');
  if(media.length===0)throw new QualityStepError(label+'_NO_VIDEO_OUTBOUND_ROUTE');
  const target=media.filter(r=>r.protocol==='udp');
  if(target.length===0)throw new QualityStepError(label+'_NO_UDP_PROTOCOL');
  const candidates=target.filter(r=>[r.port,r.remotePort].every(v=>Number.isInteger(v)&&v>=1024&&v<=65535)&&r.port!==r.remotePort);
  if(candidates.length===0)throw new QualityStepError(label+'_NO_VISIBLE_SOURCE_PORT');
  const tuples=[...new Set(candidates.map(tuple))];
  if(tuples.length!==1)throw new QualityStepError(label+'_AMBIGUOUS_SOURCE_PORT');
  return candidates[0];
}
async function qualityWindow(pages,periods,expectedPupil=null){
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
      const pupil=publisherPath(rows[1],'QUALITY_PUPIL'),teacher=publisherPath(rows[0],'QUALITY_TEACHER');
      if(pupil.port===teacher.port)throw new QualityStepError('QUALITY_DUPLICATE_SOURCE_PORT');
      if(expectedPupil!==null&&tuple(pupil)!==tuple(expectedPupil))throw new QualityStepError('QUALITY_PUPIL_ROUTE_CHANGED');
    }
    rows.forEach((v,j)=>collected[j].push({elapsed,...v}));
  }
  return {teacher:statsAt(collected[0]),pupil:statsAt(collected[1]),last:[collected[0].at(-1),collected[1].at(-1)],
    elapsedMs:Math.round(collected[0].at(-1).elapsed-collected[0][0].elapsed)};
}


async function installObservePupilRoom(context){
  await context.addInitScript(()=>{
    let shipped=null,cached=null,pupilRoom=null;
    Object.defineProperty(globalThis,'LivekitClient',{
      configurable:true,
      set(value){shipped=value;cached=null;},
      get(){
        if(!shipped?.Room)return shipped;
        if(!cached){
          class ObservedPupilRoom extends shipped.Room {
            constructor(options){super(options);pupilRoom=this;}
          }
          cached={...shipped,Room:ObservedPupilRoom};
        }
        return cached;
      }
    });
    function refs(){
      if(!pupilRoom||!shipped?.Track?.Source)return null;
      return {room:pupilRoom,
        camera:pupilRoom.localParticipant.getTrackPublication(shipped.Track.Source.Camera),
        microphone:pupilRoom.localParticipant.getTrackPublication(shipped.Track.Source.Microphone)};
    }
    Object.defineProperty(window,'__sa08DisposablePupilTracks',{configurable:false,value:refs});
    Object.defineProperty(window,'__sa08DisposableMaxLayer',{configurable:false,value:mode=>{
      const view=refs();
      if(view?.room.state!=='connected'||!['LOW','HIGH'].includes(mode))return false;
      const quality=shipped?.VideoQuality?.[mode],track=view.camera?.track;
      if(!Number.isInteger(quality)||typeof track?.setPublishingQuality!=='function'||view.camera.isMuted)return false;
      track.setPublishingQuality(quality);
      return true;
    }});
  });
}
async function waitLayerState(pupil,want){
  await pupil.waitForFunction(expected=>{
    const s=window.__sa08LayerTrialState();
    return !!s&&s.sameVideo&&s.sameAudio&&s.cameraOn&&s.micOn&&s.activeRids.join(',')===expected&&s.allRids.join(',')==='f,h,q';
  },want,{timeout:5000});
  return await pupil.evaluate(()=>window.__sa08LayerTrialState());
}
async function writeWindow(label, {teacher,pupil,elapsedMs},state=null) {
  await fs.appendFile(path.join(work,'quality-live-partial.jsonl'),JSON.stringify({
    label,elapsedMs,teacher,pupil,state
  })+'\n',{mode:0o600});
}
async function setLayer(pupil,mode,want){
  assert.ok(await pupil.evaluate(change=>window.__sa08DisposableMaxLayer(change),mode));
  try{return await waitLayerState(pupil,want);}
  catch{
    const observed=await pupil.evaluate(()=>window.__sa08LayerTrialState());
    await fs.appendFile(path.join(work,'quality-live-partial.jsonl'),JSON.stringify({label:'requested-'+mode,state:observed})+'\n',{mode:0o600});
    throw new QualityStepError('QUALITY_LAYER_COMMAND_NOMINATION_FAILED');
  }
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
    if(role==='student')await installObservePupilRoom(c);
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

  await progress('QUALITY_LAYERS_INITIAL');
  const initialLayers=await waitLayerState(pupil,'f,h,q');
  await progress('QUALITY_BASELINE');
  const pages=[teacher,pupil];
  const baseline=await qualityWindow(pages,8);
  await fs.writeFile(path.join(work,'quality-baseline.partial.json'),JSON.stringify({
    teacher:{renderedP50:baseline.teacher.renderedFpsP50,decodedP50:baseline.teacher.inboundFpsP50,audioPackets:baseline.teacher.audioPacketsReceived},
    pupil:{renderedP50:baseline.pupil.renderedFpsP50,decodedP50:baseline.pupil.inboundFpsP50,audioPackets:baseline.pupil.audioPacketsReceived}
  }),{mode:0o600,flag:'wx'});
  if(![baseline.teacher,baseline.pupil].every(x=>x.renderedFpsP50>=8&&x.inboundFpsP50>=8&&x.audioPacketsReceived>0))
    throw new QualityStepError('QUALITY_BASELINE_BELOW_PRECONDITION');
  await progress('QUALITY_APPLY_UPLINK');
  const pupilPath=publisherPath(baseline.last[1],'QUALITY_PUPIL'),teacherPath=publisherPath(baseline.last[0],'QUALITY_TEACHER');
  if(pupilPath.port===teacherPath.port)throw new QualityStepError('QUALITY_DUPLICATE_SOURCE_PORT');
  const applied=await signalLink('shape',pupilPath.port,pupilPath.remotePort);
  if(applied.applied!==true)throw new QualityStepError(applied.stage==='LIVEKIT_SOCKET_UNVERIFIED'?'QUALITY_LIVEKIT_SOCKET_UNVERIFIED':'QUALITY_LINK_INSTALL_FAILED');

  await delay(8000);
  await progress('QUALITY_SHAPED_DEFAULT');
  const shapedDefault=await qualityWindow(pages,12,pupilPath);
  const defaultLayers=await waitLayerState(pupil,'f,h,q');
  await writeWindow('shaped-default',shapedDefault,defaultLayers);

  await progress('QUALITY_SHAPED_APPLY_LOW');
  const lowLayers=await setLayer(pupil,'LOW','q');
  await delay(4000);
  await progress('QUALITY_SHAPED_LOW');
  const shapedLow=await qualityWindow(pages,12,pupilPath);
  const lowStable=await waitLayerState(pupil,'q');
  await writeWindow('shaped-low',shapedLow,lowStable);
  if(shapedLow.pupil.wireRids.join()!=='q')throw new QualityStepError('QUALITY_LOW_WIRE_LAYERS_UNVERIFIED');

  await progress('QUALITY_SHAPED_RESTORE_HIGH');
  const highLayers=await setLayer(pupil,'HIGH','f,h,q');
  await delay(4000);
  await progress('QUALITY_SHAPED_HIGH_AFTER_LOW');
  const shapedHigh=await qualityWindow(pages,12,pupilPath);
  const highStable=await waitLayerState(pupil,'f,h,q');
  await writeWindow('shaped-high',shapedHigh,highStable);

  const shapedPathSame=[shapedDefault,shapedLow,shapedHigh]
    .every(sample=>tuple(publisherPath(sample.last[1],'QUALITY_PUPIL'))===tuple(pupilPath));
  await progress('QUALITY_CLEAR_UPLINK');
  const shaping=await signalLink('clear');
  assert.ok(shaping.packets>0&&shaping.bytes>0);
  await delay(8000);
  await progress('QUALITY_RECOVERY');
  const recovery=await qualityWindow(pages,10);
  const stillSame=await waitLayerState(pupil,'f,h,q');
  await progress('QUALITY_END');
  const pending=teacher.waitForResponse(r=>r.url()===origin+'/api/v1/teacher/lessons/'+fixture.lessonId+'/video-call/end'&&r.request().method()==='POST',{timeout:24000});
  await button(teacher,'Завершить для всех').click();
  assert.equal((await pending).status(),200);
  await Promise.all(pages.map(p=>waitState(p,'ended')));
  assert.equal(external.length,0);
  const windowView=({teacher,pupil,elapsedMs})=>({teacher,pupil,elapsedMs});
  for(const context of contexts)await context.close();
  await browser.close(); browser=undefined;
  await fs.writeFile(resultFile,JSON.stringify({
    schema:4, simulator:'private-loopback-netem-pupil-send-only',rateKbit:240,delayMs:35,jitterMs:8,limitPackets:16,
    baseline:windowView(baseline),shapedDefault:windowView(shapedDefault),shapedLow:windowView(shapedLow),
    shapedHighAfterLow:windowView(shapedHigh),recovery:windowView(recovery),
    layerStates:{initialLayers,defaultLayers,lowLayers,lowStable,highLayers,highStable,stillSame},
    shaping,shapedPathSame,endedBoth:true,testDevices:'synthetic-chromium-fake-camera-audio'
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
