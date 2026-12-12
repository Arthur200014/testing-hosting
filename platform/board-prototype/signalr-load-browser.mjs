import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter} from './postgres.mjs';
import {editorSnapshot,showBoardFiles,hideBoardFiles} from './browser-probes.mjs';
import {png,pdf} from './file-fixtures.mjs';
import {classifyPreviewCadence} from './preview-cadence-metrics.mjs';
import {SplitClock,splitRequest} from './r207-scale05-network.mjs';
import {revisionBase,inRevisionWindow,completeRevisionWindow} from './r207-scale05-revision-window.mjs';
const command=promisify(execFile),wait=ms=>new Promise(r=>setTimeout(r,ms));
class RunnerBlocked extends Error {name='RunnerBlocked';}
const percentile=(a,p=.95)=>a.length?[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]:null;
const numericFile=async path=>{try{const s=(await readFile(path,'utf8')).trim();return s==='max'?null:Number(s);}catch{return null;}};
export async function runApiBoardBrowser({api,accounts,group,beforeLessons,call}){
  assert.equal(process.env.TAS_BOARD_TEST_ONLY,'1');
  assert.equal(process.env.TAS_SIGNALR_RT02_TEST_ONLY,'1');
  assert.equal(process.env.TAS_SIGNALR_RT03_LOAD,'1');
  const groupSoak=process.env.TAS_BOARD_SOAK_GROUP_ONLY==='1';assert.ok(groupSoak||process.env.TAS_BOARD_PARALLEL_TEST_ONLY==='1');
  const split=process.env.TAS_SCALE05_SPLIT==='1',smoke=split&&process.env.TAS_SCALE05_PROFILE==='smoke';
  if(split){assert.ok(['smoke','21','40'].includes(process.env.TAS_SCALE05_PROFILE));assert.equal(groupSoak,process.env.TAS_SCALE05_PROFILE!=='40');}
  const splitClock=split?new SplitClock():null,steadyBudget=smoke?180000:900000,steadyPhase=smoke?'steady mixed workload 3min smoke':'steady mixed workload 15min';
  const workspaceCount=groupSoak?1:2,lessonsPerWorkspace=1,editorsPerRoom=smoke?4:groupSoak?21:20;
  const roomCount=workspaceCount*lessonsPerWorkspace,pupilsPerRoom=editorsPerRoom-1,targetContexts=roomCount*editorsPerRoom;
  const label=smoke?'SCALE05 split smoke 4':groupSoak?'RT03 SignalR 21':'RT03 SignalR 40';
  const project=process.env.TAS_REAL_COMPOSE_PROJECT;assert.match(project,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  assert.equal(new URL(api).hostname,'127.0.0.1');assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY);
  assert.equal(api,'http://127.0.0.1:18081');
  const output=new URL(smoke?'../../test-results/signalr-smoke-result.json':groupSoak?'../../test-results/signalr-21-result.json':'../../test-results/signalr-40-result.json',import.meta.url),start=performance.now();
  const rooms=[],errors=[],samples=[],phases={},latencies=[],operations={},failures={},subjects=new Set(),commits=new Map(),deliveries=[],seenDeliveries=new Set(),deliveryReceivers=new Set(),connections={connected:0,disconnected:0,peak:0,byPhase:{}};let peakPending=0,droppedMetrics=0,steadyDurationMs=0,steadyStarted=0;
  let journal,site,browser,cdp,sampler,busy=false,metricsError,dropActor,dropCount=0,activePhase='setup',authTimer,authBusy=false,authError;const authentication={logins:0,renewals:0,rateLimited:0,initialLoginDeferrals:0,policy:'ordinary API re-login, unchanged JWT lifetime and per-IP limits'};const authRetry={teacher:0,student:0};
  let peakBrowserRss=0,peakBrowserCpu=0,peakNodeCpu=0,peakCgroup=0,lastSample=performance.now(),lastNode=process.cpuUsage();
  const cpuByPid=new Map(),containerPeaks={};let containerIds=[];const limit=await numericFile('/sys/fs/cgroup/memory.max');
  const host={cores:os.availableParallelism(),totalMemoryBytes:os.totalmem(),cgroupMemoryLimitBytes:limit};let serverHost;
  const applied=new Map(),clientAcks=[];
  const previewLoad=process.env.TAS_R207_PREVIEW_LOAD==='1',previewSamples=[],localFrames=[],previewGaps=[],previewUpdates=[];
  let previewRounds=0;
  const stages={sendIntervals:[],sendToAck:[],sendToReceipt:[],receiptToDom:[],pointerToSend:[],unmatchedDom:0,unmatchedReceipt:0,rounds:[],cadence:[]};
  const wire={sentFrames:0,receivedFrames:0,sentBytes:0,receivedBytes:0};
  const diagnostics=process.env.TAS_R207_SCALE_DIAGNOSTICS==='true';
  const timingKeys=['scheduler','sampleToEncode','encode','publisherConnect','inFlight','publishAuth','publishLock','publishStore','publishDispatchProxy','publishReturnProxy','receiveAuth','receiveLock','receiveStore','receiveWait','decode','rafWait','domWork','receiptToExactDom'];
  const detailed=Object.fromEntries(timingKeys.map(k=>[k,[]]));
  const diagnosticsMeta={rounds:[],negativeClockSamples:0,missingExactDom:0,traceAtCapacity:0,pg:[],runtime:[],pressure:[],dbPool:[]};
  const eventLoop=monitorEventLoopDelay({resolution:20});if(diagnostics)eventLoop.enable();
  const add=(name,value)=>{if(Number.isFinite(value)&&value>=0&&detailed[name].length<200000)detailed[name].push(value);};
  const elapsed=(name,value)=>{if(Number.isFinite(value)&&value<0)diagnosticsMeta.negativeClockSamples++;else add(name,value);};
  let dbContainer;
  const clockLower=()=>splitClock?splitClock.lower-10:0,clockUpper=()=>splitClock?splitClock.upper+10:0;
  const deliveryUpper=()=>splitClock?deliveries.map(x=>x+clockUpper()):deliveries;
  const deliveryLower=()=>splitClock?deliveries.map(x=>x+clockLower()):deliveries;
  async function clockSample(){if(!splitClock)return;try{await splitClock.sample();}catch(e){throw new RunnerBlocked('Cross-host clock evidence unavailable: '+e.message);}}
  const clockFresh=()=>{if(splitClock)try{splitClock.assertFresh();}catch(e){throw new RunnerBlocked(e.message);}};
  const pgSql="SELECT json_build_object('commits',xact_commit,'rollbacks',xact_rollback,'blocksRead',blks_read,'blocksHit',blks_hit,'tuplesReturned',tup_returned,'tuplesFetched',tup_fetched,'tuplesInserted',tup_inserted,'tuplesUpdated',tup_updated,'connections',numbackends,'active',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid()),'waiting',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type IS NOT NULL AND state='active' AND pid<>pg_backend_pid()),'ungrantedLocks',(SELECT count(*) FROM pg_locks WHERE NOT granted)) FROM pg_stat_database WHERE datname=current_database()";
  async function sampleDiagnostics(remoteMetrics){
    if(!diagnostics||(!split&&!dbContainer)||diagnosticsMeta.pg.length>=1200)return;
    const at=Math.round(performance.now()-start);
    const pg=split?remoteMetrics.pg:JSON.parse((await command('docker',['exec',dbContainer,'psql','-X','-At','-v','ON_ERROR_STOP=1','-U','platform_tests','-d','platform_tests','-c',pgSql],{timeout:4000})).stdout.trim());
    diagnosticsMeta.pg.push({at,...pg});
    if(split){diagnosticsMeta.serverPressure??=[];diagnosticsMeta.serverPressure.push({at,...remoteMetrics.pressure});}
    const paths=['/proc/pressure/cpu','/proc/pressure/memory','/proc/pressure/io','/sys/fs/cgroup/cpu.stat'];
    diagnosticsMeta.pressure.push({at,...Object.fromEntries(await Promise.all(paths.map(async p=>[p,await readFile(p,'utf8').catch(()=>null)])))});
  }

  // Match by server-assigned room/revision. In split mode the workload boundary
  // is the converged revision watermark, not an uncertain cross-host timestamp.
  async function collectDelivery(){
    await Promise.all(rooms.flatMap(r=>r.pages.map(async(p,i)=>{
      const m=await p.evaluate(()=>{const m=window.__BOARD_METRICS;return m?{startedAt:m.startedAt,applied:m.applied.splice(0),acks:m.acks.splice(0),dropped:m.dropped}:null;});if(!m)return;
      droppedMetrics=Math.max(droppedMetrics,m.dropped);
      const scope=r.scope.workspace+'/'+r.scope.board+'/';
      for(const ack of m.acks){
        if(!Number.isFinite(ack.committedAt)||!Number.isFinite(ack.serverAckMs))continue;
        if(!steadyStarted)continue;
        if(split){
          clockFresh();
          if(!inRevisionWindow(ack.seq,r.revisionBase))continue;
        }else if(ack.committedAt<steadyWallStart||steadyWallEnd&&ack.committedAt>steadyWallEnd)continue;
        const id=scope+ack.seq;
        if(!commits.has(id)){
          commits.set(id,{at:ack.committedAt,room:r.number,seq:ack.seq});
          const op=operations.submit??={count:0,nacks:0,sumMs:0,maxMs:0,samples:[]};
          op.count++;op.sumMs+=ack.serverAckMs;op.maxMs=Math.max(op.maxMs,ack.serverAckMs);op.samples.push(ack.serverAckMs);
          clientAcks.push(ack.clientAckMs);
        }
      }
      for(const e of m.applied){
        if(!steadyStarted||(split?!inRevisionWindow(e.seq,r.revisionBase):e.at<steadyWallStart))continue;
        const id=scope+e.seq,key=id+'/'+i;
        if(!applied.has(key))applied.set(key,{id,receiver:r.number+'/'+i,at:e.at,seq:e.seq});
      }
    })));
    for(const [key,e] of applied){
      const c=commits.get(e.id);
      if(!c||seenDeliveries.has(key))continue;
      // Negative values would indicate clock skew or incorrect timestamping;
      // do not silently clamp them into a passing distribution.
      if(split){clockFresh();assert.ok(e.at-c.at+clockUpper()>=0,'Application preceded durable COMMIT even at upper clock bound');}
      else assert.ok(e.at>=c.at,'Application preceded durable COMMIT timestamp');
      seenDeliveries.add(key);deliveryReceivers.add(e.receiver);deliveries.push(e.at-c.at);
    }
  }
  let steadyWallStart=0,steadyWallEnd=0;
  const actor=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url')).sub.replaceAll('-','');
  async function headroom(){
    const current=await numericFile('/sys/fs/cgroup/memory.current');
    const info=await readFile('/proc/meminfo','utf8'),available=Number(/MemAvailable:\s+(\d+)/.exec(info)?.[1]??0)*1024;
    if(available<1073741824||limit&&current&&limit-current<1073741824)throw new RunnerBlocked('Measured runner memory headroom below 1GiB');
  }
  const until=async(check,label,timeout=120000)=>{const end=performance.now()+timeout;while(!await check()){if(authError)throw authError;if(metricsError)throw metricsError;assert.ok(performance.now()<end,label);await wait(300);}};
  async function sample(){
    if(busy||!cdp)return;busy=true;
    try{
      const now=performance.now(),elapsed=(now-lastSample)/1000,used=process.cpuUsage(),processes=(await cdp.send('SystemInfo.getProcessInfo')).processInfo;
      let rss=0,cpu=0;for(const p of processes){
        const text=await readFile('/proc/'+p.id+'/status','utf8').catch(()=>''),bytes=Number(/VmRSS:\s+(\d+)/.exec(text)?.[1]??0)*1024;rss+=bytes;
        cpu+=Math.max(0,p.cpuTime-(cpuByPid.get(p.id)??p.cpuTime));cpuByPid.set(p.id,p.cpuTime);
      }
      const browserCpu=elapsed?cpu/elapsed*100:0,nodeCpu=elapsed?(used.user+used.system-lastNode.user-lastNode.system)/1000000/elapsed*100:0;
      const cg=await numericFile('/sys/fs/cgroup/memory.current');peakBrowserRss=Math.max(peakBrowserRss,rss);peakBrowserCpu=Math.max(peakBrowserCpu,browserCpu);peakNodeCpu=Math.max(peakNodeCpu,nodeCpu);peakCgroup=Math.max(peakCgroup,cg??0);
      lastSample=now;lastNode=used;
      if(samples.length<1200)samples.push({ms:Math.round(now-start),phase:activePhase,contexts:browser.contexts().length,browserProcessCount:processes.length,browserRssSumBytes:rss,browserCpuPercentOfOneCore:Math.round(browserCpu),nodeCpuPercentOfOneCore:Math.round(nodeCpu),cgroupBytes:cg});
      let remoteMetrics;
      if(split){await clockSample();remoteMetrics=await splitRequest('metrics');serverHost=remoteMetrics.host;}
      if(split||containerIds.length){
        const stats=split?remoteMetrics.stats:(await command('docker',['stats','--no-stream','--format','{{json .}}',...containerIds],{timeout:4000})).stdout.trim().split('\n').filter(Boolean).map(JSON.parse);
        for(const x of stats){
          const old=containerPeaks[x.Name]??{cpuPercentOfOneCore:0,memoryBytes:0,samples:0};
          const m=/([0-9.]+)\s*([kMGT]?i?B)/i.exec(x.MemUsage),unit=m?.[2]?.toUpperCase()??'B',power={B:0,KB:1,KIB:1,MB:2,MIB:2,GB:3,GIB:3,TB:4,TIB:4}[unit]??0;
          const memory=m?Number(m[1])*Math.pow(unit.includes('I')?1024:1000,power):0;
          containerPeaks[x.Name]={cpuPercentOfOneCore:Math.max(old.cpuPercentOfOneCore,parseFloat(x.CPUPerc)),memoryBytes:Math.max(old.memoryBytes,memory),samples:old.samples+1};
        }
      }
      if(activePhase===steadyPhase&&steadyStarted){await collectDelivery();await sampleDiagnostics(remoteMetrics);}await headroom();
    }catch(e){metricsError=e;}finally{busy=false;}
  }
  async function page(account,session,lessonId,allowed=true,tokenProvider){
    const context=await browser.newContext({viewport:{width:1100,height:800}});
    await context.route('**/*',r=>{const u=new URL(r.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?r.continue():r.abort();});
    const p=await context.newPage();
    if(previewLoad)p.on('websocket',ws=>{
      for(const [event,prefix] of [['framesent','sent'],['framereceived','received']])ws.on(event,({payload})=>{
        if(!steadyStarted||steadyWallEnd)return;
        wire[prefix+'Frames']++;wire[prefix+'Bytes']+=typeof payload==='string'?Buffer.byteLength(payload):payload.length;
      });
    });
    await p.exposeFunction('__BOARD_SESSION_TOKEN',tokenProvider??(()=>session));p.on('pageerror',e=>errors.push(e.message));p.on('crash',()=>errors.push('Editor process crashed'));
    await p.addInitScript(config=>{
      window.__BOARD_TEST_CONFIG=config;
      // Only record bounded timing and synthetic stroke/sequence correlation
      // while a probe is armed. No session tokens or ciphertext in results.
      const Native=window.WebSocket;
      const record=row=>{const trace=window.__TAS_LOAD_WIRE;if(trace&&trace.length<4096)trace.push({at:Date.now(),...row});};
      const read=data=>typeof data==='string'?data.split('\u001e').filter(Boolean).flatMap(raw=>{try{return [JSON.parse(raw)];}catch{return [];}}):[];
      window.WebSocket=class extends Native{
        constructor(...args){
          super(...args);this.previewPending=new Map();
          this.addEventListener('message',e=>{
            for(const msg of read(e.data)){
              if(msg.type!==3)continue;
              const request=this.previewPending.get(msg.invocationId);
              if(!request)continue;
              this.previewPending.delete(msg.invocationId);
              const frames=Array.isArray(msg.result?.previews)?msg.result.previews.map(f=>({id:f.strokeId,seq:f.sequence})):[];
              const timing=msg.result?.timing,db=timing?.db;
              const numbers=(value,keys)=>Object.fromEntries(keys.map(k=>[k,Number.isFinite(value[k])?value[k]:null]));
              const clean=timing?numbers(timing,['lockWaitMs','storeWorkMs','enteredAt','completedAt','authorizationMs','waitMs','gen0','gen1','gen2','managedBytes','threadPoolPending']):null;
              if(clean&&db&&Array.isArray(db.bucketUpperMs)&&Array.isArray(db.bucketCounts)&&db.bucketUpperMs.length<=32&&db.bucketCounts.length===db.bucketUpperMs.length+1&&[...db.bucketUpperMs,...db.bucketCounts].every(Number.isFinite)){
                clean.db={...numbers(db,['at','operationCount','failed','pending','pendingPeak','timeouts','executing','poolUsed','poolIdle','poolMax']),bucketUpperMs:db.bucketUpperMs,bucketCounts:db.bucketCounts};
              }
              record({kind:'reply',target:request.target,id:request.id,seq:request.seq,requestAt:request.at,frames,error:!!msg.error,timing:clean});
            }
          });
          this.addEventListener('close',()=>{this.previewPending.clear();});
        }
        send(data){
          for(const msg of read(data)){
            if(msg.type!==1||!['PublishPreview','WaitPreview','ExchangePreview'].includes(msg.target))continue;
            const frame=msg.target==='WaitPreview'?null:msg.arguments?.[0];
            const request={target:msg.target,id:frame?.strokeId??null,seq:frame?.sequence??null,at:Date.now()};
            this.previewPending.set(msg.invocationId,request);
            record({kind:'send',target:request.target,id:request.id,seq:request.seq});
          }
          return super.send(data);
        }
      };
    },{url:api,transport:'signalr',metrics:true,sessionProvider:true,session:{apiBase:api,accessToken:session,role:account.role,lessonId}});
    await p.goto('http://127.0.0.1:8768',{timeout:90000});
    await p.waitForFunction(t=>document.querySelector('#status')?.textContent===t,allowed?'Сохранено':'Нет доступа к занятию',{timeout:90000});
    if(!allowed){await context.close();return null;}return p;
  }
  // Editor controls never navigate. Do not wait on unrelated page navigation
  // barriers after dispatched input; scene and durability checks below still apply.
  const draw=async(p,x,y)=>{await p.getByTitle(/^Прямоугольник/).first().click({noWaitAfter:true});await p.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='rectangle');await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+65,y+45,{steps:3});await p.mouse.up();};
  // Probe real rendered peer ink while the actual pointer is still held.
  // All timestamps are taken in browser processes on the same isolated host.
  async function probePreview(room,round){
    const writerIndex=round%room.pages.length,writer=room.pages[writerIndex],peers=room.pages.filter((_,i)=>i!==writerIndex);
    const color=room.number===0?'#242631':'#dc2626',label=room.number===0?'Чёрное перо':'Красное перо';
    const selector='[data-testid=board-preview-overlay] path';
    await Promise.all(room.pages.map(p=>p.locator(selector).first().waitFor({state:'detached',timeout:5000})));
    await writer.evaluate(()=>{window.__TAS_LOAD_WIRE=[];});
    await writer.getByRole('button',{name:label,exact:true}).click();
    await writer.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
    await Promise.all(peers.map(p=>p.evaluate(({selector,color})=>{
      window.__TAS_LOAD_WIRE=[];
      const target=document.querySelector('[data-testid=board-preview-overlay]');
      if(!target)throw Error('Missing actual preview overlay');
      const state={first:null,last:null,d:null,gaps:[],paintAt:[],updates:0,foreign:false,active:null,observer:null};
      state.observer=new MutationObserver(()=>{
        for(const path of document.querySelectorAll(selector)){
          if(path.getAttribute('stroke')!==color){state.foreign=true;continue;}
          const d=path.getAttribute('d');
          if(d?.includes('L')&&d!==state.d){
            const now=Date.now();
            if(state.first===null){state.first=now;state.active=window.__BOARD_EDITOR.getSceneElements().length;}
            if(state.last!==null)state.gaps.push(now-state.last);
            state.last=now;state.d=d;state.updates++;state.paintAt.push(now);
          }
        }
      });
      state.observer.observe(target,{childList:true,subtree:true,attributes:true});window.__TAS_LOAD_PREVIEW=state;
    },{selector,color})));
    await writer.mouse.move(400,400);await writer.mouse.down();
    let started;
    try{
      await writer.evaluate(()=>{
        window.__TAS_LOAD_LOCAL={first:null,nextFrame:null};
        window.addEventListener('pointermove',()=>{
          const probe=window.__TAS_LOAD_LOCAL;probe.first=Date.now();
          requestAnimationFrame(()=>{probe.nextFrame=Date.now();});
        },{once:true,capture:true});
      });
      await writer.mouse.move(510,450,{steps:24});
      await writer.waitForFunction(()=>window.__TAS_LOAD_LOCAL?.nextFrame!==null,{},{timeout:3000});
      const local=await writer.evaluate(()=>window.__TAS_LOAD_LOCAL);started=local.first;
      assert.ok(Number.isFinite(started)&&local.nextFrame>=started,'Local pointer/animation-frame measurement missing');
      localFrames.push(local.nextFrame-started);
      await Promise.all(peers.map(p=>p.waitForFunction(()=>window.__TAS_LOAD_PREVIEW?.first!==null,{},{timeout:5000})));
      const observations=await Promise.all(peers.map(p=>p.evaluate(()=>{
        const s=window.__TAS_LOAD_PREVIEW;return {first:s.first,foreign:s.foreign,active:s.active,gaps:s.gaps,updates:s.updates,paintAt:s.paintAt,wire:window.__TAS_LOAD_WIRE};
      })));
      const {rows:writerWire,observedAt}=await writer.evaluate(()=>({rows:window.__TAS_LOAD_WIRE,observedAt:Date.now()}));
      const sent=writerWire.filter(x=>x.kind==='send'&&x.target==='PublishPreview'&&x.id&&x.seq>0);
      assert.ok(sent.length>=2,'Expected multiple actual publish frames for held moving pointer');
      const stroke=sent[0].id,sends=sent.filter(x=>x.id===stroke),bySequence=new Map();
      for(const x of sends)if(!bySequence.has(x.seq))bySequence.set(x.seq,x.at);
      const movingSends=sends.filter(x=>x.at>=started);
      for(let i=1;i<movingSends.length;i++)stages.sendIntervals.push(movingSends[i].at-movingSends[i-1].at);
      if(movingSends.length)stages.pointerToSend.push(movingSends[0].at-started);
      if(diagnostics){
        const trace=writerWire.filter(x=>x.id===stroke),strokeStart=trace.find(x=>x.kind==='strokeStart');
        assert.ok(strokeStart,'Missing actual stroke start trace');
        const cadence=classifyPreviewCadence({samples:trace.filter(x=>x.kind==='sample'),dispatches:trace.filter(x=>x.kind==='dispatch'),sends,started,observedAt});
        stages.cadence.push({room:room.number,round,publisherReadyAtStart:strokeStart.publisherReady,inputWakes:trace.filter(x=>x.kind==='scheduler'&&x.mode==='input').length,timerWakes:trace.filter(x=>x.kind==='scheduler'&&x.mode==='timer').length,...cadence});
      }
      const acks=writerWire.filter(x=>x.kind==='reply'&&x.target==='PublishPreview'&&x.id===stroke&&!x.error);
      for(const x of acks)stages.sendToAck.push(x.at-x.requestAt);
      if(diagnostics){
        const before=Object.fromEntries(timingKeys.map(k=>[k,detailed[k].length]));
        if(writerWire.length>=4096)diagnosticsMeta.traceAtCapacity++;
        for(const x of writerWire.filter(x=>x.id===stroke)){
          if(x.kind==='scheduler')add('scheduler',x.ms);
          if(x.kind==='encode'){add('encode',x.ms);add('sampleToEncode',x.sampleToEncodeMs);}
          if(x.kind==='publisherConnect')add('publisherConnect',x.ms);
          if(x.kind==='dispatch')add('inFlight',x.pending);
        }
        for(const x of acks){
          const t=x.timing;if(!t)continue;
          add('publishAuth',t.authorizationMs);add('publishLock',t.lockWaitMs);add('publishStore',t.storeWorkMs);
          // Same-host wall-clock boundaries: residuals include network, parsing
          // and dispatch/serialization. They are not pure SignalR queue timing.
          if(split)clockFresh();elapsed('publishDispatchProxy',t.enteredAt-x.requestAt-clockLower());elapsed('publishReturnProxy',x.at-t.completedAt+clockUpper());
        }
        const t=acks.at(-1)?.timing;
        if(t)diagnosticsMeta.runtime.push({room:room.number,round,gen0:t.gen0,gen1:t.gen1,gen2:t.gen2,managedBytes:t.managedBytes,threadPoolPending:t.threadPoolPending});
        if(t?.db)diagnosticsMeta.dbPool.push({room:room.number,round,...t.db});
        for(const observation of observations){
          if(observation.wire.length>=4096)diagnosticsMeta.traceAtCapacity++;
          const receipt=new Map();
          for(const x of observation.wire.filter(x=>x.kind==='reply'&&x.target==='WaitPreview'&&x.frames.some(f=>f.id===stroke))){
            const t=x.timing;
            if(t){add('receiveAuth',t.authorizationMs);add('receiveLock',t.lockWaitMs);add('receiveStore',t.storeWorkMs);add('receiveWait',t.waitMs);}
            for(const f of x.frames)if(f.id===stroke&&!receipt.has(f.seq))receipt.set(f.seq,x.at);
          }
          for(const x of observation.wire.filter(x=>x.id===stroke)){
            if(x.kind==='decode')add('decode',x.ms);
            if(x.kind==='dom'){
              add('rafWait',x.rafWaitMs);add('domWork',x.domMs);
              if(receipt.has(x.seq))elapsed('receiptToExactDom',x.at-receipt.get(x.seq));else diagnosticsMeta.missingExactDom++;
            }
          }
        }
        diagnosticsMeta.rounds.push({room:room.number,round,counts:Object.fromEntries(timingKeys.map(k=>[k,detailed[k].length-before[k]]))});
      }
      const roundStats={room:room.number,round,sends:sends.length,unique:bySequence.size,first:[],updates:[],receipts:[],render:[]};
      for(const observation of observations){
        const matched=observation.wire.filter(x=>x.kind==='reply'&&x.target==='WaitPreview'&&x.frames.some(f=>f.id===stroke));
        const firstReceipt=new Map();
        for(const x of matched)for(const f of x.frames)if(f.id===stroke&&!firstReceipt.has(f.seq))firstReceipt.set(f.seq,x.at);
        for(const [seq,at] of firstReceipt){
          const sentAt=bySequence.get(seq);
          if(sentAt!==undefined&&at>=sentAt){const ms=at-sentAt;stages.sendToReceipt.push(ms);roundStats.receipts.push(ms);}
          else stages.unmatchedReceipt++;
        }
        for(const at of observation.paintAt){
          const prior=matched.filter(x=>x.at<=at).at(-1);
          if(prior){const ms=at-prior.at;stages.receiptToDom.push(ms);roundStats.render.push(ms);}
          else stages.unmatchedDom++;
        }
        roundStats.first.push(observation.first-started);roundStats.updates.push(observation.updates);
        assert.ok(!observation.foreign,'Unexpected peer preview color across isolated rooms');
        assert.equal(observation.active,room.active,'In-progress ink must not be a durable scene element');
        assert.ok(Number.isFinite(observation.first)&&observation.first>=started,'Missing or inconsistent peer timestamp');
        previewSamples.push(observation.first-started);previewGaps.push(...observation.gaps);previewUpdates.push(observation.updates);
      }
      const roundReport={room:roundStats.room,round:roundStats.round,sends:roundStats.sends,unique:roundStats.unique,firstP95:percentile(roundStats.first),minUpdates:Math.min(...roundStats.updates),receiptP95:percentile(roundStats.receipts),renderProxyP95:percentile(roundStats.render)};
      stages.rounds.push(roundReport);
      console.log('R207_LOAD_STAGES '+JSON.stringify(roundReport));
    }finally{
      await writer.mouse.up();await writer.evaluate(()=>{delete window.__TAS_LOAD_WIRE;});
      await Promise.all(peers.map(p=>p.evaluate(()=>{window.__TAS_LOAD_PREVIEW?.observer.disconnect();delete window.__TAS_LOAD_PREVIEW;delete window.__TAS_LOAD_WIRE;})));
    }
    await converge(room,room.active+1,0);
    await Promise.all(peers.map(p=>p.locator(selector).first().waitFor({state:'detached',timeout:5000})));
  }
  async function select(p,id){
    const e=await p.evaluate(id=>window.__BOARD_EDITOR.getSceneElements().find(e=>e.id===id),id);assert.ok(e);
    await p.keyboard.press('Escape');await p.getByTitle(/^Выделение области/).first().click({noWaitAfter:true});
    await p.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='selection');
    // The synthetic grid leaves this canvas point empty. Clear the old selection
    // before touching a border: an existing selection exposes resize handles.
    await p.mouse.click(950,650);await p.waitForFunction(()=>!Object.values(window.__BOARD_EDITOR.getAppState().selectedElementIds).some(Boolean));
    await p.mouse.click(e.x+e.width/2,e.y);
    await p.waitForFunction(id=>{const s=window.__BOARD_EDITOR.getAppState().selectedElementIds;return s[id]&&Object.values(s).filter(Boolean).length===1&&window.__BOARD_EDITOR.getSceneElements().some(e=>e.id===id);},id);
  }
  async function converge(room,active,deleted){
    let previous;const t=performance.now();
    await until(async()=>{const values=await Promise.all(room.pages.map(p=>p.evaluate(editorSnapshot))),first=values[0];
      const ok=values.every(x=>x.status==='Сохранено'&&x.active===active&&x.deleted===deleted&&x.hash&&x.hash===first.hash);
      if(ok&&previous===first.hash){room.hash=first.hash;room.active=active;room.deleted=deleted;latencies.push(performance.now()-t);return true;}
      previous=ok?first.hash:undefined;return false;
    },'P4 full-state divergence in room '+room.number);
  }
  async function phase(name,run){activePhase=name;const t=performance.now();await run();phases[name]=Math.round(performance.now()-t);console.log('PASS '+label+': '+name);}
  try{
    await clockSample();
    const profiles=[accounts.north,accounts.south].slice(0,workspaceCount).map(account=>({account,tokens:[]}));
    for(const profile of profiles)subjects.add(actor(profile.account.token));
    const expiry=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url')).exp*1000;
    async function refreshSessions(){
      if(authBusy)return;authBusy=true;
      try{
        const jobs=profiles.flatMap(profile=>[{profile,role:'teacher',index:-1,token:profile.account.token},...profile.tokens.map((token,index)=>({profile,role:'student',index,token}))]).sort((a,b)=>expiry(a.token)-expiry(b.token));
        for(const job of jobs){
          const now=Date.now();if(expiry(job.token)-now>120000)continue;
          if(now<(authRetry[job.role]??0)){if(expiry(job.token)<=now)throw new Error('Actual API session expired while respecting login limiter');continue;}
          const a=job.profile.account,body=job.role==='teacher'?{workspace:a.workspace,email:a.email,password:process.env.TAS_REAL_TEST_PASSWORD}:{workspace:a.workspace,code:a.students[job.index].inviteCode};
          const response=await fetch(api+'/api/v1/'+job.role+'-sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
          if(response.status===429){authentication.rateLimited++;authRetry[job.role]=Date.now()+15000;continue;}
          assert.equal(response.status,200,'Ordinary test-session re-login');const token=(await response.json()).accessToken;
          assert.ok(actor(token)===actor(job.token),'Re-login changed principal');authentication.renewals++;
          if(job.role==='teacher')a.token=token;else job.profile.tokens[job.index]=token;
        }
      }catch(e){authError=e;}finally{authBusy=false;}
    }
    authTimer=setInterval(()=>refreshSessions(),5000);

    for(let w=0;w<workspaceCount;w++){
      const profile=profiles[w],a=profile.account;
      const g=w===0?group:await call('teacher/groups',a.token,{requestId:randomUUID(),title:'Parallel test group',memberIds:a.students.map(s=>s.membershipId),durationMinutes:60},201);
      for(let i=0;i<lessonsPerWorkspace;i++){
        const lesson=w===0&&i===0?beforeLessons.find(l=>l.groupClassId===group.id):await call('teacher/lessons',a.token,{requestId:randomUUID(),title:'Parallel test lesson '+i,lessonAt:`2026-11-17T${String(6+i).padStart(2,'0')}:00:00Z`,groupClassId:g.id,participants:a.students.map(s=>({membershipId:s.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201);
        lesson.id??=lesson.lessonId;assert.match(lesson.id,/^[0-9a-f-]{36}$/i,'Actual lesson ID required');
        const permit=await call('teacher/board-prototype/lessons/'+lesson.id+'/permit',a.token,{});
        rooms.push({number:rooms.length,profile,lesson,scope:{workspace:permit.workspace,board:permit.board},pages:[]});
      }
    }
    const loginStart=performance.now();
    for(const profile of profiles){
      const a=profile.account;assert.equal(a.students.length,20);
      for(const student of a.students.slice(0,pupilsPerRoom)){for(;;){
        // Initial logins and renewals share the unchanged student-IP limiter.
        // Give already-issued sessions priority instead of consuming the last
        // login slots with new principals while older credentials expire.
        await refreshSessions();if(authError)throw authError;
        if(authBusy||profiles.some(p=>p.tokens.some(t=>expiry(t)-Date.now()<=120000))){authentication.initialLoginDeferrals++;await wait(1000);continue;}
        const r=await fetch(api+'/api/v1/student-sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace:a.workspace,code:student.inviteCode})});
        if(r.status===429){assert.ok(performance.now()-loginStart<720000,'Login rate-limit budget exceeded');await wait(15000);continue;}
        assert.equal(r.status,200);const token=(await r.json()).accessToken;profile.tokens.push(token);subjects.add(actor(token));authentication.logins++;break;
      }}
    }
    assert.equal(subjects.size,workspaceCount*editorsPerRoom);
    if(!split){
      containerIds=(await command('docker',['ps','--filter','label=com.docker.compose.project='+project,'--format','{{.ID}}'])).stdout.trim().split('\n').filter(Boolean);
      if(diagnostics){
        dbContainer=(await command('docker',['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'])).stdout.trim();
        assert.match(dbContainer,/^[a-f0-9]{12,64}$/,'Expected exactly one isolated database container');
      }
      // Provision only the legacy-compatible fixture schema; close Node's pool before any SignalR client writes.
      journal=await openSignalRCompatibilityFixture(process.env.BOARD_TEST_DATABASE_URL);await journal.close();journal=undefined;
      await switchSignalRFixtureWriter(process.env.BOARD_TEST_DATABASE_URL,'socketio','signalr');
    }else{
      // The exact private peer prepared and fenced its own disposable database before serving HTTP.
      assert.ok(!process.env.BOARD_TEST_DATABASE_URL&&!process.env.POSTGRES_PASSWORD,'Browser runner must not receive database credentials');
    }
    const cwd=process.cwd();process.chdir(new URL('.',import.meta.url).pathname);
    try{await build({logLevel:'warn'});site=await preview({logLevel:'warn',preview:{host:'127.0.0.1',port:8768,strictPort:true}});}finally{process.chdir(cwd);}
    browser=await chromium.launch({headless:true,args:['--no-sandbox']});cdp=await browser.newBrowserCDPSession();await sample();sampler=setInterval(()=>sample(),5000);
    await phase(targetContexts+' simultaneous actual editors in '+roomCount+' rooms',async()=>{
      for(const room of rooms){
        await headroom();room.pages.push(await page({role:'teacher'},room.profile.account.token,room.lesson.id,true,()=>room.profile.account.token));
        for(let i=0;i<pupilsPerRoom;i+=3){await headroom();room.pages.push(...await Promise.all(room.profile.tokens.slice(i,Math.min(i+3,pupilsPerRoom)).map((t,j)=>page({role:'student'},t,room.lesson.id,true,()=>room.profile.tokens[i+j]))));}
        assert.equal(room.pages.length,editorsPerRoom);console.log('P4 startup contexts: '+browser.contexts().length);
      }
      assert.equal(browser.contexts().length,targetContexts);await Promise.all(rooms.map(r=>converge(r,0,0)));
    });
    await phase('parallel draw, same-element edit, delete and undo',async()=>{
      await Promise.all(rooms.flatMap(r=>r.pages.map((p,i)=>draw(p,260+(i%5)*105,150+Math.floor(i/5)*105))));await Promise.all(rooms.map(r=>converge(r,editorsPerRoom,0)));
      assert.equal(new Set(rooms.map(r=>r.hash)).size,roomCount,'Rooms mixed their scenes');
      for(const r of rooms)r.ids=await r.pages[0].evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>({id:e.id,x:e.x,y:e.y})));
      const target=r=>r.ids.find(e=>e.x===260&&e.y===150).id;
      await Promise.all(rooms.flatMap(r=>[select(r.pages[0],target(r)),select(r.pages[1],target(r))]));
      await Promise.all(rooms.flatMap(r=>[r.pages[0].keyboard.press('ArrowRight'),r.pages[1].keyboard.press('ArrowLeft')]));await Promise.all(rooms.map(r=>converge(r,editorsPerRoom,0)));
      await Promise.all(rooms.map(async r=>{const id=r.ids.find(e=>e.x===575&&e.y===150).id;await select(r.pages[3],id);await r.pages[3].keyboard.press('Backspace');}));await Promise.all(rooms.map(r=>converge(r,editorsPerRoom-1,1)));
      await Promise.all(rooms.map(r=>r.pages[3].getByRole('button',{name:'Шаг назад',exact:true}).click({noWaitAfter:true})));await Promise.all(rooms.map(r=>converge(r,editorsPerRoom,0)));
    });

    await phase('files and checkpoints across all active rooms',async()=>{
      await Promise.all(rooms.map(r=>r.pages[0].getByTestId('board-file').setInputFiles({name:'room-'+r.number+'.png',mimeType:'image/png',buffer:png})));await Promise.all(rooms.map(r=>converge(r,editorsPerRoom+1,0)));
      await Promise.all(rooms.map(r=>r.pages[0].getByTestId('board-file').setInputFiles({name:'room-'+r.number+'.pdf',mimeType:'application/pdf',buffer:pdf})));
      for(const r of rooms)await Promise.all(r.pages.map(async p=>{await showBoardFiles(p);await p.getByRole('button',{name:'room-'+r.number+'.pdf',exact:true}).waitFor();}));await Promise.all(rooms.map(r=>converge(r,editorsPerRoom+1,0)));
      await Promise.all(rooms.map(r=>r.pages[0].getByTestId('board-checkpoint').click({noWaitAfter:true})));
      await Promise.all(rooms.map(r=>r.pages[0].getByTestId('checkpoint-status').filter({hasText:/Контрольная точка: [0-9]+/}).waitFor({timeout:120000})));
      await Promise.all(rooms.map(r=>converge(r,editorsPerRoom+1,0)));
    });
    await phase('workspace isolation',async()=>{
      if(groupSoak){const a=accounts.south,response=await call('teacher-sessions',null,{workspace:a.workspace,email:a.email,password:process.env.TAS_REAL_TEST_PASSWORD});a.token=response.accessToken;}
      await page({role:'teacher'},accounts.south.token,rooms[0].lesson.id,false);
      if(!groupSoak)await page({role:'student'},profiles[0].tokens[0],rooms[lessonsPerWorkspace].lesson.id,false);
      assert.equal(new Set(rooms.map(r=>r.hash)).size,roomCount);assert.deepEqual(errors,[]);
    });
    await phase(steadyPhase,async()=>{
      // Existing image/PDF are present throughout; actual text editing, deletion,
      // undo, added images and checkpoints continue during the full15 minutes.
      await Promise.all(rooms.map(async r=>{const p=r.pages[2];await p.getByTitle(/^Текст/).first().click({noWaitAfter:true});await p.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='text');await p.mouse.click(260,700);await p.keyboard.type('Room '+r.number);await p.keyboard.press('Escape');}));
      await Promise.all(rooms.map(r=>converge(r,editorsPerRoom+2,0)));
      for(const r of rooms)r.textId=await r.pages[2].evaluate(()=>window.__BOARD_EDITOR.getSceneElements().find(e=>e.type==='text').id);
      if(split){
        while(busy)await wait(100);
        await clockSample();
        // No workload writers are active here. Capture each editor's latest
        // authoritative applied revision after scene convergence; drain setup samples.
        for(const r of rooms){
          const observed=await Promise.all(r.pages.map(async p=>{
            const m=await p.evaluate(()=>{const m=window.__BOARD_METRICS;return m?{dropped:m.dropped,applied:m.applied.splice(0).map(e=>e.seq),acks:m.acks.splice(0).length}:null;});
            assert.ok(m,'Missing editor metrics');droppedMetrics=Math.max(droppedMetrics,m.dropped);return m.applied;
          }));
          r.revisionBase=revisionBase(observed);
        }
      }
      const began=performance.now();steadyStarted=began;steadyWallStart=Date.now();let cycle=0;
      while(performance.now()-began<steadyBudget){
        const tick=performance.now();cycle++;
        await Promise.all(rooms.map(async r=>{const p=r.pages[2],e=await p.evaluate(id=>window.__BOARD_EDITOR.getSceneElements().find(e=>e.id===id),r.textId);await p.getByTitle(/^Выделение области/).first().click({noWaitAfter:true});await p.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='selection');await p.mouse.dblclick(e.x+5,e.y+e.height/2);await p.keyboard.press('ControlOrMeta+A');const text='Room '+r.number+' cycle '+cycle;await p.keyboard.type(text);await p.keyboard.press('Escape');await p.waitForFunction(({id,text})=>{const e=window.__BOARD_EDITOR.getSceneElements().find(e=>e.id===id);return (e?.originalText??e?.text)===text;},{id:r.textId,text});}));
        await Promise.all(rooms.map(r=>converge(r,r.active,0)));
        if(previewLoad&&cycle%3===1){previewRounds++;await Promise.all(rooms.map(r=>probePreview(r,previewRounds)));}
        if(cycle%3===0){
          await Promise.all(rooms.map(async r=>{await select(r.pages[3],r.ids.find(e=>e.x===575&&e.y===150).id);await r.pages[3].keyboard.press('Backspace');}));
          await Promise.all(rooms.map(r=>converge(r,r.active-1,1)));await Promise.all(rooms.map(r=>r.pages[3].getByRole('button',{name:'Шаг назад',exact:true}).click({noWaitAfter:true})));await Promise.all(rooms.map(r=>converge(r,r.active+1,0)));
        }
        if(cycle%5===0){await Promise.all(rooms.map(r=>r.pages[0].getByTestId('board-file').setInputFiles({name:'cycle-'+cycle+'.png',mimeType:'image/png',buffer:png})));await Promise.all(rooms.map(r=>converge(r,r.active+1,0)));}
        if(cycle%7===0){
          const prior=await Promise.all(rooms.map(r=>r.pages[0].getByTestId('checkpoint-status').textContent()));await Promise.all(rooms.map(r=>r.pages[0].getByTestId('board-checkpoint').click({noWaitAfter:true})));
          await Promise.all(rooms.map((r,i)=>r.pages[0].waitForFunction(old=>document.querySelector('[data-testid=checkpoint-status]')?.textContent!==old,prior[i],{timeout:120000})));await Promise.all(rooms.map(r=>converge(r,r.active,0)));
        }
        if(cycle%6===0)console.log(label+' steady seconds: '+Math.round((performance.now()-began)/1000)+'; contexts: '+browser.contexts().length);
        await wait(Math.max(0,10000-(performance.now()-tick)));
      }
      steadyDurationMs=performance.now()-began;assert.ok(steadyDurationMs>=steadyBudget);await Promise.all(rooms.map(r=>converge(r,r.active,0)));
      if(split){clearInterval(sampler);while(busy)await wait(100);await clockSample();}
      steadyWallEnd=Date.now();await collectDelivery();
    });
    clearInterval(sampler);while(busy)await wait(100);await sample();if(authError)throw authError;if(metricsError)throw metricsError;assert.ok(samples.some(s=>s.contexts===targetContexts),'Full-profile metrics missing');
    assert.ok(deliveries.length>=targetContexts*10&&deliveryReceivers.size===targetContexts&&droppedMetrics===0,'Delivery samples missing or truncated');
    assert.equal(deliveries.length,commits.size*editorsPerRoom,'Every steady committed revision must reach every editor in its room');
    if(split)for(const r of rooms){
      const acks=[...commits.values()].filter(c=>c.room===r.number).map(c=>c.seq);
      const perEditor=r.pages.map((_,i)=>[...applied.values()].filter(e=>e.receiver===r.number+'/'+i).map(e=>e.seq));
      r.revisionWindow=completeRevisionWindow(r.revisionBase,acks,perEditor);
    }
    assert.deepEqual(errors,[],'Browser errors during steady load');
    assert.equal(browser.contexts().length,targetContexts);
    if(split){clockFresh();assert.ok(deliveryUpper().every(x=>x>=0),'Invalid upper-bound delivery sample');}
    if(!smoke){
      assert.ok(percentile(deliveryUpper())<=500,'p95 live durable-frame delivery exceeded plan 500ms budget');
      assert.ok(percentile(operations.submit?.samples??[])<=2000,'p95 server submit acknowledgement exceeded plan 2s budget');
    }
    assert.ok(operations.submit?.count>=targetContexts,'Actual submit metrics missing');
    assert.ok(Object.keys(containerPeaks).length>=2,'API/database metrics missing');
    if(diagnostics){
      for(const key of timingKeys.filter(k=>k!=='publisherConnect'))assert.ok(detailed[key].length>0,'Missing SCALE-01 timing '+key);
      assert.equal(diagnosticsMeta.traceAtCapacity,0,'SCALE-01 probe trace overflow');
      assert.ok(diagnosticsMeta.pg.length>=5&&diagnosticsMeta.runtime.length>=(smoke?2:5),'Missing SCALE-01 resource evidence');
      assert.ok(diagnosticsMeta.dbPool.length>=(smoke?2:5)&&diagnosticsMeta.dbPool.some(x=>x.poolMax>0&&x.operationCount>0),'Missing Npgsql operation/pool evidence');
      assert.ok(diagnosticsMeta.dbPool.every(x=>x.pending>=0&&x.executing>=0&&x.operationCount===x.bucketCounts.reduce((a,b)=>a+b,0)),'Invalid Npgsql metric snapshot');
    }
    // Verify cold reloads after the measured phase, with the other editors still open.
    await phase('cold reload, durable scene and file recovery',async()=>{
    await Promise.all(rooms.map(async r=>{const p=r.pages.at(-1);await p.reload();await p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено',null,{timeout:120000});await converge(r,r.active,0);await showBoardFiles(p);const waiting=p.waitForEvent('download');await p.getByRole('button',{name:'room-'+r.number+'.pdf',exact:true}).click();const chunks=[];for await(const chunk of await(await waiting).createReadStream())chunks.push(chunk);assert.deepEqual(Buffer.concat(chunks),pdf);}));
    });
    if(previewLoad){
      assert.ok(previewRounds>=(smoke?2:5),'Insufficient preview rounds under sustained load');
      assert.equal(previewSamples.length,previewRounds*roomCount*(editorsPerRoom-1));
      assert.equal(localFrames.length,previewRounds*roomCount);
      assert.ok(wire.sentFrames>0&&wire.receivedFrames>0,'Missing measured WebSocket activity');
      assert.ok(previewGaps.length>0,'Missing visible geometry update intervals');
      assert.ok(stages.sendIntervals.length>0&&stages.sendToReceipt.length>0&&stages.receiptToDom.length>0,'Missing measured preview stages');
      assert.ok(previewUpdates.every(n=>n>=2),'Every peer must see multiple moving-ink updates before pointerup');
      if(split)assert.ok(stages.cadence.every(x=>x.publisherReadyAtStart),'Every editor publisher must be prewarmed before pointerdown');
      // The short four-editor target smoke enforces the same transient-ink
      // cadence and first-visible gates as the sustained profiles.
      if(!smoke||split){
        assert.ok(percentile(stages.sendIntervals)>=30&&percentile(stages.sendIntervals)<=50,'p95 measured send interval outside 30–50ms');
        assert.ok(percentile(previewSamples)<=150,'p95 remote ink first-visible exceeds 150ms target');
      }
      if(split&&smoke){
        assert.equal(new Set(stages.cadence.map(x=>x.round%editorsPerRoom)).size,editorsPerRoom,'Target smoke must exercise each editor as a moving-ink publisher');
      }
    }
    await save(smoke?'SMOKE_PASS':'PASS');console.log((smoke?'SMOKE_PASS ':'PASS ')+label+': '+roomCount+' rooms, '+workspaceCount+' workspaces, '+targetContexts+' actual editors, '+subjects.size+' identities; '+(smoke?'3min fixture smoke; not a capacity or performance PASS.':'15min mixed workload, strict convergence, isolation/recovery, delivery and durable-ack budgets PASS.'));
  }catch(e){await save(e instanceof RunnerBlocked?'BLOCKED':'FAIL',e);throw e;}
  finally{eventLoop.disable();clearInterval(authTimer);clearInterval(sampler);if(browser)await browser.close();if(site)await new Promise(r=>site.httpServer.close(r));if(journal)await journal.close();}
  async function save(status,error){
    await mkdir(new URL('.',output),{recursive:true});const measuredSteadyMs=steadyDurationMs||(steadyStarted?performance.now()-steadyStarted:0);const counts=Object.fromEntries(Object.entries(operations).map(([k,v])=>[k,{count:v.count,nacks:v.nacks,meanMs:v.count?v.sumMs/v.count:0,maxMs:v.maxMs,p50Ms:percentile(v.samples,.5),p95Ms:percentile(v.samples),p99Ms:percentile(v.samples,.99),sampleCount:v.samples.length}]));
    const result={status,topology:split?{mode:'separated-github-hosted',serverHost,clock:splitClock.samples.length?{...splitClock.summary(),guardMs:10}:null,performanceAcceptance:!smoke,revisionWindows:rooms.map(r=>({room:r.number,base:r.revisionBase??null,complete:r.revisionWindow??null}))}: {mode:'shared-runner'},profile:{targetRooms:roomCount,rooms:rooms.length,readyEditors:rooms.reduce((n,r)=>n+r.pages.length,0),perRoomReadyEditors:rooms.map(r=>r.pages.length),contexts:browser?.contexts().length??0,authenticatedIdentities:subjects.size,targetEditors:targetContexts,identitiesPerRoom:editorsPerRoom,workspaces:workspaceCount,sessionReuse:'one independent authorized identity per editor; one lesson room per workspace'},host,phases,durationMs:Math.round(performance.now()-start),scenarioSeed:previewLoad?'grid-mixed-preview-v3':'grid-mixed-v1',preview:previewLoad?{definition:'first actual pointermove to first peer SVG path containing a line, while pointer held; browser wall-clock same runner; local pointer to next RAF is a proxy, not paint latency',rounds:previewRounds,samples:previewSamples.length,p50Ms:percentile(previewSamples,.5),p95Ms:percentile(previewSamples),p99Ms:percentile(previewSamples,.99),updateGapSamples:previewGaps.length,updateGapP50Ms:percentile(previewGaps,.5),updateGapP95Ms:percentile(previewGaps),updateGapP99Ms:percentile(previewGaps,.99),visibleUpdates:previewUpdates.reduce((a,b)=>a+b,0),firstVisibleTargetMs:150,minVisibleUpdates:previewUpdates.length?Math.min(...previewUpdates):null,stages:{definition:'browser-clock publish send to matching peer wait reply; last matching reply to changed SVG is a render proxy, not physical paint; no network or CPU attribution from aggregate latency alone',metrics:Object.fromEntries(['sendIntervals','sendToAck','sendToReceipt','receiptToDom','pointerToSend'].map(k=>[k,{samples:stages[k].length,p50Ms:percentile(stages[k],.5),p95Ms:percentile(stages[k]),p99Ms:percentile(stages[k],.99)}])),unmatchedDom:stages.unmatchedDom,unmatchedReceipt:stages.unmatchedReceipt,rounds:stages.rounds,cadence:stages.cadence},localFrameSamples:localFrames.length,localNextFrameP95Ms:percentile(localFrames),wire,wireNote:'aggregate WebSocket payload bytes during steady phase, not TCP/TLS overhead',status:status==='PASS'?'MEASURED':status}:null,versions:{node:process.version,chromium:browser?.version(),excalidraw:'0.18.1',react:'18.3.1',transport:'ASP.NET Core SignalR JSON/WebSocket'},steadyDurationMs:measuredSteadyMs,delivery:{definition:split?'durable COMMIT to browser ordered application, conservative upper clock bound including 10ms guard; lower bound also recorded':'durable COMMIT completion to client ordered frame application, live steady phase only; local clock',samples:deliveries.length,receivers:deliveryReceivers.size,droppedMetrics,p50Ms:percentile(deliveryUpper(),.5),p95Ms:percentile(deliveryUpper()),...(split?{lowerP95Ms:percentile(deliveryLower()),rawP95Ms:percentile(deliveries)}:{}),expectedSamples:commits.size*editorsPerRoom},clientAck:{definition:'browser invocation including reconnect to completion',samples:clientAcks.length,p95Ms:percentile(clientAcks),p99Ms:percentile(clientAcks,.99)},connections,authentication,peakPendingOperations:peakPending,finalScenes:rooms.map(r=>({active:r.active,deleted:r.deleted})),convergenceP95Ms:percentile(latencies),operations:counts,negativeAcknowledgementsByReason:failures,
      diagnostics:diagnostics?{definition:'Isolated diagnostics; same-browser-host wall timestamps for wire/DOM; monotonic local durations; split-host dispatch/return use conservative offset bounds; dispatch/return are mixed proxies, receiveWait includes intentional long wait; PG counters are aggregate; Npgsql operation histogram and pool snapshots have fixed bins and cumulative process counters (pool pending is a count, not wait duration); RSS includes shared mappings',metrics:Object.fromEntries(timingKeys.map(k=>[k,{samples:detailed[k].length,p50:percentile(detailed[k],.5),p95:percentile(detailed[k]),p99:percentile(detailed[k],.99)}])),nodeEventLoopMs:{p50:eventLoop.percentile(50)/1e6,p95:eventLoop.percentile(95)/1e6,p99:eventLoop.percentile(99)/1e6},...diagnosticsMeta}:null,
      resources:{peakBrowserRssSumBytes:peakBrowserRss,peakBrowserCpuPercentOfOneCore:peakBrowserCpu,peakNodeCpuPercentOfOneCore:peakNodeCpu,peakCgroupBytes:peakCgroup,containerPeaks,samples,notes:'RSS is a sum of process RSS and includes shared mappings; cgroup memory is recorded separately. CPU percent uses one core=100%.'},errors:errors.slice(0,10),error:error?{name:error.name,message:String(error.message).slice(0,180)}:null,production:'NOT_RUN'};
    await writeFile(output,JSON.stringify(result,null,2));console.log('RT03 result: '+JSON.stringify({status,contexts:result.profile.contexts,identities:subjects.size,steadyDurationMs:measuredSteadyMs,deliveryP95Ms:result.delivery.p95Ms,previewP95Ms:result.preview?.p95Ms,previewUpdateGapP95Ms:result.preview?.updateGapP95Ms,previewStages:result.preview?.stages?.metrics,ackP95Ms:counts.submit?.p95Ms,convergenceP95Ms:result.convergenceP95Ms,peakBrowserRssSumBytes:peakBrowserRss,error:result.error}));
  }
}
