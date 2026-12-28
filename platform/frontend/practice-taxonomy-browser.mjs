import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');

// Deliberate same-name subtopic collision, one source topic without subtopics,
// and an actual-length source taxonomy label. No production reads or writes.
const track={exam:'ЕГЭ',subject:'Обществознание'},math={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
const long='1.8 Типы обществ. Постиндустриальное (информационное) общество и его особенности. Роль массовой коммуникации в современном обществе';
const shared='Одинаковая подтема',other='Другая точная тема';
const topics=[{...track,number:4,topic:long,subtopic:shared,count:21},{...track,number:4,topic:other,subtopic:shared,count:2},{...track,number:4,topic:'Только тема',subtopic:null,count:1},{...track,number:8,topic:long,subtopic:shared,count:3},{...track,number:9,topic:'Задание № 9',subtopic:null,count:97},{...math,number:7,topic:'Вычисления и преобразования',subtopic:'Логарифмы',count:4}];
const hash='a'.repeat(64),manifest='b'.repeat(64);
const plan={archiveSha256:hash,manifestSha256:manifest,plan:`${Math.floor(Date.now()/1000)}:${hash}:${manifest}:${'c'.repeat(64)}`,expiresAt:new Date(Date.now()+300000).toISOString(),summary:{tasks:1,variants:0,skills:0,assets:2,assetBytes:16,quarantined:0,manual:0,withoutSolutions:0,alreadyCommitted:false},assetsWritable:true,assetBudget:{existingBytes:0,newUniqueBytes:16,projectedBytes:16,remainingBytes:1008,fits:true},budgetAllowsApply:true,exactRetry:false,maxTotalPracticeAssetBytes:1024};

test('actual teacher and student practice routes keep concise number names and exact scoped source topics at 4 widths', {timeout:300000}, async()=>{
 const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  for(const role of ['teacher','student'])for(const width of [1440,768,390,320]){
   const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   try{
    await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
    const writes=[],errors=[],requests=[],importPlans=[];
    await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
     if(u.pathname.endsWith('/practice/catalog'))return r.fulfill({contentType:'application/json',body:JSON.stringify({difficulties:[],variantCollections:[],skillCategories:[],tracks:[track,math],banks:[],topics})});
     if(u.pathname.endsWith('/practice/tasks')){requests.push(Object.fromEntries(u.searchParams));return r.fulfill({contentType:'application/json',body:JSON.stringify({items:[],total:0,offset:0,limit:10})});}
     if(u.pathname.endsWith('/practice/import/plan')){importPlans.push(r.request().method());return r.fulfill({contentType:'application/json',body:JSON.stringify(plan)});}
     if(r.request().method()==='POST'&&/\/practice\//.test(u.pathname)){writes.push(r.request().postDataJSON());return r.fulfill({status:409,contentType:'application/json',body:'{"reason":"insufficient_tasks"}'});}
     return r.continue();
    });
    const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
    if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
    if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
    const root=page.locator('[data-practice-role='+role+']'),number=root.locator('[data-practice-number="4"]'),solo=root.locator('[data-practice-number="9"]');await root.getByLabel('Предмет и экзамен').click();await page.getByRole('option',{name:'ЕГЭ · Обществознание',exact:true}).click();await number.waitFor();assert.equal(await root.locator('[data-practice-number]').count(),3);
    assert.equal(await number.getByText(long,{exact:true}).count(),0);assert.equal(await number.getByRole('button',{name:'№ 4',exact:true}).count(),1);
    await number.getByRole('button',{name:'№ 4',exact:true}).click();assert.equal(await number.getByText(long,{exact:true}).count(),1);
    await number.getByRole('button',{name:'Добавить '+shared+' · '+long,exact:true}).click();await number.getByRole('button',{name:'Добавить '+shared+' · '+other,exact:true}).click();await number.getByRole('button',{name:'Добавить № 4',exact:true}).click();
    await solo.getByRole('button',{name:'№ 9',exact:true}).click();assert.equal(await solo.getByText('Задание № 9',{exact:true}).count(),1);assert.equal(await solo.getByRole('button',{name:'Добавить № 9',exact:true}).count(),1);
    await root.getByRole('button',{name:'Создать вариант'}).click();await page.waitForFunction(()=>document.querySelector('[data-practice-role] [role=alert]')?.textContent?.length>0);
    assert.deepEqual(writes.at(-1).selections,[{number:4,topic:long,subtopic:shared,count:1},{number:4,topic:other,subtopic:shared,count:1},{number:4,count:1}]);
    const metrics=()=>page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
    const before=await metrics();assert.ok(before.scroll<=width+1&&before.body<=width+1);
    // Capture only synthetic visual acceptance evidence on the operator computer.
    if(process.env.TAS_TAXONOMY_SCREENSHOTS&&(width===320||width===1440))await page.screenshot({path:`${process.env.TAS_TAXONOMY_SCREENSHOTS}/${role}-${width}-constructor.png`});
    await root.getByRole('tab',{name:'Банк задач'}).click();await root.getByLabel('Номер задачи').click();await page.getByRole('option',{name:'№ 4',exact:true}).click();
    await root.locator('.practice-filter-toggle').click();await root.getByLabel('Тема и подтема').click();assert.equal(await page.getByRole('option',{name:long+' · '+shared,exact:true}).count(),1);assert.equal(await page.getByRole('option',{name:other+' · '+shared,exact:true}).count(),1);
    await page.getByRole('option',{name:other+' · '+shared,exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-practice-role]')?.textContent?.includes('По выбранным условиям задач нет.'));assert.equal(requests.at(-1).number,'4');assert.equal(requests.at(-1).topic,other);assert.equal(requests.at(-1).subtopic,shared);assert.equal(await root.locator('.practice-filter-count').textContent(),'1');await page.keyboard.press('Escape');await root.locator('.practice-filter-panel').waitFor({state:'hidden'});assert.equal(await root.locator('.practice-filter-toggle').evaluate(el=>document.activeElement===el),true);
    await root.getByLabel('Номер задачи').click();await page.getByRole('option',{name:'№ 9',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-practice-role]')?.textContent?.includes('По выбранным условиям задач нет.'));assert.equal(requests.at(-1).number,'9');assert.ok(!('topic'in requests.at(-1))&&!('subtopic'in requests.at(-1)));
    await root.locator('.practice-filter-toggle').click();await root.getByLabel('Тема и подтема').click();await page.getByRole('option',{name:'Задание № 9',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-practice-role]')?.textContent?.includes('По выбранным условиям задач нет.'));assert.equal(requests.at(-1).topic,'Задание № 9');assert.ok(!('subtopic'in requests.at(-1)));await root.getByRole('button',{name:'Сбросить',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-practice-role]')?.textContent?.includes('По выбранным условиям задач нет.'));assert.ok(!('topic'in requests.at(-1)));assert.equal(await root.locator('.practice-filter-count').count(),0);await root.getByRole('button',{name:'Готово',exact:true}).click();
    if(process.env.TAS_TAXONOMY_SCREENSHOTS&&(width===320||width===1440))await page.screenshot({path:`${process.env.TAS_TAXONOMY_SCREENSHOTS}/${role}-${width}-bank.png`});
    // Existing verified mathematical canonical title remains and source filter is not touched.
    await root.getByLabel('Предмет и экзамен').click();await page.getByRole('option',{name:'ЕГЭ (профильный уровень) · Математика',exact:true}).click();await root.getByRole('button',{name:'Сменить экзамен',exact:true}).click();await root.locator('[data-practice-number="7"]').waitFor();assert.equal(await root.getByRole('button',{name:'№ 7 · Вычисления и преобразования',exact:true}).count(),1);
    const after=await metrics();assert.ok(after.scroll<=width+1&&after.body<=width+1);assert.deepEqual(errors,[]);
    // The production origin gate intentionally hides owner import in this loopback full-cabinet fixture.
    assert.equal(await root.getByText('Импорт материалов',{exact:true}).count(),0);assert.deepEqual(importPlans,[]);
    console.log('PASS',role,width,{exactConstructor:true,exactBank:true,genericLabel:true,sourceTopicVisible:true,before,after});
   }finally{await context.close();}
  }
 }finally{await browser.close();await fixture.close();}
});

