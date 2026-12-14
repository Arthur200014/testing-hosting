// Independently observe the existing SVG predicate. This measures a DOM
// mutation, not compositor paint. No geometry or credentials leave the page.
export function installSplit40InkObserver({selector,color}){
  const target=document.querySelector('[data-testid=board-preview-overlay]');
  if(!target)throw Error('Missing real preview overlay');
  window.__S06_INK?.observer?.disconnect();
  const links=new WeakMap();
  // The instrumented renderer sets {stroke, sequence, at} on the exact path
  // synchronously after its own writes, not on a guessed wire sequence.
  window.__SPLIT40_DOM_LINKS=links;
  const state={updates:0,first:null,last:null,foreign:false,observer:null,updatesAt:[],
    firstVisible:{status:'UNKNOWN',reason:'NO_VISIBLE_MUTATION'}};
  state.observer=new MutationObserver(records=>{
    const mutationAt=Date.now(),firstBatch=state.first===null;
    const visible=[];
    for(const path of document.querySelectorAll(selector)){
      if(path.getAttribute('stroke')!==color){state.foreign=true;continue;}
      const d=path.getAttribute('d');
      if(d?.includes('L')&&d!==state.last){
        state.last=d;state.updates++;state.first??=mutationAt;
        if(state.updatesAt.length<256)state.updatesAt.push(mutationAt);
        if(firstBatch)visible.push({path,d});
      }
    }
    if(!firstBatch||visible.length===0)return;
    const unknown=reason=>{state.firstVisible={status:'UNKNOWN',reason,mutationAt};};
    if(visible.length!==1||state.foreign){unknown('AMBIGUOUS_VISIBLE_PATHS');return;}
    const {path,d}=visible[0];
    const writes=records.filter(x=>x.type==='attributes'&&x.target===path&&x.attributeName==='d');
    if(writes.length!==1||writes[0].oldValue===d){unknown('AMBIGUOUS_D_MUTATIONS');return;}
    const link=links.get(path);
    if(!link||typeof link.stroke!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(link.stroke)||
      !Number.isSafeInteger(link.sequence)||link.sequence<1||!Number.isSafeInteger(link.at)||link.at>mutationAt){
      unknown('MISSING_RENDER_IDENTITY');return;
    }
    state.firstVisible={status:'LINKED',stroke:link.stroke,sequence:link.sequence,at:link.at,mutationAt};
  });
  state.observer.observe(target,{childList:true,subtree:true,attributes:true,attributeOldValue:true});
  window.__S06_INK=state;
}

// Accept only the positively observed mutation for the intended writer and
// exact wire sequence. Multiple sends/receives for that sequence do not yield
// a unique pipeline sample. Playwright timestamps are observer receipts, not
// server execution, so timezone/ordering inversions remain unknown.
export function correlateSplit40FirstVisible({firstVisible,stroke,published,received,penDownAt,cutoffAt}){
  const unknown=reason=>({status:'UNKNOWN',reason});
  const m=firstVisible;
  if(m?.status!=='LINKED')return unknown(m?.reason??'MISSING_VISIBLE_MUTATION');
  if(!Number.isSafeInteger(penDownAt)||!Number.isSafeInteger(cutoffAt)||
    !Number.isSafeInteger(m.at)||!Number.isSafeInteger(m.mutationAt)||
    m.at<penDownAt||m.at>m.mutationAt||m.mutationAt>cutoffAt)return unknown('VISIBLE_OUTSIDE_WINDOW');
  if(m.stroke!==stroke)return unknown('WRITER_STROKE_MISMATCH');
  const exact=w=>w?.stroke===m.stroke&&w.seq===m.sequence;
  const tx=published?.filter(exact)??[],rx=received?.filter(exact)??[];
  if(tx.length!==1||rx.length!==1)return unknown('MISSING_OR_AMBIGUOUS_WIRE');
  const sentAt=tx[0].at,receivedAt=rx[0].at;
  if(!Number.isSafeInteger(sentAt)||!Number.isSafeInteger(receivedAt)||
    sentAt<penDownAt||receivedAt<sentAt||m.at<receivedAt)return unknown('UNPROVEN_WIRE_ORDER');
  return {status:'LINKED',stroke:m.stroke,sequence:m.sequence,sentAt,receivedAt,domAt:m.at,mutationAt:m.mutationAt};
}
