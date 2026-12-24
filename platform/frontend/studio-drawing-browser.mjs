import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
test('bounded local drawing receives mouse and keyboard ink; cancel/undo/clear; mobile layout and no external network',async()=>{
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {StudioDrawingPractice,studioInkPoint,appendStudioInkPoint,validStudioInkStroke} from './src/cabinet/shared/studio/drawing';
window.ink={studioInkPoint,appendStudioInkPoint,validStudioInkStroke};
createRoot(document.getElementById('root')).render(<StudioDrawingPractice config={{label:'Чертёж',prompt:'Постройте треугольник',grid:true}}/>);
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
  const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  await page.goto(base);
  const surface=page.locator('svg[aria-label^="Поле рисования"]'),strokes=page.locator('[data-studio-ink]');
  await surface.waitFor();const bounds=await surface.boundingBox();
  await page.mouse.move(bounds.x+40,bounds.y+40);await page.mouse.down();await page.mouse.move(bounds.x+120,bounds.y+80,{steps:10});await page.mouse.up();
  await strokes.first().waitFor();assert.equal(await strokes.count(),1);
  assert.match(await strokes.first().locator('polyline').getAttribute('points'),/^\d+,\d+/);
  await surface.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowDown');await page.keyboard.press('Space');
  assert.equal(await strokes.count(),2);
  await surface.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowLeft');await page.keyboard.press('Escape');
  assert.equal(await strokes.count(),2);
  await page.getByRole('button',{name:'Отменить линию'}).click();assert.equal(await strokes.count(),1);
  await page.getByRole('button',{name:'Очистить'}).click();assert.equal(await strokes.count(),0);
  assert.deepEqual(await page.evaluate(()=>{const a=window.ink;let stroke=[];for(let i=0;i<200;i++)stroke=a.appendStudioInkPoint(stroke,[i,i]);return [stroke.length,a.studioInkPoint(-1,700),a.validStudioInkStroke(stroke),a.validStudioInkStroke([[1001,0]]),a.validStudioInkStroke([[0.5,0]])];}),[128,[0,600],true,false,false]);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);assert.ok(requests.every(url=>url.startsWith(base+'/')));
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
