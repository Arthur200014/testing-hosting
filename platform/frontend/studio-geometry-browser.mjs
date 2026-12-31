import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));

test('native geometry block editor and preview in Chromium, responsive and no arbitrary HTML',async()=>{
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createStudioBlock} from './src/cabinet/shared/studio/document';
import {StudioBlockFields} from './src/cabinet/teacher/studio/StudioBlocks';
import {studioAuthorBridge} from './src/cabinet/teacher/studio/StudioAuthorBridge';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
function Fixture(){
 const [block,setBlock]=useState(createStudioBlock('geometry','geometry'));
 const document={schemaVersion:1,title:'Планиметрия',pages:[{id:'p',blocks:[block]}]};
 return <main data-tas-appearance data-ui-motion-effective="off"><div><h1>Редактор</h1><StudioBlockFields shared={studioAuthorBridge} block={block} onChange={setBlock}/></div>
 <div><h2>Предпросмотр</h2><StudioRenderer document={document}/></div></main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-dialog:#eee;font:16px sans-serif}*{box-sizing:border-box}main{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}main>*{min-width:0}label{display:grid;gap:4px}input{min-width:0;max-width:100%;font:inherit;width:100%}.tas-studio-parameter{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.tas-studio-actions{display:flex;flex-wrap:wrap;gap:8px}.tas-studio-points>*{margin-bottom:8px}button{font:inherit;padding:5px}@media (max-width:650px){main{grid-template-columns:minmax(0,1fr)}}</style><div id="root"></div><script src="/fixture.js"></script>';
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
  else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
  else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const base='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage({viewport:{width:1200,height:900},reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.goto(base);
  const pts=page.locator('[data-studio-geometry-point]'),lines=page.locator('[data-studio-geometry-line]'),circles=page.locator('[data-studio-geometry-circle]');
  await pts.first().waitFor();
  assert.equal(await pts.count(),4);assert.equal(await lines.count(),3);assert.equal(await circles.count(),1);
  // Add a new point and verify geometric preview; rename it.
  await page.getByText('Точки · 4',{exact:true}).click();
  await page.getByRole('button',{name:'Добавить точку'}).click();assert.equal(await pts.count(),5);
  await page.getByRole('textbox',{name:'Имя точки 5'}).fill('D');
  assert.equal(await pts.last().locator('text').textContent(),'DD'); // nested title and visible text
  await page.getByText('Отрезки · 3',{exact:true}).click();
  await page.getByRole('button',{name:'Добавить отрезок'}).click();assert.equal(await lines.count(),4);
  await page.getByText('Окружности · 1',{exact:true}).click();
  await page.getByRole('button',{name:'Добавить окружность'}).click();assert.equal(await circles.count(),2);
  // Radius must be positive. Invalid input is denied before drawing.
  await page.getByRole('textbox',{name:'Радиус окружности 2'}).fill('0');
  await page.locator('[data-studio-renderer-error]').waitFor();assert.equal(await circles.count(),0);
  await page.getByRole('textbox',{name:'Радиус окружности 2'}).fill('2');
  await circles.first().waitFor();assert.equal(await circles.count(),2);
  // Deleting point A removes attached edges and circle atomically.
  await page.getByRole('button',{name:'Удалить точку 1'}).click();
  assert.equal(await pts.count(),4);assert.equal(await lines.count(),1);assert.equal(await circles.count(),1);
  await page.getByRole('textbox',{name:'Подпись чертежа'}).fill('<svg/>');
  await page.locator('[data-studio-renderer-error]').waitFor();
  assert.equal(await page.locator('[data-studio-block="geometry"]').count(),0);
  await page.getByRole('textbox',{name:'Подпись чертежа'}).fill('Чертёж урока');
  await page.getByRole('img',{name:'Чертёж урока'}).waitFor();
  assert.deepEqual(errors,[]);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
