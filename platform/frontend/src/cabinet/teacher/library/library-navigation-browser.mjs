import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword} from '../../../../react-integration-fixture.mjs';
import {chooseSelect} from '../../../../select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture({interactiveLibrary:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
const page=await browser.newPage({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
page.setDefaultTimeout(7500);
const errors=[],dialogs=[],unexpected=[];
page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
await page.route('**/*',r=>{if(new URL(r.request().url()).origin===fixture.origin)return r.continue();unexpected.push(r.request().url());return r.abort();});
const library=page.locator('[data-tas-react-library]');
const tabs=library.getByRole('tablist',{name:'Раздел библиотеки'});
const tab=name=>tabs.getByRole('tab',{name,exact:true});
const panel=name=>library.getByRole('tabpanel',{name,exact:true});
const nav=id=>page.locator('[data-cabinet-nav="'+id+'"]');
const search=library.getByRole('searchbox',{name:'Поиск',exact:true});
const action=(root,name)=>root.getByRole('button',{name,exact:true});
async function active(name, section){
 await page.waitForFunction(([text])=>[...document.querySelectorAll('[data-tas-react-library] [role=tab]')].find(t=>t.textContent.trim()===text)?.getAttribute('aria-selected')==='true',[name]);
 await panel(name).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('tas-library'),section);
 assert.equal(await library.getByRole('heading',{name:'Библиотека',exact:true}).count(),1);
 assert.equal(await tabs.getByRole('tab').count(),3);
 assert.equal(await tab(name).getAttribute('aria-controls'),await panel(name).getAttribute('id'));
 assert.equal(await panel(name).getAttribute('aria-labelledby'),await tab(name).getAttribute('id'));
 assert.equal(await library.getByRole('tabpanel').count(),1);
}
async function previewContrast(name){
 const aside=library.getByRole('complementary',{name,exact:true});
 await aside.waitFor();
 const ratio=await aside.evaluate(e=>{
  const heading=e.querySelector('h2');
  const rgb=color=>color.match(/[.\d]+/g).slice(0,3).map(Number);
  const luminance=color=>rgb(color).map(x=>x/255).map(t=>t<=0.04045?t/12.92:((t+0.055)/1.055)**2.4)
   .reduce((n,t,i)=>n+t*[.2126,.7152,.0722][i],0);
  const shades=[luminance(getComputedStyle(heading).color),luminance(getComputedStyle(e).backgroundColor)].sort((a,b)=>a-b);
  return (shades[1]+.05)/(shades[0]+.05);
 });
 assert.ok(ratio>=4.5,name+' contrast '+ratio);
}
async function overflow(){
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'whole-page horizontal overflow');
}
try{
 await page.goto(fixture.url+'teacher.html');
 await action(page,'Повторить').click();
 await page.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
 await action(page,'Войти').click();await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');await action(page,'Войти').click();
 // Open the existing authenticated library and its real upload form.
 await nav('home').click();await nav('library').click();await active('Материалы',null);
 await library.getByRole('button',{name:'Загрузить файл',exact:true}).click();
 const quickUpload=library.getByRole('dialog',{name:'Загрузить файл'});
 await quickUpload.waitFor();
 assert.equal(await quickUpload.getByLabel('Файл',{exact:true}).inputValue(),'');
 assert.equal(await quickUpload.getByLabel('Название',{exact:true}).inputValue(),'');
 await page.keyboard.press('Escape');await quickUpload.waitFor({state:'hidden'});
 assert.ok(await library.getByRole('button',{name:'Загрузить файл',exact:true}).evaluate(e=>e===document.activeElement));
 await page.goBack();await page.locator('[data-tas-react-teacher-home]').waitFor();
 await page.goForward();await active('Материалы',null);
 assert.equal(await quickUpload.count(),0,'history cannot replay an upload form intent');
 await page.reload();await active('Материалы',null);assert.equal(await quickUpload.count(),0,'reload cannot replay an upload form intent');
 await previewContrast('Область предпросмотра');
 await search.fill('Fixture');await library.getByRole('button',{name:/Fixture Library Template/}).waitFor();
 await tab('Материалы').focus();await page.keyboard.press('End');
 assert.ok(await tab('Интерактивы').evaluate(e=>e===document.activeElement));
 assert.equal(await tab('Интерактивы').getAttribute('aria-selected'),'false','arrows move focus without fetch');
 await page.keyboard.press('Enter');await active('Интерактивы','interactives');
 const catalog=panel('Интерактивы');
 await catalog.getByRole('heading',{name:'Интерактивные уроки',exact:true}).waitFor();
 await catalog.getByRole('combobox',{name:'Класс',exact:true}).waitFor();
 await tab('Записи занятий').click();await active('Записи занятий','recordings');
 await tab('Материалы').click();await active('Материалы',null);assert.equal(await search.inputValue(),'Fixture');
 await page.goBack();await active('Записи занятий','recordings');
 await page.goBack();await active('Интерактивы','interactives');
 await page.goForward();await active('Записи занятий','recordings');
 await page.reload();await active('Записи занятий','recordings');
 await tab('Интерактивы').click();await active('Интерактивы','interactives');
 await page.reload();await active('Интерактивы','interactives');
 await catalog.getByRole('heading',{name:'Интерактивные уроки',exact:true}).waitFor();
 await nav('library').click();await active('Материалы',null);
 await library.getByRole('button',{name:/Fixture Library Template/}).click();await previewContrast('Сведения о материале');
 const upload=library.getByRole('button',{name:'Загрузить файл'});
 await upload.click();await library.getByRole('dialog',{name:'Загрузить файл'}).waitFor();await page.keyboard.press('Escape');
 await library.getByRole('dialog',{name:'Загрузить файл'}).waitFor({state:'hidden'});
 assert.ok(await upload.evaluate(e=>document.activeElement===e));
 await search.fill('Fixture');await library.getByRole('button',{name:/Fixture Library Template/}).waitFor();
 await tab('Интерактивы').click();await active('Интерактивы','interactives');
 await nav('home').click();await nav('library').click();await active('Интерактивы','interactives');
 await tab('Материалы').click();await active('Материалы',null);
 assert.equal(await search.inputValue(),'Fixture','re-entering Library preserves the material filter');
 await upload.click();await quickUpload.waitFor();
 await page.keyboard.press('Escape');await quickUpload.waitFor({state:'hidden'});
 await page.setViewportSize({width:320,height:780});await overflow();
 await tab('Интерактивы').click();await active('Интерактивы','interactives');await overflow();
 await tab('Записи занятий').click();await active('Записи занятий','recordings');await overflow();
 await page.setViewportSize({width:390,height:844});await overflow();
 await tab('Материалы').click();await active('Материалы',null);await overflow();
 await page.setViewportSize({width:768,height:900});await overflow();
 await page.setViewportSize({width:1440,height:900});await nav('homework').click();
 const dz=page.locator('[data-tas-react-teacher-homework]'),hTabs=dz.getByRole('tablist',{name:'Разделы домашних заданий'});
 await hTabs.getByRole('tab',{name:'По этапам'}).focus();await page.keyboard.press('ArrowRight');
 assert.equal(await hTabs.getByRole('tab',{name:'Шаблоны'}).getAttribute('aria-selected'),'false');
 await page.keyboard.press('Space');await dz.getByRole('tabpanel',{name:'Шаблоны'}).getByText('Fixture Library Template').waitFor();
 const launch=dz.getByRole('button',{name:'Назначить ДЗ',exact:true});await launch.click();
 const compose=dz.getByRole('dialog',{name:'Назначить ДЗ'});await compose.waitFor();
 assert.equal(await compose.getByRole('searchbox',{name:'Поиск получателя'}).count(),0);
 await chooseSelect(compose.getByRole('combobox',{name:'Получатель',exact:true}),'00000021-0000-4000-8000-000000000021');
 await action(compose,'Далее: задание').click();
 await compose.getByRole('combobox',{name:'Источник задания',exact:true}).waitFor();
 await page.setViewportSize({width:320,height:780});await overflow();
 await page.keyboard.press('Escape');await compose.waitFor({state:'hidden'});
 assert.ok(await launch.evaluate(e=>document.activeElement===e));
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(fixture.failures,[]);
 assert.equal(fixture.requests.filter(r=>r.path.startsWith('teacher/')&&r.method!=='GET').length,0);
 console.log('PASS: exact canonical authenticated Library route; tab/panel controls and keyboard without premature activation; live host; back/forward/reload; preserved filters; repeat sidebar; 320/390/768; upload Escape focus; homework tabs, single recipient picker, step navigation and Escape focus; real blank upload form preserves filters and closes with Escape; history does not replay it; zero domain writes.');
}finally{await browser.close();await fixture.close();}
