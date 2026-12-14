// Keep the synthetic pen held while its three peers make their original reads.
// This mirrors the editor's 400 ms stationary-frame cadence: the exact same
// encrypted frame/sequence refreshes only its existing transient lifetime.
// The caller supplies one bounded PublishPreview and one bounded read per peer;
// never retry a failed operation, overlap publishes, or refresh after release.
// editor/transient-preview.mjs: publishInterval() and stationary duplicate guard.
export const STATIONARY_PREVIEW_MS=400;
import {OPERATIONS} from './scale06-session.mjs';

export async function publishWhilePeersRead({frame,publish,readAll,now=()=>performance.now(),
    setTimer=setTimeout,clearTimer=clearTimeout}){
  let lastSent=now();
  await publish(frame,false);
  // Do not extend the pre-existing burst lease formula. All heartbeat ACKs
  // have the same absolute deadline as this sample's peer-read window.
  const deadline=now()+OPERATIONS['preview:wait'].timeout;
  let held=true,timer=null,flight=null,refreshFailed=false,refreshError;
  const arm=()=>{
    if(!held||now()>=deadline)return;
    timer=setTimer(()=>{
      timer=null;
      if(!held)return;
      lastSent=now();
      const remaining=Math.floor(deadline-lastSent);
      if(remaining<1)return;
      flight=(async()=>{
        try{await publish(frame,true,remaining);}
        catch(error){refreshFailed=true;refreshError=error;held=false;}
      })().then(arm);
    },Math.max(0,lastSent+STATIONARY_PREVIEW_MS-now()));
  };
  arm();
  let readResult,readFailed=false,readError;
  try{readResult=await readAll();}
  catch(error){readFailed=true;readError=error;}
  finally{
    held=false;
    if(timer!==null)clearTimer(timer);
    // A real in-flight refresh must settle before the next sequence or clear.
    if(flight)await flight;
  }
  if(readFailed&&refreshFailed)throw new AggregateError([readError,refreshError],'Preview read and held refresh both failed');
  if(readFailed)throw readError;
  if(refreshFailed)throw refreshError;
  return readResult;
}
