import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {outputFiles}=await build({stdin:{resolveDir:dirname(fileURLToPath(import.meta.url)),loader:'ts',contents:`
 export * from './src/cabinet/shared/practice/practice-context';
 export * from './src/cabinet/teacher/studio/studio-context';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {resolvePracticeTrack,initialPracticeBank,practiceContextScope,resolveStudioTarget,resolveStudioParticipants}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const oge={exam:'ОГЭ',subject:'Математика'},ege={exam:'ЕГЭ (профильный уровень)',subject:'Математика'},base={exam:'ЕГЭ (базовый уровень)',subject:'Математика'};
test('resolve stable programme codes, fail closed for mixed/unknown tracks and do not infer from names',()=>{
 const catalog={tracks:[oge,ege,base]};
 assert.equal(resolvePracticeTrack(catalog,{}),null);
 assert.equal(resolvePracticeTrack(catalog,{label:'ОГЭ'}),null);
 assert.equal(resolvePracticeTrack(catalog,{programCode:'OGE_MATH'}),oge);
 assert.equal(resolvePracticeTrack(catalog,{programCode:'EGE_MATH'}),null);
 assert.equal(resolvePracticeTrack(catalog,{programCode:'EGE_MATH_PROFILE'}),ege);
 assert.equal(resolvePracticeTrack(catalog,{track:{exam:'ОГЭ',subject:'Математика'}}),oge);
 assert.equal(resolvePracticeTrack({tracks:[ege]},{programCode:'OGE_MATH'}),null);
 assert.equal(resolvePracticeTrack({tracks:[ege]},{programCode:'GENERAL'}),ege);
});
test('inherit exact number/topic and scope independently by actual context',()=>{
 const topics=[{...oge,number:8,topic:'Степени',subtopic:'Показатель',count:3},{...ege,number:8,topic:'Чужая',subtopic:'Показатель',count:3}];
 assert.equal(initialPracticeBank(oge,topics,{number:8,topic:'Степени',subtopic:'Показатель'}).number,'8');
 assert.ok(initialPracticeBank(oge,topics,{number:8,topic:'Степени',subtopic:'Показатель'}).scope);
 assert.deepEqual(initialPracticeBank(oge,topics,{number:18,topic:'Степени'}),{number:'',scope:''});
 assert.equal(initialPracticeBank(oge,topics,{number:8,topic:'Чужая',subtopic:'Показатель'}).scope,'');
 assert.notEqual(practiceContextScope({classId:'one',lessonId:'x'}),practiceContextScope({classId:'one',lessonId:'y'}));
});
test('studio only resolves exact permitted target/member(s); no first group fallback',()=>{
 const targets=[{id:'one',kind:'individual',members:[{id:'p'}]},{id:'group',kind:'group',members:[{id:'p'},{id:'q'}]}];
 assert.equal(resolveStudioTarget(targets,{membershipId:'p'}),null);
 assert.equal(resolveStudioTarget(targets,{classId:'group',classKind:'individual'}),null);
 assert.equal(resolveStudioTarget(targets,{classId:'group',classKind:'group'}),targets[1]);
 assert.deepEqual(resolveStudioParticipants(targets[1],{participantIds:['p','q']},6),['p','q']);
 assert.deepEqual(resolveStudioParticipants(targets[1],{participantIds:['p','other']},6),[]);
 assert.deepEqual(resolveStudioParticipants(targets[1],{participantIds:['p','q']},1),[]);
 assert.deepEqual(resolveStudioParticipants(targets[0],null,1),['p']);
});
