// Bounded SCALE-06 profiles (40, 100, 500 and 1000 only). Real authorized isolated API/PG + SignalR + Chromium.
// This is NOT a repetition or acceptance of SCALE-05.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import os from 'node:os';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';
import {createSignalRTransport} from './editor/signalr-transport.mjs';
import {connectionPopulation,createDrawTrace} from './scale06-draw-trace.mjs';
import {createScale06Session,prepareScale06Room,settleAll} from './scale06-session.mjs';
import {createStudentLane,prepareScale1000} from './scale06-1000-setup.mjs';
import {publishWhilePeersRead} from './scale06-held-preview.mjs';
import {editorSnapshot} from './browser-probes.mjs';
import {splitRequest} from './r207-scale05-network.mjs';
import {budget40Mode,createBudgetGuard,pairSamples,poolValid,ROUND_COUNT} from './scale06-budget40.mjs';
import {createFailureEvidence,observeHttpRequest,apiRoute} from './scale06-failure-evidence.mjs';
import {createPreviewWire,installPointerProbe,installInkObserver,waitForInkGate,captureInkStep,writeInkReport,finishInkStep} from './scale06-ink-evidence.mjs';

const api=process.env.TAS_REAL_API;
assert.equal(api,'http://127.0.0.1:18081');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');
assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
const profile=process.env.TAS_SCALE05_PROFILE;
assert.ok(['scale06-40','scale06-100','scale06-500','scale06-1000'].includes(profile),'Only explicitly bounded SCALE-06 profiles are permitted');
const roomCounts=profile==='scale06-40'?[5,5]:profile==='scale06-100'?[12,13]:profile==='scale06-500'?[62,63]:[125,125];
const largeProfile=profile==='scale06-500'||profile==='scale06-1000';
const roomCount=roomCounts.reduce((a,b)=>a+b,0),participantCount=roomCount*4;
const browserCount=8,protocolCount=participantCount-browserCount;
const diagnostic=process.env.TAS_SCALE06_DIAGNOSTIC==='1',smallBudget=budget40Mode(process.env);
assert.ok(!diagnostic||profile==='scale06-500','Diagnostic is scoped to the failed 500 profile');
const inkDiagnostics=[],previewMismatches=[],diagnosticErrors=[],sessionStats={},dbSnapshots=new Map(),authSamples={publish:[],wait:[],heldRefresh:[],other:[]};
const failureEvidence=createFailureEvidence();
let diagnosticBurstMs=null,inkEvidenceObserved=0,inkEvidenceOmitted=0,inkCheckpointTail=Promise.resolve();
const inkEvidenceLimit=16;
const resultPath=smallBudget?'test-results/r207-scale06-40-budget.json':diagnostic?'test-results/r207-scale06-500-diagnostic.json':profile==='scale06-40'?'test-results/r207-scale06-first-result.json':profile==='scale06-100'?'test-results/r207-scale06-100-result.json':profile==='scale06-500'?'test-results/r207-scale06-500-result.json':'test-results/r207-scale06-1000-result.json';
assert.equal(process.env.TAS_SCALE05_SPLIT,'1');
assert.equal(process.env.TAS_BOARD_TEST_ONLY,'1');
assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
assert.match(process.env.TAS_REAL_TEST_PASSWORD,/^[a-f0-9]{48}$/);
assert.ok(!process.env.BOARD_TEST_DATABASE_URL&&!process.env.POSTGRES_PASSWORD&&!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY);

