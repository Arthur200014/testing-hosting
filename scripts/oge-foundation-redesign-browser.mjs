// Real file:// packages in a fresh browser context. Never touch the live provider.
import {strict as assert} from 'node:assert';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const dir=resolve(process.env.OGE_FOUNDATION_DIR||'OGA');
const capture=process.env.OGE_QA_OUT;const basic=process.env.OGE_QA_BASELINE==='1',skipArcade=process.env.OGE_QA_UI_ONLY==='1';
const nlist=process.argv.length>2?process.argv.slice(2).map(Number):Array.from({length:14},(_,i)=>i+1);
const screens=[[1440,900],[320,568],[390,844],[844,390]];
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
if(capture)await mkdir(capture,{recursive:true});
const browser=await engine.launch();
const problems=[];
const shoot=async(p,id)=>{if(capture)await p.screenshot({path:join(capture,id+'.png'),animations:'disabled'})};
const location=node=>{
  const r=node.getBoundingClientRect();
  const v=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return {x:r.x,y:r.y,w:r.width,h:r.height,font:parseFloat(getComputedStyle(node).fontSize),
    onScreen:r.top>=-1&&r.left>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.width>0&&r.height>0,
    clickable:!!v&&(v===node||node.contains(v))};
};
const matches=async (p,selector,options={})=>{
 const el=p.locator(selector).first();await el.waitFor();
 const g=await el.evaluate(location);
 if(options.minHeight!==undefined)assert.ok(g.h+0.5>=options.minHeight,selector+' too short: '+JSON.stringify(g));
 assert.ok(g.onScreen&&g.clickable,selector+' cannot be used: '+JSON.stringify(g));
 return el;
};
const option=(index,container='#ogeStatement')=>container+' .of-options-grid [data-of-choice="'+index+'"]';
async function work(p,n){
 const source=p.locator('#ogeSource');
 if(n===8){
  await p.locator('#ogeIndex').selectOption('OGE-8.3');
  await source.filter({hasText:/· 8\.3$/}).waitFor();
 }else if(n===13){
  await p.locator('#ogeIndex').selectOption('OGE-13.1');
  await source.filter({hasText:/· 13\.1$/}).waitFor();
 }
 const statement=p.locator('#ogeStatement');
 await statement.waitFor();
 if(n===8){
  assert.equal(await statement.locator('math mfrac').count(),2,'actual fractions in 8.3');
  assert.equal(await statement.locator('math msup').count(),2,'exponents in both denominators');
  assert.deepEqual(await statement.locator('math msup').allTextContents(),['2-11','27']);
 }
 if(n===13&&!basic){
  assert.equal(await p.locator('#ogeStatement [data-of-choice]').count(),4,'13.1 should have four native choices');
  assert.match((await p.locator(option(2)).textContent()).replace(/\s/g,''),/[−-]2;\+?∞/);
 }
 if(n===8||n===13){
  assert.equal(await statement.locator('img').count(),0,'owner sample is text and MathML, not a crop');
  assert.doesNotMatch(await statement.innerText(),/\\(?:cdot|frac|infty)|\$/);
 }
 const snapshots=[];
 const actual=[8,13].includes(n)?screens:[screens[0],screens[1]];
 for(const [width,height] of actual){
  await p.setViewportSize({width,height});await frame(p);
  const local=await statement.evaluate(node=>{const mr=[...node.querySelectorAll('math')],r=node.getBoundingClientRect();
   return {font:Math.round(10*parseFloat(getComputedStyle(node).fontSize))/10,
    math:Math.max(0,...mr.map(e=>Math.round(parseFloat(getComputedStyle(e).fontSize)*10)/10)),
    mathBounds:mr.every(e=>{const b=e.getBoundingClientRect();return b.x>=-1&&b.right<=innerWidth+1}),
    x:Math.round(r.x),h:Math.round(r.height),scrollH:node.scrollHeight-node.clientHeight,
    doc:[document.documentElement.scrollWidth-innerWidth,document.documentElement.scrollHeight-innerHeight]};});
  snapshots.push([width,local.font,local.math,local.scrollH]);
  if(n===8||n===13||capture)await shoot(p,'sheet-'+n+'-'+width);
  assert.ok(local.doc.every(x=>x<=2),'page must not scroll globally');
  if(!basic&&(n===8||n===13)&&width>=1400){
   assert.ok(local.math>=28,'expected a demonstrably larger formula at 1440, got '+JSON.stringify(local));
   assert.ok(local.mathBounds,'formula clipped on desktop');
  }
  for(const id of ['#ogeInput','#ogeCheck','#ogeIndex','#ogePersonalTest','#ogeFormulas'])await matches(p,id);
  if(!skipArcade&&!basic)await matches(p,'#ogeArcade');
  if(n===13&&!basic&&width>=1400){
   for(let j=1;j<=4;j++)await matches(p,option(j),{minHeight:44});
  }
 }
 await p.setViewportSize({width:1440,height:900});await frame(p);
 if(!basic&&n===13){
  await p.locator(option(1)).click();
  assert.equal(await p.locator('#ogeInput').inputValue(),'1');
  assert.equal(await p.locator(option(1)).getAttribute('aria-pressed'),'true');
  await p.locator('#ogeCheck').click();await p.locator('#ogeResult[data-result=bad]').waitFor();
  assert.equal(await p.locator('#ogeProgressBar').evaluate(el=>el.value),0);
  await p.locator(option(2)).focus();await p.keyboard.press('Enter');
  assert.equal(await p.locator('#ogeInput').inputValue(),'2');
  assert.equal(await p.locator(option(2)).getAttribute('aria-pressed'),'true');
  assert.equal(await p.locator(option(1)).getAttribute('aria-pressed'),'false');
  await p.locator('#ogeCheck').click();await p.locator('#ogeResult[data-result=good]').waitFor();
  assert.equal(await p.locator('#ogeProgressBar').evaluate(el=>el.value),1);
  await p.locator('#ogeNext').click();await p.locator('#ogePrev').click();
  assert.equal(await p.locator('#ogeInput').inputValue(),'2');
  assert.equal(await p.locator(option(2)).getAttribute('aria-pressed'),'true');
 }else if(n===8){
  await p.locator('#ogeInput').fill('16');await p.locator('#ogeCheck').click();
  await p.locator('#ogeResult[data-result=good]').waitFor();
  assert.equal(await p.locator('#ogeProgressBar').evaluate(el=>el.value),1);
 }
 return snapshots;
}
async function arcade(p,n){
 const launcher=p.locator('#ogeArcade');
 await launcher.click();
 const root=p.locator('dialog[data-kind=arcade][open] [data-arcade]');
 await root.waitFor();
 assert.equal(await root.getAttribute('data-exam'),String(n));
 assert.equal(await root.getAttribute('data-mode'),'play');
 const name=(await root.innerText()).replace(/\s+/g,' ').slice(0,115);
 for(const [width,height] of [screens[0],screens[1],screens[3]]){
  await p.setViewportSize({width,height});await frame(p);
  await shoot(p,'arcade-'+n+'-'+width);
  const scroll=await root.evaluate(e=>[document.documentElement.scrollWidth-innerWidth,e.scrollWidth-e.clientWidth]);
  assert.ok(scroll[0]<=2&&scroll[1]<=2,'game overflows: '+scroll.join(','));
 }
 await p.setViewportSize({width:1440,height:900});
 const tile=root.locator('button[data-aa=piece]:visible:not([disabled]),button[data-aa=slot]:visible:not([disabled])').first();
 if(await tile.count()){
  const pre=await root.evaluate(e=>e.innerHTML);
  await tile.click();await frame(p);
  assert.ok((await root.evaluate(e=>e.innerHTML))!==pre, 'first arcade action has no feedback');
 }
 await p.keyboard.press('Escape');
 await root.waitFor({state:'hidden'});
 return name;
}
try{
 for(const n of nlist){
  const ctx=await browser.newContext({offline:engine===chromium,viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const errors=[],network=[];
  await ctx.route(/^https?:/,r=>{network.push(r.request().url().split('?')[0]);return r.abort()});
  await ctx.routeWebSocket('**/*',ws=>{network.push('ws');return ws.close()});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
  p.setDefaultTimeout(7500);
  try{
   await p.goto(pathToFileURL(resolve(dir,String(n),'gaid.html')).href);
   await p.locator('dialog.oge-activity[data-kind=theory][open] [data-theory=skip]').click();
   const sizes=await work(p,n);
   const name=basic||skipArcade?'':await arcade(p,n);
   assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
   console.log(engine.name(),'ОГЭ',n,'PASS',JSON.stringify(sizes),name);
  }catch(e){
   await shoot(p,'fail-'+n);
   const problem=[n,e.message.slice(0,500),errors,network];
   console.error('FAIL',JSON.stringify(problem));problems.push(problem);
  }finally{await ctx.close();}
 }
 assert.deepEqual(problems,[]);
}finally{await browser.close();}
