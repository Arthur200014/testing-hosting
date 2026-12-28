import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherRows,programId} from './react-integration-fixture.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage']});
const shots=process.env.TAS_VISUAL_SHOTS;if(shots)await mkdir(shots,{recursive:true});
const north=teacherRows.north,id=n=>'12345678-0000-4000-8000-'+String(n).padStart(12,'0');
// Realistic scoped read-only history content; no official grade writes.
const rows=['Тригонометрические уравнения','Геометрия: задачи на окружность','Рациональные неравенства'].map((title,i)=>({id:id(i+1),taskId:id(i+11),membershipId:north.memberId,programId,title,prompt:'Синтетическое упражнение',deadlineAt:'2026-12-30T09:00:00Z',assignedAt:'2026-12-23T09:00:00Z',submittedAt:i===0?'2026-12-25T09:00:00Z':null,scorePercent:i===0?80:null,answer:'Синтетический ответ',teacherFeedback:null,gradedAt:i===0?'2026-12-25T09:00:00Z':null,revision:'B'.repeat(64),individualClassId:north.classId,groupClassId:null,lessonId:null,assignmentBatchId:null}));

async function tabsGeometry(tabs,selector){
 return tabs.evaluate((e,selector)=>{const a=e.getBoundingClientRect(),buttons=[...e.querySelectorAll(':scope>button')].map(b=>b.getBoundingClientRect()),b=e.querySelector(selector)?.getBoundingClientRect();return {rows:new Set(buttons.map(b=>Math.round(b.top))).size,scroll:e.scrollWidth>e.clientWidth+1,visible:Boolean(b&&b.left>=a.left-1&&b.right<=a.right+1),touch:buttons.every(b=>b.width>=43.5&&b.height>=43.5)};},selector);
}
async function scenario(width){
 const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true}),ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:width===1440?900:844},reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();if(r.request().method()==='GET'&&u.pathname.endsWith('/teacher/students/'+north.memberId+'/homework'))return r.fulfill({json:{items:rows,total:rows.length,page:0,pageSize:20}});return r.continue()});
 const btn=(name,s=page)=>s.getByRole('button',{name,exact:true});
 const shell=page.locator('[data-tas-react-shell][data-cabinet-role=teacher]');
 async function capture(name){if(shots)await page.screenshot({path:join(shots,width+'-'+name+'.png')});}
 async function go(route){
  const nav=page.locator('[data-cabinet-nav="'+route+'"]');
  if(width<=900){const menu=page.locator('.tas-cab-menu');await menu.waitFor();if(await menu.getAttribute('aria-expanded')!=='true')await menu.click();await page.locator('[data-tas-react-shell][data-menu-open=true]').waitFor();}
  await nav.waitFor();assert(await nav.evaluate(e=>!e.closest('[inert],[aria-hidden=true]')));await nav.click();
  await page.locator('[data-cabinet-route="'+route+'"]').waitFor();if(width<=900)await page.locator('[data-tas-react-shell][data-menu-open=false]').waitFor();
 }
 try{
  await page.goto(fixture.url+'teacher.html');const retry=btn('Повторить');
  await Promise.race([shell.waitFor(),retry.first().waitFor().catch(()=>{})]);if(await retry.first().isVisible())await retry.first().click();await shell.waitFor();
  const lesson=page.locator('.tas-home-lesson-row').first(),classButton=btn('К классу',lesson),homeworkButton=btn('ДЗ занятия',lesson);await classButton.waitFor();await homeworkButton.waitFor();
  const geometry=await lesson.evaluate(e=>{const box=e.getBoundingClientRect();return [...e.querySelectorAll('.th-row-actions button')].map(b=>{const r=b.getBoundingClientRect();return {w:r.width,h:r.height,contained:r.left>=box.left-1&&r.right<=box.right+1}});});
  assert(geometry.length===2&&geometry.every(g=>g.w>=43.5&&g.h>=43.5&&g.contained),JSON.stringify(geometry));await capture('home');
  await homeworkButton.click();await page.getByRole('heading',{name:'ДЗ занятия'}).waitFor();
  await go('home');await btn('К классу',page.locator('.tas-home-lesson-row').first()).click();await page.locator('.tas-class-detail').waitFor();
  const classTabs=page.getByRole('navigation',{name:'Разделы класса'});await classTabs.waitFor();
  const payment=btn('Оплата',classTabs);await payment.click();await page.waitForFunction(()=>document.querySelector('.tcd-tabs [aria-current=page]')?.textContent==='Оплата');
  let g=await tabsGeometry(classTabs,'[aria-current=page]');assert(g.rows===1&&g.visible&&g.touch,JSON.stringify(g));await capture('class');
  await btn('Обзор',classTabs).click();await page.getByRole('region',{name:'Обзор класса'}).waitFor();g=await tabsGeometry(classTabs,'[aria-current=page]');assert(g.rows===1&&g.visible,JSON.stringify(g));
  await go('homework');const tabs=page.getByRole('tablist',{name:'Разделы домашних заданий'});await tabs.waitFor();
  const first=tabs.getByRole('tab',{name:'Наборы'}),last=tabs.getByRole('tab',{name:'История сдач'});await first.focus();await first.press('End');
  assert(await last.evaluate(e=>e===document.activeElement));assert.equal(await first.getAttribute('aria-selected'),'true');await last.press('Enter');assert.equal(await last.getAttribute('aria-selected'),'true');
  g=await tabsGeometry(tabs,'[aria-selected=true]');assert(g.rows===1&&g.visible&&g.touch,JSON.stringify(g));await capture('homework');
  await go('students');await btn('Открыть карточку').first().click();await page.getByRole('heading',{name:north.pupil,exact:true}).waitFor();
  const detail=page.locator('[data-tas-nested-page^="pupil:"]'),pupilTabs=page.getByRole('group',{name:'Разделы карточки'});
  await btn('Задания',pupilTabs).click();const works=page.getByRole('region',{name:'Работы ученика'});await works.getByRole('heading',{name:'Работы · 3'}).waitFor();
  const row=works.locator('.ts-list li').first();await row.waitFor();const bounds=await row.evaluate(e=>{const r=e.getBoundingClientRect(),scroller=e.closest('.tas-cab-scroll').getBoundingClientRect();return {top:r.top,bottom:r.bottom,viewport:Math.min(innerHeight,scroller.bottom)}});
  assert(bounds.bottom<=bounds.viewport+1,JSON.stringify({width,bounds}));await capture('pupil');
  const back=btn('К списку учеников',detail);assert(await back.isVisible());
  for(const name of ['Запланировать урок','Информация','Отчёт','Редактировать профиль','В архив']){const button=btn(name,detail.locator(':scope>header'));assert(await button.isVisible(),name);const box=await button.boundingBox();assert(box.width>=43.5&&box.height>=43.5,JSON.stringify({width,name,box}));}
  for(const name of ['Посещение','Задания','Результаты','Обратная связь','Классы','Профиль'])assert(await btn(name,pupilTabs).isVisible(),name);
  const month=btn('Месяц назначения',works);assert.match(await month.innerText(),/Все месяцы/);await month.click();await page.getByRole('dialog',{name:'Месяц назначения: выбрать месяц'}).waitFor();await page.keyboard.press('Escape');
  const tools=detail.locator('.ts-context-menu');await tools.locator('summary').click();for(const name of ['Практика','Библиотека','Студия','Результаты'])assert(await btn(name,tools).isVisible(),name);await tools.locator('summary').click();
  await btn('Информация',detail.locator(':scope>header')).click();const dialog=page.getByRole('dialog',{name:north.pupil});await dialog.waitFor();await btn('Закрыть',dialog).click();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);assert.deepEqual(fixture.requests.filter(r=>r.method!=='GET'&&!r.path.includes('session')),[]);
  console.log('PASS',width,'touch-sized home actions, visible one-row tabs, pupil first row',JSON.stringify(bounds),'all actions, no writes/errors');
 }finally{await ctx.close();await fixture.close();}
}
try{for(const width of [320,390,768,1440])await scenario(width);}finally{await browser.close();}
