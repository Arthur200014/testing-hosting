import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {test} from 'node:test';
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export * from './src/cabinet/teacher/studio/studio-generation-api'; export * from './src/cabinet/shared/studio/document';",loader:'ts'},format:'esm',bundle:true,platform:'node',write:false});
const {createStudioGenerationApi,validGenerationSpec,generationPlain,createStudioDocument,createStudioBlock,generationTemplates}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),h='a'.repeat(64),id=uid(2),lesson=uid(3);
const time='2026-12-24T00:00:00Z', title='Урок по параметру';
const document=createStudioDocument('page-1','block-1',title);
const spec={schemaVersion:1,template:'parameter-level',title,options:{levels:[-2,0,2]}};
const state=(patch={})=>({id,title,template:'parameter-level',state:'ready',templateVersion:'studio-template-v1',provider:'local-deterministic',model:'template-v1',inputSha256:h,documentSha256:h,document,createdAt:time,completedAt:time,promptVersion:'studio-template-spec-v1',promptSha256:h,schemaVersion:1,schemaSha256:h,originLessonId:null,...patch});
test('all seven strict option families, ranges, uniqueness, plain text',()=>{
 const options=[{levels:[-10,0,10]},{width:3,height:20},{radius:1},{side:4},{width:3,depth:5,height:7},{side:10,height:30},{intro:'Первый факт\nВторой факт',pairs:[{term:'A',definition:'one'},{term:'B',definition:'two'}]}];
 generationTemplates.forEach((template,i)=>assert.equal(validGenerationSpec({schemaVersion:1,title,template,options:options[i]}),true,template));
 for(const invalid of [{...spec,options:{levels:[1,1]}},{...spec,options:{levels:[-11]}},{...spec,template:'square-pyramid',options:{side:1,height:11}},{...spec,template:'fact-matching',options:{intro:'facts',pairs:[{term:'A',definition:'same'},{term:'B',definition:'same'}]}}])assert.equal(validGenerationSpec(invalid),false);
 for(const text of ['<script>x</script>','javascript:alert(1)','www.site.invalid','x\u200dy',''])assert.equal(generationPlain(text,140),false);
});
test('authorized history and ready candidate/provenance; reject model, candidate/media or identity drift',async()=>{
 let reply=state();const paths=[];
 const api=createStudioGenerationApi(async(path,options)=>{paths.push([path,options?.method]);return reply;});
 const result=await api.read(id);assert.deepEqual(result.document,document);assert.equal(paths[0][0],'studio/generations/'+id);
 for(const invalid of [state({id:uid(4)}),state({provider:'external'}),state({document:{schemaVersion:1,title,pages:[]}}),state({document:{...document,title:'wrong'}}),state({documentSha256:'oops'}),state({state:'queued',documentSha256:null,document})]){reply=invalid;await assert.rejects(api.read(id));}
 reply={items:[state({document:null})],nextOffset:null};assert.equal((await api.list()).items[0].document,null);
 reply={items:[state()],nextOffset:null};await assert.rejects(api.list());
});
test('exact enqueue/materialize/cancel wire, immutable retry accepts current edited draft without publication',async()=>{
 let reply={requestId:id,code:null},calls=[];
 const api=createStudioGenerationApi(async(path,opts)=>{calls.push({path,method:opts?.method,body:opts?.body});return reply;});
 assert.equal(await api.enqueue(uid(1),spec),id);assert.deepEqual(calls[0],{path:'studio/generations',method:'POST',body:{operationId:uid(1),spec}});
 await assert.rejects(api.enqueue(uid(1),{...spec,options:{levels:[11]}}));assert.equal(calls.length,1);
 reply={id:lesson,title,draftRevision:1,latestVersion:null,updatedAt:time,document};
 assert.equal((await api.materialize(id,lesson)).id,lesson);assert.deepEqual(calls[1],{path:'studio/generations/'+id+'/draft',method:'PUT',body:{lessonId:lesson}});
 reply={...reply,title:'Изменено после создания',document:{...document,title:'Изменено после создания'},draftRevision:2};
 assert.equal((await api.materialize(id,lesson)).draftRevision,2);assert.deepEqual(calls[2],calls[1]);
 reply={id,state:'cancelled'};await api.cancel(id);assert.deepEqual(calls[3],{path:'studio/generations/'+id+'/cancel',method:'POST',body:undefined});
 assert.ok(calls.every(c=>!c.path.includes('publish')&&!c.path.includes('assign')));
});
