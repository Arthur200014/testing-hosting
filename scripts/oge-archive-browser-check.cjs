const { chromium } = require('playwright');
(async () => {
 const b = await chromium.launch({args:['--no-sandbox']});
 for (const [name,url] of [['direct','http://127.0.0.1:8765/EGA/config/probnic-assets/v1/forms/oge.html'],['shell','http://127.0.0.1:8765/EGA/config/probnic.html?program=oge']]) {
  const page=await b.newPage(); const errors=[];page.on('pageerror', e=>errors.push(e.message));await page.goto(url);
  if(name==='shell') await page.waitForFunction(()=>document.querySelector('#frame').contentWindow?.__OGE2027_MOCK_DIAGNOSTICS__,{timeout:30000}); else await page.waitForFunction(()=>window.__OGE2027_MOCK_DIAGNOSTICS__,{timeout:30000});
  const body=name==='shell'?page.frameLocator('#frame').locator('body'):page.locator('body');
  const result=await body.evaluate(()=>{const old=window.OGE_LEGACY_BANK,id=old.tasks[0].id,got=fillVariant({questionIds:[id,...Array(18).fill('')],practiceGroup:old.groups[0].group});return {tasks:old.tasks.length,groups:old.groups.length,catalog:window.__OGE2027_MOCK_DIAGNOSTICS__.bankStats.tasks,id,restored:got.questions[0].prototypeId,context:!!currentPracticeContext(got),selectableOld:BANK_BY_TASK[1].some(q=>q.id===id)}});
  console.log(name,JSON.stringify(result),JSON.stringify(errors));
  if(result.tasks!==403||result.groups!==8||result.catalog!==3964||result.id!==result.restored||!result.context||result.selectableOld||errors.length)throw Error('OGE regression');
  await page.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
