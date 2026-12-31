import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/safe-quest-model';
 export {createStudentStudioApi} from './src/cabinet/student/studio/student-studio-api';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createSafeQuest,validateStudioDocument,validateStudioPublishedView,replaySafePreview,readSafeState,readSafeProgress,parseStudioNumericAnswer,matchesStudioPreviewRubric,createStudentStudioApi}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const block=createSafeQuest('safe-a'); const {rubric,...visible}=block;
const doc=b=>({schemaVersion:1,title:'Quest',pages:[{id:'p',blocks:[b]}]});
const numeric=(a,r)=>{const n=parseStudioNumericAnswer(a);return n===null?null:matchesStudioPreviewRubric(n,r);};
const uuid=i=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
const answer=(i,lockId,phase,ans)=>({operationId:uuid(i),kind:'answer',lockId,challenge:lockId+':'+phase,answer:ans});
const open=(i,code)=>({operationId:uuid(i),kind:'open',answer:code});
test('safe authored block validates; public descriptor contains no rubric or question; fake bank and duplicate author IDs rejected',()=>{
 assert.deepEqual(validateStudioDocument(doc(block)),[]);assert.deepEqual(validateStudioPublishedView(doc(visible)),[]);assert.notEqual(validateStudioPublishedView(doc(block)).length,0);
 for(const mutate of [b=>b.rubric.pockets[0].primary.source='practice',b=>b.rubric.pockets[0].primary.id=b.rubric.pockets[0].remedial.id,b=>b.rubric.pockets[0].fragment='12',b=>b.rubric.pockets[0].primary.prompt='<svg/>',b=>b.rubric.pockets[0].remedial.prompt=b.rubric.pockets[0].primary.prompt,b=>b.config.pockets[0].question='leaked']){
  const b=structuredClone(block);mutate(b);assert.notEqual(validateStudioDocument(doc(b)).length,0);
 }
});
test('independent player route, required distinct correction, exact code and no premature opening',()=>{
 const wrong=answer(1,'sign','primary','plus'),eq=answer(2,'equation','primary','4'),correction=answer(3,'sign','remedial','pos'),frac=answer(4,'fraction','primary','1,0'),sign=answer(5,'sign','primary','minus');
 const progress=replaySafePreview(block,[wrong,eq],numeric);assert.equal(progress.pockets[1].phase,'remedial');assert.equal(progress.pockets[1].fragment,null);assert.equal(progress.pockets[2].fragment,'7');assert.equal(progress.ready,false);
 assert.equal(replaySafePreview(block,[wrong,sign],numeric),null);assert.equal(replaySafePreview(block,[wrong,eq,open(6,'827')],numeric),null);
 const solved=replaySafePreview(block,[wrong,eq,correction,frac,sign,open(6,'827')],numeric);assert.equal(solved.opened,true);assert.equal(solved.steps,6);
 assert.deepEqual(readSafeState(solved,block.config),solved);
});
test('strict response and progress reader fail closed on secret, future prompt, mismatched phase, forged readiness or duplicate moves',()=>{
 const first=answer(1,'sign','primary','plus'),state=replaySafePreview(block,[first],numeric);
 assert.deepEqual(readSafeProgress({commands:[first],state},block.config),{history:[first],state});
 for(const mutate of [s=>s.pockets[1].fragment='2',s=>s.pockets[1].question.correctChoice='pos',s=>s.pockets[1].question.challenge='sign:primary',s=>s.ready=true,s=>s.opened=true,s=>s.pockets[0].privatePin='foo',s=>s.pockets[0].question.futurePrompt='foo',s=>s.points=10]){
  const s=structuredClone(state);mutate(s);assert.throws(()=>readSafeState(s,block.config));
 }
 assert.throws(()=>readSafeProgress({commands:[first,first],state},block.config));
});
test('student adapter uses one generic authorized game path and sends only raw bounded commands',async()=>{
 const assignment={id:uuid(77),title:'Quest',version:1,document:doc(visible),attempt:null};const command=answer(1,'sign','primary','plus');
 const initial=replaySafePreview(block,[],numeric),next=replaySafePreview(block,[command],numeric),calls=[];
 const api=createStudentStudioApi({request:async(path,body)=>{calls.push({path,body});return body===undefined?{commands:[],state:initial}:next;}});
 const signal=new AbortController().signal;
 assert.equal((await api.readSafe(assignment,'safe-a',signal)).state.steps,0);
 assert.equal((await api.checkSafe(assignment,'safe-a',[command],signal)).steps,1);
 assert.deepEqual(calls,[{path:`student/studio/assignments/${assignment.id}/games/safe-quest/safe-a/progress`,body:undefined},{path:`student/studio/assignments/${assignment.id}/games/safe-quest/safe-a/progress`,body:{commands:[command]}}]);
 await assert.rejects(api.checkSafe(assignment,'unknown',[command],signal));
});
