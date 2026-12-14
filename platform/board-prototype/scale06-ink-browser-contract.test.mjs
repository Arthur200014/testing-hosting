// Four local blank Chromium pages; fictional wire metadata, real mouse/DOM and
// real Playwright timeout. No application, DB, WebSocket network or load fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {EventEmitter} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPreviewWire,installPointerProbe,installInkObserver,waitForInkGate,captureInkStep,finishInkStep,writeInkReport} from './scale06-ink-evidence.mjs';
const stroke='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',color='#242631';
const frame=(ws,event,msg)=>ws.emit(event,{payload:JSON.stringify(msg)+String.fromCharCode(30)});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('ordinary held ink timeout: all recipients, actual DOM, persisted checkpoint before release and teardown',{timeout:45000},async()=>{
  assert.equal(process.env.TAS_SCALE06_DIAGNOSTIC,'0');
  const browser=await chromium.launch({headless:true});
  const dir=await mkdtemp(join(tmpdir(),'s06-ink-browser-')),path=join(dir,'report.json');
  let context;const members=[];
  try{
    context=await browser.newContext({viewport:{width:1100,height:800}});
    await context.route('**/*',route=>route.abort());
    for(let i=0;i<4;i++){
      const page=await context.newPage(),ws=new EventEmitter(),previewWire=createPreviewWire();
      previewWire.attach(ws);
      await page.setContent('<svg data-testid="board-preview-overlay" width="1100" height="800"></svg>');
      await page.evaluate(installPointerProbe);
      if(i)await page.evaluate(installInkObserver,{selector:'[data-testid=board-preview-overlay] path',color});
      members.push({page,ws,previewWire});
    }
    const writer=members[0],peers=members.slice(1),driver=[];
    await writer.page.mouse.move(300,320);await writer.page.mouse.down();const first=Date.now();
    const send=(w,id,target,args)=>frame(w.ws,'framesent',{type:1,invocationId:String(id),target,arguments:args});
    const reply=(w,id,result)=>frame(w.ws,'framereceived',{type:3,invocationId:String(id),result});
    for(let i=1;i<=16;i++){
      const at=Date.now();await writer.page.mouse.move(300+i*7,320+(i%3)*9);driver.push({at,done:Date.now(),index:i});
      if(i<=2){
        send(writer,i,'PublishPreview',[{strokeId:stroke,sequence:i,ciphertext:'PRIVATE_BODY'}]);reply(writer,i,{ok:true,limited:false});
        for(const [j,p] of peers.entries()){
          send(p,i,'WaitPreview',[-1]);reply(p,i,{ok:true,participants:{limited:j===2},previews:j===2?[]:[{strokeId:stroke,sequence:i,ciphertext:'PRIVATE_BODY'}]});
          if(j<2)await p.page.evaluate(({i,color})=>{
            const svg=document.querySelector('[data-testid=board-preview-overlay]');
            let path=svg.querySelector('path');
            if(!path){path=document.createElementNS('http://www.w3.org/2000/svg','path');svg.append(path);}
            path.setAttribute('stroke',color);path.setAttribute('d','M 0 0 L '+(i*10)+' 10');
          },{i,color});
        }
      }
      await wait(50);
    }
    const gateStarted=Date.now(),gate=await waitForInkGate(peers),gateFinished=Date.now();
    assert.equal(gate.failed.outcome,'timeout');
    assert.ok(gateFinished-gateStarted>=4800,'Real deadline must not be bypassed');
    assert.deepEqual(gate.checks.map(c=>c.outcome),['passed','passed','timeout']);
    let captured,releaseCalled=false;const evidenceErrors=[];
    await finishInkStep({failed:true,captureSuccess:process.env.TAS_SCALE06_DIAGNOSTIC==='1',
      capture:async()=>{captured=await captureInkStep({members,writer,checks:gate.checks,first,gateStarted,gateFinished,gatePassed:false,driver,room:0,cycle:3,round:3,phase:'mixed'});},
      checkpoint:()=>writeInkReport(path,{status:'FAIL',partial:true,inkDiagnostics:[captured]}),
      release:async()=>{const saved=JSON.parse(await readFile(path,'utf8'));assert.equal(saved.inkDiagnostics[0].observations.length,4);releaseCalled=true;await writer.page.mouse.up();},
      onEvidenceError:kind=>evidenceErrors.push(kind)
    });
    assert.equal(releaseCalled,true);assert.deepEqual(evidenceErrors,[]);
    const rows=captured.observations.slice(1);
    assert.deepEqual(rows.map(o=>o.gate.outcome),['passed','passed','timeout']);
    for(const o of rows.slice(0,2)){
      assert.equal(o.chain.input,'observed');assert.equal(o.chain.send,'observed');
      assert.equal(o.chain.receive,'matched-stroke-sequence');assert.equal(o.chain.render,'two-or-more-observed');
      assert.equal(o.chain.inputToSend,'time-order-observed');assert.equal(o.chain.receiveToDom,'time-order-observed');
      assert.equal(o.chain.renderedBeforeCutoff,2);
    }
    assert.equal(rows[2].chain.receive,'missing');assert.equal(rows[2].chain.render,'missing');
    assert.equal(rows[2].chain.limitedReplies,2);assert.equal(rows[2].chain.receiveToDom,'missing');
    await context.close();context=null;
    const saved=JSON.parse(await readFile(path,'utf8'));
    assert.equal(saved.partial,true);assert.equal(saved.inkDiagnostics[0].observations[3].gate.outcome,'timeout');
    assert.doesNotMatch(JSON.stringify(saved),/PRIVATE_BODY/);
    console.log('SCALE06_INK_BROWSER_CONTRACT '+JSON.stringify({mode:'ordinary',recipients:rows.map(o=>({member:o.member,gate:o.gate.outcome,chain:{...o.chain,received:o.chain.received.length}})),gateMs:gateFinished-gateStarted,checkpointBeforeRelease:true,checkpointAfterClose:true}));
  }finally{await context?.close();await browser.close();await rm(dir,{recursive:true,force:true});}
});
