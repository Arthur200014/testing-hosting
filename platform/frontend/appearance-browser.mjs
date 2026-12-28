import {chooseSelect,selectValue,selectOptions} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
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
  const syntheticGl=process.env.TAS_TEST_SYNTHETIC_GL==='1';
  async function pageAt(w, reducedMotion, fallback=false, hasTouch=false, background='liquid') {
    const page=await browser.newPage({viewport:{width:w,height:820},reducedMotion,hasTouch});
    page.setDefaultTimeout(7500);
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',req=>{if(!req.url().startsWith(origin))external.push(req.url());});
    await page.addInitScript(({fallback,syntheticGl,background})=>{
      const key='tas.teacher.appearance.v1:00000000-0000-4000-8000-000000000001';
      if(background==='liquid'&&!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({background:'liquid'}));
      const original=HTMLCanvasElement.prototype.getContext;
      const draw=WebGLRenderingContext.prototype.drawArrays;
      const rAF=window.requestAnimationFrame.bind(window), cancel=window.cancelAnimationFrame.bind(window);
      const watched=new Set();
      window.coreTest={frames:0,maxPending:0,contexts:0,waveFrames:0,drawTimes:[]};
      WebGLRenderingContext.prototype.drawArrays=function(...args){
        if(this.canvas.hasAttribute('data-tas-liquid')){window.coreTest.frames++;window.coreTest.drawTimes.push(performance.now());}
        return draw.apply(this,args);
      };
      HTMLCanvasElement.prototype.getContext=function(...args){
        if(args[0]==='webgl'&&this.hasAttribute('data-tas-liquid')){
          window.coreTest.contexts++;
          if(fallback)return null;
          if(syntheticGl){
            // Explicit opt-in renderer test double: no raster output and no claim of GPU success.
            let wave=false;
            const stub={};
            for(const name of ['VERTEX_SHADER','FRAGMENT_SHADER','COMPILE_STATUS','LINK_STATUS','ARRAY_BUFFER','STATIC_DRAW','FLOAT','TEXTURE0','TEXTURE_2D','TEXTURE_MIN_FILTER','TEXTURE_MAG_FILTER','LINEAR','TEXTURE_WRAP_S','TEXTURE_WRAP_T','CLAMP_TO_EDGE','RGBA','UNSIGNED_BYTE','TRIANGLES'])stub[name]=Object.keys(stub).length+1;
            for(const name of ['createShader','createProgram','createBuffer','createTexture'])stub[name]=()=>({});
            for(const name of ['deleteBuffer','deleteTexture','deleteProgram','deleteShader','shaderSource','compileShader','attachShader','linkProgram','useProgram','bindBuffer','bufferData','enableVertexAttribArray','vertexAttribPointer','uniform1f','activeTexture','bindTexture','texParameteri','texImage2D','uniform1i','viewport','uniform2f','uniform3f','uniform4f'])stub[name]=()=>{};
            stub.getShaderParameter=stub.getProgramParameter=()=>true;
            stub.getAttribLocation=()=>0;stub.getUniformLocation=(_program,name)=>name;
            stub.uniform4fv=(key,data)=>{if(key==='waves[0]')wave=Array.from(data).some((v,i)=>i%4===3&&v>0);};
            stub.drawArrays=()=>{window.coreTest.frames++;window.coreTest.drawTimes.push(performance.now());if(wave)window.coreTest.waveFrames++;};
            return stub;
          }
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
    },{fallback,syntheticGl,background});
    await page.goto(origin);
    if(background==='liquid')await page.waitForSelector('[data-tas-liquid][data-engine="'+(fallback?'fallback':'webgl')+'"]');
    else await page.waitForSelector('[data-tas-topography]');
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
  const motion=dialog.getByRole('combobox',{name:'Движение'});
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
  assert.equal(await root.getAttribute('data-ui-motion-effective'),'off');
  const n=await p.evaluate(()=>window.coreTest.frames);
  await p.evaluate(()=>new Promise(r=>setTimeout(r,110)));
  assert((await p.evaluate(()=>window.coreTest.frames))-n<=1,'paused canvas rendered repeatedly');
  await p.reload();
  await p.waitForSelector('[data-theme-id="jade"][data-font-pair-id="fine"][data-finish="marble"]');
  const originalScope=await root.getAttribute('data-tas-data-scope');
  await p.getByRole('button',{name:'Второй аккаунт'}).click();
  assert.equal(await root.getAttribute('data-theme-id'),'mirror');
  const otherScope=await root.getAttribute('data-tas-data-scope');
  assert.match(otherScope,/^\d+$/);assert.notEqual(otherScope,originalScope);
  await p.getByRole('button',{name:'Первый аккаунт'}).click();
  assert.equal(await root.getAttribute('data-theme-id'),'jade');
  assert.notEqual(await root.getAttribute('data-tas-data-scope'),otherScope);
  await control.click();await chooseSelect(motion, 'on');
  await dialog.getByRole('button',{name:'Готово'}).click();
  await p.waitForSelector('[data-tas-liquid][data-running="true"]');
  await p.getByRole('button',{name:'Доска / кабинет'}).click();
  await p.waitForSelector('[data-tas-liquid][data-running=false]',{state:'attached'});
  assert.equal(await root.getAttribute('data-background-active'),'false');
  assert.equal(await root.getAttribute('data-ui-motion-effective'),'on');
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
  // One persistent canvas follows an existing native modal; changing tabs cannot restart it.
  await p.evaluate(()=>{
    window.beforeLessonCanvas=document.querySelector('[data-tas-liquid]');
    const dialog=document.createElement('dialog');dialog.className='tas-react-lesson-dialog';
    const shell=document.createElement('div');shell.className='tas-react-lesson-shell';
    const area=document.createElement('div');area.className='tas-react-lesson-area';area.dataset.workspaceView='board';shell.append(area);dialog.append(shell);document.body.append(dialog);dialog.showModal();
    document.dispatchEvent(new Event('tas:lesson-backdrop-change'));
  });
  await p.waitForSelector('dialog [data-tas-liquid][data-running=false]');
  await p.waitForTimeout(100);
  const staticFrames=await p.evaluate(()=>window.coreTest.frames);
  for(const view of ['room','materials','tasks','board','room','tasks','materials','board']){
    await p.evaluate(view=>{document.querySelector('.tas-react-lesson-area').dataset.workspaceView=view;document.dispatchEvent(new Event('tas:lesson-backdrop-change'));},view);
    assert.equal(await canvas.getAttribute('data-running'),'false');
    assert(await p.evaluate(()=>window.beforeLessonCanvas===document.querySelector('dialog [data-tas-liquid]')));
  }
  await p.waitForTimeout(120);
  assert.equal(await p.evaluate(()=>window.coreTest.frames),staticFrames,'tab switch caused a redundant decorative frame');
  await p.evaluate(()=>{const dialog=document.querySelector('.tas-react-lesson-dialog');dialog.close();dialog.remove();document.dispatchEvent(new Event('tas:lesson-backdrop-change'));});
  await p.waitForSelector('[data-tas-liquid][data-running=true]');
  assert(await p.evaluate(()=>window.beforeLessonCanvas===document.querySelector('[data-tas-liquid]')));
  await p.getByRole('button',{name:'Выйти'}).click();
  assert(await control.isDisabled());
  assert.equal(await root.getAttribute('data-theme-id'),'mirror');
  assert.equal(await canvas.count(),0);
  assert.equal(await p.locator('[data-tas-topography]').count(),0);

  const m=await pageAt(320,'reduce');
  const mroot=m.locator('[data-tas-appearance]');
  await m.getByRole('button',{name:'Оформление',exact:true}).click();
  const md=m.getByRole('dialog',{name:'Оформление'});
  await chooseSelect(md.getByRole('combobox',{name:'Движение'}), 'on');
  assert.equal(await mroot.getAttribute('data-motion-effective'),'off');
  assert.equal(await mroot.getAttribute('data-ui-motion-effective'),'off');
  assert.equal(await m.locator('[data-tas-liquid]').getAttribute('data-running'),'false');
  assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
  await md.getByRole('button',{name:'Готово'}).click();
  const o=await pageAt(390,'no-preference',true);
  assert.equal(await o.locator('[data-tas-liquid]').getAttribute('data-running'),'false');
  assert(await o.locator('[data-tas-liquid]').evaluate(c=>getComputedStyle(c).backgroundImage.startsWith('linear-gradient')));
  await o.getByRole('button',{name:'Оформление',exact:true}).click();
  await chooseSelect(o.getByRole('combobox',{name:'Цветовая тема'}), 'sand');
  assert.equal(await o.locator('[data-tas-appearance]').getAttribute('data-theme-id'),'sand');
  if(syntheticGl){
    // Touch-enabled wide viewport models a tablet/convertible; cadence, not raster FPS.
    const touch=await pageAt(1024,'no-preference',false,true);
    assert.equal(await touch.evaluate(()=>matchMedia('(pointer: coarse)').matches),true);
    await touch.waitForTimeout(150);
    const before=await touch.evaluate(()=>window.coreTest.drawTimes.length);
    await touch.waitForTimeout(650);
    const after=await touch.evaluate(()=>window.coreTest.drawTimes.length);
    assert(after-before>=8&&after-before<=23,'coarse pointer draw count exceeded 30 fps budget');
    const event=async(type,x=100,y=120,primary=true,id=1)=>touch.evaluate(({type,x,y,primary,id})=>document.body.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:id,isPrimary:primary,button:0,clientX:x,clientY:y})),{type,x,y,primary,id});
    const waves=()=>touch.evaluate(()=>window.coreTest.waveFrames);
    const noWave=await waves();
    await event('pointerdown');await touch.waitForTimeout(180);assert.equal(await waves(),noWave,'touch down alone emits a wave');
    await event('pointermove',140,120);await event('pointerup',100,120);
    await event('pointerdown');await event('pointercancel');await event('pointerup');
    await event('pointerdown');await touch.evaluate(()=>document.dispatchEvent(new Event('scroll')));await event('pointerup');
    await event('pointerdown');await event('pointerdown',100,120,false,2);await event('pointerup');await event('pointerup',100,120,false,2);
    await touch.waitForTimeout(160);assert.equal(await waves(),noWave,'scroll/travel/cancel/multiple touches emit a wave');
    await event('pointerdown');await event('pointerup',103,122);
    await touch.waitForFunction(n=>window.coreTest.waveFrames>n,noWave);
    console.log('PASS synthetic (not GPU) scheduler: touch confirmed-tap-only, coarse cadence, single static lesson canvas.');
  }
  // New/unconfigured accounts never allocate a WebGL context. Actual SVG
  // isolines are theme-aware; motion is a bounded transform and is reversible.
  const shots=process.env.TAS_APPEARANCE_SCREENSHOTS;
  if(shots)await mkdir(shots,{recursive:true});
  for(const [width,height] of [[320,600],[390,844],[768,820],[1440,900]]){
    const t=await pageAt(width,'no-preference',false,width<768,'topography');
    await t.setViewportSize({width,height});
    const frame=t.locator('[data-tas-appearance]'),topo=t.locator('[data-tas-topography]');
    const dialog=t.getByRole('dialog',{name:'Оформление'}),control=t.getByRole('button',{name:'Оформление'});
    assert.equal(await frame.getAttribute('data-background'),'topography');
    assert.equal(await topo.getAttribute('data-running'),'true');
    assert.equal(await t.locator('[data-tas-liquid]').count(),0);
    assert.equal(await t.evaluate(()=>window.coreTest.contexts),0);
    assert.equal(await topo.locator('path').count(),18);
    assert(await topo.locator('path').evaluateAll(nodes=>nodes.every(n=>n.getAttribute('d')?.length>30)));
    assert.equal(await topo.locator('[data-index-contour=true]').count(),3);
    const tone=await topo.locator('path').first().evaluate(n=>getComputedStyle(n).stroke);
    assert.equal(await topo.locator('svg').evaluate(n=>getComputedStyle(n).animationName),'tas-topography-drift');
    if(width===1440){
      await t.mouse.move(900,600);
      await t.waitForFunction(()=>parseFloat(document.querySelector('[data-tas-topography]').style.getPropertyValue('--topo-x'))>0);
      await frame.evaluate(n=>n.dispatchEvent(new PointerEvent('pointerleave')));
      await t.waitForFunction(()=>parseFloat(document.querySelector('[data-tas-topography]').style.getPropertyValue('--topo-x'))===0);
    }
    if(shots)await t.screenshot({path:join(shots,`topography-${width}-mirror.png`)});
    await control.click();
    const themes=dialog.getByRole('combobox',{name:'Цветовая тема'});
    if(width===1440){
      for(const id of ['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']){
        await chooseSelect(themes,id);
        assert.equal(await frame.getAttribute('data-theme-id'),id);
        assert(await topo.locator('path').first().evaluate(n=>getComputedStyle(n).stroke!=='none'));
      }
    }
    await chooseSelect(themes,'pearl');
    assert.notEqual(await topo.locator('path').first().evaluate(n=>getComputedStyle(n).stroke),tone);
    if(shots){await t.locator('.tas-select-popup').waitFor({state:'detached'});await t.screenshot({path:join(shots,`topography-${width}-settings.png`)});}
    const background=dialog.getByRole('combobox',{name:'Фон',exact:true});
    assert.deepEqual(await selectOptions(background),['topography','liquid','plain']);
    await chooseSelect(background,'plain');assert.equal(await topo.count(),0);assert.equal(await t.locator('[data-tas-liquid]').count(),0);
    await chooseSelect(background,'topography');
    await chooseSelect(dialog.getByRole('combobox',{name:'Движение',exact:true}),'paused');
    assert.equal(await topo.getAttribute('data-running'),'false');
    await chooseSelect(dialog.getByRole('combobox',{name:'Движение',exact:true}),'on');
    assert.equal(await frame.getAttribute('data-background'),'topography');
    assert.equal(await topo.getAttribute('data-running'),'true');
    await dialog.getByRole('button',{name:'Готово'}).click();
    if(shots)await t.screenshot({path:join(shots,`topography-${width}-pearl.png`)});
    await t.emulateMedia({reducedMotion:'reduce'});await t.waitForSelector('[data-tas-topography][data-running=false]');
    assert.equal(await topo.locator('svg').evaluate(n=>getComputedStyle(n).animationName),'none');
    await t.emulateMedia({reducedMotion:'no-preference'});await t.waitForSelector('[data-tas-topography][data-running=true]');
    await t.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));});
    await t.waitForSelector('[data-tas-topography][data-running=false]');
    await t.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
    await t.waitForSelector('[data-tas-topography][data-running=true]');
    await t.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));await topo.waitFor({state:'hidden'});
    await t.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await topo.waitFor({state:'visible'});
    // The active lesson does not start a decorative layer or animation.
    await t.evaluate(()=>{const d=document.createElement('dialog');d.className='tas-react-lesson-dialog';document.body.append(d);d.showModal();document.dispatchEvent(new Event('tas:lesson-backdrop-change'));});
    await topo.waitFor({state:'hidden'});
    await t.evaluate(()=>{const d=document.querySelector('.tas-react-lesson-dialog');d.close();d.remove();document.dispatchEvent(new Event('tas:lesson-backdrop-change'));});
    await topo.waitFor({state:'visible'});
    await t.getByRole('button',{name:'Доска / кабинет'}).click();await topo.waitFor({state:'hidden'});
    await t.getByRole('button',{name:'Доска / кабинет'}).click();await topo.waitFor({state:'visible'});
    await t.reload();await t.waitForSelector('[data-tas-topography][data-running=true]');
    assert.equal(await frame.getAttribute('data-theme-id'),'pearl');
    assert.equal(await t.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
    assert.equal(await t.evaluate(()=>window.coreTest.contexts),0);
    await t.close();
  }
  console.log('PASS topography 320/390/768/1440: 18 SVG isolines, 12 palettes, real type controls, local persistence, no WebGL, pause/reduced/hidden/lesson, plain and back.');
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log(syntheticGl?'PASS synthetic (not GPU) React appearance: 12 palettes, 12 font pairs; one persistent canvas / max one RAF; scope, stale/failed storage, draft, focus, reduced motion, paused/hidden/board/print and static fallback.':'PASS React appearance: 12 palettes, 12 font pairs; one persistent canvas / max one RAF; scope, stale/failed storage, draft, focus, reduced motion, paused/hidden/board/print and static fallback.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server ? server.close(resolve) : resolve());
  await rm(temp,{recursive:true,force:true});
}
