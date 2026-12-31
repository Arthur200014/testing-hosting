import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
// Canonical real teacher/learner cabinets, exact admitted assets, synthetic
// source documents only. No live database, grade or production API writes.
const baseline=process.argv.includes('--baseline'),root=dirname(fileURLToPath(import.meta.url));
const built=await build({stdin:{resolveDir:root,loader:'ts',contents:`
 export {scenePresets} from './src/cabinet/teacher/studio/studio-composition';
 export {createMechanicDemo} from './src/cabinet/teacher/studio/studio-library-preview';
 export {createStudioBlock,validateStudioDocument,validateStudioPublishedView} from './src/cabinet/shared/studio/document';
 export {initialMazeState} from './src/cabinet/shared/studio/maze-model';
 export {replaySafePreview} from './src/cabinet/shared/studio/safe-quest-model';
 export {replayPaperPreview} from './src/cabinet/shared/studio/paper-factory-model';
`},write:false,bundle:true,format:'esm',platform:'node'});
const {scenePresets,createMechanicDemo,createStudioBlock,validateStudioDocument,validateStudioPublishedView,initialMazeState,replaySafePreview,replayPaperPreview}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
assert.equal(scenePresets.length,15);
const frac=String.raw`\frac{1}{2^{-11}}\cdot\frac{1}{2^7}`;
const pages=scenePresets.map((preset,i)=>{const demo=createMechanicDemo(preset);const blocks=demo?structuredClone(demo.pages[0].blocks):[createStudioBlock('media','media'),createStudioBlock('numeric-question','question')];for(const [j,b] of blocks.entries())b.id=`b-${i}-${j}`;return {id:`p-${preset.id}`,blocks};});
const page=id=>pages.find(p=>p.id==='p-'+id),get=(id,type)=>page(id).blocks.find(b=>b.type===type);
// Mathematically equivalent author test strings; originals never overwritten.
get('explanation','theory').config.text=String.raw`Объяснение: $x^2-9=(x-3)(x+3)$.`+'\n'+String.raw`\[\frac{3}{4}+\frac{1}{4}=1\]`+'\n'+String.raw`$$\sqrt{49}=7$$`+'\nЦена $5 и $7 рублей; переменные $x^2$$y^2$.';
get('guided-check','theory').config.text=String.raw`Периметр квадрата $P=4a$. Если \(P=28\), то \(a=28\div4\).`;
get('guided-check','numeric-question').config.prompt=String.raw`Периметр квадрата \(P=28\). Найдите сторону.`;
const numeric=get('numeric','numeric-question');numeric.config.prompt=`Найдите значение \\(${frac}\\).`;numeric.rubric.correctAnswer=16;
Object.assign(get('pairs','matching').config,{prompt:'Соотнесите формулы.',pairs:[{id:'p1',left:'$x^2-9$',right:'$(x-3)(x+3)$'},{id:'p2',left:String.raw`\(\frac34+\frac14\)`,right:'$1$'},{id:'p3',left:String.raw`\sqrt{49}`,right:'$7$'}]});
const proof=get('proof','proof-practice').config;proof.given='В треугольнике ABC $AB=AC$.';proof.goal=String.raw`Докажите \(\angle ABC=\angle ACB\).`;proof.steps[0].label=String.raw`Проведите $AD\perp BC$.`;proof.steps[0].hint='При $D$ прямые углы.';
get('parameter','theory').config.text='Уравнение $x^2=a$ и прямая $y=a$.';get('parameter','graph').config.label='График $y=x^2$';get('parameter','numeric-question').config.prompt='Сколько решений $x^2=a$ при $a=0$?';
get('planar','geometry').config.label='Треугольник $ABC$';get('planar','drawing').config.prompt=String.raw`Проведите $AD\perp BC$.`;
get('spatial','geometry-3d').config.label='Куб $ABCDA_1B_1C_1D_1$';get('spatial','numeric-question').config.prompt='Сколько вершин у куба $ABCDA_1B_1C_1D_1$?';
Object.assign(get('material','media').config,{label:'Материал: $S=ab$',fileId:'00009900-0000-4000-8000-000000009900',sha256:'a'.repeat(64),contentType:'application/pdf'});get('material','numeric-question').config.prompt='Периметр квадрата $P=24$. Найдите сторону.';get('material','numeric-question').rubric.correctAnswer=6;
const maze=get('maze','maze');maze.config.nodes[0].prompt=String.raw`Вычислите \(2+4\).`;maze.config.nodes[1].text='При сложении $2+4=6$.';maze.config.nodes[2].prompt='Чему равно $-2\\times3$?';maze.config.nodes[2].options.forEach(o=>o.label='$'+o.label+'$');
const detective=get('detective','error-detective');detective.config.cases[0].statement=String.raw`Вычислите \(-4+7\).`;detective.config.cases[0].steps[0].label=String.raw`\(|-4|=4\)`;
const sort=get('math-sort','math-sort');sort.config.cards[1].label=String.raw`\(x^2-9=0\)`;sort.config.cards[2].label=String.raw`\[x^2+4x+3=0\]`;
const bridge=get('proof-bridge','proof-bridge');bridge.config.statement=String.raw`В треугольнике ABC стороны \(AB=AC\). Докажите равенство углов.`;bridge.config.claims.find(c=>c.id==='goal').label=String.raw`\(\angle ABC=\angle ACB\).`;
const safe=get('safe','safe-quest');safe.rubric.pockets[0].primary.prompt=String.raw`Вычислите \(\frac34+\frac14\).`;safe.rubric.pockets[0].remedial.prompt=String.raw`Вычислите $\frac15+\frac25$.`;
const factory=get('factory','paper-factory');factory.config.label='Фабрика: $A_3$ и $A_4$';
const title='QA: Формулы конструктора',teacherDoc={schemaVersion:1,title,pages};assert.deepEqual(validateStudioDocument(teacherDoc),[]);
const visible=b=>{const {rubric,...v}=structuredClone(b),c=v.config;if(v.type==='media')v.config={label:c.label,contentType:c.contentType};if(v.type==='error-detective')v.config={title:c.title,caseCount:c.cases.length};if(v.type==='proof-bridge')v.config={title:c.title,claimCount:c.claims.length,goalCount:c.goalIds.length};if(v.type==='math-sort')v.config={title:c.title,mode:c.mode,cardCount:c.cards.length,bucketCount:c.buckets.length};return v;};
const studentDoc={...teacherDoc,pages:pages.map(p=>({...p,blocks:p.blocks.map(visible)}))};assert.deepEqual(validateStudioPublishedView(studentDoc),[]);
const matches=(raw,key)=>Math.abs(Number(raw.replace(',','.'))-key.correctAnswer)<=key.tolerance;
const d=detective.config.cases[0];
const states=new Map([[maze.id,initialMazeState(maze.config)],[safe.id,replaySafePreview(safe,[],matches)],[factory.id,replayPaperPreview(factory,[],matches)],[detective.id,{title:detective.config.title,caseId:d.id,phase:'find',prompt:'Найдите неверную строку.',statement:d.statement,identifiedStep:null,diagnosedError:null,choices:d.steps,tokens:[],completedCases:[],moves:0,mistakes:0,hintsUsed:0,lastOutcome:null,feedback:null,completed:false}],[bridge.id,{...bridge.config,steps:[],establishedIds:bridge.config.givenIds,moves:0,mistakes:0,hintsUsed:0,lastOutcome:null,feedback:null,completed:false}],[sort.id,{...sort.config,cards:sort.config.cards.map(c=>({...c,phase:'unplaced',placedBucketIds:[],remediation:null,mistakes:0,feedback:null})),moves:0,mistakes:0,hintsUsed:0,lastOutcome:null,feedback:null,completed:false}]]);assert([...states.values()].every(Boolean));
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');const f=await makeIntegrationFixture(),stamp='2026-12-31T00:00:00Z';
const id='00009990-0000-4000-8000-000000009990',assignment='00009991-0000-4000-8000-000000009991';const errors=[],unexpected=[],writes=[];let browser;
// A valid long synthetic version receipt, with one reviewed source for each scene.
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const receiptSteps=pages.map((page,i)=>({id:page.id,minutes:3,kind:'studio-version',lessonId:`000099${String(i).padStart(2,'0')}-0000-4000-8000-000000009990`,version:1}));
const receiptDefinition={schemaVersion:1,title,minutes:45,steps:receiptSteps};
const versionReceipt={lessonId:id,draftRevision:1,version:1,definition:receiptDefinition,definitionSha256:sha(receiptDefinition),documentSha256:sha(teacherDoc),reviewedAt:stamp,reviewedByMembershipId:'00009992-0000-4000-8000-000000009992',sourcePins:receiptSteps.map((step,i)=>({stepId:step.id,kind:step.kind,sourceId:step.lessonId,revision:step.version,sha256:sha({schemaVersion:1,title,pages:[pages[i]]})}))};
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
async function dispatch(route){const q=route.request(),u=new URL(q.url()),path=pathOf(u),method=q.method();if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpected.push(u.origin);return route.abort();}if(!path.includes('/studio/'))return route.continue();
 const reply=(json,status=200)=>{if(path.startsWith('student/'))assert.doesNotMatch(JSON.stringify(json),/"(?:rubric|correctAnswer|correctChoice|correctChoiceId|acceptedPlacements|acceptedRepairs|rules)"/);return route.fulfill({status,json,headers:{'cache-control':'no-store'}});};
 try{assert.equal(q.headers().authorization,path.startsWith('teacher/')?'Bearer synthetic-qa-north':'Bearer synthetic-qa-pupil');if(method!=='GET'){writes.push(path);return reply({code:'unexpected_write'},409);}
  if(path==='teacher/studio/lessons')return reply([{id,title,draftRevision:1,latestVersion:1,updatedAt:stamp}]);
  if(path==='teacher/studio/lessons/'+id)return reply({id,title,draftRevision:1,latestVersion:1,updatedAt:stamp,document:teacherDoc});
  if(path==='teacher/studio/lessons/'+id+'/versions/1')return reply({id,version:1,sourceDraftRevision:1,publishedAt:stamp,document:teacherDoc});
  if(path==='teacher/studio/compositions/'+id+'/versions/1')return reply(versionReceipt);
  if(path==='teacher/studio/assignments')return reply({items:[],nextOffset:null});
  if(path==='student/studio/sessions')return reply([]);
  if(path==='student/studio/assignments')return reply({items:[{id:assignment,title,version:1,createdAt:stamp,status:'assigned'}],nextOffset:null});
  if(path==='student/studio/assignments/'+assignment)return reply({id:assignment,title,version:1,document:studentDoc,attempt:null});
  if(path==='student/studio/assignments/'+assignment+'/bank-assessment')return reply({code:'bank_assessment_unavailable'},404);
  if(path.startsWith('student/studio/assignments/'+assignment+'/')&&path.endsWith('/progress')){const b=path.split('/').at(-2),state=states.get(b);assert(state,path);return reply({commands:[],state});}
  assert.fail('Unexpected Studio request '+path);
 }catch(e){unexpected.push(String(e));return reply({code:'test_contract_error'},500);}}
