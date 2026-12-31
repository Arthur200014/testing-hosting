import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
// All URLs are browser-intercepted. DNS is disabled and no actual media provider is contacted.
const origin='https://arthur200014-testing-hosting-8c4e.twc1.net', lesson='532a23e2-68e9-4eb8-a0e3-44c19810f082',room='c96951cd-d1c3-448e-ba18-9ef08f92e173';
const bundle=await build({stdin:{resolveDir:dirname(fileURLToPath(import.meta.url)),loader:'tsx',contents:`
 import React,{useEffect,useState} from 'react';
 import {createLessonBoard} from '../lesson-board-ui.mjs';import {createLessonVideoMount} from '../lesson-video-call.mjs';
 import {mountLessonPresentation} from './src/cabinet/lesson/presentation';
 import {mountLessonMediaPresentation} from './src/cabinet/lesson/media';
 import {createCompositionMount,scheduledCallCompositionEnabled} from './src/cabinet/lesson/composition';
 const role=location.pathname.endsWith('/student.html')?'student':'teacher',lesson='${lesson}',room='${room}';
 const audit=window.audit={mounts:0,unmounts:0,connects:0,leaves:0,requests:[],activeLesson:null,gate:scheduledCallCompositionEnabled()};let current;
 const flags=['tas-video-production-access','tas-video-call-preview','tas-studio-call-composition'],gate=(origin,path,keys)=>scheduledCallCompositionEnabled({defaultView:{location:{origin,pathname:path}},head:{querySelector:selector=>keys.some(k=>selector.includes('name=\"'+k+'\"'))?{}:null}});
 audit.gateMatrix=[gate(location.origin,location.pathname,flags),...flags.map((_,i)=>gate(location.origin,location.pathname,flags.filter((_,j)=>i!==j))),gate('https://unrelated.invalid',location.pathname,flags),gate(location.origin,'/video-pilot/cabinet/'+role+'.html',flags),gate(location.origin,'/board-pilot/cabinet/not-a-role.html',flags)];
 class Room{constructor(){current=this;this.state='new';this.events={};this.localParticipant={setMicrophoneEnabled:async()=>{},setCameraEnabled:async()=>{},trackPublications:new Map()};}on(k,f){this.events[k]=f;}async connect(url,token){if(url!=='wss://fixture.invalid/'||token!=='aaa.bbb.ccc')throw Error('wrong fake grant');this.state='connected';audit.connects++;}async disconnect(){audit.leaves++;this.state='disconnected';this.events.dc?.();}}
 function Pane(){const [count,setCount]=useState(0);useEffect(()=>{audit.mounts++;return()=>{audit.unmounts++;}},[]);return <button onClick={()=>setCount(x=>x+1)}>Состояние интерактива {count}</button>;}
 const composition=audit.gate?createCompositionMount(id=>{audit.activeLesson=id;return <Pane/>},role==='student'):null;
 const board=createLessonBoard(location.origin,()=> 'synthetic',role,()=>null,null,mountLessonPresentation,composition);audit.board=board.callEnabled;
 const video=createLessonVideoMount({role,getToken:()=> 'synthetic',openBoard:board.callEnabled?board.openCallBoard:undefined,mountPresentation:mountLessonMediaPresentation,sdkLoader:async()=>({Room,RoomEvent:{TrackSubscribed:'sub',TrackUnsubscribed:'unsub',Disconnected:'dc',Reconnecting:'reconnecting',Reconnected:'reconnected'}}),fetcher:async(url,opts)=>{
 const p=new URL(url);audit.requests.push({path:p.pathname,method:opts.method,auth:opts.headers.Authorization});if(!p.pathname.startsWith('/api/v1/'+role+'/lessons/'+lesson+'/video-call')||opts.headers.Authorization!=='Bearer synthetic')throw Error('wrong scope');
 if(opts.method==='POST'&&document.querySelector('meta[name=fixture-deny-media]'))return new Response('{}',{status:403});
 const value=opts.method==='GET'?{available:true,canStart:false,state:'active',canEnd:false,canJoin:true,session:{id:room,generation:1}}:{url:'wss://fixture.invalid/',token:'aaa.bbb.ccc',expiresAt:new Date(Date.now()+20000).toISOString()};return Response.json(value);
 }});
 video.sync(document.querySelector('#slot'),lesson,1);window.reconnect=event=>current.events[event]();window.closeCall=()=>{board.closeCallWorkspace();video.clear();};
 `},bundle:true,format:'esm',jsx:'automatic',write:false,logLevel:'silent',loader:{'.css':'empty'}});
