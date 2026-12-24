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
  const themeIds=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
  const selectedPalettes={
    mirror:{label:'Ink & Pop',canvas:'rgb(248, 247, 242)',primary:'rgb(34, 34, 38)'},
    frost:{label:'Светлый класс',canvas:'rgb(244, 247, 252)',primary:'rgb(36, 79, 209)'},
    copper:{label:'Тёплая редакция',canvas:'rgb(252, 248, 242)',primary:'rgb(174, 56, 45)'},
  };
  async function pageAt(w, reducedMotion, hasTouch=false) {
    const page=await browser.newPage({viewport:{width:w,height:820},reducedMotion,hasTouch});
    page.setDefaultTimeout(7500);
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',route=>{
      if(new URL(route.request().url()).origin===origin)return route.continue();
      external.push(route.request().url());return route.abort('blockedbyclient');
    });
    await page.addInitScript(()=>{
      // This fixture contains no functional canvas. Count even detached canvas
      // creation, WebGL contexts, and idle RAF scheduling, rather than only
      // checking after a renderer might have been started and torn down.
      const probe=window.backgroundProbe={canvas:0,webgl:0,raf:0,legacyLoop:0};
      const create=Document.prototype.createElement,createNS=Document.prototype.createElementNS;
      Document.prototype.createElement=function(...args){
        if(String(args[0]).toLowerCase()==='canvas')probe.canvas++;
        return create.apply(this,args);
      };
      Document.prototype.createElementNS=function(...args){
        if(String(args[1]).toLowerCase()==='canvas')probe.canvas++;
        return createNS.apply(this,args);
      };
      const getContext=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(...args){
        if(String(args[0]).includes('webgl'))probe.webgl++;
        return getContext.apply(this,args);
      };
      if(typeof OffscreenCanvas!=='undefined'){
        const offscreenContext=OffscreenCanvas.prototype.getContext;
        OffscreenCanvas.prototype.getContext=function(...args){
          if(String(args[0]).includes('webgl'))probe.webgl++;
          return offscreenContext.apply(this,args);
        };
      }
      const raf=window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame=function(callback){
        probe.raf++;
        if(callback.name==='loop')probe.legacyLoop++;
        return raf(callback);
      };
      // A preference from before the color-only redesign still deserializes.
      const legacy='tas.teacher.appearance.v1:00000000-0000-4000-8000-000000000001';
      if(!localStorage.getItem(legacy))localStorage.setItem(legacy,JSON.stringify({themeId:'mirror',fontPairId:'auto',finish:'marble',motion:'system'}));
    });
    await page.goto(origin);
    await page.waitForSelector('[data-tas-appearance][data-appearance-bound=true]');
    return page;
  }
  async function noBackground(page,label) {
    assert.equal(await page.locator('canvas,.tas-liquid-anchor,[data-tas-liquid]').count(),0,label+' canvas/anchor');
    const frame=page.locator('[data-tas-appearance]');
    assert.equal(await frame.getAttribute('data-background-active'),'false',label+' background active');
    assert.equal(await frame.getAttribute('data-motion-effective'),'off',label+' background motion');
    const {canvas,webgl,legacyLoop}=await page.evaluate(()=>window.backgroundProbe);
    assert.deepEqual({canvas,webgl,legacyLoop},{canvas:0,webgl:0,legacyLoop:0},label+' canvas/WebGL/background-RAF');
  }
  const p=await pageAt(1440,'no-preference');
  const root=p.locator('[data-tas-appearance]'), control=p.getByRole('button',{name:'Оформление',exact:true});
  await noBackground(p,'initial');
  assert.equal(await root.getAttribute('data-theme-id'),'mirror','explicit existing Ink & Pop saved preference preserved');
  await p.getByRole('button',{name:'Пересоздать оболочку',exact:true}).click();
  await noBackground(p,'remount');
  assert.equal(await p.evaluate(()=>window.verifyAppearanceStore()),true);
  const draft=p.getByRole('textbox',{name:'Черновик'});await draft.fill('неизменный черновик');
  await p.evaluate(()=>{window.originalSurface=document.querySelector('[data-tas-surface]');window.originalFrame=document.querySelector('[data-tas-appearance]');});
  await control.press('Enter');
  const dialog=p.getByRole('dialog',{name:'Оформление',exact:true});
  await dialog.waitFor();
  const themes=dialog.getByRole('combobox',{name:'Цветовая тема'});
  const fonts=dialog.getByRole('combobox',{name:'Шрифты'});
  const motion=dialog.getByRole('combobox',{name:'Анимация интерфейса'});
  assert.equal(await dialog.getByRole('combobox',{name:'Фон',exact:true}).count(),0);
  assert.equal(await dialog.getByRole('combobox',{name:'Отделка',exact:true}).count(),0);
  assert.deepEqual((await selectOptions(themes)).sort(),themeIds.slice().sort());
  assert.equal((await selectOptions(fonts)).length,13);
  for(const id of themeIds){
    await chooseSelect(themes,id);
    assert.equal(await root.getAttribute('data-theme-id'),id);
    const colors=await root.evaluate(e=>{
      const probe=document.createElement('span');e.append(probe);
      const values={};
      for(const token of ['canvas','surface','rail','ink','primary']){
        probe.style.color='var(--tas-'+token+')';
        values[token]=getComputedStyle(probe).color;
      }
      probe.remove();return values;
    });
    const rgb=colors.canvas.match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1).map(Number);
    assert.ok(rgb&&Math.min(...rgb)>=235&&Math.max(...rgb)-Math.min(...rgb)<=24,id+' neutral light canvas: '+colors.canvas);
    assert.notEqual(colors.ink,colors.canvas,id+' visible foreground');
    assert.notEqual(colors.canvas,colors.surface,id+' canvas must not merge with paper cards');
    assert.notEqual(colors.canvas,colors.rail,id+' canvas must not merge with menu');
    if(selectedPalettes[id]){
      const {label,canvas,primary}=selectedPalettes[id];
      assert.equal(colors.canvas,canvas,id+' design canvas');
      assert.equal(colors.primary,primary,id+' design CTA');
      assert.equal(await themes.innerText(),label,id+' selectable label');
    }
    await noBackground(p,id);
  }
  await chooseSelect(fonts,'fine');await chooseSelect(themes,'jade');
  assert.equal(await root.getAttribute('data-font-pair-id'),'fine');
  assert.equal(await root.getAttribute('data-finish'),'marble','stored legacy finish remains intact');
  assert.equal(await root.getAttribute('data-type-heading'),'cormorant');
  assert.equal(await root.getAttribute('data-type-body'),'plex');
  assert(await p.evaluate(async()=>{
    const fonts=await document.fonts.load('700 18px '+JSON.stringify('TAS Cormorant Garamond'),'Результаты');
    return fonts.length===1&&fonts[0].status==='loaded';
  }));
  await chooseSelect(motion,'paused');
  await p.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Оформление');
  assert.equal(await draft.inputValue(),'неизменный черновик');
  assert(await p.evaluate(()=>window.originalSurface===document.querySelector('[data-tas-surface]')&&window.originalFrame===document.querySelector('[data-tas-appearance]')));
  assert.equal(await root.getAttribute('data-ui-motion-effective'),'off');
  await p.reload();
  await p.waitForSelector('[data-theme-id="jade"][data-font-pair-id="fine"][data-finish="marble"]');
  assert.equal(await root.getAttribute('data-ui-motion-effective'),'off','paused interface preference persisted');
  await p.getByRole('button',{name:'Второй аккаунт'}).click();
  assert.equal(await root.getAttribute('data-theme-id'),'copper','new account uses Warm Editorial without migrating existing account');
  assert.equal(await root.getAttribute('data-type-heading'),'lora','auto heading of the default is Lora');
  assert(await p.evaluate(async()=>{
    const fonts=await document.fonts.load('700 18px '+JSON.stringify('TAS Lora'),'День учителя');
    return fonts.length===1&&fonts[0].status==='loaded';
  }), 'the local editorial font loads for Cyrillic headings');
  await p.getByRole('button',{name:'Первый аккаунт'}).click();
  assert.equal(await root.getAttribute('data-theme-id'),'jade');
  await control.click();await chooseSelect(motion,'on');
  await dialog.getByRole('button',{name:'Готово'}).click();
  assert.equal(await root.getAttribute('data-ui-motion-effective'),'on');
  for(let i=0;i<2;i++){
    await p.getByRole('button',{name:'Доска / кабинет'}).click();
    await noBackground(p,'route switch '+i);
    assert.equal(await root.getAttribute('data-ui-motion-effective'),'on');
  }
  for(const hidden of [true,false]){
    await p.evaluate(value=>{
      Object.defineProperty(document,'hidden',{value,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
      if(!value)delete document.hidden;
    },hidden);
    await noBackground(p,'visibility '+hidden);
  }
  for(const event of ['beforeprint','afterprint']){
    await p.evaluate(type=>window.dispatchEvent(new Event(type)),event);
    await noBackground(p,event);
  }
  // Old lesson view events never install a decorative layer in the native top layer.
  await p.evaluate(()=>{
    const dialog=document.createElement('dialog');dialog.className='tas-react-lesson-dialog';
    const shell=document.createElement('div');shell.className='tas-react-lesson-shell';
    const area=document.createElement('div');area.className='tas-react-lesson-area';area.dataset.workspaceView='board';shell.append(area);dialog.append(shell);document.body.append(dialog);dialog.showModal();
    document.dispatchEvent(new Event('tas:lesson-backdrop-change'));
  });
  const lesson=p.locator('dialog.tas-react-lesson-dialog[open]');await lesson.waitFor();
  for(const view of ['room','materials','tasks','board','room','tasks','materials','board']){
    await p.evaluate(view=>{document.querySelector('.tas-react-lesson-area').dataset.workspaceView=view;document.dispatchEvent(new Event('tas:lesson-backdrop-change'));},view);
    await noBackground(p,'native lesson '+view);
  }
  await p.evaluate(()=>{const dialog=document.querySelector('.tas-react-lesson-dialog');dialog.close();dialog.remove();document.dispatchEvent(new Event('tas:lesson-backdrop-change'));});
  await p.getByRole('button',{name:'Выйти'}).click();
  assert(await control.isDisabled());
  assert.equal(await root.getAttribute('data-theme-id'),'copper');
  await noBackground(p,'signed out');

  const m=await pageAt(320,'reduce',true),mroot=m.locator('[data-tas-appearance]');
  await m.getByRole('button',{name:'Оформление',exact:true}).click();
  const md=m.getByRole('dialog',{name:'Оформление'});
  await chooseSelect(md.getByRole('combobox',{name:'Анимация интерфейса'}),'on');
  assert.equal(await mroot.getAttribute('data-ui-motion-effective'),'off');
  assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
  await md.getByRole('button',{name:'Готово'}).click();
  await noBackground(m,'320px reduced/touch');

  const touch=await pageAt(390,'no-preference',true);
  await touch.getByRole('button',{name:'Оформление',exact:true}).tap();
  const td=touch.getByRole('dialog',{name:'Оформление'});
  await chooseSelect(td.getByRole('combobox',{name:'Цветовая тема'}),'sand');
  assert.equal(await touch.locator('[data-tas-appearance]').getAttribute('data-theme-id'),'sand');
  await td.getByRole('button',{name:'Готово'}).tap();
  await touch.locator('h1').tap();
  await touch.mouse.move(160,150);
  // One-shot measurement or menu animation is allowed. No rAF may continue
  // on the idle cabinet after pointers, theme changes and the dialog have settled.
  await touch.waitForTimeout(300);
  const raf=await touch.evaluate(()=>window.backgroundProbe.raf);
  await touch.waitForTimeout(180);
  assert.equal(await touch.evaluate(()=>window.backgroundProbe.raf),raf,'background RAF active at idle');
  await noBackground(touch,'390px touch and pointer');
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('PASS React color-only appearance: 12 light designs, exact 3 approved palettes, 12 font pairs, legacy prefs and account scope, draft/stale-storage/focus, native lesson, reduced motion; zero decorative canvas, WebGL and idle RAF.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server ? server.close(resolve) : resolve());
  await rm(temp,{recursive:true,force:true});
}
