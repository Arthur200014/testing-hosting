import assert from 'node:assert/strict';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const video=process.env.TAS_ENTRY_RECORD_DIR;
if(video)await mkdir(video,{recursive:true});
const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--no-sandbox']});
const errors=[];
try{
 for(const width of (process.env.TAS_ENTRY_WIDTHS||'320,390,768,1000,1440').split(',').map(Number))
 for(const role of ['teacher','student']){
 const record=video&&width===1000;
 const c=await browser.newContext({viewport:{width,height:800},reducedMotion:width===320?'reduce':'no-preference',...(record?{recordVideo:{dir:video,size:{width,height:800}}}:{})});
 const page=await c.newPage();page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(String(e)));
 let releaseAsset,releaseSession;const asset=new Promise(r=>releaseAsset=r),session=new Promise(r=>releaseSession=r);
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  if(u.pathname.endsWith('/react/'+role+'-react.mjs'))await asset;
  if(u.pathname.endsWith('/'+role+'-sessions/current')&&r.request().method()==='GET'){await session;return r.fulfill({status:401,contentType:'application/json',body:'{}'});}
  return r.continue();
 });
 await page.goto(fixture.url+role+'.html',{waitUntil:'domcontentloaded'});
 const legacy=page.locator('#sessionStartup .tas-entry-boot-skeleton');await legacy.waitFor();
 assert.equal(await legacy.locator('span').count(),3);assert.equal(await page.locator('#sessionStartup .tas-load-orbit').count(),0);
 const proof=async loc=>loc.evaluate(el=>{const panel=el.closest('.tas-entry-boot-panel'),r=panel.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,bg:getComputedStyle(panel).backgroundColor,screen:getComputedStyle(el).animationName};});
 const old=await proof(legacy);if(record)await page.waitForTimeout(600);
 releaseAsset();const ready=page.locator('#tas-react-cabinet-root .tas-entry-boot-skeleton');await ready.waitFor();
 const now=await proof(ready);
 assert.ok(Math.abs(old.x-now.x)<2&&Math.abs(old.y-now.y)<2&&Math.abs(old.w-now.w)<2&&Math.abs(old.h-now.h)<2,JSON.stringify({role,width,old,now}));
 assert.equal(old.bg,now.bg);assert.equal(now.screen,'none');
 assert.equal(await page.locator('input:visible').count(),0);assert.equal(await page.locator('[data-appearance-bound=true]').count(),0);
 if(record)await page.waitForTimeout(650);
 releaseSession();await page.getByLabel(role==='teacher'?'Почта преподавателя':'Логин',{exact:true}).waitFor();
 assert.equal(await page.locator('.tas-entry-boot-skeleton').count(),0);
 assert.equal(await page.locator('input:visible').first().inputValue(),'');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 if(record)await page.waitForTimeout(850);
 const movie=page.video();await c.close();if(record)await movie.saveAs(video+'/'+role+'-cold-boot.webm');
 console.log('PASS',role,width,old,now);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS actual HTML→React cold restore, zero credentials/session writes');
}finally{await browser.close();await fixture.close();}
