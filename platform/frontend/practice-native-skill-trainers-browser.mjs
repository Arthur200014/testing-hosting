import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const manifest=JSON.parse(await readFile(new URL('./react-cabinets-dist/react-cabinets.manifest.json',import.meta.url)));
const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'},category='Математика',prefix='aabbccdd-1111-2222-3333-44445555666';
const row=(i,title,nativeTrainerId)=>({...track,id:prefix+i,title,category,taskCount:0,nativeTrainerId});
const skills=[row(1,'Модуль в логарифмах','absolute-logs'),row(2,'Случайные величины: математическое ожидание, дисперсия и неравенство Чебышёва','probability-moments'),row(3,'Обычный навык',null)];
const taskId=prefix+4;
const json=(r,body)=>r.fulfill({contentType:'application/json',body:JSON.stringify(body)});
test('native skills: both role chunks are lazy, exact linked and gallery trainers, no practice writes', {timeout:300000},async()=>{
 const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  for(const role of ['teacher','student'])for(const width of [1440,390]){
   const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   try{
    await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
    const errors=[],writes=[],chunks=[],ownerChunks=[];
    await context.route('**/*',async r=>{
     const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
     if(/practice-trainer-.*\.mjs$/.test(u.pathname))chunks.push(u.pathname.split('/').pop());
     if(/practice-owner-.*\.mjs$/.test(u.pathname))ownerChunks.push(u.pathname.split('/').pop());
     if(r.request().method()!=='GET'&&/\/practice\//.test(u.pathname)){writes.push(u.pathname);return r.fulfill({status:403,body:'forbidden in fixture'});}
     if(u.pathname.endsWith('/practice/catalog'))return json(r,{tracks:[track],banks:[],topics:[],difficulties:[],variantCollections:[],skillCategories:[{...track,category,count:3}]});
     if(u.pathname.endsWith('/practice/tasks'))return json(r,{items:[],total:0,offset:0,limit:10});
     if(u.pathname.endsWith('/practice/skills'))return json(r,{items:skills,total:3,offset:0,limit:20});
     const skill=skills.find(s=>u.pathname.endsWith('/practice/skills/'+s.id));if(skill)return json(r,{...skill,theory:[{type:'text',text:'Исходная теория сохранена.'},{type:'math',latex:String.raw`\begin{array}{c|c}x&y\\\hline1&2\end{array}`}],tasks:[],practiceTasks:skill.nativeTrainerId?[{id:taskId,revision:1}]:[]});
     return r.continue();
    });
    const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
    if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
    if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
    const root=page.locator('[data-practice-role='+role+']');await root.getByRole('tab',{name:'Банк задач'}).click();await root.getByRole('tab',{name:'Навыки'}).waitFor();assert.deepEqual(chunks,[],'no trainer loaded merely visiting practice bank');
    await root.getByRole('tab',{name:'Навыки'}).click();const gallery=root.locator('[data-practice-trainers]');await gallery.waitFor();assert.equal(await gallery.getByRole('button').count(),10);assert.deepEqual(chunks,[manifest.roles[role].practiceTrainer]);
    for(const [index,s] of skills.entries()){
     // Exact listed cards are ordered by fixture response; no ambiguous gallery button.
     await root.getByRole('button',{name:'Открыть',exact:true}).nth(index).click();
     const detail=root.locator('[data-practice-view=skill]');await detail.getByText('Исходная теория сохранена.',{exact:true}).waitFor();await detail.locator('math mtable').waitFor();
     const launch=detail.getByRole('button',{name:'Начать тренажёр',exact:true});
     if(s.nativeTrainerId){
      await detail.getByText('Практика TAS по навыку',{exact:false}).waitFor();await launch.focus();await launch.press('Enter');
      const setup=detail.getByRole('region',{name:'Настройка: '+(index===0?'Модуль в логарифмах':'Случайные величины')});await setup.waitFor();
      const ref=setup.getByRole('button',{name:'Разбор метода',exact:true});await ref.click();await setup.getByText(index===0?'ОДЗ: модуль в аргументе':'Математическое ожидание: два значения',{exact:true}).waitFor();
      await setup.getByRole('button',{name:'Обучение',exact:true}).click();await setup.getByRole('button',{name:'Начать тренировку',exact:true}).click();
      const session=detail.locator('[data-trainer='+s.nativeTrainerId+']');await session.waitFor();assert.ok(await session.locator('math').count());
      if(index===1){const answer=session.getByRole('textbox',{name:'Ваш ответ'});await answer.fill('0');await session.getByRole('button',{name:'Проверить',exact:true}).click();await session.getByRole('status').first().waitFor();}else{await session.getByRole('button',{name:'Показать разбор',exact:true}).click();}
      await session.locator('strong').filter({hasText:/^Ответ:/}).waitFor();await session.getByRole('button',{name:'Следующее →',exact:true}).click();await session.getByText('Задание 2',{exact:false}).waitFor();
      await session.getByRole('button',{name:'← К навыку',exact:true}).click();await launch.waitFor();await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Начать тренажёр');await detail.getByText('Исходная теория сохранена.',{exact:true}).waitFor();
     }else assert.equal(await launch.count(),0);
     await detail.getByRole('button',{name:'← К навыкам',exact:true}).click();await gallery.waitFor();
    }
    await gallery.getByRole('button',{name:'Начать: Свойства логарифмов',exact:true}).click();await root.getByRole('region',{name:'Настройка: Свойства логарифмов'}).waitFor();await root.getByRole('button',{name:'← К тренажёрам',exact:true}).click();await gallery.waitFor();
    const metric=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));assert.ok(metric.scroll<=width+1&&metric.body<=width+1);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);assert.deepEqual(chunks,[manifest.roles[role].practiceTrainer]);assert.deepEqual(ownerChunks,[],'nonprimary owner and student must not request owner maintenance');assert.equal(await root.getByText('Привязка ФИПИ',{exact:true}).count(),0);
    console.log('PASS',role,width,'2 linked trainers, retained gallery 10, native array, keyboard/back/focus, no writes',metric);
   }finally{await context.close();}
  }
 }finally{await browser.close();await fixture.close();}
});
