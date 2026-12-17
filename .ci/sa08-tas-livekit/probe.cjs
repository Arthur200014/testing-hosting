const { createHmac, randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const externalMode = process.env.TAS_SA08_REAL_LOOPBACK_LIVEKIT === '1';
const { chromium } = require(externalMode ? process.env.TAS_SA08_PLAYWRIGHT_MODULE : 'playwright');
const { once } = require('node:events');
const HOST = '127.0.0.1', PORT = 27880, UDP = 27882;
const service = `ws://${HOST}:${PORT}`;
const key = externalMode ? '' : 'loopback_'+randomBytes(8).toString('hex');
const secret = externalMode ? '' : randomBytes(32).toString('hex');
const executablePath = process.env.LOCAL_CHROMIUM;
const sdkPath = externalMode ? process.env.TAS_SA08_LIVEKIT_SDK : 'package/dist/livekit-client.umd.js';
const roomName = externalMode ? '' : 'tas-sa08-local-'+randomBytes(6).toString('hex');
async function readTasFixtureInput() {
    // Strictly bounded and accepted only in the explicit external mode. Never
    // use a supplied URL as a general browser or network destination.
    if (process.stdin.isTTY) throw new Error('Rejected private fixture input');
    let bytes = 0;
    const chunks = [];
    for await (const chunk of process.stdin) {
       bytes += chunk.length;
       if (bytes > 16 * 1024) throw new Error('Rejected private fixture input');
       chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const portText = process.env.TAS_SA08_LIVEKIT_PORT ?? '';
    const port = Number(portText);
    const safeIdentity = /^tas:[0-9a-f]{32}:[0-9a-f]{32}$/;
    const jwtShape = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
    if (input === null || typeof input !== 'object' ||
        !/^[1-9][0-9]{3,4}$/.test(portText) || port < 1024 || port > 65535 ||
        input.service !== `ws://127.0.0.1:${port}/` ||
        !['teacherToken','pupilToken'].every(k => typeof input[k] === 'string' && input[k].length <= 4096 && jwtShape.test(input[k])) ||
        !['teacherIdentity','pupilIdentity'].every(k => typeof input[k] === 'string' && safeIdentity.test(input[k])) ||
        input.teacherIdentity === input.pupilIdentity || input.teacherToken === input.pupilToken) {
       throw new Error('Rejected private fixture input');
    }
    return input;
}
const credential = identity => {
    if(externalMode) throw new Error('Standalone signer disabled for TAS credentials');
    const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now()/1000);
    const msg = b64({alg:'HS256',typ:'JWT'})+'.'+b64({
       iss:key, sub:identity, iat:now, nbf:now-2, exp:now+120, jti:randomBytes(12).toString('hex'),
       video:{room:roomName,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:false}
    });
    return msg+'.'+createHmac('sha256',secret).update(msg).digest('base64url');
};
const html = `<!doctype html><meta charset="utf-8"><title>TAS local media fixture</title><main id="media"></main>
<script>
 const PCs=[];
 window.RTCPeerConnection = new Proxy(window.RTCPeerConnection,{
   construct(target,args,newTarget){ const pc=Reflect.construct(target,args,newTarget); PCs.push(pc); return pc; }
 });
</script>
<script src="/sdk.js"></script>
<script>
 let room; const remote={};
 let signal=false, connected=false;
 window.connectionEvidence=()=>({
   signal, connected,
   ice:PCs.filter(pc=>pc.connectionState!=='closed').map(pc=>({
     state:pc.iceConnectionState,
     gathering:pc.iceGatheringState,
   })).slice(-4)
 });
 const stats=async()=> {
   const types={};
   for(const pc of PCs) {
     if(pc.connectionState==='closed') continue;
     const snapshot=await pc.getStats();
     for(const e of snapshot.values()){
       if(e.type==='inbound-rtp'&&(e.kind==='audio'||e.kind==='video')){
         (types[e.kind]??=[]).push(Object.fromEntries(['packetsReceived','bytesReceived','totalSamplesReceived','framesDecoded','totalAudioEnergy'].map(k=>[k,e[k]??null])));
       }
     }
   }
   return types;
 };
 window.probe={ async join(url,token){
   for(const key of Object.keys(remote)) delete remote[key];
   room = new LivekitClient.Room({adaptiveStream:false,dynacast:false});
   signal=false; connected=false;
   room.on(LivekitClient.RoomEvent.SignalConnected,()=>{signal=true;});
   room.on(LivekitClient.RoomEvent.Connected,()=>{connected=true;});
   room.on(LivekitClient.RoomEvent.TrackSubscribed,(track,pub,participant)=>{
       let media=track.attach();
       media.autoplay=true;
       media.playsInline=true;
       document.getElementById('media').append(media);
       media.play().catch(()=>{});
       const item={kind:track.kind,peer:participant.identity,media,frames:0,track};
       remote[track.kind]=item;
       if(track.kind==='video'&&media.requestVideoFrameCallback){
         const frame=()=>{ if (remote.video!==item)return; item.frames++; media.requestVideoFrameCallback(frame); };
         media.requestVideoFrameCallback(frame);
       }
   });
   room.on(LivekitClient.RoomEvent.TrackUnsubscribed,(track)=>{
       track.detach().forEach(e=>e.remove());
       if(remote[track.kind]?.track===track)delete remote[track.kind];
   });
   await room.connect(url,token,{autoSubscribe:true,rtcConfig:{iceServers:[]}});
 }, async media(enabled=true){await room.localParticipant.setCameraEnabled(enabled);await room.localParticipant.setMicrophoneEnabled(enabled);},
 async disconnect(){await room.disconnect();document.getElementById('media').replaceChildren();},
 async check(){
   const peers=[...room.remoteParticipants].map(([id,participant])=>[id,[...participant.trackPublications.values()].map(
     p=>({muted:p.isMuted, kind:p.kind, source:p.source}))]);
   return {state:room.state,peerTracks:peers,attached:Object.fromEntries(Object.entries(remote).map(([k,v])=>[k,
      {peer:v.peer,frames:v.frames,playing:!v.media.paused,width:v.media.videoWidth||0,height:v.media.videoHeight||0,trackState:v.track.mediaStreamTrack.readyState}])),
      stats:await stats()};
 }};
 </script>`;
const sock = http.createServer(async(req,res)=>{
    if(req.url==='/') return res.writeHead(200,{'Content-Type':'text/html'}).end(html);
    if(req.url==='/sdk.js') return res.writeHead(200,{'Content-Type':'text/javascript'}).end(await fs.readFile(sdkPath));
    res.writeHead(404).end();
});
const sleep = n=>new Promise(r=>setTimeout(r,n));
async function waitFor(desc,fn,ms=20000) {
    const end=Date.now()+ms; let last;
    while(Date.now()<end) { last=await fn(); if(last)return last; await sleep(220); }
    throw new Error('Timed out: '+desc);
}
const evaluate = p=>p.evaluate(()=>window.probe.check());
function media(summary,peer,minFrames=1) {
 const a=summary.attached.audio,v=summary.attached.video;
 const goodA=summary.stats.audio?.some(x=>x.packetsReceived>4 && x.bytesReceived>0 && x.totalSamplesReceived>0);
 const goodV=summary.stats.video?.some(x=>x.packetsReceived>4 && x.bytesReceived>0 && x.framesDecoded>=minFrames);
 return a?.peer===peer && v?.peer===peer && a.trackState==='live' && a.playing && v.playing && v.width>0 && v.height>0 && v.frames>=minFrames && goodA && goodV;
}
async function phase(name, p1, p2, threshold=2, report, identities=['teacher','pupil']) {
 const found = await waitFor(name,async()=>{
  const [teacher,pupil]=await Promise.all([evaluate(p1),evaluate(p2)]);
  if(report) report.lastObserved=Object.fromEntries(Object.entries({teacher,pupil}).map(([role,summary])=>[role,{tracks:Object.keys(summary.attached).filter(k=>k==='audio'||k==='video'),frames:Number(summary.attached.video?.frames)||0,audioPackets:Number(summary.stats.audio?.[0]?.packetsReceived)||0,videoPackets:Number(summary.stats.video?.[0]?.packetsReceived)||0}]));
  return media(teacher,identities[1],threshold) && media(pupil,identities[0],threshold) ? {name,teacher,pupil} : null;
 });
 return found;
}
async function main(){
 let child, browser, t, p, external, ownConfigWritten=false;
 const logs=[];
 const report={provider:'LiveKit 1.14.0',sdk:'livekit-client 2.18.6',scope:externalMode
    ? 'Private fixture; TAS-issued media JWTs; synthetic capture; no production, TURN or WAN'
    : 'Private local namespace; synthetic cameras/microphones; test page, not TAS; no TURN, no WAN, no real participant'};
 try{
    if (externalMode) {
       report.stage='external_input';
       external=await readTasFixtureInput();
    } else {
    report.stage='provider_config';
    await fs.writeFile('livekit-ephemeral.yaml',`port: ${PORT}
bind_addresses: ["127.0.0.1"]
rtc:
  ${process.env.LIVEKIT_RTC_MODE==='tcp' ? 'force_tcp: true\n  tcp_port: 27881' : 'tcp_port: 0\n  udp_port: '+UDP}
  enable_loopback_candidate: true
  use_external_ip: false
  node_ip: "127.0.0.1"
  interfaces:
    includes: ["lo"]
keys:
  ${key}: "${secret}"
`, {mode:0o600, flag:'wx'});
    ownConfigWritten=true;
    child=spawn('./livekit-server',['--config','livekit-ephemeral.yaml'],{stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',x=>logs.push(x.toString()));
    child.stderr.on('data',x=>logs.push(x.toString()));
    child.once('error',e=>logs.push(String(e)));
    report.stage='provider_listen';
    await waitFor('signaling HTTP listener',async()=>{
      if(child.exitCode!==null) throw new Error('LiveKit exited early: '+logs.join(''));
      try{return (await fetch(`http://${HOST}:${PORT}/`)).ok;}catch{return false;}
    },8000);
    }
    const bound=once(sock,'listening');sock.listen(0,HOST);await bound;
    const origin=`http://${HOST}:${sock.address().port}`;
    report.stage='browser_launch';
    browser=await chromium.launch({executablePath,headless:true,args:[
      '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required',
      '--disable-background-networking','--no-proxy-server','--no-sandbox',
      ...(process.env.SA08_HOSTED_LOOPBACK==='1'?['--allow-loopback-in-peer-connection']:[])
    ]});
    report.chromium = browser.version();
    report.stage='browser_context';
    const [tc,pc]=await Promise.all([browser.newContext({permissions:['camera','microphone']}),browser.newContext({permissions:['camera','microphone']})]);
    assert.notEqual(tc,pc);
    report.contexts=2;
    if (externalMode) {
       const sfutestHttpOrigin=new URL(external.service.replace(/^ws:/,'http:')).origin;
       for (const context of [tc,pc]) {
          await context.route('**/*', route =>
            [origin,sfutestHttpOrigin].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
       }
    }
    report.stage='page_load';
    [t,p]=await Promise.all([tc.newPage(),pc.newPage()]);
    for(const page of [t,p]){
        if (!externalMode) page.on('pageerror',e=>console.error('fixture page error:',e.message));
        await page.goto(origin);
    }
    const teacher=external?.teacherIdentity ?? 'teacher', pupil=external?.pupilIdentity ?? 'pupil';
    const identities=[teacher,pupil];
    const join=(page,identity)=>page.evaluate(([s,token])=>window.probe.join(s,token),externalMode
       ? [external.service, identity===teacher ? external.teacherToken : external.pupilToken]
       : [service,credential(identity)]);
    report.stage='join';
    await Promise.all([join(t,teacher),join(p,pupil)]);
    report.stage='publish';
    await Promise.all([t.evaluate(()=>window.probe.media()),p.evaluate(()=>window.probe.media())]);
    report.stage='initial_media';
    report.initial=await phase('bidi rendered video and decoded audio',t,p,4,report,identities);
    report.stage='mute';
    await t.evaluate(()=>window.probe.media(false));
    await waitFor('pupil observes teacher audio+video mute',async()=>{
       const snapshot=await evaluate(p);
       const pubs=snapshot.peerTracks.find(([id])=>id===teacher)?.[1]??[];
       return ['audio','video'].every(kind=>pubs.some(x=>x.kind===kind&&x.muted));
    });
    report.stage='unmute';
    await t.evaluate(()=>window.probe.media(true));
    await waitFor('pupil observes teacher audio+video unmute and new frames',async()=>{
       const snapshot=await evaluate(p);
       const pubs=snapshot.peerTracks.find(([id])=>id===teacher)?.[1]??[];
       return ['audio','video'].every(kind=>pubs.some(x=>x.kind===kind&&!x.muted)) && media(snapshot,teacher,report.initial.pupil.attached.video.frames+2);
    });
    report.toggle={audioMute:true,videoMute:true,audioUnmute:true,videoUnmute:true,framesResumed:true};
    report.stage='rejoin';
    await p.evaluate(()=>window.probe.disconnect());
    await waitFor('teacher sees pupil leave',async()=>!(await evaluate(t)).peerTracks.some(([id])=>id===pupil));
    await join(p,pupil);await p.evaluate(()=>window.probe.media());
    report.rejoin=await phase('bidi clean rejoin',t,p,3,report,identities);
    report.stage='disconnect';
    const clean = await Promise.all([t,p].map(async page=>{await page.evaluate(()=>window.probe.disconnect());return (await evaluate(page)).state;}));
    assert.deepEqual(clean,['disconnected','disconnected']);report.cleanExit=clean;
    report.status='PASS';
 }catch(e){
   report.status='FAIL';report.error=e.message;process.exitCode=1;
   const classes=[
     [/netlinkrib|operation not permitted/i,'HOST_PERMISSION'],
     [/error while loading shared libraries|host system is missing dependencies/i,'MISSING_BROWSER_LIBRARY'],
     [/Executable doesn.t exist|Failed to launch|browser process/i,'BROWSER_EXEC'],
     [/LivekitClient is not defined|probe is undefined/i,'SDK_NOT_LOADED'],
     [/NotAllowedError|Permission denied by system|NotReadableError|NotFoundError/i,'CAPTURE_DEVICE'],
     [/401|403|invalid token|not authorized/i,'AUTH_REFUSED'],
     [/could not establish signal|could not connect|failed to connect|WebSocket/i,'SIGNAL_OR_ICE'],
     [/could not establish pc connection|negotiation timed out/i,'PEER_CONNECTION_TIMEOUT'],
     [/room connection has timed out \(signal\)/i,'SIGNAL_TIMEOUT'],
     [/timed out|timeout/i,'TIMEOUT'],
     [/Target page, context or browser has been closed/i,'PAGE_CLOSED'],
   ];
   report.errorCode=report.stage==='external_input' ? 'INPUT_REJECTED' : (classes.find(([pattern])=>pattern.test(e.message))?.[1]??'UNCLASSIFIED');
   if(t && p){
     const record=async page=>page.evaluate(()=>{
       const d=window.connectionEvidence?.();
       const iceStates=['new','checking','connected','completed','failed','disconnected','closed'];
       const gatheringStates=['new','gathering','complete'];
       return d ? {signal:d.signal===true,connected:d.connected===true,ice:d.ice.slice(0,4).map(v=>({state:iceStates.includes(v.state)?v.state:'unknown',gathering:gatheringStates.includes(v.gathering)?v.gathering:'unknown'}))} : null;
     }).catch(()=>null);
     const [teacher,pupil]=await Promise.all([record(t),record(p)]);
     report.connectionEvidence={teacher,pupil};
   }
 }
 finally{
   if(browser) await browser.close();
   if(sock.listening) await new Promise(resolve=>sock.close(resolve));
   if(child&&child.exitCode===null&&child.signalCode===null) {
      const exited = once(child,'exit');child.kill('SIGINT');
      let stopTimer;
      const result = await Promise.race([exited,new Promise(r=>{stopTimer=setTimeout(()=>r(null),7000)})]); clearTimeout(stopTimer);
      if(!result){child.kill('SIGKILL');await exited;}
      report.serverShutdown={exitCode:child.exitCode,signal:child.signalCode,forced:!result};
   }
   if(ownConfigWritten) await fs.rm('livekit-ephemeral.yaml',{force:true});
   if(externalMode) {
      // Only safe counts/booleans are returned; no raw SDK errors, identities,
      // claims, provider HTTP content, SDP, tokens or on-disk report in this mode.
      const summary=({teacher,pupil}={}) => Object.fromEntries(Object.entries({teacher,pupil}).map(([role,detail]) =>
         [role,{renderedFrames:Number(detail?.attached.video?.frames)||0,
             inboundAudioPackets:Math.max(0,...(detail?.stats.audio??[]).map(x=>Number(x.packetsReceived)||0)),
             inboundVideoPackets:Math.max(0,...(detail?.stats.video??[]).map(x=>Number(x.packetsReceived)||0))}]));
      const safeResult=JSON.stringify({mode:'tas_external_credentials',status:report.status,stage:report.stage,
         errorCode:report.errorCode,contexts:report.contexts??0,initialMedia:!!report.initial,cleanRejoin:!!report.rejoin,
         initialCounters:summary(report.initial),rejoinCounters:summary(report.rejoin)});
      if (external) {
         const { dirname, join } = require('node:path');
         await fs.writeFile(join(dirname(sdkPath),'tas-sa08-media-evidence.json'),safeResult+'\n',{mode:0o600,flag:'wx'});
      }
      console.log(safeResult);
      return;
   }
   const sanitized=logs.join('').replaceAll(key,'[test-key]').replaceAll(secret,'[test-secret]').replace(/eyJ[A-Za-z0-9._-]{60,}/g,'[test-token]');
   if(report.error)report.error=report.error.replaceAll(key,'[test-key]').replaceAll(secret,'[test-secret]').replace(/eyJ[A-Za-z0-9._-]{60,}/g,'[test-token]');
   await fs.writeFile('provider.log',sanitized);
   await fs.writeFile('evidence.json',JSON.stringify(report,null,2)+'\n');
   console.log(JSON.stringify(report,null,2));
 }
}
main().catch(e=>{console.error(externalMode ? 'Private media fixture failed.' : e.message);process.exitCode=1;});
