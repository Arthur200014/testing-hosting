import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(import.meta.url),{chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const dir=dirname(fileURLToPath(import.meta.url));
const bundle=await build({stdin:{resolveDir:dir,loader:'tsx',contents:`
import React,{useEffect,useRef,useState} from 'react';import {createRoot} from 'react-dom/client';
import {RouteTabs,RouteTabPanel} from './src/cabinet/shared/RouteTabs';
import {LoadingState,useReadReveal} from './src/cabinet/shared/ReadState';
import {useMotionOwner,useSectionMotion} from './src/cabinet/shared/motion';
const tabs=[{id:'one',label:'Один'},{id:'two',label:'Два'}];
function Fixture(){
 const [active,setActive]=useState('one'),[read,setRead]=useState('ready'),[page,setPage]=useState(1),[motion,setMotion]=useState('on'),[stage,setStage]=useState(0),[nested,setNested]=useState('ready');
 const root=useRef(null),panel=useRef(null),list=useRef(null),result=useRef(null),nestedPanel=useRef(null),nestedResult=useRef(null);
 useMotionOwner(root);useSectionMotion(active,panel);useSectionMotion(page,list);useReadReveal(read,result);useSectionMotion(stage,nestedPanel);useReadReveal(nested,nestedResult);
 useEffect(()=>{if(read!=='loading')return;const id=setTimeout(()=>setRead('ready'),220);return()=>clearTimeout(id)},[read]);
 useEffect(()=>{if(nested!=='loading')return;const id=setTimeout(()=>setNested('ready'),100);return()=>clearTimeout(id)},[nested]);
 return <div data-tas-appearance data-ui-motion-effective={motion}>
  <main ref={root}><RouteTabs prefix="sample" tabs={tabs} active={active} select={setActive} label="Разделы"/>
  <div ref={panel} id="panel-owner">{tabs.map(t=><RouteTabPanel key={t.id} prefix="sample" tab={t.id} active={t.id===active}><section id={'safe-'+t.id}><h2>{t.label}</h2><button onClick={()=>setPage(p=>p===1?2:1)}>Следующая страница</button><ul ref={list} id="paginated"><li id={'paginated-row-'+page}>Результат {page}</li></ul></section><section id="engine"><canvas id="drawing"/></section></RouteTabPanel>)}</div>
  <button onClick={()=>setRead('loading')}>Загрузить</button><button onClick={()=>setMotion(motion==='on'?'off':'on')}>Движение</button>
  <div ref={result} style={{display:'contents'}} id="read-owner">{read==='loading'?<LoadingState>Загружаем данные…</LoadingState>:<section id="actual-result">Готово</section>}</div>
  <button onClick={()=>{setStage(n=>n+1);setNested('loading')}}>Вложенное чтение</button><section id="nested-panel" ref={nestedPanel}>{nested==='loading'?<LoadingState>Ожидание вложенной страницы…</LoadingState>:<section id="nested-result" ref={nestedResult}>Вложенная страница {stage}</section>}</section></main>
 </div>
}createRoot(document.getElementById('root')).render(<Fixture/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,localCss=bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
const css=await readFile(new URL('../tas-experience.css',import.meta.url),'utf8')+localCss;
const server=createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><style>[data-tas-appearance]{--tas-dialog:#20364c;--tas-font:Arial;--tas-ink:#f4f8fc;--tas-accent:#d1ebfa;--tas-muted:#bad0e0;--tas-line:#516477;color:var(--tas-ink);background:#152233;padding:12px}button{min-height:44px;background:#31465a;color:inherit;margin:2px;border:0;border-radius:8px}main{min-height:340px}</style><div id="root"></div><script src="/fixture.js"></script>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true});
 for(const width of [320,1440]){
  const page=await browser.newPage({viewport:{width,height:800},reducedMotion:'no-preference'});page.setDefaultTimeout(5000);
  await page.addInitScript(()=>{window.calls=[];window.overlaps=[];window.cancelled=0;const originals=Element.prototype.animate;const active=new Map();Element.prototype.animate=function(frames,options){
    const activeNodes=[...active].filter(([el,a])=>el.isConnected&&a.playState==='running');for(const [el] of activeNodes)if(el===this||el.contains(this)||this.contains(el))window.overlaps.push([this.id,el.id]);
    const a=originals.call(this,frames,options);window.calls.push({id:this.id,tag:this.tagName,indicator:this.hasAttribute('data-tas-selection-indicator'),frames,options});active.set(this,a);const clear=()=>{if(active.get(this)===a)active.delete(this)};a.finished.then(clear,clear);const cancel=a.cancel.bind(a);a.cancel=()=>{window.cancelled++;clear();cancel();};return a;
  };});
  await page.goto('http://127.0.0.1:'+server.address().port);await page.getByRole('tab',{name:'Один'}).waitFor();
  const log=()=>page.evaluate(()=>window.calls.splice(0));assert.equal((await log()).length,0);
  const selected=()=>page.locator('[aria-selected=true]');
  await page.getByRole('tab',{name:'Два'}).click();await page.getByRole('heading',{name:'Два'}).waitFor();let calls=await log();
  assert.ok(calls.some(c=>c.indicator),'tab focus marker did not move');assert.ok(calls.some(c=>c.id==='safe-two'),'content did not reveal');
  assert.ok(!calls.some(c=>c.tag==='MAIN'||c.id==='engine'||c.id==='drawing'),'protected layout animated');
  assert.equal(await selected().getAttribute('aria-controls'),'sample-panel-two');assert.equal(await selected().locator('[data-tas-selection-indicator]').count(),1);
  assert.deepEqual(await page.evaluate(()=>window.overlaps),[],'double opacity on ancestor/descendant');
  await page.getByRole('tab',{name:'Один'}).click();await page.getByRole('heading',{name:'Один'}).waitFor();await log();assert.ok(await page.evaluate(()=>window.cancelled>0),'rapid switch failed to cancel');
  await page.getByRole('tab',{name:'Один'}).press('ArrowRight');await page.getByRole('tab',{name:'Два'}).press('Enter');await page.getByRole('heading',{name:'Два'}).waitFor();assert.equal((await log()).length,0,'keyboard switch animated');
  await page.getByRole('button',{name:'Следующая страница'}).click();await page.getByText('Результат 2').waitFor();calls=await log();assert.ok(calls.some(c=>c.id==='paginated-row-2'&&c.frames?.[0]?.transform==='translateY(30px)'),'real page change did not animate list');
  const load=()=>page.getByRole('button',{name:'Загрузить'}).click();await load();const pending=page.getByRole('status');await pending.waitFor();assert.match(await pending.evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/linear-gradient/);assert.equal(await pending.evaluate(e=>getComputedStyle(e,'::before').animationIterationCount),'3');await page.getByText('Готово').waitFor();calls=await log();assert.ok(calls.some(c=>c.id==='actual-result'&&c.frames[0].opacity===.8&&c.frames[0].transform==='translateY(8px)'&&c.options.duration===220&&c.options.delay===0),'async result must be immediately visible, then gently settle');
  await load();await pending.waitFor();await page.keyboard.press('Tab');await page.getByText('Готово').waitFor();assert.equal((await log()).length,0,'keyboard during pending read did not suppress reveal');
  await page.getByRole('button',{name:'Вложенное чтение'}).click();await page.getByText('Ожидание вложенной страницы…').waitFor();await page.getByText('Вложенная страница 1').waitFor();calls=await log();assert.ok(!calls.some(c=>c.id==='nested-panel')&&calls.some(c=>c.id==='nested-result'&&c.frames[0].opacity===.8&&c.options.duration===220),'loader ancestor must remain stable and gentle result not be suppressed');assert.deepEqual(await page.evaluate(()=>window.overlaps),[],'read and route fades overlapped');
  await page.getByRole('tab',{name:'Один'}).click();await page.getByRole('heading',{name:'Один'}).waitFor();await log();const moving=page.locator('#safe-one');
  const target=await moving.getByRole('button',{name:'Следующая страница'}).boundingBox();assert(target);const beforeDown=await page.evaluate(()=>window.cancelled);
  await page.mouse.move(target.x+target.width/2,target.y+target.height/2);await page.mouse.down();assert.equal(await page.evaluate(()=>window.cancelled),beforeDown,'pointerdown snapped in-flight card under cursor');
  await page.mouse.move(1,1);await page.mouse.up();await page.waitForFunction(()=>document.getAnimations().filter(a=>a.effect?.target?.id==='safe-one').every(a=>a.playState!=='running'&&a.playState!=='paused'));await log();
  await page.emulateMedia({reducedMotion:'reduce'});await page.getByRole('tab',{name:'Один'}).click();assert.equal((await log()).length,0,'reduced-motion tab animation');
  await page.emulateMedia({reducedMotion:'no-preference'});await page.getByRole('button',{name:'Движение'}).click();await page.getByRole('tab',{name:'Два'}).click();assert.equal((await log()).length,0,'paused tab animation');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');assert.deepEqual(await page.evaluate(()=>window.overlaps),[]);console.log('PASS route/tab/pagination/read motion at',width,'px');await page.close();
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
