// Test-only, one isolated 10 x (teacher + 3 pupils) job. Imported callbacks
// cannot claim a live result. The CLI has no fallback to another job or site.
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {openGroupRunner} from './scale06-pair40-owned.mjs';
import {createPairSite} from './scale06-pair40-site.mjs';
import {serveForty} from './scale06-pair40-live.mjs';
import {enrollGroups,groupLedgerIssue} from './scale06-group40-fixture.mjs';
import {createFortyWindow,fortyDrawBudget} from './scale06-forty-window.mjs';
import {prepareScale06Room,settleAll} from './scale06-session.mjs';
import {heldStroke,openGroupIO} from './scale06-pair40-clients.mjs';

const need=(v,code)=>{if(!v)throw Error('GROUP_'+code);};
const compact=s=>s.replaceAll('-','');
const all=(xs,fn)=>settleAll(xs.map(fn));
const plays=(r,round)=>r.real||r.index%2===round%2;
const crewFor=rooms=>rooms.map((r,index)=>({...r,index,real:index<2,head:0,expected:new Map(),writers:new Set(),
  key:{workspace:compact(r.workspace),board:'lesson-'+compact(r.lesson)},
  members:[{slot:index,subject:r.teacher,role:'teacher'},...r.students.map(p=>({...p,role:'student'}))]}));

function verifyJournal(rows,crew,rounds){
  need(rows?.length===10&&rounds>=8,'JOURNAL');
  for(const r of crew){
    const count=1+(r.real?rounds:r.index%2?Math.ceil(rounds/2):Math.floor(rounds/2));
    const writers=r.members.map(p=>compact(p.subject)).sort().join(',');
    need(r.writers.size===4&&r.head===count&&rows.some(x=>x.length===7&&x[0]===r.key.workspace&&
      x[1]===r.key.board&&x.slice(2).join('/')===[count,count,writers,1,count].join('/')),'JOURNAL');
  }
}

// One existing protocol stroke, not three separate pair strokes. The bound
// writer calls observe after each publish ACK, then after clear (0). readOne
// returns true only after the normal check of this exact preview or clear.
async function protocol(r,writer,peers,io){
  const leases=await prepareScale06Room([writer,...peers].map(p=>p.session));
  let seen=0,busy=false;
  async function observe(sequence,readOne){
    need(!busy&&seen<4&&sequence===[1,2,3,0][seen]&&typeof readOne==='function','FRAME_ORDER');
    busy=true;
    await all(peers,async p=>need(await readOne(p,leases.get(p.session))===true,'UNVERIFIED_PREVIEW'));
    seen++;busy=false;
  }
  const seq=await io.protocolStroke(r,writer,leases.get(writer.session),observe);
  need(!busy&&seen===4&&seq===r.head+1&&r.expected.has(seq),'STROKE');
}

