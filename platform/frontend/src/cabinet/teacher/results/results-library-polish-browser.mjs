import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherPassword,dimensions} from '../../../../react-integration-fixture.mjs';
import {numberMarks} from './model.ts';
// The unmodified model must distinguish scored zero from an unassessed task.
const scored={id:'fixture',kind:'test',source:'fixture',membershipId:'member',when:'2026-12-10',title:'Арифметика',score:0,detail:'',taskNumber:1,primary:null,maxPrimary:null};
const exam=numberMarks([scored],'ege-profile','ЕГЭ профиль');assert.equal(exam.length,19);assert.equal(exam[0].score,0);assert.equal(exam[1].score,null);assert.equal(exam[1].count,0);
const {chromium}=createRequire(import.meta.url)('playwright');
const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const output=process.env.SCREENSHOT_DIR||'/tmp/tas-polish-libraryresults/screenshots';await mkdir(output,{recursive:true});
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
const p=await ctx.newPage();p.setDefaultTimeout(7500);
const errors=[];p.on('pageerror',e=>errors.push(String(e)));
async function screenshot(file){await p.screenshot({path:join(output,file+'.png')});}
const nav=async name=>p.locator('[data-cabinet-nav]').filter({hasText:name}).first().click();
async function noOverflow(){assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
try{
 await p.goto(fixture.url+'teacher.html');
 await p.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();
 await p.getByRole('button',{name:'Повторить',exact:true}).click();
 await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await p.getByRole('button',{name:'Войти',exact:true}).click();
 const select=p.getByRole('combobox',{name:'Выберите кабинет'});await chooseSelect(select, 'north');await p.getByRole('button',{name:'Войти',exact:true}).click();
 await p.locator('.tas-cab-frame[data-cabinet-role="teacher"]').waitFor();
 await nav('Библиотека');
 await p.getByRole('button',{name:/Fixture Library Template/}).waitFor();
 assert.equal(await p.getByRole('complementary',{name:'Сведения о материале'}).count(),0);
 await screenshot('library-catalog');
 await p.getByRole('button',{name:/Fixture Library Template/}).click();
 await p.getByRole('heading',{name:'Условие задания'}).waitFor();
 assert.equal(await p.locator('.tas-lib-content .tas-lib-text').innerText()!=='Условие не указано.',true);
 await screenshot('library-selected');
 await p.getByRole('button',{name:'Закрыть сведения'}).click();await p.getByRole('button',{name:'Файлы',exact:true}).click();
 await p.getByRole('heading',{name:'Материалов не найдено'}).waitFor();await p.getByRole('button',{name:'Сбросить фильтры'}).click();await p.getByRole('button',{name:/Fixture Library Template/}).waitFor();
 await nav('Результаты');
 await p.getByRole('button',{name:'Выбрать ученика',exact:true}).waitFor();await screenshot('results-unselected');
 await chooseSelect(p.locator('.tas-results-filters').getByLabel('Ученик'), dimensions.memberId);
 await p.getByRole('heading',{name:dimensions.pupilName,exact:true}).waitFor();
 await p.getByRole('group',{name:'Динамика первичных баллов'}).waitFor();
 await p.getByRole('button',{name:/Задание №1.*0%/}).waitFor();
 await screenshot('results-selected');
 const detail=p.locator('.tas-results-mock .tas-results-chart-data');await detail.locator('summary').click();await detail.getByRole('table').waitFor();
 assert.match(await detail.getByRole('table').innerText(),/16\s*\/\s*32/);
 await detail.locator('summary').click();
 await p.getByRole('button',{name:/Задание №1.*0%/}).click();await p.getByRole('dialog',{name:'Задание № 1'}).waitFor();await p.getByRole('button',{name:'Закрыть',exact:true}).click();
 await p.locator('#results-numbers').scrollIntoViewIfNeeded();await screenshot('results-numbers');
 await p.setViewportSize({width:390,height:844});await noOverflow();await screenshot('results-mobile');
 await p.setViewportSize({width:1440,height:900});await nav('Библиотека');await p.setViewportSize({width:390,height:844});await p.getByRole('button',{name:/Fixture Library Template/}).waitFor();await noOverflow();await screenshot('library-mobile');
 await p.getByRole('button',{name:'Дополнительные фильтры'}).click();await p.locator('.tas-lib-search select').first().waitFor();await p.getByRole('button',{name:'Скрыть дополнительные фильтры'}).click();
 await p.getByRole('button',{name:/Fixture Library Template/}).click();await p.getByRole('heading',{name:'Условие задания'}).waitFor();await noOverflow();await screenshot('library-mobile-selected');
 assert.deepEqual(errors,[]);
 console.log('PASS canonical React fixture: compact library, real template, categories/reset, results selection, primary score table, scored zero, desktop/mobile, no browser errors');
}finally{await ctx.close();await browser.close();await fixture.close();}
