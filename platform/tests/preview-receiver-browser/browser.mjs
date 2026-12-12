// Targeted browser regression for a local, serialized SignalR peer. The peer
// stores only the latest per-author frame; projections never replay history.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
const base=(await readFile('endpoint','utf8')).trim(),version=process.argv[2]??'fixed',names=process.argv.slice(3);
assert.equal(new URL(base).hostname,'127.0.0.1');
const stats=async()=>await (await fetch(base+'/stats')).json();
const until=async(fn,ms=6500)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await wait(15);}throw new Error('test condition timed out');};
const browser=await chromium.launch({executablePath:process.env.TAS_TEST_CHROMIUM_BINARY,headless:true});
try{for(const name of names){
 await until(async()=>(await stats()).live===0);assert.ok((await fetch(base+'/case/'+name,{method:'POST'})).ok);
 const context=await browser.newContext(),writer=await context.newPage(),pupil=await context.newPage();
 const errors=[]; for(const p of [writer,pupil])p.on('pageerror',e=>errors.push(String(e)));
 try{
  if(name==='fence')await pupil.addInitScript(()=>{
    const Native=WebSocket;window.__closeEvents=[];
    window.WebSocket=class extends Native{
      addEventListener(type,listener,opts){
        if(type!=='close')return super.addEventListener(type,listener,opts);
        return super.addEventListener(type,e=>window.__closeEvents.push(()=>listener.call(this,e)),opts);
      }
    };
  });
  await writer.goto(base+'/'+version+'/teacher');await writer.waitForFunction(()=>window.preview?.lanesReady);
  await pupil.goto(base+'/'+version+'/pupil');await pupil.waitForFunction(()=>window.ready);
  await until(async()=>(await stats()).armed);
  if(name==='slow'||name==='happy'||name==='late'){
   await until(async()=>(await stats()).ms>=300);
   await writer.mouse.move(60,70);await writer.mouse.down();
   // Short observed burst only. Remain down, still, after the last point.
   for(let i=1;i<=16;i++){await writer.mouse.move(60+i*6,70+i%4*10);await wait(55);}
   const gate=Date.now();let pass=true;
   try{await pupil.waitForFunction(()=>window.paths.length>=2,null,{timeout:5000});}catch{pass=false;}
   const paths=await pupil.evaluate(()=>window.paths.length);
   const still=await writer.evaluate(()=>window.preview.drawing);assert.ok(still);
   const r=await stats();const peer=r.events.filter(x=>x.kind.endsWith('projection')&&x.seq>0);
   console.log(JSON.stringify({version,name,pass,paths,pointerDown:still,gateMs:Date.now()-gate,
     spareJoins:r.spareJoins,peakRead:r.peakReads,peakConnections:r.peakLive,projections:peer.slice(0,8),apply:r.events.filter(x=>x.kind==='apply').slice(0,7)}));
   await writer.mouse.up();assert.deepEqual(errors,[]);
   if(name==='late'){
     assert.equal(pass,false);assert.equal(paths,1);
     assert.deepEqual([...new Set(peer.map(x=>x.seq))],[5]);continue;
   }
   assert.ok(pass,'at least two distinct pupil SVG changes while pointer is down, within 5s');
   assert.ok(new Set(peer.map(x=>x.seq)).size>=2,'two distinct actual store projections');
   if(name==='slow'){assert.equal(r.spareJoins,1);assert.equal(r.peakReads,1);}
   else{assert.equal(r.spareJoins,0);}
  }else if(name==='freeze'||name==='dead'){
    const r=await until(async()=>{const r=await stats();return r.cancelled&&r.events.some(x=>x.kind==='replacement-projection')?r:null;});
    console.log(JSON.stringify({name,spareJoins:r.spareJoins,peakReads:r.peakReads,cancelled:r.cancelled,events:r.events.slice(0,12)}));
    assert.equal(r.spareJoins,1);assert.equal(r.peakReads,1);
    if(name==='dead'){
      const rows=await pupil.evaluate(()=>window.__TAS_LOAD_WIRE.filter(x=>x.kind==='transportTerminal'));
      assert.ok(rows.some(x=>['socket-close','socket-error','hub-close'].includes(x.cause)));
      console.log(JSON.stringify({name,actualClose:rows.map(x=>x.cause)}));
    }
  }else if(name==='fence'){
    await until(async()=>(await stats()).cancelled>=1);
    // Persist beyond the bounded retire wait AND the next retry timer.
    await wait(2300);const blocked=await stats();
    assert.equal(blocked.spareJoins,1);assert.equal(blocked.reads,1);
    await pupil.evaluate(()=>{for(const fire of window.__closeEvents.splice(0))fire();});
    const recovered=await until(async()=>{const r=await stats();return r.events.some(x=>x.kind==='replacement-projection')?r:null;});
    console.log(JSON.stringify({name,blockedMs:blocked.ms,joinsBeforeRelease:blocked.spareJoins,
      readsBeforeRelease:blocked.reads,recoveredAfterRelease:true,peakReads:recovered.peakReads}));
    assert.equal(recovered.peakReads,1);
  }else if(name==='silent'){
    await until(async()=>(await stats()).spareJoins>=1);
    const r=await until(async()=>{const r=await stats();return r.cancelled>=1?r:null;});
    const rows=await pupil.evaluate(()=>window.__TAS_LOAD_WIRE.filter(x=>x.kind==='transportTerminal'));
    console.log(JSON.stringify({name,cancelled:r.cancelled,peakReads:r.peakReads,first:r.events.slice(0,7),
      terminals:rows.map(x=>[x.cause,x.target,x.deadlineMs])}));
    assert.ok(rows.some(x=>x.cause==='head-deadline'&&x.target==='WaitPreview'&&x.deadlineMs===5000));
  }else if(name==='deny'){
    const r=await until(async()=>{const r=await stats();return r.spareJoins>0&&r.cancelled>0?r:null;});
    assert.equal(await pupil.evaluate(()=>window.paths.length),0);
    assert.ok(!r.events.some(x=>x.kind==='replacement-read'));
    console.log(JSON.stringify({name,cancelled:r.cancelled,peakReads:r.peakReads,unauthorizedProjections:0}));
  }else if(name==='retire'){
    await until(async()=>(await stats()).spareJoins===1);
    await pupil.evaluate(()=>{window.enabledInk=false;window.userScope.token='changed';window.preview.close();});
    const r=await until(async()=>{const r=await stats();return r.live===2&&r.activeReads===0?r:null;});
    assert.equal(await pupil.evaluate(()=>window.paths.length),0);
    assert.ok(!r.events.some(x=>x.kind==='replacement-read'));
    console.log(JSON.stringify({name,cancelled:r.cancelled,survivingReceiveSockets:r.live-2,peakReads:r.peakReads}));
  }else throw new Error('unknown');
 }finally{await context.close();await until(async()=>(await stats()).live===0);}
}}finally{await browser.close();}
