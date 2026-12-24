import assert from 'node:assert/strict';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
const p=await ctx.newPage();p.setDefaultTimeout(7500);let errors=[];p.on('pageerror',e=>errors.push(String(e)));
async function modal(test,dialog){const trigger=p.getByRole('button',{name:test,exact:true});await trigger.focus();await p.keyboard.press('Enter');await p.getByRole('dialog',{name:dialog}).waitFor();await p.keyboard.press('Escape');await p.getByRole('dialog',{name:dialog}).waitFor({state:'hidden'});assert.equal(await trigger.evaluate(e=>document.activeElement===e),true,'focus restoration '+test);console.log('PASS dialog focus',test)}
try{
 await p.goto(f.url+'teacher.html');await p.getByRole('button',{name:'Повторить',exact:true}).click();await p.locator('.tas-cab-frame[data-cabinet-role="teacher"]').waitFor();
 await p.locator('[data-cabinet-nav="library"]').click();await modal('Создать папку','Создать папку');
 const advanced=p.getByRole('button',{name:/Дополнительные фильтры/});await advanced.click();const trigger=p.getByRole('combobox',{name:'Папка',exact:true});await trigger.focus();await p.keyboard.press('Enter');await p.getByRole('option',{name:'Без папки',exact:true}).click();await p.waitForTimeout(500);assert.equal(await trigger.evaluate(e=>document.activeElement===e),true,'folder filter retains focus');console.log('PASS filter folder focus desktop');
 await p.setViewportSize({width:320,height:680});assert.equal(await advanced.getAttribute('aria-expanded'),'true');await trigger.focus();await p.keyboard.press('Enter');await p.getByRole('option',{name:'Все папки',exact:true}).click();await p.waitForTimeout(500);assert.equal(await trigger.evaluate(e=>document.activeElement===e),true);console.log('PASS filter folder focus 320px');
 await p.setViewportSize({width:1440,height:900});
 await p.locator('[data-cabinet-nav="students"]').click();await p.getByRole('button',{name:'Открыть карточку',exact:true}).first().click();await modal('Редактировать профиль','Редактирование ученика');
 await p.locator('[data-cabinet-nav="invoices"]').click();await modal('Новый счёт','Новый счёт');
 const result=await p.evaluate(()=>{let r=document.querySelector('[data-tas-appearance]'),b=document.body;r.style.setProperty('--unrelated-sentinel','123');r.setAttribute('data-theme-id','copper');return true});await p.waitForTimeout(100);assert.equal(await p.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--tas-results-surface').trim()),'#E1E9DD');assert.equal(await p.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--unrelated-sentinel').trim()),'');await p.getByRole('button',{name:'Выйти',exact:true}).click();await p.waitForTimeout(250);assert.equal(await p.evaluate(()=>document.body.style.getPropertyValue('--tas-results-surface')),'');console.log('PASS portal semantic value, unrelated excluded, restored on signout');
 console.log('PASS errors',errors);assert.deepEqual(errors,[]);
}finally{await b.close();await f.close()}
