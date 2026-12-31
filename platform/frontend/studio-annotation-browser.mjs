import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));

test('real renderer overlay joins two roles through synthetic journal adapter, preserves exact scene and private ink',async()=>{
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import {useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {createStudioRealtime} from './src/cabinet/shared/studio/realtime-state';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
import {createStudioMaze,replayMazePreview} from './src/cabinet/shared/studio/maze-model';
const role=location.search.includes('teacher')?'teacher':'student',member=role==='teacher'?'aabbccdd-1111-2222-3333-444455556666':'aabbccdd-1111-2222-3333-444455557777';
const sealed=createStudioMaze('maze'),maze={id:sealed.id,type:sealed.type,version:1,config:sealed.config};
const doc={schemaVersion:1,title:'Overlay fixture',pages:[{id:'p0',blocks:[{id:'g',type:'graph',version:1,config:{label:'График',points:[{x:0,y:0},{x:1,y:1}]} }]},{id:'p1',blocks:[maze]}]};
const subscriptions=new Map(),heads={shared:0,personal:0};let active=true,pending=false,joins=0;
async function refresh(){if(!active||pending)return;pending=true;
 try{for(const [stream,fn] of subscriptions){const res=await fetch('/events?role='+role+'&stream='+stream+'&cursor='+heads[stream]);const frames=await res.json();for(const frame of frames){fn(frame);heads[stream]=frame.revision;}}}finally{pending=false;}}
const runtime=createStudioRealtime({document:doc,role,mode:'teacher-led',validateJoin:()=>true,transport:onStatus=>({
 memberId:member,connect:async()=>{joins++;return {};},leave:()=>{active=false;},subscribe:(stream,fn)=>{subscriptions.set(stream,fn);return()=>subscriptions.delete(stream);},
 flush:async()=>{onStatus({state:'ready'});await refresh();},send:async(stream,kind,target,value)=>{
  const response=await fetch('/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,stream,kind,target,value})});
  const result=await response.json();heads[stream]=Math.max(heads[stream],result.revision);return result;
 }
})});
const timer=setInterval(()=>void refresh(),100);window.addEventListener('pagehide',()=>{clearInterval(timer);runtime.dispose();});
window.getJoins=()=>joins;
function Fixture(){const snapshot=useSyncExternalStore(runtime.subscribe,runtime.getSnapshot),[personal,setPersonal]=useState(false),[hidden,setHidden]=useState(false);const stream=role==='student'&&personal?'personal':'shared';
 return <><p role="status">{snapshot.status}</p><button onClick={()=>setHidden(x=>!x)}>{hidden?'Вернуться к интерактиву':'К доске'}</button>{role==='student'&&<button onClick={()=>setPersonal(x=>!x)}>{personal?'Общий экран':'Свой экран'}</button>}
 <main hidden={hidden}><StudioRenderer document={doc} mode="student" pageId={snapshot.page} onPage={runtime.setPage} readOnlyNavigation={role==='student'}
 annotationRole={role} annotationMode="teacher-led" annotationScope={stream} annotationValues={stream==='shared'?snapshot.sharedAnnotations:snapshot.personalAnnotations}
 readOnlyAnnotation={role==='student'&&!personal} onAnnotation={(surface,strokes)=>runtime.setAnnotation(surface,strokes,stream)}
 checkMaze={role==='student'?async(_id,history)=>replayMazePreview(sealed,history,(input,key)=>Number(input)===key.correctAnswer):undefined}/>
 </main>{hidden&&<p>Доска остаётся отдельной</p>}</>;}
createRoot(document.getElementById('root')).render(<Fixture/>);void runtime.start();
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'}});
 const js=bundled.outputFiles[0].text,branches={shared:[],personal:[]},writes=[];
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://fixture');
  if(url.pathname==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(js);}
  if(url.pathname==='/events'){
   const stream=url.searchParams.get('stream');assert.ok(stream==='shared'||stream==='personal'&&url.searchParams.get('role')==='student');
   res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(branches[stream].slice(Number(url.searchParams.get('cursor')))));
  }
  if(url.pathname==='/submit'){
   let body='';for await(const chunk of req)body+=chunk;
   const op=JSON.parse(body),stream=op.stream;assert.ok(stream==='shared'||stream==='personal'&&op.role==='student');assert(op.role==='teacher'||stream==='personal');
   const actor=op.role==='teacher'?'aabbccdd-1111-2222-3333-444455556666':'aabbccdd-1111-2222-3333-444455557777';
   const event={revision:branches[stream].length+1,actor,kind:op.kind,target:op.target,value:op.value};branches[stream].push(event);writes.push(op);
   res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({revision:event.revision}));
  }
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-dialog:#eee;font:16px sans-serif}*{box-sizing:border-box}main[hidden]{display:none}</style><div id="root"></div><script src="/fixture.js"></script>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const base='http://127.0.0.1:'+server.address().port,t=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'}),s=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const errors=[];for(const p of [t,s])p.on('pageerror',e=>errors.push(String(e)));
  await t.goto(base+'/?teacher');await s.goto(base+'/?student');await t.getByText('ready',{exact:true}).waitFor();await s.getByText('ready',{exact:true}).waitFor();
  const bar=p=>p.getByRole('group',{name:'Рисование поверх урока'}),button=(p,label)=>bar(p).getByRole('button',{name:label,exact:true});
  const svg=(p,id)=>p.locator('[data-studio-annotation-surface="'+id+'"]'),own=(p,id)=>svg(p,id).locator('[data-studio-annotation-own]'),peer=(p,id)=>svg(p,id).locator('[data-studio-annotation-peer]');
  async function line(p,id){await button(p,'Карандаш').click();const field=svg(p,id);await field.scrollIntoViewIfNeeded();const box=await field.boundingBox();assert.ok(box&&box.width>20&&box.height>20);
   await p.mouse.move(box.x+box.width*.25,box.y+box.height*.25);await p.mouse.down();await p.mouse.move(box.x+box.width*.5,box.y+box.height*.5,{steps:5});await p.mouse.up();await own(p,id).first().waitFor();
   await p.getByText('ready',{exact:true}).waitFor();
  }
  await line(t,'p0.b0');await button(t,'Задания').click();await peer(s,'p0.b0').first().waitFor();
  const shared=await peer(s,'p0.b0').locator('polyline').last().getAttribute('points');assert.match(shared,/^250,150 /);
  const a=await s.locator('[data-studio-graph="g"]').boundingBox(),b=await svg(s,'p0.b0').boundingBox();
  assert.ok(Math.abs(a.x-b.x)<2&&Math.abs(a.y-b.y)<2&&Math.abs(a.width-b.width)<2&&Math.abs(a.height-b.height)<2,'same mechanic anchor after responsive scale');
  assert.equal(await button(s,'Карандаш').isEnabled(),false,'teacher-led common screen read-only');
  await s.getByRole('button',{name:'Свой экран',exact:true}).click();await line(s,'p0.b0');
  await button(s,'Очистить мои линии').click();await own(s,'p0.b0').first().waitFor({state:'detached'});
  assert.equal(await own(t,'p0.b0').count(),1);await button(s,'Отменить линию').click();await own(s,'p0.b0').first().waitFor();
  await button(s,'Задания').click();await s.getByRole('button',{name:'Общий экран',exact:true}).click();await peer(s,'p0.b0').first().waitFor();
  assert.equal(await own(s,'p0.b0').count(),0);
  await t.getByRole('button',{name:'Страница 2',exact:true}).click();await line(t,'p1.b0.s0');await button(t,'Задания').click();await peer(s,'p1.b0.s0').first().waitFor();
  await s.getByRole('button',{name:'Свой экран',exact:true}).click();await line(s,'p1.b0.s0');await button(s,'Задания').click();
  const mazeBlock=s.locator('[data-studio-block="maze"]');await mazeBlock.getByRole('textbox',{name:'Ваш ответ'}).fill('5');await mazeBlock.getByRole('button',{name:'Проверить и пройти'}).click();await mazeBlock.locator('[data-maze-node="c-1"]').waitFor();
  await line(s,'p1.b0.s1');assert.equal(await svg(s,'p1.b0.s0').count(),0);
  await button(s,'Задания').click();await mazeBlock.getByRole('button',{name:'Вернуться к заданию'}).click();await own(s,'p1.b0.s0').first().waitFor();assert.equal(await svg(s,'p1.b0.s1').count(),0);
  await s.getByRole('button',{name:'К доске'}).click();await s.getByRole('button',{name:'Вернуться к интерактиву'}).click();await own(s,'p1.b0.s0').first().waitFor();assert.equal(await s.evaluate(()=>window.getJoins()),1);
  assert(writes.filter(w=>w.role==='student').every(w=>w.stream==='personal'&&w.kind==='ink'));
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
