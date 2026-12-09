const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 for(const [name,url] of [['direct','http://127.0.0.1:8765/EGA/config/probnic-assets/v1/forms/oge.html'],['shell','http://127.0.0.1:8765/EGA/config/probnic.html?program=oge']]){
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
  if(name==='shell')await page.waitForFunction(()=>document.querySelector('#frame').contentWindow?.__OGE2027_MOCK_DIAGNOSTICS__);else await page.waitForFunction(()=>window.__OGE2027_MOCK_DIAGNOSTICS__);
  const body=name==='shell'?page.frameLocator('#frame').locator('body'):page.locator('body');
  const result=await body.evaluate(()=>{
   const ids=['OGE-6.1','OGE-6.2','OGE-6.3','OGE-9.1','OGE-10.1'],arr=ids.flatMap(id=>OGE_BANK.filter(q=>q.prototypeId===id));
   const failures=arr.filter(q=>!practiceSolution(q,bankAnswerList(q))).map(q=>q.id);
   const broken=arr.some(q=>practiceSolution(q,['123456789']));
   const test=bankQuestion(BANK_BY_ID['OGE-10.1']);const base=window.__OGE2027_MOCK_DIAGNOSTICS__.builtin;
   const questions=base.questions.slice();questions[9]=test;
   startAttempt('TEST',{...base,questions});
   const before=document.querySelector('#reviewOverlay').classList.contains('hidden');
   finish();openReview();document.querySelector('[data-sol="10"]').click();
   return {count:arr.length,failures,broken,before,after:!document.querySelector('#reviewOverlay').classList.contains('hidden'),solution:document.querySelector('#solution-10').textContent,open:document.querySelector('#solution-10').classList.contains('open'),table:!!document.querySelector('#solution-10 table'),fallback:bankQuestion(BANK_BY_ID['OGE-10.2']).explain};
  });
  console.log(name,JSON.stringify(result),JSON.stringify(errors));
  if(result.count!==50||result.failures.length||result.broken||!result.before||!result.after||!result.open||!result.table||!result.solution.includes('Теория')||!result.solution.includes('27 / 30')||result.fallback||errors.length)throw Error('OGE solution check failed');
  await page.close();
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});