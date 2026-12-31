import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const built=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/math-sort-model';
 export * from './src/cabinet/shared/studio/annotation-model';
 export * from './src/cabinet/student/studio/student-studio-api';
 export {validStudioGameProgressPath} from './src/cabinet/student/session-controller';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioMathSort,validateStudioDocument,validateStudioPublishedView,readSortState,readSortProgress,createStudentStudioApi,questionIds,validStudioGameProgressPath,annotationSurfaceParts,annotationRoleCanWrite}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const {cases}=JSON.parse(await readFile(new URL('../tests/Platform.Api.IntegrationTests/Fixtures/studio-math-sort.json',import.meta.url)));
const fixture=cases.find(x=>x.id==='power-structures'),d=fixture.definition,a=d.rules[0];
const make=(item=fixture)=>{const {version,rules,explanation,...config}=structuredClone(item.definition);return {id:'sort',type:'math-sort',version,config,rubric:{rules,explanation}};};
const publicBlock=(item=fixture)=>({id:'sort',type:'math-sort',version:1,config:{title:item.definition.title,mode:item.definition.mode,cardCount:item.definition.cards.length,bucketCount:item.definition.buckets.length}});
const lesson=block=>({schemaVersion:1,title:'Studio',pages:[{id:'p',blocks:[block]}]});
const pub=publicBlock().config;
const blank=()=>({...make().config,cards:d.cards.map(c=>({...c,phase:'unplaced',placedBucketIds:[],remediation:null,mistakes:0,feedback:null})),moves:0,mistakes:0,hintsUsed:0,lastOutcome:null,feedback:null,completed:false});
const wrong=()=>{const s=blank();Object.assign(s,{moves:1,mistakes:1,lastOutcome:'wrong',feedback:a.hint});Object.assign(s.cards[0],{phase:'remedial',remediation:{prompt:a.correction.prompt,choices:a.correction.choices},mistakes:1,feedback:a.hint});return s;};
const placed=()=>{const s=blank();Object.assign(s,{moves:1,lastOutcome:'correct',feedback:a.explanation});Object.assign(s.cards[0],{phase:'placed',placedBucketIds:[...a.acceptedPlacements[0]],feedback:a.explanation});return s;};
const uuid=n=>'00000001-1111-4000-8000-'+String(n).padStart(12,'0');
test('all reviewed decks and separate authored demo admit exact private/public shapes',()=>{
 for(const c of cases){assert.deepEqual(validateStudioDocument(lesson(make(c))),[]);assert.deepEqual(validateStudioPublishedView(lesson(publicBlock(c))),[]);}
 assert.deepEqual(validateStudioDocument(lesson(createStudioMathSort('new'))),[]);
 assert.deepEqual(questionIds(lesson(publicBlock())),[]);
 assert.notEqual(validateStudioPublishedView(lesson(make())).length,0);assert.notEqual(validateStudioDocument(lesson(publicBlock())).length,0);
 const leaked=publicBlock();leaked.config.cards=d.cards;assert.notEqual(validateStudioPublishedView(lesson(leaked)).length,0);
});
test('strict classification rejects disguised matching, forged alternatives and mismatched correction',()=>{
 const mutations=[
  ['invalid_sort_rule',b=>b.rubric.rules[0].acceptedPlacements=[['nested'],['product']]],
  ['invalid_sort_placement',b=>b.rubric.rules[0].acceptedPlacements=[['nested','nested']]],
  ['invalid_sort_placement',b=>b.rubric.rules[0].acceptedPlacements=[['forged']]],
  ['invalid_sort_correction',b=>b.rubric.rules[0].correction.prompt=b.config.cards[0].label],
  ['invalid_sort_correction',b=>b.rubric.rules[0].correction.correctChoiceId='missing'],
  ['degenerate_sort',b=>b.config.buckets.push({id:'unused',label:'Ненужная',criterion:'Не относится'})],
  ['degenerate_sort',b=>b.rubric.rules.forEach(r=>r.acceptedPlacements=[['nested','product','quotient']])],
 ];
 for(const [code,mutate] of mutations){const b=make();mutate(b);assert.equal(validateStudioDocument(lesson(b))[0]?.code,code);}
 const alt=make(cases.find(x=>x.id==='equation-methods'));assert(alt.rubric.rules.some(x=>x.acceptedPlacements.length>1));assert.deepEqual(validateStudioDocument(lesson(alt)),[]);alt.rubric.rules[0].acceptedPlacements=[['linear','factor']];assert.equal(validateStudioDocument(lesson(alt))[0]?.code,'invalid_sort_placement');
});
test('student stage decoder admits only intentional public deck and correction stage, no private keys or invalid order',()=>{
 for(const s of [blank(),wrong(),placed()])assert.deepEqual(readSortState(s,pub),s);
 const mutations=[s=>s.rules=d.rules,s=>s.cards[0].remediation={...s.cards[0].remediation,correctChoiceId:a.correction.correctChoiceId},s=>s.cards[0].remediation=null,s=>s.cards[0].phase='placed',s=>s.cards[0].mistakes=0,s=>s.cards[0].placedBucketIds=['forged'],s=>s.completed=true,s=>s.moves=0];
 for(const mutate of mutations){const s=wrong();mutate(s);assert.throws(()=>readSortState(s,pub));}
 const s=placed();s.cards[0].placedBucketIds.reverse();assert.throws(()=>readSortState(s,pub));
 const clean=blank();clean.cards[0].feedback='secret';assert.throws(()=>readSortState(clean,pub));
});
test('durable exact history preserves original selection order and same assignment route only',async()=>{
 const command={operationId:uuid(1),kind:'place',cardId:a.cardId,bucketIds:['product','nested']};
 assert.deepEqual(readSortProgress({commands:[{...command,choiceId:null}],state:placed()},pub),{history:[command],state:placed()});
 assert.throws(()=>readSortProgress({commands:[{...command,bucketIds:['forged']}],state:placed()},pub));
 assert.throws(()=>readSortProgress({commands:[{...command,choiceId:'forged'}],state:placed()},pub));
 assert.throws(()=>readSortProgress({commands:[command,command],state:{...placed(),moves:2}},pub));
 const second=d.rules[1],parallel=wrong();Object.assign(parallel,{moves:2,lastOutcome:'correct',feedback:second.explanation});Object.assign(parallel.cards[1],{phase:'placed',placedBucketIds:[...second.acceptedPlacements[0]],feedback:second.explanation});
 const firstWrong={operationId:uuid(8),kind:'place',cardId:a.cardId,bucketIds:['nested'],choiceId:null},secondCommand={operationId:uuid(9),kind:'place',cardId:second.cardId,bucketIds:[...second.acceptedPlacements[0]],choiceId:null};
 assert.equal(readSortProgress({commands:[firstWrong,secondCommand],state:parallel},pub).state.cards[0].phase,'remedial');

 const signal=new AbortController().signal,calls=[],assignment={id:uuid(2),title:'Studio',version:1,document:lesson(publicBlock()),attempt:null};
 const api=createStudentStudioApi({request:async(path,body,options)=>{calls.push({path,body,signal:options.signal});return body?placed():{commands:[],state:blank()};}});
 await api.readSort(assignment,'sort',signal);await api.checkSort(assignment,'sort',[command],signal);
 const path='student/studio/assignments/'+assignment.id+'/games/math-sort/sort/progress';
 assert.deepEqual(calls,[{path,body:undefined,signal},{path,body:{commands:[command]},signal}]);await assert.rejects(api.checkSort(assignment,'forged',[command],signal));
 assert(validStudioGameProgressPath(path));for(const bad of [path+'/',path+'?x=1',path+'\n',path.replace('math-sort','math-sort-v2'),path.replace('/sort/','/%2e%2e/')])assert(!validStudioGameProgressPath(bad));
});
test('sorting board uses one bounded personal annotation scene, not a shared private state',()=>{
 const doc=lesson(publicBlock());assert.equal(annotationSurfaceParts(doc,'p0.b0'),null);assert.equal(annotationSurfaceParts(doc,'p0.b0.s0')?.sceneIndex,0);assert.equal(annotationSurfaceParts(doc,'p0.b0.s1'),null);
 assert.equal(annotationRoleCanWrite(doc,'p0.b0.s0','student','shared','shared'),false);assert.equal(annotationRoleCanWrite(doc,'p0.b0.s0','student','personal','teacher-led'),true);
});