const wait=ms=>new Promise(r=>setTimeout(r,ms)), stamp=()=>performance.now();
const pct=(a,p=.95)=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]:null;
const summary=a=>({samples:a.length,p50Ms:pct(a,.5),p95Ms:pct(a),p99Ms:pct(a,.99)});
const actor=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url')).sub.replaceAll('-','');
const expires=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url')).exp*1000;
const start=stamp(),rooms=[],participants=[],errors=[],resourceSamples=[],phases=[];
const wires={protocol:{sentFrames:0,receivedFrames:0,sentBytes:0,receivedBytes:0,opened:0,closed:0,live:0,peak:0},browser:{sentFrames:0,receivedFrames:0,sentBytes:0,receivedBytes:0,opened:0,closed:0,live:0,peak:0}};
const timing={join:[],preview:[],durableAck:[],replay:[],browserVisible:[],browserConvergence:[],rejoin:[]};
const drawTrace=profile==='scale06-1000'?createDrawTrace(stamp):null;
if(drawTrace){timing.renew=[];timing.reconnectSetup=[];}
function recordConnection(p,elapsedMs){
  if(!drawTrace){timing.join.push(elapsedMs);return;}
  const kind=connectionPopulation(p.online===true,p.connectedBefore===true);
  // join is a compatibility alias for initialJoin only in this measured profile.
  timing[kind==='initialJoin'?'join':kind].push(elapsedMs);
}
const counts={heldPreviewRefreshes:0,activeRounds:0,idleRoomChecks:0,denied:0,leaves:0,rejoins:0,previewObservations:0,durableObservations:0,browserPeerUpdates:0,commits:0};
const serverTiming={maxThreadPoolPending:null,maxManagedBytes:null,maxGen0:null,maxGen1:null,maxGen2:null,maxPreviewConnectionLimit:null,maxPreviewConnections:null,maxPreviewRooms:null};
const pendingBySecond=new Map(), browserAccounting={contextsClosed:0,closeEventsBeforeContextRetirement:0,retiredWithoutCloseEvent:0,lateCloseEvents:0};
let currentPhase='setup',lastStudentLogin=-Infinity,loginTail=Promise.resolve(),relayCleanup=null;
const studentLane=profile==='scale06-1000'?createStudentLane({stamp,wait,phase:()=>currentPhase}):null;
const receivedAt=new WeakMap(),identityWindows=[];
let firstReceipt=null;
function recordIdentityWindow(round){
  const students=participants.filter(p=>p.role==='student'),at=stamp(),utc=Date.now();
  identityWindows.push({round,firstReceiptAgeMs:Math.round(at-firstReceipt),
    oldestReceiptAgeMs:Math.round(at-Math.min(...students.map(p=>receivedAt.get(p)))),
    minRemainingMs:Math.min(...students.map(p=>expires(p.token)-utc))});
}
// Setup uses the existing test-session policy; it is not an authentication stress test.
// Serialize synthetic student logins conservatively; do not retry rejected authentication.
function studentLogin(fn,signal){
  if(studentLane)return studentLane.enqueue(fn,signal);
  if(!largeProfile){signal?.throwIfAborted();return fn();}
  const next=loginTail.then(async()=>{signal?.throwIfAborted();await wait(Math.max(0,800-(stamp()-lastStudentLogin)));signal?.throwIfAborted();lastStudentLogin=stamp();return fn();});
  loginTail=next.catch(()=>{});return next;
}
let browser,site,rounds=0,steadyMs=0,peakParticipants=0,activeParticipants=0;
const budgetGuard=createBudgetGuard(),budgetEvidence={stop:null,baseline:null,rounds:[],after:null,afterExit:null,polls:[],pollOmitted:0};
const pgBudgetSamples=new Map();let budgetPollPromise=null,budgetMonitor=null,budgetMonitorDone=false,lastPoolAt=null;
function requireBudget(){if(smallBudget)budgetGuard.check();}
async function budgetRead(){
  if(!smallBudget)return null;
  if(!budgetPollPromise)budgetPollPromise=(async()=>{
    try{
      const v=await splitRequest('budget');budgetGuard.observe(v.latest,v.serverAt);
      if(v.stop)budgetGuard.fail(v.stop);
      const p=v.latest?.pg;
      if(p&&Number.isSafeInteger(p.sampleAt))pgBudgetSamples.set(p.sampleAt,p);
      if(budgetEvidence.polls.length<1000)budgetEvidence.polls.push({serverAt:v.serverAt,pgAt:p?.sampleAt??null,stop:v.stop});
      else{budgetEvidence.pollOmitted++;budgetGuard.fail('poll-cap');}
      return {serverAt:v.serverAt,pgAt:p?.sampleAt??null};
    }catch{budgetGuard.fail('budget-observation-unavailable');return null;}
  })().finally(()=>{budgetPollPromise=null;});
  const result=await budgetPollPromise;requireBudget();return result;
}
async function budgetBoundary(){
  const r=rooms.find(x=>x.kind==='protocol');
  await previewRead(r.members[0],r,null);
  const at=lastPoolAt,observed=await budgetRead();
  const pairs=pairSamples([...dbSnapshots.values()],[...pgBudgetSamples.values()],at,at);
  if(!observed||!pairs.length){budgetGuard.fail('unpaired-boundary');requireBudget();}
  return {...pairs[0],serverAt:observed.serverAt};
}
function verifyRoundBudget(mark){
  const pairs=pairSamples([...dbSnapshots.values()],[...pgBudgetSamples.values()],mark.startAt,mark.endAt);
  if(!pairs.length){budgetGuard.fail('unpaired-round');requireBudget();}
  return pairs;
}
const eventLoop=monitorEventLoopDelay({resolution:20});eventLoop.enable();
const encoder=new TextEncoder(),decoder=new TextDecoder();
function meter(w,dir,payload){const n=typeof payload==='string'?Buffer.byteLength(payload):payload?.byteLength??payload?.size??0;w[dir+'Frames']++;w[dir+'Bytes']+=n;}
function opened(w){w.opened++;w.live++;w.peak=Math.max(w.peak,w.live);}
function closed(w){w.closed++;w.live--;}
class CountedSocket extends WebSocket {
  constructor(url){super(url);let didOpen=false;this.addEventListener('open',()=>{didOpen=true;opened(wires.protocol);});this.addEventListener('close',()=>{if(didOpen)closed(wires.protocol);});this.addEventListener('message',e=>meter(wires.protocol,'received',e.data));}
  send(data){meter(wires.protocol,'sent',data);return super.send(data);}
}
const failureScope=(p,r)=>({phase:currentPhase,room:r?.index,member:r?.members.indexOf(p),after:p?.after});
async function request(path,token,body,expected=200,signal,context=failureScope()){
  requireBudget();
  return observeHttpRequest({evidence:failureEvidence,context,route:apiRoute(path),expected:[expected],
    fetchResponse:()=>fetch(api+'/api/v1/'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)}),
    consume:async res=>{const s=await res.text();return s?JSON.parse(s):null;}});
}
async function login(p,signal){
  if(p.refresh)return p.refresh;
  p.refresh=(async()=>{
    const data=p.role==='teacher'?{workspace:p.workspace,email:p.email,password:process.env.TAS_REAL_TEST_PASSWORD}:{workspace:p.workspace,code:p.code};
    const invoke=()=>request(p.role+'-sessions',null,data,200,signal,failureScope(p));
    const r=await (p.role==='student'?studentLogin(invoke,signal):invoke());
    if(p.subject)assert.equal(actor(r.accessToken),p.subject);
    p.token=r.accessToken;p.subject=actor(p.token);
    if(studentLane&&p.role==='student'){const at=stamp();receivedAt.set(p,at);firstReceipt??=at;}
    return p.token;
  })().finally(()=>{p.refresh=null;});
  return p.refresh;
}
async function token(p,minimumMs=30000,signal){
  signal?.throwIfAborted();
  const value=p.token&&expires(p.token)>Date.now()+minimumMs?p.token:await login(p,signal);
  signal?.throwIfAborted();
  assert.ok(expires(value)>Date.now()+minimumMs,'Authenticated session has insufficient remaining lifetime');
  return value;
}
const permitPath=(p,r)=>p.role+'/board-prototype/lessons/'+r.lesson+'/permit';
async function issueProtocolPermit(p,r,identity,signal){
  const v=await request(permitPath(p,r),identity.token,{},200,signal,failureScope(p,r));
  assert.equal(v.workspace,r.scope.workspace);assert.equal(v.board,r.scope.board);
  assert.equal(v.role,'editor');assert.equal(v.keyVersion,1);
  assert.ok(v.sceneKey&&Buffer.from(v.sceneKey,'base64').length===32);
  return v;
}
async function deny(p,r){
  requireBudget();
  const value=await token(p);
  await observeHttpRequest({evidence:failureEvidence,context:failureScope(p,r),route:apiRoute(permitPath(p,r)),expected:[403,404],
    fetchResponse:()=>fetch(api+'/api/v1/'+permitPath(p,r),{method:'POST',headers:{Authorization:'Bearer '+value,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(10000)}),
    consume:res=>res.body?.cancel()});
  counts.denied++;
}
async function phase(name,fn){if(smallBudget&&name!=='orderly participant exit and bounded socket cleanup')await budgetRead();currentPhase=name;const t=stamp();await fn();phases.push({name,ms:Math.round(stamp()-t),status:'PASS'});console.log('PASS SCALE06: '+name);}
async function sample(){
  const server=await splitRequest('metrics');
  assert.ok(server.host?.cores&&Array.isArray(server.stats)&&server.stats.length>=2&&server.pg);
  const local=await Promise.all(['/proc/pressure/cpu','/proc/pressure/memory','/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory.max','/sys/fs/cgroup/cpu.stat'].map(p=>readFile(p,'utf8').catch(()=>null)));
  resourceSamples.push({elapsedMs:Math.round(stamp()-start),participants:activeParticipants,host:{cores:os.availableParallelism(),memoryBytes:os.totalmem()},node:process.memoryUsage(),nodeCpu:process.cpuUsage(),browserContexts:browser?.contexts().length??0,local,server:{host:server.host,stats:server.stats,pg:server.pg}});
}
function trackServer(result,kind='other'){
  const t=result?.timing;
  if(!t)return;
  // Retain bounded numeric pool/authorization telemetry during the larger
  // profiles without enabling per-browser diagnostic tracing or changing workload.
  if(largeProfile||smallBudget){
    const row=Object.fromEntries(['authorizationMs','policyMs','modeRevisionMs','resourceAccessMs','admissionMs','admissionQueued','threadPoolPending'].filter(k=>Number.isFinite(t[k])).map(k=>[k,t[k]]));
    const a=authSamples[kind]??authSamples.other;if(a.length<12000)a.push({phase:currentPhase,at:Date.now(),...row});
    const d=t.db;if(smallBudget&&poolValid(d))lastPoolAt=d.at;
    if(Number.isFinite(d?.at)&&dbSnapshots.size<1200&&!dbSnapshots.has(d.at)){
      const sample=Object.fromEntries(['at','operationCount','failed','pending','pendingPeak','timeouts','executing','poolUsed','poolIdle','poolMax','poolUsedMeasurements','poolIdleMeasurements','poolMaxMeasurements'].filter(k=>Number.isFinite(d[k])).map(k=>[k,d[k]]));
      for(const k of ['bucketUpperMs','bucketCounts'])if(Array.isArray(d[k])&&d[k].length<=32&&d[k].every(Number.isFinite))sample[k]=d[k];
      dbSnapshots.set(d.at,sample);
    }
  }
  if(Number.isFinite(t.threadPoolPending)){
    const second=Math.floor((stamp()-start)/1000),key=currentPhase+'|'+second;
    const b=pendingBySecond.get(key)??{phase:currentPhase,second,samples:0,nonzero:0,sum:0,max:0};
    b.samples++;b.nonzero+=Number(t.threadPoolPending>0);b.sum+=t.threadPoolPending;b.max=Math.max(b.max,t.threadPoolPending);pendingBySecond.set(key,b);
  }
  for(const [key,name] of [['threadPoolPending','maxThreadPoolPending'],['managedBytes','maxManagedBytes'],['gen0','maxGen0'],['gen1','maxGen1'],['gen2','maxGen2'],['previewConnectionLimit','maxPreviewConnectionLimit'],['previewPeakConnections','maxPreviewConnections'],['previewPeakRooms','maxPreviewRooms']]){
    if(Number.isFinite(t[key]))serverTiming[name]=Math.max(serverTiming[name]??0,t[key]);
  }
}
function connectCount(delta){activeParticipants+=delta;assert.ok(activeParticipants>=0&&activeParticipants<=participantCount);peakParticipants=Math.max(peakParticipants,activeParticipants);}
function sessionEvent(r,p,event){
  const key=currentPhase+'|'+event.operation;
  const stats=sessionStats[key]??{ok:0,failed:0,renewed:0,maxElapsedMs:0,minDispatchTtlMs:null};
  stats[event.ok?'ok':'failed']++;stats.renewed+=Number(event.renewed===true);
  stats.maxElapsedMs=Math.max(stats.maxElapsedMs,event.elapsedMs??0);
  if(Number.isFinite(event.dispatchTtlMs))stats.minDispatchTtlMs=Math.min(stats.minDispatchTtlMs??Infinity,event.dispatchTtlMs);
  sessionStats[key]=stats;
  if(!event.ok){
    failureEvidence.recordOperation(failureScope(p,r),event);
  }
}
async function openProtocolTransport(v,signal){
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
        renewalStarted=stamp();renewalTrace=r.drawTrace?.startRenew()??null;
        const value=await token(p,minimum,signal);
        return {token:value,subject:actor(value),expiresAt:expires(value)};
      },
      issuePermit:(identity,signal)=>{renewalTrace?.step('permit');return issueProtocolPermit(p,r,identity,signal);},
      openTransport:drawTrace?((v,signal)=>{renewalTrace?.step('openTransport');return openProtocolTransport(v,signal);}):openProtocolTransport,
      onEvent:event=>{
        if(event.operation==='renew'){
          if(event.ok)recordConnection(p,stamp()-renewalStarted);
          renewalTrace?.finish(event.ok);renewalTrace=null;
        }
        sessionEvent(r,p,event);
      }
    });
  }
  await p.session.connect();p.online=true;if(drawTrace)p.connectedBefore=true;connectCount(1);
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
async function previewRead(p,r,stroke,sequence,geometry,lease,hold){
  const t=stamp();const v=await p.session.request('preview:wait',{after:-1},{lease});trackServer(v,'wait');
  assert.equal(v.participants?.limited,false,'Reader admission limited');
  const frames=v.previews??[];
  if(frames.length!==(stroke?1:0)&&previewMismatches.length<8){
    const time=reply=>({enteredAt:reply?.timing?.enteredAt??null,completedAt:reply?.timing?.completedAt??null,
      admissionMs:reply?.timing?.admissionMs??null,authorizationMs:reply?.timing?.authorizationMs??null});
    previewMismatches.push({room:r.index,member:r.members.indexOf(p),seq:stroke?sequence:null,expected:stroke?1:0,
      observed:frames.length,revision:v.revision,leased:lease!==undefined,generationUnchanged:lease===undefined?null:lease===p.session.generation,
      readerMs:Math.round(stamp()-t),refreshAcks:hold?.refreshAcks??0,
      initialPublish:time(hold?.initial),lastRefresh:time(hold?.lastRefresh),read:time(v)});
  }
  assert.equal(frames.length,stroke?1:0,`Unexpected or missing room preview room=${r.index} member=${r.members.indexOf(p)} seq=${stroke?sequence:'clear'} revision=${v.revision??'unknown'}`);
  if(stroke){const f=frames[0];assert.equal(f.strokeId,stroke);assert.equal(f.sequence,sequence);
    const aad='tas-board-preview:v1:'+r.scope.workspace+':'+r.scope.board+':'+stroke+':'+sequence;
    assert.deepEqual(await decrypt(p,f,aad),geometry,'Preview geometry or scope mismatch');counts.previewObservations++;timing.preview.push(stamp()-t);}
}
function geometry(r,stroke){
  return {id:stroke,type:'freedraw',x:200+r.index*3,y:200+r.cycle*5,width:90,height:25,angle:0,strokeColor:'#15803d',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:2,strokeStyle:'solid',roughness:0,opacity:100,groupIds:[],frameId:null,roundness:null,seed:r.cycle+1,version:1,versionNonce:r.cycle+1,isDeleted:false,boundElements:null,updated:Date.now(),link:null,locked:false,points:[[0,0],[30,10],[60,5],[90,25]],pressures:[],simulatePressure:true,lastCommittedPoint:null,index:null};
}
async function protocolStroke(r,members=r.members,trace){
  requireBudget();
  const lease=await prepareScale06Room(members.map(p=>p.session));
  trace?.step('livePreview');
  const writer=members[r.cycle%members.length],peers=members.filter(p=>p!==writer);
  r.cycle++;r.writers.add(writer.subject);
  const stroke=randomUUID(),element=geometry(r,stroke);
  for(let seq=1;seq<=3;seq++){
    requireBudget();
    const body={points:element.points.slice(0,seq+1),color:element.strokeColor,width:2,opacity:100,elementId:element.id};
    const aad='tas-board-preview:v1:'+r.scope.workspace+':'+r.scope.board+':'+stroke+':'+seq;
    const frame={strokeId:stroke,sequence:seq,...await encrypt(writer,body,aad)};
    const hold={initial:null,lastRefresh:null,refreshAcks:0};
    await publishWhilePeersRead({frame,
      publish:async(held,refresh,remainingMs)=>{
        const reply=await writer.session.request('preview:publish',held,{lease:lease.get(writer.session),
          ...(refresh?{heldDeadlineMs:Date.now()+remainingMs}:{})});
        assert.equal(reply.limited??false,false,'Writer admission limited');
        if(refresh){hold.refreshAcks++;hold.lastRefresh=reply;counts.heldPreviewRefreshes++;trackServer(reply,'heldRefresh');}
        else {hold.initial=reply;trackServer(reply,'publish');}
      },
      readAll:()=>settleAll(peers.map(p=>previewRead(p,r,stroke,seq,body,lease.get(p.session),hold)))
    });
  }
  requireBudget();
  trace?.step('commit');
  const messageId=randomUUID(),payload={messageId,...await encrypt(writer,{elements:[element],attachments:[]}),fileIds:[]};
  const t=stamp(),ack=await writer.session.request('submit',payload,{lease:lease.get(writer.session)});
  assert.equal(ack.messageId,messageId);assert.equal(ack.seq,r.head+1);timing.durableAck.push(stamp()-t);
  r.head=ack.seq;r.expected.set(ack.seq,element);counts.commits++;
  trace?.step('clearPreview');
  await writer.session.request('preview:publish',null,{lease:lease.get(writer.session)});
  await settleAll(peers.map(p=>previewRead(p,r,null,undefined,undefined,lease.get(p.session))));
  trace?.step('replay');await convergeProtocol(r,members);
}
async function idleProtocol(r,trace){
  requireBudget();
  await settleAll(r.members.map(p=>previewRead(p,r,null)));
  trace?.step('replay');await convergeProtocol(r);counts.idleRoomChecks++;
}
async function openPage(p,r,count=true){
  requireBudget();
  const t=stamp();const context=await browser.newContext({viewport:{width:1100,height:800}});
  p.context=context;p.previewWire=createPreviewWire();const observedSockets=new Set();p.observedSockets=observedSockets;await context.route('**/*',route=>{
    const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();
  });
  const page=await context.newPage();p.page=page;
  page.on('pageerror',()=>errors.push('Chromium page error'));page.on('crash',()=>errors.push('Chromium crash'));
  page.on('response',response=>{
    const url=new URL(response.url());
    if(url.origin!==api||response.request().method()!=='POST'||!url.pathname.startsWith('/api/v1/'))return;
    const route=apiRoute(url.pathname.slice('/api/v1/'.length));
    if(!['student-permit','teacher-permit'].includes(route)||response.status()===200)return;
    failureEvidence.recordHttp({context:failureScope(p,r),source:'browser-permit',route,stage:'response-status',
      status:response.status(),headers:response.headers(),kind:'unexpected-status'});
  });
  page.on('websocket',ws=>{
    const u=new URL(ws.url());if(u.pathname!=='/hubs/board-rt01'||u.hostname!=='127.0.0.1'||u.search||u.hash){errors.push('Unexpected websocket endpoint');return;}
    opened(wires.browser);const record={closed:false,retired:false};observedSockets.add(record);
    ws.on('close',()=>{if(record.closed)return;record.closed=true;closed(wires.browser);if(record.retired)browserAccounting.lateCloseEvents++;});
    p.previewWire.attach(ws,(v,target)=>{if(diagnostic||smallBudget)trackServer(v,target==='PublishPreview'?'publish':target==='WaitPreview'?'wait':'other');});
    ws.on('framesent',({payload})=>meter(wires.browser,'sent',payload));ws.on('framereceived',({payload})=>meter(wires.browser,'received',payload));
  });
  await page.exposeFunction('__BOARD_SESSION_TOKEN',()=>token(p));
  await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:api,transport:'signalr',metrics:true,sessionProvider:true,session:{apiBase:api,accessToken:await token(p),role:p.role,lessonId:r.lesson}});
  await page.addInitScript(installPointerProbe);
  await page.goto('http://127.0.0.1:8768',{timeout:90000});
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено',null,{timeout:90000});
  if(count)connectCount(1);recordConnection(p,stamp()-t);if(drawTrace)p.connectedBefore=true;
}
async function closePage(p,count=true){if(!p.context)return;await p.context.close();browserAccounting.contextsClosed++;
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
async function browserStroke(r,members=r.members,trace){
  requireBudget();
  const writer=members[r.cycle%members.length],peers=members.filter(p=>p!==writer);
  r.cycle++;r.writers.add(writer.subject);const color=r.index===0?'#242631':'#dc2626',label=r.index===0?'Чёрное перо':'Красное перо';
  await writer.page.getByRole('button',{name:label,exact:true}).click();
  await writer.page.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  const selector='[data-testid=board-preview-overlay] path';
  await Promise.all(members.map(p=>p.page.locator(selector).first().waitFor({state:'detached',timeout:10000})));
  await Promise.all(peers.map(p=>p.page.evaluate(installInkObserver,{selector,color})));
  const x=300+(r.cycle%5)*70,y=320+(r.cycle%3)*60;
  const driver=[];let gateStarted=null,gateFinished=null,gatePassed=false,checks=[],strokeFailed=false;
  trace?.step('input');await writer.page.mouse.move(x,y);const windowStart=Date.now();await writer.page.mouse.down();const first=Date.now();
  try{
    for(let i=1;i<=16;i++){requireBudget();const at=Date.now();await writer.page.mouse.move(x+i*7,y+(i%3)*9);driver.push({at,done:Date.now(),index:i});await wait(50);}
    trace?.step('visibleGate');gateStarted=Date.now();
    const gate=await waitForInkGate(peers);checks=gate.checks;
    gateFinished=Date.now();
    if(gate.failed)throw gate.failed.error;
    gatePassed=true;
    const observed=await Promise.all(peers.map(p=>p.page.evaluate(()=>{const s=window.__S06_INK;s.observer.disconnect();return {updates:s.updates,first:s.first,foreign:s.foreign};})));
    for(const v of observed){assert.ok(!v.foreign&&v.updates>=2&&v.first>=first);counts.browserPeerUpdates+=v.updates;timing.browserVisible.push(v.first-first);}
  }catch(error){strokeFailed=true;throw error;}
  finally{
    trace?.step('release');await finishInkStep({failed:strokeFailed,captureSuccess:diagnostic,
      capture:async()=>{
        inkEvidenceObserved++;
        if(inkDiagnostics.length>=inkEvidenceLimit){inkEvidenceOmitted++;return;}
        try{inkDiagnostics.push(await captureInkStep({members,writer,checks,first,windowStart,gateStarted,gateFinished,gatePassed,driver,room:r.index,cycle:r.cycle,round:rounds,phase:currentPhase,memberIndex:p=>r.members.indexOf(p)}));}
        catch(error){inkEvidenceOmitted++;throw error;}
      },
      checkpoint:async()=>{
        // Serialize simultaneous rooms. A partial checkpoint never masquerades
        // as a final PASS, even when later cleanup cannot complete.
        const checkpoint=()=>writeInkReport(resultPath,{status:'FAIL',partial:true,scope:`SCALE-06 ${participantCount} participants only; no SCALE-05 or release acceptance`,diagnostic,inkDiagnostics,inkEvidence:{observed:inkEvidenceObserved,retained:inkDiagnostics.length,omitted:inkEvidenceOmitted,limit:inkEvidenceLimit},failureEvidence:failureEvidence.snapshot(),failure:{name:'InkStepFailure',message:'See per-recipient gate evidence'}});
        const pending=inkCheckpointTail.then(checkpoint);inkCheckpointTail=pending.catch(()=>{});await pending;
      },
      release:()=>writer.page.mouse.up(),
      onEvidenceError:kind=>diagnosticErrors.push('Ink evidence: '+kind)
    });
  }
  r.head++;counts.commits++;trace?.step('convergence');await convergeBrowser(r,members);
}
// The outer settleAll still waits for all rooms and propagates the same failure.
async function measuredRoom(r,active){
  const kind=r.kind==='browser'?'browser':active?'protocolActive':'protocolIdle';
  const trace=drawTrace.startRoom(r.index,kind,kind==='browser'?'prepareInput':active?'prepareLease':'idlePreview');
  r.drawTrace=trace;let ok=false;
  try{
    if(kind==='browser')await browserStroke(r,r.members,trace);
    else if(active)await protocolStroke(r,r.members,trace);
    else await idleProtocol(r,trace);
    ok=true;
  }finally{trace.finish(ok);r.drawTrace=null;}
}
async function createRooms(){
  for(const [sideIndex,side] of ['north','south'].entries()){
    const workspace='tas-calendar-'+side,teacher={role:'teacher',workspace,email:'calendar-'+side+'@example.invalid'};
    await login(teacher);participants.push(teacher);
    const [program]=await request('teacher/programs',await token(teacher));
    const students=[];
    for(let i=0;i<roomCounts[sideIndex]*4-1;i++){
      const s=await request('teacher/students',await token(teacher),{requestId:randomUUID(),programId:program.id,studentName:'Scale06 synthetic '+side+' '+i},201);
      const p={role:'student',workspace,code:s.inviteCode,membershipId:s.membershipId,after:0,seen:new Map()};
      if(!studentLane)await login(p);
      students.push(p);participants.push(p);
    }
    for(let j=0;j<roomCounts[sideIndex];j++){
      const members=j===0?[teacher,...students.slice(0,3)]:students.slice(3+(j-1)*4,3+j*4);
      assert.equal(members.length,4);
      const pupils=members.filter(p=>p.role==='student'),group=await request('teacher/groups',await token(teacher),{requestId:randomUUID(),title:'Scale06 room '+side+' '+j,memberIds:pupils.map(p=>p.membershipId),durationMinutes:60},201);
      const lesson=await request('teacher/lessons',await token(teacher),{requestId:randomUUID(),title:'Scale06 room '+side+' '+j,lessonAt:new Date(Date.UTC(2026,10,17,6+j)).toISOString(),groupClassId:group.id,participants:pupils.map(p=>({membershipId:p.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201);
      const id=lesson.id??lesson.lessonId;assert.match(id,/^[0-9a-f-]{36}$/i);
      const v=await request('teacher/board-prototype/lessons/'+id+'/permit',await token(teacher),{});
      rooms.push({index:rooms.length,workspaceIndex:sideIndex,kind:j===0?'browser':'protocol',lesson:id,scope:{workspace:v.workspace,board:v.board},members,expected:new Map(),head:0,cycle:0,writers:new Set()});
    }
  }
  assert.equal(participants.length,participantCount);
  if(!studentLane)assert.equal(new Set(participants.map(p=>p.subject)).size,participantCount);
  assert.equal(rooms.length,roomCount);assert.equal(new Set(rooms.map(r=>r.scope.workspace+'/'+r.scope.board)).size,roomCount);
  assert.equal(rooms.filter(r=>r.kind==='browser').length,2);
}
let status='FAIL',failure=null;
try{
  if(smallBudget){await budgetRead();budgetMonitor=(async()=>{while(!budgetMonitorDone){await wait(1000);if(budgetMonitorDone)break;try{await budgetRead();}catch{break;}}})();}
  await phase(studentLane?'create 250 distinct four-person rooms and both rosters':`${participantCount} unique authenticated identities and ${roomCount} distinct four-person rooms`,createRooms);
  async function checkRoom(r){
    const student=r.members.find(p=>p.role==='student');
    const local=rooms.find(x=>x!==r&&x.workspaceIndex===r.workspaceIndex),foreign=rooms.find(x=>x.workspaceIndex!==r.workspaceIndex);
    await deny(student,local);await deny(student,foreign);
  }
  if(!studentLane)await phase('same-workspace and cross-workspace permit isolation',async()=>{
    for(const r of rooms)await checkRoom(r);
  });
  const cwd=process.cwd();process.chdir(new URL('.',import.meta.url).pathname);
  try{await build({logLevel:'warn'});site=await preview({logLevel:'warn',preview:{host:'127.0.0.1',port:8768,strictPort:true}});}finally{process.chdir(cwd);}
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  function checkOpening(){
    if(!studentLane)return;
    assert.deepEqual(errors,[]);
    assert.equal(failureEvidence.snapshot().http.observed,0,'Unexpected isolated HTTP failure during setup');
  }
  async function joinRoom(r){
    checkOpening();
    if(r.kind==='protocol'){await settleAll(r.members.map(p=>connectProtocol(p,r)));await convergeProtocol(r);}
    else{for(const p of r.members)await openPage(p,r);await convergeBrowser(r);}
  }
  function verifyJoined(){
    checkOpening();
    if(studentLane)assert.ok(rooms.filter(r=>r.kind==='browser').every(r=>r.members.every(p=>p.page&&!p.page.isClosed())));
    assert.equal(activeParticipants,participantCount);assert.equal(browser.contexts().length,browserCount);
  }
  if(studentLane)await prepareScale1000({rooms,participants,login,checkRoom,denied:()=>counts.denied,joinRoom,verifyJoined,phase});
  else await phase(`join ${protocolCount} real protocol clients and ${browserCount} Chromium editors`,async()=>{
    for(const r of rooms)await joinRoom(r);
    verifyJoined();
  });
  await sample();
  if(smallBudget){
    await phase('mixed active and idle rooms with simultaneous real drawing',async()=>{
      budgetEvidence.baseline=await budgetBoundary();
      const began=stamp(),deadline=began+120000;
      // Original 40 topology and ten-second cadence. Short observation, not
      // full capacity acceptance. No forced permit expiry or retries.
      for(let index=0;index<ROUND_COUNT;index++){
        requireBudget();assert.ok(stamp()<deadline,'Short budget scenario exceeded bound');
        const cycleStart=stamp(),before=await budgetRead();rounds++;
        const mark={round:rounds,startAt:before.serverAt};budgetEvidence.rounds.push(mark);
        const active=rooms.filter(r=>r.kind==='browser'||(r.index%2===rounds%2));
        await settleAll(rooms.map(r=>r.kind==='browser'?browserStroke(r):active.includes(r)?protocolStroke(r):idleProtocol(r)));
        counts.activeRounds+=active.length;assert.equal(activeParticipants,participantCount);
        const end=await budgetRead();mark.endAt=end.serverAt;mark.pairs=verifyRoundBudget(mark);
        assert.deepEqual(errors,[]);assert.equal(failureEvidence.snapshot().http.observed,0,'Unexpected HTTP failure');
        await wait(Math.max(0,10000-(stamp()-cycleStart)));
      }
      steadyMs=stamp()-began;requireBudget();
      assert.ok(rooms.every(r=>r.writers.size===4),'Every room participant must have acted as writer');
      assert.notEqual(rooms.filter(r=>r.kind==='browser')[0].hash,rooms.filter(r=>r.kind==='browser')[1].hash);
      assert.ok(sessionStats['mixed active and idle rooms with simultaneous real drawing|renew']?.ok>0,'No normal permit renewal observed');
      budgetEvidence.after=await budgetBoundary();
    });
  }else if(diagnostic){
    await phase('single targeted reproduction of original first mixed round',async()=>{
      const began=stamp();rounds=1;
      const active=rooms.filter(r=>r.kind==='browser'||(r.index%2===rounds%2));
      // One snapshot during the burst; its instrumentation overhead is recorded.
      const resourceProbe=(async()=>{await wait(1000);try{await sample();}catch(e){diagnosticErrors.push('during-burst resource snapshot unavailable: '+String(e.message).slice(0,200));}})();
      const settled=await Promise.allSettled(rooms.map(r=>r.kind==='browser'?browserStroke(r):active.includes(r)?protocolStroke(r):idleProtocol(r)));
      diagnosticBurstMs=stamp()-began;
      await resourceProbe;
      const failed=settled.map((q,i)=>q.status==='rejected'?{room:rooms[i].index,name:q.reason?.name??'Error',message:String(q.reason?.message??'').slice(0,160)}:null).filter(Boolean);
      diagnosticErrors.push(...failed);
      assert.equal(activeParticipants,participantCount);
      assert.deepEqual(errors,[]);
      if(failed.length)throw Error('Targeted first-round failure: '+failed.map(x=>x.room).join(','));
      counts.activeRounds+=active.length;
    });
  }else{
  await phase('mixed active and idle rooms with simultaneous real drawing',async()=>{
    if(studentLane)verifyJoined();
    const began=stamp(),deadline=began+240000;
    drawTrace?.startDraw(began);
    try{
    while(stamp()-began<180000||rounds<8){
      assert.ok(stamp()<deadline,'First-profile workload exceeded bounded time');
      const cycleStart=stamp();rounds++;
      const active=rooms.filter(r=>r.kind==='browser'||(r.index%2===rounds%2));
      if(drawTrace){
        if(rounds===1||rounds===8)recordIdentityWindow(rounds);
        drawTrace.startRound(rounds,cycleStart);
        try{await settleAll(rooms.map(r=>measuredRoom(r,active.includes(r))));}
        finally{drawTrace.endBarrier();}
      }else await settleAll(rooms.map(r=>r.kind==='browser'?browserStroke(r):active.includes(r)?protocolStroke(r):idleProtocol(r)));
      counts.activeRounds+=active.length;assert.equal(activeParticipants,participantCount);
      if(rounds%3===0)await sample();
      await wait(Math.max(0,10000-(stamp()-cycleStart)));
      drawTrace?.endRound();
    }
    steadyMs=stamp()-began;
    assert.ok(steadyMs>=180000&&rounds>=8);
    assert.ok(rooms.every(r=>r.writers.size===4),'Every room participant must have acted as writer');
    const control=rooms.filter(r=>r.kind==='browser');assert.notEqual(control[0].hash,control[1].hash);
    assert.deepEqual(errors,[]);
    }finally{drawTrace?.stopDraw();}
  });
  await phase('leave, writes while absent, reconnect and exact durable catch-up',async()=>{
    const lost=rooms.map(r=>({r,p:r.members.at(-1),others:r.members.slice(0,-1),old:r.head}));
    await Promise.all(lost.map(async({r,p})=>{if(r.kind==='browser')await closePage(p);else await closeProtocol(p);counts.leaves++;}));
    assert.equal(activeParticipants,participantCount-roomCount);
    await settleAll(lost.map(({r,others})=>r.kind==='browser'?browserStroke(r,others):protocolStroke(r,others)));
    await settleAll(lost.map(async({r,p,old})=>{
      const t=stamp();assert.equal(r.head,old+1);
      if(r.kind==='browser'){await openPage(p,r);await convergeBrowser(r);}
      else{assert.equal(p.after,old);await connectProtocol(p,r);await convergeProtocol(r);assert.equal(p.after,r.head);}
      counts.rejoins++;timing.rejoin.push(stamp()-t);
    }));
    assert.equal(activeParticipants,participantCount);assert.equal(counts.leaves,roomCount);assert.equal(counts.rejoins,roomCount);
    assert.deepEqual(errors,[]);
  });
  }
  await sample();
  await phase('orderly participant exit and bounded socket cleanup',async()=>{
    await Promise.all(rooms.flatMap(r=>r.members.map(p=>r.kind==='browser'?closePage(p):closeProtocol(p))));
    assert.equal(activeParticipants,0);assert.equal(browser.contexts().length,0);
    const deadline=stamp()+10000;while(wires.protocol.live>0&&stamp()<deadline)await wait(100);
    assert.equal(wires.protocol.live,0);
    if(largeProfile||smallBudget){
      const end=stamp()+10000;
      do{const m=await splitRequest('metrics');relayCleanup=m.relay;if(relayCleanup?.live===0)break;await wait(250);}while(stamp()<end);
      assert.ok(relayCleanup&&relayCleanup.opened>0,'Missing server relay socket evidence');
      assert.equal(relayCleanup.live,0,'Server relay still has upgraded connections');
      assert.equal(relayCleanup.opened,relayCleanup.closed,'Server relay connection accounting differs');
    }
  });
  await sample();if(smallBudget){await wait(1100);budgetEvidence.afterExit=await budgetRead();requireBudget();assert.equal(budgetEvidence.pollOmitted,0);}
  if(diagnostic)assert.deepEqual(diagnosticErrors,[],'Required diagnostic evidence incomplete');
  if(profile==='scale06-1000'){
    await studentLane.close();studentLane.verify();
    assert.equal(failureEvidence.snapshot().http.observed,0,'Unexpected isolated HTTP failure');
    assert.equal(serverTiming.maxPreviewConnectionLimit,2048,'Expected explicit isolated 1000 fixture capacity');
    assert.ok(serverTiming.maxPreviewConnections>0&&serverTiming.maxPreviewConnections<=2048,'Missing or out-of-bound preview peak');
    assert.ok(serverTiming.maxPreviewRooms>0&&serverTiming.maxPreviewRooms<=512,'Missing or out-of-bound room peak');
    assert.ok(dbSnapshots.size>0,'Missing required DB pool observations');
  }
  status=smallBudget?'PASS_BUDGET_40':diagnostic?'PASS_TARGETED_REPRO_ONLY':profile==='scale06-40'?'PASS_FIRST_PROFILE':profile==='scale06-100'?'PASS_100_PROFILE':profile==='scale06-500'?'PASS_500_PROFILE':'PASS_1000_PROFILE';
}catch(e){failure={name:e.name,message:String(e.message).slice(0,240)};throw e;}
finally{
  budgetMonitorDone=true;await budgetMonitor;
  if(smallBudget){
    budgetEvidence.stop=budgetGuard.stop;
    // Keep an explicit incomplete checkpoint before context teardown.
    await writeInkReport(resultPath,{status:'FAIL',partial:true,smallBudget:true,budgetEvidence,dbSnapshots:[...dbSnapshots.values()],failureEvidence:failureEvidence.snapshot(),failure,inkDiagnostics});
  }
  await Promise.allSettled(rooms.flatMap(r=>r.members.map(p=>r.kind==='browser'?closePage(p,false):closeProtocol(p,false))));
  await browser?.close().catch(()=>{});
  await studentLane?.close();
  if(diagnostic){const end=stamp()+10000;while(wires.protocol.live>0&&stamp()<end)await wait(100);try{const m=await splitRequest('metrics');relayCleanup=m.relay;}catch(e){diagnosticErrors.push('failure-path relay snapshot unavailable: '+String(e.message).slice(0,200));}}
  await new Promise(resolve=>{if(site?.httpServer)site.httpServer.close(()=>resolve());else resolve();});
  eventLoop.disable();
  const evidence=failureEvidence.snapshot();
  const operationFailures=evidence.operations.records,replayFailures=evidence.replay.records;
  const result={status,diagnostic,smallBudget,previewMismatches,budgetEvidence:smallBudget?budgetEvidence:null,diagnosticBurstMs,inkDiagnostics,inkEvidence:{observed:inkEvidenceObserved,retained:inkDiagnostics.length,omitted:inkEvidenceOmitted,limit:inkEvidenceLimit},diagnosticErrors,replayFailures,operationFailures,failureEvidence:evidence,sessionStats,dbSnapshots:[...dbSnapshots.values()],authSamples,scope:`SCALE-06 ${participantCount} participants only; no SCALE-05 or release acceptance`,production:'NOT_RUN',profile:{participants:participants.length,uniqueSubjects:new Set(participants.map(p=>p.subject).filter(Boolean)).size,peakParticipants,rooms:rooms.length,workspaces:2,browserParticipants:browserCount,protocolParticipants:protocolCount,rounds,steadyMs,activeIdlePolicy:profile==='scale06-40'?'two Chromium rooms active, four protocol rooms active and four idle per round; rotating writers':profile==='scale06-100'?'two Chromium rooms active; 11 or 12 protocol rooms active and remaining protocol rooms idle per round; rotating writers' :profile==='scale06-500'?'two Chromium rooms active; 61 or 62 protocol rooms active and remaining protocol rooms idle per round; rotating writers':'two Chromium rooms active; 124 protocol rooms active and 124 idle per round; rotating writers'},phases,counts,wires,timings:Object.fromEntries(Object.entries(timing).map(([k,a])=>[k,summary(a)])),serverTiming,pendingBySecond:[...pendingBySecond.values()],browserAccounting,relayCleanup,resources:resourceSamples,nodeEventLoopP95Ms:eventLoop.percentile(95)/1e6,rooms:rooms.map(r=>({index:r.index,kind:r.kind,workspaceIndex:r.workspaceIndex,writers:r.writers.size,head:r.head,cycles:r.cycle})),elapsedMs:Math.round(stamp()-start),errors,failure};
  if(drawTrace){
    result.timings.initialJoin=result.timings.join;
    result.drawTrace=drawTrace.snapshot();
    result.drawTrace.elapsedOver240s=result.drawTrace.drawElapsedMs===null?null:result.drawTrace.drawElapsedMs>240000;
    result.studentLogin={phases:studentLane.snapshot(),identityWindows};
    console.log('SCALE06 1000 draw timing evidence: '+JSON.stringify(result.drawTrace));
  }
  await writeInkReport(resultPath,result);
  console.log('SCALE06 '+profile+' diagnostic: '+JSON.stringify({browserAccounting,relayCleanup,pendingBySecond:[...pendingBySecond.values()],resourceSamples:resourceSamples.map(x=>({elapsedMs:x.elapsedMs,participants:x.participants,browserContexts:x.browserContexts,node:x.node,host:x.host,server:{host:x.server.host,pg:x.server.pg,stats:x.server.stats.map(y=>({CPUPerc:y.CPUPerc,MemUsage:y.MemUsage,PIDs:y.PIDs}))}}))}));
  if(diagnostic)console.log('SCALE06 authorization stages: '+JSON.stringify({dbSnapshots:[...dbSnapshots.values()],authStages:Object.fromEntries(Object.entries(authSamples).map(([kind,rows])=>[kind,Object.fromEntries(['authorizationMs','policyMs','modeRevisionMs','resourceAccessMs','admissionMs','admissionQueued'].map(k=>[k,summary(rows.filter(x=>x.phase==='single targeted reproduction of original first mixed round'&&Number.isFinite(x[k])).map(x=>x[k]))]))]))}));
  if(inkDiagnostics.length)console.log('SCALE06 ink evidence summary: '+JSON.stringify({observed:inkEvidenceObserved,retained:inkDiagnostics.length,omitted:inkEvidenceOmitted,rooms:inkDiagnostics.map(q=>({room:q.room,cycle:q.cycle,round:q.round,gatePassed:q.gatePassed,observations:q.observations.map(v=>({member:v.member,writer:v.writer,gate:v.gate,probe:v.probe,chain:v.chain?{...v.chain,received:v.chain.received.length}:null}))}))}));
  if(operationFailures.length)console.log('SCALE06 operation failures: '+JSON.stringify(operationFailures));
  console.log('SCALE06 failure evidence: '+JSON.stringify(evidence));
  console.log('SCALE06 protocol session lifecycle: '+JSON.stringify(sessionStats));
  console.log('SCALE06 '+profile+' result: '+JSON.stringify({status,profile:result.profile,counts,phases,timings:result.timings,wires:result.wires,serverTiming:result.serverTiming,nodeEventLoopP95Ms:result.nodeEventLoopP95Ms,failure}));
}
