// Callback-contract simulation only. No listener, browser, login or database.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID as guid} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {openGroupIO,heldStroke} from './scale06-pair40-clients.mjs';
import {serveForty} from './scale06-pair40-live.mjs';
import {exerciseGroups,runGroupJob} from './scale06-group40-driver.mjs';

function model(fault=''){
  const rooms=Array.from({length:10},(_,i)=>({teacherSlot:i,workspace:guid(),teacher:guid(),
    lesson:guid(),groupClassId:guid(),individualClassId:null,
    students:Array.from({length:3},(_,j)=>({slot:10+i*3+j,subject:guid()}))}));
  const trace=Array.from({length:40},(_,slot)=>{
    const sent=60000+slot*12250;
    return {slot,sent,ready:sent+25,status:200,serverMatched:true,jwtUntilLower:sent+599000,
      role:slot<10?'teacher':'student'};
  });
  const control=new AbortController(),counts={site:0,cleanup:0,reads:0,served:0,ink:0};
  let t=540000,matches=40,all;
  const roster={rooms,trace,tokenFor:()=>{throw Error('unexpected');},verify:async()=>({
    attempts:matches,matched:matches,confirmedGroups:10,approvedMembers:fault==='approval'?29:30,
    minReplacementSlackMs:500,sixRequestMinGapLowerMs:61225,minJwtRemainingLowerMs:30000})};
  const owner={
    journal:async bind=>bind(),
    drain:async(step,probe)=>{
      step('tcp');
      if(fault!=='no-tcp')probe({probes:1,listening:1,established:fault==='busy'?1:0});
      if(fault==='sql')throw Object.assign(Error('DO_NOT_DISCLOSE'),{code:2});
      return all.map(r=>{
        const writers=r.members.map(p=>p.subject.replaceAll('-','')).sort();
        if(fault==='actor'&&r.index===3)writers.pop();
        return [r.key.workspace,r.key.board,r.head,fault==='gap'?r.head-1:r.head,writers.join(','),1,r.head].map(String);
      });
    },
    cleanup:async()=>{counts.cleanup++;return fault!=='cleanup';}
  };
  const site={bind(){},close:async()=>{counts.site++;if(fault==='site')throw Error('site');}};
  function openIO({crew}){
    all=crew;
    const m={liveContexts:0,liveSockets:0,wsOpened:0,wsClosed:0,contextsClosed:0};
    const online=(r,p)=>r.real?!!p.context:p.ws.size===3;
    const teacherPresence=(r,p)=>r.members[0]===p;
    const target=(r,p)=>r.index===0&&p===r.members[3];
    return {resources:()=>m,release:()=>{},wait:async()=>{},check:()=>{},online,
      join:async(r,p)=>{
        p.until=t+115000;
        if(!r.real){
          p.ws=new Set([1,2,3]);m.liveSockets+=3;m.wsOpened+=3;p.after??=0;
          p.session??={generation:1,prepare:async()=>{},readyFor:()=>online(r,p)};
          return;
        }
        m.liveContexts++;p.context={};let at=null;
        if(fault==='stale'&&p.page)return;
        p.page={getByRole:()=>({click:async()=>{}}),locator:()=>({first:()=>({waitFor:async()=>{}})}),
          mouse:{move:async()=>{},down:async()=>{r.held=true;},up:async()=>{r.held=false;}},
          isClosed:()=>!p.context,
          waitForFunction:async(fn,_,opts)=>{
            if(opts?.timeout===5000){
              assert.equal(r.held,true);at=Date.now();
              if(target(r,p)&&fault==='timeout')throw Error('timeout');
            }
          },
          evaluate:async(fn,arg)=>{
            if(arg){at=null;return;}
            if(!r.held)return {seq:r.head,clientAckMs:10};
            counts.ink++;assert.ok(at);
            return {updates:fault==='no-count'?undefined:3,firstAt:at,second:target(r,p)&&fault==='one'?undefined:at,
              foreign:target(r,p)&&fault==='foreign'};
          }};
      },
      leave:async(r,p)=>{
        if(fault==='not-away'&&r.index===8)return;
        if(r.real){p.context=null;m.liveContexts--;m.contextsClosed++;}
        else{p.ws.clear();m.liveSockets-=3;m.wsClosed+=3;if(fault==='leak')m.wsClosed--;}
      },
      converge:async(r,present)=>{
        assert.ok(present.every(p=>online(r,p)));
        if(r.real)return String(r.index+1).repeat(64);
        const mismatch=fault==='replay'&&m.contextsClosed>0&&present.length===4;
        for(const x of present)x.after=r.head;
        return mismatch?r.head-1:r.head;
      },
      confirmed:async r=>assert.ok(r.members.every(p=>online(r,p))),
      read:async p=>assert.equal(p.ws.size,3),
      protocolStroke:async(r,w,lease,observe)=>{
        assert.equal(lease,1);
        for(const sequence of [1,2,3,0]){
          if(fault==='sequence'&&sequence===2)continue;
          await observe(sequence,async(p,readerLease)=>{
            assert.ok(w!==p&&online(r,p));assert.equal(readerLease,1);counts.reads++;
            if(fault==='third'&&p===r.members[3])throw Error('absent frame');
            return !(fault==='unverified'&&p===r.members[3]);
          });
        }
        if(!online(r,r.members[1]))assert.ok(teacherPresence(r,w));
        r.expected.set(r.head+1,true);return r.head+1;
      }
    };
  }
  async function serve({guard,clients}){
    counts.served++;
    const connected=await clients.connect();guard.startDrawing(connected);
    const start=t;let proof;
    for(let i=1;i<=19;i++){
      const to=start+(i-1)*10000;
      for(let n=guard.nextIssue();n&&n.notBefore<=to;n=guard.nextIssue()){
        t=n.notBefore;const sent=guard.dispatch(),p=connected[n.slot];
        guard.accept({...sent,subject:p.subject,workspace:p.workspace,ready:t,status:200,jwtUntilLower:t+599000});
        matches++;
      }
      t=to;proof=await clients.round(i);
    }
    guard.startRecovery({...proof,rounds:19});
    guard.startExit(await clients.recover());
    return clients.drain();
  }
  return {counts,advance:ms=>{t+=ms;},args:{owner,site,roster,now:()=>t,signal:control.signal,arm:()=>()=>{},serve,openIO}};
}
test('real group scheduler, all three readers before release, two during absence; never a load verdict',async()=>{
  const {args,counts}=model(),result=await exerciseGroups(args);
  assert.equal(result.status,'SIMULATION');assert.equal(result.load,'NOT_RUN');
  assert.equal(result.cleanup,'SIMULATED_EMPTY');
  assert.equal(result.returns,10);assert.equal(result.rounds,19);
  assert.equal(result.heldPeers,19*6+4);assert.equal(result.protocolPeers,19*12+16);
  assert.equal(counts.reads,4*result.protocolPeers);assert.equal(counts.ink,result.heldPeers);
  assert.equal(counts.cleanup,1);assert.equal(counts.site,1);
});
test('one unseen peer, wrong sequence, incomplete replay, old page, missing author or leak blocks the whole result',async()=>{
  for(const fault of ['one','foreign','timeout','sequence','third','unverified','stale','not-away','replay','actor','gap',
    'approval','leak','cleanup','site','adapter','no-tcp','busy','sql','no-count']){
    const {args,counts}=model(fault);
    if(fault==='adapter')delete args.openIO;
    const r=await exerciseGroups(args);
    assert.equal(r.status,'BLOCKED',fault);assert.equal(r.load,'NOT_RUN',fault);
    assert.equal(counts.cleanup,1,fault);assert.equal(counts.site,1,fault);
    if(fault==='adapter')assert.equal(counts.served,0);
    if(fault==='sql')assert.equal(r.reason,'HOST_COMMAND');
    assert.doesNotMatch(JSON.stringify(r),/DO_NOT_DISCLOSE/);
  }
});

