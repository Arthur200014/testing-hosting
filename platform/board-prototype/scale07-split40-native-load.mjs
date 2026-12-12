// Native Split40 data-plane driver, originating from r207-scale06-first.mjs.
// Imports only ordinary client mechanics, not the top-level SCALE-06 runner.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import {bindRoster,splitShape} from './scale07-split40-contract.mjs';
import {buildSplit40Map} from './scale07-split40-map.mjs';
import {readRoomRoute} from './editor/room-route.mjs';
import {createSignalRTransport} from './editor/signalr-transport.mjs';
import {createDrawTrace} from './scale06-draw-trace.mjs';
import {BURST_LEASE_MS,PERMIT_HEADROOM_MS,createScale06Session,prepareScale06Room,settleAll} from './scale06-session.mjs';
import {editorSnapshot} from './browser-probes.mjs';
import {createPreviewWire,installPointerProbe,waitForInkGate,captureInkStep} from './scale06-ink-evidence.mjs';
import {installSplit40InkObserver} from './scale07-split40-first-visible.mjs';
import {emitSplit40FirstFrame} from './scale07-split40-first-frame-report.mjs';
import {createFirstFrameLedger} from './scale07-split40-first-frame.mjs';
import {createSplit40InkLedger} from './scale07-split40-ink-chain.mjs';

const origins={a:'http://127.0.0.1:18081',b:'http://127.0.0.1:18082'};
const compact=s=>s?.replaceAll('-','');
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const stamp=()=>performance.now(),encoder=new TextEncoder(),decoder=new TextDecoder();
const pct=(a,p=.95)=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]:null;

