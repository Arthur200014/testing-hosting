import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
try {
 for(const reducedMotion of ['no-preference','reduce']){
  const c=await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},reducedMotion,serviceWorkers:'block'});
  await c.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
  await c.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
  const p=await c.newPage();p.on('pageerror',e=>{throw e});p.setDefaultTimeout(7500);
  await p.goto(fixture.url+'teacher.html');const shell=p.locator('[data-cabinet-role=teacher]'),retry=p.getByRole('button',{name:'Повторить',exact:true});await Promise.race([shell.waitFor(),retry.waitFor().then(()=>retry.click()).catch(()=>{})]);await shell.waitFor();
  for(const id of ['profile','workspaceAccess']){
   const nav=p.locator('[data-cabinet-nav="'+id+'"]');if(!await nav.isVisible())await p.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();
   const a=p.getByRole('link',{name:'Открыть кабинет ученика',exact:true});await a.waitFor();const href=await a.getAttribute('href');assert.ok(href?.includes('student.html'));
   for(const width of [1440,390]){
    await p.setViewportSize({width,height:844});await a.scrollIntoViewIfNeeded();await a.hover();await p.waitForTimeout(170);const before=await a.evaluate(e=>({shadow:getComputedStyle(e).boxShadow,rect:e.getBoundingClientRect().toJSON()}));
    const current=p.url();await p.mouse.down();await p.waitForTimeout(140);const active=await a.evaluate(e=>({shadow:getComputedStyle(e).boxShadow,rect:e.getBoundingClientRect().toJSON(),duration:getComputedStyle(e).transitionDuration}));
    assert.notEqual(active.shadow,before.shadow,id+' anchor press must visibly acknowledge');assert.deepEqual(active.rect,before.rect,id+' stable hit target');if(reducedMotion==='reduce')assert(active.duration.split(',').every(t=>parseFloat(t)===0));
    await p.mouse.move(2,2);await p.mouse.up();assert.equal(p.url(),current,'press cancellation cannot navigate');
   }
   await p.setViewportSize({width:1440,height:900});
  }
  await c.close();console.log('PASS profile and team action link press, cancel, geometry, 1440/390',reducedMotion);
 }
 assert.deepEqual(fixture.failures,[]);
}finally{await browser.close();await fixture.close();}
