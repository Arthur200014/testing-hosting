import {chooseSelect} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,dimensions} from '../../../../react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const out=process.env.SCREENSHOT_DIR||'/tmp/tas-depth-workflows/screens';await mkdir(out,{recursive:true});
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
await ctx.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
const p=await ctx.newPage();p.setDefaultTimeout(7500);
const errors=[];p.on('pageerror',e=>errors.push(String(e)));
async function shot(name){await p.screenshot({path:join(out,name+'.png')});}
async function overflow(width){await p.setViewportSize({width,height:width<800?844:900});await p.waitForTimeout(100);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow at '+width);}
try{
 await p.goto(fixture.url+'teacher.html');
 await p.getByRole('button',{name:'Повторить',exact:true}).click();
 await p.locator('.tas-cab-frame[data-cabinet-role="teacher"]').waitFor();
 await p.locator('[data-cabinet-nav="homework"]').click();
 const queue=p.locator('.tas-dz-stage');await queue.waitFor();
 await p.locator('[data-tas-homework-card]').first().waitFor();
 assert.equal(await queue.count(),1);
 await shot('1440-homework-depth');
 for(const stage of ['waiting','checked','review']){
   const tab=p.locator('.tas-dz-stage-tabs button[data-stage="'+stage+'"]');
   await tab.click();assert.equal(await queue.getAttribute('data-stage'),stage);
   assert.equal(await p.locator('.tas-dz-stage-tabs button[aria-pressed=true]').count(),1);
 }
 for(const width of [320,390,768,1024,1440]){await overflow(width);if(width===390)await shot('390-homework-depth');}
 await p.locator('[data-cabinet-nav="results"]').click();
 const pupil=p.locator('.tas-results-filters').getByRole('combobox',{name:'Ученик',exact:true});await pupil.waitFor();
 assert.equal(await pupil.count(),1);
 assert.equal(await p.getByRole('button',{name:'Выбрать ученика',exact:true}).count(),0);
 await p.getByRole('heading',{name:'История результатов',exact:true}).waitFor();await shot('1440-results-overview-depth');
 await chooseSelect(pupil, dimensions.memberId);
 await p.getByRole('heading',{name:dimensions.pupilName,exact:true}).waitFor();
 const mock=p.getByRole('group',{name:'Динамика первичных баллов'});await mock.waitFor();
 const sections=p.getByRole('tablist',{name:'Разделы результатов'}),series=p.getByRole('tablist',{name:'Что сравнить'});
 await shot('1440-results-depth');
 const detail=p.locator('.tas-results-mock .tas-results-chart-data');await detail.locator('summary').click();await detail.getByRole('table').waitFor();
 assert.match(await detail.getByRole('table').innerText(),/16\s*\/\s*32/);
 await detail.locator('summary').click();
 await mock.getByRole('button').first().click();await p.getByRole('dialog').waitFor();await p.getByRole('button',{name:'Закрыть',exact:true}).click();
 await sections.getByRole('tab',{name:'По номерам',exact:true}).click();
 await p.getByRole('button',{name:/Задание №1.*0%/}).click();await p.getByRole('dialog',{name:'Задание № 1'}).waitFor();await p.getByRole('button',{name:'Закрыть',exact:true}).click();
 await sections.getByRole('tab',{name:'Прогресс',exact:true}).click();
 await series.getByRole('tab',{name:'Тесты',exact:true}).click();
 await p.getByRole('button',{name:'Попытки',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Попытки',exact:true}).getAttribute('aria-pressed'),'true');
 await p.getByRole('button',{name:'По месяцам',exact:true}).click();
 await sections.getByRole('tab',{name:'По номерам',exact:true}).click();
 await p.locator('#results-numbers').scrollIntoViewIfNeeded();await shot('1440-results-numbers-depth');
 for(const width of [320,390,768,1024,1440]){
   await overflow(width);
   if(width===390){await sections.getByRole('tab',{name:'Прогресс',exact:true}).click();await series.getByRole('tab',{name:'Пробники',exact:true}).click();await p.locator('#results-mock-heading').scrollIntoViewIfNeeded();await shot('390-results-depth');}
 }
 await chooseSelect(pupil, '');await p.getByRole('heading',{name:'История результатов',exact:true}).waitFor();
 assert.equal(await p.getByRole('heading',{name:dimensions.pupilName,exact:true}).count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 assert.equal(fixture.requests.filter(r=>r.path.includes('teacher/homework')&&r.method==='POST').length,0);
 console.log('PASS canonical synthetic teacher cabinet: one queue, all stages, single learner filter, chart detail, real 16/32 score, scored zero, test toggles, five widths, no browser/fixture errors or homework writes');
}finally{await ctx.close();await browser.close();await fixture.close();}
