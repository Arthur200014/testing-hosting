import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';

// Real teacher cabinet, fixture-only persistence. The server admission and
// role checks are covered elsewhere; no production request or actual provider.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),stamp='2026-12-31T00:00:00Z';
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const prefix='teacher/studio/lessons',rows=new Map(),writes=[],errors=[],failures=[],external=[];
let browser;
const row=(id,data)=>({id,title:data.document.title,draftRevision:data.revision,latestVersion:null,updatedAt:stamp,document:structuredClone(data.document)});
const summary=(id,data)=>{const {document,...rest}=row(id,data);return rest;};
const artifactDir=process.env.TAS_STUDIO_QA_ARTIFACTS;
async function capture(page,name){if(!artifactDir)return;await mkdir(artifactDir,{recursive:true});await page.screenshot({path:join(artifactDir,name),animations:'disabled'});}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const field=(scope,name)=>scope.getByRole('textbox',{name,exact:true});
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async route=>{
  const q=route.request(),u=new URL(q.url()),path=pathOf(u),method=q.method();
  if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))external.push(u.origin);return route.abort();}
  if(!path.startsWith(prefix))return route.continue();
  try{
   assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
   if(path===prefix&&method==='GET')return route.fulfill({json:[...rows].map(([id,data])=>summary(id,data))});
   const [,id,resource]=path.slice(prefix.length).split('/');assert.match(id,/^[a-f0-9-]{36}$/i);
   if(method==='GET'&&!resource){const data=rows.get(id);assert(data);return route.fulfill({json:row(id,data)});}
   if(method==='PUT'&&resource==='draft'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['document','expectedRevision']);assert.equal(body.expectedRevision,rows.get(id)?.revision??0);
    const doc=body.document;assert.deepEqual(Object.keys(doc).sort(),['pages','schemaVersion','title']);assert.equal(doc.schemaVersion,1);
    for(const p of doc.pages)assert.deepEqual(Object.keys(p).sort(),['blocks','id']);
    const ids=doc.pages.flatMap(p=>[p.id,...p.blocks.map(b=>b.id)]);assert.equal(ids.length,new Set(ids).size,'fresh page and block identities');
    const data={document:structuredClone(doc),revision:body.expectedRevision+1};rows.set(id,data);writes.push({id,revision:data.revision});return route.fulfill({json:row(id,data)});
   }
   assert.fail('Unexpected Studio request '+method+' '+path);
  }catch(error){failures.push(String(error));return route.fulfill({status:500,json:{code:'test_contract_error'}});}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',err=>errors.push(String(err)));
 await page.goto(f.url+'teacher.html');const shell=page.locator('[data-tas-react-shell][data-cabinet-role=teacher]'),retry=button(page,'Повторить');await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();
 await page.locator('[data-cabinet-nav=studio]').click();const studio=page.locator('[data-tas-studio]');await studio.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();
 // The route owns the authoring palette and the same v1 document used by player.
 await button(studio,'Библиотека сцен').click();const library=page.getByRole('dialog',{name:'Библиотека сцен',exact:true});
 assert.equal(await library.locator('[data-studio-mechanic-preview]').count(),0,'gallery opens without a mounted demo');await button(library,'Посмотреть: Теория и задача').click();const demo=library.locator('[data-studio-mechanic-preview=guided-check]');await demo.locator('[data-studio-renderer=teacher-preview]').waitFor();
 await demo.getByRole('textbox',{name:'Периметр квадрата 28. Найдите сторону.',exact:true}).fill('7');await button(demo,'Проверить ответ').click();await demo.getByText('Верно. Это проверка в предпросмотре.',{exact:true}).waitFor();
 await button(library,'Игры').click();assert.equal(await library.locator('[data-studio-scene-preset=guided-check]').count(),0);
 await button(library,'Посмотреть: Сопоставление').click();await library.locator('[data-studio-mechanic-preview=pairs] [data-studio-renderer=teacher-preview]').waitFor();
 await button(library,'← К механикам').click();for(const id of ['detective','safe','proof-bridge','math-sort']){const row=library.locator('[data-studio-scene-preset='+id+']');assert.equal(await row.count(),1);if(await row.getAttribute('disabled')!==null)assert.equal(await row.isEnabled(),false);}
 assert.equal(writes.length,0,'live examples do not save attempts or drafts');await capture(page,'teacher-mechanics-library.png');
 await button(library,'Все').click();await library.locator('[data-studio-scene-preset=guided-check]').click();
 await field(studio,'Название урока').fill('QA Сборка урока');
 assert.equal(await field(studio,'Текст объяснения').inputValue(),'');assert.equal(await field(studio,'Вопрос').count(),0,'only active slot fields are visible');
 await button(studio,'Предпросмотр').click();await studio.getByRole('alert').getByText(/Урок пока не готов/).waitFor();assert.equal(await page.getByRole('dialog',{name:'Предпросмотр урока',exact:true}).count(),0);
 await field(studio,'Текст объяснения').fill('Проверьте, как работает сложение.');await button(studio,'Настроить блок 2').click();
 await field(studio,'Вопрос').fill('Вычислите 2 + 3.');assert.equal(await field(studio,'Правильный ответ').inputValue(),'');await field(studio,'Правильный ответ').fill('5');
 assert.equal(await field(studio,'Текст объяснения').count(),0,'previous slot collapses');await capture(page,'teacher-scene-editor.png');
 const firstPage=await studio.locator('[data-studio-author-page]').first().getAttribute('data-studio-author-page');
 await button(studio,'Библиотека сцен').click();const add=page.getByRole('dialog',{name:'Добавить сцену',exact:true});await add.locator('[data-studio-scene-preset=pairs]').click();
 await field(studio,'Левая часть 1').fill('Сложение');await field(studio,'Правая часть 1').fill('Сумма');await field(studio,'Левая часть 2').fill('Вычитание');await field(studio,'Правая часть 2').fill('Разность');
 const sourcePage=await studio.locator('[data-studio-author-page][aria-current=page]').getAttribute('data-studio-author-page');
 await button(studio,'Дублировать').click();const duplicatePage=await studio.locator('[data-studio-author-page][aria-current=page]').getAttribute('data-studio-author-page');assert.notEqual(duplicatePage,sourcePage);
 // Duplicated authored content must survive, even when the pair editor starts closed.
 if(!await field(studio,'Левая часть 1').isVisible())await studio.getByText('Пары · 2',{exact:true}).click();assert.equal(await field(studio,'Левая часть 1').inputValue(),'Сложение');
 await button(studio,'Переместить сцену раньше').click();
 assert.deepEqual(await studio.locator('[data-studio-author-page]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-studio-author-page'))),[firstPage,duplicatePage,sourcePage]);
 assert.equal(writes.length,0,'manual authoring and duplication are local');
 await button(studio,'Предпросмотр').click();const preview=page.getByRole('dialog',{name:'Предпросмотр урока',exact:true});await preview.locator('[data-studio-renderer=teacher-preview]').waitFor();
 assert.equal(await preview.locator('[data-studio-page]').getAttribute('data-studio-page'),duplicatePage,'preview starts on selected scene');
 await preview.getByLabel('Этапы урока').selectOption({index:0});await field(preview,'Вычислите 2 + 3.').fill('5');await button(preview,'Проверить ответ').click();await preview.getByText('Верно. Это проверка в предпросмотре.',{exact:true}).waitFor();
 await button(preview,'Закрыть').click();assert.equal(writes.length,0,'preview is not a write');
 const response=page.waitForResponse(r=>r.request().method()==='PUT'&&pathOf(new URL(r.url())).endsWith('/draft'));
 await button(studio,'Сохранить черновик').click();assert((await response).ok());await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(writes.length,1);
 const sourceId=writes[0].id,source=structuredClone(rows.get(sourceId).document);assert.deepEqual(source.pages.map(p=>p.id),[firstPage,duplicatePage,sourcePage]);
 assert.notEqual(source.pages[1].blocks[0].id,source.pages[2].blocks[0].id);assert.deepEqual(source.pages[1].blocks[0].config,source.pages[2].blocks[0].config);
 await button(studio,'К списку уроков').click();await button(studio,'Открыть: QA Сборка урока').click();await field(studio,'Название урока').waitFor();
 await studio.locator('[data-studio-author-page]').nth(2).click();await button(studio,'Изменить этап').click();assert.equal(await studio.locator('[data-studio-author-page][aria-current=page]').getAttribute('data-studio-author-page'),sourcePage);
 if(!await field(studio,'Левая часть 1').isVisible())await studio.getByText('Пары · 2',{exact:true}).click();assert.equal(await field(studio,'Левая часть 1').inputValue(),'Сложение');
 await button(studio,'К списку уроков').click();await button(studio,'Использовать как шаблон').click();await field(studio,'Название урока').waitFor();assert.equal(await field(studio,'Название урока').inputValue(),'Копия: QA Сборка урока');assert.equal(writes.length,1,'reusing saved lesson is a local draft');
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`no author page overflow at ${width}`);}
 const secondSave=page.waitForResponse(r=>r.request().method()==='PUT'&&pathOf(new URL(r.url())).endsWith('/draft'));await button(studio,'Сохранить черновик').click();assert((await secondSave).ok());await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();
 assert.equal(writes.length,2);assert.notEqual(writes[1].id,sourceId);assert.deepEqual(rows.get(sourceId).document,source);assert.equal(rows.get(writes[1].id).revision,1);
 const ids=new Set(source.pages.flatMap(p=>[p.id,...p.blocks.map(b=>b.id)]));assert(rows.get(writes[1].id).document.pages.flatMap(p=>[p.id,...p.blocks.map(b=>b.id)]).every(x=>!ids.has(x)));
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);assert.deepEqual(external,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio composition through real cabinet: template, empty-key rejection, compact slots, duplicate/reorder, local current-scene preview, explicit save/reopen, reusable draft new identities, responsive 320/390/768/1440. Fixture server only.');
}finally{await browser?.close();await f.close();}
