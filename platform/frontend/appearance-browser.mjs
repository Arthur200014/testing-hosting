import {chooseSelect,selectValue,selectOptions} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
const here=dirname(fileURLToPath(import.meta.url));
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const temp=await mkdtemp(join(tmpdir(),'tas-appearance-browser.'));
let browser,server;
try {
  await build({
    root:here,configFile:false,mode:'development',logLevel:'error',base:'./',
    define:{'process.env.NODE_ENV':JSON.stringify('development')},
    build:{outDir:temp,emptyOutDir:true,minify:false,lib:{
      entry:resolve(here,'tests/appearance.fixture.tsx'),formats:['es'],fileName:()=> 'appearance.js',cssFileName:'appearance'
    }}
  });
  const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TAS — проверка оформления</title><link rel="stylesheet" href="/appearance.css"><body style="margin:0"><div id="root"></div><script type="module" src="/appearance.js"></script></body></html>';
  const js=await readFile(join(temp,'appearance.js')),css=await readFile(join(temp,'appearance.css'));
  server=createServer((req,res)=>{
    const files={'/': ['text/html; charset=utf-8',html],'/appearance.js':['text/javascript',js],'/appearance.css':['text/css',css],'/favicon.ico':['image/x-icon','']};
    const item=files[req.url];
    if(!item){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':item[0]}).end(item[1]);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const errors=[], external=[];
  async function pageAt(w, reducedMotion, fallback=false) {
    const page=await browser.newPage({viewport:{width:w,height:820},reducedMotion});
    page.setDefaultTimeout(7500);
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>{if(!req.url().startsWith(origin))external.push(req.url());});
    await page.addInitScript(({fallback})=>{
      const original=HTMLCanvasElement.prototype.getContext;
      const draw=WebGLRenderingContext.prototype.drawArrays;
      const rAF=window.requestAnimationFrame.bind(window), cancel=window.cancelAnimationFrame.bind(window);
      const watched=new Set();
      window.coreTest={frames:0,maxPending:0,contexts:0};
      WebGLRenderingContext.prototype.drawArrays=function(...args){
        if(this.canvas.hasAttribute('data-tas-liquid'))window.coreTest.frames++;
        return draw.apply(this,args);
      };
      HTMLCanvasElement.prototype.getContext=function(...args){
        if(args[0]==='webgl'&&this.hasAttribute('data-tas-liquid')){
          window.coreTest.contexts++;
          if(fallback)return null;
        }
        return original.apply(this,args);
      };
      window.requestAnimationFrame=function(fn){
        const interested=fn.name==='loop';
        const id=rAF(ts=>{watched.delete(id);fn(ts);});
        if(interested){watched.add(id); window.coreTest.maxPending=Math.max(window.coreTest.maxPending,watched.size);}
        return id;
      };
      window.cancelAnimationFrame=function(id){watched.delete(id);return cancel(id);};
    },{fallback});
    await page.goto(origin);
    await page.waitForSelector('[data-tas-liquid][data-engine="'+(fallback?'fallback':'webgl')+'"]');
    return page;
  }
  const p=await pageAt(1440,'no-preference');
  const canvas=p.locator('[data-tas-liquid]'),root=p.locator('[data-tas-appearance]');
  const control=p.getByRole('button',{name:'Оформление',exact:true});
  await p.waitForFunction(()=>window.coreTest.frames>1);
  await p.getByRole('button',{name:'Пересоздать оболочку',exact:true}).click();
  await p.waitForFunction(()=>window.coreTest.contexts>=2);
  assert.equal(await p.evaluate(()=>window.coreTest.maxPending),1,'an unmounted canvas retained its rAF');
  assert.equal(await canvas.count(),1);
  assert.equal(await p.evaluate(()=>window.verifyAppearanceStore()),true);
  const draft=p.getByRole('textbox',{name:'Черновик'});await draft.fill('неизменный черновик');
  await p.evaluate(()=>{window.originalSurface=document.querySelector('[data-tas-surface]');window.originalCanvas=document.querySelector('[data-tas-liquid]');});
  await control.press('Enter');
  const dialog=p.getByRole('dialog',{name:'Оформление',exact:true});
  await dialog.waitFor();
  const themes=dialog.getByRole('combobox',{name:'Цветовая тема'});
  const fonts=dialog.getByRole('combobox',{name:'Шрифты'});
  const finish=dialog.getByRole('combobox',{name:'Отделка'});
  const motion=dialog.getByRole('combobox',{name:'Фон'});
  assert.equal((await selectOptions(themes)).length,12);
  assert.equal((await selectOptions(fonts)).length,13);
  for(const id of ['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']){
    await chooseSelect(themes, id);
    assert.equal(await root.getAttribute('data-theme-id'),id);
    assert(await root.evaluate(e=>getComputedStyle(e).getPropertyValue('--tas-ink').trim()));
  }
  await chooseSelect(fonts, 'fine');await chooseSelect(themes, 'jade');await chooseSelect(finish, 'marble');
  assert.equal(await root.getAttribute('data-font-pair-id'),'fine');
  assert.equal(await root.getAttribute('data-finish'),'marble');
  assert.equal(await root.getAttribute('data-type-heading'),'cormorant');
  assert.equal(await root.getAttribute('data-type-body'),'plex');
  assert(await p.evaluate(async()=>{
    const fonts=await document.fonts.load('700 18px '+JSON.stringify('TAS Cormorant Garamond'),'Результаты');
    return fonts.length===1&&fonts[0].status==='loaded';
  }));
  await chooseSelect(motion, 'paused');
  await p.waitForSelector('[data-tas-liquid][data-running="false"]');
  await p.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Оформление');
  assert.equal(await draft.inputValue(),'неизменный черновик');
  assert(await p.evaluate(()=>window.originalSurface===document.querySelector('[data-tas-surface]')&&window.originalCanvas===document.querySelector('[data-tas-liquid]')));
  const n=await p.evaluate(()=>window.coreTest.frames);
  await p.evaluate(()=>new Promise(r=>setTimeout(r,110)));
  assert((await p.evaluate(()=>window.coreTest.frames))-n<=1,'paused canvas rendered repeatedly');
  await p.reload();
  await p.waitForSelector('[data-theme-id="jade"][data-font-pair-id="fine"][data-finish="marble"]');
  await p.getByRole('button',{name:'Второй аккаунт'}).click();
  assert.equal(await root.getAttribute('data-theme-id'),'mirror');
  await p.getByRole('button',{name:'Первый аккаунт'}).click();
  assert.equal(await root.getAttribute('data-theme-id'),'jade');
  await control.click();await chooseSelect(motion, 'on');
  await dialog.getByRole('button',{name:'Готово'}).click();
  await p.waitForSelector('[data-tas-liquid][data-running="true"]');
  await p.getByRole('button',{name:'Доска / кабинет'}).click();
  await p.waitForSelector('[data-tas-liquid][data-running=false]',{state:'attached'});
  assert.equal(await root.getAttribute('data-background-active'),'false');
  await p.getByRole('button',{name:'Доска / кабинет'}).click();
  await p.waitForSelector('[data-tas-liquid][data-running=true]');
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await canvas.getAttribute('data-running'),'false');
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await canvas.getAttribute('data-running'),'true');
  await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  assert.equal(await canvas.getAttribute('data-running'),'false');
  await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  assert.equal(await canvas.getAttribute('data-running'),'true');
  assert.equal(await p.evaluate(()=>window.coreTest.maxPending),1);
  await p.getByRole('button',{name:'Выйти'}).click();
  assert(await control.isDisabled());
  assert.equal(await root.getAttribute('data-theme-id'),'mirror');
  assert.equal(await canvas.getAttribute('data-running'),'false');

  const m=await pageAt(320,'reduce');
  const mroot=m.locator('[data-tas-appearance]');
  await m.getByRole('button',{name:'Оформление',exact:true}).click();
  const md=m.getByRole('dialog',{name:'Оформление'});
  await chooseSelect(md.getByRole('combobox',{name:'Фон'}), 'on');
  assert.equal(await mroot.getAttribute('data-motion-effective'),'off');
  assert.equal(await m.locator('[data-tas-liquid]').getAttribute('data-running'),'false');
  assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
  await md.getByRole('button',{name:'Готово'}).click();
  const o=await pageAt(390,'no-preference',true);
  assert.equal(await o.locator('[data-tas-liquid]').getAttribute('data-running'),'false');
  assert(await o.locator('[data-tas-liquid]').evaluate(c=>getComputedStyle(c).backgroundImage.startsWith('linear-gradient')));
  await o.getByRole('button',{name:'Оформление',exact:true}).click();
  await chooseSelect(o.getByRole('combobox',{name:'Цветовая тема'}), 'sand');
  assert.equal(await o.locator('[data-tas-appearance]').getAttribute('data-theme-id'),'sand');
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('PASS React appearance: 12 palettes, 12 font pairs; one persistent canvas / max one RAF; scope, stale/failed storage, draft, focus, reduced motion, paused/hidden/board/print and static fallback.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server ? server.close(resolve) : resolve());
  await rm(temp,{recursive:true,force:true});
}
