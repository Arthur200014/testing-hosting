import assert from 'node:assert/strict';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture({classStatistics:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
async function open(page,role){
 await page.goto(fixture.url+role+'.html');
 const retry=page.getByRole('button',{name:'Повторить',exact:true});
 if(role==='teacher'){
   await Promise.race([retry.waitFor(),page.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor()]);
   if(await retry.isVisible())await retry.click();
   await page.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 }else {const today=page.locator('[data-cabinet-role=student]').getByRole('heading',{name:'Сегодня',exact:true});try{await today.waitFor();}catch(e){console.error('STUDENT STATE',await page.locator('body').innerText(),await page.locator('[data-cabinet-role]').count());throw e;}}
}
async function nav(page,name){
 const menu=page.getByRole('button',{name:'Открыть меню'});
 if(await menu.isVisible())await menu.click();
 await page.getByRole('button',{name,exact:true}).first().click();
}
const size=async(page,w)=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),w);};
const external=[],errors=[];
try{
 for(const [w,h,touch] of [[320,667,true],[390,844,true],[667,320,true],[768,900,true],[1440,900,false]]){
   const context=await browser.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,locale:'ru-RU',timezoneId:'Europe/Moscow',reducedMotion:'reduce',serviceWorkers:'block'});
   await context.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():(external.push(r.request().url()),r.abort()));
   await context.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin},{name:'qa_student',value:'1',url:fixture.origin}]);
   const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
   await open(p,'teacher');
   await size(p,w);
   await nav(p,'Мои классы');await p.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();
   const ctoggle=p.getByRole('button',{name:'Фильтры',exact:true});
   const format=p.getByRole('combobox',{name:'Формат',exact:true});
   if(w<=690){assert.equal(await format.isVisible(),false);await ctoggle.click();assert.equal(await ctoggle.getAttribute('aria-expanded'),'true');}
   await chooseSelect(format,'individual');
   // Filter state remains active when its controls collapse.
   if(w<=690){await p.getByRole('button',{name:/^Фильтры/}).click();assert.equal(await format.isVisible(),false);assert.match(await p.getByRole('button',{name:/^Фильтры/}).innerText(),/•/);}
   await p.getByRole('button',{name:'Сбросить фильтры'}).click();
   await p.getByRole('searchbox',{name:'Поиск'}).fill('Fixture Class');
   assert.equal(await p.locator('.tas-class-card').count(),1);
   await p.getByRole('searchbox',{name:'Поиск'}).fill('');await size(p,w);
   if(w===320)console.log('classes card y',Math.round((await p.locator('.tas-class-card').first().boundingBox()).y));
   await nav(p,'Библиотека');await p.getByRole('heading',{name:'Библиотека',exact:true}).waitFor();
   const add=p.getByRole('button',{name:'Добавить',exact:true});
   const link=p.getByRole('button',{name:'Добавить ссылку',exact:true});
   const template=p.getByRole('button',{name:'Создать шаблон',exact:true});
   if(w<=540){assert.equal(await link.isVisible(),false);await add.click();assert.equal(await add.getAttribute('aria-expanded'),'true');}
   await link.click();await p.getByRole('dialog',{name:'Добавить ссылку'}).waitFor();await p.keyboard.press('Escape');
   if(w<=540){assert.equal(await add.getAttribute('aria-expanded'),'false');await add.click();}
   await template.click();await p.getByRole('dialog',{name:'Создать шаблон'}).waitFor();await p.keyboard.press('Escape');
   // The template drawer maintains the library route; reopen the root and check filter/search.
   await nav(p,'Библиотека');await p.getByRole('heading',{name:'Библиотека',exact:true}).waitFor();
   const libtoggle=p.getByRole('button',{name:'Дополнительные фильтры'});
   const folder=p.getByRole('combobox',{name:'Сортировка'});
   if(w<=540){if(!await folder.isVisible())await libtoggle.click();}
   await chooseSelect(folder,'title');if(w<=540){await libtoggle.click();assert.equal(await folder.isVisible(),false);assert.match(await libtoggle.innerText(),/активны/);}
   await p.getByRole('searchbox',{name:'Поиск'}).fill('Fixture Library Template');
   await p.locator('.tas-lib-item').first().waitFor();assert.equal(await p.locator('.tas-lib-item').count(),1);await size(p,w);
   if(w===320)console.log('library card y',Math.round((await p.locator('.tas-lib-item').first().boundingBox()).y));
   await nav(p,'ДЗ');await p.getByRole('heading',{name:'Домашние задания'}).waitFor();
   const dzToggle=p.getByRole('button',{name:/^Фильтры/});
   const late=p.getByRole('button',{name:/^Только просроченные/});
   if(w<=500){assert.equal(await late.isVisible(),false);await dzToggle.click();}
   await late.click();assert.equal(await late.getAttribute('aria-pressed'),'true');
   if(w<=500){await dzToggle.click();assert.equal(await late.isVisible(),false);assert.match(await dzToggle.innerText(),/•/);await dzToggle.click();}
   await late.click();assert.equal(await late.getAttribute('aria-pressed'),'false');
   if(w<=500)await dzToggle.click();
   await p.getByRole('searchbox',{name:'Поиск'}).fill('Fixture Assignment 0');
   assert.equal(await p.locator('.tas-dz-card').count()>=1,true);await size(p,w);
   await nav(p,'Расписание');await p.locator('.tas-day-slot').first().waitFor();
   assert.equal(await p.locator('.tas-day-slot').count(),96);
   const slot=p.getByRole('button',{name:'Добавить занятие, 10:15',exact:true});
   const r=await slot.boundingBox();if(touch)assert(r.height>=44,`quarter height ${r.height}`);else assert(r.height<30);
   await slot.click();const planner=p.getByRole('dialog');await planner.waitFor();assert.match(await planner.innerText(),/10:15/);await p.keyboard.press('Escape');await size(p,w);
   await open(p,'student');await p.getByRole('button',{name:/Следующее задание/}).waitFor();
   const priority=p.getByRole('button',{name:/Следующее задание/});
   const y=(await priority.boundingBox()).y;console.log(w,h,'quarter',r.height,'student priority y',Math.round(y));
   if(w===320)assert(y<h,`priority must begin above first fold: ${y}`);
   await priority.click();assert.equal(await p.getByRole('textbox',{name:'Ваш ответ'}).isVisible(),true);await size(p,w);
   await context.close();
 }
 assert.deepEqual(fixture.failures,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(fixture.requests.filter(r=>r.method!=='GET'),[]);
 console.log('PASS 5 viewports, mobile filter state/search, library actions, exact 15-minute click, student priority navigation, no synthetic route failures');
}finally{await browser.close();await fixture.close();}
