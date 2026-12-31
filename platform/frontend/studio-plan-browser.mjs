import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect as pointerSelect} from './select-browser-helpers.mjs';
// Default test remains a real pointer path. Optional independent keyboard
// mode exercises the visible, enabled controls when testing keyboard access.
const keyboard=process.env.TAS_STUDIO_KEYBOARD==='1';
const artifactDir=process.env.TAS_STUDIO_QA_ARTIFACTS;
async function capture(page,name){if(!artifactDir)return;await mkdir(artifactDir,{recursive:true});await page.screenshot({path:join(artifactDir,name),animations:'disabled'});}
async function activate(locator,key='Enter'){
 if(!keyboard)return key==='Space'?locator.check():locator.click();
 await locator.waitFor({state:'visible'});assert(await locator.isEnabled());await locator.press(key);
}
async function chooseSelect(locator,value){
 if(!keyboard)return pointerSelect(locator,value);
 await locator.first().waitFor({state:'attached'});const page=locator.page();
 const visible=locator.and(page.locator('.tas-select-trigger')),proxy=locator.and(page.locator('.tas-select-proxy'));
 const trigger=await visible.count()?visible:proxy.locator('xpath=following-sibling::button');
 await activate(trigger);
 const listId=await trigger.getAttribute('aria-controls'),list=page.getByRole('listbox').and(page.locator('[id='+JSON.stringify(listId)+']'));
 await list.waitFor();const opts=await list.getByRole('option').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-value'))),pos=opts.indexOf(value);assert(pos>=0);
 await trigger.press('Home');for(let i=0;i<pos;i++)await trigger.press('ArrowDown');await trigger.press('Enter');
}
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),hash=text=>createHash('sha256').update(text).digest('hex');
const stamp='2026-12-31T00:00:00Z',materialId='11111111-2222-4333-8444-555555555555',fileId='22222222-2222-4333-8444-555555555555',source='Площадь квадрата равна квадрату стороны.',fileSha256=hash(source);
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const prefix='teacher/studio/compositions',calls=[],bad=[],errors=[],writes=[];
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
let browser,unavailable=false,confirmedPlan=null,confirmedResult=null,receipt=null;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=pathOf(u),method=q.method();
  if(u.origin!==f.origin)return r.abort();
  if(path==='teacher/materials'&&method==='GET'&&u.searchParams.get('pageSize')==='30')return r.fulfill({json:{items:[{id:materialId,fileId,title:'Моя теория',fileName:'theory.txt',sizeBytes:Buffer.byteLength(source),contentType:'text/plain',url:'',createdAt:stamp,revision:2,folderId:null,canManage:true,canReuse:true}],nextCursor:null}});
  if(!path.startsWith('teacher/studio/'))return r.continue();
  try{
   assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
   if(path==='teacher/studio/lessons'&&method==='GET')return r.fulfill({json:[]});
   if(path===prefix+'/source-preview'&&method==='POST'){
    const body=q.postDataJSON();calls.push({path,body});assert.deepEqual(body,{materialId,revision:2,query:'площадь',offset:0});
    return r.fulfill({json:{materialId,revision:2,fileSha256,chunks:[{index:3,text:source,score:1}],offset:0,hasMore:false}});
   }
   if(path===prefix+'/preview'&&method==='POST'){
    const plan=q.postDataJSON();calls.push({path,body:plan});
    assert.equal(plan.title,'QA Структурный урок');assert.equal(plan.schemaVersion,1);assert.equal(plan.minutes,10);assert.equal(plan.steps.length,2);
    assert.deepEqual(plan.steps[0],{id:plan.steps[0].id,minutes:5,kind:'theory',text:'Вспомним площадь фигуры.'});
    assert.deepEqual(plan.steps[1],{id:plan.steps[1].id,minutes:5,kind:'private-source',materialId,revision:2,fileSha256,chunkIndex:3});
    if(unavailable)return r.fulfill({status:404,json:{code:'not_found'}});
    const document={schemaVersion:1,title:plan.title,pages:[{id:'p1',blocks:[{id:'b1',type:'theory',version:1,config:{text:plan.steps[0].text}}]},{id:'p2',blocks:[{id:'b2',type:'theory',version:1,config:{text:source}}]}]};
    confirmedPlan=structuredClone(plan);confirmedResult={document,definitionSha256:hash(JSON.stringify(plan)),documentSha256:hash(JSON.stringify(document)),minutes:10,sourcePins:[{stepId:plan.steps[1].id,kind:'private-source',sourceId:materialId,revision:2,sha256:fileSha256,chunkIndex:3}]};
    return r.fulfill({json:confirmedResult});
   }
   if(path.startsWith(prefix+'/')&&path.endsWith('/draft')&&method==='PUT'){
    const body=q.postDataJSON(),id=path.split('/')[3];writes.push(body);
    assert.deepEqual(body,{expectedRevision:0,definition:confirmedPlan,expectedDocumentSha256:confirmedResult.documentSha256,reviewed:true});
    receipt={lessonId:id,draftRevision:1,version:null,definition:confirmedPlan,definitionSha256:confirmedResult.definitionSha256,documentSha256:confirmedResult.documentSha256,sourcePins:confirmedResult.sourcePins,reviewedAt:stamp,reviewedByMembershipId:'33333333-2222-4333-8444-555555555555'};
    return r.fulfill({json:{id,title:confirmedResult.document.title,document:confirmedResult.document,draftRevision:1,latestVersion:null,updatedAt:stamp}});
   }
   if(path.startsWith(prefix+'/')&&method==='GET'&&/\/draft\/[12]$/.test(path)){
    const [,id,kind,rev]=path.slice(prefix.length).split('/');assert.equal(id,receipt.lessonId);assert.equal(kind,'draft');
    return rev==='1'?r.fulfill({json:receipt}):r.fulfill({status:404,json:{code:'composition_provenance_unavailable'}});
   }
   if(path.endsWith('/draft')&&method==='PUT'){
    const body=q.postDataJSON();writes.push(body);assert.equal(body.expectedRevision,1);assert.deepEqual(Object.keys(body.document).sort(),['pages','schemaVersion','title']);assert.doesNotMatch(JSON.stringify(body),/fileSha256|materialId|sourcePins/);
    const id=path.split('/')[3];return r.fulfill({json:{id,title:body.document.title,document:body.document,draftRevision:2,latestVersion:null,updatedAt:stamp}});
   }
   assert.fail('Unexpected Studio request '+method+' '+path);
  }catch(e){bad.push(String(e));return r.fulfill({status:500,json:{code:'fixture_contract'}});}
 });
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(f.url+'teacher.html');const shell=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]'),retry=button(p,'Повторить');await shell.or(retry).first().waitFor();if(await retry.isVisible())await activate(retry);await shell.waitFor();
 await activate(p.locator('[data-cabinet-nav=studio]'));const studio=p.locator('[data-tas-studio]');await studio.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();await activate(button(studio,'Собрать по плану'));
 const form=p.getByRole('dialog',{name:'Сборка по плану',exact:true});
 await form.getByLabel('Тема урока',{exact:true}).fill('QA Структурный урок');await form.getByLabel('Текст объяснения',{exact:true}).fill('Вспомним площадь фигуры.');
 await chooseSelect(form.getByLabel('Новый этап',{exact:true}),'private-source');await activate(button(form,'Добавить этап'));
 await form.getByLabel('Личный файл',{exact:true}).waitFor();await chooseSelect(form.getByLabel('Личный файл',{exact:true}),materialId);
 await form.getByLabel('Поиск внутри текста',{exact:true}).fill('площадь');await activate(button(form,'Найти фрагменты'));
 await form.getByText(source,{exact:true}).waitFor();await activate(button(form,'Использовать фрагмент 4'));assert.equal(calls.length,1);assert.equal(writes.length,0);await capture(p,'teacher-source-composer.png');
 unavailable=true;await activate(button(form,'Предпросмотр структуры'));await form.getByText('Структурная сборка сейчас недоступна на сервере.',{exact:true}).waitFor();assert.equal(await button(form,'Открыть черновик').count(),0);
 unavailable=false;await activate(button(form,'Предпросмотр структуры'));await form.locator('[data-studio-renderer=teacher-preview]').waitFor();assert.equal(writes.length,0);
 await activate(button(form,'Открыть черновик'));await studio.getByLabel('Название урока',{exact:true}).waitFor();assert.equal(await studio.getByLabel('Название урока',{exact:true}).inputValue(),'QA Структурный урок');
 assert.equal(writes.length,0,'opening candidate is local draft');const save=button(studio,'Проверено, сохранить');assert.equal(await save.isEnabled(),false);await activate(studio.getByRole('checkbox',{name:'Я проверил содержание и выбранные материалы'}),'Space');await activate(save);await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(writes.length,1);
 await studio.getByText('Квитанция плана подтверждена сервером',{exact:true}).waitFor();await capture(p,'teacher-provenance.png');
 await studio.getByLabel('Название урока',{exact:true}).fill('QA Ручная правка');assert.equal(await studio.getByText('Несохранённые ручные правки не подтверждены.',{exact:false}).count(),1);
 await activate(button(studio,'Сохранить черновик'));await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(writes.length,2);
 await activate(button(studio,'Проверить происхождение'));await studio.getByText('Для этой редакции сервер не предоставил квитанцию плана.',{exact:false}).waitFor();
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio plan '+(keyboard?'KEYBOARD ONLY':'POINTER')+': teacher-only source list, exact source pin, unavailable compiler, same preview, explicitly reviewed pinned save and separate manual revision without receipt. Fixture API.');
}finally{await browser?.close();await f.close();}