async function open(role,size){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:size,reducedMotion:'reduce',serviceWorkers:'block',...(size.width<=390?{isMobile:true,hasTouch:true,deviceScaleFactor:1}:{})});await ctx.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);await ctx.route('**/*',dispatch);const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));await p.goto(f.url+role+'.html'+(role==='student'?'#studio-assignment='+assignment:''));const shell=p.locator('[data-tas-react-shell][data-cabinet-role='+role+']'),retry=p.getByRole('button',{name:'Повторить',exact:true});await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();return {ctx,p};}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const artifactDir=process.env.TAS_STUDIO_QA_ARTIFACTS;
async function capture(p,name,locator){if(!artifactDir)return;await mkdir(artifactDir,{recursive:true});if(locator)await locator.scrollIntoViewIfNeeded();await p.screenshot({path:join(artifactDir,name),animations:'disabled'});}
async function assertRich(scope,preset){const target=scope.locator('[data-studio-page=p-'+preset.id+']');await target.waitFor();const maths=target.locator('math');if(baseline){if(['numeric','explanation','pairs','maze','safe'].includes(preset.id)){assert.equal(await maths.count(),0,preset.id);assert.match(await target.innerText(),/\$|\\\(/,preset.id);}}else{await maths.first().waitFor();assert.equal(await target.locator('[data-practice-math-fallback]').count(),0,preset.id);assert.equal(await target.locator('[data-studio-renderer-error]').count(),0,preset.id);if(preset.id==='numeric'){assert.equal(await target.locator('mfrac').count(),2);assert.equal(await target.locator('msup').count(),2);assert.match(await target.locator('math').first().getAttribute('aria-label'),/2\^\{-11\}/);}if(preset.id==='explanation'){assert.equal(await target.locator('math').count(),5);assert.equal(await target.locator('math[display=block]').count(),2);assert.match(await target.innerText(),/Цена \$5 и \$7 рублей/);}if(preset.id==='pairs')assert.equal(await target.locator('msqrt').count(),1);}}
// The active inspector's lazy content may still be loading while its configure
// button is already expanded and disabled. Wait for the field, not a second click.
async function openInspector(slot,index){
 const configure=button(slot,'Настроить блок '+index);await configure.waitFor();
 if(await configure.getAttribute('aria-expanded')==='false'&&await configure.isEnabled())await configure.click();
}
// Exercise every actual inspector, not just modal previews: raw author values
// remain editable unchanged, while their rendered labels/choices use math.
async function assertAuthor(studio,t){
 for(const row of pages){
  await studio.locator(`[data-studio-author-page="${row.id}"]`).click();
  if(await button(studio,'Изменить этап').isVisible())await button(studio,'Изменить этап').click();
  for(const [j,block] of row.blocks.entries()){
   const slot=studio.locator(`[data-studio-author-block="${block.id}"]`);await openInspector(slot,j+1);
   const c=block.config;let field,value,scope=slot;
   switch(block.type){
    case 'theory':field='Текст объяснения';value=c.text;break;
    case 'numeric-question':field='Вопрос';value=c.prompt;break;
    case 'matching':await slot.locator('summary').first().click();field='Левая часть 2';value=c.pairs[1].left;break;
    case 'proof-practice':field='Доказать';value=c.goal;break;
    case 'graph':field='Подпись графика';value=c.label;break;
    case 'geometry':field='Подпись чертежа';value=c.label;break;
    case 'drawing':field='Инструкция';value=c.prompt;break;
    case 'geometry-3d':field='Подпись пространственной фигуры';value=c.label;break;
    case 'media':field='Подпись материала';value=c.label;break;
    case 'maze':field='Вопрос · станция 1';value=c.nodes[0].prompt;break;
    case 'error-detective':field='Исходное условие';value=c.cases[0].statement;scope=slot.locator('details').first();break;
    case 'proof-bridge':field='Условие задачи';value=c.statement;break;
    case 'math-sort':scope=slot.locator('details').nth(1);await scope.locator('summary').click();field='Выражение или условие';value=c.cards[1].label;break;
    case 'safe-quest':scope=slot.getByRole('group',{name:'Основное задание · отсек 1',exact:true});field='Условие';value=block.rubric.pockets[0].primary.prompt;break;
    case 'paper-factory':field='Название фабрики';value=c.label;break;
    default:assert.fail('Uncovered inspector '+block.type);
   }
   const input=scope.getByRole('textbox',{name:field,exact:true});await input.waitFor();assert.equal(await input.inputValue(),value,row.id+'/'+block.type+' changed raw source');
   if(block.type==='error-detective'||block.type==='proof-bridge'){
    const select=slot.getByRole('combobox',{name:block.type==='error-detective'?'Единственная неверная строка':'Какой вывод доказан',exact:true}).filter({visible:true}).first();await select.press('Enter');const listbox=t.getByRole('listbox');await listbox.waitFor();assert((await listbox.locator('math').count())>0,block.type+' author math choices');await select.press('Escape');await listbox.waitFor({state:'hidden'});
   }
  }
 }
}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const {ctx:tctx,p:t}=await open('teacher',{width:1440,height:1000});await t.locator('[data-cabinet-nav=studio]').click();const studio=t.locator('[data-tas-studio]');await studio.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();
 if(!baseline){await button(studio,'Библиотека сцен').click();const library=t.getByRole('dialog',{name:'Библиотека сцен',exact:true});for(const preset of scenePresets){await button(library,'Посмотреть: '+preset.title).click();const demo=library.locator('[data-studio-mechanic-preview='+preset.id+']');await demo.waitFor();if(preset.id==='material')assert.equal(await demo.locator('[data-studio-renderer]').count(),0);else{await demo.locator('[data-studio-renderer=teacher-preview]').waitFor();await demo.locator('[data-studio-block]').first().waitFor();assert.equal(await demo.locator('[data-studio-renderer-error]').count(),0);}await button(library,'← К механикам').click();}await button(library,'Закрыть').click();}
 await button(studio,'Открыть: '+title).click();await studio.locator('[data-studio-author-page=p-numeric]').click();if(await button(studio,'Изменить этап').isVisible())await button(studio,'Изменить этап').click();const editor=studio.locator('[data-studio-author-block='+numeric.id+']');await editor.waitFor();const source=editor.getByRole('textbox',{name:'Вопрос',exact:true});await openInspector(editor,1);await source.waitFor();assert.equal(await source.inputValue(),numeric.config.prompt);await button(studio,'Предпросмотр').click();const dialog=t.getByRole('dialog',{name:'Предпросмотр урока',exact:true});await dialog.locator('[data-studio-renderer=teacher-preview]').waitFor();await assertRich(dialog,scenePresets.find(x=>x.id==='numeric'));await capture(t,baseline?'before-teacher-numeric.png':'after-teacher-numeric.png',dialog.locator('[data-studio-block=numeric-question]'));
 if(!baseline){assert.equal(await dialog.getByLabel('Этапы урока').evaluate(el=>el.selectedIndex),2,'preview keeps selected author scene');assert.equal(await dialog.getByText('Ответы в предпросмотре не сохраняются.',{exact:true}).count(),1);assert.equal(await dialog.getByRole('button',{name:'Страница 3',exact:true}).count(),0,'page button grid is not exposed');await capture(t,'preview-desktop.png');await button(dialog,'Далее →').click();assert.equal(await dialog.getByLabel('Этапы урока').evaluate(el=>el.selectedIndex),3);await button(dialog,'← Назад').click();assert.equal(await dialog.getByLabel('Этапы урока').evaluate(el=>el.selectedIndex),2);await t.setViewportSize({width:390,height:844});await capture(t,'preview-mobile.png');assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));await t.setViewportSize({width:1440,height:1000});for(const [i,preset] of scenePresets.entries()){await dialog.getByLabel('Этапы урока').selectOption({index:i});await assertRich(dialog,preset);}await dialog.getByLabel('Этапы урока').selectOption({index:2});await dialog.getByRole('textbox',{name:/Найдите значение/}).fill('16');await button(dialog,'Проверить ответ').click();await dialog.getByText('Верно. Это проверка в предпросмотре.',{exact:true}).waitFor();}
 await button(dialog,'Закрыть').click();await source.waitFor();assert.equal(await source.inputValue(),numeric.config.prompt);
 if(!baseline){
  // Published provenance is intentionally tall. Both the receipt and actual scene belong to the same scroll body, never the navigation footer.
  const versionButton=button(studio,'Версия 1');await versionButton.click();const oldVersion=t.getByRole('dialog',{name:'Опубликованная версия 1',exact:true});
  const provenance=oldVersion.getByRole('region',{name:'Происхождение редакции'});await button(provenance,'Проверить происхождение').click();await provenance.getByText('Квитанция плана подтверждена сервером',{exact:true}).waitFor();await provenance.getByText('Посмотреть этапы и сведения об источниках',{exact:true}).click();
  assert.equal(await provenance.locator('details[open] ol li').count(),15);assert.equal(await provenance.locator('details[open] ul li').count(),15);await provenance.getByText(versionReceipt.documentSha256,{exact:true}).waitFor();
  for(const width of [390,320]){
   await t.setViewportSize({width,height:844});
   const footer=oldVersion.locator('[data-studio-preview-nav]');await footer.waitFor();
   const layout=await oldVersion.evaluate(el=>{const footer=el.querySelector('[data-studio-preview-nav]'),body=footer.previousElementSibling,dr=el.getBoundingClientRect(),fr=footer.getBoundingClientRect();return {bodyScrolls:body.scrollHeight>body.clientHeight,footerFits:fr.bottom<=Math.min(dr.bottom,innerHeight)+1&&fr.top>=dr.top,footerVisible:[...footer.querySelectorAll('button,select')].every(c=>{const r=c.getBoundingClientRect();return r.width>0&&r.left>=dr.left-1&&r.right<=dr.right+1&&r.bottom<=innerHeight+1&&r.top>=0}),noHorizontal:el.scrollWidth<=el.clientWidth+1&&body.scrollWidth<=body.clientWidth+1};});
   assert.deepEqual(layout,{bodyScrolls:true,footerFits:true,footerVisible:true,noHorizontal:true},`published receipt at ${width}px`);
   await oldVersion.locator('[data-studio-renderer]').scrollIntoViewIfNeeded();await assertRich(oldVersion,scenePresets[0]);
   await capture(t,`preview-published-receipt-${width}.png`);
  }
  await button(oldVersion,'Далее →').click();await assertRich(oldVersion,scenePresets[1]);await button(oldVersion,'← Назад').click();await assertRich(oldVersion,scenePresets[0]);
  await t.setViewportSize({width:1440,height:1000});await t.keyboard.press('Escape');await oldVersion.waitFor({state:'detached'});assert.equal(await versionButton.evaluate(el=>document.activeElement===el),true,'Escape restores focus to published version opener');assert.deepEqual(writes,[],'receipt and preview remain read-only');
  await assertAuthor(studio,t);
 }await tctx.close();
 const {ctx:sctx,p:s}=await open('student',{width:390,height:844});const detail=s.locator('[data-tas-studio-assignment-id="'+assignment+'"]');await detail.waitFor();
 for(const [i,preset] of scenePresets.entries()){if(baseline&&!['numeric','explanation','pairs','maze','safe'].includes(preset.id))continue;await button(detail,'Страница '+(i+1)).click();await assertRich(detail,preset);if(preset.id==='numeric')await capture(s,baseline?'before-student-numeric.png':'after-student-numeric.png',detail.locator('[data-studio-block=numeric-question]'));if(!baseline&&preset.id==='pairs'){const combobox=detail.getByRole('combobox').first();await combobox.press('Enter');await s.getByRole('listbox').waitFor();assert((await s.getByRole('listbox').locator('math').count())>=3);await capture(s,'after-student-matching.png',s.getByRole('listbox'));await combobox.press('ArrowDown');await combobox.press('Enter');assert.equal(await s.getByRole('listbox').count(),0);assert((await combobox.locator('math').count())>=1);}
  if(!baseline){const dimensions=await detail.evaluate(el=>({page:document.documentElement.clientWidth,body:document.body.scrollWidth,detail:el.scrollWidth}));assert(dimensions.page<=391&&dimensions.body<=dimensions.page+1,JSON.stringify({preset:preset.id,...dimensions}));}}
 await sctx.close();assert.deepEqual(writes,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log(baseline?'BASELINE: canonical teacher numeric formula + 5 learner paths show raw TeX, no MathML.':'PASS: all 15 actual Studio preset gallery/all author inspectors/editor preview and student pages, shared inline/display MathML, fraction/power/sqrt, matching option keyboard, numeric key 16 unchanged, 390px no horizontal overflow.');
}finally{await browser?.close();await f.close();}
