// Real browser reconnect on the existing disposable fixture, no capacity profile.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter,openSignalRScaleMetricsReader} from './postgres.mjs';
import {editorSnapshot,showBoardFiles,hideBoardFiles} from './browser-probes.mjs';
import {reconcileScene,sceneFingerprint} from './editor/reconcile.mjs';
import {createPreviewWire,installPointerProbe,installInkObserver,waitForInkGate,captureInkStep,finishInkStep,writeInkReport} from './scale06-ink-evidence.mjs';
import {readFile} from 'node:fs/promises';
import {provisionReaders,connectReaders,readWave,contentionResult} from './scale06-reader-contention.mjs';

assert.equal(process.env.TAS_R207_RECOVERY_CONTRACT_ONLY,'1');
assert.equal(process.env.TAS_REAL_API,'http://127.0.0.1:18081');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');
const oneOffRef='refs/heads/checks/r207-reader-contention-cbc3b24';
if(process.env.GITHUB_REF===oneOffRef){
  assert.equal(process.env.GITHUB_WORKFLOW_REF,'Arthur200014/testing-hosting/.github/workflows/r207-browser-recovery-contract.yml@'+oneOffRef);
  assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');assert.equal(process.env.TAS_R207_READER_CONTENTION,'1');
}else assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
assert.equal(process.env.TAS_BOARD_PERMIT_LIFETIME_SECONDS,'120');
assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY&&!process.env.TAS_BOARD_SIGNING_KEY);
const api=process.env.TAS_REAL_API,db=process.env.BOARD_TEST_DATABASE_URL;
const password=process.env.TAS_REAL_TEST_PASSWORD,workspace='tas-calendar-north';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const digest=elements=>createHash('sha256').update(sceneFingerprint(elements)).digest('hex');
const result={status:'FAIL',contexts:2,strokes:0,phases:[],observedUpdates:[],comparisons:[],disconnects:0,inkDiagnostics:[],inkEvidenceErrors:[],ordinaryObserver:true};
const reportPath='test-results/r207-browser-recovery.json',membersByPage=new Map();let pendingInk=null;
let journal,site,browser,budgetReader,phase='setup';
const budgetChecks=[],poolChecks=new Map();result.connectionBudget=budgetChecks;
const errors=[];
const observeReaders=process.env.TAS_R207_READER_CONTENTION==='1';
if(observeReaders){assert.equal(process.env.TAS_R207_ADMISSION_TEST,'true');assert.equal(process.env.TAS_R207_SCALE_DIAGNOSTICS,'true');
  assert.ok(!process.env.TAS_SIGNALR_RT03_LOAD||process.env.TAS_SIGNALR_RT03_LOAD==='0');}
