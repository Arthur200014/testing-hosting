import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
const out=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useRef} from 'react';import {createRoot} from 'react-dom/client';
import {AppearanceControl,AppearanceProvider} from './src/appearance';
import {useMotionOwner} from './src/cabinet/shared/motion';
import '../tas-experience.css';
function Surface(){const ref=useRef(null);useMotionOwner(ref);return <main ref={ref} data-tas-react-shell=""><h1>Кабинет</h1><AppearanceControl/><label>Черновик<input defaultValue="Синтетический текст"/></label></main>}
createRoot(document.getElementById('root')).render(<AppearanceProvider accountId="00000000-0000-4000-8000-000000000001" backgroundActive={false}><Surface/></AppearanceProvider>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent',loader:{'.woff2':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}});
const js=out.outputFiles.find(x=>x.path.endsWith('.js')).contents,css=out.outputFiles.find(x=>x.path.endsWith('.css')).contents;
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end(js);return;}
 if(req.url==='/fixture.css'){res.writeHead(200,{'content-type':'text/css'});res.end(css);return;}
 res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const base='http://127.0.0.1:'+server.address().port;
 for(const width of [320,390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:'no-preference'});
  const faults=[];page.on('pageerror',e=>faults.push(e.message));
  await page.goto(base);
  const control=page.getByRole('button',{name:'Оформление',exact:true});await control.waitFor();
  const dialog=page.locator('dialog.tas-appearance-dialog');
  const right=()=>dialog.evaluate(d=>Math.round(parseFloat(getComputedStyle(d).right)));
  const moving=()=>dialog.evaluate(d=>d.getAnimations().some(a=>(a.transitionProperty==='right'||a.animationName==='tas-form-drawer-enter')&&['running','pending'].includes(a.playState)));
  await control.click();
  assert.equal(await dialog.getAttribute('data-tas-drawer-motion'),'slide');
  assert(await moving(),'pointer drawer did not visibly move at '+width);
  assert(await right()<=0,'pointer drawer entered at final edge without travel');
  // Keyboard navigation while a pointer-initiated entry is in flight must
  // immediately make its focused controls fully visible.
  await page.keyboard.press('Tab');
  const expected=width<=640?8:12;
  assert.equal(await moving(),false,'keyboard navigation left drawer travelling at '+width);
  assert.equal(await right(),expected,'focused drawer is not at final edge');
  assert(await dialog.evaluate(d=>d.contains(document.activeElement)));
  const theme=dialog.getByRole('combobox',{name:'Цветовая тема'});await theme.click();const popup=dialog.locator('.tas-select-popup[data-visual-state=open]');await popup.waitFor();await page.keyboard.press('Escape');
  assert(await theme.evaluate(e=>e===document.activeElement));
  await page.keyboard.press('Escape');assert.equal(await dialog.evaluate(d=>d.open),false);assert(await control.evaluate(e=>e===document.activeElement));
  await control.press('Enter');assert.equal(await dialog.getAttribute('data-tas-drawer-motion'),'');assert.equal(await moving(),false);assert.equal(await right(),expected);
  await dialog.getByRole('button',{name:'Готово'}).click();assert.equal(await dialog.evaluate(d=>d.open),false);assert(await control.evaluate(e=>e===document.activeElement));
  // An immediate pointer reopening must not be hidden by a stale exit.
  await control.click();assert.equal(await dialog.evaluate(d=>d.open),true);
  await page.emulateMedia({reducedMotion:'reduce'});await page.keyboard.press('Escape');await control.click();
  assert.equal(await moving(),false);assert.equal(await right(),expected);assert(await dialog.evaluate(d=>d.open));
  await page.keyboard.press('Escape');assert.equal(await dialog.evaluate(d=>d.open),false);
  assert.equal(await page.getByLabel('Черновик').inputValue(),'Синтетический текст');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(faults,[]);await page.close();
  console.log('PASS actual appearance drawer pointer travel, early keyboard settle, select/focus, reopening, reduced motion at '+width+'px');
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
