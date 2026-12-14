// A row is anchored to the independent first visible SVG mutation, never a later complete frame.
const one=a=>a.length===1?a[0]:null, num=n=>Number.isFinite(n)&&n>=0, int=Number.isSafeInteger;
const idOk=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const rgbKeys=['waitMs','authorizationMs','lockWaitMs','storeWorkMs','admissionMs','policyMs','modeRevisionMs','resourceAccessMs','admissionQueued','threadPoolPending'];
function timing(c){
 if(!c)return null;
 const body=Object.fromEntries(rgbKeys.filter(k=>num(c.serverTiming?.[k])).map(k=>[k,c.serverTiming[k]]));
 return {...body,observerRoundTripMs:num(c.observerRoundTripMs)?c.observerRoundTripMs:null};
}
export function firstVisibleRow(step,src,peer){
 const row={room:step.room,round:step.round,cycle:step.cycle,writer:src?.member,peer:peer.member,firstSequence:null,visibleSequence:null,
  firstRevision:null,visibleRevision:null,ms:{},clockConflict:[],missing:[],firstPublish:null,publish:null,receive:null};
 const mark=k=>{if(!row.missing.includes(k))row.missing.push(k);};
 const delta=(k,l,r)=>{if(!num(l)||!num(r))return;const d=r-l;if(d<0)row.clockConflict.push(k);else row.ms[k]=d;};
 const fv=peer.page?.ink?.firstVisible;
 const cut=Math.min(peer.cutoff,step.gateFinished),min=step.windowStart;
 const win=rs=>(rs??[]).filter(x=>x.at>=min&&x.at<=cut);
 if(!src||!num(cut)||!num(min)||[src,peer].some(x=>!x?.wire||!x?.page?.editorTrace)) {mark('CAPTURE');return row;}
 if([src,peer].some(x=>x.wire.windowMayBeTruncated||x.page.editorTrace.windowMayBeTruncated)||src.page.pointer?.windowMayBeTruncated){mark('TRUNCATED');return row;}
 const st=win(src.page.editorTrace.records),pt=win(peer.page.editorTrace.records),ptr=win(src.page.pointer?.records);
 const start=one(st.filter(x=>x.kind==='strokeStart'&&idOk(x.id)));
 if(!start){mark('WRITER_STROKE');return row;}
 const id=start.id, rows=st.filter(x=>x.id===id), sw=win(src.wire.records), pw=win(peer.wire.records);
 const down=one(ptr.filter(x=>x.kind==='pointerdown'&&int(x.id)&&x.id===start.input&&x.at===start.inputAt));
 if(!down)mark('INPUT_DOWN');else delta('downToStrokeStart',down.at,start.at);
 const firstMove=ptr.find(x=>x.kind==='pointermove'&&x.buttons>0&&x.at>=start.at);
 const samples=rows.filter(x=>x.kind==='sample');
 const firstSample=one(samples.filter(x=>x.revision===1));
 if(firstSample&&down&&firstSample.input===down.id)delta('downToFirstSample',down.at,firstSample.at);else mark('FIRST_SAMPLE');
 const firstMovedSample=samples.find(x=>x.inputPhase==='pointermove');
 if(firstMove&&firstMovedSample?.input===firstMove.id)delta('firstMoveToFirstMovedSample',firstMove.at,firstMovedSample.at);
 const sends=sw.filter(x=>x.kind==='send'&&x.target==='PublishPreview'&&x.stroke===id&&int(x.seq)&&x.seq>=1);
 const first=sends[0];
 if(first){row.firstSequence=first.seq;delta('downToFirstWire',down?.at,first.at);delta('strokeStartToFirstWire',start.at,first.at);}
 else mark('FIRST_WIRE');
 const completion=s=>s?.invocation==null?null:one(sw.filter(x=>x.kind==='completion'&&x.target==='PublishPreview'&&x.socket===s.socket&&x.invocation===s.invocation&&x.ok&&!x.error&&!x.limited));
 function frame(label,seq,send,direct){
   const all=rows.filter(x=>x.kind==='dispatch'&&x.seq===seq), dispatch=one(all.filter(x=>x.lease===false));
   if(!dispatch||!send||(!direct&&all.filter(x=>x.at<=send.at).length!==1)){mark(label+'_DISPATCH');return;}
   const {revision,input,wake,encodedWake}=dispatch;
   const orig=one(rows.filter(x=>x.kind==='encode'&&x.seq===seq&&x.cached===false&&x.revision===revision&&x.input===input&&x.wake===encodedWake));
   const scheduler=one(rows.filter(x=>x.kind==='scheduler'&&x.wake===encodedWake));
   const dispatchWake=one(rows.filter(x=>x.kind==='scheduler'&&x.wake===wake));
   const sample=one(samples.filter(x=>x.revision===revision&&x.input===input));
   const inputEvent=one(ptr.filter(x=>int(x.id)&&x.id===input&&x.at===dispatch.inputAt&&x.kind===dispatch.inputPhase));
   if(!orig||!sample||!inputEvent||!scheduler||!dispatchWake){mark(label+'_SAMPLE_SCHEDULE');return;}
   row[label+'Revision']=revision;
   delta(label+'DownToSelectedInput',down?.at,inputEvent.at);
   delta(label+'InputToSample',inputEvent.at,sample.at);
   delta(label+'SampleToEncodeStart',sample.at,orig.startedAt);
   // A scheduler may legitimately run before the sample if the publisher connects asynchronously.
   row[label+'WakeVsSample']=scheduler.at<=sample.at?'wake-before-or-at-sample':'sample-before-wake';
   delta(label+'WakeToEncodeStart',scheduler.at,orig.startedAt);
   if(sample.at<=scheduler.at)delta(label+'SampleToWake',sample.at,scheduler.at);
   delta(label+'Encoding',orig.startedAt,orig.at);delta(label+'EncodeToDispatch',orig.at,dispatch.at);
   delta(label+'DispatchWakeToDispatch',dispatchWake.at,dispatch.at);
   delta(label+'DispatchToWire',dispatch.at,send.at);
 }
 if(first){frame('first',first.seq,first,true);row.firstPublish=timing(completion(first));}
 if(fv?.status!=='LINKED'||fv.stroke!==id||!int(fv.sequence)||fv.mutationAt>cut||fv.at<min||fv.mutationAt!==peer.page.ink.first){
   mark(fv?.status==='UNKNOWN'&&['NO_VISIBLE_MUTATION','AMBIGUOUS_VISIBLE_PATHS','AMBIGUOUS_D_MUTATIONS','MISSING_RENDER_IDENTITY'].includes(fv.reason)?fv.reason:'FIRST_VISIBLE_IDENTITY');return row;}
 const seq=row.visibleSequence=fv.sequence;
 delta('legacyFirstToVisibleMutation',step.first,fv.mutationAt);delta('downToVisibleMutation',down?.at,fv.mutationAt);
 const sameSeq=sends.filter(s=>s.seq===seq),beforeVisible=sameSeq.filter(s=>s.at<=fv.mutationAt);
 const visibleWire=one(beforeVisible)??(beforeVisible.length===0?one(sameSeq):null);
 const decode=one(pt.filter(x=>x.kind==='decode'&&x.id===id&&x.seq===seq&&x.at<=fv.mutationAt));
 const render=one(pt.filter(x=>x.kind==='dom'&&x.id===id&&x.seq===seq&&x.at>=fv.at&&x.at<=fv.mutationAt));
 const receipts=pw.filter(x=>x.kind==='completion'&&x.target==='WaitPreview'&&x.ok&&!x.error&&!x.limited&&x.previews?.some(f=>f.stroke===id&&f.seq===seq));
 // Multiple eligible deliveries before decode are indistinguishable; never select the fastest.
 const possibleReceipts=receipts.filter(x=>x.at<=fv.mutationAt);const receipt=one(possibleReceipts)??(possibleReceipts.length===0?one(receipts):null);
 if(!visibleWire)mark('VISIBLE_WIRE');if(!receipt)mark('RECEIVE');if(!decode)mark('DECODE');if(!render)mark('RENDER');
 if(visibleWire){frame('visible',seq,visibleWire,visibleWire===first);row.publish=timing(completion(visibleWire));}
 row.receive=timing(receipt);
 if(!row.publish?.authorizationMs&&row.publish?.authorizationMs!==0)mark('PUBLISH_SERVER_TIMING');
 if(!row.receive?.authorizationMs&&row.receive?.authorizationMs!==0)mark('RECEIVE_SERVER_TIMING');
 delta('firstWireToVisibleWire',first?.at,visibleWire?.at);delta('visibleWireToReceipt',visibleWire?.at,receipt?.at);
 delta('receiptToDecode',receipt?.at,decode?.at);delta('decodeToSvgWrite',decode?.at,render&&fv.at);
 delta('svgWriteToMutation',render&&fv.at,fv.mutationAt);delta('visibleWireToVisibleMutation',visibleWire?.at,fv.mutationAt);
 return row;
}
export function createFirstFrameLedger(limit=256){
 const rows=[],coverage={},conflicts={};let omitted=0,unavailable=0,total=0;
 return {add(step){for(const p of step.observations.filter(x=>!x.writer)){
   const r=firstVisibleRow(step,one(step.observations.filter(x=>x.writer)),p);total++;
   for(const k of r.missing)coverage[k]=(coverage[k]??0)+1;
   for(const k of r.clockConflict)conflicts[k]=(conflicts[k]??0)+1;
   if(rows.length<limit)rows.push(r);else omitted++;}},
   unavailable(){unavailable++;},
   snapshot(){return {method:'First color-matched SVG path with a real line, not compositor paint. Exact node/sequence and input event/revision. First stroke publish may be a different frame. Wall-clock runner observer intervals; inverted boundaries omitted, not clamped. Server sections may overlap; WaitPreview wait may start before publish. This is not a causal decomposition of server queues.',total,omitted,unavailable,missing:{...coverage},clockConflicts:{...conflicts},rows:[...rows]};}};
}
