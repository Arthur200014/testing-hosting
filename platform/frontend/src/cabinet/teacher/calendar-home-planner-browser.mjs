import {scheduleDateValue} from '../../../schedule-field-browser-helpers.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from '../../../react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),errors=[],dialogs=[];
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
const title='Синтетическое занятие для проверки формы';
try{
 for(const width of [1440,768,390,320]){
  const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:844},hasTouch:width<900,reducedMotion:'reduce'});
  const writes=[];
  let releaseRoster=()=>{},releaseError=()=>{};
  const rosterGate=new Promise(resolve=>{releaseRoster=resolve;});
  const errorGate=new Promise(resolve=>{releaseError=resolve;});
  let rosterCalls=0;
  await context.route('**/*',async r=>{
   const url=new URL(r.request().url()),method=r.request().method();
   if(url.origin!==fixture.origin)return r.abort();
   if(url.pathname==='/api/v1/teacher/classes'&&method==='GET'){
    rosterCalls++;
    if(rosterCalls===1){await rosterGate;return r.fulfill({status:503,contentType:'application/json',body:'{}'});}
    if(rosterCalls===2)await errorGate;
   }
   if(url.pathname==='/api/v1/teacher/lessons'&&method==='POST'){
    writes.push(r.request().postDataJSON());
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:'00000900-0000-4000-8000-000000000900'})});
   }
   return r.continue();
  });
  await context.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
  const home=page.locator('[data-tas-react-teacher-home]'),open=home.locator('[data-home-action="add-lesson"]');
  const plan=page.getByRole('dialog',{name:'Добавить занятие'});
  const route=()=>page.evaluate(()=>({url:location.href,index:history.state,length:history.length}));
  const backOnHome=async before=>{
   await plan.waitFor({state:'hidden'});assert.deepEqual(await route(),before,'history and address remain unchanged');
   assert.equal(await open.evaluate(el=>document.activeElement===el),true,'focus returns to the Home opener');
   assert.equal(await home.count(),1);
  };
  await page.goto(fixture.url+'teacher.html?tas-view=home');
  const retry=page.getByRole('button',{name:'Повторить',exact:true});
  await Promise.race([retry.waitFor(),open.waitFor()]);
  if(await retry.isVisible())await retry.click();
  await open.waitFor();
  await home.getByRole('button',{name:'Следующий день',exact:true}).click();
  const before=await route();
  // Open instantly even when the roster has not loaded; cancel during the GET.
  await open.focus();await page.keyboard.press('Enter');
  await plan.getByText('Загружаем классы и учеников…').waitFor();
  await page.keyboard.press('Escape');
  await backOnHome(before);assert.equal(writes.length,0);
  // Reopen while the same read is in flight, then exercise the visible retry.
  await open.click();await plan.getByText('Загружаем классы и учеников…').waitFor();
  releaseRoster();await plan.getByRole('alert').getByText('Не удалось загрузить список классов и учеников.').waitFor();
  await plan.getByRole('button',{name:'Повторить',exact:true}).click();
  await plan.getByText('Загружаем классы и учеников…').waitFor();releaseError();
  await plan.getByRole('switch',{name:'Повторять еженедельно'}).waitFor();assert.equal(await plan.getByRole('switch',{name:'Повторять еженедельно'}).isChecked(),true);await plan.getByRole('button',{name:'Разовое занятие',exact:true}).click();await plan.getByLabel('Название',{exact:true}).waitFor();
  assert.equal(await scheduleDateValue(plan,'Дата'),fixture.tomorrow,'home day selection must not reset');
  await plan.getByLabel('Название',{exact:true}).fill(title);
  await page.keyboard.press('Escape');
  await backOnHome(before);assert.equal(writes.length,0);
  if(width===1440){
   // Synthetic receipt only: no production changes and no claim of persistence.
   await open.click();await plan.getByRole('button',{name:'Разовое занятие',exact:true}).click();await plan.getByLabel('Название',{exact:true}).fill(title);
   await plan.getByRole('checkbox',{name:/Fixture Pupil/}).check();
   await plan.getByRole('button',{name:'Запланировать',exact:true}).click();
   await page.getByText('Занятие запланировано.',{exact:true}).waitFor();
   await backOnHome(before);assert.equal(writes.length,1);
   assert.equal(writes[0].title,title);assert.equal(writes[0].participants.length,1);assert.ok(writes[0].requestId);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await context.close();
 }
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
 assert.deepEqual(fixture.failures,[]);
 console.log('PASS: canonical Home planner at 320/390/768/1440, cancel while loading, read retry, dirty cancel without a browser prompt, active day + URL/history + opener focus preserved, no cancel writes, one synthetic confirmed save.');
}finally{await browser.close();await fixture.close();}
