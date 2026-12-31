import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const built=await build({stdin:{resolveDir:root,loader:'ts',contents:`
export * from './src/cabinet/teacher/studio/studio-plan-api';
export {createStudioDocument} from './src/cabinet/shared/studio/document';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioPlanApi,validPlan,planError,createStudioDocument}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const materialId='11111111-2222-4333-8444-555555555555',fileSha256='a'.repeat(64),documentSha256='b'.repeat(64),definitionSha256='c'.repeat(64);
const document=createStudioDocument('page-1','block-1','Площади');document.pages[0].blocks[0].config.text='Площадь квадрата равна квадрату стороны.';
const step={id:'txt-1',kind:'private-source',minutes:5,materialId,revision:2,fileSha256,chunkIndex:3};
const plan={schemaVersion:1,title:'Площади',minutes:10,steps:[{id:'intro',kind:'theory',minutes:5,text:'Площадь квадрата равна квадрату стороны.'},step]};
const source={materialId,revision:2,fileSha256,chunks:[{index:3,text:'Площадь квадрата равна квадрату стороны.',score:1}],offset:0,hasMore:false};
const pin={stepId:step.id,kind:step.kind,sourceId:materialId,revision:2,sha256:fileSha256,chunkIndex:3};
const result={document,documentSha256,definitionSha256,minutes:10,sourcePins:[pin]};
test('exact source preview route and pinned compiler request require explicit POSTs',async()=>{
 const calls=[];const api=createStudioPlanApi(async(path,options)=>{calls.push({path,options});return path.endsWith('source-preview')?source:result;});
 assert.deepEqual(await api.source(materialId,2,'площадь'),source);
 assert.deepEqual(await api.preview(plan),result);
 assert.deepEqual(calls.map(c=>[c.path,c.options.method,c.options.body]),[['studio/compositions/source-preview','POST',{materialId,revision:2,query:'площадь',offset:0}],['studio/compositions/preview','POST',plan]]);
 assert.equal(calls.length,2,'no save or publish endpoint');
});
test('reject invalid duration, duplicate stage IDs, unknown data or invalid source before write',async()=>{
 assert.equal(validPlan(plan),true);
 assert.equal(validPlan({...plan,minutes:11}),false);
 assert.equal(validPlan({...plan,steps:[step,step]}),false);
 assert.equal(validPlan({...plan,steps:[{...step,minutes:10,revision:0}]}),false);
 let calls=0;const api=createStudioPlanApi(async()=>{calls++;});
 await assert.rejects(api.preview({...plan,minutes:11}));
 await assert.rejects(api.source(materialId,0,''));
 assert.equal(calls,0);
});
test('reject stale source identity and tampered digest, chunk, or missing pin',async()=>{
 for(const changed of [{...source,materialId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'},{...source,revision:3},{...source,fileSha256:'no'},{...source,chunks:[source.chunks[0],source.chunks[0]]}]){
  await assert.rejects(createStudioPlanApi(async()=>changed).source(materialId,2,'площадь'));
 }
 for(const changed of [{...result,sourcePins:[]},{...result,sourcePins:[{...pin,sha256:'f'.repeat(64)}]},{...result,sourcePins:[{...pin,chunkIndex:4}]},{...result,document:{...document,pages:[]}}]){
  await assert.rejects(createStudioPlanApi(async()=>changed).preview(plan));
 }
});
test('missing endpoint is unavailable, no fabricated fallback or save',async()=>{
 let count=0;const error={status:404};const api=createStudioPlanApi(async()=>{count++;throw error;});
 await assert.rejects(api.preview(plan),e=>e===error);
 assert.equal(count,1);
 assert.match(planError(error),/недоступна/);
 assert.match(planError({status:404,code:'source_unavailable'}),/источник изменён/);
});
test('skill theory is explicitly imported, requires review, and compiles only pinned digest and text block',async()=>{
 const skillId='33333333-2222-4333-8444-555555555555',contentDigest='d'.repeat(64),blockSha256='e'.repeat(64);
 const skillPreview={skillId,title:'Площадь квадрата',exam:'ОГЭ',subject:'Математика',category:'Геометрия',provider:'QA import',sourceId:'qa-skill-1',sourceUrl:'https://example.invalid/skill',contentDigest,reviewStatus:'bank-imported',requiresTeacherReview:true,unsupportedBlocks:1,chunks:[{blockIndex:9,text:source.chunks[0].text,blockSha256,score:1}],offset:0,hasMore:false};
 const skillStep={id:'skill-1',minutes:10,kind:'skill-theory',skillId,contentDigest,blockIndex:9,blockSha256};
 const skillPlan={schemaVersion:1,title:plan.title,minutes:10,steps:[skillStep]};
 const skillPin={stepId:skillStep.id,kind:'skill-theory',sourceId:skillId,revision:null,sha256:contentDigest,blockIndex:9,blockSha256,chunkIndex:null,grading:null};
 const skillResult={...result,sourcePins:[skillPin]};
 const calls=[];const api=createStudioPlanApi(async(path,options)=>{calls.push({path,body:options.body});return path.endsWith('skill-source-preview')?skillPreview:skillResult;});
 assert.equal(validPlan(skillPlan),true);
 assert.deepEqual(await api.skill(skillId,'площадь'),skillPreview);
 const authored={...skillPreview,provider:'tas-original',sourceUrl:null};assert.deepEqual(await createStudioPlanApi(async()=>authored).skill(skillId,''),authored);
 assert.deepEqual(await api.preview(skillPlan),skillResult);
 assert.deepEqual(calls,[{path:'studio/compositions/skill-source-preview',body:{skillId,query:'площадь',offset:0}},{path:'studio/compositions/preview',body:skillPlan}]);
 for(const changed of [{...skillPreview,requiresTeacherReview:false},{...skillPreview,reviewStatus:'reviewed'},{...skillPreview,sourceUrl:null},{...skillPreview,sourceUrl:'http://example.invalid/'},{...skillPreview,chunks:[{...skillPreview.chunks[0],blockSha256:'no'}]}])await assert.rejects(createStudioPlanApi(async()=>changed).skill(skillId,'площадь'));
 for(const changed of [{...skillPin,revision:1},{...skillPin,sha256:'f'.repeat(64)},{...skillPin,blockIndex:10},{...skillPin,blockSha256:'f'.repeat(64)}])await assert.rejects(createStudioPlanApi(async()=>({...skillResult,sourcePins:[changed]})).preview(skillPlan));
});
