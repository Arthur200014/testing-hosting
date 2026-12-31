import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/detective-model';
 export * from './src/cabinet/student/studio/student-studio-api';
 export {validStudioGameProgressPath} from './src/cabinet/student/session-controller';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioDetective,validateStudioDocument,validateStudioPublishedView,readDetectiveState,readDetectiveProgress,createStudentStudioApi,questionIds,validStudioGameProgressPath}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const {definition}=JSON.parse(await readFile(new URL('../test-fixtures/studio-error-detective-oge.json',import.meta.url)));
const lesson=block=>({schemaVersion:1,title:'Studio',pages:[{id:'p',blocks:[block]}]});
const teacher=()=>({id:'detective',type:'error-detective',version:1,config:{title:definition.title,cases:structuredClone(definition.cases)},rubric:{cases:structuredClone(definition.rubrics)}});
const visible=()=>({id:'detective',type:'error-detective',version:1,config:{title:definition.title,caseCount:definition.cases.length}});
const c=definition.cases[0],r=definition.rubrics[0],publicConfig=visible().config;
const phase=(name,patch={})=>({title:definition.title,caseId:name==='finished'?null:c.id,phase:name,prompt:'Проверка',statement:name==='finished'?null:c.statement,identifiedStep:['classify','repair','review'].includes(name)?c.steps[2].label:null,diagnosedError:['repair','review'].includes(name)?c.errorTypes[2].label:null,choices:name==='find'?c.steps:name==='classify'?c.errorTypes:[],tokens:name==='repair'?c.repairTokens:[],completedCases:name==='review'?[c.id]:name==='finished'?definition.cases.map(item=>item.id):[],moves:name==='find'?0:name==='finished'?16:8,mistakes:0,hintsUsed:0,lastOutcome:name==='find'?null:'correct',feedback:name==='review'?r.explanation:null,completed:name==='finished',...patch});
const uuid='00000001-1111-4000-8000-000000000001';
test('exact teacher, public boundary and assessment exclusion',()=>{
 assert.deepEqual(validateStudioDocument(lesson(createStudioDetective('example'))),[]);
 assert.deepEqual(validateStudioDocument(lesson(teacher())),[]);
 assert.deepEqual(validateStudioPublishedView(lesson(visible())),[]);
 assert.deepEqual(questionIds(lesson(visible())),[]);
 assert.notEqual(validateStudioPublishedView(lesson(teacher())).length,0);
 const leaked=visible();leaked.config.cases=definition.cases;assert.notEqual(validateStudioPublishedView(lesson(leaked)).length,0);
 assert.notEqual(validateStudioDocument(lesson(visible())).length,0);
});
test('rejects malformed authored keys, unknown labels and invalid repairs',()=>{
 for(const change of [
  b=>b.rubric.cases[0].errorStepId='forged',
  b=>b.rubric.cases[0].acceptedRepairs[0]=['t3','t3'],
  b=>b.rubric.cases[0].acceptedRepairs.push([...b.rubric.cases[0].acceptedRepairs[0]]),
  b=>b.config.cases[0].steps[0].label='<svg/>',
  b=>b.config.cases[0].steps[0].extra='true',
  b=>b.config.cases[0].repairTokens[0].label=b.config.cases[0].repairTokens[1].label,
  b=>b.config.cases[1].id=b.config.cases[0].id,
 ]){const b=teacher();change(b);assert.notEqual(validateStudioDocument(lesson(b)).length,0);}
});
test('exact server phase response reader and history fail closed',()=>{
 for(const name of ['find','classify','repair','review','finished'])assert.deepEqual(readDetectiveState(phase(name),publicConfig),phase(name));
 for(const state of [
  {...phase('find'),phase:['find']},
  {...phase('find'),tokens:c.repairTokens},
  {...phase('find'),identifiedStep:c.steps[2].label},
  {...phase('repair'),acceptedRepairs:r.acceptedRepairs},
  {...phase('classify'),diagnosedError:'private'},
  {...phase('review'),completedCases:[]},
  {...phase('finished'),completed:false},
  {...phase('repair'),moves:81},
  {...phase('repair'),hintsUsed:9},
 ])assert.throws(()=>readDetectiveState(state,publicConfig));
 const command={operationId:uuid,caseId:c.id,kind:'find',choice:'l3',tokenIds:null},s=phase('classify',{moves:1});
 assert.deepEqual(readDetectiveProgress({commands:[command],state:s},publicConfig),{history:[{operationId:uuid,caseId:c.id,kind:'find',choice:'l3'}],state:s});
 assert.throws(()=>readDetectiveProgress({commands:[command,command],state:{...s,moves:2}},publicConfig));
 assert.throws(()=>readDetectiveProgress({commands:[{...command,answer:true}],state:s},publicConfig));
});
test('actual student adapter transports only scoped raw moves, rejects wrong block',async()=>{
 const assignment={id:uuid,title:'Studio',version:1,document:lesson(visible()),attempt:null},commands=[{operationId:uuid,caseId:c.id,kind:'find',choice:'l3'}],calls=[];
 const signal=new AbortController().signal;
 const session={request:async(path,body,options)=>{calls.push({path,body,signal:options.signal});return body?phase('classify',{moves:1}):{commands:[],state:phase('find')};}};
 const api=createStudentStudioApi(session);
 await api.readDetective(assignment,'detective',signal);
 await api.checkDetective(assignment,'detective',commands,signal);
 assert.deepEqual(calls,[
  {path:'student/studio/assignments/'+uuid+'/games/error-detective/detective/progress',body:undefined,signal},
  {path:'student/studio/assignments/'+uuid+'/games/error-detective/detective/progress',body:{commands},signal},
 ]);
 await assert.rejects(api.checkDetective(assignment,'not-in-publication',commands,signal));
});

test('session transport allows exact native game paths only, no unknown mechanics or path traversal',()=>{
 const base='student/studio/assignments/'+uuid+'/games/';
 for(const type of ['maze','error-detective','safe-quest','proof-bridge','paper-factory'])assert.equal(validStudioGameProgressPath(base+type+'/valid-block_1/progress'),true);
 for(const path of [
  base+'unknown/detective/progress',base+'ERROR-DETECTIVE/detective/progress',base+'maze/detective/progress?x=1',
  base+'maze/detective/progress/',base+'maze/detective/progress\n',base+'maze/%2e%2e/progress',
  base+'maze/../progress',base+'maze/invalid block/progress',base+'maze/'+('a'.repeat(65))+'/progress',
  'teacher/studio/assignments/'+uuid+'/games/error-detective/detective/progress',
  'student/studio/assignments/00000000-0000-0000-0000-000000000000/games/maze/detective/progress',
 ])assert.equal(validStudioGameProgressPath(path),false,path);
});
