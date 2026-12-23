import {tmpdir as screenshotTmpDir} from 'node:os';
import {mkdtemp as createScreenshotDirectory} from 'node:fs/promises';
import {join as screenshotJoin} from 'node:path';
const screenshotDir=await createScreenshotDirectory(screenshotJoin(screenshotTmpDir(),'tas-visual-'));
import {chooseSelect,selectValue} from "./select-browser-helpers.mjs";
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
import assert from 'node:assert/strict';
const f=await makeIntegrationFixture({classStatistics:true});
const b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH,headless:true,ignoreDefaultArgs:['--hide-scrollbars'],args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const c=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort('blockedbyclient'));
await c.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
const p=await c.newPage(); p.setDefaultTimeout(4000);
const d=p.locator('dialog[open]');p.on('dialog',x=>x.accept());
async function go(route){const n=p.locator('[data-cabinet-nav="'+route+'"]');if(!await n.isVisible())await p.getByRole('button',{name:'Открыть меню',exact:true}).click();await n.click();await p.locator('[data-cabinet-route="'+route+'"]').waitFor();}
async function geometry(name,width,height){
 await d.waitFor();
 const g=await d.evaluate(el=>{
  const scroll=el.querySelector('.tas-dz-drawer-body,.tas-day-form-scroll')||el;
  const header=el.querySelector(':scope>header,:scope>.tas-classes-sheet-heading');
  const footer=el.querySelector('form>footer,form>.tas-classes-actions,form>button[type=submit],form>.tas-dz-form-actions');
  const bounds=e=>e?e.getBoundingClientRect().toJSON():null;
  const old=scroll.scrollTop;scroll.scrollTop=0;let start=[bounds(header),bounds(footer)];scroll.scrollTop=scroll.scrollHeight;let end=[bounds(header),bounds(footer)];
  const rect=bounds(el);scroll.scrollTop=old;
  return {rect,start,end,scroll:[scroll.clientHeight,scroll.scrollHeight],width:[el.clientWidth,el.scrollWidth],theme:getComputedStyle(scroll).scrollbarColor,scrollbar:getComputedStyle(scroll).scrollbarWidth,checks:[...el.querySelectorAll('input[type=checkbox]')].map(e=>[bounds(e).width,bounds(e).height,getComputedStyle(e.parentElement).display])}
 });
 console.log(JSON.stringify({name,viewportWidth:width,height,...g}));
 assert.ok(g.rect.left>=0&&g.rect.right<=width+1&&g.rect.top>=0&&g.rect.bottom<=height+1,'modal fits');
 assert.ok(g.width[1]<=g.width[0]+1,'no modal horizontal overflow');
 assert.equal(g.scrollbar,'thin');
 for(const pair of [g.start,g.end]) for(const r of pair)if(r)assert.ok(r.top>=g.rect.top-1&&r.bottom<=g.rect.bottom+1,'chrome accessible '+name);
 for(const check of g.checks)assert.deepEqual(check,[20,20,'flex']);
 const last=d.locator('input:not([type=hidden]):not([disabled]),textarea:not([disabled]),select:not([disabled])').last();if(await last.count()&&await last.isVisible()){await last.focus();await p.keyboard.press('Tab');if(!await d.evaluate(el=>el.contains(document.activeElement)))await p.keyboard.press('Tab');assert.ok(await d.evaluate(el=>el.contains(document.activeElement))); }
 await p.screenshot({path:screenshotDir+'/'+name+'-'+width+'-'+height+'.png'});
}
try{
 await p.goto(f.url+'teacher.html');await p.getByRole('button',{name:'Повторить',exact:true}).click();await p.locator('[data-cabinet-role=teacher]').waitFor();
 for(const [w,h] of [[390,480],[390,844],[1440,900]]){
  await p.setViewportSize({width:w,height:h});
  await go('overview');await p.getByRole('button',{name:/Создать класс/i}).first().click();await d.getByRole('button',{name:/Групповой/}).click();await d.getByText('Длительность и стоимость',{exact:true}).click();await d.locator('input[name=title]').fill('Проверочный групповой класс');await d.locator('input[type=checkbox]').first().check();await geometry('class',w,h);await p.keyboard.press('Escape');
  await go('students');await p.getByRole('button',{name:/Добавить ученика/}).first().click();await d.locator('input').first().fill('Проверочный ученик');await d.getByRole('button',{name:/Дополнительные данные/}).click();await d.locator('textarea').fill('Длинная заметка для проверки поля. '.repeat(20));await geometry('student',w,h);await p.keyboard.press('Escape');
  await go('library');await p.getByRole('button',{name:'Загрузить файл'}).click();await geometry('library',w,h);await p.keyboard.press('Escape');
  await go('homework');await p.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();await chooseSelect(d.getByLabel('Получатель',{exact:true}), {index:1});await d.getByRole('button',{name:'Далее: задание'}).click();await d.getByRole('button',{name:'Добавить условие',exact:true}).click();await d.getByRole('button',{name:'Добавить условие',exact:true}).click();for(const t of await d.locator('textarea').all())await t.fill('Длинное синтетическое условие. '.repeat(12));await geometry('homework',w,h);await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});
  await go('invoices');await p.getByRole('button',{name:'Новый счёт',exact:true}).click();await d.getByLabel('Назначение').fill('Проверочный счёт');await geometry('finance',w,h);await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});
  await go('results');await p.locator('.tas-results-history-row button').first().click();await geometry('results',w,h);await p.keyboard.press('Escape');
 }
} finally {await b.close();await f.close();}
