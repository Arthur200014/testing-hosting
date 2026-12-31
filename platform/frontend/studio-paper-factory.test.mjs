import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/paper-factory-model';
 export * from './src/cabinet/shared/studio/annotation-model';
 export {createStudentStudioApi} from './src/cabinet/student/studio/student-studio-api';
 export {validStudioGameProgressPath} from './src/cabinet/student/session-controller';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createPaperFactory,validateStudioDocument,validateStudioPublishedView,replayPaperPreview,readPaperState,readPaperProgress,parseStudioNumericAnswer,matchesStudioPreviewRubric,createStudentStudioApi,validStudioGameProgressPath,annotationSurfaceParts,annotationRoleCanWrite}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const block=createPaperFactory('factory-a'),{rubric,...visible}=block,doc=b=>({schemaVersion:1,title:'Factory',pages:[{id:'p',blocks:[b]}]});
const uuid=i=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
const answer=(i,stage,ans,phase='primary')=>({operationId:uuid(i),kind:'answer',stage,challenge:stage+':'+phase,answer:ans});
const matches=(raw,key)=>{const n=parseStudioNumericAnswer(raw);return n===null?null:matchesStudioPreviewRubric(n,key);};
const replay=history=>replayPaperPreview(block,history,matches);
test('native authored/public schema and bounded annotation: no bank fake, infeasible facts or exposed rubric',()=>{
 assert.deepEqual(validateStudioDocument(doc(block)),[]);assert.deepEqual(validateStudioPublishedView(doc(visible)),[]);assert.notEqual(validateStudioPublishedView(doc(block)).length,0);
 for(const mutate of [b=>b.rubric.source='practice',b=>b.rubric.openingA3=9,b=>b.rubric.openingRubles=55,b=>b.rubric.officeSheets=10,b=>b.config.orderCount=6,b=>b.config.theme='tires',b=>b.rubric.expectedAnswer=10]){const b=structuredClone(block);mutate(b);assert.notEqual(validateStudioDocument(doc(b)).length,0);}
 assert.ok(annotationSurfaceParts(doc(visible),'p0.b0.s10'));assert.equal(annotationSurfaceParts(doc(visible),'p0.b0.s11'),null);assert.equal(annotationSurfaceParts(doc(visible),'p0.b0'),null);assert.equal(annotationRoleCanWrite(doc(visible),'p0.b0.s2','student','shared','shared'),false);
});
test('correct real resource operations, wrong has no cash change and must solve correction first',()=>{
 const wrong=answer(1,'cut','11'),remedy=answer(2,'cut','6','remedial'),cut=answer(3,'cut','10'),pack=answer(4,'pack','4'),source=answer(5,'source','4'),ship=answer(6,'ship','120'),close=answer(7,'close','64');
 const first=replay([]),afterWrong=replay([wrong]);assert.equal(afterWrong.phase,'remedial');assert.deepEqual(afterWrong.resources,first.resources);assert.equal(replay([wrong,cut]),null);
 const a=replay([wrong,remedy,cut]),b=replay([wrong,remedy,cut,pack]),c=replay([wrong,remedy,cut,pack,source]),d=replay([wrong,remedy,cut,pack,source,ship]),final=replay([wrong,remedy,cut,pack,source,ship,close]);
 assert.deepEqual([a.resources.a3,a.resources.a4,a.resources.cashRubles],[8,20,300]);assert.equal(b.resources.cashRubles,260);assert.equal(c.resources.cashRubles,244);assert.equal(d.resources.cashRubles,364);assert.equal(final.completed,true);assert.equal(final.sharedPrompt,first.sharedPrompt);
 assert.deepEqual(readPaperState(final,visible.config),final);
});
test('progress reader rejects hidden keys, forged completion, scene mismatch and duplicated operation',()=>{
 const command=answer(1,'cut','11'),state=replay([command]);assert.deepEqual(readPaperProgress({commands:[command],state},visible.config),{history:[command],state});
 for(const mutate of [s=>s.rubric={},s=>s.resources.expected=10,s=>s.resources.cashRubles=-1,s=>s.completed=true,s=>s.question.challenge='cut:primary',s=>s.orders[0].status='done',s=>s.question.correctAnswer=6]){const s=structuredClone(state);mutate(s);assert.throws(()=>readPaperState(s,visible.config));}
 assert.throws(()=>readPaperProgress({commands:[command,command],state},visible.config));
});
test('actual student adapter reuses bounded exact typed game path',async()=>{
 const assignment={id:uuid(77),title:'Factory',version:1,document:doc(visible),attempt:null},command=answer(1,'cut','11'),first=replay([]),next=replay([command]),calls=[];
 const api=createStudentStudioApi({request:async(path,body)=>{calls.push({path,body});return body===undefined?{commands:[],state:first}:next;}}),signal=new AbortController().signal;
 assert.equal((await api.readFactory(assignment,'factory-a',signal)).state.steps,0);assert.equal((await api.checkFactory(assignment,'factory-a',[command],signal)).phase,'remedial');
 const path=`student/studio/assignments/${assignment.id}/games/paper-factory/factory-a/progress`;assert.equal(validStudioGameProgressPath(path),true);assert.deepEqual(calls,[{path,body:undefined},{path,body:{commands:[command]}}]);
 await assert.rejects(api.checkFactory(assignment,'unknown',[command],signal));
});
