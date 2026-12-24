import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));

test('Studio SDK real renderer: remote scene, teacher-led permission, private branch and no network echo',async()=>{
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {createParameterLesson} from './src/cabinet/shared/studio/document';
import {createStudioRealtime} from './src/cabinet/shared/studio/realtime-state';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
const role=new URL(location.href).searchParams.get('role')==='teacher'?'teacher':'student';
const doc=createParameterLesson('page-1',['theory-a','graph-a','question-a']);
delete doc.pages[0].blocks[2].rubric;
doc.pages.push({id:'page-2',blocks:[{id:'p2-theory',type:'theory',version:1,config:{text:'Следующая страница'}}]});
const streams=new Map(),sent=[],heads={shared:0,personal:0};
const sdk=createStudioRealtime({
 document:doc,role,mode:'teacher-led',coalesceMs:5,validateJoin:joined=>joined.version===1,
 transport:onStatus=>({
  connect:async()=>({version:1}),flush:async()=>{onStatus({state:'ready'});},
  subscribe:(stream,fn)=>{streams.set(stream,fn);return ()=>streams.delete(stream);},
  send:async(stream,kind,target,value)=>{sent.push({stream,kind,target,value});return {revision:++heads[stream]};},
  leave:()=>{},
 })
});
window.bridge={
 sent,
 incoming(stream,kind,target,value,revision){
    streams.get(stream)({kind,target,value,revision});
    heads[stream]=Math.max(heads[stream],revision);
 },
};
function Sandbox(){
 const [personal,setPersonal]=useState(false),[answer,setAnswer]=useState('');
 const snapshot=useSyncExternalStore(sdk.subscribe,sdk.getSnapshot);
 return <><div role="status">{snapshot.status}</div>
 {role==='student'&&<button type="button" onClick={()=>setPersonal(x=>!x)}>{personal?'Общий график':'Свой график'}</button>}
 <StudioRenderer document={doc} mode="student" pageId={snapshot.page} onPage={sdk.setPage}
  readOnlyNavigation={role==='student'} readOnlyParameters={role==='student'&&!personal} readOnlyAnswers={role==='teacher'}
  parameterValues={personal?snapshot.personalParameters:snapshot.sharedParameters}
  onParameter={(id,a)=>sdk.setParameter(id,a,personal?'personal':'shared')}
  answerValues={{'question-a':answer}} onAnswerChange={(_,raw)=>setAnswer(raw)}/></>;
}
createRoot(document.getElementById('root')).render(<Sandbox/>);
void sdk.start();
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',loader:{'.css':'empty'}});
 const js=bundled.outputFiles[0].text;
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-dialog:#eee}*{box-sizing:border-box}</style><div id="root"></div><script src="/fixture.js"></script>';
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
  else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const base='http://127.0.0.1:'+server.address().port;
  const learner=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await learner.goto(base);
  await learner.getByText('ready',{exact:true}).waitFor();
  const level=learner.locator('[data-studio-level]');
  const slider=learner.getByRole('slider',{name:'Параметр a'});
  assert.equal(await slider.isEnabled(),false);
  assert.equal(await learner.getByRole('button',{name:'Страница 2'}).isEnabled(),false);
  assert.equal(await level.getAttribute('data-studio-level'),'2');
  const before=await level.getAttribute('y1');
  await learner.evaluate(()=>window.bridge.incoming('shared','object','studio:parameter:graph-a',{value:4},1));
  assert.equal(await level.getAttribute('data-studio-level'),'4');
  assert.notEqual(await level.getAttribute('y1'),before);
  // A controlled own change stays private, then remount/remote navigation retains saved value.
  await learner.getByRole('button',{name:'Свой график'}).click();
  assert.equal(await slider.isEnabled(),true);
  assert.equal(await level.getAttribute('data-studio-level'),'2');
  await slider.press('ArrowRight');
  await learner.waitForFunction(()=>window.bridge.sent.length===1);
  assert.deepEqual(await learner.evaluate(()=>window.bridge.sent),[{stream:'personal',kind:'object',target:'studio:parameter:graph-a',value:{value:2.25}}]);
  await learner.getByRole('textbox',{name:/Сколько решений/}).fill('1');
  assert.equal(await learner.getByRole('button',{name:'Проверить ответ'}).count(),0);
  await learner.evaluate(()=>window.bridge.incoming('shared','page','studio:navigation','page-2',2));
  await learner.getByText('Следующая страница').waitFor();
  assert.equal(await learner.getByRole('button',{name:'Страница 2'}).getAttribute('aria-current'),'page');
  await learner.evaluate(()=>window.bridge.incoming('shared','page','studio:navigation','page-1',3));
  assert.equal(await level.getAttribute('data-studio-level'),'2.25');
  assert.equal(await learner.getByRole('textbox',{name:/Сколько решений/}).inputValue(),'1');
  await learner.getByRole('button',{name:'Общий график'}).click();
  assert.equal(await slider.isEnabled(),false);
  assert.equal(await level.getAttribute('data-studio-level'),'4');
  assert.equal((await learner.evaluate(()=>window.bridge.sent)).length,1,'inbound replays or UI toggles echoed to transport');
  assert.equal(await learner.evaluate(()=>document.documentElement.scrollWidth),390);

  const teacher=await browser.newPage({viewport:{width:1280,height:800}});
  await teacher.goto(base+'/?role=teacher');
  await teacher.getByText('ready',{exact:true}).waitFor();
  assert.equal(await teacher.getByRole('textbox',{name:/Сколько решений/}).getAttribute('readonly'),'');
  await teacher.getByRole('button',{name:'Страница 2'}).click();
  await teacher.getByText('Следующая страница').waitFor();
  await teacher.waitForFunction(()=>window.bridge.sent.length===1);
  assert.deepEqual(await teacher.evaluate(()=>window.bridge.sent),[{stream:'shared',kind:'page',target:'studio:navigation',value:'page-2'}]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
