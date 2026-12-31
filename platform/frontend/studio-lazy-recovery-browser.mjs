import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,clickCabinetNav} from './react-integration-fixture.mjs';

// Real built role entry + exact admitted lazy assets, only synthetic browser
// requests. Slow arrival must recover in place, not masquerade as a failed load.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),manifest=f.manifest,errors=[];
const assignmentId='00000061-0000-4000-8000-000000000061',title='Synthetic Studio recovery';
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
async function scenario(role,mode){
 const c=await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 const entry=manifest.roles[role].studio,css=manifest.roles[role].studioStylesheet,hold=mode==='slow-css'?css:entry;
 let release,touched,first=true;const pending=new Promise(resolve=>release=resolve),requested=new Promise(resolve=>touched=resolve);
 const assets=[],reads=[],writes=[];let navigations=0;
 await c.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  if(u.origin!==f.origin)return r.abort('blockedbyclient');
  if(/\/(?:teacher|student)-studio-/.test(u.pathname))assets.push(u.pathname.split('/').at(-1));
  if(first&&u.pathname.endsWith('/'+hold)){
   first=false;touched();await pending;
   if(mode==='retry')return r.fulfill({status:404,body:''});
  }
  if(path.startsWith(role+'/studio/')){
   if(q.method()!=='GET'){writes.push(path);return r.fulfill({status:400,json:{code:'unexpected_write'}});}
   reads.push(path);
   if(path==='teacher/studio/lessons')return r.fulfill({json:[]});
   if(path==='student/studio/assignments')return r.fulfill({json:{items:[],nextOffset:null}});
   if(path==='student/studio/sessions')return r.fulfill({json:[]});
   if(path==='student/studio/assignments/'+assignmentId)return r.fulfill({json:{id:assignmentId,title,version:1,document:{schemaVersion:1,title,pages:[{id:'p',blocks:[{id:'b',type:'theory',version:1,config:{text:'Содержание урока'}}]}]},attempt:null}});
   if(path==='student/studio/assignments/'+assignmentId+'/bank-assessment')return r.fulfill({status:404,json:{code:'bank_assessment_unavailable'}});
  }
  return r.continue();
 });
 const p=await c.newPage();p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(String(e)));p.on('request',request=>{if(request.isNavigationRequest()&&request.resourceType()==='document'&&request.frame()===p.mainFrame())navigations++;});
 const ready=p.locator(role==='teacher'?'[data-tas-studio]':'[data-tas-studio-student]'),slow=p.getByText('Открываем Studio дольше обычного.',{exact:true}),failed=p.getByText('Не удалось открыть Studio.',{exact:false});
 const retry=p.getByRole('button',{name:'Обновить страницу',exact:true});
 const shell=p.locator('[data-tas-react-shell][data-cabinet-role='+role+']');
 try{
  const direct=mode==='retry';await p.goto(f.url+role+'.html'+(direct?(role==='teacher'?'?tas-view=studio':'#studio-assignment='+assignmentId):''));const startupRetry=p.getByRole('button',{name:'Повторить',exact:true});await shell.or(startupRetry).first().waitFor();if(await startupRetry.isVisible())await startupRetry.click();await shell.waitFor();const initialNavigations=navigations;
  if(!direct)await clickCabinetNav(p,'studio');await p.getByText('Открываем Studio…',{exact:true}).waitFor();await requested;
  if(mode==='slow-css'||mode==='slow-js'){
   await slow.waitFor();assert(await retry.isVisible(),'long pending load has manual recovery');assert.equal(await failed.count(),0,'waiting is not a failure');assert.equal(await ready.count(),0);assert.equal(reads.length,0);assert.equal(navigations,initialNavigations);
   if(mode==='slow-css')assert(!assets.includes(entry),'failed/held CSS never mounts unstyled Studio');
   release();await ready.waitFor();assert.equal(await slow.count(),0);assert.equal(await failed.count(),0);assert.equal(navigations,initialNavigations,'late successful module recovered without reload');
  }else if(mode==='unmount'){
   await clickCabinetNav(p,role==='teacher'?'overview':'works');release();await p.waitForTimeout(1000);
   assert.equal(await ready.count(),0);assert.equal(reads.length,0,'unmounted load cannot issue Studio API reads');assert.equal(await failed.count(),0);
   await clickCabinetNav(p,'studio');await ready.waitFor();assert.equal(navigations,initialNavigations);
  }else{
   release();await failed.waitFor();assert(await retry.isVisible());assert.equal(await ready.count(),0);assert.equal(reads.length,0,'actual missing asset fails closed');assert.equal(navigations,initialNavigations);
   await retry.click();await ready.waitFor();if(role==='student')await p.locator('[data-tas-studio-assignment-id='+JSON.stringify(assignmentId)+']').waitFor();assert.equal(navigations,initialNavigations+1,'manual page reload obtains the exact role module again');assert.equal(await failed.count(),0);
  }
  assert.equal(await shell.count(),1);assert.equal(await p.locator('#tas-react-cabinet-root').count(),1);assert.deepEqual(writes,[]);
  const roleAssets=[entry,css].filter(Boolean);assert(assets.every(name=>roleAssets.includes(name)),'no foreign or unadmitted Studio asset');
 }finally{release();await c.close();}
}
try{
 await scenario('teacher','slow-css');await scenario('student','slow-js');await scenario('teacher','unmount');await scenario('student','unmount');await scenario('teacher','retry');await scenario('student','retry');
 assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('STUDIO_LAZY_RECOVERY_BROWSER_PASS: slow teacher CSS and pupil module, late in-place mount, both-role navigation cancellation, exact direct-link failure/reload; synthetic cabinet only.');
}finally{await browser.close();await f.close();}
