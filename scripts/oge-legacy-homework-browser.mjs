/** Legacy OGE homework acceptance through the original 23 entry points.
 * Network is hermetic: loopback storage, synthetic GAS fixture, external assets denied.
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,dirname,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(import.meta.url);
let chromium;
try{({chromium}=require('playwright'));}
catch(error){
  const fallback='/opt/codex/runtimes/codex-primary-runtime/dependencies/node';
  if(!existsSync(fallback+'/node_modules/playwright/package.json'))throw error;
  ({chromium}=createRequire(fallback+'/index.js')('playwright'));
}
const paths=[];
for(const n of [6,7,8,9,10,11,12,13,15,18])
  for(const name of (await readdir(resolve(root,'OGA',String(n)))).sort())
    if(/^dz.*\.html$/.test(name))paths.push({n,path:'/OGA/'+n+'/'+name});
assert.equal(paths.length,23,'Update the legacy form and alias inventory explicitly');
const requested=process.env.OGE_LEGACY_ONLY?.split(',').map(Number)??[];
assert.ok(requested.every(x=>paths.some(p=>p.n===x)),'Unknown OGE number filter');
const selected=requested.length?paths.filter(p=>requested.includes(p.n)):paths;
const types={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8',
 '.svg':'image/svg+xml','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png'};
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    if(!['GET','HEAD'].includes(req.method)||!/^(\/OGA\/|\/shared\/interactive\/v1\/|\/EGA\/config\/oge-bank-v1\/)/.test(pathname)){
      res.writeHead(404).end();return;
    }
    const filename=resolve(root,'.'+pathname);
    if(!filename.startsWith(root+sep)||!types[extname(filename)]){res.writeHead(404).end();return;}
    const body=await readFile(filename);
    res.writeHead(200,{'content-type':types[extname(filename)]}).end(req.method==='HEAD'?undefined:body);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const code='SYNTH-LEGACY-OGE', studentId='SYNTH-LEGACY-ID';
async function testForm(browser,{n,path}){
  const context=await browser.newContext({viewport:{width:320,height:680},reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[],writes=[],unexpected=[];
  page.on('pageerror',err=>errors.push(err.stack??err.message));
  const accepted=new Map();
  await context.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin===origin)return r.continue();
    if(url.protocol!=='https:'||url.hostname!=='script.google.com')return r.abort('blockedbyclient');
    const headers={'access-control-allow-origin':'*'};
    if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'}});
    const p=req.method()==='POST'?req.postDataJSON():Object.fromEntries(url.searchParams);
    let response;
    const k=p.assignmentId??p.homeworkId;
    switch(p.action){
      case 'validateStudent':
        response=String(p.code??p.studentCode)===code?{ok:true,success:true,valid:true,studentId,id:studentId,studentName:'Тестовый ученик',programId:'OGE_MATH'}:{ok:false};break;
      case 'checkHomeworkSubmission':{
        const saved=accepted.get(k);
        response={ok:true,submitted:!!saved,assignmentId:k,studentId,...saved};break;
      }
      case 'submitHomework':
        writes.push(p);accepted.set(k,{eventId:p.eventId,scorePercent:p.scorePercent});
        response={ok:true,success:true,saved:true,assignmentId:k,eventId:p.eventId,studentId,alreadySubmitted:false};break;
      default:
        unexpected.push(p.action||req.method());return r.abort('blockedbyclient');
    }
    const callback=url.searchParams.get('callback');
    if(callback){
      assert.match(callback,/^[\w$]+$/);
      return r.fulfill({headers,contentType:'text/javascript',body:callback+'('+JSON.stringify(response)+');'});
    }
    return r.fulfill({headers,json:response});
  });
  const button=(...ids)=>page.locator(ids.map(id=>'#'+id).join(',')).first();
  const fail=(value,description)=>assert.equal(value,true,path+' '+description);
  try{
    await page.goto(origin+path,{waitUntil:'domcontentloaded'});
    await button('studentCode').fill(code);
    await button('loginBtn','loginButton').click();
    await page.waitForFunction(()=>state.student&&(state.verifiedStudentId=== 'SYNTH-LEGACY-ID'||state.student.id==='SYNTH-LEGACY-ID'));
    await button('startBtn','startButton').click();
    const inputs=page.locator('#work .answer-input, #workScreen :is(.answer-input,.answer)');
    const first=inputs.first();
    await first.waitFor();
    const {size,key,id}=await page.evaluate(()=>{
      const all=state.questions??state.tasks;
      return {size:all.length,key:String(all[0].answer),id:HOMEWORK_META.assignmentId};
    });
    assert.equal(await inputs.count(),size);
    const submit=button('submitBtn','submitButton');
    fail(await submit.isDisabled(),'accepted a completely blank start');
    const forceSubmit=()=>page.evaluate(()=>{
      const form=document.querySelector('#homeworkForm');
      if(form)form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      else document.querySelector('#submitBtn').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    });
    await forceSubmit();
    assert.equal(writes.length,0);
    await first.fill('abc');
    fail(await submit.isDisabled(),'accepted invalid letters as the only answer');
    await forceSubmit();
    assert.equal(writes.length,0);
    if(![7,11,13].includes(n)){
      await first.fill('0');
      fail(await submit.isEnabled(),'treated valid numeric zero as blank');
    }else if(n===11){
      await first.fill('112');
      fail(await submit.isDisabled(),'accepted an incomplete mapping with repeated numbers');
    }
    await first.fill(key.replace('.',','));
    fail(await submit.isEnabled(),'remained locked with one valid answer');
    const before=await first.inputValue();

    const materials=button('legacyHomeworkReference');
    await materials.click();
    const modal=page.getByRole('dialog',{name:'Справочные материалы ОГЭ'});
    await modal.waitFor();
    const image=modal.locator('img');
    await image.waitFor();
    await page.waitForFunction(()=>document.querySelector('#legacyHomeworkReferenceDialog img')?.naturalWidth>0);
    assert.match(await image.getAttribute('src'),new RegExp((n>=15?'geometry':'algebra')+'\\.svg$'));
    await modal.getByRole('button',{name:'Приблизить'}).click();
    assert.match(await modal.locator('[data-reference=zoom-reset]').textContent(),/125%/);
    await page.keyboard.press('Escape');
    await modal.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.id==='legacyHomeworkReference');
    assert.equal(await first.inputValue(),before,'reading materials changed the answer');
    const metrics=await page.evaluate(()=>{
      const root=document.documentElement;
      const task=document.querySelector('#work .task,#workScreen .task');
      return {width:root.clientWidth,scroll:root.scrollWidth,taskWidth:task?.getBoundingClientRect()?.width,
        target:document.querySelector('#legacyHomeworkReference').getBoundingClientRect().height};
    });
    fail(metrics.taskWidth<=metrics.width,'task card overflowed viewport '+JSON.stringify(metrics));
    fail(metrics.target>=44,'materials button tap target below 44px');
    if(metrics.scroll>metrics.width+2)console.warn('LEGACY OVERFLOW '+path+' '+JSON.stringify(metrics));

    const posted=page.waitForRequest(req=>req.method()==='POST'&&req.postDataJSON()?.action==='submitHomework');
    await submit.click();
    await posted;
    const packet=writes.at(-1);
    // waitForRequest completes before the route ack when Chromium is busy.
    if(!packet)await page.waitForResponse(resp=>resp.request().method()==='POST');
    assert.equal(writes.length,1);
    assert.equal(writes[0].assignmentId,id);
    assert.equal(writes[0].studentId,studentId);
    assert.equal(writes[0].scorePercent,Math.round(100/size),'blank questions disappeared from denominator');
    await page.waitForFunction(()=>document.querySelector('#resultScreen.on,#resultScreen.active,#results.active,#results.visible,#results.show')||
      (document.querySelector('#resultScreen')&&getComputedStyle(document.querySelector('#resultScreen')).display!=='none'));
    assert.equal(writes.length,1);
    assert.deepEqual(errors,[]);
    assert.deepEqual(unexpected,[]);
    return 'PASS '+path+' · 1/'+size+', blank guard, materials and zoom, 320px';
  }finally{await context.close();}
}
let browser;
try{
  browser=await chromium.launch(process.env.OGE_CHROMIUM_PATH?{executablePath:process.env.OGE_CHROMIUM_PATH}:{});
  const failures=[];
  for(let i=0;i<selected.length;i+=4){
    await Promise.all(selected.slice(i,i+4).map(async cfg=>{
      try{console.log(await testForm(browser,cfg));}
      catch(e){failures.push([cfg.path,e]);console.error('FAIL '+cfg.path+' '+e.message);}
    }));
  }
  assert.equal(failures.length,0,failures.map(x=>x[0]).join(', '));
}finally{
  await browser?.close();
  await new Promise(ok=>server.close(ok));
}
