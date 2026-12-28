import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {build} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const built=await build({configFile:false,logLevel:'error',build:{write:false,cssCodeSplit:false,rollupOptions:{input:'tests/controls-motion.fixture.tsx',output:{format:'iife',inlineDynamicImports:true}}},define:{'process.env.NODE_ENV':'"production"'}});
const js=built.output.find(x=>x.type==='chunk').code,css=await readFile(new URL('../tas-experience.css',import.meta.url),'utf8')+'\n'+built.output.find(x=>x.type==='asset'&&x.fileName.endsWith('.css')).source;
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
try {
 for (const reducedMotion of ['no-preference','reduce']) {
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html lang="ru"><body style="margin:0"><div id="root"></div></body></html>');await page.addStyleTag({content:String(css)});await page.addScriptTag({content:js});
  const select=page.getByRole('combobox',{name:'Вариант',exact:true});await select.waitFor();
  const checkbox=page.getByRole('checkbox',{name:'Выбрано'}),radio=page.getByRole('radio',{name:'Режим Б'}),choice=page.getByRole('radio',{name:'Второе'}),sw=page.getByRole('switch',{name:'Повтор'}),open=page.getByRole('button',{name:'Открыть форму'});
  for(const w of [320,390,768,1440]) {
   await page.setViewportSize({width:w,height:844});
   assert.equal(await checkbox.evaluate(e=>getComputedStyle(e).appearance),'none');
   await checkbox.click();await page.waitForFunction(()=>{const e=document.querySelector('input[name=match]');return (getComputedStyle(e,'::before').opacity==='0')===!e.checked;});
   await radio.focus();await radio.press('Space');assert(await radio.isChecked());
   await page.locator(".tas-form-choice").filter({hasText:"Второе"}).click();assert(await choice.isChecked());assert.equal(await choice.evaluate(e=>getComputedStyle(e).width),'1px');
   const before=await sw.boundingBox();await sw.click();assert.equal(await sw.evaluate(e=>e.getAttribute('aria-checked')),w===320||w===768?'true':'false');assert.deepEqual(await sw.boundingBox(),before);
   const time=await sw.locator('circle').evaluate(e=>getComputedStyle(e).transitionDuration);assert.equal(time!=='0s',reducedMotion==='no-preference');
   await select.click();const popup=page.locator('.tas-select-popup[data-visual-state=open]');await popup.waitFor();const marker=popup.locator('.tas-select-highlight');assert(await marker.isVisible());
   assert.equal(await popup.evaluate(e=>getComputedStyle(e).animationName),reducedMotion==='no-preference'?'tas-popup-enter':'none');
   if(process.env.TAS_CONTROLS_SCREENSHOTS&&[390,1440].includes(w)){await page.waitForTimeout(260);await page.screenshot({path:`${process.env.TAS_CONTROLS_SCREENSHOTS}/${reducedMotion}-${w}-menu.png`});}
   const start=await marker.evaluate(e=>parseFloat(e.style.getPropertyValue('--tas-option-y')));
   const third=popup.getByRole('option',{name:'Третий вариант'});await third.hover();await page.waitForFunction(()=>parseFloat(document.querySelector('.tas-select-highlight')?.style.getPropertyValue('--tas-option-y'))>40);assert(await marker.evaluate(e=>parseFloat(e.style.getPropertyValue('--tas-option-y')))>start||w!==320);
   await third.click();assert.equal(await select.getAttribute('aria-expanded'),'false');assert.equal(await select.textContent(),'Третий вариант');
   await select.click();await select.press('ArrowUp');assert.equal(await popup.locator('.tas-select-highlight').evaluate(e=>getComputedStyle(e).transitionDuration),'0s');await select.press('Escape');assert(await select.evaluate(e=>document.activeElement===e));
   await select.click();await popup.getByRole('option',{name:'Первый вариант'}).click();assert.equal(await select.textContent(),'Первый вариант');
   await open.click();const dialog=page.getByRole('dialog',{name:'Настройка'});await dialog.waitFor();assert.equal(await dialog.evaluate(e=>getComputedStyle(e).transform),'none');await dialog.getByRole('combobox',{name:'Номер'}).click();await dialog.getByRole('option',{name:'Второй'}).click();await dialog.getByRole('button',{name:'Закрыть'}).click();await dialog.waitFor({state:'detached'});assert(await open.evaluate(e=>document.activeElement===e));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.getByRole('button',{name:'Сохранить'}).click();assert.equal(JSON.parse(await page.locator('output').textContent()).mode,'second');
  await page.getByRole('button',{name:'Тема'}).click();assert(await checkbox.evaluate(e=>getComputedStyle(e).backgroundColor!=='rgba(0, 0, 0, 0)'));
  await page.getByRole('button',{name:'Движение'}).click();await select.click();assert.equal(await page.locator('.tas-select-popup').evaluate(e=>getComputedStyle(e).animationName),'none');
  assert.deepEqual(errors,[]);await page.close();console.log('PASS controls',reducedMotion,'320/390/768/1440, native form/radio/switch, select highlight/repeat/keyboard, modal focus and theme');
 }
}finally{await browser.close()}