// Shift a synthetic 40-identity trace, not just the job time. No real timing claim.
for(const shift of [0,83008,99999,100000])test('original phased issuer, group clock offset '+shift,async()=>{
  const {args,advance,counts}=model(),queue=[];let pending,matched=40;
  function pump(){
    pending=null;
    const event=queue.sort((a,b)=>a.at-b.at).shift();
    if(event&&!event.signal.aborted){advance(Math.max(0,event.at-args.now()));event.resolve();}
    if(queue.length)pending=setImmediate(pump);
  }
  assert.ok(typeof serveForty==='function');
  args.sleep=(ms,signal)=>new Promise((resolve,reject)=>{
    signal.throwIfAborted();queue.push({at:args.now()+ms,signal,resolve});
    signal.addEventListener('abort',()=>reject(Error('stop')),{once:true});pending??=setImmediate(pump);
  });
  const {rooms}=args.roster;
  args.roster.login=async(slot,{guard})=>{
    const r=rooms[slot<10?slot:Math.floor((slot-10)/3)],sent=args.now();
    const subject=slot<10?r.teacher:r.students[(slot-10)%3].subject;
    guard.accept({slot,subject,workspace:r.workspace,role:slot<10?'teacher':'student',
      sent,ready:sent,status:200,jwtUntilLower:sent+599000});matched++;
  };
  const verify=args.roster.verify;
  args.roster.verify=async()=>({...await verify(),matched,attempts:matched});
  const browser={isConnected:()=>true,contexts:()=>[]};
  const {owner,site,roster,now,sleep,openIO}=args;
  let boot=0;
  const admitted=now()+shift;
  for(const row of roster.trace)for(const key of ['sent','ready','jwtUntilLower'])row[key]+=shift;
  advance(roster.trace[0].sent-now());
  owner.start=async()=>{boot++;};site.prepare=async()=>browser;
  const job={owner,site,now,sleep,controller:new AbortController(),send:()=>{throw Error('no HTTP');},
    enroll:async({seeded})=>{seeded();advance(admitted-now());return roster;},openIO:o=>{
      assert.equal(o.browser,browser);assert.equal(o.now,now);return openIO(o);
    }};
  for(const synthetic of [undefined,false,1,'true']){
    const denied=await runGroupJob({...job,synthetic},Symbol('private Group40 invocation'));
    assert.equal(denied.status,'BLOCKED');assert.equal(boot,0);
  }
  const result=await runGroupJob({...job,synthetic:true});
  if(admitted===640000){
    assert.equal(result.status,'BLOCKED');assert.equal(result.reason,'JOB_BUDGET');
    assert.equal(result.load,'NOT_RUN');assert.equal(result.marks.draw,undefined);
    assert.equal(counts.cleanup,1);assert.equal(counts.site,1);assert.equal(counts.ink+counts.reads,0);
    return;
  }
  assert.equal(result.marks.admitted,admitted);
  assert.equal(result.drawBudgetMs,Math.min(240000,929999-admitted-90000));
  assert.equal(result.status,'SIMULATION');assert.equal(result.load,'NOT_RUN');
  assert.equal(result.rounds,19);assert.equal(result.returns,10);assert.equal(result.saved,124);
  assert.equal(result.renewals,matched-40);assert.ok(result.renewals>10);
  assert.equal(boot,1);assert.equal(counts.cleanup,1);assert.equal(counts.site,1);
  assert.equal(result.hostStep,'verified');
  assert.deepEqual(result.tcp,{probes:1,listening:1,established:0});
  assert.equal(result.ordinary.matched,matched);
  const x=result.metrics;
  assert.deepEqual([x.teachers,x.students,x.writers,x.teacherWrites,x.studentWrites,x.saves],[10,30,40,44,80,124]);
  assert.deepEqual([x.heldAway,x.protocolAway,x.visibleStrokes,x.idle,x.peerInk],[4,16,40,76,354]);
  assert.equal(result.marks.firstSession,60000+shift);
  assert.equal(result.marks.recovery-result.marks.draw,180000);
  assert.equal(result.marks.exit,result.marks.drained);
  assert.equal(result.metrics.p95Ms,undefined); // This model never supplied timings or wires.
});

