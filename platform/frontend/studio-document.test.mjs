import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';

const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
export * from './src/cabinet/shared/studio/document';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
export const renderStudioDocument=(doc,mode)=>renderToStaticMarkup(<StudioRenderer document={doc} mode={mode}/>);
`},write:false,bundle:true,format:'cjs',platform:'node',jsx:'automatic',loader:{'.css':'empty'}});
const temp=await mkdtemp(join(tmpdir(),'tas-studio-contract-'));
let runtime;
try{
 const file=join(temp,'runtime.cjs');
 await writeFile(file,outputFiles[0].contents);
 runtime=createRequire(import.meta.url)(file);
}finally{await rm(temp,{recursive:true,force:true});}
const {createParameterLesson,createStudioDocument,validateStudioDocument,validateStudioPublishedView,parseStudioNumericAnswer,matchesStudioPreviewRubric,renderStudioDocument,studioLimits,studioRegistry}=runtime;
const lesson=()=>createParameterLesson('lesson-page',['theory-a','graph-a','question-a']);
const code=doc=>validateStudioDocument(doc)[0]?.code;
const block=(doc,i)=>doc.pages[0].blocks[i];

test('the first Studio lesson contains an exact sampled parabola and a bounded level slider',()=>{
 const doc=lesson();
 assert.deepEqual(validateStudioDocument(doc),[]);
 const graph=block(doc,1), question=block(doc,2);
 assert.equal(graph.type,'graph');
 assert.equal(graph.config.points.length,49);
 for(const point of graph.config.points)assert.equal(point.y,point.x**2);
 assert.deepEqual(graph.config.parameter,{label:'a',min:-2,max:8,step:.25,initial:2});
 assert.equal(question.rubric.correctAnswer,1);
 assert.equal(matchesStudioPreviewRubric(1,question.rubric),true);
 assert.equal(matchesStudioPreviewRubric(0,question.rubric),false);
 assert.equal(matchesStudioPreviewRubric(2,question.rubric),false);
});

test('rejects unknown keys, duplicate IDs, wrong version, invalid numeric data and graph topology',()=>{
 const fixtures=[
  ['unexpected_field',doc=>{doc.script='alert(1)';}],
  ['duplicate_id',doc=>{block(doc,1).id=block(doc,0).id;}],
  ['invalid_id',doc=>{block(doc,1).id='a\n';}],
  ['unknown_type',doc=>{block(doc,1).type='constructor';}],
  ['unsupported_version',doc=>{block(doc,1).version=2;}],
  ['invalid_number',doc=>{block(doc,2).rubric.correctAnswer=Number.NaN;}],
  ['invalid_number',doc=>{block(doc,2).rubric.correctAnswer=1e-20;}],
  ['invalid_number',doc=>{block(doc,2).rubric.tolerance=-.25;}],
  ['unordered_points',doc=>{block(doc,1).config.points[1].x=block(doc,1).config.points[0].x;}],
  ['invalid_parameter',doc=>{block(doc,1).config.parameter.initial=.1;}],
  ['invalid_parameter',doc=>{block(doc,1).config.parameter.step=.000001;}],
  ['unexpected_field',doc=>{block(doc,1).config.parameter.code='x*x';}],
  ['limit',doc=>{doc.pages[0].blocks=[];}],
 ];
 for(const [expected,change] of fixtures){const doc=lesson();change(doc);assert.equal(code(doc),expected);}
});

test('inert plain text accepts inequality and unicode, rejects tags/surrogates/NUL and enforces 64 KiB',()=>{
 const doc=lesson();
 block(doc,0).config.text='Если a < 0, решений нет. \u{1D465}²';
 assert.deepEqual(validateStudioDocument(doc),[]);
 for(const payload of ['<script>alert(1)</script>','<IMG src=x onerror=alert(1)>','<!-- hidden -->','abc\0def']){
  block(doc,0).config.text=payload;
  assert.equal(code(doc),'unsafe_text');
  assert.match(renderStudioDocument(doc,'teacher-preview'),/data-studio-renderer-error/);
  assert.doesNotMatch(renderStudioDocument(doc,'teacher-preview'),/alert\(1\)/);
 }
 block(doc,0).config.text='fo\uD800o';
 assert.equal(code(doc),'invalid_text');
 doc.pages[0].blocks=Array.from({length:9},(_,i)=>({id:'b'+i,type:'theory',version:1,config:{text:'я'.repeat(7000)}}));
 assert.equal(code(doc),'limit');
 assert.equal(studioLimits.bytes,64*1024);
});

test('teacher-only local grading; learner renderer rejects misplaced rubric and offers no local score',()=>{
 const doc=lesson();
 const read=renderStudioDocument(doc,'teacher-preview');
 assert.match(read,/type="range"/);
 assert.match(read,/data-studio-level="2"/);
 assert.match(read,/Проверить ответ/);
 assert.match(renderStudioDocument(doc,'student'),/data-studio-renderer-error/);
 delete block(doc,2).rubric;
 assert.deepEqual(validateStudioPublishedView(doc),[]);
 assert.equal(code(doc),'missing_field');
 const student=renderStudioDocument(doc,'student');
 assert.match(student,/data-studio-renderer="student"/);
 assert.doesNotMatch(student,/Проверить ответ|Верен|Верно|correctAnswer|tolerance/);
});

test('teacher numeric preview decimal comma, exact zero tolerance, and borderline tolerance',()=>{
 for(const [raw,expected] of [['0',0],[' -1,25 ',-1.25],['1e2',null],['1.2.3',null],['2 см',null],['',null],['1000000001',null]]){
  assert.equal(parseStudioNumericAnswer(raw),expected,raw);
 }
 assert.equal(matchesStudioPreviewRubric(.3,{correctAnswer:.2,tolerance:.1}),true);
 assert.equal(matchesStudioPreviewRubric(.3001,{correctAnswer:.2,tolerance:.1}),false);
 assert.equal(matchesStudioPreviewRubric(1.0001,{correctAnswer:1,tolerance:0}),false);
 assert.equal(matchesStudioPreviewRubric(999999999.9999999,{correctAnswer:1e9,tolerance:1e-12}),false);
 assert.equal(matchesStudioPreviewRubric(-1e-12,{correctAnswer:1e9,tolerance:1e9}),false);
 assert.equal(matchesStudioPreviewRubric(1e-12,{correctAnswer:1e9,tolerance:1e9}),true);
 assert.equal(matchesStudioPreviewRubric(1.0000000000000002e-12,{correctAnswer:0,tolerance:1e-12}),false);
});

test('structural schema and renderer share the same allowlisted v1 component types',async()=>{
 const schema=JSON.parse(await readFile(new URL('../contracts/studio-document-v1.schema.json',import.meta.url),'utf8'));
 assert.equal(schema.$schema,'https://json-schema.org/draft/2020-12/schema');
 const blockSchemas=schema.$defs.page.properties.blocks.items.oneOf;
 const publicTypes=blockSchemas.map(({ $ref })=>schema.$defs[$ref.split('/').at(-1)].properties.type.const);
 assert.deepEqual(publicTypes.sort(),Object.keys(studioRegistry).sort());
 assert.deepEqual(validateStudioDocument(createStudioDocument('page','initial')),[]);
});
