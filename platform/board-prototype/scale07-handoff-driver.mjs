// Test driver only. No launcher, credentials, admission or network client.
// Attach before ordinary navigation; consume Playwright response/socket events.
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validateColdReplay} from './scale07-checkpoint-tail-contract.mjs';
import {editorSnapshot,showBoardFiles,hideBoardFiles} from './browser-probes.mjs';
import {readRoomRoute,requireJoinRoute} from './editor/room-route.mjs';
import {createPreviewWire,installPointerProbe,installInkObserver,waitForInkGate,captureInkStep} from './scale06-ink-evidence.mjs';
import {installOtherRoomInkGuard,finishOtherRoomInkGuard,verifyTwoRoomCriterion} from './scale07-two-room-criterion.mjs';
import {closeRoomRoutes,closeBlockedRoomRoute} from './scale07-socket-interruption.mjs';
import {installBrowserAckProbe,createAckLossObserver,lostAckEvidence,exactRetryEvidence} from './scale07-ack-evidence.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const hash=x=>createHash('sha256').update(x).digest('hex');
const origins=['http://127.0.0.1:18081','http://127.0.0.1:18082'];
const selector='[data-testid=board-preview-overlay] path',color='#242631';
const ids=new WeakMap(),attached=new WeakSet();
function contextId(context){if(!ids.has(context))ids.set(context,randomUUID());return ids.get(context);}
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const digest=elements=>hash(JSON.stringify(stable(elements)));
const scene=elements=>({hash:digest(elements),elementIds:elements.map(e=>e.id)});
const full=page=>page.evaluate(()=>window.__BOARD_EDITOR.getSceneElementsIncludingDeleted());
const doc=page=>page.evaluate(()=>window.__S07_DOCUMENT);
const clock=()=>Date.now();
async function until(page,fn,code){const end=clock()+30000;do{const value=await fn();if(value)return value;await page.waitForTimeout(100);}while(clock()<end);throw Error(code);}
// All credentials are reduced to in-memory digests for correlation; no raw frames
// or permits are returned. The permit comes from the actual ordinary HTTP reply.
export async function attachRoomBrowser(page,{apiBase,role,boardId,observeOwnerOutage=false,plannedHandoff=false,freshReplay=null}){
  need(origins.includes(apiBase)&&['teacher','student'].includes(role)&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(boardId),'SESSION_INVALID');
  const context=page.context(),contextKey=contextId(context),permitURL=apiBase+'/api/v1/'+role+'/board-prototype/boards/'+boardId+'/permit';
  const permits=new Map(),sockets=[],pending=new Set(),routes=[],wire=createPreviewWire();let error=false,offline=false,joinCount=0,ownerOutage=false;let outageBefore=null;const durableWrites=[];
  let coldReplay=null,issuedColdReplay=false;
  if(freshReplay)need(plannedHandoff&&role==='student'&&apiBase===origins[0],'FRESH_REPLAY_SCOPE_INVALID');
  const measureNative=plannedHandoff&&apiBase===origins[0]&&role==='teacher';
  const ackObserver=measureNative?createAckLossObserver():null;
  if(measureNative)await page.addInitScript(installBrowserAckProbe,{routed:true});
  const envelope=(id,ciphertext,iv,fileIds)=>hash(JSON.stringify([id,ciphertext,iv,fileIds??[]]));
  page.on('pageerror',()=>{error=true;});page.on('crash',()=>{error=true;});
  page.on('response',response=>{
    if(response.url()!==permitURL)return;
    if(pending.size>=32){error=true;return;}
    const task=(async()=>{try{
      if(response.request().method()!=='POST'||response.status()!==200){error=true;return;}
      const p=await response.json(),route=readRoomRoute(p);
      need(route&&typeof p.token==='string'&&p.token.length>0&&typeof p.workspace==='string'&&p.board==='board-'+boardId.replaceAll('-','').toLowerCase()&&permits.size<32,'PERMIT_UNOBSERVED');
      permits.set(hash(p.token),{workspace:p.workspace,board:p.board,role:p.role??'editor',route,...(plannedHandoff?{actor:p.actor,membership:p.membership}:{})});
    }catch{error=true;}})();pending.add(task);void task.finally(()=>pending.delete(task));
  });
  page.on('websocket',ws=>{
    try{
      const u=new URL(ws.url()),origin=u.origin.replace(/^ws:/,'http:');
      need(origins.includes(origin)&&u.pathname==='/hubs/board-rt01'&&!u.search&&!u.hash&&!u.username&&!u.password&&sockets.length<32,'SOCKET_UNEXPECTED');
      const s={origin,closedAt:null,join:null,request:null,receiver:false,publisher:false,previewPending:new Map(),submitPending:new Map()};sockets.push(s);wire.attach(ws);
      const frames=(payload,fn)=>{try{need(typeof payload==='string','FRAME_UNOBSERVED');for(const raw of payload.split(String.fromCharCode(30)).filter(Boolean))fn(JSON.parse(raw));}catch{error=true;}};
      ws.on('framesent',({payload})=>frames(payload,m=>{
        if(m.type!==1)return;
        if(['Join','JoinPreview'].includes(m.target)){
          need(!s.request&&!s.join&&typeof m.invocationId==='string'&&typeof m.arguments?.[0]==='string','JOIN_UNOBSERVED');
          s.request={target:m.target,id:m.invocationId,token:hash(m.arguments[0])};
        }else if(freshReplay&&m.target==='ReplayLegacy'){
          const after=m.arguments?.[0];
          if(!issuedColdReplay){
            need(after===0&&s.join?.target==='Join'&&typeof m.invocationId==='string','FRESH_REPLAY_REQUEST_INVALID');
            issuedColdReplay=true;s.coldReplayId=m.invocationId;
          }else need(Number.isSafeInteger(after)&&after>0,'FRESH_REPLAY_CURSOR_RESTARTED');
        }else if(m.target==='SubmitLegacy'&&!measureNative){
          const message=m.arguments?.[0]?.messageId;
          need(s.join?.target==='Join'&&typeof m.invocationId==='string'&&typeof message==='string'&&message.length>0&&durableWrites.length<32&&!s.submitPending.has(m.invocationId),'SUBMIT_UNOBSERVED');
          const f=m.arguments[0];const row={sent:clock(),message:hash(message),envelope:envelope(message,f.ciphertext,f.iv,f.fileIds),seq:null,ack:null};durableWrites.push(row);s.submitPending.set(m.invocationId,row);
        }else if(['WaitPreview','PublishPreview'].includes(m.target)){
          need(s.join?.target==='JoinPreview'&&typeof m.invocationId==='string'&&s.previewPending.size<16,'LANE_UNOBSERVED');
          s.previewPending.set(m.invocationId,m.target);
        }
      }));
      ws.on('framereceived',({payload})=>frames(payload,m=>{
        if(m.type!==3)return;
        if(s.request&&s.request.id===m.invocationId){
          const q=s.request,v=m.result;s.request=null;
          need(!m.error&&v?.protocolVersion===1&&typeof v.workspace==='string'&&typeof v.board==='string','JOIN_UNOBSERVED');
          s.join={target:q.target,token:q.token,workspace:v.workspace,board:v.board,role:v.role,routeOwner:v.routeOwner,routeRevision:v.routeRevision,routeGeneration:v.routeGeneration,at:clock()};
          if(q.target==='Join')joinCount++;
        }else if(freshReplay&&s.coldReplayId!==undefined&&s.coldReplayId===m.invocationId){
          need(!m.error&&!coldReplay,'FRESH_REPLAY_COMPLETION_INVALID');
          coldReplay=validateColdReplay({origin:s.origin,join:s.join,after:0,reply:m.result},freshReplay);
          delete s.coldReplayId;
        }else if(s.submitPending.has(m.invocationId)){
          const row=s.submitPending.get(m.invocationId),v=m.result;s.submitPending.delete(m.invocationId);
          need(!m.error&&v?.ok===true&&typeof v.messageId==='string'&&hash(v.messageId)===row.message&&Number.isSafeInteger(v.seq)&&v.seq>0,'SUBMIT_ACK_UNOBSERVED');
          row.seq=v.seq;row.ack=clock();
        }else if(s.previewPending.has(m.invocationId)){
          const target=s.previewPending.get(m.invocationId);s.previewPending.delete(m.invocationId);
          if(!m.error&&m.result?.ok===true){if(target==='WaitPreview')s.receiver=true;else s.publisher=true;}
        }
      }));
      ws.on('close',()=>{s.closedAt=clock();});ws.on('socketerror',()=>{if(!offline&&!ownerOutage)error=true;});
    }catch{error=true;}
  });
  // Route observation is separate from native browser delivery.
  if(measureNative)await context.routeWebSocket('ws://127.0.0.1:18081/hubs/board-rt01',route=>{
    const server=route.connectToServer();
    route.onMessage(message=>{try{ackObserver.browserMessage(server,message,origins[0]);server.send(message);}catch{error=true;}});
    server.onMessage(message=>{try{const out=ackObserver.serverMessage(server,message);if(out!==null)route.send(out);}catch{error=true;}});
  });
  // The same ordinary socket interruption used by the one-room recovery driver.
  if(role==='student'&&!observeOwnerOutage&&!plannedHandoff)await context.routeWebSocket('**/hubs/board-rt01',route=>{
    if(offline){void closeBlockedRoomRoute(route).catch(()=>{error=true;});return;}
    routes.push({route,server:route.connectToServer()});
  });
  await page.addInitScript(()=>{window.__S07_DOCUMENT=crypto.randomUUID();});
  await page.addInitScript(installPointerProbe);
  async function current(){
    need(!error,'BROWSER_EVIDENCE_INVALID');if(pending.size)return null;
    const live=sockets.filter(s=>s.closedAt===null);if(live.length!==3||live.some(s=>!s.join))return null;
    const durable=live.filter(s=>s.join.target==='Join'),preview=live.filter(s=>s.join.target==='JoinPreview');
    const receivers=preview.filter(s=>s.receiver&&!s.publisher);if(durable.length!==1||preview.length!==2||receivers.length!==1)return null;
    const publisher=preview.find(s=>s!==receivers[0]);if(publisher.receiver)return null;
    // Both preview joins are identical. In the pinned driver the remaining
    // prewarmed socket is the publisher; do not claim a publish was observed.
    const permit=permits.get(durable[0].join.token);if(!permit)return null;
    const joins=[];
    for(const [lane,s] of [['durable',durable[0]],['preview-publish',publisher],['preview-receive',receivers[0]]]){
      const p=permits.get(s.join.token);if(!p)return null;
      need(isDeepStrictEqual(p,permit)&&s.join.workspace===p.workspace&&s.join.board===p.board&&s.join.role===p.role&&s.origin===p.route.origin,'JOIN_SCOPE_INVALID');
      requireJoinRoute(p.route,s.join);joins.push({lane,origin:s.origin,routeOwner:s.join.routeOwner,routeRevision:s.join.routeRevision,routeGeneration:s.join.routeGeneration});
    }
    const document=await doc(page);need(typeof document==='string'&&document.length>0,'DOCUMENT_UNOBSERVED');
    return {role,context:contextKey,document,permit,joins,joinCount,joinedAt:Math.max(...live.map(s=>s.join.at)),live};
  }
  const ready=()=>until(page,current,'JOIN_COVERAGE_MISSING');
  async function measuredWrites(){
    if(!measureNative)return durableWrites;
    const r=await page.evaluate(()=>window.__S07_NATIVE_ACK_PROBE?.());
    need(r&&Array.isArray(r.rows),'BROWSER_ACK_PROBE_MISSING');
    need(r.fault===null,r.fault??'BROWSER_ACK_PROBE_INVALID');
    need(r.boundary==='routed-editor','BROWSER_ACK_BOUNDARY_UNPROVEN');
    return r.rows;
  }
  async function proveLostAck(phase){
    const w=ackObserver?.observed();need(w?.ackAt,'SERVER_ACK_NOT_OBSERVED');
    const verdict=lostAckEvidence(await measuredWrites(),w);
    console.log('HANDOFF_ACK_EVIDENCE '+JSON.stringify({phase,boundary:'routed-editor',...verdict.evidence,seq:w.seq,ok:verdict.ok,code:verdict.code??null}));
    need(verdict.ok,verdict.code);
    return {message:w.message,envelope:w.envelope,invocation:w.id,seq:w.seq,ackAt:w.ackAt};
  }
  const member={page,role,previewWire:wire,
    ...(freshReplay?{async checkpointReplay(){
      return until(page,async()=>{const r=await current();need(!error&&(!r||r.joinCount===1),'FRESH_REPLAY_SESSION_CHANGED');return r&&coldReplay;},'FRESH_REPLAY_NOT_OBSERVED');
    }}:{}),writeMark:async()=>(await measuredWrites()).length,
    async requireSaved(mark,down,up,head){
      await until(page,async()=>{need(!error,'BROWSER_EVIDENCE_INVALID');const rows=(await measuredWrites()).slice(mark);
        need(rows.every(r=>r.sent>=up&&r.sent>=down),'DURABLE_DURING_HELD');
        return rows.length>0&&rows.every(r=>r.ack!==null&&(!measureNative||r.completions===1&&r.ackMessage===r.message))&&rows.at(-1).seq===head?rows:null;},'DURABLE_ACK_MISSING');
    },async evidence(){const {live,...r}=await ready();return r;},
    // Real owner outage: observation only, never closes or blocks a browser socket.
    async captureConnections(){
      need(observeOwnerOutage&&!ownerOutage,'OWNER_OBSERVATION_INVALID');
      const r=await ready();return Object.freeze({context:r.context,document:r.document,joinCount:r.joinCount,joinedAt:r.joinedAt,serials:r.live.map(s=>sockets.indexOf(s))});
    },
    async beginOwnerOutage(){
      need(observeOwnerOutage&&!ownerOutage,'OWNER_OBSERVATION_INVALID');
      outageBefore=await ready();ownerOutage=true;
      return {context:outageBefore.context,document:outageBefore.document};
    },
    async awaitOwnerDisconnected(){
      need(ownerOutage&&outageBefore,'OWNER_OBSERVATION_INVALID');
      await until(page,()=>{need(!error,'BROWSER_EVIDENCE_INVALID');return outageBefore.live.every(s=>s.closedAt!==null);},'OWNER_OLD_SOCKETS_NOT_CLOSED');
      await page.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено',null,{timeout:30000});
      need(await doc(page)===outageBefore.document,'DOCUMENT_RELOADED');
      return {closed:outageBefore.live.length,firstClosedAt:Math.min(...outageBefore.live.map(s=>s.closedAt)),closedAt:Math.max(...outageBefore.live.map(s=>s.closedAt))};
    },
    async awaitOwnerRecovered(restartedAt){
      need(ownerOutage&&outageBefore,'OWNER_OBSERVATION_INVALID');
      const r=await until(page,async()=>{const v=await current();return v&&v.joinCount>outageBefore.joinCount&&v.live.every(s=>s.join.at>=restartedAt&&!outageBefore.live.includes(s))?v:null;},'OWNER_RECONNECT_MISSING');
      need(r.document===outageBefore.document&&r.context===outageBefore.context&&isDeepStrictEqual(r.permit,outageBefore.permit),'OWNER_RECONNECT_SCOPE_CHANGED');
      ownerOutage=false;outageBefore=null;return {newLanes:r.live.length,document:r.document,joinedAt:r.joinedAt};
    },
    armLostAck(){
      need(measureNative,'ACK_LOSS_SCOPE_INVALID');ackObserver.arm();
    },
    async awaitLostAck(){
      await until(page,()=>{need(!error,'BROWSER_EVIDENCE_INVALID');return ackObserver?.observed()?.ackAt;},'SERVER_ACK_NOT_OBSERVED');
      return proveLostAck('beforePause');
    },
    async confirmLostAck(lost){
      const confirmed=await proveLostAck('oldLanesClosed');
      need(isDeepStrictEqual(confirmed,lost),'ACK_LOSS_IDENTITY_CHANGED');
    },
    async requireExactRetry(lost){
      await until(page,async()=>{
        need(!error,'BROWSER_EVIDENCE_INVALID');
        return exactRetryEvidence(await measuredWrites(),lost);
      },'EXACT_RETRY_UNPROVEN');
      console.log('HANDOFF_ACK_RETRY '+JSON.stringify({requests:2,browserCompletions:1,seq:lost.seq,exact:true}));
    },
    async prepareHandoff(){
      need(plannedHandoff&&ownerOutage&&outageBefore,'HANDOFF_SCOPE_INVALID');
      return page.evaluate(()=>window.__TAS_BOARD_HANDOFF.prepare());
    },
    async completeHandoff(){
      need(plannedHandoff&&ownerOutage&&outageBefore,'HANDOFF_SCOPE_INVALID');
      return page.evaluate(()=>window.__TAS_BOARD_HANDOFF.complete());
    },
    async awaitHandoffRecovered(activatedAt,cutoverHead){
      need(plannedHandoff&&ownerOutage&&outageBefore,'HANDOFF_SCOPE_INVALID');
      const r=await until(page,async()=>{const v=await current();return v&&v.joinCount>outageBefore.joinCount&&v.live.every(s=>s.join.at>=activatedAt&&!outageBefore.live.includes(s))?v:null;},'HANDOFF_NEW_LANES_MISSING');
      const p=r.permit,q=outageBefore.permit;
      need(r.document===outageBefore.document&&r.context===outageBefore.context&&p.workspace===q.workspace&&p.board===q.board&&p.role===q.role&&p.actor===q.actor&&p.membership===q.membership&&p.route.owner==='b'&&p.route.generation===2&&p.route.cutoverHead===cutoverHead,'HANDOFF_SCOPE_CHANGED');
      ownerOutage=false;outageBefore=null;return {newLanes:r.live.length,document:r.document,joinedAt:r.joinedAt};
    },
    async interrupt(){
      need(role==='student'&&!offline,'INTERRUPTION_INVALID');const before=await ready();offline=true;
      need(routes.length>0,'SOCKET_CONTROL_MISSING');
      const closing=routes.splice(0);await closeRoomRoutes(closing);
      await until(page,()=>before.live.every(s=>s.closedAt!==null),'OLD_SOCKETS_NOT_CLOSED');
      await page.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено',null,{timeout:30000});
      return {closedAt:Math.max(...before.live.map(s=>s.closedAt)),previousJoins:before.joinCount,document:before.document};
    },
    async reconnect(previous,after){
      need(role==='student'&&offline,'RECONNECT_INVALID');offline=false;
      const r=await until(page,async()=>{const v=await current();return v&&v.joinCount>previous.previousJoins&&v.live.every(s=>s.join.at>after)?v:null;},'RECONNECT_JOIN_MISSING');
      need(r.document===previous.document,'DOCUMENT_RELOADED');const {live,joinCount,...observed}=r;
      return {...observed,closedAt:previous.closedAt,previousJoins:previous.previousJoins,currentJoins:joinCount};
    }};
  attached.add(member);return Object.freeze(member);
}
async function pointer(page){return page.evaluate(()=>{const p=window.__S06_POINTER;return p?{observed:p.observed,dropped:p.dropped,records:p.records}:null;});}
async function observedStroke(writer,peer,other,offlineIdentities=null){
  const p=writer.page;
  await p.getByRole('button',{name:'Чёрное перо',exact:true}).click();
  await p.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
  for(const m of [writer,peer,...other].filter(Boolean))await m.page.locator(selector).first().waitFor({state:'detached',timeout:10000});
  const identities=offlineIdentities??await Promise.all(other.map(m=>m.evidence()));const installed=[];let pressed=false,gate,guards,base,first;
  try{
    for(const m of other){await m.page.evaluate(installOtherRoomInkGuard);installed.push(m);}
    if(peer)await peer.page.evaluate(installInkObserver,{selector,color});
    base=await pointer(p);need(base&&Number.isSafeInteger(base.observed),'POINTER_UNOBSERVED');
    await p.mouse.move(300,320);const windowStart=clock();await p.mouse.down();pressed=true;first=clock();const driver=[];
    for(let i=1;i<=16;i++){const at=clock();await p.mouse.move(300+i*7,320+(i%3)*9);driver.push({at,done:clock(),index:i});await p.waitForTimeout(50);}
    if(peer){
      const {checks,failed}=await waitForInkGate([peer]);need(!failed,'HELD_GATE_FAILED');const q=checks[0];
      const ink=await captureInkStep({members:[writer,peer],writer,checks,first,windowStart,gateStarted:q.startedAt,gateFinished:q.finishedAt,gatePassed:true,driver,room:0,cycle:1,round:1,phase:'scale07-held'});
      const [a,b]=ink.observations;
      need([a,b].every(o=>o.probe==='captured'&&o.wire&&!o.wire.windowMayBeTruncated&&!o.wire.parseErrors&&!o.wire.pendingOmitted&&!o.wire.projectionOmitted&&o.page?.editorTrace&&!o.page.editorTrace.windowMayBeTruncated&&!o.page.editorTrace.invalid)&&a.page?.pointer&&!a.page.pointer.windowMayBeTruncated&&b.page?.ink&&!b.page.ink.truncated&&b.chain?.input==='observed'&&b.chain.editorStrokeStarts.length===1&&b.chain.exactEditorFrames.filter(f=>f.stroke===b.chain.editorStrokeStarts[0]).length>=2&&a.page.activeElementHash,'INK_OBSERVATION_INCOMPLETE');
      const identity=await peer.evidence(),v=b.page.ink;
      gate={context:identity.context,document:identity.document,outcome:q.outcome,startedAt:q.startedAt,finishedAt:q.finishedAt,foreign:v.foreign,updates:v.updates,updatesAt:v.updatesAt,heldElementIdHash:a.page.activeElementHash};
      await peer.page.evaluate(()=>{window.__S06_INK.observer.disconnect();});
    }
    // Distinguish the settled held gate and actual physical release even with ms timestamps.
    await p.waitForTimeout(5);await p.mouse.up();pressed=false;
    guards=await Promise.all(other.map(async(m,i)=>({...await m.page.evaluate(finishOtherRoomInkGuard),context:identities[i].context,document:await doc(m.page)})));installed.length=0;
    const end=await pointer(p);need(end&&end.dropped===base.dropped&&end.observed>=base.observed,'POINTER_UNOBSERVED');
    const events=end.records.slice(base.records.length),down=events.filter(e=>e.kind==='pointerdown'),up=events.filter(e=>e.kind==='pointerup');
    need(down.length===1&&up.length===1&&down[0].buttons>0&&up[0].buttons===0&&!events.some(e=>e.kind==='pointercancel')&&events.some(e=>e.kind==='pointermove'&&e.buttons>0&&e.at>=down[0].at&&e.at<=up[0].at),'POINTER_WINDOW_UNOBSERVED');
    return {down:down[0].at,up:up[0].at,otherGuards:guards,...(gate?{gate}:{})};
  }finally{
    if(pressed)await p.mouse.up();
    if(peer)await peer.page.evaluate(()=>window.__S06_INK?.observer.disconnect()).catch(()=>{});
    for(const m of installed)await m.page.evaluate(finishOtherRoomInkGuard).catch(()=>{});
  }
}
// The existing stored() replay reader must be bound to each exact authorized
// room (including its unique op/contiguous revision checks). Retain the old
// stable saved-browser comparison, not a caller-declared comparison verdict.
async function compare(room,members,n,label,previous){
  for(const m of members)await m.page.waitForFunction(n=>document.querySelector('#status')?.textContent==='Сохранено'&&window.__BOARD_EDITOR.getSceneElementsIncludingDeleted().length===n,n,{timeout:30000});
  let prior=null;
  const r=await until(members[0].page,async()=>{
    const stored=await room.stored(label);
    need(stored&&Number.isSafeInteger(stored.head)&&stored.head>=0&&Array.isArray(stored.elements)&&stored.hash===digest(stored.elements),'STORED_COMPARISON_MISSING');
    const states=await Promise.all(members.map(async m=>({elements:await full(m.page),probe:await m.page.evaluate(editorSnapshot)})));
    const match=stored.elements.length===n&&stored.elements.every(e=>e.type==='freedraw'&&!e.isDeleted)&&new Set(stored.elements.map(e=>e.id)).size===n&&states.every(s=>s.probe.status==='Сохранено'&&s.probe.active===n&&s.probe.deleted===0&&s.elements.length===n&&new Set(s.elements.map(e=>e.id)).size===n&&digest(s.elements)===stored.hash);
    const settled=match&&prior?.head===stored.head&&prior?.hash===stored.hash;
    prior=match?{head:stored.head,hash:stored.hash}:null;return settled?stored:null;
  },'BROWSER_SCENE_MISMATCH');
  const byId=new Map(r.elements.map(e=>[e.id,e]));
  for(const old of previous.get(room)??[])need(byId.has(old.id)&&digest([old])===digest([byId.get(old.id)]),'PREVIOUS_STROKE_CHANGED');
  previous.set(room,structuredClone(r.elements));
  return {head:r.head,...scene(r.elements)};
}
// One fixed four-stroke/two-reconnect driver. Requires already authorized pages
// and the ordinary scoped journal comparator. No actual launch/seed here.
export async function runTwoRoomBrowserDriver(rooms){
  need(Array.isArray(rooms)&&rooms.length===2&&rooms[0].owner==='a'&&rooms[1].owner==='b'&&rooms.every(r=>/^[a-f0-9]{32}$/.test(r.workspace)&&/^board-[a-f0-9]{32}$/.test(r.board)&&r.members?.length===2&&r.members.every(m=>attached.has(m))&&r.members[0].role==='teacher'&&r.members[1].role==='student'&&typeof r.stored==='function'),'ROOM_DRIVER_INVALID');
  const evidence=[],rounds=[],previousScenes=new Map();const counts=[0,0];
  const check=(r,m,n,label)=>compare(r,m,n,label,previousScenes);
  for(const r of rooms)evidence.push({owner:r.owner,workspace:r.workspace,board:r.board,members:await Promise.all(r.members.map(m=>m.evidence())),initial:await check(r,r.members,0,'initial')});
  const revision=hash('tas-static-room-routing:v1\n'+rooms.map(r=>r.workspace+'|'+r.board+'|'+r.owner).sort().join('\n'));
  const all=evidence.flatMap(r=>r.members);
  need(new Set(rooms.map(r=>r.workspace+'|'+r.board)).size===2&&new Set(all.map(m=>m.context)).size===4&&new Set(all.map(m=>m.document)).size===4&&evidence.every(r=>r.members.every(m=>m.permit.workspace===r.workspace&&m.permit.board===r.board&&m.permit.route.owner===r.owner&&m.permit.route.revision===revision)),'INITIAL_ASSIGNMENT_UNPROVEN');
  for(let i=0;i<2;i++){
    const room=rooms[i],other=rooms[1-i],[teacher,student]=room.members;
    async function stroke(peer,label){
      const participants=peer?room.members:[teacher],before=await check(room,participants,counts[i],label+'-before'),otherBefore=await check(other,other.members,counts[1-i],label+'-other-before');
      const mark=await teacher.writeMark(),held=await observedStroke(teacher,peer,other.members);
      // The durable comparison is invoked only after observed pointerup.
      const after=await check(room,participants,++counts[i],label+'-saved'),otherAfter=await check(other,other.members,counts[1-i],label+'-other-after');
      await teacher.requireSaved(mark,held.down,held.up,after.head);
      return {...held,before,after,otherBefore,otherAfter};
    }
    const online=await stroke(student,'held'),previous=await student.interrupt(),offline=await stroke(null,'offline');
    const disconnectedScene=scene(await full(student.page)),rejoined=await student.reconnect(previous,offline.up);
    const recovered=await check(room,room.members,counts[i],'recovered'),otherAfter=await check(other,other.members,counts[1-i],'recovered-other');
    rounds.push({owner:room.owner,online,offline,reconnect:{...rejoined,disconnectedScene,recovered,otherAfter}});
  }
  return verifyTwoRoomCriterion(evidence,rounds);
}