const js=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
try{for(const role of ['teacher','student'])for(const variant of ['off','on','denied']){const enabled=variant!=='off',denied=variant==='denied';
 const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.stack||String(e)));
 await page.route('**/*',async r=>{const url=new URL(r.request().url());if(url.origin!==origin)return r.abort();
  if(url.pathname==='/board-pilot/board/')return r.fulfill({contentType:'text/html',body:'<!doctype html><textarea>Доска</textarea><script>window.__TAS_BOARD_HAS_PENDING=()=>false;window.addEventListener("message",e=>{if(e.origin===location.origin&&e.data?.type==="tas:open-lesson-board")document.body.dataset.lesson=e.data.session.lessonId})</script>'});
  if(url.pathname==='/board-pilot/cabinet/'+role+'.html')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="tas-video-call-preview" content="1"><meta name="tas-video-production-access" content="1"><meta name="tas-board-hosted" content="'+origin+'"><meta name="tas-board-transport" content="signalr">'+(enabled?'<meta name="tas-studio-call-composition" content="1">':'')+(denied?'<meta name="fixture-deny-media" content="1">':'')+'<div id="slot" hidden></div><script type="module">'+js+'</script>'});
  return r.abort();});
 await page.goto(origin+'/board-pilot/cabinet/'+role+'.html');await page.waitForFunction(()=>window.audit);assert.equal(await page.evaluate(()=>window.audit.gate),enabled);assert.equal(await page.evaluate(()=>window.audit.board),enabled);assert.deepEqual(await page.evaluate(()=>window.audit.gateMatrix),[true,false,false,false,false,false,false]);
 if(denied){await page.getByRole('button',{name:'Подключиться',exact:true}).click();await page.waitForFunction(()=>window.audit.requests.some(x=>x.method==='POST'));await page.waitForFunction(()=>!document.querySelector('.tas-lesson-video')||document.querySelector('.tas-lesson-video').hidden);assert.equal(await page.evaluate(()=>window.audit.connects),0);assert.equal(await page.evaluate(()=>window.audit.mounts),0);assert.equal(await page.getByRole('dialog',{name:'Пространство занятия'}).count(),0);}
 else if(enabled){await page.getByRole('button',{name:'Подключиться',exact:true}).click();await page.getByRole('button',{name:'Открыть доску',exact:true}).click();const modal=page.getByRole('dialog',{name:'Пространство занятия'});await modal.waitFor();await modal.frameLocator('iframe').locator('body[data-lesson="'+lesson+'"]').waitFor();await modal.frameLocator('iframe').locator('textarea').fill('доска сохранена');
 await modal.getByRole('button',{name:'Интерактивы',exact:true}).click();await modal.getByRole('button',{name:'Состояние интерактива 0'}).click();await modal.getByRole('button',{name:'Доска',exact:true}).click();assert.equal(await modal.frameLocator('iframe').locator('textarea').inputValue(),'доска сохранена');await modal.getByRole('button',{name:'Интерактивы',exact:true}).click();await modal.getByRole('button',{name:'Состояние интерактива 1'}).waitFor();
 await page.evaluate(()=>window.reconnect('reconnecting'));await page.getByText('Восстанавливаем связь. Урок остаётся открыт.').waitFor();await page.evaluate(()=>window.reconnect('reconnected'));await modal.getByRole('button',{name:'Состояние интерактива 1'}).waitFor();let a=await page.evaluate(()=>window.audit);assert.equal(a.connects,1);assert.equal(a.leaves,0);assert.equal(a.mounts,1);assert.equal(a.activeLesson,lesson);assert.equal(a.requests.filter(x=>x.method==='POST').length,1);assert.equal(a.requests.filter(x=>x.method==='POST')[0].path,'/api/v1/'+role+'/lessons/'+lesson+'/video-call/join');await page.evaluate(()=>window.closeCall());
 }else assert.equal(await page.getByRole('button',{name:'Открыть доску',exact:true}).count(),0);
 assert.deepEqual(errors,[]);await context.close();
 }
 console.log('SCHEDULED_CALL_COMPOSITION_PASS both roles, marker default-off, denied media grant fail-closed, exact authenticated lesson grant, one media owner/connect across board and Studio pane, retained board/pane state and synthetic reconnect. No real media transmission.');
}finally{await browser.close();}
