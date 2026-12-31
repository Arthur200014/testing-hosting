import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),hash=text=>createHash('sha256').update(text).digest('hex');
const stamp='2026-12-31T00:00:00Z',materialId='11111111-2222-4333-8444-555555555555',fileId='22222222-2222-4333-8444-555555555555',source='Площадь квадрата равна квадрату стороны.',fileSha256=hash(source);
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const prefix='teacher/studio/compositions',calls=[],bad=[],errors=[],writes=[];
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
let browser,unavailable=false;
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
    return r.fulfill({json:{document,definitionSha256:hash(JSON.stringify(plan)),documentSha256:hash(JSON.stringify(document)),minutes:10,sourcePins:[{stepId:plan.steps[1].id,kind:'private-source',sourceId:materialId,revision:2,sha256:fileSha256,chunkIndex:3}]}});
   }
   if(path.endsWith('/draft')&&method==='PUT'){
    const body=q.postDataJSON();writes.push(body);assert.equal(body.expectedRevision,0);assert.deepEqual(Object.keys(body.document).sort(),['pages','schemaVersion','title']);assert.doesNotMatch(JSON.stringify(body),/fileSha256|materialId|sourcePins/);
    const id=path.split('/')[3];return r.fulfill({json:{id,title:body.document.title,document:body.document,draftRevision:1,latestVersion:null,updatedAt:stamp}});
   }
   assert.fail('Unexpected Studio request '+method+' '+path);
  }catch(e){bad.push(String(e));return r.fulfill({status:500,json:{code:'fixture_contract'}});}
 });
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(f.url+'teacher.html');const shell=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]'),retry=button(p,'Повторить');await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();
 await p.locator('[data-cabinet-nav=studio]').click();const studio=p.locator('[data-tas-studio]');await studio.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();await button(studio,'Собрать по плану').click();
 const form=p.getByRole('dialog',{name:'Сборка по плану',exact:true});
 await form.getByLabel('Тема урока',{exact:true}).fill('QA Структурный урок');await form.getByLabel('Текст объяснения',{exact:true}).fill('Вспомним площадь фигуры.');
 await chooseSelect(form.getByLabel('Новый этап',{exact:true}),'private-source');await button(form,'Добавить этап').click();
 await form.getByLabel('Личный файл',{exact:true}).waitFor();await chooseSelect(form.getByLabel('Личный файл',{exact:true}),materialId);
 await form.getByLabel('Поиск внутри текста',{exact:true}).fill('площадь');await button(form,'Найти фрагменты').click();
 await form.getByText(source,{exact:true}).waitFor();await button(form,'Использовать фрагмент 4').click();assert.equal(calls.length,1);assert.equal(writes.length,0);
 unavailable=true;await button(form,'Предпросмотр структуры').click();await form.getByText('Структурная сборка сейчас недоступна на сервере.',{exact:true}).waitFor();assert.equal(await button(form,'Открыть черновик').count(),0);
 unavailable=false;await button(form,'Предпросмотр структуры').click();await form.locator('[data-studio-renderer=teacher-preview]').waitFor();assert.equal(writes.length,0);
 await button(form,'Открыть черновик').click();await studio.getByLabel('Название урока',{exact:true}).waitFor();assert.equal(await studio.getByLabel('Название урока',{exact:true}).inputValue(),'QA Структурный урок');
 assert.equal(writes.length,0,'opening candidate is local draft');await button(studio,'Сохранить черновик').click();await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(writes.length,1);assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio plan: teacher-only source list, exact source pin, unavailable compiler, same preview, explicit draft save only. Fixture API.');
}finally{await browser?.close();await f.close();}
