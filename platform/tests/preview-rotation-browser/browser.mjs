import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';
import {createPreviewWire,installInkObserver,waitForInkGate} from './scale06-ink-evidence.mjs';

const origin=(await readFile('endpoint','utf8')).trim();
assert.equal(new URL(origin).hostname,'127.0.0.1');
const stats=async()=>await (await fetch(origin+'/stats')).json();
async function until(ready,ms=6500){
  const end=Date.now()+ms;
  while(Date.now()<end){const s=await stats();if(ready(s))return s;await sleep(25);}
  throw Error('local rotation did not settle');
}

const browser=await chromium.launch({executablePath:process.env.TAS_TEST_CHROMIUM_BINARY,headless:true});
const contexts=await Promise.all(Array.from({length:4},()=>browser.newContext()));
try{
  const pages=await Promise.all(contexts.map(c=>c.newPage())),errors=[];
  const writer=pages[1],peers=pages.filter(p=>p!==writer);
  const wire=createPreviewWire();writer.on('websocket',ws=>wire.attach(ws,()=>{}));
  // Enough lead time for the normal scene-client renewal clock to fire.
  const epoch=Math.ceil(Date.now()/1000)*1000+29000;
  const till=async n=>sleep(Math.max(0,n+epoch-Date.now()));
  const observe=async()=>Promise.all(peers.map(p=>p.evaluate(installInkObserver,
    {selector:'[data-testid=board-preview-overlay] path',color:'#242631'})));
  const capture=async()=>Promise.all(pages.map(page=>page.evaluate(()=>({
    log:window.log,shapes:window.shapes.map(x=>x.t),foreign:window.__S06_INK?.foreign,
    invalid:!!window.invalid,held:!!window.held,journal:window.journal(),
    terminal:window.__TAS_LOAD_WIRE.filter(x=>x.kind==='transportTerminal'&&x.lane==='publisher').map(x=>x.pending)
  }))));
  async function checkDurable(count){
    await until(s=>s.commits===count);
    await Promise.all(pages.map(p=>p.waitForFunction(n=>window.journal().length===n,count,{timeout:3500})));
    const s=await stats(),all=await capture();
    assert.equal(s.commits,count);assert.equal(s.submitted,count);
    assert.equal(all[1].log.filter(e=>e.kind==='ack').length,count);
    for(const result of all){
      assert.deepEqual(result.journal,all[1].journal);
      assert.equal(result.log.filter(e=>e.kind==='applied').length,count);
      assert.equal(result.invalid,false);assert.ok(!result.foreign);
      result.journal.forEach((v,i)=>{assert.equal(v.id,'draw_'+(i+1));assert.equal(v.points.length,17);});
    }
  }
  assert.ok((await fetch(origin+'/start/'+epoch,{method:'POST'})).ok);
  await Promise.all(pages.map(async(p,m)=>{
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+'/?t='+epoch+'&member='+m);
    await p.waitForFunction(()=>window.ready,null,{timeout:3500});
  }));
  await until(s=>s.live===12&&s.events.filter(x=>x.kind==='ready-preview').length===8);
  await observe();
  await writer.mouse.move(60,70);await till(0);await writer.mouse.down();
  for(let i=1;i<=16;i++){await till((i-1)*66+9);await writer.mouse.move(60+i*6,70+i%4*10);}
  await till(1064);
  // Original shared acceptance gate: no retry, 5 s per observer while held.
  const gate=await waitForInkGate(peers.map(page=>({page})));
  await till(6250);
  const held=await capture(),s=await stats();
  assert.equal(s.commits,0);assert.ok(held[1].held);
  const records=wire.snapshot(epoch-100,epoch+6250).records.filter(x=>x.target==='PublishPreview');
  const acked=records.filter(x=>x.kind==='completion'&&x.ok).map(x=>x.seq);
  const shapes=[0,2,3].map((m,i)=>held[m].shapes.filter(t=>epoch+t<=gate.checks[i].startedAt+5000));
  const joins=s.events.filter(e=>e.kind==='join-main'&&e.generation===1).map(e=>[e.member,e.t]);
  console.log(JSON.stringify({version:browser.version(),gate:gate.checks.map(x=>x.outcome),shapes,
    joins,acked,closingPending:held[1].terminal,maxReads:s.reads,peak:s.peak}));
  assert.ok(!gate.failed,'not every observer saw two shapes while held');
  assert.ok(shapes.every(times=>times.length>=2));
  assert.deepEqual(joins.map(x=>x[0]),[1,2,3]);
  const pendingAtJoin=records.filter(x=>x.at-epoch<joins[0][1]&&x.kind==='send').length-
    records.filter(x=>x.at-epoch<joins[0][1]&&x.kind==='completion').length;
  assert.ok(pendingAtJoin>=3,'did not exercise a live publisher window');
  assert.deepEqual(acked.slice(0,4),[1,2,3,4]);
  assert.ok(held[1].terminal.every(n=>n===0));
  await writer.mouse.up();await checkDurable(1);
  const after=await until(x=>x.events.filter(e=>e.generation===2&&e.kind==='ready-preview').length===6);
  for(const member of [1,2,3]){
    for(const kind of ['initial','ready-main']){
      const observed=after.events.filter(e=>e.kind===kind&&e.member===member).map(e=>e.generation);
      assert.deepEqual(observed,[0,1,2],kind+' missing on a fresh binding');
    }
  }
  // Another real gesture after all channels have rotated twice.
  await Promise.all(peers.map(p=>p.locator('svg path').first().waitFor({state:'detached',timeout:2500})));
  await Promise.all(peers.map(p=>p.evaluate(()=>window.__S06_INK.observer.disconnect())));
  await observe();await writer.mouse.move(160,170);await writer.mouse.down();
  for(let i=1;i<=16;i++){await writer.mouse.move(160+i*6,170+i%4*10);await sleep(50);}
  const again=await waitForInkGate(peers.map(page=>({page})));assert.ok(!again.failed);
  await writer.mouse.up();await checkDurable(2);
  const end=await stats();
  assert.equal(end.rejected,0);assert.ok(end.reads.every(x=>x===1));assert.ok(end.peak<=13);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({renewal:'PASS',pendingAtJoin,submitted:end.submitted,
    committed:end.commits,replayed:4,peak:end.peak,reads:end.reads,rejected:end.rejected}));
}finally{
  await Promise.all(contexts.map(c=>c.close()));await browser.close();
  const end=await until(s=>s.live===0);console.log(JSON.stringify({openAfterClose:end.live}));
}
