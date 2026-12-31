import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const built=await build({stdin:{resolveDir:root,loader:'ts',contents:`
export * from './src/cabinet/teacher/studio/studio-plan-api';
export {createStudioDocument,createStudioBlock} from './src/cabinet/shared/studio/document';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioPlanApi,validPlan,planError,sameStudioDocument,createStudioDocument,createStudioBlock,isNativeGameBlock}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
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

test('review-bound save accepts only explicit reviewed exact plan and unchanged canonical document',async()=>{
 const lessonId='55555555-2222-4333-8444-555555555555',date='2026-12-31T00:00:00Z';
 const pending={definition:plan,definitionSha256,documentSha256},saved={id:lessonId,title:document.title,draftRevision:1,latestVersion:null,updatedAt:date,document};
 let calls=[];const api=createStudioPlanApi(async(path,options)=>{calls.push({path,body:options.body});return saved;});
 await assert.rejects(api.saveReviewed(lessonId,0,pending,false,document));assert.equal(calls.length,0);
 assert.deepEqual(await api.saveReviewed(lessonId,0,pending,true,document),saved);
 assert.deepEqual(calls,[{path:'studio/compositions/'+lessonId+'/draft',body:{expectedRevision:0,definition:plan,expectedDocumentSha256:documentSha256,reviewed:true}}]);
 const reordered={pages:document.pages,title:document.title,schemaVersion:1};assert.equal(sameStudioDocument(document,reordered),true);
 assert.equal(sameStudioDocument(document,{...document,title:'Ручная правка'}),false);
 const changed={...saved,document:{...document,title:'Ручная правка'},title:'Ручная правка'};
 await assert.rejects(createStudioPlanApi(async()=>changed).saveReviewed(lessonId,0,pending,true,document));
 const failure={status:409,code:'composition_changed'},failedCalls=[];await assert.rejects(createStudioPlanApi(async(path)=>{failedCalls.push(path);throw failure;}).saveReviewed(lessonId,0,pending,true,document),e=>e===failure);
 assert.equal(failedCalls.length,1,'no native fallback on stale source');
});
test('teacher-only exact draft/version receipts are validated and nonexistence differs from server failure',async()=>{
 const lessonId='55555555-2222-4333-8444-555555555555',reviewedByMembershipId='66666666-2222-4333-8444-555555555555',reviewedAt='2026-12-31T00:00:00Z';
 const receipt={lessonId,draftRevision:1,version:null,definition:plan,definitionSha256,documentSha256,sourcePins:[pin],reviewedAt,reviewedByMembershipId};
 const calls=[];const api=createStudioPlanApi(async(path,options)=>{calls.push({path,options});return path.includes('/versions/')?{...receipt,version:2}:receipt;});
 assert.deepEqual(await api.receipt(lessonId,'draft',1),receipt);assert.deepEqual(await api.receipt(lessonId,'versions',2),{...receipt,version:2});
 assert.deepEqual(calls.map(c=>c.path),['studio/compositions/'+lessonId+'/draft/1','studio/compositions/'+lessonId+'/versions/2']);
 const unavailable={status:404,code:'composition_provenance_unavailable'};assert.equal(await createStudioPlanApi(async()=>{throw unavailable;}).receipt(lessonId,'draft',1),null);
 await assert.rejects(createStudioPlanApi(async()=>{throw {status:404};}).receipt(lessonId,'draft',1));
 for(const changed of [{...receipt,version:2},{...receipt,draftRevision:2},{...receipt,reviewedAt:null},{...receipt,sourcePins:[{...pin,sha256:'f'.repeat(64)}]}])await assert.rejects(createStudioPlanApi(async()=>changed).receipt(lessonId,'draft',1));
});


test('all six explicit authored native game stages validate, unknown blocks or extra code reject before preview',async()=>{
 const types=['maze','error-detective','safe-quest','proof-bridge','paper-factory','math-sort'];
 const steps=types.map((type,i)=>({id:'g'+i,kind:'native-game',minutes:5,block:createStudioBlock(type,'authored-'+i)}));
 const nativePlan={schemaVersion:1,title:'Игровые этапы',minutes:30,steps};assert.equal(validPlan(nativePlan),true);
 assert(steps.every(s=>isNativeGameBlock(s.block)));
 const composed={schemaVersion:1,title:nativePlan.title,pages:steps.map((s,i)=>({id:'page-'+(i+1),blocks:[{...s.block,id:'block-'+(i+1)}]}))};
 const nativeResult={document:composed,documentSha256,definitionSha256,minutes:30,sourcePins:[]};let calls=[];
 const api=createStudioPlanApi(async(path,options)=>{calls.push({path,body:options.body});return nativeResult;});assert.deepEqual(await api.preview(nativePlan),nativeResult);assert.deepEqual(calls,[{path:'studio/compositions/preview',body:nativePlan}]);
 for(const block of [createStudioBlock('theory','no'),{...steps[0].block,type:'dynamic-js'},{...steps[0].block,version:2},{...steps[0].block,script:'x'},{...steps[0].block,rubric:{}}])assert.equal(validPlan({schemaVersion:1,title:'Игры',minutes:5,steps:[{...steps[0],block}]}),false);
 assert.equal(validPlan({schemaVersion:1,title:'Игры',minutes:5,steps:[{...steps[0],code:'x'}]}),false);
 await assert.rejects(createStudioPlanApi(async()=>({...nativeResult,sourcePins:[{stepId:'g0',kind:'native-game',sourceId:materialId,revision:1,sha256:fileSha256}]})).preview(nativePlan));
});
test('published native game pin binds exact lesson/version and bounded block digest, no fake grading or extra source chunk',async()=>{
 const lessonId='55555555-2222-4333-8444-555555555555',step={id:'reuse',kind:'native-game-version',minutes:5,lessonId,version:2,blockId:'factory-a'};
 const reusePlan={schemaVersion:1,title:'Повтор игры',minutes:5,steps:[step]};assert.equal(validPlan(reusePlan),true);
 const reused={schemaVersion:1,title:reusePlan.title,pages:[{id:'page-1',blocks:[createStudioBlock('paper-factory','block-1')]}]};
 const reusedPin={stepId:step.id,kind:step.kind,sourceId:lessonId,revision:2,sha256:fileSha256,blockIndex:3,blockSha256:'d'.repeat(64),chunkIndex:null,grading:null};
 const previewResult={document:reused,documentSha256,definitionSha256,minutes:5,sourcePins:[reusedPin]};
 assert.deepEqual(await createStudioPlanApi(async()=>previewResult).preview(reusePlan),previewResult);
 for(const wrong of [{...reusedPin,revision:1},{...reusedPin,sourceId:materialId},{...reusedPin,blockIndex:128},{...reusedPin,blockSha256:'x'},{...reusedPin,chunkIndex:0},{...reusedPin,grading:'native-practice'}])await assert.rejects(createStudioPlanApi(async()=>({...previewResult,sourcePins:[wrong]})).preview(reusePlan));
 for(const changed of [{...step,version:0},{...step,blockId:'../wrong'},{...step,lessonId:'00000000-0000-0000-0000-000000000000'},{...step,block:{}}])assert.equal(validPlan({...reusePlan,steps:[changed]}),false);
 const receipt={lessonId,draftRevision:1,version:null,definition:reusePlan,definitionSha256,documentSha256,sourcePins:[reusedPin],reviewedAt:'2026-12-31T00:00:00Z',reviewedByMembershipId:materialId};
 assert.deepEqual(await createStudioPlanApi(async()=>receipt).receipt(lessonId,'draft',1),receipt);
});
