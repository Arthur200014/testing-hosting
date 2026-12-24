import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';

const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
export * from './src/cabinet/shared/studio/document';
export {projectStudioGeometry} from './src/cabinet/shared/studio/geometry';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
export const renderStudioDocument=(doc,mode)=>renderToStaticMarkup(<StudioRenderer document={doc} mode={mode}/>);
`},write:false,bundle:true,format:'cjs',platform:'node',jsx:'automatic',loader:{'.css':'empty'}});
const temp=await mkdtemp(join(tmpdir(),'tas-studio-geometry-'));
let runtime;
try{
 const file=join(temp,'runtime.cjs');
 await writeFile(file,outputFiles[0].contents);
 runtime=createRequire(import.meta.url)(file);
}finally{await rm(temp,{recursive:true,force:true});}
const {createStudioBlock,validateStudioDocument,validateStudioPublishedView,projectStudioGeometry,renderStudioDocument,studioRegistry}=runtime;
const lesson=()=>({schemaVersion:1,title:'Планиметрия',pages:[{id:'p',blocks:[createStudioBlock('geometry','g')]}]});
const geometry=doc=>doc.pages[0].blocks[0].config;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} vs ${b}`);

test('default triangle is inscribed and right angled: equal Euclidean scale in SVG',()=>{
 const doc=lesson(),config=geometry(doc);
 assert.deepEqual(validateStudioDocument(doc),[]);
 const scene=projectStudioGeometry(config),p=new Map(scene.points.map(point=>[point.label,point]));
 const circle=scene.circles[0];
 for(const label of ['A','B','C'])near(distance(p.get(label),p.get('O')),circle.radius);
 near(distance(p.get('A'),p.get('B')),2*circle.radius);
 near(distance(p.get('A'),p.get('C'))**2 + distance(p.get('B'),p.get('C'))**2,distance(p.get('A'),p.get('B'))**2);
 assert.equal(scene.lines.length,3);
 assert.deepEqual(scene,projectStudioGeometry(config));
 assert.match(scene.viewBox,/^0 0 640 380$/);
});

test('geometry rejects coincident points, invalid IDs, unknown references and unsafe display content',()=>{
 const fixtures=[
  ['duplicate_id',c=>{c.points[1].id=c.points[0].id;}],
  ['duplicate_label',c=>{c.points[1].label=c.points[0].label;}],
  ['coincident_point',c=>{c.points[1].x=c.points[0].x;c.points[1].y=c.points[0].y;}],
  ['invalid_number',c=>{c.points[1].x=10001;}],
  ['unsafe_text',c=>{c.points[1].label='<svg/>'; }],
  ['invalid_reference',c=>{c.lines[0].to=c.lines[0].from;}],
  ['invalid_reference',c=>{c.lines[0].to='foreign';}],
  ['duplicate_shape',c=>{c.lines[1]={from:c.lines[0].to,to:c.lines[0].from};}],
  ['invalid_reference',c=>{c.circles[0].center='other';}],
  ['invalid_number',c=>{c.circles[0].radius=0;}],
  ['invalid_number',c=>{c.circles[0].radius=1e-20;}],
  ['unexpected_field',c=>{c.circles[0].url='https://invalid.example/a.svg';}],
  ['duplicate_shape',c=>{c.circles.push({...c.circles[0]});}],
  ['limit',c=>{c.lines=Array(49).fill(c.lines[0]);}],
  ['limit',c=>{c.circles=Array(17).fill(c.circles[0]);}],
 ];
 for(const [code,mutate] of fixtures){
  const doc=lesson();mutate(geometry(doc));
  assert.equal(validateStudioDocument(doc)[0]?.code,code);
 }
});

test('safe deterministic student and teacher renderer: SVG-only, no rubric or remote content',()=>{
 const doc=lesson();
 assert.deepEqual(validateStudioPublishedView(doc),[]);
 for(const mode of ['student','teacher-preview']){
  const html=renderStudioDocument(doc,mode);
  assert.match(html,/data-studio-block="geometry"/);
  assert.equal((html.match(/data-studio-geometry-point=/g)||[]).length,4);
  assert.equal((html.match(/data-studio-geometry-line=/g)||[]).length,3);
  assert.equal((html.match(/data-studio-geometry-circle=/g)||[]).length,1);
  assert.doesNotMatch(html,/<script|<iframe|href=|javascript:/i);
 }
 geometry(doc).label='<img src=x onerror=alert(1)>';
 assert.match(renderStudioDocument(doc,'student'),/data-studio-renderer-error/);
 assert.doesNotMatch(renderStudioDocument(doc,'student'),/<img/);
});

test('single point and small full circle remain finite and fit the native projection',()=>{
 const doc=lesson(),config=geometry(doc);
 config.points=[{id:'z',label:'Z',x:10000,y:10000}];
 config.lines=[];
 for(const circles of [[],[{center:'z',radius:1e-6}],[{center:'z',radius:10000}]]){
  config.circles=circles;
  assert.deepEqual(validateStudioDocument(doc),[]);
  const scene=projectStudioGeometry(config);
  assert.ok(Number.isFinite(scene.scale));assert.equal(scene.points[0].x,320);assert.equal(scene.points[0].y,190);
  for(const circle of scene.circles)assert.ok(circle.radius>0&&circle.radius<190);
 }
});

test('additive geometry schema is registered, all old document types remain valid',async()=>{
 const schema=JSON.parse(await readFile(new URL('../contracts/studio-document-v1.schema.json',import.meta.url),'utf8'));
 const refs=schema.$defs.page.properties.blocks.items.oneOf;
 assert.deepEqual(refs.map(({$ref})=>schema.$defs[$ref.split('/').at(-1)].properties.type.const).sort(),Object.keys(studioRegistry).sort());
 for(const type of ['theory','graph','numeric-question']){
  const doc={schemaVersion:1,title:'Старый урок',pages:[{id:'p',blocks:[createStudioBlock(type,'old')]}]};
  assert.deepEqual(validateStudioDocument(doc),[]);
 }
});