function groupClients(crew,io,now){
  const visible=[],ack=[],rejoin=[];
  let idle=0,heldAway=0,protocolAway=0,peerInk=0,teacherWrites=0,studentWrites=0;
  let rounds=0,returns=0,heldPeers=0,protocolPeers=0,drained;
  const members=crew.flatMap(r=>r.members);
  const resources=(pages,sockets)=>{
    io.check();const s=io.resources();
    need(s.liveContexts===pages&&s.liveSockets===sockets,'RESOURCES');
    return s;
  };
  async function connect(){
    resources(0,0);
    await all(crew,async r=>{
      await all(r.members,p=>io.join(r,p));
      await io.converge(r,r.members);await io.confirmed(r);
    });
    resources(8,96);
    need(new Set(members.slice(0,8).map(p=>p.page)).size===8&&
      new Set(members.slice(8).map(p=>p.session)).size===32,'DUPLICATE_CLIENT');
    return crew.flatMap(r=>r.members.map(p=>({slot:p.slot,room:r.index,workspace:r.workspace,lesson:r.lesson,
      role:'editor',subject:p.subject,browser:r.real,online:Boolean(io.online(r,p)),permitUntilLower:p.until})))
      .sort((a,b)=>a.slot-b.slot);
  }
  async function write(r,away=false){
    const writer=r.members[away?0:r.head%4],present=away?r.members.filter((_,i)=>i!==1):r.members;
    const peers=present.filter(p=>p!==writer);
    need(peers.length===(away?2:3)&&(!r.real||present.every(p=>io.online(r,p))),'AUDIENCE');
    if(r.real){
      await heldStroke(r,writer,peers,io,(changes,ms)=>{peerInk+=changes;visible.push(ms);});
      heldPeers+=peers.length;if(away)heldAway+=peers.length;
    }else{
      await protocol(r,writer,peers,io);
      protocolPeers+=peers.length;if(away)protocolAway+=peers.length;
    }
    r.head++;
    r.hash=await io.converge(r,present);
    if(r.real){
      const last=await writer.page.evaluate(()=>window.__BOARD_METRICS.acks.at(-1));
      need(/^[a-f0-9]{64}$/.test(r.hash)&&last?.seq===r.head&&Number.isFinite(last.clientAckMs)&&last.clientAckMs>=0,'ACK');
      ack.push(last.clientAckMs);
    }else need(r.hash===r.head,'REPLAY');
    if(writer.role==='teacher')teacherWrites++;else{need(writer.role==='student','ROLE');studentWrites++;}
    if(!away)r.writers.add(writer.slot);
  }
  async function round(i){
    need(i===rounds+1,'ROUND');
    await all(crew,async r=>{
      if(plays(r,i))return write(r);
      await all(r.members,p=>io.read(p));await io.converge(r,r.members);idle++;
    });
    io.check();
    need(crew[0].hash!==crew[1].hash&&heldPeers===i*6&&protocolPeers===i*12,'MIX');
    rounds=i;
    return {mixed:true,visibleBeforeRelease:true,allWrote:crew.every(r=>r.writers.size===4)};
  }
  async function recover(){
    need(!returns&&rounds>=8&&crew.every(r=>r.writers.size===4),'RECOVERY');
    await all(crew,r=>io.leave(r,r.members[1]));
    for(let i=0;io.resources().liveSockets>72&&i<40;i++)await io.wait(50);
    resources(6,72);
    await all(crew,async r=>{
      const p=r.members[1],old=r.head;
      need(r.real?!p.context&&p.page.isClosed():!p.ws.size&&p.after===old,'STILL_PRESENT');
      await write(r,true);
      need(r.head===old+1&&(r.real||p.after===old),'ABSENT_WRITE');
    });
    const recovered=await all(crew,async r=>{
      const p=r.members[1],old=p.page,start=now();
      await io.join(r,p);
      need(!r.real||old!==p.page,'OLD_CONTEXT');
      need(await io.converge(r,r.members)===r.hash,'REJOIN_HASH');
      await io.confirmed(r);rejoin.push(now()-start);returns++;
      return {room:r.index,rejoined:true,writeWhileAway:true,exactReplay:true};
    });
    resources(8,96);
    return recovered;
  }
  async function drain(){
    need(!drained&&returns===10&&heldPeers===6*rounds+4&&protocolPeers===12*rounds+16,'INCOMPLETE');
    await all(crew,r=>all(r.members,p=>io.leave(r,p)));
    const s=resources(0,0);
    need(s.contextsClosed===10&&Number.isSafeInteger(s.wsOpened)&&s.wsOpened>=120&&s.wsOpened===s.wsClosed,'DRAIN');
    io.release();
    return drained={liveSockets:0,liveContexts:0};
  }
  return {connect,round,recover,drain,summary:receipt=>{
    need(drained&&receipt===drained,'DRAIN');
    const saved=crew.reduce((n,r)=>n+r.head,0);
    const {contextsClosed,wsOpened,wsClosed}=resources(0,0);
    const teachers=members.filter(p=>p.role==='teacher').length,students=members.filter(p=>p.role==='student').length;
    const writers=new Set(crew.flatMap(r=>[...r.writers])).size;
    need(teachers===10&&students===30&&writers===40&&teacherWrites+studentWrites===saved&&
      visible.length===heldPeers&&heldAway===4&&protocolAway===16&&idle===4*rounds,'MEASUREMENTS');
    const metrics={teachers,students,writers,teacherWrites,studentWrites,saves:saved,returns,idle,peerInk,
      visibleStrokes:ack.length,heldPeers,heldAway,protocolPeers,protocolAway,contextsClosed,wsOpened,wsClosed,
      ...io.measurements?.({visible,ack,rejoin})};
    return {rounds,returns,heldPeers,protocolPeers,saved,metrics};
  }};
}