// sessionFor returns an ordinary fresh bearer for a roster slot. The runner owns
// Chromium and the two hosts; no process launches, setup inputs or secrets emitted here.
export async function runNativeSplit40Load({roster,lessons,revision,sessionFor,checkLive,siteOrigin,chromium,signal,size=40,renewalCheck=false}){
 assert.ok(typeof renewalCheck==='boolean'&&(!renewalCheck||size===100));
 const trace=renewalCheck?createDrawTrace(stamp):null;let renewalEvidence;
 const {profile:PROFILE}=splitShape(size);
 const {rooms:bound}=bindRoster(roster,size);
 assert.equal(revision,buildSplit40Map(roster,'a',size).revision);
 assert.equal(siteOrigin,'http://127.0.0.1:8768');
 assert.ok(signal instanceof AbortSignal&&typeof sessionFor==='function'&&typeof checkLive==='function'&&chromium?.isConnected());
 assert.equal(chromium.contexts().length,0);
 assert.ok(Array.isArray(lessons)&&lessons.length===PROFILE.rooms);
 const rooms=bound.map(r=>{
   const l=lessons.find(x=>x.index===r.index);
   assert.ok(guid.test(l?.lesson??'')&&compact(l.workspace)===r.workspace&&'lesson-'+compact(l.lesson)===r.board);
   return {index:r.index,workspaceIndex:r.side==='north'?0:1,kind:r.kind,origin:origins[r.owner],owner:r.owner,lesson:l.lesson,
     scope:{workspace:r.workspace,board:r.board},members:r.members.map(m=>({...m,after:0,seen:new Map()})),
     expected:new Map(),head:0,cycle:0,writers:new Set()};
 });
 const browser=chromium,participantCount=PROFILE.participants;
 const wires={protocol:{sentFrames:0,sentBytes:0,receivedFrames:0,receivedBytes:0,live:0,peak:0,opened:0,closed:0},browser:{sentFrames:0,sentBytes:0,receivedFrames:0,receivedBytes:0,live:0,peak:0,opened:0,closed:0}};
 const opened=w=>{w.opened++;w.live++;w.peak=Math.max(w.peak,w.live);};
 const closed=w=>{w.closed++;w.live--;};
 const meter=(w,dir,payload)=>{w[dir+'Frames']++;w[dir+'Bytes']+=typeof payload==='string'?Buffer.byteLength(payload):payload?.byteLength??0;};
 const inkChains=createSplit40InkLedger(),firstFrames=createFirstFrameLedger();
 const errors=[],timing={join:[],preview:[],durableAck:[],replay:[],browserVisible:[],browserConvergence:[],rejoin:[]};
 const browserAccounting={contextsClosed:0,closeEventsBeforeContextRetirement:0,retiredWithoutCloseEvent:0,lateCloseEvents:0};
 const counts={commits:0,previewObservations:0,durableObservations:0,browserPeerUpdates:0,idleRoomChecks:0,activeRounds:0,denied:0,leaves:0,rejoins:0,renewals:0};
 let activeParticipants=0,peakParticipants=0,currentPhase='prepare',rounds=0,steadyMs=0,serverPoolSampleCount=0;
 const poolPeaks={a:{used:0,idle:0,reportedMax:0,failures:0},b:{used:0,idle:0,reportedMax:0,failures:0}};
 const wait=ms=>delay(ms,undefined,{signal});
 const requireBudget=()=>signal.throwIfAborted();
 const gate=async(stage)=>{requireBudget();currentPhase=stage;console.log('SPLIT'+size+'_CLIENT_PHASE '+JSON.stringify({stage,rounds,online:activeParticipants,commits:counts.commits,rejoins:counts.rejoins}));await checkLive(stage,rounds);requireBudget();assert.deepEqual(errors,[]);};
 const trackServer=(v,_,r)=>{const d=v?.timing?.db;if(!d||!r)return;serverPoolSampleCount++;
   for(const [k,to] of [['poolUsed','used'],['poolIdle','idle'],['poolMax','reportedMax'],['failed','failures']])if(Number.isFinite(d[k]))poolPeaks[r.owner][to]=Math.max(poolPeaks[r.owner][to],d[k]);};
 const connectCount=d=>{activeParticipants+=d;assert.ok(activeParticipants>=0&&activeParticipants<=participantCount);peakParticipants=Math.max(peakParticipants,activeParticipants);};
 const sessionEvent=(_r,_p,e)=>{if(e.operation==='renew'&&e.ok)counts.renewals++;};
 class CountedSocket extends WebSocket {
   constructor(url){super(url);let didOpen=false;this.addEventListener('open',()=>{didOpen=true;opened(wires.protocol);});this.addEventListener('close',()=>{if(didOpen)closed(wires.protocol);});}
   send(data){meter(wires.protocol,'sent',data);return super.send(data);}
 }
 const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url'));
 const actor=t=>compact(claims(t).sub),expires=t=>claims(t).exp*1000;
 async function token(p,minimumMs=30000,localSignal){
   requireBudget();localSignal?.throwIfAborted();
   const value=await sessionFor(p.slot,minimumMs,localSignal);
   const c=claims(value);
   assert.ok(compact(c.sub)===p.subject&&compact(c.membership_id)===p.membership&&c.role===p.role&&compact(c.workspace_id)===rooms[Math.floor(p.slot/4)].scope.workspace&&expires(value)>Date.now()+minimumMs,'Invalid ordinary session identity');return value;
 }
 const permitPath=(p,r)=>p.role+'/board-prototype/lessons/'+r.lesson+'/permit';
 function verifyPermit(v,r){
   const route=readRoomRoute(v);
   assert.ok(v?.workspace===r.scope.workspace&&v.board===r.scope.board&&v.role==='editor'&&v.keyVersion===1&&typeof v.sceneKey==='string'&&Buffer.from(v.sceneKey,'base64').length===32&&
     route?.origin===r.origin&&route.owner===r.owner&&route.revision===revision&&route.generation==null,'Unexpected permit scope');
   return v;
 }
 async function permitRequest(p,r,value,localSignal){
   return fetch(r.origin+'/api/v1/'+permitPath(p,r),{method:'POST',headers:{Authorization:'Bearer '+value,'Content-Type':'application/json'},
     body:'{}',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(10000),...(localSignal?[localSignal]:[])])});
 }
 async function issueProtocolPermit(p,r,identity,localSignal){
   const response=await permitRequest(p,r,identity.token,localSignal);
   if(response.status!==200){await response.body?.cancel();throw Error('PERMIT_HTTP_'+response.status);}
   return verifyPermit(await response.json(),r);
 }
 async function deny(p,r){
   const response=await permitRequest(p,r,await token(p));
   await response.body?.cancel();assert.ok([403,404].includes(response.status),'Isolation denial did not originate from ordinary authorization');counts.denied++;
 }
