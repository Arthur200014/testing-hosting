import {strict as assert} from 'node:assert';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const dir=resolve(process.env.OGE_FOUNDATION_DIR||'OGA');
const capture=process.env.OGE_QA_OUT;const basic=process.env.OGE_QA_UI_ONLY==='1';
const artifactRoot=resolve(process.env.OGE_BANK_ROOT||join(dir,'../EGA/config/oge-bank-v1/bank'));
const nlist=process.argv.length>2?process.argv.slice(2).map(Number):Array.from({length:14},(_,i)=>i+1);
const screens=[[1440,900],[320,568],[390,844],[526,320],[844,390]];
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
if(capture)await mkdir(capture,{recursive:true});
const browser=await engine.launch();
const problems=[];
const shoot=async(p,id)=>{if(capture)await p.screenshot({path:join(capture,id+'.png'),animations:'disabled'})};
const normalize=x=>String(x).replace(/\s/g,'');
const rootSelector='dialog[data-kind=mission][open] [data-arcade]';
const assertBounds=async(l,label)=>{
 const s=await l.evaluate(node=>{
  const r=node.getBoundingClientRect();
  const v=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return {x:r.x,y:r.y,w:r.width,h:r.height,on:r.top>=-1&&r.left>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.width>0&&r.height>0,
    hit:!!v&&(v===node||node.contains(v))};
 });
 assert.ok(s.on&&s.hit,label+' '+JSON.stringify(s));return s;
};
async function assertVisibleRecord(root,t,c){
 const article=root.locator('[data-bank-id]');
 await article.waitFor();
 assert.equal(await article.getAttribute('data-bank-id'),t.id);
 assert.equal(normalize(await article.locator('.oge-fuel-source').innerText()),normalize('Банк MathStart · '+t.sourceId));
 assert.equal(await article.locator('.ogr-question-text img').count(),0);
 assert.ok(normalize(await article.locator('.ogr-question-text').innerText()).length>2,t.id+' empty');
 if(t.statement.includes('$'))assert.ok(await article.locator('math').count(),t.id+' no native math');
 if(t.svg)assert.ok(await article.locator('.ogr-question-diagram svg').count());
 if(c){
  const area=article.locator('.of-materials');
  assert.equal(await area.count(),1,t.id+' missing common materials');
  const toggle=area.locator('summary');
  if(await toggle.count()&&!(await toggle.evaluate(e=>e.closest('details').open)))await toggle.click();
  const title=area.locator('h3');
  assert.equal(await title.innerText(),c.title,t.id+' wrong context');
  if(c.svg){
   const svg=area.locator('svg').first();await svg.waitFor();
   assert.ok(await svg.locator('path,line,rect,circle,polyline,polygon,text').count()>1);
  }
  if(c.table?.length)assert.ok(await area.locator('table tr td').count()>0);
  assert.equal(await area.locator('img,image,picture').count(),0);
 }
 return article;
}
async function setAnswer(root,t,value){
 const input=root.locator('input[data-aa=answer]');
 if(t.choices&&(/^[1-9]$/.test(value)||t.choiceValues?.includes(value))){
  const target=root.locator('button[data-of-choice="'+value+'"]');
  if(await target.count()===1){await target.click();assert.equal(await target.getAttribute('aria-pressed'),'true');}
  else await input.fill(value);
 }else if(t.matchLabels&&value.length===t.matchLabels.length){
  const selects=root.locator('select[data-of-match]:visible');
  for(const [j,key] of [...value].entries()){
   if(await selects.count())await selects.nth(j).selectOption(key);
   else await root.locator('button[data-of-choice="'+key+'"][data-of-row="'+j+'"]').click();
  }
 }else await input.fill(value);
 assert.equal(await input.inputValue(),value,t.id+' input');
}
async function mission(p,n,pattern='first'){
 const cfg=await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent));
 const raw=new Map(JSON.parse(await readFile(join(artifactRoot,'task'+String(n).padStart(2,'0')+'.json'),'utf8')).map(t=>[t.id,t]));
 const select=p.locator('#ogeIndex');
 if(n===8)await select.selectOption('OGE-8.3');
 if(n===2&&pattern==='variant')await p.locator('#ogeVariant').click();
 if(n===2&&pattern==='short')await select.selectOption('OGE-2.6');
 if(n===13&&pattern==='ungraded'){
  await select.selectOption('OGE-13.2');
  await p.locator('#ogeVariant').click();
  await p.locator('#ogeVariant').click();
 }
 const worksheetSource=(await p.locator('#ogeSource').innerText()).trim();
 const selected=cfg.tasks.find(t=>worksheetSource.endsWith('· '+t.sourceId));
 assert.ok(selected,'controlled selection');
 if(n===2)assert.equal(selected.id,{'first':'OGE-2.1','variant':'OGE-2.1.1',short:'OGE-2.6'}[pattern]);
 if(pattern==='ungraded')assert.ok(selected.ungraded&&selected.id==='OGE-13.2.2','pick the ungraded worksheet');
 const available=cfg.tasks.filter(t=>!t.ungraded&&t.prototypeId===selected.prototypeId);
 const first=selected.ungraded?available[0]:selected;
 assert.ok(first&&!first.ungraded);
 const mainInput=p.locator('#ogeInput');
 await mainInput.fill('123');
 const progressBefore=await p.locator('#ogeProgressBar').evaluate(e=>e.value);
 const sourceBefore=await p.locator('#ogeSource').innerText();
 await p.locator('#ogeArcade').click();
 const root=p.locator(rootSelector);
 await root.waitFor();
 assert.equal(await root.getAttribute('data-exam'),String(n));
 assert.equal(await root.getAttribute('data-mode'),'play');
 const length=Number(await root.getAttribute('data-length'));
 assert.equal(length,Math.min(n===2?4:3,available.length),'mission length');
 if(pattern==='ungraded')assert.match(await root.innerText(),/без (?:оценки|автопроверки)|аналог|не оценива/i,'explain changing from ungraded');
 if(pattern==='short')assert.equal(length,2);
 const name=(await root.locator('h2').first().innerText()).trim();
 const marker=root.locator('[data-aa-token],.aa-token,.aa-piece,.aa-marker,.aa-vehicle').first();
 const position=async()=>{
  if(!await marker.count())return null;
  await frame(p);
  return marker.evaluate(e=>{const r=e.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),e.getAttribute('data-position'),e.getAttribute('style')];});
 };
 const visibleProgress=async()=>{
  const journey=root.locator('.aa-journey');
  await journey.waitFor();
  const progress=journey.locator('progress,[role=progressbar],.aa-progress,.aa-track,.aa-stage-label');
  assert.ok(await progress.count(),'no semantic or visible mission progress');
  await assertBounds(progress.first(),'mission progress');
 };
 const a=act=>root.locator('[data-aa="'+act+'"]');
 const seen=[];
 for(let i=0;i<length;i++){
  const article=root.locator('[data-bank-id]');
  await article.waitFor();
  const id=await article.getAttribute('data-bank-id');
  if(!i)assert.equal(id,first.id,'must start on selected worksheet');
  const t=cfg.tasks.find(t=>t.id===id),source=raw.get(id);
  assert.ok(t&&!t.ungraded&&source&&!seen.includes(id),id+' wrong bank or duplicate');
  assert.equal(t.prototypeId,first.prototypeId,id+' switched the task prototype');
  assert.deepEqual(t.answers,source.acceptedAnswers,id+' answer not from the bank');
  assert.equal(t.sourceId,source.sourceId,id+' was renamed');
  assert.equal(String(t.contextId??''),String(source.contextId??''),id+' changed context links');
  seen.push(id);
  assert.equal(await root.getAttribute('data-step'),String(i),id+' progress moved early');
  await assertVisibleRecord(root,t,cfg.contexts[t.contextId]);
  if(!i){
   const s=[screens[0],screens[1],screens[2],screens[3],screens[4]];
   for(const [width,height] of n===2?s:s.slice(0,2)){
    await p.setViewportSize({width,height});await frame(p);
    await visibleProgress();
    await assertBounds(a('close'),'mission close');
    await assertBounds(a('submit'),'mission submit at '+width);
    await assertBounds(a('answer'),'mission input at '+width);
    const scroll=await root.evaluate(e=>[document.documentElement.scrollWidth-innerWidth,e.scrollWidth-e.clientWidth]);
    assert.ok(scroll[0]<=2&&scroll[1]<=2,'mission overflow '+scroll.join(','));
    if(n===2||n===13||n===8)await shoot(p,'mission-'+n+'-'+pattern+'-'+width);
   }
   await p.setViewportSize({width:320,height:568});await frame(p);
   const p0=await position();
   const bad='99999999';
   assert.ok(!t.answers.includes(bad));
   await a('answer').fill(bad);await a('submit').click();
   await root.locator('[data-tone=bad]').waitFor();
   assert.equal(await article.getAttribute('data-bank-id'),id);
   assert.equal(await root.getAttribute('data-step'),'0');
   assert.deepEqual(await position(),p0,'wrong answer moved the scene marker');
   if(n===2&&pattern==='first')await shoot(p,'mission-'+n+'-wrong');
   await setAnswer(root,t,t.answers[0]);
   await a('submit').click();
   await p.locator(rootSelector+'[data-step="1"]').waitFor();
   if(n===2&&pattern==='first')assert.ok(p0,'visible train marker');
   if(n===2&&p0){
    await p.waitForFunction(({sel,pos})=>{
     const node=document.querySelector(sel);
     if(!node)return false;const b=node.getBoundingClientRect();
     return Math.round(b.x)!==pos[0]||Math.round(b.y)!==pos[1]||node.getAttribute('data-position')!==pos[2]||node.getAttribute('style')!==pos[3];
    },{sel:rootSelector+' :is([data-aa-token],.aa-token,.aa-piece,.aa-marker,.aa-vehicle)',pos:p0});
   }
   if(n===2&&pattern==='first')await shoot(p,'mission-'+n+'-correct');
  }else{
   await setAnswer(root,t,t.answers[0]);
   await a('submit').click();
   await p.locator(rootSelector+'[data-step="'+(i+1)+'"]').waitFor();
  }
 }
 assert.equal(await root.getAttribute('data-mode'),'finish');
 assert.equal(await root.getAttribute('data-step'),String(length));
 if(n===2||n===13)await shoot(p,'mission-'+n+'-'+pattern+'-finish');
 if(n===2&&pattern==='first'){
  await a('retry').click();
  await p.locator(rootSelector+'[data-step="0"][data-mode=play]').waitFor();
  assert.equal(await root.locator('[data-bank-id]').getAttribute('data-bank-id'),first.id);
 }
 await a('close').first().click();await root.waitFor({state:'hidden'});
 assert.equal(await p.locator('#ogeSource').innerText(),sourceBefore);
 assert.equal(await mainInput.inputValue(),'123');
 assert.equal(await p.locator('#ogeProgressBar').evaluate(e=>e.value),progressBefore,'ungraded mission modified worksheet progress');
 assert.equal(await p.locator('dialog[data-kind=arcade][open]').count(),0);
 return {name,first:first.id,length,seen};
}
try{
 for(const n of nlist){
  const ctx=await browser.newContext({offline:engine===chromium,viewport:{width:1440,height:900},reducedMotion:n===2?'no-preference':'reduce',serviceWorkers:'block'});
  const errors=[],network=[];
  await ctx.route(/^https?:/,r=>{network.push(r.request().url().split('?')[0]);return r.abort()});
  await ctx.routeWebSocket('**/*',ws=>{network.push('ws');return ws.close()});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
  p.setDefaultTimeout(7500);
  try{
   const target=resolve(dir,String(n),'gaid.html');
   await p.goto(pathToFileURL(target).href);
   await p.locator('dialog.oge-activity[data-kind=theory][open] [data-theory=skip]').click();
   const results=basic?[]:[await mission(p,n)];
   if(n===2&&!basic)results.push(await mission(p,n,'variant'),await mission(p,n,'short'));
   if(n===13&&!basic)results.push(await mission(p,n,'ungraded'));
   assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
   console.log(engine.name(),'ОГЭ',n,'PASS',createHash('sha256').update(await readFile(target)).digest('hex'),JSON.stringify(results));
  }catch(e){
   await shoot(p,'fail-'+n);
   const problem=[n,e.message.slice(0,500),errors,network];
   console.error('FAIL',JSON.stringify(problem));problems.push(problem);
  }finally{await ctx.close();}
 }
 assert.deepEqual(problems,[]);
}finally{await browser.close();}