const STOP=930000,native=Symbol('private Group40 invocation');
const failure=()=>({status:'BLOCKED',load:'NOT_RUN',cleanup:'UNVERIFIED',stage:'admission',marks:{}});
const hostSteps=new Set(['inspect','tcp','journal-query','writer-fence','journal-match',
  'ledger-inspect','ledger-read','ledger-match','guard-close','receipt','verified']);

// Admitted window owns all remaining cleanup; no double close on handoff.
export async function exerciseGroups({owner,site,roster,now,sleep,signal,arm,serve,openIO,controller,marks},mode){
  const live=mode===native;
  let guard,closed=false,closing=false;
  const result=failure(),report={marks:result.marks};
  const close=async()=>{closing=true;await site.close();closed=true;};
  try{
    const {rooms,trace,tokenFor}=roster;
    Object.assign(result.marks,marks);
    guard=createFortyWindow({profile:'groups',rooms,trace,now,signal,arm});
    result.marks.admitted=guard.admittedAt;result.drawBudgetMs=guard.drawBudgetMs;
    guard.signal.addEventListener('abort',()=>controller?.abort(),{once:true});
    need(typeof serve==='function'&&typeof openIO==='function','IO');
    result.stage='journal';
    await owner.journal(site.bind);guard.signal.throwIfAborted();
    const crew=crewFor(rooms);
    const clients=groupClients(crew,openIO({crew,signal:guard.signal,tokenFor}),now);
    result.stage='clients';
    if(live)result.load='UNVERIFIED';
    const drained=await serve({guard,roster,now,sleep,clients,report});
    const summary=clients.summary(drained);
    result.metrics=summary.metrics;result.rounds=summary.rounds;
    if(live){
      const samples=summary.metrics.sampleCounts;
      need(samples?.visible===summary.heldPeers&&samples.protocolPreview===3*summary.protocolPeers&&
        samples.ack===summary.saved&&samples.rejoin===summary.returns,'TELEMETRY');
    }
    await close();
    result.stage='host-drain';
    const step=name=>{need(hostSteps.has(name),'STEP');result.hostStep=name;};
    const rows=await owner.drain(step,({probes,listening,established})=>{
      need([probes,listening,established].every(Number.isSafeInteger)&&probes>=1&&probes<=24&&
        listening>=0&&established>=0,'TCP');
      result.tcp={probes,listening,established};
    });
    need(result.tcp?.listening>0&&result.tcp.established===0,'TCP');
    step('journal-match');verifyJournal(rows,crew,summary.rounds);
    const s=await roster.verify(step);
    step('guard-close');
    const receipt=guard.closed({...drained,serverMatched:s.matched});
    step('receipt');
    need(s.confirmedGroups===10&&s.approvedMembers===30&&s.attempts===40+receipt.renewals&&
      s.matched===s.attempts&&s.minReplacementSlackMs>0&&s.sixRequestMinGapLowerMs>60000&&
      s.minJwtRemainingLowerMs>0,'LEDGER');
    Object.assign(result,summary,{renewals:receipt.renewals,stage:'cleanup',ordinary:{
      matched:s.matched,minGapMs:s.sixRequestMinGapLowerMs,minHandoffSlackMs:s.minReplacementSlackMs,
      minRemainingMs:s.minJwtRemainingLowerMs,groups:s.confirmedGroups,approved:s.approvedMembers}});
    result.marks.drained=now();step('verified');
  }catch(e){
    if(result.hostStep==='ledger-read')result.reason=groupLedgerIssue(e)??'GROUP_LEDGER_READ';
    else if(result.stage==='admission'&&['JOB_BUDGET','NO_BOUNDED_HANDOFF'].includes(e?.message))result.reason=e.message;
    else if(['HOST_NO_LISTENER','HOST_STILL_CONNECTED','HOST_WRITER_FENCE','UNVERIFIED_OWNERSHIP',
      'GROUP_TCP','GROUP_LEDGER','GROUP_JOURNAL'].includes(e?.message))result.reason=e.message;
    else if(result.stage==='host-drain'&&Number.isInteger(e?.code))result.reason='HOST_COMMAND';
    else result.reason='FAIL_CLOSED';
    if(result.stage==='clients'&&['join','draw','recovery','drain'].includes(report.stage))result.stage=report.stage;
    guard?.fail();controller?.abort();
  }finally{
    result.marks.cleanup=now();
    try{if(!closing)await close();}catch{}
    try{if(await owner.cleanup()===true&&closed)result.cleanup=live?'VERIFIED_EMPTY':'SIMULATED_EMPTY';}catch{}
    result.marks.finished=now();
  }
  if(result.hostStep==='verified'&&result.returns===10&&result.cleanup!=='UNVERIFIED'&&!signal.aborted&&
    result.marks.drained<STOP&&result.marks.finished>=result.marks.drained&&result.marks.finished<STOP+75000){
    result.status=live?'GROUP40_PROFILE_AWAITING_OUTER_CLEANUP':'SIMULATION';
    if(live)result.load='AWAITING_OUTER_CLEANUP';
    result.stage='complete';
  }
  return result;
}