let readerCohort=null;
async function step(name,fn){phase=name;const started=performance.now();await fn();result.phases.push({name,ms:Math.round(performance.now()-started),status:'PASS'});console.log('PASS RECOVERY: '+name);}
async function call(path,token,body,expected=200){
  const res=await fetch(api+'/api/v1/'+path,{method:body===undefined?'GET':'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
  if(res.status!==expected){const t=res.headers.get('x-tas-trace-id');await res.body?.cancel();throw Error('Recovery API status '+res.status+' expected '+expected+' traceId='+(/^[0-9a-f]{32}$/.test(t??'')?t:'unavailable'));}
  return res.json();
}
const until=async(fn,label,timeout=30000)=>{const end=Date.now()+timeout;do{if(await fn())return;await wait(150);}while(Date.now()<end);throw Error(label);};
const saved=(page,n)=>page.waitForFunction(n=>document.querySelector('#status')?.textContent==='Сохранено'&&window.__BOARD_EDITOR?.getSceneElements().length===n,n,{timeout:30000});
const full=page=>page.evaluate(()=>window.__BOARD_EDITOR.getSceneElementsIncludingDeleted());
let scope,sceneKey;
async function stored(){
  let after=0,elements=[],head=null,checkpoint=0,frames=0;
  const ids=new Set();
  for(let i=0;i<16;i++){
    const view=await journal.read(scope,after);
    if(head===null)head=view.head;
    assert.equal(view.head,head,'Durable head changed during quiescent read');
    for(const frame of [...(view.checkpoint?[view.checkpoint]:[]),...view.frames]){
      const cp=frame.kind==='checkpoint';
      assert.ok(cp?frame.seq>after:frame.seq===after+1,'Non-contiguous stored revision');
      const id=frame.user+'/'+frame.messageId;assert.ok(!ids.has(id),'Duplicate stored operation');ids.add(id);
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(frame.iv,'base64'),
        ...(cp?{additionalData:new TextEncoder().encode('tas-board-checkpoint:v1:'+scope.workspace+':'+scope.board+':'+frame.seq)}:{})},
        sceneKey,Buffer.from(frame.ciphertext,'base64'));
      const body=JSON.parse(new TextDecoder().decode(plain));
      assert.ok(Array.isArray(body.elements)&&new Set(body.elements.map(e=>e.id)).size===body.elements.length,'Invalid stored elements');
      assert.ok(!(body.attachments??[]).length&&!(frame.fileIds??[]).length,'Unexpected file in stroke-only contract');
      if(cp){assert.equal(body.kind,'checkpoint-v1');assert.equal(body.base,frame.seq);checkpoint=frame.seq;}
      else frames++;
      elements=reconcileScene(elements,body.elements,{});
      after=frame.seq;
    }
    if(!view.more){assert.equal(after,head);return {head,checkpoint,frames,elements,hash:digest(elements)};}
  }
  throw Error('Stored scene read exceeded bounded pages');
}
let lastElements=[];
async function compare(pages,n,label){
  for(const p of pages)await saved(p,n);
  let snapshot,prior=null;
  await until(async()=>{
    const dbState=await stored();
    const browserStates=await Promise.all(pages.map(async p=>({elements:await full(p),probe:await p.evaluate(editorSnapshot)})));
    const same=dbState.elements.length===n&&dbState.elements.every(e=>e.type==='freedraw'&&!e.isDeleted)&&
      new Set(dbState.elements.map(e=>e.id)).size===n&&browserStates.every(s=>
        s.probe.status==='Сохранено'&&s.probe.active===n&&s.probe.deleted===0&&
        s.elements.length===n&&new Set(s.elements.map(e=>e.id)).size===n&&digest(s.elements)===dbState.hash);
    const stable=same&&prior?.head===dbState.head&&prior?.hash===dbState.hash;
    prior=same?dbState:null;
    if(stable){snapshot=dbState;return true;}return false;
  },'Browser scene differs from durable PostgreSQL scene: '+label);
  if(pendingInk){
    const previous=new Set(lastElements.map(e=>e.id)),added=snapshot.elements.filter(e=>!previous.has(e.id));
    const source=pendingInk.observations.find(o=>o.writer);
    const hash=added.length===1?createHash('sha256').update(added[0].id).digest('hex'):null;
    pendingInk.durable={label,head:snapshot.head,sceneHash:snapshot.hash,added:added.length,elementIdHash:hash,
      heldElementIdHash:source?.page?.activeElementHash??null,sameElement:!!hash&&hash===source?.page?.activeElementHash,
      comparedBrowsers:pages.length};
    pendingInk=null;
    // Do not change recovery acceptance; record the separate observer verdict
    // and finish the original scene/reconnect checks before judging coverage.
  }
  const oldById=new Map(snapshot.elements.map(e=>[e.id,e]));
  for(const old of lastElements)assert.ok(oldById.has(old.id)&&digest([oldById.get(old.id)])===digest([old]),'Previously confirmed stroke changed or disappeared');
  lastElements=structuredClone(snapshot.elements);
  result.comparisons.push({label,active:n,head:snapshot.head,checkpoint:snapshot.checkpoint,frames:snapshot.frames,hash:snapshot.hash,browsers:pages.length});
  budgetChecks.push({label,pg:await budgetReader.sampleBudget()});
  return snapshot;
}
async function openPage(auth,role,lesson){
  const context=await browser.newContext({viewport:{width:1100,height:800}});
  const control={offline:false,routes:[],sockets:0,closed:0,joinCount:0,blocked:0};
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();
  });
  // Only test-side socket interruption; no fabricated Hub messages or responses.
  if(role==='student')await context.routeWebSocket('**/hubs/board-rt01',route=>{
    if(control.offline){control.blocked++;void route.close({code:1001,reason:'isolated connection interruption'});return;}
    const server=route.connectToServer();control.routes.push({route,server});
  });
  const page=await context.newPage(),member={page,previewWire:createPreviewWire(),role};membersByPage.set(page,member);
  page.on('pageerror',()=>errors.push('Chromium page error'));page.on('crash',()=>errors.push('Chromium crash'));
  page.on('websocket',ws=>{
    const u=new URL(ws.url());
    if(u.hostname!=='127.0.0.1'||u.pathname!=='/hubs/board-rt01'||u.search||u.hash){errors.push('Unexpected WebSocket endpoint');return;}
    control.sockets++;member.previewWire.attach(ws,(v)=>{
      const d=v?.timing?.db;if(d&&Number.isSafeInteger(d.at)&&poolChecks.size<64)poolChecks.set(d.at,d);
    });
    ws.on('close',()=>control.closed++);
    ws.on('framesent',({payload})=>{
      if(typeof payload!=='string')return;
      for(const line of payload.split(String.fromCharCode(30)).filter(Boolean)){
        try{const msg=JSON.parse(line);if(msg.type===1&&msg.target==='Join')control.joinCount++;}catch{errors.push('Invalid SignalR test frame');}
      }
    });
  });
  await page.addInitScript(installPointerProbe);
  await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:api,transport:'signalr',metrics:true,session:{apiBase:api,accessToken:auth,role,lessonId:lesson}});
  await page.goto('http://127.0.0.1:8768',{timeout:90000});await saved(page,0);
  assert.ok(control.sockets>0);
  return {page,context,control};
}
async function stroke(writer,peer,x,y,onDown){
  const color='#242631',selector='[data-testid=board-preview-overlay] path';
  await writer.getByRole('button',{name:'Чёрное перо',exact:true}).click();
  await writer.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  for(const p of [writer,peer].filter(Boolean))await p.locator(selector).first().waitFor({state:'detached',timeout:10000});
  if(peer)await peer.evaluate(({selector,color})=>{
    const target=document.querySelector('[data-testid=board-preview-overlay]');if(!target)throw Error('Missing real preview overlay');
    const s={updates:0,last:null,first:null,foreign:false};
    s.observer=new MutationObserver(()=>{for(const path of document.querySelectorAll(selector)){if(path.getAttribute('stroke')!==color){s.foreign=true;continue;}const d=path.getAttribute('d');if(d?.includes('L')&&d!==s.last){s.last=d;s.updates++;s.first??=Date.now();}}});
    s.observer.observe(target,{childList:true,subtree:true,attributes:true});window.__RECOVERY_INK=s;
  },{selector,color});
  if(peer)await peer.evaluate(installInkObserver,{selector,color});
  const writerMember=membersByPage.get(writer),peerMember=membersByPage.get(peer),members=[writerMember,peerMember].filter(Boolean);
  const driver=[];let checks=[],gateStarted=null,gateFinished=null,gatePassed=false,failed=false,observed=null;
  await writer.mouse.move(x,y);const windowStart=Date.now();await writer.mouse.down();const started=Date.now();onDown?.();
  try{
    for(let i=1;i<=16;i++){const at=Date.now();await writer.mouse.move(x+i*7,y+(i%3)*9);driver.push({at,done:Date.now(),index:i});await wait(50);}
    if(peer){
      // Original SCALE-06 predicate: >=2 distinct paths before pointerup, 5s.
      gateStarted=Date.now();
      const original=peer.waitForFunction(()=>window.__RECOVERY_INK?.updates>=2,null,{timeout:5000});
      const [oldGate,newGate]=await Promise.allSettled([original,waitForInkGate([peerMember])]);
      gateFinished=Date.now();if(newGate.status==='fulfilled')checks=newGate.value.checks;
      if(oldGate.status==='rejected')throw oldGate.reason;
      gatePassed=true;
      const v=await peer.evaluate(()=>{const s=window.__RECOVERY_INK,q=window.__S06_INK;s.observer.disconnect();q.observer.disconnect();return {updates:s.updates,first:s.first,foreign:s.foreign,sharedUpdates:q.updates,sharedForeign:q.foreign};});
      observed=v;
      assert.ok(!v.foreign&&v.updates>=2&&v.first>=started,'Moving ink not observed before release');
      result.observedUpdates.push({updates:v.updates,firstVisibleMs:v.first-started});
    }
  }catch(error){failed=true;throw error;}
  finally{
    await finishInkStep({failed,captureSuccess:!!peer,
      capture:async()=>{
        const item=await captureInkStep({members,writer:writerMember,checks,first:started,windowStart,gateStarted,gateFinished,gatePassed,driver,room:0,cycle:result.strokes+1,round:result.strokes+1,phase});
        item.originalObserver=observed;item.roles=members.map(p=>p.role);
        result.inkDiagnostics.push(item);pendingInk=item;
      },
      checkpoint:()=>writeInkReport(reportPath,{...result,partial:true}),
      release:async()=>{await writer.mouse.up();if(peer)await peer.evaluate(()=>{window.__RECOVERY_INK?.observer.disconnect();window.__S06_INK?.observer.disconnect();}).catch(()=>{});},
      onEvidenceError:kind=>result.inkEvidenceErrors.push(kind)
    });
  }
  result.strokes++;
}
try{
  const teacher=(await call('teacher-sessions',null,{workspace,email:'calendar-north@example.invalid',password})).accessToken;
  const [program]=await call('teacher/programs',teacher);
  const pupil=await call('teacher/students',teacher,{requestId:randomUUID(),programId:program.id,studentName:'Synthetic browser recovery'},201);
  const student=(await call('student-sessions',null,{workspace,code:pupil.inviteCode})).accessToken;
  if(observeReaders)readerCohort=await provisionReaders({api,call,teacher,programId:program.id,workspace});
  const item=await call('teacher/classes',teacher,{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title:'Recovery contract',durationMinutes:60},201);
  const lesson=await call('teacher/lessons',teacher,{requestId:randomUUID(),title:'Recovery contract',lessonAt:'2026-11-17T06:00:00Z',individualClassId:item.id,participants:[{membershipId:pupil.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]},201);
  const id=lesson.id??lesson.lessonId;
  assert.match(id,/^[0-9a-f-]{36}$/i);
  const permit=await call('teacher/board-prototype/lessons/'+id+'/permit',teacher,{});
  scope={workspace:permit.workspace,board:permit.board};
  sceneKey=await crypto.subtle.importKey('raw',Buffer.from(permit.sceneKey,'base64'),'AES-GCM',false,['decrypt']);
  // Initialize the disposable compatibility schema and choose the existing
  // forward-only SignalR writer before any browser connects.
  journal=await openSignalRCompatibilityFixture(db);await journal.close();journal=null;
  await switchSignalRFixtureWriter(db,'socketio','signalr');
  journal=await openSignalRCompatibilityFixture(db);
  budgetReader=await openSignalRScaleMetricsReader(db);
  budgetChecks.push({label:'baseline',pg:await budgetReader.sampleBudget()});
  const cwd=process.cwd();process.chdir(new URL('.',import.meta.url).pathname);
  try{await build({logLevel:'warn'});site=await preview({logLevel:'warn',preview:{host:'127.0.0.1',port:8768,strictPort:true}});}finally{process.chdir(cwd);}
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  let t,s,offlineState,marker,joinsBefore,closedBefore;
  await step('two real authorized browsers and empty durable scene',async()=>{
    t=await openPage(teacher,'teacher',id);s=await openPage(student,'student',id);
    assert.equal(browser.contexts().length,2);await compare([t.page,s.page],0,'initial');
  });
  await step('both publishers show multiple moving ink updates and save exact scene',async()=>{
    await stroke(t.page,s.page,300,320);await compare([t.page,s.page],1,'teacher-first');
    await stroke(s.page,t.page,450,400);await compare([t.page,s.page],2,'student-first');
    await showBoardFiles(t.page);await t.page.getByTestId('board-checkpoint').click();
    await t.page.getByTestId('checkpoint-status').filter({hasText:/Контрольная точка: [0-9]+/}).waitFor({timeout:30000});
    await hideBoardFiles(t.page);
    const checkpoint=await compare([t.page,s.page],2,'checkpoint');assert.ok(checkpoint.checkpoint>0);
  });
  await step('student transport interrupted; teacher saves while student absent',async()=>{
    marker=randomUUID();await s.page.evaluate(v=>{window.__RECOVERY_DOCUMENT=v;},marker);
    joinsBefore=s.control.joinCount;closedBefore=s.control.closed;
    assert.ok(joinsBefore>0&&s.control.routes.length>0);
    s.control.offline=true;
    const routes=s.control.routes.splice(0);
    await Promise.allSettled(routes.flatMap(({route,server})=>[route.close({code:1001,reason:'isolated connection interruption'}),server.close({code:1001})]));
    await s.page.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено',null,{timeout:30000});
    await until(()=>s.control.closed>closedBefore,'Original browser socket did not close');
    result.disconnects=s.control.closed-closedBefore;
    await stroke(t.page,null,600,480);
    offlineState=await compare([t.page],3,'teacher-while-student-absent');
    assert.ok(offlineState.frames>0&&offlineState.checkpoint>0,'Expected durable checkpoint and subsequent tail');
    assert.equal((await full(s.page)).length,2,'Disconnected learner unexpectedly received the saved stroke');
  });
  await step('same student page reconnects and recovers exact checkpoint plus tail without new writes',async()=>{
    s.control.offline=false;
    await until(()=>s.control.joinCount>joinsBefore,'No new durable browser join');
    const recovered=await compare([t.page,s.page],3,'reconnected');
    assert.equal(await s.page.evaluate(()=>window.__RECOVERY_DOCUMENT),marker,'Student page was reloaded instead of reconnected');
    assert.equal(recovered.head,offlineState.head,'Reconnect created additional stored revisions');
    assert.equal(recovered.hash,offlineState.hash,'Reconnect changed the stored scene');
  });
  await step('after reconnect both directions show moving ink and persist without duplicates',async()=>{
    await stroke(s.page,t.page,320,550);await compare([t.page,s.page],4,'student-after-reconnect');
    if(!observeReaders)await stroke(t.page,s.page,560,260);
    else{
      result.readerContention={status:'INCOMPLETE',phase:'connect-ordinary-readers'};
      const lanes=await connectReaders({api,call,cohort:readerCohort,controlBoard:scope.board});
      let wave;
      const before=result.inkDiagnostics.length;
      try{await stroke(t.page,s.page,560,260,()=>{wave=readWave(lanes);});}
      finally{
        if(!wave)lanes.forEach(x=>x.close());
        const ink=result.inkDiagnostics.length===before+1?result.inkDiagnostics.at(-1):null;
        result.readerContention=contentionResult(wave?await wave:[],ink);
      }
      assert.notEqual(result.readerContention.status,'INCOMPLETE','Missing ordinary reader/writer observations');
    }
    await compare([t.page,s.page],5,'teacher-after-reconnect');
    assert.equal(result.observedUpdates.length,4);assert.ok(result.observedUpdates.every(v=>v.updates>=2));
    assert.equal(errors.length,0,'Unexpected browser errors');
  });
  result.recoveryStatus='PASS_BROWSER_RECOVERY';
  const checks=result.inkDiagnostics.map(q=>{
    const peer=q.observations.find(o=>!o.writer),source=q.observations.find(o=>o.writer),c=peer?.chain;
    const original=q.originalObserver;
    const coverage=source?.probe==='captured'&&peer?.probe==='captured'&&
      [source,peer].every(o=>o.wire&&!o.wire.windowMayBeTruncated&&!o.wire.parseErrors&&!o.wire.pendingOmitted&&!o.wire.projectionOmitted&&
        o.page?.editorTrace&&!o.page.editorTrace.windowMayBeTruncated&&!o.page.editorTrace.invalid)&&
      source.page?.pointer&&!source.page.pointer.windowMayBeTruncated&&!peer.page?.ink?.truncated;
    return {cycle:q.cycle,roles:q.roles,originalUpdates:original?.updates??null,sharedUpdates:original?.sharedUpdates??null,
      sameObservers:!!original&&original.updates===original.sharedUpdates&&original.foreign===original.sharedForeign,
      gate:peer?.gate?.outcome??'missing',coverage:!!coverage,input:c?.input??'missing',
      exactFrames:c?.exactEditorFrames??[],strokeStarts:c?.editorStrokeStarts??[],
      sameElement:q.durable?.sameElement===true,head:q.durable?.head??null,
      durable:q.durable??null};
  });
  result.observerChecks=checks;
  const linked=checks.length===4&&!result.inkEvidenceErrors.length&&checks.every(q=>q.sameObservers&&q.coverage&&q.gate==='passed'&&q.input==='observed'&&
    q.strokeStarts.length===1&&q.exactFrames.filter(f=>f.stroke===q.strokeStarts[0]).length>=2&&q.sameElement);
  result.observerStatus=linked?'PASS_REAL_INK_OBSERVER':'INCOMPLETE_REAL_INK_OBSERVER';
  assert.ok(linked,'Real recovery passed but diagnostic observer linkage incomplete');
  result.poolGaugeSamples=[...poolChecks.values()];
  assert.equal(budgetChecks.length,9,'Missing budget checks');
  assert.ok(budgetChecks.every(x=>x.pg.groups.filter(g=>g.owner==='observer').reduce((n,g)=>n+g.count,0)===1),'Expected one existing read-only observer');
  assert.ok(result.poolGaugeSamples.some(x=>x.poolMax>0&&x.poolMaxMeasurements>0&&x.poolUsedMeasurements>0&&x.poolIdleMeasurements>0),'Missing Npgsql gauge observations');
  result.budgetStatus='PASS_BUDGET_MEASUREMENT';
  result.status='PASS_BROWSER_RECOVERY';
  console.log('SCALE06 recovery result: '+JSON.stringify({...result,inkDiagnostics:undefined}));
}catch(error){
  // Report only a bounded static phase and exception class, not raw credentials or scene.
  result.failure={phase,type:error?.name??'Error'};
  console.log('SCALE06 recovery result: '+JSON.stringify(result));
  // Expected assertion/timeout diagnostics originate in this synthetic fixture.
  throw error;
}finally{
  // Save before teardown even for successful observations; verify exact bytes
  // survive closing Chromium, Vite and the journal.
  await writeInkReport(reportPath,{...result,partial:true});
  try{await browser?.close();}finally{try{await site?.httpServer?.close();}finally{try{await journal?.close();}finally{await budgetReader?.close();}}}
  const savedReport=JSON.parse(await readFile(reportPath,'utf8'));
  assert.equal(JSON.stringify(savedReport.inkDiagnostics),JSON.stringify(result.inkDiagnostics));
  result.readableAfterCleanup=true;
  await writeInkReport(reportPath,{...result,partial:false});
}
