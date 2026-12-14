// Isolated browser diagnostic: retain all original wire gaps and account for
// geometry demand from actual accepted pointer samples. No geometry or identity
// is exported. A gap with late input is NOT evidence of a stalled publisher.
export function classifyPreviewCadence({samples,dispatches,sends,started,observedAt,cadence=40}){
  if(!samples.length||sends.length!==dispatches.length||!Number.isFinite(observedAt))
    throw new Error('Incomplete cadence trace');
  for(let i=0;i<samples.length;i++){
    const s=samples[i];
    if(!Number.isSafeInteger(s.revision)||s.revision!==i+1||!Number.isFinite(s.at)||i&&s.at<samples[i-1].at)
      throw new Error('Invalid sample sequence');
  }
  const frames=sends.map((s,i)=>{
    const d=dispatches[i];
    if(s.seq!==d.seq||!Number.isFinite(s.at)||!Number.isSafeInteger(d.revision)||d.revision<1||d.revision>samples.length||
      samples[d.revision-1].at>s.at||d.at>s.at||i&&(s.at<sends[i-1].at||d.revision<dispatches[i-1].revision))
      throw new Error('Unmatched actual publish');
    return {at:s.at,seq:s.seq,revision:d.revision,lease:d.lease===true};
  });
  const gaps=[];
  for(let i=1;i<frames.length;i++){
    const prev=frames[i-1],next=frames[i];
    if(prev.at<started)continue;
    const pending=samples[prev.revision];
    const first=pending&&pending.at<=next.at?Math.max(prev.at,pending.at):null;
    const gapMs=next.at-prev.at,idleMs=first===null?gapMs:first-prev.at,pendingMs=gapMs-idleMs;
    gaps.push({gapMs,idleMs,pendingMs,classification:first===null?'stationary':idleMs<=cadence?'active':'late-input',
      fromSequence:prev.seq,toSequence:next.seq,fromRevision:prev.revision,toRevision:next.revision,lease:next.lease});
  }
  const last=frames.at(-1),unsent=last?samples[last.revision]:samples[0];
  return {gaps,sampleIntervals:samples.slice(1).map((s,i)=>s.at-samples[i].at),firstSampleToSendMs:frames.length?frames[0].at-samples[0].at:null,
    unsentRevisions:Math.max(0,samples.length-(last?.revision??0)),tailPendingMs:unsent?Math.max(0,observedAt-unsent.at):0};
}