async function openProtocolTransport(v,signal,api){
  signal.throwIfAborted();
  const key=await crypto.subtle.importKey('raw',Buffer.from(v.sceneKey,'base64'),'AES-GCM',false,['encrypt','decrypt']);
  signal.throwIfAborted();
  const links={durable:createSignalRTransport(api,{WebSocketImpl:CountedSocket}),reader:createSignalRTransport(api,{WebSocketImpl:CountedSocket,previewOnly:true}),writer:createSignalRTransport(api,{WebSocketImpl:CountedSocket,previewOnly:true,previewPublisher:true})};
  const close=()=>{for(const x of Object.values(links))x.close();};
  signal.addEventListener('abort',close,{once:true});
  try{
    signal.throwIfAborted();
    await settleAll(Object.values(links).map(x=>x.connect(v)));
    signal.throwIfAborted();
    assert.ok(Object.values(links).every(x=>x.connected));
    return {key,links};
  }catch(error){close();throw error;}
  finally{signal.removeEventListener('abort',close);}
}
async function connectProtocol(p,r){
  requireBudget();
  if(!p.session){
    let renewalStarted=0,renewalTrace=null;
    p.session=createScale06Session({
      acquireIdentity:async(minimum,signal)=>{
        renewalStarted=stamp();renewalTrace=r.renewalTrace?.startRenew()??null;
        const value=await token(p,minimum,signal);
        return {token:value,subject:actor(value),expiresAt:expires(value)};
      },
      issuePermit:(identity,signal)=>{renewalTrace?.step('permit');return issueProtocolPermit(p,r,identity,signal);},
      openTransport:(value,signal)=>{renewalTrace?.step('openTransport');return openProtocolTransport(value,signal,r.origin);},
      onEvent:event=>{
        if(event.operation==='renew'&&event.ok)timing.join.push(stamp()-renewalStarted);
        if(event.operation==='renew'){renewalTrace?.finish(event.ok);renewalTrace=null;}
        sessionEvent(r,p,event);
      }
    });
  }
  await p.session.connect();p.online=true;connectCount(1);
}
async function closeProtocol(p,count=true){
  p.session?.disconnect();
  if(p.online){p.online=false;if(count)connectCount(-1);}
}
async function encrypt(p,obj,aad){
  const iv=new Uint8Array(randomBytes(12));
  const options={name:'AES-GCM',iv,...(aad?{additionalData:encoder.encode(aad)}:{})};
  return {iv,ciphertext:new Uint8Array(await crypto.subtle.encrypt(options,p.session.key,encoder.encode(JSON.stringify(obj))))};
}
async function decrypt(p,frame,aad){
  const options={name:'AES-GCM',iv:Buffer.from(frame.iv,'base64'),...(aad?{additionalData:encoder.encode(aad)}:{})};
  return JSON.parse(decoder.decode(await crypto.subtle.decrypt(options,p.session.key,Buffer.from(frame.ciphertext,'base64'))));
}
async function replay(p,r){
  const t=stamp();
  for(let page=0;page<20;page++){
    const response=await p.session.request('replay',{after:p.after});
    assert.ok(!response.checkpoint,'Unexpected checkpoint in fresh protocol room');
    for(const f of response.frames){
      assert.equal(f.seq,p.after+1,'Non-contiguous durable replay');
      const body=await decrypt(p,f);
      assert.equal(body.elements.length,1);const element=body.elements[0];
      assert.deepEqual(element,r.expected.get(f.seq),'Durable geometry differs or room crossed');
      p.seen.set(f.seq,element.id);p.after=f.seq;counts.durableObservations++;
    }
    if(!response.more){timing.replay.push(stamp()-t);return;}
  }
  throw Error('Bounded replay exhausted');
}
async function convergeProtocol(r,members=r.members){
  await settleAll(members.map(p=>replay(p,r)));
  for(const p of members){assert.equal(p.after,r.head);assert.equal(p.seen.size,r.expected.size);for(const [seq,e] of r.expected)assert.equal(p.seen.get(seq),e.id);}
}
async function previewRead(p,r,stroke,sequence,geometry,lease){
  const t=stamp();const v=await p.session.request('preview:wait',{after:-1},{lease});trackServer(v,'wait',r);
  assert.equal(v.participants?.limited,false,'Reader admission limited');
  const frames=v.previews??[];assert.equal(frames.length,stroke?1:0,'Unexpected or missing room preview');
  if(stroke){const f=frames[0];assert.equal(f.strokeId,stroke);assert.equal(f.sequence,sequence);
    const aad='tas-board-preview:v1:'+r.scope.workspace+':'+r.scope.board+':'+stroke+':'+sequence;
    assert.deepEqual(await decrypt(p,f,aad),geometry,'Preview geometry or scope mismatch');counts.previewObservations++;timing.preview.push(stamp()-t);}
}
function geometry(r,stroke){
  return {id:stroke,type:'freedraw',x:200+r.index*3,y:200+r.cycle*5,width:90,height:25,angle:0,strokeColor:'#15803d',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:2,strokeStyle:'solid',roughness:0,opacity:100,groupIds:[],frameId:null,roundness:null,seed:r.cycle+1,version:1,versionNonce:r.cycle+1,isDeleted:false,boundElements:null,updated:Date.now(),link:null,locked:false,points:[[0,0],[30,10],[60,5],[90,25]],pressures:[],simulatePressure:true,lastCommittedPoint:null,index:null};
}
async function protocolStroke(r,members=r.members,roomTrace){
  requireBudget();
  const lease=await prepareScale06Room(members.map(p=>p.session));roomTrace?.step('livePreview');
  const writer=members[r.cycle%members.length],peers=members.filter(p=>p!==writer);
  r.cycle++;r.writers.add(writer.subject);
  const stroke=randomUUID(),element=geometry(r,stroke);
  for(let seq=1;seq<=3;seq++){
    requireBudget();
    const body={points:element.points.slice(0,seq+1),color:element.strokeColor,width:2,opacity:100,elementId:element.id};
    const aad='tas-board-preview:v1:'+r.scope.workspace+':'+r.scope.board+':'+stroke+':'+seq;
    const frame={strokeId:stroke,sequence:seq,...await encrypt(writer,body,aad)};
    const reply=await writer.session.request('preview:publish',frame,{lease:lease.get(writer.session)});assert.equal(reply.limited??false,false);trackServer(reply,'publish',r);
    await settleAll(peers.map(p=>previewRead(p,r,stroke,seq,body,lease.get(p.session))));
  }
  requireBudget();
  roomTrace?.step('commit');const messageId=randomUUID(),payload={messageId,...await encrypt(writer,{elements:[element],attachments:[]}),fileIds:[]};
  const t=stamp(),ack=await writer.session.request('submit',payload,{lease:lease.get(writer.session)});
  assert.equal(ack.messageId,messageId);assert.equal(ack.seq,r.head+1);timing.durableAck.push(stamp()-t);
  r.head=ack.seq;r.expected.set(ack.seq,element);counts.commits++;
  roomTrace?.step('clearPreview');await writer.session.request('preview:publish',null,{lease:lease.get(writer.session)});
  await settleAll(peers.map(p=>previewRead(p,r,null,undefined,undefined,lease.get(p.session))));
  roomTrace?.step('replay');await convergeProtocol(r,members);
}
async function idleProtocol(r){
  requireBudget();
  await settleAll(r.members.map(p=>previewRead(p,r,null)));
  await convergeProtocol(r);counts.idleRoomChecks++;
}
async function openPage(p,r,count=true){
  requireBudget();
  const api=r.origin, t=stamp();const context=await browser.newContext({viewport:{width:1100,height:800}});
  p.context=context;p.previewWire=createPreviewWire();const observedSockets=new Set();p.observedSockets=observedSockets;await context.route('**/*',route=>{
    const u=new URL(route.request().url());return [siteOrigin,api].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();
  });
  const page=await context.newPage();p.page=page;
  page.on('pageerror',()=>errors.push('Chromium page error'));page.on('crash',()=>errors.push('Chromium crash'));
  let initialPermit;const permitChecks=[];
  page.on('response',response=>{
    if(response.url()!==api+'/api/v1/'+permitPath(p,r)||response.request().method()!=='POST')return;
    if(permitChecks.length>=16){errors.push('Browser permit observation limit');return;}
    const verification=(async()=>{
      if(response.status()!==200)throw Error('Browser permit status');
      verifyPermit(await response.json(),r);
    })().catch(()=>{errors.push('Browser permit identity/route');});
    initialPermit??=verification;
    permitChecks.push(verification);
  });
  p.permitChecks=permitChecks;
  page.on('websocket',ws=>{
    const u=new URL(ws.url());if(u.pathname!=='/hubs/board-rt01'||u.origin!=='ws://127.0.0.1:'+new URL(api).port||u.search||u.hash){errors.push('Unexpected websocket endpoint');return;}
    opened(wires.browser);const record={closed:false,retired:false};observedSockets.add(record);
    ws.on('close',()=>{if(record.closed)return;record.closed=true;closed(wires.browser);if(record.retired)browserAccounting.lateCloseEvents++;});
    p.previewWire.attach(ws,(v,target)=>{trackServer(v,target==='PublishPreview'?'publish':target==='WaitPreview'?'wait':'other',r);});
    ws.on('framesent',({payload})=>meter(wires.browser,'sent',payload));ws.on('framereceived',({payload})=>meter(wires.browser,'received',payload));
  });
  await page.exposeFunction('__BOARD_SESSION_TOKEN',()=>token(p));
  await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:api,transport:'signalr',metrics:true,sessionProvider:true,session:{apiBase:api,accessToken:await token(p),role:p.role,lessonId:r.lesson}});
  await page.addInitScript(installPointerProbe);
  await page.goto(siteOrigin,{timeout:90000});
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено',null,{timeout:90000});
  assert.ok(initialPermit,'No browser permit response');await initialPermit;assert.deepEqual(errors,[]);
  if(count)connectCount(1);timing.join.push(stamp()-t);
}
async function closePage(p,count=true){if(!p.context)return;await p.context.close();browserAccounting.contextsClosed++;
  await Promise.all(p.permitChecks??[]);
  for(const record of p.observedSockets??[]){if(record.closed)browserAccounting.closeEventsBeforeContextRetirement++;else{record.retired=true;browserAccounting.retiredWithoutCloseEvent++;}}
  p.observedSockets=null;p.context=null;p.page=null;if(count)connectCount(-1);}
