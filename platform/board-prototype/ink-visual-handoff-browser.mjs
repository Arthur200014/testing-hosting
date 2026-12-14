// Opt-in: TAS_INK_VISUAL_ONLY=1 TAS_BOARD_TEST_ONLY=1 TAS_SIGNALR_RT02_TEST_ONLY=1 \
// TAS_SIGNALR_HOSTED_TEST_ONLY=1 bash platform/scripts/calendar-real-browser.sh
// Two real Chromium processes, hosted Excalidraw and SignalR. No remote endpoint or load profile.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter} from './postgres.mjs';
import {registerPupil} from '../test-fixtures/student-password.mjs';

const origin='http://127.0.0.1:18081';
const base=origin+'/board-pilot';
const output=process.env.TAS_SCREENSHOT_DIR||'test-results/ink-handoff';
const strokes=[
  {label:'thin-pencil',pointer:'mouse',width:1,opacity:100,color:'#dc2626',y:172},
  {label:'wide-pencil',pointer:'mouse',width:4,opacity:100,color:'#2563eb',y:312},
  {label:'thin-pen',pointer:'pen',width:1,opacity:100,color:'#2563eb',y:452},
  {label:'wide-pen',pointer:'pen',width:4,opacity:100,color:'#dc2626',y:592},
  {label:'long-pen',pointer:'pen',width:4,opacity:100,color:'#2563eb',y:720,steps:650}
];
const x0=240, distance=552, normalSteps=184;

async function freshBoard(){
  for(const key of ['TAS_INK_VISUAL_ONLY','TAS_BOARD_TEST_ONLY','TAS_SIGNALR_RT02_TEST_ONLY','TAS_SIGNALR_HOSTED_TEST_ONLY'])
    assert.equal(process.env[key],'1','Only the disposable hosted test fixture is supported');
  const db=process.env.BOARD_TEST_DATABASE_URL;
  assert.ok(/^postgres:\/\/platform_tests:[0-9a-f]{48}@127\.0\.0\.1:15439\/platform_tests$/.test(db));
  const html=await fetch(base+'/cabinet/student.html',{redirect:'error'}).then(r=>r.text());
  assert.ok(html.includes('name="tas-board-transport" content="signalr-test"'));
  const pg=createRequire(import.meta.url)('pg');
  const client=new pg.Client({connectionString:db});
  await client.connect();
  try{
    assert.equal((await client.query("SELECT 1 FROM pg_namespace WHERE nspname IN ('tas_board_pilot','tas_board_rt02_test')")).rowCount,0);
    const journal=await openSignalRCompatibilityFixture(db);await journal.close();
    await switchSignalRFixtureWriter(db,'socketio','paused');
    await switchSignalRFixtureWriter(db,'paused','signalr');
    await client.query('ALTER SCHEMA tas_board_rt02_test RENAME TO tas_board_pilot');
  }finally{await client.end();}
}