// Grab only the initial test roster. The binding is deliberately stopped
// before joining; these unit doubles have no HTTP, WebSocket or browser host.
async function prepared(){
  const {args}=model();let crew;
  args.openIO=o=>{crew=o.crew;throw Error('capture');};
  assert.equal((await exerciseGroups(args)).status,'BLOCKED');
  assert.equal(crew.length,10);
  const control=new AbortController(),contexts=new Set();
  const browser={isConnected:()=>true,contexts:()=>[...contexts]};
  const options={crew,browser,now:args.now,signal:control.signal,tokenFor:()=>{throw Error('no login');}};
  return {options,contexts};
}

test('group callback rejects pair-shaped crews and uses the existing page connection, convergence and leave',async()=>{
  const {options,contexts}=await prepared(),{crew,browser}=options,r=crew[0];
  assert.throws(()=>openGroupIO({...options,crew:crew.slice(1)}),/GROUP_CREW/);
  const save=r.members[3].subject;r.members[3].subject=r.members[2].subject;
  assert.throws(()=>openGroupIO(options),/GROUP_CREW/);r.members[3].subject=save;
  const io=openGroupIO(options);
  const empty=io.measurements({visible:[],ack:[],rejoin:[]});
  assert.deepEqual(empty.p95Ms,{visible:null,ack:null,protocolPreview:null,rejoin:null});
  const m=io.measurements({visible:[7,9],ack:[3],rejoin:[6]});
  assert.deepEqual(m.p95Ms,{visible:9,ack:3,protocolPreview:null,rejoin:6});
  assert.deepEqual(m.sampleCounts,{visible:2,ack:1,protocolPreview:0,rejoin:1});
  assert.throws(()=>io.measurements({visible:[NaN],ack:[],rejoin:[]}),/GROUP_TIMING/);
  assert.throws(()=>io.join(r,crew[1].members[0]),/GROUP_MEMBER/);
  assert.throws(()=>io.release(),/GROUP_DRAIN/);
  browser.newContext=async()=>{
    const page=new EventEmitter();
    const context={route:async()=>{},newPage:async()=>page,close:async()=>{contexts.delete(context);}};
    contexts.add(context);
    Object.assign(page,{exposeFunction:async()=>{},addInitScript:async()=>{},goto:async()=>{},
      waitForFunction:async()=>{},isClosed:()=>!contexts.has(context),
      evaluate:async()=>({hash:'a'.repeat(64),active:0,deleted:0,status:'Сохранено'})});
    return context;
  };
  for(const p of r.members){
    await io.join(r,p);assert.ok(!io.online(r,p));
  }
  assert.equal(io.resources().liveContexts,4);
  assert.equal(await io.converge(r),'a'.repeat(64));
  for(const p of r.members)await io.leave(r,p);
  assert.equal(io.resources().liveContexts,0);assert.equal(io.resources().contextsClosed,4);
});