// Explicit opt-in for in-memory controls only. The native path is private,
// hard-wires the real callbacks and is reached only after openGroupRunner.
export async function runGroupJob({synthetic=false,owner,site,now,controller,send,sleep,wall,
  openIO,enroll=enrollGroups}={},mode){
  const result=failure();
  if(mode!==native&&synthetic!==true)return result;
  let ready,delegated=false;
  try{
    need(typeof send==='function'&&typeof sleep==='function'&&typeof openIO==='function','IO');
    const signal=controller.signal;
    signal.throwIfAborted();
    result.stage='bootstrap';
    result.marks.started=now();
    await owner.start();result.marks.api=now();
    result.stage='enrollment';
    const roster=await enroll({owner,now,signal,send,sleep,wall,seeded:()=>{
      need(!ready,'SITE');
      result.marks.seeded=now();
      ready=site.prepare(signal).catch(()=>{controller.abort();return null;});
    }});
    result.marks.firstSession=roster.trace[0].sent;result.marks.enrolled=now();
    const browser=await ready;
    need(browser?.isConnected()&&browser.contexts().length===0&&!signal.aborted,'SITE');
    delegated=true;
    return await exerciseGroups({owner,site,roster,now,sleep,signal,controller,serve:serveForty,marks:result.marks,
      openIO:args=>openIO({...args,browser,now})},mode);
  }catch(e){
    result.reason=e?.message==='GROUP_START_TOO_LATE'?'GROUP_START_TOO_LATE':groupLedgerIssue(e)??'FAIL_CLOSED';
    controller?.abort();
  }finally{
    if(!delegated){
      let closed=false;
      try{await ready;await site.close();closed=true;}catch{}
      try{if(await owner.cleanup()===true&&closed)result.cleanup=mode===native?'VERIFIED_EMPTY':'SIMULATED_EMPTY';}catch{}
    }
  }
  return result;
}

async function main(){
  const controller=new AbortController(),abort=()=>controller.abort();
  const elapsed=Date.now()-Number(process.env.TAS_GROUP40_JOB_STARTED_MS),zero=performance.now();
  const now=()=>elapsed+Math.floor(performance.now()-zero);
  if(process.env.TAS_GROUP40_LIVE!=='1'||!Number.isSafeInteger(elapsed)||elapsed<0||!fortyDrawBudget(elapsed+39*12250)){
    process.exitCode=1;console.log('SCALE06 GROUP40 BLOCKED RUNNER_BINDING');return;
  }
  process.once('SIGINT',abort);process.once('SIGTERM',abort);
  const timer=setTimeout(abort,Math.max(1,STOP-now()));
  const kill=setTimeout(()=>process.exit(1),Math.max(1,STOP+75000-now()));kill.unref();
  try{
    const owner=await openGroupRunner({now,deadline:STOP,signal:controller.signal});
    const result=await runGroupJob({owner,site:createPairSite(),now,controller,send:fetch,
      sleep:(ms,signal)=>delay(ms,undefined,{signal}),openIO:openGroupIO},native);
    console.log('SCALE06 GROUP40 '+JSON.stringify(result));
    if(result.status!=='GROUP40_PROFILE_AWAITING_OUTER_CLEANUP')process.exitCode=1;
  }catch{console.log('SCALE06 GROUP40 BLOCKED RUNNER_BINDING');process.exitCode=1;}
  finally{clearTimeout(timer);}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
