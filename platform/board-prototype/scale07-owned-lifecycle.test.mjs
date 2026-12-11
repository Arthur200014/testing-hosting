import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {terminateOwned} from './scale07-owned-lifecycle.mjs';
async function worker(){
  const c=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>process.exit(0));console.log('ready');setInterval(()=>{},1000)"],{stdio:['ignore','pipe','ignore']});
  await once(c.stdout,'data');return c;
}
test('real child handles: clean exit, deliberate crash, already exited cleanup, reject unowned',async()=>{
  const a=await worker(),b=await worker(),owned=[a,b];
  try{
    await assert.rejects(terminateOwned(a,[]),/PROCESS_OWNERSHIP_UNPROVEN/);
    const graceful=await terminateOwned(a,owned);assert.ok(graceful.clean&&graceful.gone&&graceful.requested&&!graceful.fallback);
    const crash=await terminateOwned(b,owned,'crash');assert.ok(crash.crash&&crash.gone&&!crash.clean&&!crash.fallback);
    const disposal=await terminateOwned(b,owned,'cleanup');assert.ok(disposal.gone&&!disposal.wasLive&&!disposal.clean);
  }finally{for(const c of owned)if(c.exitCode===null&&c.signalCode===null)c.kill('SIGKILL');}
});
