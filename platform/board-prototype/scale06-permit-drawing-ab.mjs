// Ordinary drawing A/B: same authorized scopes, same real browsers and HTTP fanout.
// Compare connected idle vs moving ink, on the disposable local fixture only.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {build,preview} from 'vite';
import {chromium} from '@playwright/test';
import {editorSnapshot} from './browser-probes.mjs';
import {reconcileScene,sceneFingerprint} from './editor/reconcile.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {createScale06PermitFlight,PERMIT_HEADROOM_MS} from './scale06-session.mjs';
import {openSignalRScaleMetricsReader,openSignalRCompatibilityFixture,switchSignalRFixtureWriter} from './postgres.mjs';

assert.equal(process.env.TAS_R207_DRAWING_AB_ONLY,'1');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
assert.equal(process.env.GITHUB_EVENT_NAME,'push');
assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
assert.equal(process.env.TAS_REAL_API,'http://127.0.0.1:18081');
assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
assert.equal(process.env.TAS_BOARD_PERMIT_LIFETIME_SECONDS,'120');
assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY&&!process.env.TAS_BOARD_SIGNING_KEY);
const api=process.env.TAS_REAL_API+'/api/v1/',password=process.env.TAS_REAL_TEST_PASSWORD;
const result={status:'INCOMPLETE',variable:'ordinary moving ink during fixed HTTP permit fanout',students:32,teachers:2,boards:8,order:['A','B','B','A'],rounds:[],requests:[],contexts:2,browserPermitRequests:[],comparisons:[],observedUpdates:[],sceneWrites:0};
let round=null,inflight=0,metrics,journal,site,browser,scope,sceneKey;
let activeRound=null,activeWait=null;
const publishObservers=new WeakMap(),submitObservers=new WeakMap();
const exposure=process.env.TAS_R207_AB_EXPOSURE??'moving-ink';
assert.ok(['moving-ink','durable-save'].includes(exposure),'Unknown fixture exposure');
result.exposure=exposure;
result.waitTrace=[];result.sceneDiagnostics=[];
const errors=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const digest=elements=>createHash('sha256').update(sceneFingerprint(elements)).digest('hex');
const safeId=value=>/^[0-9a-f]{32}$/.test(value??'')?value:null;
async function call(path,token,body,expected=200,signal,scopeIndex){
  const tracked=scopeIndex!==undefined;
  const started=performance.now();let record;
  if(tracked){assert.ok(round);record={arm:round.arm,round:round.index,scope:scopeIndex,startedAt:Date.now(),endedAt:null,status:null,requestId:null,traceId:null,elapsedMs:null};result.requests.push(record);inflight++;round.peakInflight=Math.max(round.peakInflight,inflight);}
  try{
    const res=await fetch(api+path,{method:body===undefined?'GET':'POST',
      headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
    if(record){record.status=res.status;record.requestId=safeId(res.headers.get('x-request-id'));record.traceId=safeId(res.headers.get('x-tas-trace-id'));}
    if(res.status!==expected){await res.body?.cancel();throw Error('Unexpected HTTP status '+res.status+' expected '+expected);}
    if(record)assert.ok(record.requestId,'Missing server request ID');
    return await res.json();
  }catch(e){if(record)record.failure=e?.name==='TimeoutError'?'timeout':e?.name==='AbortError'?'cancelled':record.status===null?'transport':'response-or-invariant';throw e;}
  finally{if(record){record.elapsedMs=performance.now()-started;record.endedAt=Date.now();inflight--;console.log('DRAWING_AB_CLIENT '+JSON.stringify(record));}}
}
function identity(token){const c=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));return {token,subject:c.sub,expiresAt:c.exp*1000};}
async function createScopes(side,offset){
  const workspace='tas-calendar-'+side;
  const teacher=(await call('teacher-sessions',null,{workspace,email:'calendar-'+side+'@example.invalid',password})).accessToken;
  const [program]=await call('teacher/programs',teacher);
  const scopes=[];
  for(let room=0;room<4;room++){
    const pupils=[];
    for(let i=0;i<4;i++){
      const s=await call('teacher/students',teacher,{requestId:randomUUID(),programId:program.id,studentName:'Synthetic permit A/B '+side+' '+room+' '+i},201);
      const auth=identity((await call('student-sessions',null,{workspace,code:s.inviteCode})).accessToken);
      pupils.push({membershipId:s.membershipId,auth});
    }
    const group=await call('teacher/groups',teacher,{requestId:randomUUID(),title:'Permit A/B '+side+' '+room,memberIds:pupils.map(p=>p.membershipId),durationMinutes:60},201);
    const lesson=await call('teacher/lessons',teacher,{requestId:randomUUID(),title:'Permit A/B '+side+' '+room,lessonAt:new Date(Date.UTC(2026,10,17,6+2*room)).toISOString(),groupClassId:group.id,participants:pupils.map(p=>({membershipId:p.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}))},201);
    const id=lesson.id??lesson.lessonId;assert.match(id,/^[0-9a-f-]{36}$/i);
    const expected=await call('teacher/board-prototype/lessons/'+id+'/permit',teacher,{});
    for(const pupil of pupils){
      const index=offset+scopes.length;
      let issued=0;
      const flight=createScale06PermitFlight({
        acquireIdentity:async()=>pupil.auth,
        issuePermit:async(auth,signal)=>{
          issued++;
          const p=await call('student/board-prototype/lessons/'+id+'/permit',auth.token,{},200,signal,index);
          assert.ok(p.workspace===expected.workspace&&p.board===expected.board&&p.role==='editor'&&p.keyVersion===1,'Invalid original scope/role');
          assert.ok(Buffer.from(p.sceneKey,'base64').length===32&&p.expiresAt*1000<=auth.expiresAt&&p.expiresAt*1000<=Date.now()+120000,'Invalid original key/TTL');
          return p;
        }
      });
      scopes.push({flight,index,subject:pupil.auth.subject,board:expected.workspace+'/'+expected.board,lesson:id,teacher,student:pupil.auth.token,permit:expected,get issued(){return issued;}});
    }
  }
  return scopes;
}
const until=async(fn,label,timeout=30000)=>{const end=Date.now()+timeout;do{if(await fn())return;await wait(150);}while(Date.now()<end);throw Error(label);};
const saved=(page,n)=>page.waitForFunction(n=>document.querySelector('#status')?.textContent==='Сохранено'&&window.__BOARD_EDITOR?.getSceneElements().length===n,n,{timeout:30000});
const full=page=>page.evaluate(()=>window.__BOARD_EDITOR.getSceneElementsIncludingDeleted());
const safeStatus=status=>status==='Сохранено'?'saved':status==='Не сохранено'?'unsaved':status?.startsWith('Не сохранено:')?'save-error':status?.startsWith('Нет связи')?'disconnected':status?.startsWith('Нет доступа')?'access-or-connection-error':status==='Загрузка доски'?'loading':'other';
const describeElements=elements=>({active:elements.filter(e=>!e.isDeleted).length,total:elements.length,deleted:elements.filter(e=>e.isDeleted).length,hash:digest(elements),
  elements:elements.slice(0,16).map(e=>({idHash:createHash('sha256').update(e.id).digest('hex'),version:e.version,deleted:!!e.isDeleted,type:e.type,points:e.points?.length??null}))});
