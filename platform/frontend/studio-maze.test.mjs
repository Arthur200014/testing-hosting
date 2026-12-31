import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/maze-model';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioMaze,validateStudioDocument,validateStudioPublishedView,replayMazePreview,readMazeState,readMazeProgress,parseStudioNumericAnswer,matchesStudioPreviewRubric}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const lesson=block=>({schemaVersion:1,title:'Maze',pages:[{id:'p',blocks:[block]}]});
const numeric=(a,r)=>{const n=parseStudioNumericAnswer(a);return n===null?null:matchesStudioPreviewRubric(n,r);};
const cmd=(operationId,nodeId,answer)=>({operationId,nodeId,kind:answer===undefined?'continue':'answer',...(answer===undefined?{}:{answer})});
test('maze author schema is accepted; public projection rejects any rubric',()=>{
 const block=createStudioMaze('maze');
 assert.deepEqual(validateStudioDocument(lesson(block)),[]);
 assert.notEqual(validateStudioPublishedView(lesson(block)).length,0);
 const {rubric,...visible}=block;
 assert.deepEqual(validateStudioPublishedView(lesson(visible)),[]);
});
test('schema forbids skipped nodes, correction bypass, invalid private choice, duplicates and unsafe texts',()=>{
 for(const mutate of [
  b=>b.config.nodes[0].next='exit',
  b=>b.config.nodes[0].next='q-1',
  b=>b.config.nodes[1].returnTo='q-2',
  b=>b.rubric.answers[1].correctChoice='invalid',
  b=>b.config.nodes[2].options[0].label=b.config.nodes[2].options[1].label,
  b=>b.config.nodes[0].prompt='<svg onload=x>',
  b=>b.config.nodes[0].score=100,
 ]){
  const block=createStudioMaze('maze');mutate(block);
  assert.notEqual(validateStudioDocument(lesson(block)).length,0);
 }
});
test('local teacher preview resolves explicit wrong/remedial/retry/correct choice and exact replay',()=>{
 const b=createStudioMaze('maze');
 const wrong=cmd('op1','q-1','5'),retry=cmd('op2','c-1'),right=cmd('op3','q-1','6,0'),choice=cmd('op4','q-2','b');
 assert.deepEqual(replayMazePreview(b,[wrong],numeric),{nodeId:'c-1',completed:false,solved:[],steps:1,lastResult:'wrong'});
 assert.deepEqual(replayMazePreview(b,[wrong,retry,right,choice,choice],numeric),{nodeId:'exit',completed:true,solved:['q-1','q-2'],steps:4,lastResult:'correct'});
 assert.equal(replayMazePreview(b,[wrong,retry,{...wrong,answer:'6'}],numeric),null);
 assert.equal(replayMazePreview(b,[choice],numeric),null);
 assert.equal(replayMazePreview(b,[wrong,right],numeric),null);
});
test('server reply reader fails closed on unknown node/keys, unexpected grade, malformed sequence and forged completion flag',()=>{
 const b=createStudioMaze('maze'),valid={nodeId:'q-2',completed:false,solved:['q-1'],steps:1,lastResult:'correct'};
 assert.deepEqual(readMazeState(valid,b.config),valid);
 for(const malformed of [{...valid,points:100},{...valid,nodeId:'unknown'},{...valid,solved:['unknown']},{...valid,completed:true},{...valid,steps:81}])
  assert.throws(()=>readMazeState(malformed,b.config));
});

test('durable route reader accepts own moves but rejects rubric, duplicate IDs and stale state',()=>{
 const b=createStudioMaze('maze'),one={operationId:'00009990-0000-4000-8000-000000009990',nodeId:'q-1',kind:'answer',answer:'5'};
 const two={operationId:'00009991-0000-4000-8000-000000009990',nodeId:'c-1',kind:'continue',answer:null};
 const state={nodeId:'q-1',completed:false,solved:[],steps:2,lastResult:'continued'};
 assert.deepEqual(readMazeProgress({commands:[one,two],state},b.config),{history:[one,{operationId:two.operationId,nodeId:two.nodeId,kind:two.kind}],state});
 for(const malformed of [{commands:[one,one],state},{commands:[one,two],state:{...state,steps:1}},{commands:[one,two],state,rubric:b.rubric},{commands:[one,{...two,correct:true}],state}])assert.throws(()=>readMazeProgress(malformed,b.config));
});
