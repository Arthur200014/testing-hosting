import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,dimensions} from '../../../../react-integration-fixture.mjs';
import {chooseSelect,selectValue} from '../../../../select-browser-helpers.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
const scores=[16,16,16,16,18,18,18,24,24,24,24,24];
const mocks=scores.map((value,i)=>({membershipId:dimensions.memberId,mockId:'results-fixture-'+i,
 mockDate:'2026-12-'+(10+Math.floor(i/4)),variantName:'Пробник '+(i+1),score:value,
 primaryScore:value,maxPrimaryScore:32,scorePercent:Math.round(value*100/32),gradeMark:null}));
const inputs=[['Прогресс','results-progress-heading'],['ДЗ','results-homework-heading'],['По номерам','results-numbers-heading'],['Тесты','results-tests-heading'],['Пробники','results-mock-heading']];

async function test(width,exam) {
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:width<850?844:900},reducedMotion:'reduce',serviceWorkers:'block'});
 let release;
 const locked=new Promise(resolve=>{release=resolve;});
 const filterMember=route=>new URL(route.request().url()).searchParams.get('membershipId')===dimensions.memberId;
 try {
  await context.route('**/*',route=>new URL(route.request().url()).origin===fixture.origin?route.continue():route.abort('blockedbyclient'));
  await context.route(url=>url.origin===fixture.origin&&url.pathname.endsWith('/api/v1/teacher/students'),async route=>{
   if(route.request().method()!=='GET')return route.fallback();
   const response=await route.fetch(), roster=await response.json();
   if(!Array.isArray(roster))return route.fulfill({response});
   return route.fulfill({response,json:roster.map(row=>row.membershipId!==dimensions.memberId?row:{...row,
    programCode:exam?'ege-profile':'english-general',programName:exam?'ЕГЭ · профильная математика':'Английский язык'})});
  });
  const reader=(path,rows)=>context.route(url=>url.origin===fixture.origin&&url.pathname.endsWith('/api/v1/teacher/'+path),async route=>{
   if(route.request().method()!=='GET')return route.fallback();
   if(filterMember(route))await locked;
   await route.fulfill({status:200,json:rows});
  });
  await reader('mocks/results',exam?mocks:[]);
  await reader('tests/attempts',[{membershipId:dimensions.memberId,testId:'fixture-zero',topic:exam?'Нулевой результат':'Тест по грамматике',
    taskNumber:exam?1:0,correct:0,total:4,percent:0,completedAt:'2026-12-10T10:00:00Z',durationSeconds:60,moscowMonthKey:'2026-12'}]);
  await context.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
  const page=await context.newPage();page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',error=>errors.push(String(error)));
  await page.goto(fixture.url+'teacher.html');
  const retry=page.getByRole('button',{name:'Повторить',exact:true}), frame=page.locator('.tas-cab-frame[data-cabinet-role="teacher"]');
  await retry.or(frame).first().waitFor();if(await retry.isVisible())await retry.click();await frame.waitFor();
  const menu=page.getByRole('button',{name:'Открыть меню',exact:true});
  if(await menu.isVisible())await menu.click();
  await page.locator('[data-cabinet-nav="results"]').click();
  await page.getByRole('heading',{name:'Результаты',exact:true}).waitFor();
  const pupil=page.locator('.tas-results-filters').getByLabel('Ученик',{exact:true});
  await chooseSelect(pupil,dimensions.memberId);
  const plot=kind=>page.locator('.tas-results-chart-'+kind+' .tas-results-chart-plot');
  const nav=page.getByRole('tablist',{name:'Разделы результатов'}),series=page.getByRole('tablist',{name:'Что сравнить'});
  const height=async kind=>await plot(kind).evaluate(el=>el.getBoundingClientRect().height);
  const surface=async kind=>await page.locator(kind==='mock'?'.tas-results-mock':'.tas-results-test-surface').evaluate(el=>el.getBoundingClientRect().height);
  let beforeMock,surfaceMock;
  if(exam){
   await plot('mock').getByRole('status').waitFor();
   beforeMock=await height('mock');surfaceMock=await surface('mock');
   await series.getByRole('tab',{name:'Тесты',exact:true}).click();
  }
  await plot('test').getByRole('status').waitFor();
  const before=await height('test'),surfaceBefore=await surface('test');
  release();
  await plot('test').getByRole('button').first().waitFor();
  assert.equal(await height('test'),before,'loading reserves real chart height in '+width);
  assert.equal(await surface('test'),surfaceBefore,'test surface stays stable in '+width);
  if(exam){
   await series.getByRole('tab',{name:'Пробники',exact:true}).click();
   await plot('mock').getByRole('button').first().waitFor();
   assert.equal(await height('mock'),beforeMock);
   assert.equal(await surface('mock'),surfaceMock);
  }
  const filtersToggle=page.getByRole('button',{name:'Фильтры результатов'});
  if(await filtersToggle.isVisible()){
   // Mobile filter disclosure is real and never resets student or period.
   await filtersToggle.click();
   assert.equal(await filtersToggle.getAttribute('aria-expanded'),'false');
   assert.equal(await pupil.isVisible(),false);
   await filtersToggle.click();
   assert.equal(await filtersToggle.getAttribute('aria-expanded'),'true');
   await pupil.waitFor();assert.equal(await selectValue(pupil),dimensions.memberId);
   await filtersToggle.click();
  }
  for(const [name,id] of (exam?inputs:inputs.filter(([label])=>['Прогресс','ДЗ','Тесты'].includes(label)))){
    const original=page.url();
    const isChart=name==='Тесты'||name==='Пробники';
    if(isChart)await nav.getByRole('tab',{name:'Прогресс',exact:true}).click();
    const tab=(isChart?series:nav).getByRole('tab',{name,exact:true});
    await tab.click();
    assert.equal(page.url(),original);
    assert.equal(await selectValue(pupil),dimensions.memberId);
    assert.equal(await tab.getAttribute('aria-selected'),'true');
    assert.equal(await tab.evaluate(el=>document.activeElement===el),true);
    await page.locator('#'+id).waitFor();
    await tab.press('Enter');
    assert.equal(await tab.getAttribute('aria-selected'),'true');
    assert.equal(page.url(),original);
    const panels=page.locator('[id^="results-workspace-panel-"]:not([hidden])');
    assert.equal(await panels.count(),1,'one analytical workspace at a time');
  }
  // Manual keyboard activation: navigation moves focus without changing panel.
  const progress=nav.getByRole('tab',{name:'Прогресс',exact:true}),hw=nav.getByRole('tab',{name:'ДЗ',exact:true});
  await progress.click();await progress.press('ArrowRight');
  assert.equal(await hw.evaluate(el=>document.activeElement===el),true);
  assert.equal(await progress.getAttribute('aria-selected'),'true');
  await hw.press('Enter');assert.equal(await hw.getAttribute('aria-selected'),'true');
  await page.locator('#results-homework-heading').waitFor();
  const statusButtons=page.getByRole('group',{name:'Статусы домашних заданий'}).getByRole('button');
  if(await statusButtons.count()){
   await statusButtons.first().click();
   assert.equal(await statusButtons.first().getAttribute('aria-pressed'),'true');
   await page.getByRole('button',{name:'Все задания',exact:true}).click();
   assert.equal(await statusButtons.first().getAttribute('aria-pressed'),'false');
  }
  await progress.click();
  if(exam){
   await series.getByRole('tab',{name:'Пробники',exact:true}).click();
   const mock=plot('mock'),dots=mock.getByRole('button');
   assert.equal(await dots.count(),4);
   const observed=[];
   for(let index=0;index<4;index++){
    const dot=dots.nth(index),name=await dot.getAttribute('aria-label');
    await dot.scrollIntoViewIfNeeded();
    const box=await dot.boundingBox();
    await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    const group=page.locator('.tas-results-chart-choice');
    if(name.startsWith('Работ:')){
      await group.waitFor();
      assert.equal(await group.getAttribute('aria-label'),name);
      observed.push(await group.locator('li').count());
      const choice=group.locator('li button').first(), title=await choice.getAttribute('aria-label');
      await choice.press('Enter');
      assert.ok(title);const dialog=page.getByRole('dialog',{name:title,exact:true});await dialog.waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await choice.evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press('Escape');
      assert.equal(await dot.evaluate(el=>document.activeElement===el),true);
    }else{
      const dialog=page.getByRole('dialog',{name:name.split(' · ')[0],exact:true});await dialog.waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await dot.evaluate(el=>document.activeElement===el),true);
      observed.push(1);
    }
   }
   assert.equal(observed.reduce((a,b)=>a+b,0),12);
   const table=page.locator('.tas-results-mock .tas-results-chart-data');
   await table.locator('summary').click();
   assert.equal(await table.getByRole('row').count()-1,12);
   assert.match(await table.getByRole('table').innerText(),/16\s*\/\s*32/);
   const attempt=table.getByRole('button',{name:'Пробник 12',exact:true});
   await attempt.click();await page.getByRole('dialog',{name:'Пробник 12',exact:true}).waitFor();await page.keyboard.press('Escape');
   assert.equal(await attempt.evaluate(el=>document.activeElement===el),true);
   await nav.getByRole('tab',{name:'По номерам',exact:true}).click();
   await page.getByRole('button',{name:/Задание №1.*0%/}).waitFor();
   const without=page.locator('.tas-results-number-ungraded');await without.locator('summary').click();
   await without.getByRole('button',{name:/Задание №2,/}).waitFor();
   await without.locator('summary').click();
  } else {
   assert.equal(await series.getByRole('tab',{name:'Пробники',exact:true}).count(),0);
   assert.equal(await nav.getByRole('tab',{name:'По номерам',exact:true}).count(),0);
   await page.getByRole('button',{name:'Попытки',exact:true}).click();
   await plot('test').getByRole('button',{name:/Тест по грамматике.*0%/}).click();
   await page.getByRole('dialog',{name:'Тест по грамматике',exact:true}).waitFor();
   await page.keyboard.press('Escape');
  }
  assert.equal(await page.locator('.tas-results [data-motion-running]').count(),0,'reduced motion');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log('PASS',width,exam?'exam: five workspace/chart tabs, 4 reachable plotted groups / 12 rows, keyboard focus':'general: tests & homework, no empty exam blocks',
    'plot heights',beforeMock??'-',before,'surface heights',surfaceMock??'-',surfaceBefore);
 } finally {release();await context.close();}
}
try{
 for(const width of [320,390,768,1440])await test(width,true);
 await test(390,false);
 assert.deepEqual(fixture.failures,[]);
 assert.equal(fixture.requests.filter(({path,method})=>path.startsWith('teacher/')&&method!=='GET'&&method!=='HEAD').length,0);
} finally {await browser.close();await fixture.close();}