async function convergeBrowser(r,members=r.members){
  const t=stamp(),deadline=t+30000;let last=null;
  do{
    const v=await Promise.all(members.map(p=>p.page.evaluate(editorSnapshot)));
    const same=v.every(x=>x.status==='Сохранено'&&x.hash&&x.hash===v[0].hash&&x.active===r.head&&x.deleted===0);
    if(same&&last===v[0].hash){r.hash=v[0].hash;timing.browserConvergence.push(stamp()-t);return;}
    last=same?v[0].hash:null;await wait(150);
  }while(stamp()<deadline);
  throw Error('Chromium room did not converge');
}
async function browserStroke(r,members=r.members){
  requireBudget();
  const writer=members[r.cycle%members.length],peers=members.filter(p=>p!==writer);
  r.cycle++;r.writers.add(writer.subject);const color=r.index===0?'#242631':'#dc2626',label=r.index===0?'Чёрное перо':'Красное перо';
  await writer.page.getByRole('button',{name:label,exact:true}).click();
  await writer.page.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  const selector='[data-testid=board-preview-overlay] path';
  await Promise.all(members.map(p=>p.page.locator(selector).first().waitFor({state:'detached',timeout:10000})));
  await Promise.all(peers.map(p=>p.page.evaluate(installSplit40InkObserver,{selector,color})));
  const x=300+(r.cycle%5)*70,y=320+(r.cycle%3)*60;
  await writer.page.mouse.move(x,y);const windowStart=Date.now();await writer.page.mouse.down();const first=Date.now();
  let gate,cutoff,observedInk,inkVerified=false;
  try{
    for(let i=1;i<=16;i++){requireBudget();await writer.page.mouse.move(x+i*7,y+(i%3)*9);await wait(50);}
    gate=await waitForInkGate(peers);cutoff=Date.now();
    if(gate.failed)throw gate.failed.error;
    const observed=await Promise.all(peers.map(p=>p.page.evaluate(()=>{const s=window.__S06_INK;s.observer.disconnect();return {updates:s.updates,first:s.first,foreign:s.foreign};})));
    for(const v of observed){assert.ok(!v.foreign&&v.updates>=2&&v.first>=first);counts.browserPeerUpdates+=v.updates;timing.browserVisible.push(v.first-first);}
    inkVerified=true;
  }finally{
    await writer.page.mouse.up();
    // The existing verdict and pointer release precede any diagnostic work.
    // Every wire/editor observation is cut off at that peer's original gate.
    if(gate){
      observedInk=captureInkStep({members,writer,checks:gate.checks,first,windowStart,
        gateFinished:cutoff,gatePassed:!gate.failed,driver:[],room:r.index,cycle:r.cycle,round:rounds,
        phase:currentPhase,memberIndex:p=>p.slot,probeTimeout:1000})
        .then(step=>{inkChains.add(step);firstFrames.add(step);}).catch(()=>{inkChains.unavailable();firstFrames.unavailable();});
      if(!inkVerified)await observedInk;
    }
  }
  r.head++;counts.commits++;await settleAll([convergeBrowser(r,members),observedInk]);
}

  try{
    await gate('permit-isolation');
    for(const r of rooms){
      const student=r.members.find(p=>p.role==='student'),local=rooms.find(x=>x!==r&&x.workspaceIndex===r.workspaceIndex),foreign=rooms.find(x=>x.workspaceIndex!==r.workspaceIndex);
      await deny(student,local);await deny(student,foreign);
    }
    assert.equal(counts.denied,PROFILE.permitDenials);
    await gate('join');
    for(const r of rooms){
      if(r.kind==='protocol'){await settleAll(r.members.map(p=>connectProtocol(p,r)));await convergeProtocol(r);}
      else{for(const p of r.members)await openPage(p,r);await convergeBrowser(r);}
    }
    assert.equal(activeParticipants,participantCount);assert.equal(browser.contexts().length,PROFILE.browser);
    if(renewalCheck){
      await gate('fresh-baseline');
      const p=rooms.filter(r=>r.kind==='protocol').flatMap(r=>r.members);
      assert.equal(p.length,92);assert.ok(p.every(x=>x.session.readyFor(BURST_LEASE_MS)),'LOAD_BASELINE_NOT_FRESH');
      function totals(){return {opened:wires.protocol.opened,renew:counts.renewals,commits:counts.commits,preview:counts.previewObservations,browser:counts.browserPeerUpdates};}
      const begin=stamp();trace.startDraw(begin);
      async function drawWave(name,before){
        const t=stamp();trace.startRound(++rounds,t);
        try{
          await settleAll(rooms.map(async(r)=>{
            const browserRoom=r.kind==='browser',room=trace.startRoom(r.index,browserRoom?'browser':'protocolActive',browserRoom?'browserStroke':'prepareLease');
            r.renewalTrace=room;let ok=false;
            try{if(browserRoom)await browserStroke(r);else await protocolStroke(r,r.members,room);ok=true;}
            finally{room.finish(ok);r.renewalTrace=null;}
          }));
        }finally{trace.endBarrier();trace.endRound();}
        const after=totals(),diff=Object.fromEntries(Object.keys(after).map(k=>[k,after[k]-before[k]]));
        assert.equal(diff.commits,25,'LOAD_WAVE_WRITES');assert.ok(diff.preview>0&&diff.browser>0,'LOAD_WAVE_PREVIEW');
        await gate(name);return {phase:name,...diff,elapsedMs:Math.round(stamp()-t)};
      }
      const baseline=await drawWave('fresh-baseline-complete',totals());
      assert.equal(baseline.renew,0,'LOAD_BASELINE_RENEW');assert.equal(baseline.opened,0,'LOAD_BASELINE_SOCKETS');
      const pause=stamp(),deadline=pause+70000;
      while(p.some(x=>x.session.readyFor(BURST_LEASE_MS))){
        assert.ok(stamp()<deadline,'LOAD_RENEWAL_WINDOW');await wait(250);
      }
      assert.ok(p.every(x=>x.session.readyFor(PERMIT_HEADROOM_MS)),'LOAD_RENEWAL_CONNECTION_NOT_READY');
      const naturalWaitMs=Math.round(stamp()-pause);
      const generations=p.map(x=>x.session.generation);
      await gate('natural-renewal-wave');
      const wave=await drawWave('natural-renewal-complete',totals());
      assert.ok(p.every((x,i)=>x.session.generation===generations[i]+2),'LOAD_RENEWAL_GENERATIONS');
      assert.equal(wave.renew,92,'LOAD_RENEWAL_COUNT');assert.equal(wave.opened,276,'LOAD_RENEWAL_SOCKETS');
      assert.ok(rooms.every(r=>r.head===2),'LOAD_WAVE_REPLAY');
      assert.equal(activeParticipants,100,'LOAD_WAVE_PARTICIPANTS');
      trace.stopDraw();renewalEvidence={baseline,wave,naturalWaitMs,trace:trace.snapshot()};
    }else{
    await gate('draw');
    const began=stamp(),deadline=began+PROFILE.deadlineMs;
    while(stamp()-began<PROFILE.minSteadyMs||rounds<PROFILE.minRounds){
      assert.ok(stamp()<deadline,'Split40 steady-state deadline');
      const cycleStart=stamp();rounds++;
      const active=rooms.filter(r=>r.kind==='browser'||r.index%2===rounds%2);
      await settleAll(rooms.map(r=>r.kind==='browser'?browserStroke(r):active.includes(r)?protocolStroke(r):idleProtocol(r)));
      counts.activeRounds+=active.length;assert.equal(activeParticipants,participantCount);
      await gate('draw');
      await wait(Math.max(0,PROFILE.roundCadenceMs-(stamp()-cycleStart)));
    }
    steadyMs=stamp()-began;assert.ok(steadyMs<=PROFILE.deadlineMs&&steadyMs>=PROFILE.minSteadyMs&&rounds>=PROFILE.minRounds);
    assert.ok(rooms.every(r=>r.writers.size===4),'Every room participant must have acted as writer');
    const control=rooms.filter(r=>r.kind==='browser');assert.notEqual(control[0].hash,control[1].hash);
    await gate('leave/reconnect');
    const lost=rooms.map(r=>({r,p:r.members.at(-1),others:r.members.slice(0,-1),old:r.head}));
    await settleAll(lost.map(async({r,p})=>{if(r.kind==='browser')await closePage(p);else await closeProtocol(p);counts.leaves++;}));
    assert.equal(activeParticipants,participantCount-PROFILE.leaves);
    await settleAll(lost.map(({r,others})=>r.kind==='browser'?browserStroke(r,others):protocolStroke(r,others)));
    await settleAll(lost.map(async({r,p,old})=>{
      const t=stamp();assert.equal(r.head,old+1);
      if(r.kind==='browser'){await openPage(p,r);await convergeBrowser(r);}
      else{assert.equal(p.after,old);await connectProtocol(p,r);await convergeProtocol(r);assert.equal(p.after,r.head);}
      counts.rejoins++;timing.rejoin.push(stamp()-t);
    }));
    assert.equal(activeParticipants,participantCount);assert.equal(counts.leaves,PROFILE.leaves);assert.equal(counts.rejoins,PROFILE.rejoins);
    assert.equal(counts.commits,counts.activeRounds+rooms.length,'Each active writer and each absence write must be durable');
    }
    await gate('socket-drain');
    await settleAll(rooms.flatMap(r=>r.members.map(p=>r.kind==='browser'?closePage(p):closeProtocol(p))));
    const deadlineClose=stamp()+10000;
    while(wires.protocol.live>0&&stamp()<deadlineClose)await wait(100);
    assert.equal(activeParticipants,0);assert.equal(browser.contexts().length,0);
    assert.ok(wires.protocol.opened>0&&wires.browser.opened>0);assert.equal(wires.protocol.live,0);assert.equal(wires.protocol.closed,wires.protocol.opened);
    // Context retirement can suppress Playwright's late WS-close callback.
    // The supervisor ALSO measures zero established TCP sessions at both real
    // API listeners after browser.close and before either API is stopped.
    await gate('clients-closed');
    return {...(renewalCheck?{renewalEvidence}:{}),status:renewalCheck?'RENEWAL_DIAGNOSTIC_COMPLETE_AWAITING_HOST_DRAIN':'SPLIT'+size+'_CLIENT_PROFILE_COMPLETE_AWAITING_HOST_DRAIN',participants:participantCount,browserParticipants:PROFILE.browser,protocolParticipants:PROFILE.protocol,
      rooms:rooms.length,rounds,steadyMs:Math.round(steadyMs),peakParticipants,counts,wires,browserAccounting,serverPoolSampleCount,poolPeaks,
      timings:Object.fromEntries(Object.entries(timing).map(([k,a])=>[k,{samples:a.length,p95Ms:pct(a)}])),inkChain:inkChains.snapshot(),firstVisibleFrame:emitSplit40FirstFrame(firstFrames.snapshot())};
  }catch(error){
    if(trace){trace.stopDraw();console.log('RENEWAL_DIAGNOSTIC_FAILURE '+JSON.stringify({phase:currentPhase,trace:trace.snapshot()}));}
    const known=['Non-contiguous durable replay','Durable geometry differs or room crossed','Chromium room did not converge',
      'Unexpected or missing room preview','Unexpected permit scope','Every room participant must have acted as writer',
      'Split40 steady-state deadline','Invalid ordinary session identity','Reader admission limited'];
    const code=/^(?:PERMIT_HTTP_[0-9]{3}|LOAD_[A-Z_]{1,48}|AB_[A-Z_]{1,55})$/.test(error?.message)?error.message:
      known.includes(error?.message)?error.message.toUpperCase().replace(/ /g,'_'):
      error?.name==='TimeoutError'?'DEADLINE':error?.denied?'DENIED':'CRITERION_FAILED';
    console.log('SPLIT'+size+'_CLIENT_FAILURE '+JSON.stringify({phase:currentPhase,code,rounds,peakParticipants,online:activeParticipants,commits:counts.commits,rejoins:counts.rejoins,
      browserContexts:browser.contexts().length,serverPoolSampleCount,poolPeaks,inkChain:inkChains.snapshot(),firstVisibleFrame:emitSplit40FirstFrame(firstFrames.snapshot()),timings:Object.fromEntries(Object.entries(timing).map(([k,a])=>[k,{samples:a.length,p95Ms:pct(a)}]))}));
    throw Error('SPLIT'+size+'_'+currentPhase.toUpperCase().replace(/[^A-Z]+/g,'_')+'_'+code);
  }finally{
    await Promise.allSettled(rooms.flatMap(r=>r.members.map(p=>r.kind==='browser'?closePage(p,false):closeProtocol(p,false))));
  }
}
