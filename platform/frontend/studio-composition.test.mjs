import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const built=await build({stdin:{resolveDir:root,loader:'ts',contents:`
export * from './src/cabinet/teacher/studio/studio-composition';
export * from './src/cabinet/teacher/studio/studio-library-preview';
export * from './src/cabinet/teacher/studio/studio-maze-author';
export {createStudioBlock,createStudioDocument,createParameterLesson,studioRegistry,validateStudioDocument} from './src/cabinet/shared/studio/document';
`},write:false,bundle:true,format:'esm',platform:'node'});
const r=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const {libraryPresets,createMechanicDemo,activeScenePresets,scenePresetById,createScene,createComposition,insertScene,moveScene,copyScene,copyLesson,mayAppendBlocks,sceneName,slotSummary,createStudioBlock,createStudioDocument,createParameterLesson,validateStudioDocument,studioRegistry,createMazeRow,writeMazeComposition,readMazeComposition,changeMazeAnswerKind}=r;
const idFactory=(prefix='test')=>{let i=0;return()=>prefix+'-'+(++i);};
const example=()=>createParameterLesson('p',['b1','b2','b3']);
const first=p=>p.blocks[0];
const docIds=doc=>doc.pages.flatMap(p=>[p.id,...p.blocks.map(b=>b.id)]);

test('preset registry only offers supported mechanics and emits only exact v1 page/block shapes',()=>{
 const presets=activeScenePresets();assert.equal(presets.length,9+['maze','error-detective','safe-quest','proof-bridge','paper-factory','math-sort'].filter(type=>Object.hasOwn(studioRegistry,type)).length);
 assert.equal(new Set(presets.map(x=>x.id)).size,presets.length);
 for(const preset of presets){
  const doc=createComposition(preset,idFactory(preset.id));assert.deepEqual(Object.keys(doc).sort(),['pages','schemaVersion','title']);assert.equal(doc.schemaVersion,1);
  assert.deepEqual(Object.keys(doc.pages[0]).sort(),['blocks','id']);assert.deepEqual(doc.pages[0].blocks.map(b=>b.type),preset.slots);
  assert.equal(new Set(docIds(doc)).size,docIds(doc).length);assert.equal(sceneName(doc.pages[0]),preset.title);
 }
 assert.equal(scenePresetById('unknown'),undefined);
});
test('manual preset must not generate a pretend numeric key or answer content',()=>{
 for(const preset of ['explanation','guided-check','numeric','pairs','proof','spatial','material']){
  const doc=createComposition(scenePresetById(preset),idFactory());assert.notEqual(validateStudioDocument(doc).length,0,preset);
 }
 const doc=createComposition(scenePresetById('guided-check'),idFactory());const [theory,numeric]=doc.pages[0].blocks;
 assert.equal(theory.config.text,'');assert.equal(numeric.config.prompt,'');assert.ok(Number.isNaN(numeric.rubric.correctAnswer));
 theory.config.text='Найдите значение выражения.';numeric.config.prompt='2 + 3';numeric.rubric.correctAnswer=5;
 assert.deepEqual(validateStudioDocument(doc),[]);
 assert.equal(slotSummary(numeric),'2 + 3');assert.notEqual(slotSummary(numeric),String(numeric.rubric.correctAnswer));
});
test('the explicitly named parameter example remains valid and has a verified key',()=>{
 const doc=createComposition(scenePresetById('parameter'),idFactory());assert.deepEqual(validateStudioDocument(doc),[]);
 assert.deepEqual(doc.pages[0].blocks.map(b=>b.type),['theory','graph','numeric-question']);assert.equal(doc.pages[0].blocks[2].rubric.correctAnswer,1);
});
test('insert, move, duplicate scene are immutable and keep original page/block identities',()=>{
 const doc=example(),before=structuredClone(doc),ids=idFactory();const p2=createScene(scenePresetById('planar'),ids);
 const inserted=insertScene(doc,'p',p2);assert.deepEqual(doc,before);assert.equal(inserted.pages[0],doc.pages[0]);assert.equal(inserted.pages[1],p2);
 const moved=moveScene(inserted,p2.id,-1);assert.deepEqual(moved.pages.map(x=>x.id),[p2.id,'p']);assert.equal(moveScene(moved,p2.id,-1),moved);
 const copied=copyScene(moved,p2.id,ids);assert(copied);assert.equal(copied.document.pages[0],p2);assert.equal(copied.document.pages[1].id,copied.pageId);
 assert.equal(new Set(docIds(copied.document)).size,docIds(copied.document).length);assert.deepEqual(validateStudioDocument(copied.document),[]);
 const dup=first(copied.document.pages[1]);assert.deepEqual(dup.config,first(p2).config);dup.config.label='Изменённая фигура';assert.notEqual(first(p2).config.label,dup.config.label);
 assert.equal(insertScene(inserted,'p',p2),inserted,'duplicate ID refused');assert.equal(moveScene(doc,'not-found',1),doc);
});
test('reuse a saved lesson creates a separate v1 draft with fresh IDs and unchanged source configs',()=>{
 const doc=example(),source=structuredClone(doc),copy=copyLesson(doc,idFactory('copy'));
 assert.equal(copy.title,'Копия: '+doc.title);assert(docIds(copy).every(x=>!docIds(doc).includes(x)));assert.deepEqual(validateStudioDocument(copy),[]);
 copy.pages[0].blocks[2].rubric.correctAnswer=0;assert.deepEqual(doc,source);
 const long={...doc,title:'я'.repeat(140)};assert.equal([...copyLesson(long,idFactory()).title].length,140);
});
test('refuse page, total, drawing, media and per-scene limits at authoring boundary',()=>{
 const doc=example();assert.equal(mayAppendBlocks(doc,['theory']),true);assert.equal(mayAppendBlocks(doc,['missing']),false);
 const atPages={...doc,pages:Array.from({length:16},(_,i)=>({id:'p'+i,blocks:[createStudioBlock('theory','b'+i)]}))};assert.equal(mayAppendBlocks(atPages,['theory']),false);assert.equal(copyScene(atPages,'p0',idFactory()),null);
 const atPage={...doc,pages:[{id:'p',blocks:Array.from({length:24},(_,i)=>createStudioBlock('theory','b'+i))}]};assert.equal(mayAppendBlocks(atPage,['theory'],'p'),false);assert.equal(mayAppendBlocks(atPage,['theory']),true);
 const atTotal={...doc,pages:Array.from({length:8},(_,i)=>({id:'p'+i,blocks:Array.from({length:16},(_,j)=>createStudioBlock('theory','b'+i+'-'+j))}))};assert.equal(mayAppendBlocks(atTotal,['theory']),false);
 for(const [type,max] of [['drawing',4],['media',8]]){const full={...doc,pages:[{id:'p',blocks:Array.from({length:max},(_,i)=>createStudioBlock(type,'block'+i))}]};assert.equal(mayAppendBlocks(full,[type],'p'),false);assert.equal(mayAppendBlocks(full,[type]),false);assert.equal(copyScene(full,'p',idFactory()),null);}
});
function maze(){const ids=idFactory('maze'),rows=[createMazeRow(ids),createMazeRow(ids)],finish={id:ids(),kind:'finish',text:'Финиш'};const shell={id:'b',type:'maze',version:1,config:{label:'Лабиринт',start:'',nodes:[]},rubric:{answers:[]}};return {ids,block:writeMazeComposition(shell,{rows,finish})};}
test('maze author canonical chain, fresh answer kinds, removal and reorder preserve node/rubric identity',()=>{
 const {ids,block}=maze(),initial=readMazeComposition(block);assert(initial);assert.equal(initial.rows.length,2);
 let row=changeMazeAnswerKind(initial.rows[1],'choice',ids);assert.equal(row.question.options.length,2);assert.equal(row.answer.correctChoice,'');assert.equal(row.question.id,initial.rows[1].question.id);assert.equal('correctAnswer' in row.answer,false);
 row=changeMazeAnswerKind(row,'numeric',ids);assert.equal('options' in row.question,false);assert.ok(Number.isNaN(row.answer.correctAnswer));
 const next=writeMazeComposition(block,{rows:[row,initial.rows[0]],finish:initial.finish});const after=readMazeComposition(next);assert(after);assert.equal(after.rows[0].question.id,row.question.id);assert.equal(after.rows[0].question.next,initial.rows[0].question.id);assert.equal(after.rows[0].correction.returnTo,row.question.id);assert.deepEqual(next.rubric.answers.map(a=>a.nodeId),after.rows.map(x=>x.question.id));
 const last=writeMazeComposition(next,{rows:[after.rows[1]],finish:after.finish});assert.equal(readMazeComposition(last).rows[0].question.next,after.finish.id);assert.equal(block.config.start,initial.rows[0].question.id);
});
test('maze author does not rewrite a malformed or cyclic route',()=>{
 const {block}=maze();block.config.nodes[0].next=block.config.nodes[0].id;assert.equal(readMazeComposition(block),null);
});