async function observeScene(label,pages){
  // Evidence only. A failed observer must not turn a failed gate into PASS.
  // Never preserve raw element contents, auth tokens, or arbitrary error text.
  const bounded=async(fn)=>{
    let timer;
    try{return await Promise.race([fn(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Observation deadline')),4000);})]);}
    catch(e){return {unavailable:true,type:e?.name??'Error'};}
    finally{clearTimeout(timer);}
  };
  const entry={label,at:Date.now(),wait:activeWait,
    browsers:await Promise.all(pages.map(async(page,index)=>({role:index===0?'teacher':'student',...await bounded(async()=>{
      const v=await page.evaluate(()=>{
        const api=window.__BOARD_EDITOR,m=window.__BOARD_METRICS;
        return {status:document.querySelector('#status')?.textContent??null,elements:api?.getSceneElementsIncludingDeleted()??[],
          pending:window.__TAS_BOARD_HAS_PENDING?.()??null,
          editing:!!api?.getAppState().newElement,
          applied:m?.applied.slice(-16).map(x=>({seq:x.seq,at:x.at}))??[],
          acks:m?.acks.slice(-16).map(x=>({seq:x.seq,clientAckMs:x.clientAckMs,serverAckMs:x.serverAckMs}))??[],dropped:m?.dropped??null};
      });
      return {status:safeStatus(v.status),pending:v.pending,editing:v.editing,applied:v.applied,acks:v.acks,dropped:v.dropped,...describeElements(v.elements)};
    })}))),
    durable:await bounded(async()=>{
      const view=await stored();
      return {head:view.head,checkpoint:view.checkpoint,frames:view.frames,...describeElements(view.elements)};
    })};
  result.sceneDiagnostics.push(entry);
  console.log('DRAWING_AB_SCENE_DIAGNOSTIC '+JSON.stringify(entry));
}
async function trackedWait(label,stage,role,expected,fn){
  const item={label,stage,role,expected,startedAt:Date.now(),outcome:'pending'};
  result.waitTrace.push(item);activeWait=item;
  try{const value=await fn();item.outcome='pass';activeWait=null;return value;}
  catch(e){item.outcome='fail';item.type=e?.name??'Error';throw e;}
  finally{item.elapsedMs=Date.now()-item.startedAt;}
}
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
  try{
    for(const [index,p] of pages.entries())await trackedWait(label,'saved-status-and-active-count',index===0?'teacher':'student',n,()=>saved(p,n));
  let snapshot,prior=null;
  await trackedWait(label,'stable-full-scene-and-durable-hash','both',n,()=>until(async()=>{
    const dbState=await stored();
    const browserStates=await Promise.all(pages.map(async p=>({elements:await full(p),probe:await p.evaluate(editorSnapshot)})));
    const same=dbState.elements.length===n&&dbState.elements.every(e=>e.type==='freedraw'&&!e.isDeleted)&&
      new Set(dbState.elements.map(e=>e.id)).size===n&&browserStates.every(s=>
        s.probe.status==='Сохранено'&&s.probe.active===n&&s.probe.deleted===0&&
        s.elements.length===n&&new Set(s.elements.map(e=>e.id)).size===n&&digest(s.elements)===dbState.hash);
    const stable=same&&prior?.head===dbState.head&&prior?.hash===dbState.hash;
    prior=same?dbState:null;
    if(stable){snapshot=dbState;return true;}return false;
  },'Browser scene differs from durable PostgreSQL scene: '+label));
  const oldById=new Map(snapshot.elements.map(e=>[e.id,e]));
  for(const old of lastElements)assert.ok(oldById.has(old.id)&&digest([oldById.get(old.id)])===digest([old]),'Previously confirmed stroke changed or disappeared');
  lastElements=structuredClone(snapshot.elements);
  result.comparisons.push({label,active:n,head:snapshot.head,checkpoint:snapshot.checkpoint,frames:snapshot.frames,hash:snapshot.hash,browsers:pages.length});
  return snapshot;
  }catch(e){await observeScene(label,pages);throw e;}
}

async function openPage(auth,role,lesson){
  const context=await browser.newContext({viewport:{width:1100,height:800}});
  const control={sockets:0,closed:0,joinCount:0};
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();
  });
  const page=await context.newPage();
  page.on('response',response=>{
    const url=new URL(response.url());
    if(url.origin!==process.env.TAS_REAL_API||!/^\/api\/v1\/student\/board-prototype\/lessons\/[0-9a-f-]{36}\/permit$/i.test(url.pathname))return;
    const headers=response.headers();
    const entry={requestId:safeId(headers['x-request-id']),traceId:safeId(headers['x-tas-trace-id']),status:response.status(),round:activeRound?.index??null,at:Date.now()};
    result.browserPermitRequests.push(entry);console.log('DRAWING_AB_BROWSER_PERMIT '+JSON.stringify(entry));
  });
  page.on('pageerror',()=>errors.push('Chromium page error'));page.on('crash',()=>errors.push('Chromium crash'));
  page.on('websocket',ws=>{
    const u=new URL(ws.url());
    if(u.hostname!=='127.0.0.1'||u.pathname!=='/hubs/board-rt01'||u.search||u.hash){errors.push('Unexpected WebSocket endpoint');return;}
    control.sockets++;
    ws.on('close',()=>control.closed++);
    const submissions=new Map();
    ws.on('framesent',({payload})=>{
      if(typeof payload!=='string')return;
      for(const line of payload.split(String.fromCharCode(30)).filter(Boolean)){
        let msg;
        try{msg=JSON.parse(line);}catch{errors.push('Invalid SignalR test frame');continue;}
        if(msg.type===1&&msg.target==='Join')control.joinCount++;
        // Passive Playwright event on an actual outbound publisher invocation.
        // Never intercept, delay or replace network traffic or inspect ink payload.
        if(msg.type===1&&msg.target==='PublishPreview')publishObservers.get(page)?.();
        if(msg.type===1&&msg.target==='SubmitLegacy'&&typeof msg.invocationId==='string'){
          const event={sentAt:Date.now(),completedAt:null,ackOk:null};
          submissions.set(msg.invocationId,event);
          submitObservers.get(page)?.(event);
        }
      }
    });
    ws.on('framereceived',({payload})=>{
      if(typeof payload!=='string')return;
      for(const line of payload.split(String.fromCharCode(30)).filter(Boolean)){
        let msg;try{msg=JSON.parse(line);}catch{continue;}
        if(msg.type!==3)continue;
        const event=submissions.get(msg.invocationId);if(!event)continue;
        event.completedAt=Date.now();event.ackOk=!msg.error&&msg.result?.ok===true;
        submissions.delete(msg.invocationId);
      }
    });
  });
  await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:process.env.TAS_REAL_API,transport:'signalr',metrics:true,session:{apiBase:process.env.TAS_REAL_API,accessToken:auth,role,lessonId:lesson}});
  await page.goto('http://127.0.0.1:8768',{timeout:90000});await saved(page,0);
  assert.ok(control.sockets>0);
  return {page,context,control};
}