export async function runPlannedHandoffScenario(rooms,lifecycle,{checkpointTail=false}={}){
  need(Array.isArray(rooms)&&rooms.length===2&&rooms[0].owner==='a'&&rooms[1].owner==='b'&&rooms.every(r=>r.members?.length===2&&r.members.every(m=>attached.has(m))),'OWNER_SCENARIO_INVALID');
  const [a,b]=rooms,previous=new Map(),same=(x,y)=>isDeepStrictEqual(x,y);
  const check=(r,n,label)=>compare(r,r.members,n,label,previous);
  const read=async r=>{const s=await r.stored('owner-outage');need(s&&s.hash===digest(s.elements),'STORED_COMPARISON_MISSING');return {head:s.head,...scene(s.elements)};};
  const guard=(g,identity,held)=>g.context===identity.context&&g.document===identity.document&&g.start<=held.down&&g.end>=held.up&&g.continuous===true&&g.initialPaths===0&&g.finalPaths===0&&g.mutations===0;
  async function draw(r,other,before,otherBefore,otherIdentities=null,offlineScenes=null){
    const [teacher,student]=r.members;
    const mark=await teacher.writeMark(),held=await observedStroke(teacher,student,other.members,otherIdentities);
    const after=await check(r,before.elementIds.length+1,'owner-stroke-saved');
    const g=held.gate,added=after.elementIds.filter(x=>!before.elementIds.includes(x));
    need(after.head>before.head&&added.length===1&&before.elementIds.every(x=>after.elementIds.includes(x))&&g?.heldElementIdHash===hash(added[0])&&g.outcome==='passed'&&g.foreign===false&&g.startedAt>=held.down&&g.finishedAt<held.up&&g.finishedAt-g.startedAt<=5000&&g.updatesAt.filter(t=>t>=held.down&&t<=g.finishedAt).length>=2,'OWNER_HELD_STROKE_INVALID');
    const otherMembers=otherIdentities??await Promise.all(other.members.map(m=>m.evidence()));
    need(held.otherGuards.length===2&&otherMembers.every(m=>held.otherGuards.filter(x=>guard(x,m,held)).length===1),'CROSS_ROOM_INK');
    const otherAfter=otherIdentities?await read(other):await check(other,otherBefore.elementIds.length,'owner-other-unchanged');
    need(same(otherBefore,otherAfter),'OTHER_ROOM_SCENE_CHANGED');
    if(otherIdentities)for(const [i,m] of other.members.entries())need(same(scene(await full(m.page)),offlineScenes[i]),'OFFLINE_SCENE_CHANGED');
    await teacher.requireSaved(mark,held.down,held.up,after.head);
    return after;
  }
  const initial=await Promise.all(rooms.map(r=>Promise.all(r.members.map(m=>m.evidence()))));
  const all=initial.flat();
  need(new Set(all.map(m=>m.context)).size===4&&new Set(all.map(m=>m.document)).size===4&&rooms.every((r,i)=>initial[i].every(m=>m.permit.workspace===r.workspace&&m.permit.board===r.board&&m.permit.route.owner===r.owner&&m.permit.route.generation===1&&m.permit.route.revision===hash('tas-planned-room-ownership:v1\n'+r.workspace+'|'+r.board+'|'+r.owner+'|1'))),'INITIAL_ASSIGNMENT_UNPROVEN');
  const a0=await check(a,0,'initial-a'),b0=await check(b,0,'initial-b');
  const a1=await draw(a,b,a0,b0);
  if(checkpointTail){
    // Use the ordinary teacher control, not a harness SQL write or a synthetic checkpoint.
    need(a1.head===1&&a1.elementIds.length===1,'CHECKPOINT_BASE_NOT_ONE');
    const page=a.members[0].page;
    await showBoardFiles(page);await page.getByTestId('board-checkpoint').click();
    await page.getByTestId('checkpoint-status').filter({hasText:/^Контрольная точка: 1$/}).waitFor();
    await hideBoardFiles(page);
    const cp=await a.stored('checkpoint-on-old-owner');
    need(cp.checkpoint===1&&cp.head===1&&cp.frames===0&&cp.elements.length===1&&cp.hash===a1.hash,'CHECKPOINT_PRECUTOVER_UNPROVEN');
  }
  const b1=await draw(b,a,b0,a1);
  console.log('HANDOFF_STAGE baseline=PASS');
  const bConnections=await Promise.all(b.members.map(m=>m.captureConnections()));
  const aIdentities=await Promise.all(a.members.map(m=>m.beginOwnerOutage()));
  const [teacher,student]=a.members;
  teacher.armLostAck();
  const held=await observedStroke(teacher,student,b.members);
  const lost=await teacher.awaitLostAck();
  const prepareAt=clock();
  const paused=await Promise.all(a.members.map(m=>m.prepareHandoff()));
  need(paused.every(x=>x.generation===1)&&paused[0].pending===true,'PENDING_OPERATION_NOT_RETAINED');
  const closed=await Promise.all(a.members.map(m=>m.awaitOwnerDisconnected()));
  need(closed.every(x=>x.closed===3&&x.firstClosedAt>=prepareAt),'OLD_LANES_NOT_CLOSED');
  await teacher.confirmLostAck(lost);
  const stored=await a.stored('lost-ack');
  const a2={head:stored.head,...scene(stored.elements)};
  const matching=stored.operations.filter(x=>x.message===lost.message);
  const exact=matching.filter(x=>x.seq===lost.seq&&x.envelope===lost.envelope);
  console.log('HANDOFF_ACK_JOURNAL '+JSON.stringify({matching:matching.length,exact:exact.length,head:a2.head,seq:lost.seq}));
  need(matching.length===1,'ACK_LOSS_JOURNAL_REQUEST_COUNT');
  need(exact.length===1&&a2.head===lost.seq,'ACK_LOSS_JOURNAL_ENVELOPE_OR_SEQUENCE');
  const add=a2.elementIds.filter(x=>!a1.elementIds.includes(x));
  need(a2.head===lost.seq&&a2.head>a1.head&&add.length===1&&a1.elementIds.every(x=>a2.elementIds.includes(x))&&held.gate?.heldElementIdHash===hash(add[0])&&held.gate?.outcome==='passed'&&held.gate.foreign===false&&held.gate.finishedAt<held.up&&held.gate.finishedAt-held.gate.startedAt<=5000&&held.gate.updatesAt.filter(t=>t>=held.down&&t<=held.gate.finishedAt).length>=2&&held.otherGuards.length===2&&initial[1].every(m=>held.otherGuards.filter(x=>guard(x,m,held)).length===1)&&same(b1,await read(b)),'LOST_ACK_COMMIT_UNPROVEN');
  const offlineScenes=await Promise.all(a.members.map(async m=>scene(await full(m.page))));
  await lifecycle.requireDrained(a);
  const receipt=await lifecycle.drain(a,a2.head);
  need(receipt.head===a2.head&&receipt.generation===1,'CUTOVER_HEAD_INVALID');
  await a.probePermit('draining');
  console.log('HANDOFF_STAGE drain=PASS');
  const b2=await draw(b,a,b1,a2,aIdentities,offlineScenes);
  need(same(bConnections,await Promise.all(b.members.map(m=>m.captureConnections()))),'SURVIVING_ROOM_RECONNECTED');
  const activated=await lifecycle.activate(a,receipt);
  need(activated.head===a2.head&&activated.generation===2,'CUTOVER_ACTIVATION_INVALID');
  await a.withOldPermit(token=>lifecycle.probeStale(a,token));
  await a.probePermit('active');
  need(same(a2,await read(a))&&same(b2,await read(b)),'STALE_OWNER_CHANGED_JOURNAL');
  console.log('HANDOFF_STAGE staleOwner=PASS');
  const complete=await Promise.all(a.members.map(m=>m.completeHandoff()));
  need(complete.every(x=>x.generation===2&&x.head===a2.head),'HANDOFF_COMPLETION_INVALID');
  const recovered=await Promise.all(a.members.map(m=>m.awaitHandoffRecovered(activated.at,a2.head)));
  need(recovered.every(x=>x.newLanes===3),'HANDOFF_NEW_LANES_MISSING');
  await teacher.requireExactRetry(lost);
  need(same(a2,await check(a,2,'transferred-a'))&&same(b2,await check(b,2,'unchanged-b')),'HANDOFF_REPLAY_CHANGED');
  need(same(bConnections,await Promise.all(b.members.map(m=>m.captureConnections()))),'SURVIVING_ROOM_RECONNECTED');
  console.log('HANDOFF_STAGE replayAndRetry=PASS');
  const a3=await draw(a,b,a2,b2),b3=await draw(b,a,b2,a3);
  need(same(a3,await check(a,3,'final-a'))&&same(b3,await check(b,3,'final-b')),'HANDOFF_FINAL_STATE_INVALID');
  need(same(bConnections,await Promise.all(b.members.map(m=>m.captureConnections()))),'SURVIVING_ROOM_RECONNECTED');
  let freshCheckpoint;
  if(checkpointTail){
    // A and B have already passed handoff with the original four documents. Only
    // now retire A's student context; never add a fifth simultaneous participant.
    const expected={workspace:a.workspace,board:a.board,base:1,cutoverHead:a2.head,head:a3.head,revision:activated.revision};
    const m=await a.openColdStudent(expected);
    const fresh=await m.evidence(),old=initial[0][1].permit,p=fresh.permit;
    need(all.every(v=>v.document!==fresh.document&&v.context!==fresh.context)&&p.workspace===a.workspace&&p.board===a.board&&
      typeof p.actor==='string'&&p.actor.length>0&&typeof p.membership==='string'&&p.membership.length>0&&
      p.actor===old.actor&&p.membership===old.membership&&p.role===old.role&&p.route.owner==='b'&&p.route.generation===2&&p.route.cutoverHead===a2.head,'COLD_SESSION_MISMATCH');
    const replay=await m.checkpointReplay();
    const checkpointScene=await compare(a,[m],3,'cold-student-restore',previous);
    const stored=await a.stored('after-cold-restore');
    need(stored.head===3&&stored.checkpoint===1&&stored.frames===2&&await m.writeMark()===0&&same(a3,checkpointScene)&&
      same(b3,await check(b,3,'after-cold-neighbour'))&&same(bConnections,await Promise.all(b.members.map(x=>x.captureConnections()))),'COLD_RESTORE_CHANGED_JOURNAL_OR_NEIGHBOUR');
    freshCheckpoint={...replay,sceneHash:checkpointScene.hash,uniqueElements:checkpointScene.elementIds.length};
    console.log('HANDOFF_COLD_CHECKPOINT_TAIL '+JSON.stringify(freshCheckpoint));
  }
  await lifecycle.requireBothAlive();
  console.log('HANDOFF_STAGE postTransferInk=PASS');
  return {status:'OWNER_TRANSFER_MATCH',rooms:2,members:4,strokes:6,closedLanes:6,recoveredLanes:6,survivingLanes:6,cutoverHead:a2.head,retrySequence:lost.seq,finalHeads:[a3.head,b3.head],finalHashes:[a3.hash,b3.hash],ownerTransfer:'PASS',...(checkpointTail?{freshCheckpoint}:{})};
}
