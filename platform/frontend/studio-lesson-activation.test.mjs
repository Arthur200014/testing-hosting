import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/cabinet/shared/studio/lesson-activation.ts',import.meta.url))],bundle:true,format:'esm',write:false,logLevel:'silent'});
const {parseLessonActivation,mergeLessonActivation,activationKey,activationCommand,activationPath}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const lessonId='11111111-2222-4333-8444-000000000001',sessionId='11111111-2222-4333-8444-000000000002';
const board={lessonId,revision:0,sessionId:null},lecture={lessonId,revision:1,sessionId};
test('activation pointer pins exact scheduled lesson, bounded revision and material identity',()=>{
 assert.deepEqual(parseLessonActivation(board,lessonId),board);
 assert.deepEqual(parseLessonActivation(lecture,lessonId),lecture);
 for(const wrong of [{...board,lessonId:sessionId},{...board,revision:-1},{...board,revision:10001},{...board,revision:1.2},{...board,sessionId},{...lecture,sessionId:'fake'}])
  assert.throws(()=>parseLessonActivation(wrong,lessonId));
 assert.throws(()=>activationPath('student','../foreign'));
 assert.equal(activationPath('student',lessonId),'student/lessons/'+lessonId+'/studio-active-material');
});
test('stale response cannot overwrite newer selection; terminal board projection may reuse its revision',()=>{
 const closed={...lecture,sessionId:null};
 assert.equal(mergeLessonActivation(lecture,board),lecture);
 assert.equal(mergeLessonActivation(lecture,closed),closed);
 assert.equal(mergeLessonActivation(closed,lecture),closed,'closed pointer never revives at same revision');
 assert.equal(mergeLessonActivation(lecture,{...lecture,sessionId:lessonId}),lecture,'same revision cannot substitute another material');
 assert.notEqual(activationKey(lecture),activationKey(closed));
 const command=activationCommand(board,sessionId);
 assert.equal(command.expectedRevision,0);assert.equal(command.sessionId,sessionId);assert.match(command.operationId,/^[a-f0-9-]{36}$/);
 assert.throws(()=>activationCommand({...board,revision:10000},sessionId));
});
