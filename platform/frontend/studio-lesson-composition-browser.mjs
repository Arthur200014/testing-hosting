import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(fileURLToPath(import.meta.url));
// Real LessonShell and mount controller; only the board surface, companion
// media owner and Studio contents here are deterministic local probes.
// The separate studio-live browser test exercises actual Studio transport.
const bundle=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
 import {useEffect,useRef,useState} from 'react';
 import {mountLessonPresentation} from './src/cabinet/lesson/presentation';
 import {useLessonActivation} from './src/cabinet/shared/studio/useLessonActivation';
 import {activationKey} from './src/cabinet/shared/studio/lesson-activation';
 import {createCompositionMount,isolatedLessonCompositionEnabled} from './src/cabinet/lesson/composition';
 const stats=window.stats={mediaMount:0,mediaDispose:0,mediaJoin:0,paneMount:0,paneDispose:0,closes:0},dialog=document.createElement('dialog'),frame=document.createElement('iframe');
 frame.src='/board';frame.title='Board probe';
 function Probe(){const [value,setValue]=useState(0);useEffect(()=>{stats.paneMount++;return()=>{stats.paneDispose++;}},[]);return <button onClick={()=>setValue(x=>x+1)} data-count={value}>Состояние интерактива</button>;}
 const following=location.search.includes('follow'),lessonId='11111111-2222-4333-8444-000000000001',valid=()=>true,pointerRead=signal=>fetch('/pointer',{signal}).then(r=>{if(!r.ok)throw Object.assign(Error('denied'),{status:r.status});return r.json();});
 function Follow({showView}){const last=useRef('');const activation=useLessonActivation({lessonId,valid,read:pointerRead,interval:100}),state=activation.state;useEffect(()=>{if(state&&state.revision&&last.current!==activationKey(state)){last.current=activationKey(state);showView(state.sessionId?'interactives':'board');}},[state,showView]);return activation.denied?<p role="alert">Доступ закрыт</p>:<Probe/>;}
 const mount=createCompositionMount((_id,_guard,showView)=>following?<Follow showView={showView}/>:<Probe/>,following);
 const input={dialog,frame,contextTitle:'Fixture lesson',contextKind:'Занятие',backLabel:'Назад к занятию',requestClose:()=>{stats.closes++;presentation.dispose();dialog.close();dialog.remove();return true;},mountCompanion:(slot,footer)=>{stats.mediaMount++;stats.mediaJoin++;const handle={muted:false};const audio=document.createElement('audio'),dock=document.createElement('button');dock.textContent='Микрофон';dock.setAttribute('aria-pressed','true');dock.onclick=()=>{handle.muted=!handle.muted;audio.muted=handle.muted;dock.setAttribute('aria-pressed',String(!handle.muted));};slot.hidden=false;footer.hidden=false;slot.append(audio);footer.append(dock);window.original={frame,audio,dock,handle};return()=>{stats.mediaDispose++;audio.remove();dock.remove();};},mountWorkspace:host=>{host.textContent='Материалы probe';return {select:()=>{},dispose:()=>{host.replaceChildren();}};},...(isolatedLessonCompositionEnabled()?{mountInteractiveWorkspace:(host,showView)=>mount(lessonId,host,()=>()=>{},showView)}:{})};
 if(location.search.includes('direct')){delete input.mountCompanion;delete input.mountWorkspace;input.initialView='interactives';}
 const presentation=mountLessonPresentation(input);
 document.body.append(dialog);dialog.showModal();presentation.activate();
 `},bundle:true,jsx:'automatic',format:'esm',outdir:'out',write:false,define:{'process.env.NODE_ENV':'"production"'}});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).contents,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).contents;
let pointer={lessonId:'11111111-2222-4333-8444-000000000001',revision:0,sessionId:null},reads=0,pointerStatus=200;
const server=createServer((req,res)=>{
 if(req.url==='/pointer'){reads++;res.statusCode=pointerStatus;res.setHeader('content-type','application/json');return res.end(JSON.stringify(pointer));}
 if(req.url==='/board'){res.setHeader('content-type','text/html');return res.end('<title>Board</title><textarea id="notes"></textarea>');}
 if(req.url==='/model.js'){res.setHeader('content-type','text/javascript');return res.end(js);}
 if(req.url==='/model.css'){res.setHeader('content-type','text/css');return res.end(css);}
 res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="utf-8">'+(req.url.includes('enabled')?'<meta name="tas-lesson-composition" content="1">':'')+(req.url.includes('required')?'<meta name="tas-studio-call-composition" content="1">':'')+'<link rel="stylesheet" href="/model.css"><script type="module" src="/model.js"></script>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
try{
 for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:700}]){
  const page=await browser.newPage({viewport,reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(origin+'/enabled');const dialog=page.locator('dialog[open]');await dialog.waitFor();
  const tabs=dialog.getByRole('group',{name:'Вид занятия'});const tab=name=>tabs.getByRole('button',{name,exact:true});
  await dialog.frameLocator('iframe').locator('#notes').fill('Непотерянная запись');
  const mic=dialog.getByRole('button',{name:'Микрофон'});await mic.click();assert.equal(await mic.getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>window.stats.paneMount),0,'Studio stays lazy on board');
  await tab('Интерактивы').click();const probe=dialog.getByRole('button',{name:'Состояние интерактива'});await probe.click();
  await tab('Материалы').click();await tab('Комната').click();await tab('Доска').click();
  assert.equal(await dialog.frameLocator('iframe').locator('#notes').inputValue(),'Непотерянная запись');
  await tab('Интерактивы').focus();await page.keyboard.press('Enter');assert.equal(await probe.getAttribute('data-count'),'1');
  for(let n=0;n<3;n++){await tab('Доска').click();await tab('Интерактивы').click();}
  assert.deepEqual(await page.evaluate(()=>({frame:document.querySelector('iframe')===window.original.frame,audio:document.querySelector('audio')===window.original.audio,dock:document.querySelector('footer button')===window.original.dock,muted:window.original.handle.muted&&window.original.audio.muted,stats:window.stats})),{frame:true,audio:true,dock:true,muted:true,stats:{mediaMount:1,mediaDispose:0,mediaJoin:1,paneMount:1,paneDispose:0,closes:0}});
  assert.equal(await probe.getAttribute('data-count'),'1');
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true,'no horizontal dialog overflow at '+viewport.width);
  await dialog.getByRole('button',{name:'Назад к занятию'}).click();await dialog.waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>window.stats),{mediaMount:1,mediaDispose:1,mediaJoin:1,paneMount:1,paneDispose:1,closes:1});
  assert.deepEqual(errors,[]);await page.close();
 }
 const direct=await browser.newPage();await direct.goto(origin+'/enabled?direct');const directDialog=direct.locator('dialog[open]');
 await directDialog.getByRole('button',{name:'Состояние интерактива'}).waitFor();
 assert.equal(await directDialog.getByRole('button',{name:'Комната',exact:true}).count(),0);
 await directDialog.getByRole('button',{name:'Состояние интерактива'}).click();await directDialog.getByRole('button',{name:'Доска',exact:true}).click();
 await directDialog.frameLocator('iframe').locator('#notes').fill('Без звонка');
 await directDialog.getByRole('button',{name:'Интерактивы',exact:true}).click();
 assert.equal(await directDialog.getByRole('button',{name:'Состояние интерактива'}).getAttribute('data-count'),'1');
 assert.equal(await direct.evaluate(()=>window.stats.mediaJoin),0,'no call provider needed');await direct.close();
 const follow=await browser.newPage();await follow.goto(origin+'/enabled?follow');const followDialog=follow.locator('dialog[open]');
 await followDialog.frameLocator('iframe').locator('#notes').fill('Сохранённая доска');await follow.waitForFunction(()=>window.stats.paneMount===1);
 assert.equal(await followDialog.getByRole('button',{name:'Доска',exact:true}).getAttribute('aria-pressed'),'true');
 const active='11111111-2222-4333-8444-000000000002',followProbe=followDialog.getByRole('button',{name:'Состояние интерактива'});
 pointer={...pointer,revision:1,sessionId:active};await followProbe.waitFor();await followProbe.click();
 pointer={...pointer,revision:2,sessionId:null};await followDialog.frameLocator('iframe').locator('#notes').waitFor();
 assert.equal(await followDialog.frameLocator('iframe').locator('#notes').inputValue(),'Сохранённая доска');
 const prior=reads;pointer={...pointer,revision:1,sessionId:active};
 const deadline=Date.now()+5000;while(reads<prior+2&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));assert.ok(reads>=prior+2,'bounded observer continued polling');
 assert.equal(await followDialog.getByRole('button',{name:'Доска',exact:true}).getAttribute('aria-pressed'),'true','stale pointer cannot navigate');
 pointer={...pointer,revision:3,sessionId:active};await followProbe.waitFor();assert.equal(await followProbe.getAttribute('data-count'),'1');
 assert.equal(await follow.evaluate(()=>window.stats.mediaJoin),1);assert.equal(await follow.evaluate(()=>window.stats.paneMount),1);
 pointerStatus=403;await followDialog.getByRole('alert').filter({hasText:'Доступ закрыт'}).waitFor();assert.equal(await followProbe.count(),0);assert.equal(await follow.evaluate(()=>window.stats.mediaJoin),1);await follow.close();
 for(const status of [401,403,404]){pointerStatus=status;const denied=await browser.newPage();await denied.goto(origin+'/enabled?follow&required');const shell=denied.locator('dialog[open]');await shell.getByRole('button',{name:'Интерактивы',exact:true}).click();await shell.getByText('Доступ закрыт',{exact:true}).waitFor();assert.equal(await shell.getByRole('button',{name:'Состояние интерактива'}).count(),0);await denied.close();}pointerStatus=200;
 const page=await browser.newPage();await page.goto(origin+'/disabled');await page.locator('dialog[open]').waitFor();
 assert.equal(await page.getByRole('button',{name:'Интерактивы',exact:true}).count(),0,'default off');await page.close();
 console.log('LESSON_COMPOSITION_BROWSER_PASS: mounted React shell, single fake media/board owner and lazy pane, retained state, keyboard, three viewports, default-off.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
