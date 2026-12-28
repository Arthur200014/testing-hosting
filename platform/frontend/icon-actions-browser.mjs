import {tmpdir as screenshotTmpDir} from 'node:os';
import {mkdtemp as createScreenshotDirectory} from 'node:fs/promises';
import {join as screenshotJoin} from 'node:path';
const screenshotDir=await createScreenshotDirectory(screenshotJoin(screenshotTmpDir(),'tas-visual-'));
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
await ctx.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
const p=await ctx.newPage();p.setDefaultTimeout(7500);let errors=[];p.on('pageerror',e=>errors.push(String(e)));
async function checkTargets(){for(const b of await p.locator('button.tas-action-icon:visible').all()){let a=await b.getAttribute('aria-label'),title=await b.getAttribute('title'),box=await b.boundingBox(); assert(a&&title&&box.width>=43.5&&box.height>=43.5,JSON.stringify({a,title,box}));}assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
try{
 await p.goto(fixture.url+'teacher.html');
 await p.getByRole('button',{name:'Повторить',exact:true}).click();
 await p.locator('.tas-cab-frame[data-cabinet-role="teacher"]').waitFor();
 await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 assert.ok(await p.locator('button.tas-action-icon:visible').count()>0);await checkTargets(); await p.screenshot({path:screenshotDir+'/1440-home-icons.png'});
 // Exercise original date navigation via keyboard.
 const next=p.getByRole('button',{name:'Следующий день',exact:true});await next.focus();await p.keyboard.press('Enter');await p.getByRole('button',{name:'Сегодня',exact:true}).click();
 let refresh=p.getByRole('button',{name:'Обновить данные',exact:true});await refresh.focus();await p.keyboard.press('Enter');await refresh.waitFor();
 await p.locator('[data-cabinet-nav="overview"]').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();
 await p.getByRole('button',{name:'Открыть: Fixture Class',exact:true}).click();
 const back=p.getByRole('button',{name:'К списку классов',exact:true});await back.waitFor();await checkTargets();await back.focus();await p.keyboard.press('Enter');await p.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();
 await p.locator('[data-cabinet-nav="library"]').click();await p.getByRole('heading',{name:'Библиотека'}).waitFor();
 const filters=p.getByRole('button',{name:/^Дополнительные фильтры/});await filters.click();const list=p.getByRole('button',{name:'Список',exact:true});await list.focus();await p.keyboard.press('Space');assert.equal(await list.getAttribute('aria-pressed'),'true');await p.getByRole('button',{name:'Плитки',exact:true}).click();await checkTargets();await p.screenshot({path:screenshotDir+'/1440-library-icons.png'});await filters.click();
 await p.getByRole('button',{name:'Создать папку',exact:true}).click();await p.getByRole('dialog',{name:'Создать папку'}).waitFor();await p.keyboard.press('Escape');
 await p.setViewportSize({width:390,height:844});await checkTargets();await p.screenshot({path:screenshotDir+'/390-library-icons.png'});
 assert.deepEqual(errors,[]);console.log('PASS integrated icon targets >=44 and aria/title, keyboard day/refresh/close/list/grid, create folder dialog Escape, mobile/desktop no overflow');
}finally{await browser.close();await fixture.close()}
