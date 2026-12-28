import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'vite';
import {chooseSelect,selectValue} from './select-browser-helpers.mjs';
import {makeIntegrationFixture,teacherPassword} from './react-integration-fixture.mjs';
const require=createRequire(import.meta.url),{chromium,webkit}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const built=await build({configFile:false,logLevel:'error',build:{write:false,cssCodeSplit:false,rollupOptions:{input:'tests/select.fixture.tsx',output:{format:'iife',inlineDynamicImports:true}}},define:{'process.env.NODE_ENV':'"production"'}});
const js=built.output.find(x=>x.type==='chunk').code,css=built.output.find(x=>x.type==='asset'&&x.fileName.endsWith('.css')).source;
const fixture=await makeIntegrationFixture(),screens=process.env.TAS_SELECT_SCREENSHOTS;
const errors=[];
const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
try{
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7500);
 await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');await page.addStyleTag({content:String(css)});await page.addScriptTag({content:js});
 const format=page.getByRole('combobox',{name:'Формат'}),member=page.getByRole('combobox',{name:'Ученик'}),save=page.getByRole('button',{name:'Сохранить'});
 await format.focus();await format.press('Enter');assert.equal(await format.getAttribute('aria-expanded'),'true');
 await format.dispatchEvent('keydown',{key:'Г',bubbles:true});await format.press('Enter');assert.equal(await selectValue(format),'group');assert.equal(await page.locator('#seen').textContent(),'group');
 await format.press('Enter');await format.press('End');await format.press('Enter');assert.equal(await selectValue(format),'individual');
 await format.press('Enter');await format.press('Escape');assert.equal(await format.getAttribute('aria-expanded'),'false');assert(await format.evaluate(el=>el===document.activeElement));
 assert(await page.getByRole('combobox',{name:'Заблокирован'}).isDisabled());
 await save.click();assert.equal(await member.getAttribute('aria-invalid'),'true');assert(await member.evaluate(el=>el===document.activeElement));
 await member.focus();await member.press('Enter');await page.keyboard.press('Tab');
 const search=page.getByRole('combobox',{name:'Поиск вариантов'});
 assert(await search.evaluate(el=>el===document.activeElement),'Tab enters search in long list');
 await search.fill('Ученик 104');await search.press('Home');assert.equal(await search.evaluate(el=>el.selectionStart),0,'Home caret');
 await search.press('End');assert.equal(await search.evaluate(el=>el.selectionStart),10,'End caret');
 await search.press('ArrowDown');assert.equal(await search.getAttribute('aria-activedescendant'),await page.getByRole('option').getAttribute('id'));
 await search.press('Escape');assert(await member.evaluate(el=>el===document.activeElement));
 await member.press('Enter');await member.press('Tab');await search.press('Tab');
 assert(await save.evaluate(el=>el===document.activeElement),'Tab from search continues from trigger');
 await member.click();await search.fill('Ученик 104');assert.equal(await page.getByRole('option').count(),1);await page.getByRole('option',{name:'Ученик 104'}).click();
 await save.click();assert.deepEqual(JSON.parse(await page.locator('#payload').textContent()),{format:'individual',member:'s104'});
 await page.getByRole('button',{name:'Сброс'}).click();await page.waitForFunction(()=>document.querySelector('select[name=format]').value==='individual'&&document.querySelector('select[name=member]').value==='');assert.equal(await selectValue(member),'');assert.equal(await selectValue(format),'individual','controlled selection unchanged on native reset');
 await page.getByRole('button',{name:'Открыть форму'}).click();let modal=page.getByRole('dialog',{name:'Форма'}),choice=modal.getByRole('combobox',{name:'Выбор'});
 for(const width of [1440,390]){
   await page.setViewportSize({width,height:844});await choice.click();
   assert(await modal.getByRole('listbox').isVisible());assert(await modal.getByRole('listbox').evaluate(el=>el.closest('dialog')?.open));
   const metrics=await page.locator('.tas-select-popup').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight}});
   assert(metrics.left>=0&&metrics.right<=metrics.width&&metrics.top>=0&&metrics.bottom<=metrics.height,JSON.stringify(metrics));
   if(screens)await page.screenshot({path:screens+'/dialog-'+width+'.png'});
   await choice.press('Escape');assert(await modal.isVisible());assert.equal(await choice.getAttribute('aria-expanded'),'false');
 }
 await modal.getByRole('button',{name:'Закрыть форму'}).click();
 console.log('PASS component: Cyrillic typeahead, arrow/home/end, Escape focus, disabled/required/formData/reset, long search, 390/1440 dialog portal geometry');
 await page.close();
 const app=await context.newPage();app.on('pageerror',e=>errors.push(e.message));await context.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
 await app.goto(fixture.url+'teacher.html');await app.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();await app.getByRole('button',{name:'Повторить',exact:true}).click();
 await app.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await app.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await app.getByRole('button',{name:'Войти',exact:true}).click();await chooseSelect(app.getByRole('combobox',{name:'Выберите кабинет'}),'north');await app.getByRole('button',{name:'Войти',exact:true}).click();await app.locator('[data-cabinet-role=teacher]').waitFor();
 await app.getByRole('button',{name:'Оформление',exact:true}).click();
 const actualSettings=app.getByRole('dialog',{name:'Оформление'}),actualFonts=actualSettings.getByRole('combobox',{name:'Шрифты'}),actualSearch=actualSettings.getByRole('combobox',{name:'Поиск вариантов'});
 await actualFonts.focus();await actualFonts.press('Enter');await app.keyboard.press('Tab');assert(await actualSearch.evaluate(el=>el===document.activeElement));
 await actualSearch.fill('Manrope');await actualSearch.press('Home');assert.equal(await actualSearch.evaluate(el=>el.selectionStart),0);
 await actualSearch.press('End');assert.equal(await actualSearch.evaluate(el=>el.selectionStart),7);
 await actualSearch.press('Tab');assert(await actualSettings.getByRole('combobox',{name:'Отделка'}).evaluate(el=>el===document.activeElement));
 await actualSettings.getByRole('button',{name:'Готово'}).click();
 await app.locator('[data-cabinet-nav="overview"]').click();const filter=app.getByRole('combobox',{name:'Программа',exact:true});await filter.waitFor();assert(await filter.isEnabled(),'current class Program filter must be actionable');
 for(const width of [1440,390]){
  await app.setViewportSize({width,height:844});
  for(const theme of ['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']){
   if(width===390)await app.getByRole('button',{name:'Открыть меню'}).click();await app.getByRole('button',{name:'Оформление',exact:true}).click();const d=app.getByRole('dialog',{name:'Оформление'});await chooseSelect(d.getByRole('combobox',{name:'Цветовая тема'}),theme);await d.getByRole('button',{name:'Готово'}).click();if(width===390&&await app.getByRole('button',{name:'Свернуть меню'}).isVisible())await app.getByRole('button',{name:'Свернуть меню'}).click();
   await filter.click();const actual=app.getByRole('listbox',{name:'Программа',exact:true});assert(await actual.isVisible());
   const info=await actual.evaluate(el=>{const p=el.parentElement,r=p.getBoundingClientRect(),s=getComputedStyle(p),token=getComputedStyle(document.querySelector('[data-tas-appearance]')).getPropertyValue('--tas-dialog').trim();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight,bg:s.backgroundColor,theme:token}});
   assert(info.left>=0&&info.right<=info.w&&info.top>=0&&info.bottom<=info.h,JSON.stringify(info));
   if(screens&&['pearl','mirror'].includes(theme))await app.screenshot({path:screens+'/class-'+theme+'-'+width+'.png'});
   await filter.press('Escape');
  }
 }
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 console.log('PASS canonical teacher class dropdown 12 themes × 2 viewports (actual opened list, bounds, no errors)');
}finally{await context.close();await browser.close();await fixture.close();}
