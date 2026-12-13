// Test-only observation of the original held-ink gate. No product hooks or traffic changes.
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
const targets=['PublishPreview','WaitPreview','JoinPreview','ExchangePreview'];
const guid=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)?v.toLowerCase():null;
const seq=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const failureKind=e=>e?.name==='TimeoutError'?'timeout':'error';
export function createPreviewWire({limit=512,now=Date.now,monotonic=()=>performance.now()}={}){
  // WaitPreview and PublishPreview already return this data on the isolated host.
  // Only stopwatch durations + two queue gauges. Never retain a response object,
  // wall-clock stamps, DB diagnostics, identities, keys or frame payloads here.
  const duration=x=>Number.isFinite(x)&&x>=0;
  function serverTiming(t){
    if(!t||!['waitMs','authorizationMs','lockWaitMs','storeWorkMs'].every(k=>duration(t[k])))return null;
    const out={};
    for(const k of ['waitMs','authorizationMs','lockWaitMs','storeWorkMs','admissionMs','policyMs','modeRevisionMs','resourceAccessMs'])
      if(duration(t[k]))out[k]=t[k];
    for(const k of ['admissionQueued','threadPoolPending'])if(Number.isSafeInteger(t[k])&&t[k]>=0)out[k]=t[k];
    // authorization includes admission + authorization stages. Wait is a long-poll
    // hold which may start before the target stroke. Neither is a network metric.
    return Object.freeze(out);
  }
  const rows=[];let observed=0,dropped=0,parseErrors=0,unmatched=0,pendingOmitted=0,projectionOmitted=0,sockets=0;
  function record(row){observed++;if(rows.length===limit){rows.shift();dropped++;}rows.push({at:now(),...row});}
  function attach(ws,onResult=()=>{}){
    const socket=++sockets,inflight=new Map();
    function frames(payload,fn){
      if(typeof payload!=='string'){parseErrors++;return;}
      for(const raw of payload.split(String.fromCharCode(30))){
        if(!raw)continue;
        let msg;try{msg=JSON.parse(raw);}catch{parseErrors++;continue;}
        fn(msg);
      }
    }
    ws.on('framesent',({payload})=>frames(payload,m=>{
      if(m?.type!==1||!targets.includes(m.target))return;
      const invocation=typeof m.invocationId==='string'&&/^\d{1,15}$/.test(m.invocationId)?m.invocationId:null;
      const a=m.arguments?.[0],entry={target:m.target,stroke:m.target==='PublishPreview'?guid(a?.strokeId):null,
        seq:m.target==='PublishPreview'?seq(a?.sequence):null};
      if(invocation!==null&&inflight.size<64)inflight.set(invocation,{...entry,start:now(),monoStart:monotonic()});else pendingOmitted++;
      record({kind:'send',socket,invocation,...entry});
    }));
    ws.on('framereceived',({payload})=>frames(payload,m=>{
      if(m?.type===7){record({kind:'signalr-close',socket,hasError:typeof m.error==='string'&&m.error.length>0,allowReconnect:typeof m.allowReconnect==='boolean'?m.allowReconnect:null});return;}
      if(m?.type!==3)return;
      const q=inflight.get(m.invocationId);
      // Durable and other calls are deliberately not in this preview ledger.
      if(!q){unmatched++;return;}
      inflight.delete(m.invocationId);
      const v=m.result,frames=Array.isArray(v?.previews)?v.previews:[];
      projectionOmitted+=Math.max(0,frames.length-64);
      const previews=frames.slice(0,64).map(x=>({stroke:guid(x?.strokeId),seq:seq(x?.sequence)}));
      record({kind:'completion',socket,invocation:m.invocationId,target:q.target,stroke:q.stroke,seq:q.seq,
        ...(v?.ok===true&&!m.error&&(q.target==='PublishPreview'||q.target==='WaitPreview')?{
          serverTiming:serverTiming(v.timing),observerRoundTripMs:(end=>duration(end-q.monoStart)?end-q.monoStart:null)(monotonic())
        }:{}),rttMs:now()-q.start,error:!!m.error,ok:v?.ok===true,limited:v?.limited===true||v?.participants?.limited===true,previews});
      onResult(v,q.target);
    }));
    // A close is NOT evidence that the server rejected or failed to execute an invocation.
    // Preserve the exact pending metadata before clearing; never retain error text.
    ws.on('socketerror',()=>record({kind:'socket-error',socket}));
    ws.on('close',()=>{
      const pendingCalls=[...inflight].map(([invocation,q])=>({invocation,target:q.target,stroke:q.stroke,seq:q.seq,sentAt:q.start,outcome:'completion-not-observed'}));
      record({kind:'close',socket,pending:inflight.size,pendingCalls});
      inflight.clear();
    });
  }
  function snapshot(first,last){
    return {observed,dropped,parseErrors,unmatchedOrUntrackedCompletions:unmatched,pendingOmitted,projectionOmitted,oldestAt:rows[0]?.at??null,
      windowMayBeTruncated:dropped>0&&(rows[0]?.at??Infinity)>first,
      records:rows.filter(r=>r.at>=first&&r.at<=last).map(r=>({...r,previews:r.previews?.map(x=>({...x})),pendingCalls:r.pendingCalls?.map(x=>({...x}))}))};
  }
  return {attach,snapshot};
}
// Passed directly to Playwright addInitScript; bounded rolling metadata only.
export function installPointerProbe(){
  const state={observed:0,dropped:0,records:[]};window.__S06_POINTER=state;
  const marked=window.__SPLIT40_INPUT_LINKS=new WeakMap();
  const counter=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  // Existing isolated editor trace (metrics:true). Keep its expected Array
  // interface and length below its own 4096 guard; bound only test metadata.
  const trace=[],meta={observed:0,dropped:0,invalid:0};
  Object.defineProperty(trace,'push',{value(...items){
    for(const v of items){
      meta.observed++;
      if(!['strokeStart','sample','scheduler','encode','dispatch','decode','dom','publisherConnect','transportTerminal'].includes(v?.kind)||!Number.isFinite(v.at)){meta.invalid++;continue;}
      const id=typeof v.id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v.id)?v.id.toLowerCase():null;
      const seq=Number.isSafeInteger(v.seq)&&v.seq>=0?v.seq:null;
      if(trace.length===512){trace.shift();meta.dropped++;}
      if(v.kind==='transportTerminal'){
        const causes=['head-deadline','hub-close','socket-error','socket-close','protocol-error','publish-rejected','send-failed','owner-reconnect','handshake-deadline','connect-failed','owner-disconnect','owner-close'];
        Array.prototype.push.call(trace,{kind:v.kind,at:v.at,lane:['publisher','receiver'].includes(v.lane)?v.lane:null,
          cause:causes.includes(v.cause)?v.cause:null,invocation:counter(v.invocation),
          target:['JoinPreview','PublishPreview','WaitPreview','ExchangePreview'].includes(v.target)?v.target:null,
          pending:counter(v.pending)<=4?counter(v.pending):null,headAgeMs:counter(v.headAgeMs),deadlineMs:counter(v.deadlineMs)});
        continue;
      }
      Array.prototype.push.call(trace,{kind:v.kind,id,seq,at:v.at,
        revision:counter(v.revision),input:counter(v.input),inputAt:counter(v.inputAt),
        inputPhase:['pointerdown','pointermove'].includes(v.inputPhase)?v.inputPhase:null,
        wake:counter(v.wake),encodedWake:counter(v.encodedWake),startedAt:counter(v.startedAt),
        cached:typeof v.cached==='boolean'?v.cached:null,lease:typeof v.lease==='boolean'?v.lease:null,
        mode:['input','timer'].includes(v.mode)?v.mode:null});
    }
    return trace.length;
  }});
  window.__TAS_LOAD_WIRE=trace;window.__S06_TRACE_META=meta;
  for(const kind of ['pointerdown','pointermove','pointerup','pointercancel'])window.addEventListener(kind,e=>{
    state.observed++;if(state.records.length===128){state.records.shift();state.dropped++;}
    const at=Date.now(),id=state.observed;
    marked.set(e,{id,at,phase:kind});
    state.records.push({kind,id,at,eventAgeMs:Math.max(0,performance.now()-e.timeStamp),buttons:e.buttons});
  },{capture:true,passive:true});
}
// Original mutation predicate and counter, shared by runner and targeted tests.
export function installInkObserver({selector,color}){
  const state={updates:0,first:null,last:null,foreign:false,observer:null,updatesAt:[]};
  const target=document.querySelector('[data-testid=board-preview-overlay]');if(!target)throw Error('Missing real preview overlay');
  state.observer=new MutationObserver(()=>{for(const path of document.querySelectorAll(selector)){if(path.getAttribute('stroke')!==color){state.foreign=true;continue;}const d=path.getAttribute('d');if(d?.includes('L')&&d!==state.last){state.last=d;state.updates++;state.first??=Date.now();if(state.updatesAt.length<256)state.updatesAt.push(Date.now());}}});
  state.observer.observe(target,{childList:true,subtree:true,attributes:true});window.__S06_INK=state;
}
export async function waitForInkGate(peers,{now=Date.now}={}){
  // Identical predicate and 5s per-recipient deadline. Settle all original
  // checks, never restart a failed wait or accept a later observation.
  const checks=await Promise.all(peers.map(async p=>{
    const startedAt=now();
    try{await p.page.waitForFunction(()=>window.__S06_INK?.updates>=2,null,{timeout:5000});
      return {p,startedAt,finishedAt:now(),outcome:'passed'};
    }catch(error){return {p,startedAt,finishedAt:now(),outcome:failureKind(error),error};}
  }));
  return {checks,failed:checks.find(q=>q.outcome!=='passed')};
}
async function pageEvidence({first,last,writer}){
  const q=window.__S06_INK,p=window.__S06_POINTER,t=window.__TAS_LOAD_WIRE,m=window.__S06_TRACE_META;
  const element=writer?window.__BOARD_EDITOR?.getAppState()?.newElement:null;
  const activeElementHash=element?.type==='freedraw'&&typeof element.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(element.id)?
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(element.id))),x=>x.toString(16).padStart(2,'0')).join(''):null;
  return {at:Date.now(),visibility:document.visibilityState,hasFocus:document.hasFocus(),activeElementHash,
    editorTrace:Array.isArray(t)&&m?{...m,windowMayBeTruncated:m.dropped>0&&(t[0]?.at??Infinity)>first,
      records:t.filter(v=>v.at>=first&&v.at<=last)}:null,
    ink:!writer&&q?{updates:q.updates,first:q.first,firstVisible:q.firstVisible??null,foreign:q.foreign,updatesAt:q.updatesAt.filter(at=>at>=first&&at<=last),
      updatesAfterCutoff:q.updatesAt.filter(at=>at>last).length,truncated:q.updates>q.updatesAt.length}:null,
    pointer:p?{observed:p.observed,dropped:p.dropped,windowMayBeTruncated:p.dropped>0&&(p.records[0]?.at??Infinity)>first,
      records:p.records.filter(r=>r.at>=first&&r.at<=last)}:null};
}
async function bounded(fn,timeout){
  let timer;
  try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Observation deadline')),timeout);})]);}
  finally{clearTimeout(timer);}
}
export async function captureInkStep({members,writer,checks=[],first,windowStart=first,gateStarted,gateFinished,gatePassed,driver,room,cycle,round,phase,memberIndex=p=>members.indexOf(p),now=Date.now,probeTimeout=2000}){
  const cutoff=gateFinished??now();
  // Freeze wire observations before any asynchronous page probe or release.
  const observations=await Promise.all(members.map(async p=>{
    const check=checks.find(q=>q.p===p),last=check?.finishedAt??cutoff,isWriter=p===writer;
    const wire=p.previewWire?.snapshot(windowStart,last)??null;
    let page=null,probe='captured';
    try{page=await bounded(()=>p.page.evaluate(pageEvidence,{first:windowStart,last,writer:isWriter}),probeTimeout);}
    catch{probe='unavailable';}
    return {member:memberIndex(p),writer:isWriter,gate:isWriter?null:check?{outcome:check.outcome,startedAt:check.startedAt,finishedAt:check.finishedAt}:{outcome:'not-started'},
      cutoff:last,probe,wire,page};
  }));
  const source=observations.find(o=>o.writer);
  const sends=source?.wire?.records.filter(x=>x.kind==='send'&&x.target==='PublishPreview'&&x.stroke&&x.seq!==null)??[];
  for(const o of observations.filter(x=>!x.writer)){
    const eligible=sends.filter(x=>x.at<=o.cutoff);
    const received=[];
    for(const row of o.wire?.records??[]){
      if(row.kind!=='completion'||!row.ok||row.error)continue;
      for(const f of row.previews??[]){
        const send=eligible.find(s=>s.stroke===f.stroke&&s.seq===f.seq&&s.at<=row.at);
        if(send)received.push({stroke:f.stroke,seq:f.seq,sentAt:send.at,receivedAt:row.at});
      }
    }
    const inputs=source?.page?.pointer?.records.filter(x=>x.kind==='pointermove'&&x.buttons>0&&x.at<=o.cutoff)??[];
    const input=inputs.length>0,dom=o.page?.ink?.updatesAt??[],rendered=dom.length;
    const sourceTrace=source?.page?.editorTrace?.records??[],peerTrace=o.page?.editorTrace?.records??[];
    const same=(a,b)=>a.id===b.stroke&&a.seq===b.seq;
    const linked=received.filter(f=>sourceTrace.some(x=>x.kind==='strokeStart'&&x.id===f.stroke)&&
      sourceTrace.some(x=>x.kind==='dispatch'&&same(x,f))&&
      peerTrace.some(x=>x.kind==='decode'&&same(x,f))&&peerTrace.some(x=>x.kind==='dom'&&same(x,f)));
    const distinct=[...new Map(linked.map(f=>[f.stroke+'/'+f.seq,{stroke:f.stroke,seq:f.seq}])).values()];
    const strokeStarts=[...new Set(sourceTrace.filter(x=>x.kind==='strokeStart'&&x.id).map(x=>x.id))];
    const inputBeforeSend=eligible.some(x=>inputs.some(i=>i.at<=x.at));
    const receiveBeforeDom=dom.some(at=>received.some(x=>x.receivedAt<=at));
    o.chain={input:input?'observed':'missing',send:eligible.length?'observed':'missing',
      receive:received.length?'matched-stroke-sequence':'missing',render:rendered>=2?'two-or-more-observed':rendered?'one-observed':'missing',
      sent:eligible.length,received,renderedBeforeCutoff:rendered,
      inputToSend:inputBeforeSend?'time-order-observed':'missing',receiveToDom:receiveBeforeDom?'time-order-observed':'missing',
      editorStrokeStarts:strokeStarts,exactEditorFrames:distinct,
      editorLink:distinct.length?'stroke-sequence-matched':'missing',
      renderCorrelation:distinct.length?'editor DOM trace matched by stroke and sequence; independent SVG count':'DOM-time-only; editor identity missing',
      limitedReplies:o.wire?.records.filter(x=>x.limited).length??null,
      writerLimitedReplies:source?.wire?.records.filter(x=>x.limited&&x.at<=o.cutoff).length??null};
  }
  return {room,cycle,round,phase,first,windowStart,gateStarted,gateFinished:cutoff,gatePassed,driver:driver.map(x=>({...x})),observations,
    observationScope:'same runner wall-clock timestamps; Playwright frame callbacks and SVG mutation observations, not server execution or paint'};
}
export async function writeInkReport(path,report){
  await mkdir(dirname(path),{recursive:true});
  // Atomic replace keeps a pre-cleanup checkpoint if final write is interrupted.
  const tmp=path+'.tmp';await writeFile(tmp,JSON.stringify(report,null,2));await rename(tmp,path);
}

// Capture and persist a failed ordinary gate before pointer release and context
// teardown. Diagnostic I/O never changes a settled gate verdict.
export async function finishInkStep({failed,captureSuccess=false,capture,checkpoint,release,onEvidenceError=()=>{}}){
  try{
    if(failed||captureSuccess){
      try{await capture();}catch{onEvidenceError('capture-unavailable');}
    }
    if(failed){
      try{await checkpoint();}catch{onEvidenceError('checkpoint-unavailable');}
    }
  }finally{
    try{await release();}catch(error){
      if(!failed)throw error;
      onEvidenceError('release-failed-after-original-error');
    }
  }
}
