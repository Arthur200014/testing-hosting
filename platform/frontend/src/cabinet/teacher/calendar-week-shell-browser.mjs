import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from '../../../react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),errors=[];
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
try{
 await context.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort());
 await context.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(fixture.url+'teacher.html?tas-view=lessons');
 const retry=page.getByRole('button',{name:'Повторить',exact:true});
 const weekMode=page.getByRole('button',{name:'Неделя',exact:true});
 await Promise.race([retry.waitFor(),weekMode.waitFor()]);if(await retry.isVisible())await retry.click();
 await weekMode.click();const week=page.getByRole('region',{name:'Недельное расписание, доступна прокрутка'});await week.waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const modes=new Set();
 for(const width of [1600,1440,1363,1600]){
  await page.setViewportSize({width,height:900});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const g=await week.evaluate(el=>{
   const panel=el.closest('[aria-label="Неделя"]').getBoundingClientRect(),mini=document.querySelector('[aria-label="Быстрый выбор даты"]').getBoundingClientRect(),viewport=el.getBoundingClientRect(),axis=el.querySelector('.tas-period-week-head>span').getBoundingClientRect(),heads=[...el.querySelectorAll('.tas-period-week-head>div')].map(e=>e.getBoundingClientRect());
   return {container:el.closest('[data-tas-react-calendar-period]').clientWidth,pageFits:document.documentElement.scrollWidth<=innerWidth+1,visibleWeek:el.scrollLeft===0&&el.scrollWidth<=el.clientWidth+1,columns:heads.length,monday:heads[0].left>=axis.right-1,sunday:heads.at(-1).right<=viewport.left+el.clientWidth+1,side:mini.left>=panel.right,aligned:Math.abs(mini.top-panel.top)<20,stacked:mini.top>=panel.bottom,viewport:el.clientWidth,grid:el.scrollWidth};
  });
  assert.ok(g.pageFits&&g.visibleWeek&&g.columns===7&&g.monday&&g.sunday,'All seven days inside the real shell: '+JSON.stringify({width,...g}));
  const sideWhenFits=g.container>1140;modes.add(sideWhenFits?'side':'stacked');assert.ok(sideWhenFits?g.side&&g.aligned:g.stacked,'V3 mini-calendar uses available container width, not device viewport: '+JSON.stringify({width,...g}));
  console.log('Calendar shell bounds',JSON.stringify({width,...g}));
 }
 assert.deepEqual([...modes].sort(),['side','stacked'],'must exercise both responsive arrangements');
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 assert.equal(fixture.requests.filter(r=>r.path.startsWith('teacher/')&&r.method!=='GET').length,0);
 console.log('PASS: exact canonical teacher shell at 1600/1440/1363/1600, mini-calendar beside week only when actual workspace fits, all weekdays visible, no writes.');
}finally{await context.close();await browser.close();await fixture.close();}
