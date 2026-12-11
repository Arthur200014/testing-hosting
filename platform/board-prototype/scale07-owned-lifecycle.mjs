// Lifecycle observations for an exact ChildProcess handle supplied by the
// disposable runner; never discover or signal processes by numeric PID.
import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
export const live=c=>!!c&&c.exitCode===null&&c.signalCode===null&&!c.failed;
// Generic Host (.NET 10) default shutdownTimeoutSeconds=30. Observe that
// unchanged host budget plus 5s for process exit; never alter host settings.
export const HOST_SHUTDOWN_MS=30000, EXIT_OBSERVATION_MS=5000;
export async function terminateOwned(c,owned,mode='graceful',signal='SIGTERM'){
  if(!owned.includes(c)||!c||c.failed||!['graceful','crash','cleanup'].includes(mode))throw Error('PROCESS_OWNERSHIP_UNPROVEN');
  const start=performance.now(),issuedAt=Date.now(),wasLive=live(c);
  let fallback=false,requested=false;
  async function observe(ms){
    const end=performance.now()+ms;
    while(live(c)&&performance.now()<end)await delay(Math.min(100,Math.max(1,end-performance.now())));
    return !live(c)&&!c.failed&&(Number.isInteger(c.exitCode)||typeof c.signalCode==='string');
  }
  if(wasLive){
    requested=c.kill(mode==='crash'?'SIGKILL':signal);
    if(!await observe(mode==='crash'?EXIT_OBSERVATION_MS:HOST_SHUTDOWN_MS+EXIT_OBSERVATION_MS)&&live(c)){
      fallback=true;c.kill('SIGKILL');await observe(EXIT_OBSERVATION_MS);
    }
  }
  const gone=await observe(0),clean=gone&&c.exitCode===0&&c.signalCode===null;
  const crash=gone&&wasLive&&requested&&!fallback&&c.signalCode==='SIGKILL'&&c.exitCode===null;
  return {mode,wasLive,requested,fallback,gone,clean,crash,exitCode:c.exitCode,signal:c.signalCode,elapsedMs:Math.round(performance.now()-start),issuedAt,stoppedAt:Date.now()};
}
