import assert from 'node:assert/strict';
import test from 'node:test';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const root=dirname(fileURLToPath(import.meta.url));
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export * from './src/cabinet/shared/studio/document';
 export * from './src/cabinet/shared/studio/proof-bridge-model';
 export * from './src/cabinet/shared/studio/annotation-model';
 export * from './src/cabinet/student/studio/student-studio-api';
 export {validStudioGameProgressPath} from './src/cabinet/student/session-controller';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {createStudioProofBridge,validateStudioDocument,validateStudioPublishedView,readBridgeState,readBridgeProgress,createStudentStudioApi,questionIds,validStudioGameProgressPath,annotationSurfaceParts,annotationRoleCanWrite}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const {cases}=JSON.parse(await readFile(new URL('../tests/Platform.Api.IntegrationTests/Fixtures/studio-proof-bridge.json',import.meta.url)));
const fixture=cases.find(c=>c.id==='ege-17-25-a'),d=fixture.definition;
const make=(item=fixture)=>{const {version,rules,explanation,...config}=structuredClone(item.definition);return {id:'bridge',type:'proof-bridge',version,config,rubric:{rules,explanation}};};
const publicBlock=(item=fixture)=>({id:'bridge',type:'proof-bridge',version:1,config:{title:item.definition.title,claimCount:item.definition.claims.length,goalCount:item.definition.goalIds.length}});
const lesson=block=>({schemaVersion:1,title:'Studio',pages:[{id:'p',blocks:[block]}]});
const pub=publicBlock().config;
const state=(path=[],patch={})=>{
 const config=make().config,known=new Set(config.givenIds);
 const steps=path.map(i=>{const r=d.rules.find(r=>r.id===i);known.add(r.claimId);return {claimId:r.claimId,reasonId:r.reasonId,premiseIds:r.premiseIds};});
 return {...config,steps,establishedIds:config.claims.filter(c=>known.has(c.id)).map(c=>c.id),moves:path.length,mistakes:0,hintsUsed:0,lastOutcome:path.length?'correct':null,feedback:path.length?'Связь обоснована.':null,completed:false,...patch};
};
const uuid='00000001-1111-4000-8000-000000000001';
test('four pinned native author DAGs and default template validate; public block rejects all proof decks/keys',()=>{
 for(const item of cases){assert.deepEqual(validateStudioDocument(lesson(make(item))),[]);assert.deepEqual(validateStudioPublishedView(lesson(publicBlock(item))),[]);}
 assert.deepEqual(validateStudioDocument(lesson(createStudioProofBridge('example'))),[]);
 assert.deepEqual(questionIds(lesson(publicBlock())),[]);
 assert.notEqual(validateStudioPublishedView(lesson(make())).length,0);
 const leaked=publicBlock();leaked.config.claims=d.claims;assert.notEqual(validateStudioPublishedView(lesson(leaked)).length,0);
 assert.notEqual(validateStudioDocument(lesson(publicBlock())).length,0);
});
test('teacher DAG validator rejects circular, unreachable, irrelevant and duplicate rules; no forged keys',()=>{
 const changes=[
  ['cyclic_bridge',b=>b.rubric.rules.push({id:'cycle',claimId:'ratio',reasonId:'substitution',premiseIds:['half'],hint:'Цикл'})],
  ['unreachable_bridge_claim',b=>{b.rubric.rules=b.rubric.rules.filter(r=>r.claimId!=='half');}],
  ['duplicate_bridge_rule',b=>{const r=b.rubric.rules.find(x=>x.id==='d03');b.rubric.rules.push({...r,id:'copy',premiseIds:[...r.premiseIds].reverse()});}],
  ['irrelevant_bridge_claim',b=>{b.config.claims.push({id:'irrelevant',label:'Лишняя карточка'});b.rubric.rules.push({id:'extra',claimId:'irrelevant',reasonId:'median-def',premiseIds:['medians'],hint:'Нет связи с целью'});}],
  ['invalid_bridge_rule',b=>{b.rubric.rules[0].premiseIds=['forged'];}],
  ['invalid_bridge_definition',b=>{b.config.goalIds=['medians'];}],
  ['invalid_bridge_definition',b=>{b.config.claims[0].label='<svg/>'; }],
 ];
 for(const [code,mutate] of changes){const b=make();mutate(b);assert.equal(validateStudioDocument(lesson(b))[0]?.code,code);}
});
test('server state decoder validates established edges in proven order and never accepts private rule leakage',()=>{
 for(const path of [[],['d02'],['d02','d03','d01'],['d02','d03','d01','d05','d06','d07']])assert.deepEqual(readBridgeState(state(path),pub),state(path));
 const complete=state(['d01','d02','d03','d04'],{moves:5,lastOutcome:'finished',feedback:d.explanation,completed:true});assert.deepEqual(readBridgeState(complete,pub),complete);
 for(const malformed of [
  {...state([]),rules:d.rules},
  {...state([]),score:1},
  state(['d03']), // depends on unproven ratio
  state(['d02'],{establishedIds:['medians','given','ratio','goal']}),
  state(['d02'],{moves:2}),
  state(['d02'],{completed:true,lastOutcome:'finished',moves:2}),
  state(['d02'],{steps:[{claimId:'ratio',reasonId:'forged',premiseIds:['medians']}]}),
  state(['d02'],{lastOutcome:'private'}),
 ])assert.throws(()=>readBridgeState(malformed,pub));
});
test('durable learner history and scoped student adapter use exact raw commands',async()=>{
 const command={operationId:uuid,kind:'prove',claimId:'ratio',reasonId:'centroid',premiseIds:['medians']};
 assert.deepEqual(readBridgeProgress({commands:[command],state:state(['d02'])},pub),{history:[command],state:state(['d02'])});
 assert.throws(()=>readBridgeProgress({commands:[command,command],state:state(['d02'],{moves:2,mistakes:1})},pub));
 assert.throws(()=>readBridgeProgress({commands:[{...command,premiseIds:['forged']}],state:state(['d02'])},pub));
 const calls=[],signal=new AbortController().signal;
 const assignment={id:uuid,title:'Studio',version:1,document:lesson(publicBlock()),attempt:null};
 const api=createStudentStudioApi({request:async(path,body,options)=>{calls.push({path,body,signal:options.signal});return body?state(['d02']):{commands:[],state:state([])};}});
 await api.readBridge(assignment,'bridge',signal);await api.checkBridge(assignment,'bridge',[command],signal);
 const path='student/studio/assignments/'+uuid+'/games/proof-bridge/bridge/progress';
 assert.deepEqual(calls,[{path,body:undefined,signal},{path,body:{commands:[command]},signal}]);
 await assert.rejects(api.checkBridge(assignment,'other',[command],signal));
 assert(validStudioGameProgressPath(path));
 for(const bad of [path+'/',path+'?x=1',path+'\n',path.replace('proof-bridge','unknown'),path.replace('/bridge/','/%2e%2e/')])assert(!validStudioGameProgressPath(bad),bad);
});
test('proof board drawing uses one bounded private scene, not shared student strokes or rule IDs',()=>{
 const doc=lesson(publicBlock());
 assert.equal(annotationSurfaceParts(doc,'p0.b0'),null);
 assert.equal(annotationSurfaceParts(doc,'p0.b0.s0')?.sceneIndex,0);
 assert.equal(annotationSurfaceParts(doc,'p0.b0.s1'),null);
 assert.equal(annotationRoleCanWrite(doc,'p0.b0.s0','student','shared','shared'),false);
 assert.equal(annotationRoleCanWrite(doc,'p0.b0.s0','student','personal','teacher-led'),true);
 assert.equal(annotationRoleCanWrite(doc,'p0.b0.s0','teacher','shared','teacher-led'),true);
});
