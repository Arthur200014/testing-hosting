import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const out=process.env.TAS_LOADING_SHOTS;if(out)await mkdir(out,{recursive:true});
const errors=[];
const profile={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
const catalog={tracks:[profile],topics:[{...profile,number:16,topic:'Финансовая грамотность',subtopic:null,count:10}],banks:[],difficulties:[],variantCollections:[],skillCategories:[]};
// Each route uses its actual request boundary and ready content, not fake loading DOM.
const cases=[
 {role:'teacher',route:'home',path:'/teacher/lessons',target:'.tas-home-agenda',ready:'.tas-home-timeline',variant:'list'},
 {role:'teacher',route:'overview',path:'/teacher/classes',target:'.tas-classes',ready:'.tas-classes-filter',variant:'cards'},
 {role:'teacher',route:'students',path:'/teacher/students',target:'[data-tas-react-students]',ready:'.ts-roster-search',variant:'cards'},
 {role:'teacher',route:'results',path:'/teacher/students',target:'.tas-results',ready:'.tas-results-roster,.tr-filters',variant:'list'},
 {role:'teacher',route:'library',path:'/teacher/materials',target:'.tlib-body',ready:'.tlib-catalog',variant:'cards'},
 {role:'teacher',route:'practice',path:'/practice/catalog',target:'[data-practice-role]',ready:'[role=tab]',variant:'list'},
 {role:'student',route:'files',path:'/api/v1/files',target:'.tas-student-view[aria-label="Файлы от преподавателя"]',ready:'[data-tas-read-state=empty]',variant:'list'},
 {role:'student',route:'practice',path:'/practice/catalog',target:'[data-practice-role]',ready:'[role=tab]',variant:'list'},
];
async function scenario(spec,width,delay,fail=false,reduce='no-preference'){
 const ctx=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:width<600?844:900},reducedMotion:reduce,serviceWorkers:'block'});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addCookies([{name:spec.role==='teacher'?'qa_teacher':'qa_student',value:spec.role==='teacher'?'north':'1',url:f.origin}]);
 let unblock,markHeld,requestSeen=false,onceFailed=false,requestCount=0;
 const gate=new Promise(r=>unblock=r),held=new Promise(r=>markHeld=r);if(!delay)unblock();
 await page.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==f.origin)return r.abort();
  if(r.request().method()==='GET'&&u.pathname.endsWith(spec.path)&&!u.searchParams.get('summary')){requestSeen=true;requestCount++;markHeld();await gate;if(fail&&!onceFailed){onceFailed=true;return r.fulfill({status:503,json:{title:'Synthetic read error'}});}}
  if(u.pathname.endsWith('/practice/catalog'))return r.fulfill({json:catalog});
  if(u.pathname.includes('/practice/'))return r.fulfill({json:{items:[],total:0,offset:0,limit:20}});
  return r.continue();});
 try{
  const shell=page.locator(`[data-tas-react-shell][data-cabinet-role=${spec.role}]`);
  await page.goto(f.url+spec.role+'.html');const retry=page.getByRole('button',{name:'Повторить',exact:true});
  if(spec.role==='teacher'){await Promise.race([shell.waitFor(),retry.first().waitFor().catch(()=>{})]);if(await retry.first().isVisible())await retry.first().click();}
  await shell.waitFor();await page.evaluate(()=>{window.readMain=document.querySelector('.tas-cab-main');window.readMenu=document.querySelector('.tas-cab-sidebar');});
  if(spec.route!==(spec.role==='teacher'?'home':'works')){
   // CSS may keep the closing menu visible for its transition while the
   // React shell already marks it inert. Navigate from its actual open state.
   const nav=page.locator(`[data-cabinet-nav=${spec.route}]`);
   if(width<=900){
    const menu=page.locator('.tas-cab-menu');
    await menu.waitFor();
    if(await menu.getAttribute('aria-expanded')!=='true')await menu.click();
    await page.locator('[data-tas-react-shell][data-menu-open=true]').waitFor();
   }
   await nav.waitFor();
   assert(await nav.evaluate(el=>!el.closest('[inert],[aria-hidden=true]')),'navigation must be interactive');
   await nav.click();
   if(width<=900){
    await page.locator('[data-tas-react-shell][data-menu-open=false]').waitFor();
    assert(await shell.locator('.tas-cab-main').evaluate(el=>!el.inert),'cabinet content must be interactive after closing menu');
   }
  }
  const target=page.locator(spec.target).first(),placeholder=target.locator(`.tas-read-placeholder[data-tas-read-variant=${spec.variant}]`).first(),ready=target.locator(spec.ready).first();
  if(delay){
   // React may paint its initial loading state before the test-process
   // HTTP interceptor has observed the request. Require both while held.
   await placeholder.waitFor();
   let requestTimer;
   try{await Promise.race([held,new Promise((_,reject)=>{requestTimer=setTimeout(()=>reject(new Error('Expected held GET was not intercepted: '+spec.path)),7500);})]);}
   finally{clearTimeout(requestTimer);}
   assert(requestSeen&&requestCount>0,'actual read is held');
   assert(await placeholder.isVisible(),'placeholder remains visible during the actual held read');
   const geo=await placeholder.evaluate(el=>{const shape=el.querySelector('.tas-read-shape'),rect=el.getBoundingClientRect(),r=shape.getBoundingClientRect(),s=getComputedStyle(shape),layer=getComputedStyle(el.querySelector('.tas-read-shapes'));return {w:rect.width,h:rect.height,row:r.height,shapes:el.querySelectorAll('.tas-read-shape').length,fill:s.backgroundColor,animation:layer.animationName,delay:layer.animationDelay,overflow:document.documentElement.scrollWidth>innerWidth+1};});
   assert(geo.w>140&&geo.h>=70&&geo.row>24&&geo.shapes>=1);assert(!geo.overflow);assert.notEqual(geo.fill,'rgba(0, 0, 0, 0)');assert.equal(geo.animation,reduce==='reduce'?'none':'tas-read-pulse');
   if(out&&delay===1500)await page.screenshot({path:join(out,`${spec.role}-${spec.route}-${width}-loading.png`)});
   // Sample actual frame visibility, not animation invocation. Keep tracking until
   // the ready content is painted, or the real error region has appeared.
   await page.evaluate(({target,ready,variant})=>{window.readFrames=[];window.readTracking=true;const opacity=n=>{let o=1;for(let p=n;p instanceof HTMLElement;p=p.parentElement){const s=getComputedStyle(p);if(s.visibility==='hidden'||s.display==='none')return 0;o*=Number(s.opacity);}return o;};const pick=(base,selector)=>{const n=base?.querySelector(selector);return n&&n.getBoundingClientRect().height>0?opacity(n):0;};function tick(){if(!window.readTracking)return;const base=document.querySelector(target),pending=pick(base,`.tas-read-placeholder[data-tas-read-variant=${variant}] .tas-read-shape`),done=pick(base,ready),error=pick(base,'[role=alert]');window.readFrames.push({pending,done,error});requestAnimationFrame(tick);}requestAnimationFrame(tick);},{target:spec.target,ready:spec.ready,variant:spec.variant});
   // Gate on actual browser frames as well as the chosen network-delay scenario.
   // A slow CI compositor may produce fewer rAF callbacks per elapsed ms.
   await page.waitForTimeout(delay);
   await page.waitForFunction(()=>window.readFrames.filter(x=>x.pending>0).length>=4);unblock();
   if(fail){const alert=target.getByRole('alert').first();await alert.waitFor();await page.waitForFunction(()=>window.readFrames.some(x=>x.error>0));await alert.getByRole('button',{name:'Повторить'}).click();}
  }
  await ready.waitFor();
  if(fail)assert(requestCount>=2,'retry must issue another actual read');
  if(delay)await page.waitForFunction(()=>window.readFrames.filter(x=>x.pending===0&&x.done>0).length>=2);
  const result=await page.evaluate(()=>{window.readTracking=false;return {same:window.readMain===document.querySelector('.tas-cab-main')&&window.readMenu===document.querySelector('.tas-cab-sidebar'),frames:window.readFrames||[],overflow:document.documentElement.scrollWidth>innerWidth+1};});
  assert(result.same,'shell was remounted');assert(!result.overflow);assert.equal(await placeholder.count(),0,'stale loading indicator after ready');
  if(delay){assert(result.frames.filter(x=>x.pending>0).length>=4,'held response must paint four pending frames');assert(result.frames.filter(x=>x.pending===0&&x.done>0).length>=2,'ready content must paint twice after placeholder');const min=Math.min(...result.frames.map(x=>Math.max(x.pending,x.done,x.error)));assert(min>=.48,`blank/dim frame ${spec.route}/${width}: ${min}`);console.log('PASS',spec.role,spec.route,width,delay+'ms',reduce,fail?'retry':'ready','samples',result.frames.length,'min opacity',min.toFixed(2));}
  else console.log('PASS',spec.role,spec.route,width,'immediate');
  if(out&&delay===1500)await page.screenshot({path:join(out,`${spec.role}-${spec.route}-${width}-ready.png`)});
 }finally{unblock();await ctx.close();}
}
try{
 const filter=process.env.TAS_LOADING_FILTER;
 for(const c of cases.filter(c=>!filter||c.role===filter)){await scenario(c,1440,1500);await scenario(c,390,150);}
 if(filter!=='student'){await scenario(cases[2],768,0);await scenario(cases[2],320,150,true,'reduce');}if(filter!=='teacher'){await scenario(cases[6],320,1500,false,'reduce');await scenario(cases[6],768,0);}
 assert.deepEqual(errors,[]);assert.deepEqual(f.requests.filter(r=>r.method!=='GET'&&!r.path.includes('sessions')),[]);console.log('PASS all skeleton routes, widths, no application writes or browser error');
}finally{await b.close();await f.close();}
