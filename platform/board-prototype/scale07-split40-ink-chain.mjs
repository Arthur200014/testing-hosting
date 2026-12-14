// Test-only projection of existing Split40 observer metadata. No traffic,
// app hooks, geometry, credentials, or raw room/actor/stroke identifiers in reports.
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const inWindow=(at,first,last)=>Number.isFinite(at)&&at>=first&&at<=last;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const unique=rows=>rows.length===1?rows[0]:null;
const trace=o=>o?.page?.editorTrace?.records??[];
const wire=o=>o?.wire?.records??[];
const nonNegative=(a,b)=>a-b;

export function projectSplit40InkStep(step){
  const first=step.windowStart,last=step.gateFinished;
  const source=unique(step.observations.filter(o=>o.writer));
  const result={rows:[],peers:0,matched:0,incomplete:0,orderConflict:0,truncated:0};
  for(const peer of step.observations.filter(o=>!o.writer)){
    result.peers++;
    const cutoff=Math.min(last,peer.cutoff);
    if(!source?.page?.editorTrace||!peer.page?.editorTrace||!source.wire||!peer.wire||
      !Number.isFinite(first)||!Number.isFinite(cutoff)||cutoff<first||
      ![step.room,step.cycle,step.round,source.member,peer.member].every(integer)){
      result.incomplete++;continue;
    }
    if([source,peer].some(o=>o.wire.windowMayBeTruncated||o.page.editorTrace.windowMayBeTruncated)){
      result.truncated++;continue;
    }
    const sourceEditor=trace(source).filter(x=>inWindow(x.at,first,cutoff));
    const peerEditor=trace(peer).filter(x=>inWindow(x.at,first,cutoff));
    const sourceWire=wire(source).filter(x=>inWindow(x.at,first,cutoff));
    const peerWire=wire(peer).filter(x=>inWindow(x.at,first,cutoff));
    let found=false,conflict=false;
    // Keep at most one exact, unambiguous chain per peer per held stroke,
    // preferring the earliest DOM change for which every boundary is observed.
    for(const dom of peerEditor.filter(x=>x.kind==='dom').sort((a,b)=>a.at-b.at)){
      const {id,seq}=dom;
      if(typeof id!=='string'||!guid.test(id)||!integer(seq))continue;
      const same=x=>x.id===id&&x.seq===seq;
      const start=unique(sourceEditor.filter(x=>x.kind==='strokeStart'&&x.id===id));
      const dispatch=unique(sourceEditor.filter(x=>x.kind==='dispatch'&&same(x)));
      const encoded=unique(sourceEditor.filter(x=>x.kind==='encode'&&same(x)));
      const send=unique(sourceWire.filter(x=>x.kind==='send'&&x.target==='PublishPreview'&&x.stroke===id&&x.seq===seq));
      const receipt=unique(peerWire.filter(x=>x.kind==='completion'&&x.ok&&!x.error&&!x.limited&&
        x.previews?.some(f=>f.stroke===id&&f.seq===seq)));
      const decode=unique(peerEditor.filter(x=>x.kind==='decode'&&same(x)));
      if(!start||!encoded||!dispatch||!send||!receipt||!decode||
        !unique(peerEditor.filter(x=>x.kind==='dom'&&same(x))))continue;
      const times=[start.at,encoded.at,dispatch.at,send.at,receipt.at,decode.at,dom.at];
      if(times.some((at,i)=>i>0&&at<times[i-1])){conflict=true;continue;}
      result.rows.push({room:step.room,cycle:step.cycle,round:step.round,writer:source.member,peer:peer.member,sequence:seq,
        encodeToDispatchMs:nonNegative(dispatch.at,encoded.at),dispatchToWireMs:nonNegative(send.at,dispatch.at),
        wireToPeerMs:nonNegative(receipt.at,send.at),peerToDecodeMs:nonNegative(decode.at,receipt.at),
        decodeToDomMs:nonNegative(dom.at,decode.at),wireToDomMs:nonNegative(dom.at,send.at)});
      found=true;break;
    }
    if(found)result.matched++;else if(conflict)result.orderConflict++;else result.incomplete++;
  }
  return result;
}

export function createSplit40InkLedger({limit=128}={}){
  const rows=[];const counts={steps:0,captureUnavailable:0,peers:0,matched:0,incomplete:0,orderConflict:0,truncated:0,omittedRows:0};
  return {
    add(step){
      const p=projectSplit40InkStep(step);counts.steps++;
      for(const k of ['peers','matched','incomplete','orderConflict','truncated'])counts[k]+=p[k];
      const retained=p.rows.slice(0,Math.max(0,limit-rows.length));rows.push(...retained);counts.omittedRows+=p.rows.length-retained.length;
    },
    unavailable(){counts.captureUnavailable++;},
    snapshot(){return {method:'Existing editor and Playwright observations on one runner, by exact stroke/sequence. DOM mutation, not paint or server execution. Duplicate, truncated or clock-order-conflicting chains do not produce latencies.',counts:{...counts},rows:rows.map(r=>({...r}))};},
  };
}
