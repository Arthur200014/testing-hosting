import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,clickCabinetNav} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(match){for(let i=0;i<100;i++){if(await match())return;await sleep(100)}assert.fail('expected cabinet sync result');}
test('real student React works list defers signal during text draft', {timeout:60000},async()=>{
 const fixture=await makeIntegrationFixture(), browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},serviceWorkers:'block'});
 try{
 await context.addCookies([{name:'qa_student',value:'1',url:fixture.origin,httpOnly:true}]);
 let revision=0, pendingStream=null, revisionReads=0, workReads=0;
 const errors=[];
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  if(u.pathname.endsWith('/student.html')){
   const response=await r.fetch();return r.fulfill({response,body:(await response.text()).replace('</head>','<meta name="tas-telegram-sync" content="1"></head>')});
  }
  if(u.pathname.endsWith('/telegram/sync/revision')){
   assert.equal(r.request().headers().authorization,'Bearer synthetic-qa-pupil');revisionReads++;return r.fulfill({contentType:'application/json',body:JSON.stringify({revision:String(revision)})});
  }
  if(u.pathname.endsWith('/telegram/sync/events')){
   assert.equal(r.request().headers().authorization,'Bearer synthetic-qa-pupil');
   await new Promise(resolve=>pendingStream=resolve);pendingStream=null;
   return r.fulfill({contentType:'text/event-stream',body:'data: changed\n\n'});
  }
  if(u.pathname.endsWith('/homework/native/assignments')&&r.request().method()==='GET')workReads++;
  return r.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(fixture.url+'student.html');await page.locator('[data-cabinet-role=student]').waitFor();await clickCabinetNav(page,'works');
 const draft=page.locator('textarea').first();await draft.waitFor();
 await wait(()=>pendingStream!==null&&revisionReads>0&&workReads>0);
 await draft.fill('Черновик, не удалять');
 const first=workReads;
 revision=1;pendingStream();await wait(()=>revisionReads>=2);await sleep(350);
 assert.equal(await draft.inputValue(),'Черновик, не удалять');assert.equal(workReads,first);
 await draft.fill('');await draft.blur();
 await wait(()=>pendingStream!==null);
 const before=revisionReads;revision=2;pendingStream();
 await wait(()=>revisionReads>before&&workReads>first);
 assert.equal(await draft.inputValue(),'');assert.deepEqual(errors,[]);
 console.log('PASS student cabinet preserves unsent draft and then refreshes real works list on SSE hint');
 }finally{await context.close();}
 }finally{await browser.close();await fixture.close();}
});
test('real teacher React class dialog defers background signal until dismissal', {timeout:60000},async()=>{
 const fixture=await makeIntegrationFixture(), browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},serviceWorkers:'block'});
 try{
 await context.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
 let revision=0, pendingStream=null, revisionReads=0, classReads=0;
 const errors=[];
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  if(u.pathname.endsWith('/teacher.html')){
   const response=await r.fetch();return r.fulfill({response,body:(await response.text()).replace('</head>','<meta name="tas-telegram-sync" content="1"></head>')});
  }
  if(u.pathname.endsWith('/telegram/sync/revision')){
   assert.equal(r.request().headers().authorization,'Bearer synthetic-qa-north');revisionReads++;return r.fulfill({contentType:'application/json',body:JSON.stringify({revision:String(revision)})});
  }
  if(u.pathname.endsWith('/telegram/sync/events')){
   assert.equal(r.request().headers().authorization,'Bearer synthetic-qa-north');
   await new Promise(resolve=>pendingStream=resolve);pendingStream=null;
   return r.fulfill({contentType:'text/event-stream',body:'data: changed\n\n'});
  }
  if(u.pathname.endsWith('/teacher/classes')&&r.request().method()==='GET')classReads++;
  return r.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(fixture.url+'teacher.html');
 const shell=page.locator('[data-cabinet-role=teacher]'),retry=page.getByRole('button',{name:'Повторить'}).first();
 await Promise.race([retry.waitFor().catch(()=>{}),shell.waitFor()]);if(await retry.isVisible())await retry.click();
 await shell.waitFor();await clickCabinetNav(page,'overview');
 await page.getByRole('button',{name:'+ Создать класс',exact:true}).click();
 const dialog=page.getByRole('dialog',{exact:true}), draft=dialog.getByRole('textbox',{name:'Название класса',exact:true});
 await draft.fill('Черновик класса, не удалять');
 await wait(()=>pendingStream!==null&&revisionReads>0&&classReads>0);
 const first=classReads;
 revision=1;pendingStream();await wait(()=>revisionReads>=2);await sleep(350);
 assert.equal(await draft.inputValue(),'Черновик класса, не удалять');assert.equal(classReads,first);assert.ok(await dialog.isVisible());
 await dialog.getByRole('button',{name:'Отмена',exact:true}).click();
 await wait(()=>pendingStream!==null);const before=revisionReads;revision=2;pendingStream();
 await wait(()=>revisionReads>before&&classReads>first);assert.equal(await dialog.count(),0);assert.deepEqual(errors,[]);
 console.log('PASS teacher real create-class modal and text preserved during signal, next signal refreshes class list after dismissal');
 }finally{await context.close();}
 }finally{await browser.close();await fixture.close();}
});