test('one shared writer, three distinct reads of each sequence + clear; reject omitted, repeated or stale reader',async()=>{
  const {options}=await prepared(),io=openGroupIO(options),r=options.crew[2],[writer,...peers]=r.members;
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  let frame,stale=false;const log=[];
  for(const p of r.members){
    p.after=0;p.ws=new Set([1,2,3]);p.reads=0;
    p.session={key,generation:1,readyFor:()=>p.ws.size===3,request:async(kind,value)=>{
      if(kind==='preview:publish'){frame=value;return {limited:false};}
      if(kind==='preview:wait'){
        p.reads++;
        const sample=stale&&p===peers[2]?{...frame,sequence:99}:frame;
        return {participants:{limited:false},previews:sample?[sample]:[]};
      }
      if(kind==='submit'){const row={...value,seq:log.length+1};log.push(row);return row;}
      assert.equal(kind,'replay');return {frames:log.slice(value.after),more:false};
    }};
  }
  const write=audience=>io.protocolStroke(r,writer,1,async(_,one)=>{
    for(const p of audience)assert.equal(await one(p,1),true);
  });
  assert.equal(await write(peers),1);r.head=1;
  assert.deepEqual(peers.map(p=>p.reads),[4,4,4]);assert.equal(await io.converge(r),1);
  const sample=io.measurements({visible:[],ack:[],rejoin:[]});
  assert.deepEqual(sample.sampleCounts,{visible:0,ack:1,protocolPreview:9,rejoin:0});
  assert.deepEqual(sample.p95Ms,{visible:null,ack:0,protocolPreview:0,rejoin:null});
  await assert.rejects(write(peers.slice(0,2)),/MISSING_READER/);
  await assert.rejects(write([peers[0],peers[0],peers[2]]),/GROUP_READER/);
  stale=true;await assert.rejects(write(peers),/PREVIEW_SCOPE/);stale=false;
  assert.equal(log.length,1);
  peers[0].ws.clear();assert.equal(await write(peers.slice(1)),2);
  assert.equal(peers[0].after,1);peers[0].ws.add(1);peers[0].ws.add(2);peers[0].ws.add(3);
  r.head=2;assert.equal(await io.converge(r),2);assert.equal(peers[0].after,2);
});

