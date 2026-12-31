import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url)),built=await build({stdin:{resolveDir:root,loader:'ts',contents:`
export * from './src/cabinet/teacher/studio/studio-quick-plan';
export * from './src/cabinet/teacher/studio/studio-quick-content';
export {validPlan} from './src/cabinet/teacher/studio/studio-plan-api';
export {validGenerationSpec} from './src/cabinet/teacher/studio/studio-generation-api';
export {validateStudioDocument} from './src/cabinet/shared/studio/document';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {quickPrograms,quickGoals,quickTimes,quickTemplate,quickTemplateTimes,quickRecipes,quickTemplateFields,quickSupported,powerTheory,powerGames,validPlan,validGenerationSpec,validateStudioDocument}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
const durations=[30,45,60],sources=['none','bank','txt','pdf'];
test('all quick duration/goal/source combinations budget real integer minutes',()=>{
 for(const [program] of quickPrograms)for(const duration of durations)for(const goal of quickGoals)for(const source of sources){const setup={topic:'Свойства степеней',program,duration,goal,source};for(const t of [quickTimes(setup),quickTemplateTimes(setup)]){assert(t.every(n=>Number.isInteger(n)&&n>0));assert.equal(t.reduce((a,b)=>a+b)+(source==='none'?0:5),duration);}}
 assert.notDeepEqual(quickTimes({duration:45,goal:'Новая тема',source:'none'}),quickTimes({duration:45,goal:'Повторение',source:'none'}));
});
test('named recipe detection is exact, does not pretend arbitrary topic support',()=>{
 for(const [[template,,,...rest]] of quickRecipes.map(x=>[x]))assert.equal(quickTemplate(rest[0][0])[0],template);
 assert.equal(quickTemplate('  Уравнение x² = a  ')[0],'parameter-level');assert(quickSupported('Свойства степеней'));
 for(const text of ['','Теорема Пифагора','Свойства степеней и логарифмы','Параметры любые','Куб и сфера'])assert.equal(quickSupported(text),false);
});
test('all powers recipes use native authored blocks, exact answer keys and valid plan schema',()=>{
 for(const [program] of quickPrograms){let n=0;const games=powerGames(program,()=>`game-${++n}`),document={schemaVersion:1,title:'Проверка',pages:games.map((block,i)=>({id:'p'+i,blocks:[block]}))};assert.deepEqual(validateStudioDocument(document),[]);
  assert.deepEqual(games.map(g=>g.type),['math-sort','error-detective','safe-quest']);assert(powerTheory.includes('a\\ne0'));
  const [sort,detective,safe]=games;assert.deepEqual(sort.rubric.rules.map(r=>r.acceptedPlacements[0][0]),['power','product','quotient','power']);assert.deepEqual(sort.rubric.rules.map(r=>r.correction.choices.find(c=>c.id===r.correction.correctChoiceId).label),['6','7',program.includes('профильный')?'-5':'5','8']);assert.equal(detective.config.cases[0].repairTokens.find(t=>t.id===detective.rubric.cases[0].acceptedRepairs[0].at(-1)).label,'$64$');assert.deepEqual(safe.rubric.pockets.map(p=>[p.primary.source,p.primary.correctNumber,p.remedial.correctNumber]),[['authored',32,8],['authored',program.includes('профильный')?.25:8,9],['authored',64,9]]);
  for(const duration of durations)for(const goal of quickGoals){const time=quickTimes({duration,goal,source:'none'}),plan={schemaVersion:1,title:'Свойства степеней',minutes:duration,steps:[{id:'intro',minutes:time[0],kind:'theory',text:powerTheory},...games.map((block,i)=>({id:`step-${i}`,minutes:time[i+1],kind:'native-game',block}))]};assert(validPlan(plan));}
 }
});
test('existing server templates receive valid, distinct parameters across programs',()=>{
 for(const [program] of quickPrograms)for(const [template,title] of quickRecipes){const specs=[0,1].map(i=>{const f=quickTemplateFields(template,program,i),num=k=>Number(f[k]);let options;switch(template){case 'parameter-level':options={levels:f.levels.map(Number)};break;case 'right-triangle':options={width:num('width'),height:num('height')};break;case 'circle-radius':options={radius:num('radius')};break;case 'cube':options={side:num('side')};break;case 'cuboid':options={width:num('width'),height:num('height'),depth:5};break;case 'square-pyramid':options={side:num('side'),height:num('height')};}return {schemaVersion:1,template,title,options};});assert(specs.every(validGenerationSpec));assert.notDeepEqual(specs[0],specs[1]);}
});
