const { chromium } = require('playwright');
(async () => {
 const b=await chromium.launch({args:['--no-sandbox']});
 for(const [name,url] of [['direct','http://127.0.0.1:8765/EGA/config/probnic-assets/v1/forms/oge.html'],['shell','http://127.0.0.1:8765/EGA/config/probnic.html?program=oge']]){
  const page=await b.newPage(),errors=[],archiveRequests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('oge-legacy-bank'))archiveRequests.push(r.url())});await page.goto(url);
  if(name==='shell')await page.waitForFunction(()=>document.querySelector('#frame').contentWindow?.__OGE2027_MOCK_DIAGNOSTICS__);else await page.waitForFunction(()=>window.__OGE2027_MOCK_DIAGNOSTICS__);
  const body=name==='shell'?page.frameLocator('#frame').locator('body'):page.locator('body');
  const result=await body.evaluate(()=>{
   randomizeFromBank(); const v=window.__OGE2027_MOCK_DIAGNOSTICS__.getState().variant;
   let legacyError='';try{fillVariant({questionIds:['OGE-BANK-01-001',...Array(18).fill('')]})}catch(e){legacyError=e.message}
   const ids=[...v.questions,...v.secondPart].map(q=>q.prototypeId);
   return {catalog:window.__OGE2027_MOCK_DIAGNOSTICS__.bankStats.tasks,contexts:window.__OGE2027_MOCK_DIAGNOSTICS__.bankStats.contexts,allNew:ids.length===25&&ids.every(id=>!!BANK_BY_ID[id]&&!id.startsWith('OGE-BANK-')),consistent:v.questions.slice(0,5).every(q=>BANK_BY_ID[q.prototypeId].contextId===BANK_BY_ID[v.questions[0].prototypeId].contextId),legacyError,hasArchive:!!window.OGE_LEGACY_BANK}
  });
  console.log(name,JSON.stringify(result),JSON.stringify({errors,archiveRequests}));
  if(result.catalog!==3964||result.contexts!==73||!result.allNew||!result.consistent||!result.legacyError.includes('удалённого старого банка')||result.hasArchive||errors.length||archiveRequests.length)throw Error('OGE regression');
  await page.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
