import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`export * from './src/cabinet/shared/practice/practice-api';export * from './src/cabinet/shared/practice/practice-presets';export {validateBankItems,bankPayload} from './src/cabinet/teacher/homework/homework-data';`},write:false,bundle:true,format:'esm',platform:'node'});
const {parseTask,taskPath,taskRefKey,practiceAssetPath,isPracticeRead,createPracticeApi,practicePresetPlan,groupPracticeNumbers,validateBankItems,bankPayload}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const id='aabbccdd-1111-2222-3333-444455556666',placementId='aabbccdd-1111-2222-3333-444455556667',alternate='aabbccdd-1111-2222-3333-444455556668',secondId='aabbccdd-1111-2222-3333-444455556669',revision=2,hash='abcdef0123456789'.repeat(4);
const track={exam:'ЕГЭ (профильный уровень, 2027)',subject:'Математика'},oldTrack={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
const task={...track,id,revision,placementId,sourceId:'placement-source',number:14,topic:'Уравнения',subtopic:'Тригонометрические',banks:[{bankId:'project-source',title:'Проект 2027',sourceRef:'source',year:2027}],statement:[{type:'text',text:'Исходное условие 2027'},{type:'image',assetId:hash}],answerKind:'manual',choices:[]};
const old={...task,...oldTrack,placementId:undefined,number:13,sourceId:'legacy-source',answerKind:'manual'};
test('placement identity survives exact transport and old references stay byte-compatible',async()=>{
 const t=parseTask(task);assert.equal(t.placementId,placementId);assert.equal(t.number,14);assert.deepEqual(t.banks,task.banks);assert.equal(parseTask(old).placementId,undefined);assert.equal(parseTask({...old,placementId:null}).placementId,undefined);assert.equal(taskPath(old),'practice/tasks/'+id+'?revision=2');assert.equal(taskRefKey(old),id+'/2');assert.notEqual(taskRefKey(t),taskRefKey({...t,placementId:alternate}));assert.throws(()=>parseTask({...task,placementId:''}));assert.throws(()=>parseTask({...task,placementId:'https://example.test/a'}));assert.throws(()=>parseTask({...task,answer:'private'}));
 const query='?revision=2&placementId='+placementId;
 assert.equal(taskPath(t),'practice/tasks/'+id+query);assert.equal(practiceAssetPath({kind:'task',...t,assetId:hash}),'practice/tasks/'+id+'/assets/'+hash+query);
 assert.equal(practiceAssetPath({kind:'task',...old,assetId:hash}),'practice/tasks/'+id+'/assets/'+hash+'?revision=2');
 for(const path of ['practice/tasks/'+id+query,'practice/tasks/'+id+'/solution'+query])assert.ok(isPracticeRead(path));
 for(const q of ['?placementId='+placementId,'?revision=2&placementId=','?revision=2&placementId=bad','?revision=2&placementId='+placementId+'&placementId='+alternate,'?revision=2&placementId='+placementId+'&role=student'])assert.equal(isPracticeRead('practice/tasks/'+id+q),false,q);
 assert.equal(isPracticeRead('practice/variants/'+id+query),false);assert.equal(isPracticeRead('practice/skills/'+id+query),false);assert.throws(()=>practiceAssetPath({kind:'task',...t,placementId:'',assetId:hash}));
 const calls=[];let returned=t;const api=createPracticeApi({request:async(path,o)=>{calls.push({path,body:o.body});if(path.endsWith('/check'))return {kind:'manual',correct:null};if(path.includes('/solution?'))return {answer:{kind:'manual'},solutions:[{title:'Разбор 2027',blocks:task.statement}]};return returned;},readAsset:async(ref)=>{calls.push({asset:ref});return new Blob();}});const signal=new AbortController().signal;
 assert.deepEqual(await api.task(t,signal),t);await api.solution(t,signal);await api.check(t,'решение',signal);await api.asset({kind:'task',...t,assetId:hash},signal);
 assert.equal(calls[0].path,'practice/tasks/'+id+query);assert.equal(calls[1].path,'practice/tasks/'+id+'/solution'+query);assert.deepEqual(calls[2].body,{revision,answer:'решение',placementId});assert.equal(calls[3].asset.placementId,placementId);
 returned=old;await assert.rejects(api.task(t,signal));returned={...t,placementId:alternate};await assert.rejects(api.task(t,signal));returned=t;await assert.rejects(api.task(old,signal));returned=old;await api.task(old,signal);await api.check(old,'решение',signal);assert.deepEqual(calls.at(-1).body,{revision,answer:'решение'});
});
test('constructor and ready variants keep placement pins; old historical duplicates unchanged',async()=>{
 let tasks=[{id,revision,placementId},{id:secondId,revision,placementId:alternate}];const calls=[];const input={...track,id:secondId,title:'2027',selections:[{number:14,count:1},{number:15,count:1}]};
 const api=createPracticeApi({request:async(path,o)=>{calls.push({path,body:o.body});return {...track,id:secondId,title:'2027',personal:true,taskCount:tasks.length,tasks};},readAsset:async()=>new Blob()});const signal=new AbortController().signal;
 assert.deepEqual((await api.createVariant(input,signal)).tasks,tasks);assert.deepEqual(calls[0].body,input);assert.deepEqual((await api.variant(secondId,signal)).tasks,tasks);
 tasks=[{id,revision,placementId},{id,revision,placementId:alternate}];await assert.rejects(api.createVariant(input,signal));tasks=[{id,revision},{id,revision}];assert.deepEqual((await api.variant(secondId,signal)).tasks,tasks);
 const topics=Array.from({length:20},(_,i)=>({...track,number:i+1,topic:'Источник',subtopic:null,count:1}));assert.equal(practicePresetPlan(track,topics,1).full.length,13);assert.equal(practicePresetPlan(track,topics,2).full.length,7);assert.equal(groupPracticeNumbers(track,topics)[5].label,'Случайные величины');
});
test('legacy homework fails closed rather than converting placement to canonical pins',()=>{
 assert.throws(()=>validateBankItems([task]),/в Практике/);assert.throws(()=>bankPayload({mode:'bank',bankItems:[task]}),/в Практике/);assert.deepEqual(bankPayload({mode:'bank',bankItems:[old]}).items,[{taskId:id,revision}]);
});
