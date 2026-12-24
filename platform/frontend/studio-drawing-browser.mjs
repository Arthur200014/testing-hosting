import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
test('bounded standalone controls retain page-local drawing, parameter and preview answers without storage or network',async()=>{
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {studioInkPoint,appendStudioInkPoint,validStudioInkStroke} from './src/cabinet/shared/studio/drawing';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
import {createStudioBlock} from './src/cabinet/shared/studio/document';
window.ink={studioInkPoint,appendStudioInkPoint,validStudioInkStroke};
const drawing=(id,label)=>({...createStudioBlock('drawing',id),config:{label,prompt:'Постройте треугольник',grid:true}});
const student=location.search==='?student';
const blocks=(n)=>[drawing('ink-'+n,'Чертёж '+n),createStudioBlock('graph','graph-'+n),...(student?[]:[createStudioBlock('numeric-question','q-'+n)])];
const first={schemaVersion:1,title:'Первый урок',pages:[{id:'p1',blocks:blocks(1)},{id:'p2',blocks:blocks(2)}]};
const second={...first,title:'Другой урок'};
function Fixture(){const [doc,setDoc]=useState(first);return <><button onClick={()=>setDoc(d=>d===first?second:first)}>Сменить урок</button><StudioRenderer document={doc} mode={location.search==='?student'?'student':'teacher-preview'}/></>;}
createRoot(document.getElementById('root')).render(<Fixture/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:white;--tas-field:#eee;font:16px sans-serif}*{box-sizing:border-box}</style><div id="root"></div><script src="/fixture.js"></script>';
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
  else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
  else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const base='http://127.0.0.1:'+server.address().port,page=await browser.newPage({viewport:{width:1000,height:950},reducedMotion:'reduce'});
  const errors=[],requests=[],writes=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{requests.push(r.url());if(r.method()!=='GET')writes.push(r.method());});
  await page.goto(base);
  const surface=page.locator('svg[aria-label^="Поле рисования"]'),strokes=page.locator('[data-studio-ink]'),slider=page.getByRole('slider'),answer=page.getByRole('textbox',{name:'Введите числовой ответ.'}),level=page.locator('[data-studio-level]');
  await surface.waitFor();const bounds=await surface.boundingBox();
  await page.mouse.move(bounds.x+40,bounds.y+40);await page.mouse.down();await page.mouse.move(bounds.x+120,bounds.y+80,{steps:10});await page.mouse.up();
  await strokes.first().waitFor();assert.equal(await strokes.count(),1);
  assert.match(await strokes.first().locator('polyline').getAttribute('points'),/^\d+,\d+/);
  await surface.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowDown');await page.keyboard.press('Space');
  assert.equal(await strokes.count(),2);
  await surface.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Escape');
  assert.equal(await strokes.count(),2);
  await page.getByRole('button',{name:'Отменить линию'}).click();assert.equal(await strokes.count(),1);
  const firstInk=await strokes.first().locator('polyline').getAttribute('points');
  const initialLevel=await slider.inputValue();await slider.press('ArrowRight');const firstLevel=await slider.inputValue();
  assert.notEqual(firstLevel,initialLevel);assert.equal(await level.getAttribute('data-studio-level'),firstLevel);
  await answer.fill('0');await page.getByRole('button',{name:'Проверить ответ',exact:true}).click();
  await page.getByText('Верно. Это проверка в предпросмотре.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Страница 2',exact:true}).click();
  assert.equal(await strokes.count(),0,'page two starts with its own empty drawing');
  assert.equal(await slider.inputValue(),initialLevel);assert.equal(await answer.inputValue(),'');
  await slider.press('ArrowLeft');const secondLevel=await slider.inputValue();assert.notEqual(firstLevel,secondLevel);
  await answer.fill('7');
  await surface.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Space');
  assert.equal(await strokes.count(),1);
  await page.getByRole('button',{name:'Страница 1',exact:true}).click();
  assert.equal(await strokes.count(),1,'page navigation must retain the committed preview stroke');
  assert.equal(await strokes.first().locator('polyline').getAttribute('points'),firstInk);
  assert.equal(await slider.inputValue(),firstLevel,'preview slider retains its page value');
  assert.equal(await level.getAttribute('data-studio-level'),firstLevel,'actual SVG follows the restored parameter');
  assert.equal(await answer.inputValue(),'0','ungraded preview answer survives page navigation');
  await page.getByRole('button',{name:'Очистить'}).click();assert.equal(await strokes.count(),0);
  await page.getByRole('button',{name:'Страница 2',exact:true}).click();assert.equal(await strokes.count(),1,'clearing page one does not change page two');
  assert.equal(await slider.inputValue(),secondLevel);assert.equal(await answer.inputValue(),'7');
  await page.getByRole('button',{name:'Проверить ответ',exact:true}).click();await page.getByText('Ответ не совпал. Попробуйте ещё раз.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Сменить урок',exact:true}).click();assert.equal(await strokes.count(),0,'another document never inherits ink, even with matching block ids');
  assert.equal(await slider.inputValue(),initialLevel);assert.equal(await answer.inputValue(),'');
  assert.equal(await page.getByText('Ответ не совпал. Попробуйте ещё раз.',{exact:true}).count(),0,'new document never inherits preview feedback');
  await page.getByRole('button',{name:'Сменить урок',exact:true}).click();assert.equal(await strokes.count(),0,'opening the prior document again still starts fresh');
  assert.equal(await slider.inputValue(),initialLevel);assert.equal(await answer.inputValue(),'');
  await page.getByRole('button',{name:'Страница 1',exact:true}).click();assert.equal(await slider.inputValue(),initialLevel);assert.equal(await answer.inputValue(),'');
  await page.goto(base+'/?student');
  await page.getByRole('button',{name:'Страница 1',exact:true}).waitFor();
  await slider.press('ArrowRight');assert.equal(await slider.inputValue(),firstLevel);
  await surface.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowUp');await page.keyboard.press('Space');
  assert.equal(await strokes.count(),1);
  await page.getByRole('button',{name:'Страница 2',exact:true}).click();assert.equal(await strokes.count(),0);
  await page.getByRole('button',{name:'Страница 1',exact:true}).click();assert.equal(await strokes.count(),1,'personal learner view retains its own ink across pages');
  assert.equal(await slider.inputValue(),firstLevel,'uncontrolled personal graph retains its own parameter');
  await page.reload();await surface.waitFor();assert.equal(await strokes.count(),0,'standalone ink is not stored across reload');
  assert.equal(await slider.inputValue(),initialLevel,'reloading starts a fresh local graph');
  assert.deepEqual(await page.evaluate(()=>{const a=window.ink;let stroke=[];for(let i=0;i<200;i++)stroke=a.appendStudioInkPoint(stroke,[i,i]);return [stroke.length,a.studioInkPoint(-1,700),a.validStudioInkStroke(stroke),a.validStudioInkStroke([[1001,0]]),a.validStudioInkStroke([[0.5,0]])];}),[128,[0,600],true,false,false]);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);assert.ok(requests.every(url=>url.startsWith(base+'/')));assert.deepEqual(writes,[]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
