import {strict as assert} from 'node:assert';
import {copyFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const nums=process.argv.slice(2).map(Number);
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const root=resolve(process.env.OGE_FOUNDATION_DIR||'OGA');
const temp=await mkdtemp(join(tmpdir(),'oge-foundation-'));
const browser=await engine.launch();
try{
 for(const n of nums.length?nums:Array.from({length:14},(_,i)=>i+1)){
  const file=join(temp,'только №'+n+'.html');
  await copyFile(join(root,String(n),'gaid.html'),file);
  const scope=await browser.newContext({offline:engine===chromium,viewport:{width:1440,height:900},acceptDownloads:true});
  const http=[],errors=[];
  await scope.route(/^https?:/,r=>{http.push(r.request().url());return r.abort()});
  const p=await scope.newPage();
  p.on('pageerror',e=>errors.push(String(e)));
  p.setDefaultTimeout(10500);
  try{
   await p.goto(pathToFileURL(file).href);
   const theory=p.locator('dialog.oge-activity[data-kind="theory"][open]');
   await theory.locator('[data-theory=next]').click();
   await theory.locator('[data-theory=skip]').click();
   const cfg=await p.locator('#ogeData').evaluate(n=>JSON.parse(n.textContent));
   assert.equal(cfg.exam,n);
   const task=cfg.tasks.find(t=>!t.ungraded);
   assert.ok(task);
   let current=cfg.tasks[0];
   for(let j=0;current.id!==task.id&&j<15;j++){
    await p.locator('#ogeVariant').click();
    const src=await p.locator('#ogeSource').textContent();
    current=cfg.tasks.find(t=>src.trim().endsWith('· '+t.sourceId))??current;
   }
   assert.equal(current.id,task.id,'test must start on graded variant');
   await p.locator('#ogeInput').fill(task.answers[0]);
   await p.locator('#ogeCheck').click();
   await p.locator('#ogeResult[data-result=good]').waitFor();
   assert.equal(await p.locator('#ogeProgressBar').evaluate(n=>n.value),1);
   await p.locator('#ogeFormulas').click();
   await p.locator('dialog.oge-activity[data-kind="formulas"][open]').waitFor();
   await p.keyboard.press('Escape');
   await p.locator('#ogeReference').click();
   await p.locator('dialog.oge-reference[open] [data-reference=zoom-in]').click();
   await p.locator('dialog.oge-reference[open] [data-reference-zoom="125"]').waitFor();
   await p.keyboard.press('Escape');
   await p.locator('#ogeDrive').click();
   await p.locator('dialog.oge-activity[data-kind="race"][open]').waitFor();
   await p.keyboard.press('Escape');
   await p.locator('#ogeQuest').click();
   await p.locator('dialog.oge-activity[data-kind="quest"][open]').waitFor();
   await p.keyboard.press('Escape');
   for(const [width,height] of [[320,568],[526,320]]){
    await p.setViewportSize({width,height});
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const off=await p.evaluate(()=>['#ogeTheory','#ogeReference','#ogeInput','#ogeCheck','#ogeNext','#ogeDrive','#ogeFormulas'].filter(id=>{
     const node=document.querySelector(id),r=node?.getBoundingClientRect();
     return !r||r.width<=0||r.height<=0||r.right>innerWidth+2||r.bottom>innerHeight+2||r.left< -2||r.top< -2;
    }));
    assert.deepEqual(off,[],n+' '+width+'×'+height);
   }
   assert.deepEqual(http,[],'offline guide requested network');
   assert.deepEqual(errors,[]);
   console.log('Offline guide OK',n,cfg.tasks.length);
  }finally{await scope.close();}
 }
}finally{await browser.close();await rm(temp,{recursive:true,force:true});}
