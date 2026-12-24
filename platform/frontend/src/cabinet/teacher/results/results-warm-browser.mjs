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
const inputs=[['Пробники','results-mock-heading'],['Тесты','results-tests-heading'],['По номерам','results-numbers-heading'],['ДЗ','results-homework-heading']];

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
  const pupil=page.locator('.tas-results-filters').getByLabel('Ученик');
  await chooseSelect(pupil,dimensions.memberId);
  const plot=kind=>page.locator('.tas-results-chart-'+kind+' .tas-results-chart-plot');
  const heights=async()=>await page.locator('.tas-results-chart-plot').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
  const surfaces=async()=>await page.locator('.tas-results-mock,.tas-results-test-surface').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
  await plot('test').getByRole('status').waitFor();
  if(exam)await plot('mock').getByRole('status').waitFor();
  const before=await heights(), surfaceBefore=await surfaces();
  release();
  await plot('test').getByRole('button').first().waitFor();
  if(exam)await plot('mock').getByRole('button').first().waitFor();
  assert.deepEqual(await heights(),before,'loading reserves real chart heights in '+width);
  assert.deepEqual(await surfaces(),surfaceBefore,'surfaces stay stable on loading→data transition in '+width);
  const nav=page.getByRole('navigation',{name:'Разделы результатов'});
  for(const [name,id] of (exam?inputs:inputs.filter(([label])=>label==='Тесты'||label==='ДЗ'))){
    const original=page.url(), link=nav.getByRole('link',{name,exact:true});
    await link.click();
    assert.equal(page.url(),original);
    assert.equal(await selectValue(pupil),dimensions.memberId);
    assert.equal(await page.evaluate(()=>document.activeElement?.id),id);
    assert.ok(await page.locator('#'+id).evaluate(el=>el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().bottom<=innerHeight),id+' unobscured');
    await link.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),id);
    assert.equal(page.url(),original);
  }
  if(exam){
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
   await page.getByRole('button',{name:/Задание №1.*0%/}).waitFor();
  } else {
   assert.equal(await nav.getByRole('link',{name:'Пробники',exact:true}).count(),0);
   assert.equal(await nav.getByRole('link',{name:'По номерам',exact:true}).count(),0);
   await page.getByRole('button',{name:'Попытки',exact:true}).click();
   await plot('test').getByRole('button',{name:/Тест по грамматике.*0%/}).click();
   await page.getByRole('dialog',{name:'Тест по грамматике',exact:true}).waitFor();
   await page.keyboard.press('Escape');
  }
  assert.equal(await page.locator('.tas-results [data-motion-running]').count(),0,'reduced motion');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log('PASS',width,exam?'exam: 4 anchors, 4 reachable plotted groups / 12 rows, keyboard focus':'general: tests & homework, no empty exam blocks',
    'plot heights',before.join('/'),'surface heights',surfaceBefore.join('/'));
 } finally {release();await context.close();}
}
try{
 for(const width of [320,390,768,1440])await test(width,true);
 await test(390,false);
 assert.deepEqual(fixture.failures,[]);
 assert.equal(fixture.requests.filter(({path,method})=>path.startsWith('teacher/')&&method!=='GET'&&method!=='HEAD').length,0);
} finally {await browser.close();await fixture.close();}