async function openBoard(role,token,item,browsers,errors){
  const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined});
  browsers.push(browser);
  const p=await browser.newPage({locale:'ru-RU',viewport:{width:1280,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
  await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  p.on('pageerror',e=>errors.push(e.name));
  const permits=[],sockets=[];
  // Only timestamps and HTTP status; don't store any permit, URL or WS payload.
  p.on('response',r=>{
    if(new URL(r.url()).pathname.endsWith('/permit'))permits.push({at:Date.now(),status:r.status()});
  });
  p.on('websocket',ws=>{
    if(new URL(ws.url()).pathname==='/board-pilot/hubs/board')sockets.push(Date.now());
  });
  await p.goto(base+'/cabinet/'+role+'.html');
  await p.evaluate(async({origin,role,token,id})=>{
    const {createLessonBoard}=await import('/board-pilot/cabinet/lesson-board-ui.mjs');
    const controller=createLessonBoard(origin,()=>token,role,()=>({title:'Контур',roster:[]}));
    controller.openClass(id,'individual','Назад к классу');
  },{origin,role,token,id:item.id});
  const board=p.frameLocator('dialog iframe');
  await board.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached',timeout:30000});
  const f=p.frame({url:base+'/board/'});
  assert.ok(f);
  return {p,f,permits,sockets};
}

// Sample *after* animation frame callbacks. A blank includes both canvas ink and
// the SVG, not just absence of one network message or a detached preview node.
function recordFrames({s,x0,distance,y,prior}){
  const api=window.__BOARD_EDITOR;
  const overlay=document.querySelector('[data-testid=board-preview-overlay]');
  const cx=x0-20,cy=y-54,w=distance+40,h=108;
  const out=document.createElement('canvas');out.width=w;out.height=h;
  const c=out.getContext('2d',{willReadFrequently:true});
  const frames=[],shots={},times={},queue=new MessageChannel(),nodes=new WeakMap();
  let nodeIndex=0;
  const color=s.color.match(/[a-f0-9]{2}/gi).map(x=>parseInt(x,16));
  const high=color.indexOf(Math.max(...color)),low=color.indexOf(Math.min(...color));
  const contrast=(color[high]-color[low])*s.opacity/100;
  const stamp=()=>performance.timeOrigin+performance.now();
  function down(){times.down=stamp();}
  function up(){times.up=stamp();}
  window.addEventListener('pointerdown',down,true);
  window.addEventListener('pointerup',up,true);
  let live=true,pending=0;
  function sample(t){
    const paths=[...overlay.querySelectorAll('path')].filter(el=>el.getAttribute('d')&&getComputedStyle(el).visibility!=='hidden');
    const app=api.getAppState(),elements=api.getSceneElements();
    const item=elements[prior];
    const durable=item&&item.id!==app.newElement?.id;
    const canvases=[...document.querySelectorAll('.excalidraw canvas')];
    c.setTransform(1,0,0,1,0,0);
    c.fillStyle='#fff';c.fillRect(0,0,w,h);
    for(const canvas of canvases){
      const r=canvas.getBoundingClientRect();
      if(r.width<distance||r.height<h||!canvas.width||!canvas.height)continue;
      c.drawImage(canvas,r.left-cx,r.top-cy,r.width,r.height);
    }
    const styles=[];
    for(const path of paths){
      const m=path.getScreenCTM(),d=path.getAttribute('d'),style=getComputedStyle(path);
      if(!m)continue;
      c.save();
      c.setTransform(m.a,m.b,m.c,m.d,m.e-cx,m.f-cy);
      const shape=new Path2D(d);
      if(style.fill!=='none'){
        c.globalAlpha=Number(style.fillOpacity)*Number(style.opacity);
        c.fillStyle=style.fill;c.fill(shape,style.fillRule);
      }
      if(style.stroke!=='none'&&parseFloat(style.strokeWidth)>0){
        c.globalAlpha=Number(style.strokeOpacity)*Number(style.opacity);
        c.lineCap=style.strokeLinecap;c.lineJoin=style.strokeLinejoin;
        c.strokeStyle=style.stroke;c.lineWidth=parseFloat(style.strokeWidth);
        c.stroke(shape);
      }
      c.restore();
      if(!nodes.has(path))nodes.set(path,++nodeIndex);
      styles.push([style.fill,style.stroke,style.strokeWidth,style.opacity,d.length,nodes.get(path)]);
    }
    const data=c.getImageData(0,0,w,h).data;
    let ink=0,end=-1,left=Infinity,prefix=0,peak=0,colour,points=0;
    const anchor=[];
    for(let i=0;i<w;i++){
      let weight=0,height=0;
      for(let j=0;j<h;j++){
        const k=4*(i+j*w);
        const a=(data[k+high]-data[k+low])/contrast;
        if(a<.10)continue;
        if(a>peak){peak=a;colour=Array.from(data.subarray(k,k+3));}
        weight+=a;height+=j*a;
      }
      if(weight>.18){end=i-20;left=Math.min(left,i-20);ink+=weight;}
      // A fixed 130-column strip inside the existing line. Compare this only
      // after the moving tip is at least 45 px beyond it (normal smoothing).
      if(i>=40&&i<170){
        anchor.push(Math.round(weight*10),weight>.3?Math.round(height/weight*10):-1);
        prefix+=weight;
        if(weight>.3)points++;
      }
    }
    const stage=paths.length?'preview':durable?'durable':item?'drawing':'none';
    const entry={t:stamp(),frameTime:t,stage,ink:Math.round(ink),left,end,prefix:Math.round(prefix)/130,peak,colour,
      anchor:points>0?anchor:[],pts:item?.points?.length||0,styles:styles.length?styles:undefined};
    frames.push(entry);
    if(!shots.first&&end>=0)shots.first=out.toDataURL();
    if(!shots.mid&&end>225)shots.mid=out.toDataURL();
    if(!shots.held&&end>distance-15)shots.held=out.toDataURL();
    if(!shots.blank&&shots.mid&&end<0)shots.blank=out.toDataURL();
    if(!shots.durable&&durable&&end>0)shots.durable=out.toDataURL();
  }
  queue.port1.onmessage=({data})=>{if(live)sample(data);};
  function next(t){if(live){pending=requestAnimationFrame(next);queue.port2.postMessage(performance.timeOrigin+t);}}
  pending=requestAnimationFrame(next);
  window.__inkFrames=()=>{
    live=false;cancelAnimationFrame(pending);queue.port1.close();queue.port2.close();
    window.removeEventListener('pointerdown',down,true);
    window.removeEventListener('pointerup',up,true);
    sample(stamp());
    shots.final=out.toDataURL();
    const e=api.getSceneElements()[prior];
    return {frames,times,shots,element:e?{id:e.id,points:e.points,pressures:e.pressures,
      width:e.strokeWidth,color:e.strokeColor,opacity:e.opacity,simulatePressure:e.simulatePressure}:null};
  };
}

function summarize(sent,seen,s,pair){
  const round=n=>Math.round(n*10)/10;
  const previews=seen.frames.filter(f=>f.stage==='preview'&&f.end>=0);
  const first=previews[0],last=previews.at(-1),final=seen.frames.at(-1);
  const settled=seen.frames.find(f=>f.stage==='durable'&&f.end>500);
  const after=seen.frames.filter(f=>f.t>=(first?.t||0)&&f.t<=(settled?.t||Infinity));
  const blank=after.filter(f=>f.end<0);
  const compare=(a,b)=>{
    let n=0,dist=0,size=0,max=0;
    for(let i=0;i<Math.min(a.anchor.length,b.anchor.length);i+=2){
      if(a.anchor[i+1]<0||b.anchor[i+1]<0)continue;
      const delta=Math.abs(a.anchor[i+1]-b.anchor[i+1])/10;
      ++n;dist+=delta;size+=Math.abs(a.anchor[i]-b.anchor[i])/10;max=Math.max(max,delta);
    }
    return {columns:n,center:round(dist/n),max:round(max),size:round(size/n)};
  };
  const phases=previews.filter(f=>f.end>=195);
  const early=phases[0];
  const held=sent.frames.filter(f=>f.t<sent.times.up&&f.end>=195).at(-1);
  assert.ok(held,'The local brush must be visible while held');
  const drift=seen.frames.filter(f=>f.end>=195).map(f=>compare(f,held));
  const expected=s.color.match(/[a-f0-9]{2}/gi).map(x=>parseInt(x,16));
  const during=t=>t>=sent.times.down&&t<sent.times.up;
  const transitions=pair.map(({permits,sockets})=>({
    renewals:permits.filter(p=>p.status===200&&during(p.at)).map(p=>round(p.at-sent.times.down)),
    atPoint:permits.filter(p=>p.status===200&&during(p.at)).map(p=>sent.frames.findLast(f=>f.t<p.at)?.pts),
    opens:sockets.filter(during).length
  }));
  const moving=previews.filter(f=>during(f.t));
  const endTrace=after.map(f=>f.end);
  // A receding tip and a partial line are defects even when ink is never entirely absent.
  const backwards=Math.max(0,...endTrace.slice(1).map((x,i)=>endTrace[i]-x));
  return {label:s.label,width:s.width,overlaps:previews.filter(f=>f.styles.length>1).length,frames:seen.frames.length,previewFrames:previews.length,
    points:sent.element.points.length,transitions,backwards,
    updates:new Set(moving.map(f=>f.end)).size,firstEnd:first?.end,firstMs:round(first?.t-sent.times.down),
    heldMs:round(sent.times.up-sent.times.down),lastToDurableMs:round(settled?.t-last?.t),
    blank:blank.length,blankAt:blank.map(f=>round(f.t-sent.times.up)),
    previewColor:last?.colour,finalColor:final.colour,
    wrongColor:seen.frames.filter(f=>f.end>=30&&f.colour.some((c,i)=>Math.abs(c-expected[i])>2)).length,
    minColumns:Math.min(...drift.map(row=>row.columns)),
    maxCenterDrift:Math.max(...drift.map(row=>row.max)),
    maxWidthDrift:Math.max(...drift.map(row=>row.size)),
    durable:Boolean(settled)&&final.stage==='durable'&&final.end>500,
    earlyToLate:early&&compare(early,last),lateToFinal:last&&compare(last,final),
    prefixWidth:[early,last,final].map(f=>round(f?.prefix)),finalDiff:compare(sent.frames.at(-1),final)};
}
function assertStroke(r){
  const check=(test,why)=>assert.ok(test,r.label+': '+why);
  check(r.points>=normalSteps,'incomplete gesture');
  check(r.updates>=3&&r.firstEnd<distance/4&&r.firstMs<r.heldMs,'first visible ink buffered');
  check(!r.blank,'empty frame between first visible ink and saved stroke');
  // Ignore normal pressure changes at the very tip (one brush diameter).
  check(r.backwards<=Math.ceil(r.width*4.25),'line shrank beyond the brush tip');
  check(!r.overlaps,'two live paths overlap for a single physical stroke');
  check(!r.wrongColor,'visible colour changed');
  check(r.minColumns===130&&r.maxCenterDrift<=1&&r.maxWidthDrift<=.5,'older portion changed shape or weight');
  check(r.durable&&r.finalDiff.columns===130&&r.finalDiff.max<=.1&&r.finalDiff.size<=.1,'different final image');
}

export async function runInkVisual({api,accounts,call}){
  assert.equal(api,origin);await freshBoard();await mkdir(output,{recursive:true});
  const north=accounts.north;
  const {session}=await registerPupil(call,north.token,north.item.id);
  const browsers=[],errors=[],results=[];
  try{
    const writer=await openBoard('teacher',north.token,north.item,browsers,errors);
    const reader=await openBoard('student',session.accessToken,north.item,browsers,errors);
    await writer.p.bringToFront();
    await writer.f.getByRole('button',{name:'Синее перо',exact:true}).click();
    await writer.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
    await writer.f.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const bounds=await writer.p.locator('dialog iframe').boundingBox();
    const dispatch=await writer.p.context().newCDPSession(writer.p);
    console.log('TWO CHROMIUM READY',browsers[0].version());
    const pair=[writer,reader];
    for(const [prior,s] of strokes.entries()){
      const steps=s.steps||normalSteps;
      // Hosted test permits last 12 s. Target the ordinary renewal around t=8 s,
      // without changing coordinator clocks, faking credentials or stalling the network.
      if(s.steps){
        // Begin just after the author's normal rotation. Its next ordinary
        // renewal should then fall well beyond the first native ink window.
        await writer.p.waitForResponse(r=>r.url().endsWith('/permit')&&r.status()===200,{timeout:13000});
        await writer.p.waitForTimeout(90);
      }else if(s.width===4){
        const wait=reader.permits.at(-1).at+6100-Date.now();
        if(wait>0)await writer.p.waitForTimeout(wait);
      }
      await writer.f.evaluate(s=>{
        const api=window.__BOARD_EDITOR;
        api.setActiveTool({type:'freedraw',locked:true});
        api.updateScene({appState:{currentItemStrokeColor:s.color,currentItemStrokeWidth:s.width,currentItemOpacity:s.opacity}});
      },s);
      await writer.f.waitForFunction(s=>{
        const a=window.__BOARD_EDITOR.getAppState();
        return a.activeTool.type==='freedraw'&&a.currentItemStrokeColor===s.color&&a.currentItemStrokeWidth===s.width;
      },s);
      await Promise.all(pair.map(({f})=>f.evaluate(recordFrames,{s,x0,distance,y:s.y,prior})));
      async function event(type,i,held=true){
        const x=bounds.x+x0+distance*i/steps,y=bounds.y+s.y+Math.round(21*Math.sin(i/9)+13*Math.sin(i/3.15));
        await dispatch.send('Input.dispatchMouseEvent',{type,pointerType:s.pointer,x,y,
          buttons:held?1:0,button:type==='mouseMoved'?'none':'left',
          clickCount:type==='mouseMoved'?0:1,force:held?(s.pointer==='pen'?.47+.30*Math.sin(i/11):.5):0});
      }
      await event('mouseMoved',0,false);await event('mousePressed',0);
      for(let i=1;i<=steps;i++)await event('mouseMoved',i);
      await writer.p.waitForTimeout(200);
      await event('mouseReleased',steps,false);
      await Promise.all(pair.map(({f})=>f.waitForFunction(n=>window.__BOARD_EDITOR.getSceneElements().length===n&&
        document.querySelector('#status').textContent==='Сохранено',prior+1,{timeout:10000})));
      await writer.p.waitForTimeout(140);
      const [sent,seen]=await Promise.all(pair.map(({f})=>f.evaluate(()=>window.__inkFrames())));
      const stats=summarize(sent,seen,s,pair);
      results.push(stats);
      console.log(JSON.stringify(stats));
      assert.deepEqual(seen.element,sent.element,'Final stroke and pressure data must match');
      assert.equal(sent.element.width,s.width);
      assert.equal(sent.element.color,s.color);
      assert.equal(sent.element.opacity,s.opacity);
      assert.equal(sent.element.simulatePressure,s.pointer==='mouse');
      if(s.pointer==='pen')assert.ok(new Set(sent.element.pressures).size>30);
      await writeFile(output+'/'+s.label+'.json',JSON.stringify({stats,sent,seen}));
    }
    await writeFile(output+'/summary.json',JSON.stringify(results,null,2));
    await verifyRevocation({writer,reader,north,call,dispatch,bounds});
    assert.ok(results.at(-1).transitions[0].atPoint.some(n=>n>384),'No late renewal in long pen stroke');
    for(const r of results)assertStroke(r);
    assert.ok(results.some(r=>r.transitions.every(x=>!x.renewals.length)),'Missing gesture without renewal');
    for(let i=0;i<2;i++)assert.ok(results.some(r=>r.transitions[i].renewals.length&&r.transitions[i].opens),
      'No natural permit renewal and new SignalR socket while drawing on browser '+i);
    assert.deepEqual(errors,[]);
  }finally{await Promise.all(browsers.map(b=>b.close()));}
}

// A teacher withdrawing access must remove live ink; a saved scene is not a ghost.
async function verifyRevocation({writer,reader,north,call,dispatch,bounds}){
  const cfg={s:strokes.at(-1),x0:873,distance:208,y:400,prior:strokes.length};
  const move=(type,i,held=true)=>dispatch.send('Input.dispatchMouseEvent',{
    type,pointerType:'pen',x:bounds.x+cfg.x0+i,y:bounds.y+cfg.y+Math.round(9*Math.sin(i/6)),
    buttons:held?1:0,button:type==='mouseMoved'?'none':'left',
    clickCount:type==='mouseMoved'?0:1,force:held?.46:0
  });
  const wait=reader.permits.at(-1).at+5600-Date.now();
  if(wait>0)await writer.p.waitForTimeout(wait);
  await reader.f.evaluate(recordFrames,cfg);
  await move('mouseMoved',0,false);await move('mousePressed',0);
  for(let i=1;i<=27;i++)await move('mouseMoved',i);
  const path=reader.f.locator('[data-testid=board-preview-overlay] path');
  await path.first().waitFor({state:'attached',timeout:2000});
  const revokedAt=Date.now();
  await call('teacher/students/'+north.students[0].membershipId+'/archive',north.token,{},200);
  for(let i=28;i<=208;i++)await move('mouseMoved',i);
  await move('mouseReleased',208,false);
  await path.first().waitFor({state:'detached',timeout:6000});
  await writer.p.waitForTimeout(1400);
  const result=await reader.f.evaluate(()=>window.__inkFrames());
  const hidden=result.frames.filter(f=>f.t>=revokedAt&&f.end<0);
  const report={status:await reader.f.locator('#status').textContent(),
    denied:reader.permits.filter(p=>p.at>=revokedAt&&[401,403,404].includes(p.status)).length,
    visibleBefore:result.frames.some(f=>f.t<revokedAt&&f.end>0),noNewStroke:!result.element,
    hiddenAfter:result.frames.slice(-60).every(f=>f.end<0),hiddenFrames:hidden.length};
  console.log('REVOKE',JSON.stringify(report));
  await writeFile(output+'/revocation.json',JSON.stringify(report));
  assert.ok(report.denied||/ACCESS_DENIED|отозван|изменились|запрещ/i.test(report.status),'No access denial observed');
  assert.ok(report.visibleBefore&&report.noNewStroke&&report.hiddenAfter&&report.hiddenFrames>=60,'Ghost ink after archive');
}
