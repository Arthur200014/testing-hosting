import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const frontend=dirname(process.env.TAS_REACT_DIST||fileURLToPath(new URL('./react-cabinets-dist',import.meta.url)));
const {makeIntegrationFixture}=await import(pathToFileURL(join(frontend,'react-integration-fixture.mjs')).href);
const {chromium}=createRequire(join(frontend,'package.json'))(process.env.TAS_PLAYWRIGHT||'playwright');
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
async function exercise(role,width,reducedMotion){
 const fixture=await makeIntegrationFixture(),context=await browser.newContext({locale:'ru-RU',viewport:{width,height:844},reducedMotion,serviceWorkers:'block'});
 let attempts=0,release=null,fail=true;
 const endpoint=role==='teacher'?'/teacher/classes':'/homework/native/submissions';
 await context.route('**/*',async r=>{const req=r.request(),u=new URL(req.url());if(u.origin!==fixture.origin)return r.abort('blockedbyclient');if(req.method()==='POST'&&u.pathname.endsWith(endpoint)){attempts++;await new Promise(resolve=>{release=resolve});release=null;if(fail)return r.fulfill({status:400,json:{title:'Синтетическая ошибка сохранения'}});return r.continue()}return r.continue()});
 await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 const p=await context.newPage();p.setDefaultTimeout(7500);const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 try{
  await p.goto(fixture.url+role+'.html');const shell=p.locator('[data-cabinet-role='+role+']'),retry=p.getByRole('button',{name:'Повторить',exact:true});if(role==='teacher')await Promise.race([shell.waitFor(),retry.waitFor().then(()=>retry.click()).catch(()=>{})]);await shell.waitFor();
  let form,label,pendingLabel;
  if(role==='teacher'){const nav=p.locator('[data-cabinet-nav=overview]');if(!await nav.isVisible())await p.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();await p.getByRole('button',{name:'+ Создать класс',exact:true}).click();form=p.locator('dialog[open] form');await form.waitFor();await form.locator('input[name=title]').fill('Синтетический класс');label='Создать класс';pendingLabel='Сохраняется…';}
  else{form=p.locator('form[data-assignment]').first();await form.waitFor();await form.locator('textarea').fill('Синтетический ответ');label='Отправить ответ';pendingLabel='Отправляем ответ…';}
  const submit=form.locator('button[type=submit]');assert.equal(await submit.getAttribute('aria-busy'),null);assert(await form.getByRole('button',{name:label,exact:true}).isVisible());await submit.scrollIntoViewIfNeeded();const rest=await submit.boundingBox();
  async function checkBusy(expected){await submit.click();await form.getByRole('button',{name:pendingLabel,exact:true}).waitFor();await p.waitForFunction(()=>!!document.querySelector('[data-tas-pending=true]'));assert.equal(await submit.getAttribute('aria-busy'),'true');assert(await submit.isDisabled());assert.equal(await submit.innerText(),pendingLabel);const box=await submit.boundingBox();assert.equal(box.width,rest.width,'stable width');assert.equal(box.height,rest.height,'stable height');const indicator=await submit.locator('.tas-pending-work').evaluate(el=>({vis:getComputedStyle(el).visibility,animation:getComputedStyle(el,'::before').animationName,hiddenReady:el.previousElementSibling.getAttribute('aria-hidden')}));assert.equal(indicator.vis,'visible');assert.equal(indicator.hiddenReady,'true');assert.equal(indicator.animation,reducedMotion==='reduce'?'none':'tas-write-pending');await form.evaluate(f=>f.requestSubmit());await p.waitForTimeout(140);assert.equal(attempts,expected,'duplicate submission blocked on actual busy');assert(release,'actual POST pending');release();}
  await checkBusy(1);const alert=role==='teacher'?form.getByRole('alert'):p.locator('[data-assignment]').first().getByRole('alert');await alert.waitFor();await p.waitForFunction(()=>!document.querySelector('[data-tas-pending=true]'));assert.equal(await submit.getAttribute('aria-busy'),null);assert(await submit.isEnabled());assert.equal(await submit.locator('.tas-pending-work').evaluate(el=>getComputedStyle(el).visibility),'hidden');const restored=await submit.boundingBox();assert.equal(restored.width,rest.width);assert.equal(restored.height,rest.height);
  fail=false;await checkBusy(2);if(role==='teacher'){await p.locator('dialog[open]').waitFor({state:'hidden'});await p.getByText('Синтетический класс',{exact:true}).first().waitFor();}else{await p.getByText(/Синтетический ответ/).first().waitFor();await p.waitForFunction(()=>!document.querySelector('[data-tas-pending=true]'));}
  assert.equal(attempts,2);assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);console.log('PASS',role,width,reducedMotion,'actual delayed error/recovery/success, repeat blocked, width stable, indicator real');
 }finally{if(release)release();await context.close();await fixture.close();}
}
try{for(const reducedMotion of ['no-preference','reduce'])for(const role of ['teacher','student'])await exercise(role,reducedMotion==='reduce'?390:1440,reducedMotion)}finally{await browser.close()}
