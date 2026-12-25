import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherRows,teacherPassword} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
const errors=[],dialogs=[];const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});p.setDefaultTimeout(7500);
async function nav(id){const row=p.locator('[data-cabinet-nav="'+id+'"]');if(!await row.isVisible())await p.getByRole('button',{name:'Открыть меню',exact:true}).click();await row.click();await p.locator('[data-cabinet-route="'+id+'"]').waitFor();}
const writes=()=>fixture.requests.filter(r=>r.method!=='GET').length;
try{
 await p.goto(fixture.url+'teacher.html');await p.getByRole('button',{name:'Повторить',exact:true}).click();await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await p.getByRole('button',{name:'Войти',exact:true}).click();await chooseSelect(p.getByRole('combobox',{name:'Выберите кабинет'}),'north');await p.getByRole('button',{name:'Войти',exact:true}).click();await p.locator('[data-cabinet-role=teacher]').waitFor();await nav('library');
 const before=writes();
 for(const width of [1440,390]){
  await p.setViewportSize({width,height:844});const search=p.getByRole('searchbox',{name:'Поиск',exact:true});await search.fill('Фильтр не потеряется');
  await p.getByRole('button',{name:'Загрузить файл',exact:true}).click();const upload=p.getByRole('dialog',{name:'Загрузить файл'});await upload.getByLabel('Файл',{exact:true}).waitFor();await upload.getByRole('button',{name:'Отмена',exact:true}).click();await upload.waitFor({state:'hidden'});
  const addLink=p.getByRole('button',{name:'Добавить ссылку',exact:true});
  if(!(await addLink.isVisible()))await p.getByRole('button',{name:'Добавить',exact:true}).click();
  await addLink.click();const picker=p.getByRole('dialog',{name:'Добавить ссылку'});assert(await picker.getByRole('button',{name:'Открыть материалы класса'}).isDisabled());await chooseSelect(picker.getByRole('combobox',{name:'Класс'}),'individual:'+teacherRows.north.classId);await picker.getByRole('button',{name:'Открыть материалы класса'}).click();await p.locator('[data-cabinet-route=overview]').waitFor();
  await p.getByRole('heading',{name:'Материалы класса'}).waitFor();await p.getByRole('button',{name:'Добавить ссылку',exact:true}).click();const existing=p.getByRole('dialog',{name:'Добавить ссылку'});await existing.getByLabel('Название',{exact:true}).fill('Синтетическая ссылка');await existing.getByLabel('HTTPS-ссылка',{exact:true}).fill('https://example.invalid/material');
  assert(await existing.getByRole('button',{name:'Прикрепить',exact:true}).isEnabled());
  await existing.getByRole('button',{name:'Отмена',exact:true}).click();await existing.waitFor({state:'hidden'});assert.equal(writes(),before);
  if(width===1440)await p.goBack();else await p.getByRole('button',{name:'Назад в библиотеку',exact:true}).click();
  await p.locator('[data-cabinet-route=library]').waitFor();assert.equal(await p.getByRole('searchbox',{name:'Поиск',exact:true}).inputValue(),'Фильтр не потеряется');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 await nav('subscriptions');await p.locator('main').getByRole('button',{name:'Настроить абонемент',exact:true}).click();
 const sub=p.getByRole('dialog',{name:'Настроить абонемент'});await sub.getByLabel('Базовое число занятий').waitFor();assert.match(await sub.getByLabel('Базовое число занятий').getAttribute('aria-describedby'),/tas-sub-base-help/);assert(await sub.getByText('Остаток занятий автоматически не рассчитывается.',{exact:false}).isVisible());await sub.getByRole('button',{name:'Отмена'}).click();await sub.waitFor({state:'hidden'});
 await nav('workspaceAccess');await p.getByRole('button',{name:'Создать приглашение',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Создать код',exact:true}).count(),0);
 assert.equal(writes(),before);assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);console.log('PASS canonical library upload + scoped class link picker→real Materials→existing HTTPS form, cancel/no writes, Back retains search, 390/1440; subscription optional source count; invitation copy only');
}finally{await ctx.close();await browser.close();await fixture.close();}
