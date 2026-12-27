import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {odsMime,syntheticPracticeOds} from './practice-ods-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const track={exam:'ОГЭ',subject:'Информатика'},taskId='aabbccdd-1111-2222-3333-444455556669';
const ods=syntheticPracticeOds(),txt=Buffer.from('1\n2\n3\n'),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const odsHash=sha(ods),txtHash=sha(txt),badOds=Buffer.from(ods);badOds[badOds.length-1]^=1;
const task={...track,id:taskId,revision:4,sourceId:'synthetic',number:14,topic:'Таблицы',banks:[],statement:[{type:'text',text:'Синтетическое упражнение'},{type:'attachment',assetId:odsHash,alt:'task-65492.ods'},{type:'attachment',assetId:txtHash,alt:'14.txt'}],answerKind:'exact',choices:[]};
const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const screenshots=process.env.TAS_ODS_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});
try{for(const role of ['teacher','student'])for(const width of [320,390,768,1440]){
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true});
 await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 const errors=[],assetCalls=[],writes=[],external=[];let mode='wrongMime';
 const reply=(r,data)=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin){external.push(u.origin);return r.abort();}
  if(u.pathname.endsWith('/practice/catalog'))return reply(r,{difficulties:[],variantCollections:[],skillCategories:[],tracks:[track],banks:[],topics:[{...track,number:14,topic:'Таблицы',subtopic:null,count:1}]});
  if(u.pathname.endsWith('/practice/tasks'))return reply(r,{items:[task],total:1,offset:0,limit:10});
  if(u.pathname.endsWith('/practice/tasks/'+taskId))return reply(r,task);
  if(u.pathname.endsWith('/practice/tasks/'+taskId+'/assets/'+odsHash)||u.pathname.endsWith('/practice/tasks/'+taskId+'/assets/'+txtHash)){
   const isOds=u.pathname.endsWith(odsHash);assetCalls.push({kind:isOds?'ods':'txt',rev:u.searchParams.get('revision'),accept:r.request().headers().accept,role:u.pathname.includes('/teacher/')?'teacher':'student',authorized:!!r.request().headers().authorization});
   return r.fulfill({contentType:isOds?(mode==='wrongMime'?'application/zip':odsMime):'text/plain',headers:{'content-disposition':'attachment; filename=practice-data.'+(isOds?'ods':'txt')},body:isOds?(mode==='wrongHash'?badOds:ods):txt});
  }
  if(r.request().method()==='POST'&&/\/practice\//.test(u.pathname)){writes.push(u.pathname);return r.abort();}
  return r.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));const unexpectedDownloads=[];page.on('download',d=>unexpectedDownloads.push(d.suggestedFilename()));
 await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
 if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
 if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
 const root=page.locator('[data-practice-role='+role+']');await root.waitFor();await root.getByRole('tab',{name:'Банк задач'}).click();
 const odsBtn=root.getByRole('button',{name:'Скачать task-65492.ods',exact:true}),txtBtn=root.getByRole('button',{name:'Скачать 14.txt',exact:true});
 await odsBtn.waitFor();await txtBtn.waitFor();assert.deepEqual(assetCalls,[],'no automatic file fetch');
 await odsBtn.click();await root.getByText('Не удалось скачать файл. Повторите попытку.').waitFor();assert.deepEqual(unexpectedDownloads,[]);
 mode='wrongHash';await odsBtn.click();await root.getByText('Не удалось скачать файл. Повторите попытку.').waitFor();assert.deepEqual(unexpectedDownloads,[]);
 mode='ok';let event=page.waitForEvent('download');await odsBtn.click();let download=await event;
 assert.equal(download.suggestedFilename(),'task-65492.ods');assert.deepEqual(await readFile(await download.path()),ods);
 event=page.waitForEvent('download');await txtBtn.click();download=await event;
 assert.equal(download.suggestedFilename(),'14.txt');assert.deepEqual(await readFile(await download.path()),txt);
 assert.deepEqual(assetCalls,[...Array.from({length:3},()=>({kind:'ods',rev:'4',accept:odsMime,role,authorized:true})),{kind:'txt',rev:'4',accept:'text/plain',role,authorized:true}]);
 assert.deepEqual(unexpectedDownloads,['task-65492.ods','14.txt']);assert.deepEqual(writes,[]);
 assert.equal(await root.locator('img,iframe,object,embed,a[href^="blob:"]').count(),0);
 const metrics=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 assert.ok(metrics.scroll<=width+1&&metrics.body<=width+1,JSON.stringify(metrics));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 if(screenshots)await page.screenshot({path:screenshots+'/'+role+'-'+width+'.png'});console.log('PASS',role,width,JSON.stringify(metrics), 'ODS rejected wrong MIME/hash; exact ODS and TXT downloads; no preview/write/external access.');
 await context.close();
}}finally{await browser.close();await fixture.close();}