// Component-only label acceptance: the full local cabinet must not bypass the
// existing production owner-origin gate. This mock never calls an import API.
test('owner import plan labels cover text attachments as well as images',async()=>{
 const {build}=await import('esbuild'),{createServer}=await import('node:http'),{dirname}=await import('node:path'),{fileURLToPath}=await import('node:url');
 const sourceDir=dirname(fileURLToPath(import.meta.url));
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {PracticeRoute} from './src/cabinet/shared/practice/PracticeRoute';
const plan=${JSON.stringify(plan)};
const transport={request:async()=>({tracks:[],banks:[],topics:[]}),readAsset:async()=>{throw Error('not used')}};
createRoot(document.getElementById('root')).render(<PracticeRoute role="teacher" transport={transport} importPackage={async(file,p)=>{if(p!==null)throw Error('Apply must not be used');return plan}}/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
 const server=createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-primary:#2c487a;--tas-primary-ink:#fff;--tas-font:16px sans-serif}*{box-sizing:border-box}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'}),writes=[];page.on('request',req=>{if(req.method()!=='GET')writes.push(req.method())});await page.goto('http://127.0.0.1:'+server.address().port);const root=page.locator('[data-practice-role=teacher]');await root.getByText('Импорт материалов',{exact:true}).click();await root.locator('input[type=file]').setInputFiles({name:'fixture.zip',mimeType:'application/zip',buffer:Buffer.from('synthetic plan-only data')});await root.getByRole('button',{name:'Проверить пакет',exact:true}).click();await root.getByText(/Вложений: 2/).waitFor();assert.equal(await root.getByText(/Объём вложений:/).count(),1);assert.equal(await root.getByText(/Рисунков:|Объём рисунков:/).count(),0);assert.deepEqual(writes,[]);await page.close();}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
