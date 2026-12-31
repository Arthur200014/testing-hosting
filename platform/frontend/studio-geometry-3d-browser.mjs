import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
test('native 3D geometry: real SVG, rotation, view presets, accessible editor and mobile', {timeout:30000}, async()=>{
 const result=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {createStudioGeometryPreset} from './src/cabinet/shared/studio/geometry-model';
import {GeometryBlock} from './src/cabinet/shared/studio/GeometryBlock';
import {StudioGeometryFields} from './src/cabinet/teacher/studio/StudioGeometryFields';
import {studioAuthorBridge} from './src/cabinet/teacher/studio/StudioAuthorBridge';
import {NumberField} from './src/cabinet/teacher/studio/StudioBlocks';
function Fixture(){
 const [config,change]=useState(()=>createStudioGeometryPreset('cube'));
 window.geometryFixture={get:()=>structuredClone(config)};
 const student=new URL(location.href).searchParams.has('student');
 return <><GeometryBlock config={config}/>
  {!student&&<StudioGeometryFields shared={studioAuthorBridge} config={config} onChange={change} NumberField={NumberField}/>}
 </>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,outfile:'fixture.js',logLevel:'silent'});
 const js=result.outputFiles.find(f=>f.path.endsWith('.js')).text,css=result.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;background:#1f242e;--tas-dialog:#262d36;--tas-surface:#2f3542;--tas-surface-raised:#353c4a;--tas-line:#78838d;--tas-ink:#f4f4f4;--tas-muted:#bbc4cd;--tas-accent:#7dd8ec;color:var(--tas-ink);font:16px/1.45 system-ui}*{box-sizing:border-box}#root{display:grid;min-width:0;gap:12px;max-width:900px;margin:auto}button{min-height:44px;background:var(--tas-surface-raised);color:var(--tas-ink);border:1px solid var(--tas-line);border-radius:8px;padding:8px}label:not(:has(input[type=checkbox])){display:grid;gap:4px;min-width:0}input:not([type=checkbox]){width:100%;min-width:0;color:var(--tas-ink);background:var(--tas-dialog);border:1px solid var(--tas-line);border-radius:8px;padding:8px;font:inherit}fieldset{margin:0}svg:not([data-studio-geometry]){width:20px;height:20px}.tas-select{min-width:0}.tas-scroll-region{overflow:auto}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>';
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
  else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
  else {res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const base='http://127.0.0.1:'+server.address().port;
  const teacher=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  const errors=[];teacher.on('pageerror',err=>errors.push(err.message));
  await teacher.goto(base);
  const scene=teacher.locator('[data-studio-geometry]');
  await scene.waitFor();
  const edge=teacher.locator('[data-studio-geometry-edge="0"]'),value=()=>edge.getAttribute('x1');
  const original=await teacher.evaluate(()=>window.geometryFixture.get());
  assert.equal(await teacher.locator('[data-studio-geometry-edge]').count(),12);
  assert.equal(await teacher.locator('[data-studio-geometry-label]').count(),8);
  const initial=await value();
  const slider=teacher.getByRole('slider',{name:'Поворот вокруг оси Z'});
  await slider.press('ArrowRight');
  assert.equal(await scene.getAttribute('data-studio-geometry-azimuth'),'46');
  assert.notEqual(await value(),initial);
  await teacher.getByRole('button',{name:'Вид сверху'}).click();
  assert.equal(await scene.getAttribute('data-studio-geometry-elevation'),'90');
  assert.equal(await teacher.locator('[data-studio-geometry-label]').count(),4,'top view must merge aligned vertices, not omit them');
  assert.ok((await teacher.locator('[data-studio-geometry-label]').all()).length===4);
  await teacher.getByRole('button',{name:'Вид спереди'}).click();
  assert.equal(await scene.getAttribute('data-studio-geometry-elevation'),'0');
  await teacher.getByRole('button',{name:'Объёмный вид'}).click();
  assert.equal(await value(),initial);
  const box=await scene.boundingBox();
  await teacher.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await teacher.mouse.down();await teacher.mouse.move(box.x+box.width/2+40,box.y+box.height/2-20,{steps:5});await teacher.mouse.up();
  assert.notEqual(await scene.getAttribute('data-studio-geometry-azimuth'),'45');
  assert.deepEqual(await teacher.evaluate(()=>window.geometryFixture.get()),original,'view rotation must not change authored geometry');
  await teacher.getByRole('checkbox',{name:'Названия вершин'}).uncheck();
  assert.equal(await teacher.locator('[data-studio-geometry-label]').count(),0);
  await teacher.getByRole('checkbox',{name:'Названия вершин'}).check();
  await teacher.getByRole('combobox',{name:'Готовая фигура'}).click();
  await teacher.getByRole('option',{name:'Четырёхугольная пирамида'}).click();
  await teacher.getByRole('button',{name:'Использовать фигуру'}).click();
  assert.equal(await teacher.locator('[data-studio-geometry-edge]').count(),8);
  assert.equal((await teacher.evaluate(()=>window.geometryFixture.get())).vertices.length,5);
  await teacher.getByText('Вершины · 5/32',{exact:true}).click();
  await teacher.getByRole('button',{name:'Добавить вершину'}).click();
  await teacher.getByRole('textbox',{name:'Название вершины 6'}).fill('M');
  await teacher.getByRole('textbox',{name:'X · вершина 6'}).fill('5');
  const added=await teacher.evaluate(()=>window.geometryFixture.get());
  assert.equal(added.vertices[5].label,'M');assert.equal(added.vertices[5].x,5);
  await teacher.getByText('Рёбра · 8/96',{exact:true}).click();
  await teacher.getByRole('button',{name:'Добавить ребро'}).click();
  await teacher.getByRole('combobox',{name:'Конец ребра 9'}).click();
  await teacher.getByRole('option',{name:'M',exact:true}).click();
  const attached=await teacher.evaluate(()=>window.geometryFixture.get());
  assert.equal(attached.edges[8].to,5);
  await teacher.getByRole('button',{name:'Удалить вершину 6'}).click();
  const after=await teacher.evaluate(()=>window.geometryFixture.get());
  assert.equal(after.vertices.length,5);assert.equal(after.edges.length,8);
  assert.ok(after.edges.every(e=>e.from<after.vertices.length&&e.to<after.vertices.length));
  assert.deepEqual(errors,[]);
  const learner=await browser.newPage({viewport:{width:320,height:760},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await learner.goto(base+'/?student');
  await learner.locator('[data-studio-geometry]').waitFor();
  await learner.getByRole('button',{name:'Вид сверху'}).click();
  await learner.getByText('Координаты вершин и рёбра',{exact:true}).click();
  assert.equal(await learner.getByRole('list',{name:'Координаты вершин'}).getByRole('listitem').count(),8);
  assert.equal(await learner.locator('[data-studio-geometry-fields]').count(),0);
  assert.equal(await learner.evaluate(()=>document.documentElement.scrollWidth),320);
  const studentsRendered=await learner.evaluate(()=>window.geometryFixture.get());
  assert.deepEqual(studentsRendered,original);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
