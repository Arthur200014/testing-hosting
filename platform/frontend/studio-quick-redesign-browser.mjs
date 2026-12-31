import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';import {join,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';import {chooseSelect} from './select-browser-helpers.mjs';
// Actual cabinet and approved quick-builder contracts, no provider, no real pupils or production traffic.
const root=dirname(fileURLToPath(import.meta.url));
const bundle=await build({stdin:{resolveDir:root,loader:'ts',contents:`export {validPlan} from './src/cabinet/teacher/studio/studio-plan-api';export {validateStudioDocument} from './src/cabinet/shared/studio/document';`},write:false,bundle:true,format:'esm',platform:'node'});
const {validPlan,validateStudioDocument}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const calls=[],writes=[],errors=[],bad=[],bankReads=[],bankRequests=[],publishes=[];let browser,compiled,bankLessonId;
const bankTitle='QA линейное неравенство из банка',bankStatement='Решите неравенство 7x − 3 > 18.';
const bankTask={id:'11111111-2222-4333-8444-555555555555',revision:2,exam:'ЕГЭ (профильный уровень)',subject:'Математика',sourceId:'qa-linear-inequality',number:13,topic:'Неравенства',subtopic:'Линейные',familyId:null,difficulty:'basic',banks:[{bankId:'qa-math',title:'Синтетический банк',sourceRef:'qa-13',year:2026}],statement:[{type:'text',text:bankStatement}],answerKind:'manual',choices:[]};
const imageTask={...bankTask,id:'11111111-2222-4333-8444-666666666666',sourceId:'qa-image',statement:[{type:'text',text:'Задание с рисунком'},{type:'image',assetId:'a'.repeat(64),alt:'График'}]};
const stimulusTask={...bankTask,id:'11111111-2222-4333-8444-777777777777',sourceId:'qa-stimulus',stimulusId:'qa-context',statement:[{type:'text',text:'Задание со связанным условием'}]};
const title='Свойства степеней',stamp='2026-12-31T12:00:00Z',prefix='teacher/studio/compositions';
const btn=(r,n)=>r.getByRole('button',{name:n,exact:true});
async function capture(p,name){let dir=process.env.TAS_STUDIO_QA_ARTIFACTS;if(dir){await mkdir(dir,{recursive:true});await p.screenshot({path:join(dir,name),animations:'disabled'});}}
async function theme(page,id){await btn(page,'Оформление').click();const d=page.getByRole('dialog',{name:'Оформление'});await chooseSelect(d.getByRole('combobox',{name:'Цветовая тема'}),id);assert.equal(await page.locator('[data-tas-appearance]').getAttribute('data-theme-id'),id);await btn(d,'Готово').click();}
async function noOverflow(p,width){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`no document overflow at ${width}px`);}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{const q=r.request(),u=new URL(q.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,''),method=q.method();if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push(u.origin);return r.abort();}if(path.includes('practice/tasks')){
  bankRequests.push({path,method,query:Object.fromEntries(u.searchParams)});
  if(path!=='teacher/practice/tasks'||method!=='GET'){bad.push('Unexpected practice task request '+method+' '+path);return r.fulfill({status:500,json:{code:'fixture_contract'}});}

  try{assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');assert.equal(u.searchParams.get('exam'),bankTask.exam);assert.equal(u.searchParams.get('subject'),bankTask.subject);assert.equal(u.searchParams.get('number'),'13');assert.equal(u.searchParams.get('search'),'неравенство');assert.equal(u.searchParams.get('offset'),'0');assert.equal(u.searchParams.get('limit'),'10');bankReads.push(u.search);
   return r.fulfill({json:{items:[bankTask,imageTask,stimulusTask],total:3,offset:0,limit:10}});}
  catch(e){bad.push(String(e));return r.fulfill({status:500,json:{code:'fixture_contract'}});}
 }
 if(!path.startsWith('teacher/studio/'))return r.continue();try{
  assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
  if(path==='teacher/studio/lessons'&&method==='GET')return r.fulfill({json:[]});
  if(path===prefix+'/preview'&&method==='POST'){
   const plan=q.postDataJSON();calls.push(plan);assert(validPlan(plan),'exact admitted structural plan');
   if(plan.title===bankTitle){
    assert.equal(bankReads.length,1);assert.equal(plan.steps.length,1);
    const step=plan.steps[0];assert.deepEqual(step,{id:step.id,minutes:45,kind:'practice-task',taskId:bankTask.id,revision:bankTask.revision});
    assert.equal(plan.minutes,45);
    const document={schemaVersion:1,title:bankTitle,pages:[{id:'bank-page',blocks:[{id:'bank-block',type:'theory',version:1,config:{text:bankStatement}}]}]};
    assert.deepEqual(validateStudioDocument(document),[]);
    const sourcePins=[{stepId:step.id,kind:'practice-task',sourceId:bankTask.id,revision:bankTask.revision,sha256:hash(bankTask.statement.map(b=>({text:b.text,type:b.type}))),grading:'native-practice'}];
    compiled={plan,document,definitionSha256:hash(plan),documentSha256:hash(document),sourcePins,minutes:45};const {plan:_,...reply}=compiled;return r.fulfill({json:reply});
   }
   assert.equal(plan.title,title);assert.equal(plan.minutes,45);assert.equal(plan.steps.length,4);assert.deepEqual(plan.steps.map(s=>s.minutes),[8,12,14,11]);assert.deepEqual(plan.steps.map(s=>s.kind),['theory','native-game','native-game','native-game']);assert.deepEqual(plan.steps.slice(1).map(s=>s.block.type),['math-sort','error-detective','safe-quest']);assert.doesNotMatch(JSON.stringify(plan),/materialId|fileSha256|taskId|sourcePins/,'unchecked optional materials not fabricated');
   const document={schemaVersion:1,title,pages:plan.steps.map((s,i)=>({id:`page-${i+1}`,blocks:[s.kind==='theory'?{id:`block-${i+1}`,type:'theory',version:1,config:{text:s.text}}:{...s.block,id:`block-${i+1}`}]}))};assert.deepEqual(validateStudioDocument(document),[]);
   compiled={plan,document,definitionSha256:hash(plan),documentSha256:hash(document),sourcePins:[],minutes:45};const {plan:_,...reply}=compiled;return r.fulfill({json:reply});
  }
  if(path.startsWith(prefix+'/')&&path.endsWith('/draft')&&method==='PUT'){
   const body=q.postDataJSON(),id=path.split('/')[3];writes.push(body);assert.deepEqual(body,{expectedRevision:0,definition:compiled.plan,expectedDocumentSha256:compiled.documentSha256,reviewed:true});if(compiled.plan.title===bankTitle)bankLessonId=id;return r.fulfill({json:{id,title:compiled.plan.title,document:compiled.document,draftRevision:1,latestVersion:null,updatedAt:stamp}});
  }
  if(bankLessonId&&path==='teacher/studio/lessons/'+bankLessonId+'/publish'&&method==='POST'){
   assert.deepEqual(q.postDataJSON(),{expectedRevision:1});assert.equal(writes.length,2);
   const v={id:bankLessonId,version:1,sourceDraftRevision:1,publishedAt:stamp,document:structuredClone(compiled.document)};
   assert.doesNotMatch(JSON.stringify(v),/answerKind|accepted|sourcePins|taskId|grading/);publishes.push(v);return r.fulfill({json:v});
  }
  if(path.startsWith(prefix+'/')&&path.endsWith('/draft/1')&&method==='GET'){
   const id=path.split('/')[3];return r.fulfill({json:{lessonId:id,draftRevision:1,version:null,definition:compiled.plan,definitionSha256:compiled.definitionSha256,documentSha256:compiled.documentSha256,sourcePins:compiled.sourcePins,reviewedAt:stamp,reviewedByMembershipId:'33333333-2222-4333-8444-555555555555'}});
  }
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(e){bad.push(String(e));return r.fulfill({status:500,json:{code:'fixture_contract'}});}});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));await p.goto(f.url+'teacher.html');const shell=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]'),retry=btn(p,'Повторить');await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();await p.locator('[data-cabinet-nav=studio]').click();const studio=p.locator('[data-tas-studio]'),quick=studio.locator('[data-studio-quick]');await quick.waitFor();assert.equal(await p.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),true);await quick.getByLabel('Тема урока',{exact:true}).fill(title);
 const themeIds=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
 for(const id of themeIds){await p.setViewportSize({width:1440,height:900});await theme(p,id);assert(await quick.getByLabel('Тема урока',{exact:true}).isVisible());assert(await btn(quick,'Собрать урок').isVisible());const contrast=await quick.locator('.tas-studio-quick-journey').evaluate(el=>{const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');const lum=color=>{g.clearRect(0,0,1,1);g.fillStyle=color;g.fillRect(0,0,1,1);const rgb=[...g.getImageData(0,0,1,1).data].slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};const fg=lum(getComputedStyle(el.querySelector('h2')).color),bg=lum(getComputedStyle(el).backgroundColor);return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)});assert(contrast>=4.5,'quick journey title remains readable in '+id);for(const width of (['graphite','pearl'].includes(id)?[1440,768,390,320]:[390]))await noOverflow(p,width);if(['graphite','pearl'].includes(id)){await p.setViewportSize({width:1440,height:900});await capture(p,'teacher-quick-'+id+'.png');}}
 assert.equal(calls.length,0,'opening and changing theme creates no request');assert.equal(writes.length,0);
 await p.setViewportSize({width:1440,height:900});await quick.getByLabel('Тема урока',{exact:true}).fill(title);await btn(quick,'45 мин').click();await btn(quick,'Отработка').click();await btn(quick,'Собрать урок').click();
 const dialog=p.getByRole('dialog',{name:'Сборка по плану',exact:true});const titleInput=studio.getByRole('textbox',{name:'Название урока',exact:true});await titleInput.waitFor();assert.equal(calls.length,1,'one compile, not background polling or auto-save');assert.equal(writes.length,0);assert.equal(await titleInput.inputValue(),title);assert.equal(await studio.locator('[data-studio-author-page]').count(),4);assert.equal(await studio.locator('[data-studio-author-page] .tas-studio-scene-art').count(),4,'each planned stage has a mechanic thumbnail');await studio.locator('[data-studio-author-page]').nth(1).click();await studio.locator('[data-studio-editor-preview] [data-studio-block=math-sort]').waitFor();await capture(p,'teacher-quick-composition.png');assert.equal(writes.length,0,'opening a server preview is still local');
 const save=btn(studio,'Проверено, сохранить');assert.equal(await save.isEnabled(),false,'teacher must review');await studio.getByRole('checkbox',{name:'Я проверил содержание и выбранные материалы'}).check();await save.click();await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(writes.length,1);await studio.getByText('Квитанция плана подтверждена сервером',{exact:true}).waitFor();
 for(const width of [1440,768,390,320])await noOverflow(p,width);await p.setViewportSize({width:1440,height:900});await capture(p,'teacher-quick-approved-draft.png');
 const stageCards=studio.locator('[data-studio-author-page]');const initialOrder=await stageCards.evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-studio-author-page')));await stageCards.nth(1).dragTo(stageCards.nth(0));assert.deepEqual(await stageCards.evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-studio-author-page'))),[initialOrder[1],initialOrder[0],...initialOrder.slice(2)],'drag reorders exact scene IDs locally');assert.equal(writes.length,1);const activePage=await studio.locator('[data-studio-author-page][aria-current=page]').getAttribute('data-studio-author-page');const original=compiled.document.pages.find(x=>x.id===activePage);assert(original);await btn(studio,'Заменить механику').click();const replace=p.getByRole('dialog',{name:'Заменить сцену',exact:true});await replace.waitFor();await replace.locator('[data-studio-scene-preset=pairs]').click();await studio.locator('[data-studio-author-block]').first().waitFor();assert.equal(await studio.locator('.tas-studio-editor-settings').evaluate(el=>getComputedStyle(el).animationName),'none','reduced motion disables stage inspector entrance');assert.equal(await studio.locator('[data-studio-author-page][aria-current=page]').getAttribute('data-studio-author-page'),activePage,'replacing mechanic preserves selected page identity');assert.equal(await studio.locator('[data-studio-author-page]').count(),4,'replacement is not an implicit append');const newBlock=await studio.locator('[data-studio-author-block]').first().getAttribute('data-studio-author-block');assert(!original.blocks.some(b=>b.id===newBlock));assert.equal(writes.length,1,'replacement remains a local edit');
 await btn(studio,'К списку уроков').click();await quick.waitFor();await quick.getByLabel('Тема урока',{exact:true}).fill('Непроверенная тема: неизвестная');await btn(quick,'Собрать урок').click();await dialog.waitFor();await dialog.getByLabel('Тема урока',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('Тема урока',{exact:true}).inputValue(),'Непроверенная тема: неизвестная');assert.equal(await btn(dialog,'Открыть черновик').count(),0,'unsupported topic has no manufactured candidate');assert.equal(calls.length,1,'unsupported topic requires explicit manual stage selection rather than automatic fake preview');assert.equal(writes.length,1);await btn(dialog,'Закрыть').click();
 await quick.getByLabel('Тема урока',{exact:true}).fill(title);await chooseSelect(quick.getByLabel('Программа',{exact:true}),'ЕГЭ (профильный уровень)');await btn(quick,'Из банка').click();await btn(quick,'Собрать урок').click();const bank=dialog.getByRole('region',{name:'Выбрать задание из банка',exact:true});await bank.waitFor();assert.match(await bank.getByLabel('Экзамен',{exact:true}).innerText(),/ЕГЭ профиль|ЕГЭ.*профиль/);assert.equal(calls.length,1,'selected optional bank requires real source selection, no fabricated pins');assert.equal(await btn(dialog,'Открыть черновик').count(),0);await btn(dialog,'Закрыть').click();
 // Use a manual topic and real bank UI rather than constructing a plan via test-only JavaScript.
 await quick.getByLabel('Тема урока',{exact:true}).fill(bankTitle);await chooseSelect(quick.getByLabel('Программа',{exact:true}),bankTask.exam);await btn(quick,'45 мин').click();
 // Explicitly ensure the source toggle remains selected, even if the form remounts.
 if(await btn(quick,'Из банка').getAttribute('aria-pressed')!=='true')await btn(quick,'Из банка').click();
 await btn(quick,'Собрать урок').click();await bank.waitFor();
 await bank.getByLabel('Номер задания',{exact:true}).fill('13');await bank.getByLabel('Поиск по банку',{exact:true}).fill('неравенство');
 const bankResponse=await Promise.all([p.waitForResponse(res=>new URL(res.url()).pathname.endsWith('/teacher/practice/tasks')&&res.request().method()==='GET'),btn(bank,'Найти задания').click()]).then(([res])=>res);
 assert.equal(bankResponse.status(),200,'authorized bank task search must return the fixture catalog');assert.equal(bankReads.length,1);
 await bank.getByText(bankStatement,{exact:true}).waitFor();
 assert.equal(await btn(bank,'Добавить условие').count(),1,'only an eligible full text condition is selectable');
 assert.equal(await bank.getByText('Задание с рисунком',{exact:true}).count(),0);assert.equal(await bank.getByText('Задание со связанным условием',{exact:true}).count(),0);
 await btn(bank,'Добавить условие').click();await dialog.getByText(/версия 2/).waitFor();
 assert.equal(calls.length,1);assert.equal(writes.length,1);
 await btn(dialog,'Предпросмотр структуры').click();await dialog.getByText(bankStatement,{exact:true}).waitFor();assert.equal(calls.length,2);
 await dialog.getByText('Подтверждённые версии источников',{exact:true}).click();
 await dialog.getByText(/Задание из банка.*версия 2/).waitFor();assert.equal(writes.length,1);
 await btn(dialog,'Открыть черновик').click();await titleInput.waitFor();assert.equal(await titleInput.inputValue(),bankTitle);
 assert.equal(await save.isEnabled(),false);assert.equal(await btn(studio,'Опубликовать').isEnabled(),false);
 await studio.getByRole('checkbox',{name:'Я проверил содержание и выбранные материалы'}).check();await save.click();
 await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();await studio.getByText('Квитанция плана подтверждена сервером',{exact:true}).waitFor();
 assert.equal(writes.length,2);assert.equal(publishes.length,0);
 await btn(studio,'Опубликовать').click();const publish=p.getByRole('dialog',{name:'Публикация урока',exact:true});await btn(publish,'Опубликовать версию').click();
 await studio.getByText('Опубликована версия 1.',{exact:true}).waitFor();assert.equal(publishes.length,1);assert.equal(publishes[0].document.pages[0].blocks[0].config.text,bankStatement);
 assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);assert.deepEqual(f.failures,[]);console.log('STUDIO_QUICK_REDESIGN_BROWSER_PASS: all 12 themes, responsive 320/390/768/1440, exact four-step deterministic compile, explicit human review/save with matching receipt, unsupported topic manual. Synthetic authenticated cabinet only.');
}catch(e){console.error('Studio quick contract diagnostics:',{errors,bad,bankRequests,bankReads:bankReads.length,compileCalls:calls.length,draftWrites:writes.length,publishes:publishes.length});throw e;}finally{await browser?.close();await f.close();}