async function stroke(writer,peer,x,y,onDrawing){
  let renewal=null,trigger=null,armed=false,saveEvent=null,releasedAt=null,resolveEvent;
  const saveSignal=new Promise(resolve=>{resolveEvent=resolve;});
  const color='#242631',selector='[data-testid=board-preview-overlay] path';
  await writer.getByRole('button',{name:'Чёрное перо',exact:true}).click();
  await writer.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  for(const p of [writer,peer].filter(Boolean))await p.locator(selector).first().waitFor({state:'detached',timeout:10000});
  if(peer)await peer.evaluate(({selector,color})=>{
    const target=document.querySelector('[data-testid=board-preview-overlay]');if(!target)throw Error('Missing real preview overlay');
    const s={updates:0,last:null,first:null,foreign:false,times:[]};
    s.observer=new MutationObserver(()=>{for(const path of document.querySelectorAll(selector)){if(path.getAttribute('stroke')!==color){s.foreign=true;continue;}const d=path.getAttribute('d');if(d?.includes('L')&&d!==s.last){s.last=d;s.updates++;s.first??=Date.now();if(s.times.length<256)s.times.push(Date.now());}}});
    s.observer.observe(target,{childList:true,subtree:true,attributes:true});window.__RECOVERY_INK=s;
  },{selector,color});
  await writer.mouse.move(x,y);await writer.mouse.down();const started=Date.now();
  try{
    for(let i=1;i<=16;i++){
      if(i===5&&onDrawing&&exposure==='moving-ink'){
        await peer.waitForFunction(()=>window.__RECOVERY_INK?.updates>=2,null,{timeout:5000});
        armed=true;
        // Arm before the next ordinary move. Launch the same batch exactly
        // once when the writer really sends its next PublishPreview frame.
        // No artificial HTTP delay, extra moves, retries or changed cadence.
        publishObservers.set(writer,()=>{
          if(!armed||renewal)return;
          armed=false;publishObservers.delete(writer);
          trigger={event:'PublishPreview.framesent',at:Date.now(),move:i};
          renewal=onDrawing();
        });
      }
      await writer.mouse.move(x+i*7,y+(i%3)*9);await wait(50);
    }
    if(peer){
      // Original SCALE-06 predicate: >=2 distinct paths before pointerup, 5s.
      await peer.waitForFunction(()=>window.__RECOVERY_INK?.updates>=2,null,{timeout:5000});
      const v=await peer.evaluate(()=>{const s=window.__RECOVERY_INK;s.observer.disconnect();return {updates:s.updates,first:s.first,foreign:s.foreign,times:s.times};});
      assert.ok(!v.foreign&&v.updates>=2&&v.first>=started,'Moving ink not observed before release');
      result.observedUpdates.push({round:activeRound?.index??null,updates:v.updates,firstVisibleMs:v.first-started});
      if(activeRound){activeRound.ink={startedAt:started,checkedAt:Date.now(),updates:v.updates,times:v.times,trigger};}
    }
  }finally{
    armed=false;publishObservers.delete(writer);
    if(onDrawing&&exposure==='durable-save'&&activeRound?.ink){
      await writer.evaluate(()=>{window.__AB_POINTER_UP_AT=null;window.addEventListener('pointerup',()=>{window.__AB_POINTER_UP_AT=Date.now();},{capture:true,once:true});});
      releasedAt=Date.now();
      submitObservers.set(writer,event=>{
        if(saveEvent)return;
        saveEvent=event;submitObservers.delete(writer);
        trigger={event:'SubmitLegacy.framesent',at:event.sentAt};
        renewal=onDrawing();resolveEvent();
      });
    }
    await writer.mouse.up();
    if(activeRound?.ink)activeRound.ink.releasedAt=Date.now();
    if(peer)await peer.evaluate(()=>window.__RECOVERY_INK?.observer.disconnect()).catch(()=>{});
    if(onDrawing&&exposure==='durable-save'&&releasedAt!==null){
      let timer;
      try{await Promise.race([saveSignal,new Promise(resolve=>{timer=setTimeout(resolve,30000);})]);}
      finally{clearTimeout(timer);submitObservers.delete(writer);}
      activeRound.save={releaseDispatchAt:releasedAt,pointerUpAt:await writer.evaluate(()=>window.__AB_POINTER_UP_AT),trigger,invocation:saveEvent};
      if(renewal)await renewal;
      if(saveEvent)await until(()=>saveEvent.completedAt!==null,'Missing durable completion');
    }else if(renewal)await renewal;
  }
  // Counts finished pointer strokes; durable confirmation is separate in comparisons.
  result.sceneWrites++;
}

