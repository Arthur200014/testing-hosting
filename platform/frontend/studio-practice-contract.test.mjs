import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/geometry-model';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioBlock,validateStudioDocument,validateStudioPublishedView,studioRegistry,createStudioGeometryPreset,studioGeometryPresets}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const lesson=type=>({schemaVersion:1,title:'Studio',pages:[{id:'p',blocks:[createStudioBlock(type,'b')]}]});
const config=d=>d.pages[0].blocks[0].config;
const bad=(type,fixtures)=>{for(const [code,mutate] of fixtures){const d=lesson(type);mutate(config(d));assert.equal(validateStudioDocument(d)[0]?.code,code);assert.equal(validateStudioPublishedView(d)[0]?.code,code);}};

test('registry and JSON schema agree; all default authoring blocks validated; old types preserved',async()=>{
 const schema=JSON.parse(await readFile(new URL('../contracts/studio-document-v1.schema.json',import.meta.url)));
 const types=schema.$defs.page.properties.blocks.items.oneOf.map(({$ref})=>schema.$defs[$ref.split('/').at(-1)].properties.type.const);
 assert.deepEqual(types.sort(),Object.keys(studioRegistry).sort());
 for(const type of types){
  const d=lesson(type);
  if(type==='media'){
   assert.equal(validateStudioDocument(d)[0]?.code,'invalid_file_reference');
   Object.assign(config(d),{fileId:'aabbccdd-1111-2222-3333-444455556666',sha256:'abcdef0123456789'.repeat(4)});
  }
  assert.deepEqual(validateStudioDocument(d),[]);
  if(type==='numeric-question'||type==='maze'||type==='error-detective'||type==='safe-quest'||type==='proof-bridge'||type==='paper-factory'||type==='math-sort')delete d.pages[0].blocks[0].rubric;
  if(type==='error-detective'){const b=d.pages[0].blocks[0];b.config={title:b.config.title,caseCount:b.config.cases.length};}
  if(type==='proof-bridge'){const b=d.pages[0].blocks[0];b.config={title:b.config.title,claimCount:b.config.claims.length,goalCount:b.config.goalIds.length};}
  if(type==='math-sort'){const b=d.pages[0].blocks[0];b.config={title:b.config.title,mode:b.config.mode,cardCount:b.config.cards.length,bucketCount:b.config.buckets.length};}
  if(type==='media'){delete config(d).fileId;delete config(d).sha256;}
  assert.deepEqual(validateStudioPublishedView(d),[]);
 }
 for(const preset of studioGeometryPresets){
  const d=lesson('geometry-3d');d.pages[0].blocks[0].config=createStudioGeometryPreset(preset.id);
  assert.deepEqual(validateStudioDocument(d),[]);
 }
});
test('3D rejects unsafe labels, degenerate vertices, invalid and duplicate edges',()=>{
 bad('geometry-3d',[
  ['duplicate_label',c=>{c.vertices[1].label=c.vertices[0].label;}],
  ['coincident_point',c=>{for(const key of ['x','y','z'])c.vertices[1][key]=c.vertices[0][key];}],
  ['invalid_number',c=>{c.vertices[1].x=1000001;}],
  ['invalid_number',c=>{c.vertices[1].z=1e-14;}],
  ['unsafe_text',c=>{c.vertices[1].label='<svg/>'; }],
  ['invalid_reference',c=>{c.edges[0].to=c.edges[0].from;}],
  ['invalid_reference',c=>{c.edges[0].to=32;}],
  ['invalid_reference',c=>{c.edges[0].to=1.5;}],
  ['duplicate_shape',c=>{c.edges[1]={from:c.edges[0].to,to:c.edges[0].from};}],
  ['unexpected_field',c=>{c.edges[0].type='line';}],
  ['limit',c=>{c.vertices=[];}],
  ['limit',c=>{c.edges=Array(97).fill(c.edges[0]);}],
 ]);
});
test('proof practice has bounded unique steps; hints are optional plain text; no hidden scoring',()=>{
 bad('proof-practice',[
  ['unsafe_text',c=>{c.given='<img src=x>'; }],
  ['duplicate_id',c=>{c.steps[1].id=c.steps[0].id;}],
  ['invalid_id',c=>{c.steps[1].id='a\n';}],
  ['invalid_text',c=>{c.goal='   ';}],
  ['invalid_text',c=>{c.steps[0].hint='h'.repeat(501);}],
  ['unsafe_text',c=>{c.steps[0].hint='\x00';}],
  ['unexpected_field',c=>{c.steps[0].correct=true;}],
  ['limit',c=>{c.steps=[];}],
 ]);
 const d=lesson('proof-practice');delete config(d).steps[0].hint;
 assert.deepEqual(validateStudioDocument(d),[]);
 d.pages[0].blocks[0].rubric={correctAnswer:1,tolerance:0};assert.equal(validateStudioDocument(d)[0]?.code,'unexpected_field');
});
test('matching is an explicitly ungraded public instructional game with bounded unambiguous pairs',()=>{
 bad('matching',[
  ['duplicate_id',c=>{c.pairs[1].id=c.pairs[0].id;}],
  ['duplicate_label',c=>{c.pairs[1].left=c.pairs[0].left;}],
  ['duplicate_label',c=>{c.pairs[1].right=c.pairs[0].right;}],
  ['unsafe_text',c=>{c.pairs[0].right='<a href=x>'; }],
  ['invalid_text',c=>{c.pairs[0].left='';}],
  ['unexpected_field',c=>{c.pairs[0].score=1;}],
  ['limit',c=>{c.pairs.length=1;}],
 ]);
 const d=lesson('matching');d.pages[0].blocks[0].rubric={correctAnswer:1,tolerance:0};
 assert.equal(validateStudioPublishedView(d)[0]?.code,'unexpected_field');
});
