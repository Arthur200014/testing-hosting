import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
const bundle=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React from 'react';import{createRoot}from'react-dom/client';
import{Icon}from'./src/cabinet/shared/Icon';
function App(){return <main data-tas-appearance data-ui-motion-effective="on" style={{display:'grid',gap:12,maxWidth:260}}>
<button aria-label="Скачать" style={{width:44,height:44}}><Icon name="download"/></button>
<button aria-label="Назад" style={{width:44,height:44}}><Icon name="back"/></button>
<button aria-label="Удалить" disabled style={{width:44,height:44}}><Icon name="trash"/></button>
<h1><Icon name="calendar" kind="material"/> Расписание</h1></main>}
createRoot(document.getElementById('root')).render(<App/>);`
},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=await readFile(new URL('../tas-experience.css',import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'no-preference'});
try{
 await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
 await page.addStyleTag({content:css});await page.addScriptTag({content:js});
 const download=page.getByRole('button',{name:'Скачать'}),moving=download.locator('[data-tas-icon-motion]'),fixed=download.locator('path:not([data-tas-icon-motion])');
 await download.waitFor();const before=await download.boundingBox();
 const transform=loc=>loc.evaluate(el=>getComputedStyle(el).transform);
 assert.equal(await transform(moving),'none');
 await download.hover();await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-tas-icon-motion=down]')).transform!=='none');
 assert.equal(await transform(fixed),'none');assert.deepEqual(await download.boundingBox(),before);
 await page.mouse.move(380,700);await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-tas-icon-motion=down]')).transform==='none');
 const back=page.getByRole('button',{name:'Назад'});await back.focus();assert.equal(await transform(back.locator('path')),'none');
 await page.getByRole('button',{name:'Удалить'}).hover({force:true});assert.equal(await transform(page.locator('[data-tas-icon-motion=lid]')),'none');
 await page.emulateMedia({reducedMotion:'reduce'});await download.hover();assert.equal(await transform(moving),'none');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.locator('main').evaluate(el=>el.setAttribute('data-ui-motion-effective','off'));await download.hover();assert.equal(await transform(moving),'none');
 console.log('PASS directional icon, static fixed part and target, disabled/focus/reduced motion/preference no motion');
}finally{await browser.close();}