let phase='setup';
try{
  const north=await createScopes('north',0),south=await createScopes('south',16);
  const scopes=north.flatMap((s,i)=>[s,south[i]]);
  assert.equal(scopes.length,32);assert.equal(new Set(scopes.map(s=>s.subject)).size,32);assert.equal(new Set(scopes.map(s=>s.board)).size,8);
  const selected=north[0],db=process.env.BOARD_TEST_DATABASE_URL;
  scope={workspace:selected.permit.workspace,board:selected.permit.board};
  sceneKey=await crypto.subtle.importKey('raw',Buffer.from(selected.permit.sceneKey,'base64'),'AES-GCM',false,['decrypt']);
  const idleBoards=[...new Map(scopes.filter(s=>s.board!==selected.board).map(s=>[s.board,{workspace:s.permit.workspace,board:s.permit.board}])).values()];
  assert.equal(idleBoards.length,7);
  journal=await openSignalRCompatibilityFixture(db);await journal.close();journal=null;
  await switchSignalRFixtureWriter(db,'socketio','signalr');
  journal=await openSignalRCompatibilityFixture(db);metrics=await openSignalRScaleMetricsReader(db);
  const cwd=process.cwd();process.chdir(new URL('.',import.meta.url).pathname);
  try{await build({logLevel:'warn'});site=await preview({logLevel:'warn',preview:{host:'127.0.0.1',port:8768,strictPort:true}});}finally{process.chdir(cwd);}
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const t=await openPage(selected.teacher,'teacher',selected.lesson),s=await openPage(selected.student,'student',selected.lesson);
  assert.equal(browser.contexts().length,2);
  await compare([t.page,s.page],0,'initial');
  // Same warmup, same connected clients for all measured waves.
  phase='warmup teacher';
  await stroke(t.page,s.page,300,260);
  const first=await compare([t.page,s.page],1,'warmup-teacher');
  assert.equal(first.head,1,'Expected one durable warmup revision');
  phase='warmup student';
  await stroke(s.page,t.page,450,320);
  let count=2,before=await compare([t.page,s.page],count,'warmup');
  assert.equal(before.head,2,'Expected two durable warmup revisions');
  result.preparation={status:'PASS',strokes:2,head:before.head,hash:before.hash};
  console.log('DRAWING_AB_PREPARATION '+JSON.stringify(result.preparation));
  const controls=[t.control,s.control];
  const initialBrowserPermitCount=result.browserPermitRequests.length;
  assert.ok(initialBrowserPermitCount>0&&result.browserPermitRequests.every(q=>q.status===200&&q.requestId&&q.round===null),'Missing initial authorized browser permit');
  const initialSockets=controls.map(c=>({sockets:c.sockets,closed:c.closed,joinCount:c.joinCount}));
  const exposureLimits=[];
  for(const [index,arm] of result.order.entries()){
    phase='wave '+index+' '+arm;
    round={index,arm,width:32,peakInflight:0,completed:0,failed:0,dbBefore:await metrics.sample(),dbAfter:null,ink:null,sceneBefore:{head:before.head,hash:before.hash,active:count},sceneAfter:null};
    result.rounds.push(round);activeRound=round;
    const offset=result.requests.length;
    const started=performance.now();
    const batch=async()=>{
      const begin=performance.now();
      const outcomes=await Promise.allSettled(scopes.map(async q=>{
        const values=await Promise.allSettled(Array.from({length:4},()=>q.flight.renew(PERMIT_HEADROOM_MS)));
        if(values.some(v=>v.status!=='fulfilled'))throw Error('Permit flight failed');
        assert.ok(values.every(v=>v.value===values[0].value),'Shared flight did not coalesce');
        assert.equal(q.issued,index+1,'Unexpected extra issuance');
      }));
      round.completed=outcomes.filter(x=>x.status==='fulfilled').length;
      round.failed=outcomes.length-round.completed;round.issuanceMs=performance.now()-begin;
    };
    if(arm==='A'){
      // Real sockets stay connected, no editing; same start offset as drawing.
      await wait(200);await batch();await wait(600);
    }else{
      const writer=index===1?t.page:s.page,peer=index===1?s.page:t.page;
      await stroke(writer,peer,380+index*50,440+index*40,batch);
      count++;
    }
    activeRound=null;
    round.elapsedMs=performance.now()-started;round.dbAfter=await metrics.sample();
    const rows=result.requests.slice(offset);
    assert.equal(inflight,0);
    // If the passive event never fired, preserve the scene and stop: there
    // is no matched HTTP series to compare and no reason to inject traffic.
    if(arm==='B'&&!(exposure==='durable-save'?round.save?.trigger:round.ink?.trigger)){
      const after=await compare([t.page,s.page],count,'wave-'+index+'-'+arm);
      round.sceneAfter={head:after.head,hash:after.hash,active:count};
      assert.equal(after.head,before.head+1,'Unexpected durable revision change');
      result.exposureLimits=[...exposureLimits,{round:index,reason:'no-observed-exposure-event'}];
      throw Error('No observed exposure frame to synchronize issuance');
    }
    assert.equal(rows.length,32);assert.equal(round.peakInflight,32);
    if(round.failed){result.status='OBSERVED_FAILURE';break;}
    assert.equal(round.completed,32);
    if(arm==='B'){
      assert.ok(round.ink&&round.ink.updates>=2,'Missing moving-ink evidence');
      const lo=Math.min(...rows.map(q=>q.startedAt)),hi=Math.max(...rows.map(q=>q.endedAt));
      if(exposure==='durable-save'){
        const v=round.save?.invocation;
        assert.ok(v&&v.ackOk===true&&v.completedAt>=v.sentAt&&Number.isFinite(round.save.pointerUpAt)&&v.sentAt>=round.save.pointerUpAt,'Missing successful post-pointerup durable ACK');
        const hits=rows.filter(q=>Math.max(v.sentAt,q.startedAt)<Math.min(v.completedAt,q.endedAt));
        round.overlap={firstRequestAt:lo,lastResponseAt:hi,submitSentAt:v.sentAt,submitCompletedAt:v.completedAt,submitAckMs:v.completedAt-v.sentAt,overlappedRequestIds:hits.map(q=>q.requestId),requestsDuringSave:hits.length};
        if(!hits.length)exposureLimits.push({round:index,reason:'strict-save-overlap-not-observed',...round.overlap});
      }else{
      // Strict per-request overlap, not just the envelope of the batch.
      // Equal millisecond timestamps are ambiguous and do not count.
      const hits=round.ink.times.filter(at=>at>round.ink.trigger.at&&rows.some(q=>q.startedAt<at&&at<q.endedAt));
      round.overlap={firstRequestAt:lo,lastResponseAt:hi,requestsDuringInk:rows.filter(q=>q.startedAt>=round.ink.startedAt&&q.endedAt<=round.ink.checkedAt).length,
        pathUpdatesDuringRequests:hits.length,overlapTimes:hits,
        overlappedRequestIds:rows.filter(q=>hits.some(at=>q.startedAt<at&&at<q.endedAt)).map(q=>q.requestId)};
      if(round.overlap.requestsDuringInk!==32||!hits.length)exposureLimits.push({round:index,reason:'strict-overlap-not-observed',...round.overlap});
      }
    }
    const after=await compare([t.page,s.page],count,'wave-'+index+'-'+arm);
    round.sceneAfter={head:after.head,hash:after.hash,active:count};
    assert.equal(after.head,before.head+(arm==='B'?1:0),'Unexpected durable revision change');
    if(arm==='A')assert.equal(after.hash,before.hash,'Idle scene changed');
    for(const idle of idleBoards){const view=await journal.read(idle,0);assert.equal(view.head,0,'Unexpected idle board write');}
    assert.deepEqual(controls.map(c=>({sockets:c.sockets,closed:c.closed,joinCount:c.joinCount})),initialSockets,'Unplanned transport lifecycle change');
    assert.equal(result.browserPermitRequests.filter(q=>q.round===index).length,0,'Unplanned browser permit during measured wave; exposure not matched');
    before=after;
  }
  if(result.status!=='OBSERVED_FAILURE'){
    assert.equal(result.requests.length,128);assert.equal(result.rounds.length,4);assert.equal(count,4);
    assert.equal(errors.length,0,'Unexpected browser errors');
    assert.equal(result.browserPermitRequests.length,initialBrowserPermitCount,'Unexpected independent browser permit issuance');
    result.exposureLimits=exposureLimits;
    result.status=exposureLimits.length?'INCOMPLETE_EXPOSURE':'PASS_AB_NO_FAILURE';
  }
}catch(e){
  result.status='INCOMPLETE';result.failure={phase,type:e?.name??'Error',wait:activeWait};
  console.log('DRAWING_AB_INCOMPLETE '+JSON.stringify(result.failure));
  // Record only a static assertion label, never arbitrary dependency messages.
  const known=['Not all permits occurred during ordinary pointer-down window','No observed remote path update during HTTP issuance; diagnostic exposure incomplete','Unplanned transport lifecycle change','Unplanned browser permit during measured wave; exposure not matched','Unexpected durable revision change','Idle scene changed','Unexpected idle board write'];
  const label=known.find(value=>e?.message?.startsWith(value));
  if(label)console.log('DRAWING_AB_FAILURE '+label);
}finally{
  activeRound=null;
  try{await browser?.close();}finally{try{await site?.httpServer?.close();}finally{try{await journal?.close();}finally{await metrics?.close();}}}
  await mkdir('test-results',{recursive:true});await writeFile('test-results/r207-permit-drawing-ab.json',JSON.stringify(result,null,2));
  console.log('DRAWING_AB_RESULT '+JSON.stringify({...result,requests:undefined}));
}
assert.notEqual(result.status,'INCOMPLETE','A/B diagnostic exposure or scene comparison incomplete');
assert.notEqual(result.status,'INCOMPLETE_EXPOSURE','All matched waves measured, but strict observed overlap was not established');
assert.notEqual(result.status,'OBSERVED_FAILURE','A/B observed a real failed permit flight; inspect request evidence');
