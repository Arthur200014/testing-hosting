import {chooseSelect,selectValue} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,programId,teacherPassword} from './react-integration-fixture.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture();
const title='QA: новый шаблон из библиотеки',prompt='Вымышленное условие задачи.',id='00000960-0000-4000-8000-000000000960';
let browser,context,saved=null;
const createBodies=[],unexpected=[];
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 context=await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==fixture.origin){
   if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpected.push(u.hostname);
   return route.abort('blockedbyclient');
  }
  const path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  const bearer=req.headers().authorization;
  if(path==='teacher/homework/native/tasks'&&req.method()==='POST'){
   assert.equal(bearer,'Bearer synthetic-qa-north','template save must stay inside the admitted teacher fixture');
   const body=req.postDataJSON();
   assert.deepEqual(Object.keys(body).sort(),['programId','prompt','requestId','title']);
   assert.match(body.requestId,/^[0-9a-f-]{36}$/i);
   assert.deepEqual({programId:body.programId,title:body.title,prompt:body.prompt},{programId,title,prompt});
   assert.equal(saved,null,'must not create a second template');
   createBodies.push(body);saved={id,programId,title,prompt,createdAt:new Date().toISOString()};
   return route.fulfill({status:201,json:saved});
  }
  if(path==='teacher/homework/native/tasks'&&req.method()==='GET'&&saved&&bearer==='Bearer synthetic-qa-north'){
   const response=await route.fetch();
   assert.equal(response.status(),200);
   return route.fulfill({response,json:[...await response.json(),saved]});
  }
  if(path==='teacher/me'&&bearer==='Bearer synthetic-qa-south'||
     path==='teacher-sessions'&&req.method()==='POST'&&req.postDataJSON()?.email==='south@example.invalid'){
   const response=await route.fetch();
   if(response.status()!==200)return route.fulfill({response});
   return route.fulfill({response,json:{...await response.json(),restrictedPilot:true}});
  }
  return route.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',error=>errors.push(String(error)));
 const ready=page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]');
 const go=async name=>{
  await page.locator('[data-cabinet-nav="'+name+'"]').click();
  await ready.and(page.locator('[data-cabinet-route="'+name+'"]')).waitFor();
 };
 const sign=async side=>{
  await page.getByLabel('Почта преподавателя',{exact:true}).fill(side+'@example.invalid');
  await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  if(side==='north'){
   await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}), 'north');
   await page.getByRole('button',{name:'Войти',exact:true}).click();
  }
  await ready.waitFor();
 };
 await page.goto(fixture.url+'teacher.html');
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await sign('north');
 const lib=page.locator('[data-tas-react-library]');
 const button=lib.getByRole('button',{name:'Создать шаблон',exact:true});
 const form=page.getByRole('dialog',{name:'Создать шаблон',exact:true});
 const writeRequests=()=>fixture.requests.filter(r=>r.path.startsWith('teacher/homework/')&&r.method==='POST');
 const open=async()=>{
  if(await ready.getAttribute('data-cabinet-route')!=='library')await go('library');
  await button.click();
  await ready.and(page.locator('[data-cabinet-route="library"]')).waitFor();
  await form.waitFor();
  await form.getByText('Шаблон появится в списке. Ученикам ничего не отправится.',{exact:true}).waitFor();
  assert.equal(await form.getByRole('combobox',{name:'Получатель',exact:true}).count(),0);
 };
 await go('library');await lib.getByRole('button',{name:'Шаблоны ДЗ',exact:true}).click();
 await lib.getByRole('searchbox',{name:'Поиск',exact:true}).fill('Fixture');
 await lib.getByRole('button',{name:/Fixture Library Template/}).click();
 await lib.getByRole('heading',{name:'Fixture Library Template',exact:true}).waitFor();
 await page.waitForTimeout(100);const address=page.url();
 await open();assert.equal(createBodies.length,0);
 await form.getByLabel('Название',{exact:true}).fill('Несохранённый синтетический черновик');
 page.once('dialog',d=>d.dismiss());await form.getByRole('button',{name:'Закрыть',exact:true}).click();
 assert.equal(await form.getByLabel('Название',{exact:true}).inputValue(),'Несохранённый синтетический черновик');
 page.once('dialog',d=>d.accept());await form.getByRole('button',{name:'Закрыть',exact:true}).click();await form.waitFor({state:'hidden'});
 assert.equal(createBodies.length,0);assert.deepEqual(writeRequests(),[]);
 assert.equal(page.url(),address);assert.equal(await lib.getByRole('searchbox',{name:'Поиск',exact:true}).inputValue(),'Fixture');
 await lib.getByRole('heading',{name:'Fixture Library Template',exact:true}).waitFor();
 await open();
 assert.equal(await form.getByLabel('Название',{exact:true}).inputValue(),'');
 await chooseSelect(form.getByRole('combobox',{name:'Программа',exact:true}), programId);
 await form.getByLabel('Название',{exact:true}).fill(title);
 await form.getByLabel('Условие задания',{exact:true}).fill(prompt);
 assert.equal(createBodies.length,0);
 await form.getByRole('button',{name:'Создать шаблон',exact:true}).click();await form.waitFor({state:'hidden'});
 assert.equal(page.url(),address);assert.equal(await lib.getByRole('searchbox',{name:'Поиск',exact:true}).inputValue(),'Fixture');
 await page.getByText('Шаблон создан.',{exact:true}).waitFor();
 await lib.getByRole('searchbox',{name:'Поиск',exact:true}).fill('');
 assert.equal(createBodies.length,1);assert.deepEqual(writeRequests(),[]);
 await go('library');await lib.getByRole('button',{name:'Шаблоны ДЗ',exact:true}).click();
 await lib.getByRole('button',{name:new RegExp(title)}).waitFor();
 await lib.getByRole('searchbox',{name:'Поиск',exact:true}).fill('Несуществующий QA материал');
 await lib.getByRole('heading',{name:'Материалов не найдено'}).waitFor();
 await lib.getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
 assert.equal(await lib.getByRole('searchbox',{name:'Поиск',exact:true}).inputValue(),'');
 await go('invoices');await page.getByRole('button',{name:'Создать первый счёт',exact:true}).click();
 const invoice=page.getByRole('dialog',{name:'Новый счёт',exact:true});
 const due=invoice.getByLabel('Оплатить до',{exact:true});
 await due.fill('2026-12-29');assert.equal(await due.inputValue(),'2026-12-29');await invoice.getByText('29.12.2026',{exact:true}).waitFor();
 page.once('dialog',d=>d.accept());await invoice.getByRole('button',{name:'Отмена',exact:true}).click();
 await page.getByRole('button',{name:'Выйти',exact:true}).click();
 await sign('south');await go('library');
 await lib.getByRole('heading',{name:'Каталог материалов',exact:true}).waitFor();
 assert.equal(await button.count(),0,'existing limited-cabinet template eligibility must remain unchanged');
 assert.equal(createBodies.length,1);assert.deepEqual(writeRequests(),[]);
 assert.deepEqual(fixture.failures,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 console.log('PASS overlay Library keeps URL, filters, selected material, discarded draft requires confirmation, exactly one template created, no assignment; empty filter action, invoice date ISO/readout, restricted visibility.');
}finally{
 await context?.close();await browser?.close();await fixture.close();
}
