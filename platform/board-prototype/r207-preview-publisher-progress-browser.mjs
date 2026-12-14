// Controlled progress regression: two actual Chromium pages run the production
// preview sender/receiver, encryption and SVG renderer. Only the SignalR peer
// and the Excalidraw adapter are fixtures; no DB, real account or load claim.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import {installPointerProbe,captureInkStep} from './scale06-ink-evidence.mjs';

const rs=String.fromCharCode(30),sourceId='00000000-0000-4000-8000-000000000001';
const files=new Map(await Promise.all(['signalr-transport','transient-preview','room-route'].map(async name=>
  ['/editor/'+name+'.mjs',await readFile(new URL('./editor/'+name+'.mjs',import.meta.url),'utf8')])));
const pageHtml=`<!doctype html><meta charset="utf-8"><style>svg{width:600px;height:340px}</style>
<svg id="board"></svg><script type="module">
import {createTransientPreview} from '/editor/transient-preview.mjs';
const role=location.pathname==='/teacher'?'editor':'viewer',board=document.querySelector('#board');
const hook=(type,fn)=>{board.addEventListener(type,fn);return ()=>board.removeEventListener(type,fn)};
const api={onPointerDown:fn=>hook('pointerdown',e=>fn({type:'freedraw'},null,e)),
  onPointerUp:fn=>hook('pointerup',e=>fn(null,null,e)),onChange:()=>()=>{},onScrollChange:()=>()=>{},
  getSceneElementsIncludingDeleted:()=>[],getAppState:()=>({zoom:{value:1},scrollX:0,scrollY:0,
    currentItemStrokeColor:'#103530',currentItemStrokeWidth:2,currentItemOpacity:100})};
const key=await crypto.subtle.importKey('raw',new Uint8Array(32),'AES-GCM',false,['encrypt','decrypt']);
window.paths=[];
new MutationObserver(()=>{const d=board.querySelector('path')?.getAttribute('d');
  if(d?.includes('L')&&window.paths.at(-1)!==d)window.paths.push(d)}).observe(board,{attributes:true,childList:true,subtree:true});
window.preview=createTransientPreview({api,overlay:board,url:location.origin,hosted:false,
  permitSource:()=>({workspace:'w',board:'b',role,token:role}),enabled:()=>true,canDraw:()=>role==='editor',
  key,onPresence:p=>{if(p)window.ready=true}});
</script>`;
const server=createServer((req,res)=>{
  const path=req.url;
  if(files.has(path)){res.setHeader('content-type','text/javascript');return res.end(files.get(path));}
  if(path==='/teacher'||path==='/pupil'){res.setHeader('content-type','text/html');return res.end(pageHtml);}
  res.statusCode=404;res.end();
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
let browser;
try{
  const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,...(process.env.TAS_TEST_CHROMIUM_BINARY?{executablePath:process.env.TAS_TEST_CHROMIUM_BINARY}:{})});
  const context=await browser.newContext(),writer=await context.newPage(),pupil=await context.newPage();
  let current=null,revision=0,socketId=0,peakPending=0;
  const publications=[],acks=[],errors=[];let fault=null;
  writer.on('pageerror',e=>errors.push(String(e)));pupil.on('pageerror',e=>errors.push(String(e)));
  await context.routeWebSocket('**/hubs/board-rt01',ws=>{
    const id=++socketId;let queue=Promise.resolve(),open=true,pending=0,role=null;
    ws.onClose(()=>{open=false});
    const reply=msg=>{if(open)ws.send(JSON.stringify(msg)+rs)};
    ws.onMessage(raw=>{
      for(const line of String(raw).split(rs).filter(Boolean)){
        const m=JSON.parse(line),ack=result=>reply({type:3,invocationId:m.invocationId,result});
        if(m.protocol){reply({});continue;}
        if(m.type===6)continue;
        if(m.target==='JoinPreview'){
          role=m.arguments[0];assert.ok(['editor','viewer'].includes(role));
          ack({protocolVersion:1,previewVersion:1,previewWaitVersion:1,workspace:'w',board:'b',role});continue;
        }
        assert.ok(role);
        if(m.target==='WaitPreview'){
          const participants={teachers:1,students:1,editors:1,viewers:1,limited:false};
          ack({ok:true,previews:current?[current]:[],revision,participants});continue;
        }
        assert.equal(m.target,'PublishPreview');assert.equal(role,'editor');
        const update=m.arguments[0];
        if(fault?.kind==='delayed-head'&&update){
          const scenario=fault,received=performance.now();scenario.original??=id;scenario.sockets.add(id);
          const first=scenario.requests++===0;
          if(id===scenario.original&&scenario.firstAckAt!==null)scenario.progressAfterFirstAck=true;
          // Real response, not a ping: the first operation waits a measured
          // chosen delay; later ordered replies are fast and individually visible.
          queue=queue.then(async()=>{
            await wait(first?scenario.delayMs:80);
            if(!open)return;
            current={sourceId,...update};revision++;ack({ok:true,limited:false});
            if(first){scenario.firstAckAt=performance.now();scenario.firstAckMs=scenario.firstAckAt-received;}
          });
          continue;
        }
        if(fault&&update){
          fault.original??=id;
          if(fault.original===id){
            fault.count++;
            // Both inputs leave the same four publications outstanding. The
            // first is a real production head deadline, the second is a Hub
            // close while the same window is full, not a guessed time bucket.
            if(fault.kind==='hub-close'&&fault.count===4)reply({type:7,error:'PRIVATE_REASON'});
            continue;
          }
        }
        publications.push({id,seq:update?.sequence??null});peakPending=Math.max(peakPending,++pending);
        // As with MaximumParallelInvocationsPerClient=1, do not process call
        // N+1 until N is complete. 600ms/call <1500ms, 4x600ms >1500ms.
        queue=queue.then(async()=>{
          await wait(600);pending--;
          if(!open)return;
          current=update?{sourceId,...update}:null;revision++;
          ack({ok:true,limited:false});acks.push({id,seq:update?.sequence??null});
        });
      }
    });
  });
  await Promise.all([writer.goto(base+'/teacher'),pupil.goto(base+'/pupil')]);
  await writer.waitForFunction(()=>window.preview?.lanesReady);
  await pupil.waitForFunction(()=>window.ready);
  await writer.mouse.move(60,70);await writer.mouse.down();
  try{
    for(let i=1;i<=42;i++){await writer.mouse.move(60+i*6,70+i%4*10);await wait(55);}
    const end=Date.now()+4500;
    while(acks.length<4&&Date.now()<end)await wait(25);
    assert.ok(acks.length>=4,'four real publisher replies required');
    assert.equal(peakPending,4,'publisher must actually fill the original window');
    assert.ok(publications.length>=4);
    assert.equal(new Set(publications.map(p=>p.id)).size,1,'healthy FIFO progress must preserve original publisher');
    await pupil.waitForFunction(()=>window.paths.length>=2,null,{timeout:5000});
    assert.ok(await writer.evaluate(()=>window.preview.drawing),'pupil must see movement while pointer is down');
    assert.deepEqual(errors,[]);
    console.log('PASS_PREVIEW_PUBLISHER_PROGRESS '+JSON.stringify({peakPending,
      publisherSockets:new Set(publications.map(p=>p.id)).size,acks:acks.length,
      peerUpdates:await pupil.evaluate(()=>window.paths.length),server:'controlled-serial-SignalR-peer',delayMs:600}));
  }finally{await writer.mouse.up();}
  await Promise.all([writer.close(),pupil.close()]);
  // Assert late first progress on the existing socket, not merely that the
  // new socket recovers or that a stale stroke eventually appears.
  for(const delayMs of [1850,3500]){
    const page=await context.newPage(),observer=await context.newPage();
    await page.addInitScript(installPointerProbe);
    await page.addInitScript(()=>{window.__BOARD_TEST_CONFIG={metrics:true};});
    const scenario=fault={kind:'delayed-head',delayMs,original:null,sockets:new Set(),requests:0,firstAckAt:null,firstAckMs:null,progressAfterFirstAck:false};
    current=null;
    try{
      await Promise.all([page.goto(base+'/teacher'),observer.goto(base+'/pupil')]);
      await page.waitForFunction(()=>window.preview?.lanesReady);
      await observer.waitForFunction(()=>window.ready);
      const first=Date.now();await page.mouse.move(60,70);await page.mouse.down();
      for(let i=1;i<=16;i++){await page.mouse.move(60+i*6,70+i%4*10);await wait(50);}
      const end=Date.now()+5000;
      while(!scenario.progressAfterFirstAck&&scenario.sockets.size<2&&Date.now()<end)await wait(25);
      const p={page},r=await captureInkStep({members:[p],writer:p,first,gatePassed:false,driver:[],room:0,round:1});
      const terminal=r.observations[0].page.editorTrace.records.find(x=>x.kind==='transportTerminal'&&x.target==='PublishPreview'&&x.lane==='publisher');
      const observed={delayMs,firstAckMs:scenario.firstAckMs===null?null:Math.round(scenario.firstAckMs),
        sockets:scenario.sockets.size,requests:scenario.requests,progressAfterFirstAck:scenario.progressAfterFirstAck,
        terminal:terminal?{cause:terminal.cause,headAgeMs:terminal.headAgeMs,deadlineMs:terminal.deadlineMs}:null};
      console.log('PREVIEW_DELAYED_HEAD '+JSON.stringify(observed));
      assert.equal(observed.sockets,1,'a legitimate delayed ACK should not force a new publisher');
      assert.equal(observed.terminal,null);assert.ok(observed.progressAfterFirstAck);
      assert.ok(observed.firstAckMs>=delayMs-10&&observed.firstAckMs<(delayMs===1850?2500:5000));
      await observer.waitForFunction(()=>window.paths.length>=2,null,{timeout:Math.max(1,end-Date.now())});
      assert.ok(await page.evaluate(()=>window.preview.drawing),'actual peer changes before release');
      console.log('PASS_PREVIEW_DELAYED_HEAD '+JSON.stringify({...observed,peerUpdates:await observer.evaluate(()=>window.paths.length)}));
    }finally{await page.close();await observer.close();fault=null;}
  }
  for(const cause of ['head-deadline','hub-close']){
    const page=await context.newPage();await page.addInitScript(installPointerProbe);
    await page.addInitScript(()=>{window.__BOARD_TEST_CONFIG={metrics:true};});
    try{
      fault={kind:cause,original:null,count:0};
      await page.goto(base+'/teacher');await page.waitForFunction(()=>window.preview?.lanesReady);
      const first=Date.now();await page.mouse.move(60,70);await page.mouse.down();
      for(let i=1;i<=12;i++){await page.mouse.move(60+i*6,70+i%4*10);await wait(55);}
      await page.waitForFunction(()=>window.__TAS_LOAD_WIRE?.some(x=>x.kind==='transportTerminal'&&x.lane==='publisher'&&x.target==='PublishPreview'),null,{timeout:6000});
      const p={page};const result=await captureInkStep({members:[p],writer:p,first,gatePassed:false,driver:[],room:0,round:1});
      const rows=result.observations[0].page.editorTrace.records.filter(x=>x.kind==='transportTerminal'&&x.lane==='publisher'&&x.target==='PublishPreview');
      assert.equal(rows.length,1);const [row]=rows;
      assert.equal(row.cause,cause);assert.equal(row.pending,4);assert.equal(fault.count,4);
      assert.equal(row.deadlineMs,5000);assert.ok(row.invocation>=2);
      assert.ok(row.headAgeMs>=0);if(cause==='head-deadline')assert.ok(row.headAgeMs>=4998);
      assert.doesNotMatch(JSON.stringify(row),/PRIVATE_REASON/);
      console.log('PASS_PREVIEW_TERMINAL '+JSON.stringify(row));
    }finally{await page.close();fault=null;}
  }
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