test('mechanic catalogue separates instruments and games, keeps planned registry-gated rows honest',()=>{
 const all=libraryPresets('all');const tools=libraryPresets('tools'),games=libraryPresets('games');
 assert.equal(all.length,tools.length+games.length);
 assert(tools.every(row=>row.preset.category!=='Игра'));assert(games.every(row=>row.preset.category==='Игра'));
 assert.equal(libraryPresets('all','лабиринт').length,1);assert.equal(libraryPresets('tools','лабиринт').length,0);
 for(const row of all){assert.equal(row.available,row.preset.slots.every(type=>Object.hasOwn(studioRegistry,type)));if(!row.available)assert.equal(createMechanicDemo(row.preset),null);}
});
test('native demo examples validate, use isolated IDs and cannot materialize fabricated media',()=>{
 for(const row of libraryPresets('all')){
  if(!row.available||row.preset.id==='material'){assert.equal(createMechanicDemo(row.preset),null);continue;}
  const demo=createMechanicDemo(row.preset);assert(demo,row.preset.id);assert.deepEqual(validateStudioDocument(demo),[],row.preset.id);
  const a=createMechanicDemo(row.preset);assert.deepEqual(a,demo);assert.notEqual(a,demo);
  const authored=createComposition(row.preset,idFactory('author'));assert(authored.pages.every(p=>p.id.startsWith('author-')));
 }
 const guided=createMechanicDemo(scenePresetById('guided-check'));assert.equal(guided.pages[0].blocks[1].rubric.correctAnswer,7);
 assert.notEqual(validateStudioDocument(createComposition(scenePresetById('guided-check'),idFactory())).length,0,'demo does not silently prefill teacher exercise');
});
