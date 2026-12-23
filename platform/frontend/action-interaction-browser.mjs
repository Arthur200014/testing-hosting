import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'vite';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const built=await build({configFile:false,logLevel:'error',build:{write:false,cssCodeSplit:false,rollupOptions:{input:'tests/action-interaction.fixture.tsx',output:{format:'iife',inlineDynamicImports:true}}},define:{'process.env.NODE_ENV':'"production"'}});
const js=built.output.find(x=>x.type==='chunk').code,css=await readFile(new URL('../tas-experience.css',import.meta.url),'utf8')+'\n'+built.output.find(x=>x.type==='asset'&&x.fileName.endsWith('.css')).source;
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:320,height:844},reducedMotion:'reduce'}), errors=[];page.on('pageerror',e=>errors.push(e.message));
try {
 await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');await page.addStyleTag({content:String(css)});await page.addScriptTag({content:js});
 await page.locator('[data-interaction-mounted=true]').waitFor();
 const icon=page.getByRole('button',{name:'Следующий день'}),tip=page.locator('.tas-action-tooltip');
 await page.keyboard.press('Tab');assert(await icon.evaluate(el=>el===document.activeElement));await tip.waitFor();assert.equal(await tip.textContent(),'Следующий день');
 await page.keyboard.press('Escape');await tip.waitFor({state:'detached'});assert(await icon.evaluate(el=>el===document.activeElement));
 await page.getByRole('button',{name:'Другой элемент'}).focus();await icon.hover();await tip.waitFor();assert.equal(await tip.textContent(),'Следующий день');
 await page.mouse.move(315,600);await tip.waitFor({state:'detached'});
 for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:844});
   for(const name of ['Выйти из звонка','Завершить для всех']){
    const action=page.getByRole('button',{name,exact:true});assert(await action.isVisible());assert(await action.locator('.tas-call-button-text').evaluate(el=>el.getBoundingClientRect().width>10&&getComputedStyle(el).clipPath==='none'));
    const rect=await action.boundingBox();assert(rect.width>=44&&rect.height>=44&&rect.x>=0&&rect.x+rect.width<=width);
   }
 }
 await page.getByRole('button',{name:'Выйти из звонка',exact:true}).click();assert.equal(await page.locator('body').getAttribute('data-leave'),'1');assert.equal(await page.locator('body').getAttribute('data-end'),null);
 await page.getByRole('button',{name:'Завершить для всех',exact:true}).click();assert.equal(await page.locator('body').getAttribute('data-end'),'1');
 assert.deepEqual(errors,[]);console.log('PASS source components: keyboard/hover tooltip with Escape and focus, visible distinct leave/end actions at 320/390/1440, mock controller calls only');
}finally{await browser.close();}
