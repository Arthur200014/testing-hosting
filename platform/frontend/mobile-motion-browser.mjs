import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture({classStatistics:true});
const b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
const errors=[],external=[];
const metrics=page=>page.evaluate(()=>{const main=document.querySelector('.tas-cab-main');return {y:main.getBoundingClientRect().top,scroll:window.scrollY,w:document.documentElement.scrollWidth,inert:main.inert}});
const focus=loc=>loc.evaluate(e=>document.activeElement===e);
async function open(page){
 await page.goto(f.url+'teacher.html');
 const retry=page.getByRole('button',{name:'Повторить',exact:true});await Promise.race([retry.waitFor(),page.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor()]);
 if(await retry.isVisible())await retry.click();await page.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
}
try{
for(const [w,h,touch] of [[320,667,true],[390,844,true],[667,320,true],[768,900,true],[1440,900,false]]){
 const c=await b.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,reducedMotion:'no-preference',serviceWorkers:'block',locale:'ru-RU',timezoneId:'Europe/Moscow'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():(external.push(r.request().url()),r.abort()));await c.addCookies([{name:'qa_teacher',value:'north',url:f.origin}]);const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 await open(p);await p.waitForTimeout(250);
 const menu=p.locator('.tas-cab-menu'),body=p.locator('.tas-cab-sidebar-body');
 const checkWidth=async()=>assert.equal((await metrics(p)).w,w);
 if(w<=900){
   const initial=await metrics(p);assert.equal(initial.inert,false);assert.equal(await body.evaluate(e=>e.inert),true);
   await menu.focus();await p.keyboard.press('Enter');assert.equal(await menu.getAttribute('aria-expanded'),'true');assert.equal(await body.evaluate(e=>e.inert),false);
   assert.equal((await metrics(p)).inert,true);assert.equal((await metrics(p)).y,initial.y);assert.equal((await metrics(p)).scroll,initial.scroll);
   const last=p.getByRole('button',{name:'Выйти',exact:true});await last.focus();await p.keyboard.press('Tab');assert.equal(await p.getByRole('button',{name:'TAS — главная'}).evaluate(e=>document.activeElement===e),true);
   await p.keyboard.press('Shift+Tab');assert.equal(await focus(last),true);
   await p.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal((await metrics(p)).inert,false);assert.equal(await focus(menu),true);
   // Fast toggle doesn't leave stale handlers or steal focus.
   for(let i=0;i<8;i++)await menu.click();
   assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(await body.evaluate(e=>e.inert),true);
   await menu.click();const appearance=p.getByRole('button',{name:'Оформление'});await appearance.click();
   await p.getByRole('dialog',{name:'Оформление'}).waitFor();await p.keyboard.press('Escape');
   assert.equal(await menu.getAttribute('aria-expanded'),'true','native Escape should not close menu');assert.equal(await focus(appearance),true);
   await p.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(await focus(menu),true);
   await menu.click();const backdrop=p.locator('.tas-cab-menu-backdrop');
   // Narrow landscape may fill vertical space; click in the always-clear left margin.
   await backdrop.click({position:{x:2,y:h-4}});
   assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.equal(await body.evaluate(e=>e.inert),true);assert.equal((await metrics(p)).y,initial.y);await checkWidth();
   await p.emulateMedia({reducedMotion:'reduce'});await menu.click();assert.equal(await body.evaluate(e=>getComputedStyle(e).transitionDuration),'0s');await p.keyboard.press('Escape');await p.emulateMedia({reducedMotion:'no-preference'});
 }else {assert.equal(await menu.isVisible(),false);assert.equal(await body.evaluate(e=>e.inert),false);}
 async function nav(name){if(await menu.isVisible())await menu.click();await p.getByRole('button',{name,exact:true}).first().click();}
 await nav('Мои классы');await p.locator('.tas-class-card').first().waitFor();await p.waitForTimeout(220);
 if(w<=690){
   const toggle=p.getByRole('button',{name:'Фильтры',exact:true});const card=p.locator('.tas-class-card').first();const y=await card.evaluate(e=>e.offsetTop);await toggle.click();assert.equal(await card.evaluate(e=>e.offsetTop),y);
   const format=p.getByRole('combobox',{name:'Формат',exact:true});await format.waitFor();await chooseSelect(format,'individual');await p.keyboard.press('Escape');assert.equal(await format.isVisible(),false);assert.equal(await focus(p.getByRole('button',{name:/^Фильтры/})),true);
   await p.getByRole('button',{name:/^Фильтры/}).click();assert.equal(await p.getByRole('combobox',{name:'Формат',exact:true}).isVisible(),true);await p.getByRole('searchbox',{name:'Поиск'}).click(); // within toolbar, stays open
   await p.getByRole('heading',{name:'Мои классы',exact:true}).click();assert.equal(await format.isVisible(),false);await p.getByRole('button',{name:'Сбросить фильтры'}).click();
 }
 await checkWidth();
 await nav('Библиотека');await p.locator('.tas-lib-item').first().waitFor();await p.waitForTimeout(220);
 if(w<=540){
   const card=p.locator('.tas-lib-item').first();const y=await card.evaluate(e=>e.offsetTop);const toggle=p.getByRole('button',{name:/Дополнительные фильтры/});await toggle.click();assert.equal(await card.evaluate(e=>e.offsetTop),y);
   await chooseSelect(p.getByRole('combobox',{name:'Сортировка'}),'title');await p.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await focus(toggle),true);await toggle.click();
   await p.getByRole('button',{name:'Создать папку'}).click();await p.getByRole('dialog',{name:'Создать папку'}).waitFor();await p.keyboard.press('Escape');
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');await p.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 }
 await checkWidth();
 await nav('ДЗ');await p.locator('.tas-dz-card').first().waitFor();await p.waitForTimeout(220);
 if(w<=500){
   const y=await p.locator('.tas-dz-stage').evaluate(e=>e.offsetTop);const toggle=p.locator('.tas-dz-filter-toggle');await toggle.click();assert.equal(await p.locator('.tas-dz-stage').evaluate(e=>e.offsetTop),y);await p.getByRole('button',{name:/Только просроченные/}).click();await p.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await focus(toggle),true);
 }
 await nav('Расписание');await p.locator('.tas-day-slot').first().waitFor();assert.equal(await p.locator('.tas-day-slot').count(),96);
 const slot=p.getByRole('button',{name:'Добавить занятие, 10:15',exact:true});const r=await slot.boundingBox();if(touch)assert(r.height>=44);
 await slot.focus();await p.keyboard.press('ArrowDown');assert.equal(await p.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Добавить занятие, 10:30');
 await slot.click();const planner=p.getByRole('dialog');await planner.waitFor();assert.match(await planner.innerText(),/10:15/);await p.keyboard.press('Escape');
 if(!touch){
   const sc=p.locator('.tas-day-scroll'),minute=()=>sc.evaluate(e=>e.scrollTop/e.querySelector('.tas-day-timeline').offsetHeight*1440);
   await sc.evaluate(e=>{e.scrollTop=e.querySelector('.tas-day-timeline').offsetHeight*.4});await p.waitForTimeout(100);const before=await minute();await p.setViewportSize({width:768,height:900});await p.waitForTimeout(180);assert(Math.abs(before-await minute())<2,'density change should preserve minute');await p.setViewportSize({width:w,height:h});
 }
 await checkWidth();console.log('PASS',w,h,touch);await c.close();
}
assert.deepEqual(f.failures,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(f.requests.filter(r=>r.method!=='GET'),[]);console.log('PASS: overlay geometry, focus loop/Escape/native dialog, backdrop, rapid toggles, reduced motion, non-shifting filter controls, retained selections, 96 slots/density/15min, no writes/external/errors');
}finally{await b.close();await f.close();}
