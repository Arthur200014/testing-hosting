// One isolated room: ordinary permit renewal, real moving ink and exact durable scene. No forced disconnection or load profile.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter,openSignalRScaleMetricsReader} from './postgres.mjs';
import {editorSnapshot} from './browser-probes.mjs';
import {reconcileScene,sceneFingerprint} from './editor/reconcile.mjs';
import {createPreviewWire,installPointerProbe,installInkObserver,waitForInkGate,captureInkStep,finishInkStep,writeInkReport} from './scale06-ink-evidence.mjs';
import {readFile} from 'node:fs/promises';

assert.equal(process.env.TAS_R207_ONE_ROOM_SMOKE,'1');
assert.equal(process.env.TAS_REAL_API,'http://127.0.0.1:18081');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');
assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
assert.equal(process.env.TAS_BOARD_PERMIT_LIFETIME_SECONDS,'120');
assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY&&!process.env.TAS_BOARD_SIGNING_KEY);
const api=process.env.TAS_REAL_API,db=process.env.BOARD_TEST_DATABASE_URL;
const password=process.env.TAS_REAL_TEST_PASSWORD,workspace='tas-calendar-north';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const digest=elements=>createHash('sha256').update(sceneFingerprint(elements)).digest('hex');
const laneTest=process.env.TAS_R207_PREVIEW_LANE_TEST==='1';
const result={status:'FAIL',contexts:2,strokes:0,phases:[],observedUpdates:[],comparisons:[],forcedDisconnects:0,inkDiagnostics:[],inkEvidenceErrors:[],ordinaryObserver:true};
const reportPath='test-results/r207-one-room-smoke.json',membersByPage=new Map();let pendingInk=null;
let journal,site,browser,budgetReader,phase='setup';
const budgetChecks=[],poolChecks=new Map();result.connectionBudget=budgetChecks;
const errors=[];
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
  const control={sockets:0,closedAt:[],joinCount:0,joinSuccess:0,permits:[],permitErrors:0};
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();
  });
  const page=await context.newPage(),member={page,previewWire:createPreviewWire(),role};membersByPage.set(page,member);
  page.on('pageerror',()=>errors.push('Chromium page error'));page.on('crash',()=>errors.push('Chromium crash'));
  // Passive HTTP observation: never call, replace or delay the application's permit request.
  page.on('response',async response=>{
    const u=new URL(response.url());
    if(u.origin!==api||u.pathname!=='/api/v1/'+role+'/board-prototype/lessons/'+lesson+'/permit'||response.request().method()!=='POST')return;
    const at=Date.now();
    try{
      if(response.status()!==200)throw Error('permit HTTP failure');
      const p=await response.json();
      if(p.workspace!==scope.workspace||p.board!==scope.board||!Number.isSafeInteger(p.expiresAt)||p.expiresAt*1000<=at||control.permits.length>=4)throw Error('permit identity or expiry');
      control.permits.push({at,expiresAt:p.expiresAt});
    }catch{control.permitErrors++;}
  });
  page.on('websocket',ws=>{
    const u=new URL(ws.url());
    if(u.hostname!=='127.0.0.1'||u.pathname!=='/hubs/board-rt01'||u.search||u.hash){errors.push('Unexpected WebSocket endpoint');return;}
    control.sockets++;member.previewWire.attach(ws,(v)=>{
      const d=v?.timing?.db;if(d&&Number.isSafeInteger(d.at)&&poolChecks.size<64)poolChecks.set(d.at,d);
    });
    ws.on('close',()=>control.closedAt.push(Date.now()));
    const joins=new Set();
    ws.on('framesent',({payload})=>{
      if(typeof payload!=='string')return;
      for(const line of payload.split(String.fromCharCode(30)).filter(Boolean)){
        try{const msg=JSON.parse(line);if(msg.type===1&&msg.target==='Join'){control.joinCount++;joins.add(msg.invocationId);}}catch{errors.push('Invalid SignalR test frame');}
      }
    });
    ws.on('framereceived',({payload})=>{
      if(typeof payload!=='string')return;
      for(const line of payload.split(String.fromCharCode(30)).filter(Boolean)){
        try{
          const msg=JSON.parse(line);
          if(msg.type===3&&joins.delete(msg.invocationId)){
            if(msg.result?.protocolVersion===1&&msg.result.workspace===scope.workspace&&msg.result.board===scope.board)control.joinSuccess++;
            else errors.push('Durable join not accepted');
          }
        }catch{errors.push('Invalid SignalR test completion');}
      }
    });
  });
  if(laneTest)await page.addInitScript(()=>{
    // Only the disposable test page. Keep all signed requests and actual
    // responses unchanged; interrupt exactly the writer's receive socket.
    const Native=window.WebSocket;let serial=0,receiver,publisher;
    class ObservedSocket extends Native{
      constructor(...args){super(...args);this.fixtureId=++serial;this.fixtureSent=0;}
      send(raw){
        if(typeof raw==='string')for(const line of raw.split(String.fromCharCode(30)).filter(Boolean)){
          const msg=JSON.parse(line);
          if(msg.type===1&&msg.target==='WaitPreview')receiver=this;
          if(msg.type===1&&msg.target==='PublishPreview'){publisher=this;this.fixtureSent++;}
        }
        return super.send(raw);
      }
    }
    window.WebSocket=ObservedSocket;
    const info=ws=>ws?{id:ws.fixtureId,sent:ws.fixtureSent,open:ws.readyState===Native.OPEN}:null;
    window.__PREVIEW_LANE_FIXTURE={
      snapshot:()=>({receiver:info(receiver),publisher:info(publisher)}),
      interrupt:()=>{if(!receiver||receiver.readyState!==Native.OPEN||!publisher||publisher.readyState!==Native.OPEN)throw Error('Both lanes must be open');const before={receiver:info(receiver),publisher:info(publisher)};receiver.close();return before;}
    };
  });
  await page.addInitScript(installPointerProbe);
  await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:api,transport:'signalr',metrics:true,session:{apiBase:api,accessToken:auth,role,lessonId:lesson}});
  await page.goto('http://127.0.0.1:8768',{timeout:90000});await saved(page,0);
  assert.ok(control.sockets>0);
  return {page,context,control};
}
async function stroke(writer,peer,x,y,interruptReader=false){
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
  const driver=[];let checks=[],gateStarted=null,gateFinished=null,gatePassed=false,failed=false,observed=null,fault=null,peerBeforeFault=null;
  await writer.mouse.move(x,y);const windowStart=Date.now();await writer.mouse.down();const started=Date.now();
  try{
    for(let i=1;i<=16;i++){
      const at=Date.now();await writer.mouse.move(x+i*7,y+(i%3)*9);driver.push({at,done:Date.now(),index:i});await wait(50);
      if(interruptReader&&i===4){
        peerBeforeFault=await peer.evaluate(()=>window.__RECOVERY_INK.updates);
        fault=await writer.evaluate(()=>window.__PREVIEW_LANE_FIXTURE.interrupt());
      }
    }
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
      if(interruptReader){
        assert.ok(fault&&v.updates-peerBeforeFault>=2,'Peer must see at least two geometry changes after reader interruption');
        await until(async()=>{const q=await writer.evaluate(()=>window.__PREVIEW_LANE_FIXTURE.snapshot());return q.receiver?.open&&q.receiver.id!==fault.receiver.id;},'Receive lane did not reconnect',5000);
        const after=await writer.evaluate(()=>window.__PREVIEW_LANE_FIXTURE.snapshot());
        assert.ok(after.publisher?.open&&after.publisher.id===fault.publisher.id&&after.publisher.sent>fault.publisher.sent,'Receive failure restarted or stalled the publisher');
        result.laneRecovery={status:'PASS_INDEPENDENT_PREVIEW_LANES',receiverBefore:fault.receiver.id,receiverAfter:after.receiver.id,publisherBefore:fault.publisher.id,publisherAfter:after.publisher.id,postFaultSends:after.publisher.sent-fault.publisher.sent,postFaultGeometryChanges:v.updates-peerBeforeFault};
      }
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
  let t,s,beforeRenewal;
  await step('two real authorized browsers and empty durable scene',async()=>{
    t=await openPage(teacher,'teacher',id);s=await openPage(student,'student',id);
    assert.equal(browser.contexts().length,2);await compare([t.page,s.page],0,'initial');
  });
  await step('both publishers show multiple moving ink updates and save exact scene',async()=>{
    await stroke(t.page,s.page,300,320);await compare([t.page,s.page],1,'teacher-first');
    await stroke(s.page,t.page,450,400);beforeRenewal=await compare([t.page,s.page],2,'student-first');
  });
  await step('ordinary scheduled permits renew in both still-open browser documents',async()=>{
    const participants=[t,s];
    const markers=participants.map(()=>randomUUID());
    await until(()=>participants.every(p=>p.control.permits.length>=1&&p.control.joinSuccess>=1),'Initial browser permits not observed');
    const before=participants.map(p=>{
      assert.equal(p.control.permits.length,1,'Unexpected early renewal');
      assert.equal(p.control.permitErrors,0);assert.equal(p.control.closedAt.length,0,'Unexpected transport loss before scheduled renewal');
      return {permit:p.control.permits[0],joins:p.control.joinSuccess};
    });
    for(let i=0;i<participants.length;i++)await participants[i].page.evaluate(marker=>{
      const status=document.querySelector('#status');if(!status)throw Error('Missing board status');
      const bad=[];const observer=new MutationObserver(()=>{
        const value=status.textContent??'';
        if(/Нет связи|Нет доступа|Не сохранено/.test(value))bad.push(value.slice(0,80));
      });
      observer.observe(status,{childList:true,characterData:true,subtree:true});
      window.__ONE_ROOM_RENEWAL={marker,bad,observer};
    },markers[i]);
    await until(()=>participants.every(p=>p.control.permits.length>=2),'Scheduled permit renewal did not occur',145000);
    await until(()=>participants.every((p,i)=>p.control.joinSuccess>before[i].joins),'Fresh durable room join not acknowledged',20000);
    const after=await compare([t.page,s.page],2,'ordinary-renewal');
    assert.equal(after.head,beforeRenewal.head,'Renewal created a durable revision');
    assert.equal(after.hash,beforeRenewal.hash,'Renewal changed the confirmed scene');
    result.renewal=[];
    for(let i=0;i<participants.length;i++){
      const p=participants[i],control=p.control,old=before[i].permit,next=control.permits[1];
      assert.equal(control.permits.length,2,'Unexpected extra permit request');
      assert.equal(control.permitErrors,0);
      assert.ok(next.expiresAt>old.expiresAt,'Permit expiry not extended');
      assert.ok(next.at>=old.expiresAt*1000-20000&&next.at<old.expiresAt*1000,'Not an ordinary pre-expiry renewal');
      assert.ok(control.closedAt.every(at=>at>=next.at-1000),'Transport interrupted before ordinary renewal');
      const state=await p.page.evaluate(()=>{const r=window.__ONE_ROOM_RENEWAL;if(!r)return null;r.observer.disconnect();return {marker:r.marker,errors:r.bad.length};});
      assert.equal(state?.marker,markers[i],'Browser document reloaded');
      assert.equal(state.errors,0,'User-visible connection or save error during scheduled renewal');
      result.renewal.push({role:i===0?'teacher':'student',expiryExtendedSeconds:next.expiresAt-old.expiresAt,
        issuedBeforeExpiryMs:old.expiresAt*1000-next.at,acknowledgedJoins:control.joinSuccess-before[i].joins,
        normalSocketClosures:control.closedAt.length,documentPreserved:true,visibleErrors:state.errors});
    }
  });
  await step('both directions still show moving ink and persist after ordinary renewal',async()=>{
    await stroke(s.page,t.page,320,550);await compare([t.page,s.page],3,'student-after-renewal');
    await stroke(t.page,s.page,560,260);await compare([t.page,s.page],4,'teacher-after-renewal');
    assert.equal(result.observedUpdates.length,4);assert.ok(result.observedUpdates.every(v=>v.updates>=2));
    assert.equal(errors.length,0,'Unexpected browser errors');
  });
  if(laneTest)await step('receive-only interruption during held real stroke preserves publisher and durable scene',async()=>{
    await stroke(t.page,s.page,360,470,true);await compare([t.page,s.page],5,'reader-interrupted');
    assert.equal(result.laneRecovery?.status,'PASS_INDEPENDENT_PREVIEW_LANES');assert.equal(errors.length,0);
  });
  result.renewalStatus='PASS_ORDINARY_RENEWAL';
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
  const linked=checks.length===(laneTest?5:4)&&!result.inkEvidenceErrors.length&&checks.every(q=>q.sameObservers&&q.coverage&&q.gate==='passed'&&q.input==='observed'&&
    q.strokeStarts.length===1&&q.exactFrames.filter(f=>f.stroke===q.strokeStarts[0]).length>=2&&q.sameElement);
  result.observerStatus=linked?'PASS_REAL_INK_OBSERVER':'INCOMPLETE_REAL_INK_OBSERVER';
  assert.ok(linked,'Real recovery passed but diagnostic observer linkage incomplete');
  result.poolGaugeSamples=[...poolChecks.values()];
  assert.equal(budgetChecks.length,laneTest?8:7,'Missing budget checks');
  assert.ok(budgetChecks.every(x=>x.pg.groups.filter(g=>g.owner==='observer').reduce((n,g)=>n+g.count,0)===1),'Expected one existing read-only observer');
  const ceiling=Number(process.env.TAS_ONE_ROOM_MAX_CLIENTS);assert.ok(Number.isSafeInteger(ceiling)&&ceiling>0);
  assert.ok(budgetChecks.every(x=>x.pg.clientBackends<=ceiling&&x.pg.clientBackends+20<=x.pg.maxConnections-x.pg.superuserReserved-x.pg.reserved),'Fixture exceeded declared ordinary budget or reserve');
  result.budgetStatus='PASS_BUDGET_MEASUREMENT';
  result.status='PASS_ONE_ROOM_SMOKE';
  console.log('ONE_ROOM_SMOKE '+JSON.stringify({...result,inkDiagnostics:undefined}));
}catch(error){
  // Report only a bounded static phase and exception class, not raw credentials or scene.
  result.failure={phase,type:error?.name??'Error'};
  console.log('ONE_ROOM_SMOKE '+JSON.stringify(result));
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