test('the pair browser path still counts one peer and skips observation during absence',async()=>{
  let held=false,checks=0,records=0;
  const writer={page:{
    getByRole:()=>({click:async()=>{}}),waitForFunction:async()=>{},isClosed:()=>false,
    mouse:{move:async()=>{},down:async()=>{held=true;},up:async()=>{held=false;}}
  }};
  const peer={page:{locator:()=>({first:()=>({waitFor:async()=>{}})}),
    evaluate:async()=>({first:Date.now(),updates:3,foreign:false}),
    waitForFunction:async()=>{assert.equal(held,true);checks++;}
  }};
  const r={index:1,head:0,members:[writer,peer]};
  const draw=peers=>heldStroke(r,writer,peers,{check(){},wait:async()=>{}},updates=>{
    assert.equal(held,true);assert.equal(updates,3);records++;
  });
  await draw([peer]);await draw([]);
  assert.equal(held,false);assert.equal(checks,1);assert.equal(records,1);
});

test('group job fails closed before handoff; closing a site and owner only once',async()=>{
  for(const fail of ['start','prepare','roster','late','dirty']){
    const {counts,args:{owner,site,openIO,now,roster}}=model();
    owner.start=async()=>{if(fail==='start')throw Error('DO_NOT_DISCLOSE');};
    site.prepare=async()=>{
      if(fail==='prepare')throw Error('DO_NOT_DISCLOSE');
      return {isConnected:()=>true,contexts:()=>fail==='dirty'?[{}]:[]};
    };
    const result=await runGroupJob({synthetic:true,owner,site,openIO,now,controller:new AbortController(),
      sleep:async()=>{},send:async()=>{throw Error('no HTTP');},enroll:async({seeded})=>{
        seeded();
        if(fail==='roster')throw Error('DO_NOT_DISCLOSE');
        if(fail==='late')roster.trace.at(-1).ready=600000;
        return roster;
      }});
    assert.equal(result.status,'BLOCKED');assert.equal(result.load,'NOT_RUN');
    assert.equal(counts.cleanup,1);assert.equal(counts.site,1);
    assert.doesNotMatch(JSON.stringify(result),/DO_NOT_DISCLOSE/);
  }
});
