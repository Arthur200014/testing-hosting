import {makePracticeAttemptFixture} from './practice-attempt-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const track={exam:'ЕГЭ',subject:'Биология'};
const make=(suffix,number,revision,answerSpec)=>({...track,id:'aabbccdd-1111-2222-3333-4444555566'+suffix,revision,number,sourceId:'synthetic-'+suffix,topic:'Таблицы',banks:[],statement:[{type:'text',text:'Синтетическое упражнение '+number}],answerKind:answerSpec?'ordered-table':'exact',choices:[],...(answerSpec?{answerSpec}:{})});
const fixed=make('69',20,4,{columns:2,maxRows:3,requiredRows:3}),variable=make('70',21,2,{columns:2,maxRows:4}),wide=make('71',22,1,{columns:8,maxRows:1,requiredRows:1}),scalar=make('72',23,2);
const tasks=[fixed,variable,wide,scalar],variantId='ccccdddd-1111-2222-3333-444455556699';
const variant={...track,id:variantId,title:'Табличная тренировка',taskCount:tasks.length,personal:false,minutes:null,bankId:null,year:null,difficulty:null,collectionId:null,collectionTitle:null};
const pins=tasks.map(({id,revision})=>({id,revision}));
const expected=[['Первый','1'],['Второй','2'],['Третий','3']];
const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const screenshots=process.env.TAS_TABLE_SCREENSHOTS;if(screenshots)await mkdir(screenshots,{recursive:true});
try{for(const role of ['teacher','student'])for(const width of [320,390,768,1440]){
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 const errors=[],checks=[],reveals=[],external=[];const savedAttempt=makePracticeAttemptFixture(pin=>tasks.find(t=>t.id===pin.id),(task,body,r)=>{checks.push({id:task.id,body,role:'student',authorized:!!r.request().headers().authorization});return task===fixed?JSON.stringify(body.rows)===JSON.stringify(expected):task===scalar?body.answer==='42':false;});
 const reply=(r,data)=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin){external.push(u.origin);return r.abort();}
  const path=u.pathname,task=tasks.find(t=>path.includes('/practice/tasks/'+t.id));if(await savedAttempt(r))return;
  if(path.endsWith('/practice/catalog'))return reply(r,{difficulties:[],variantCollections:[],skillCategories:[],tracks:[track],banks:[],topics:tasks.map(t=>({...track,number:t.number,topic:'Таблицы',subtopic:null,count:1}))});
  if(path.endsWith('/practice/tasks'))return reply(r,{items:tasks,total:tasks.length,offset:0,limit:10});
  if(path.endsWith('/practice/variants'))return reply(r,{items:[variant],total:1,offset:0,limit:20});
  if(path.endsWith('/practice/variants/'+variantId))return reply(r,{...variant,tasks:pins});
  if(task&&path.endsWith('/solution')){
   reveals.push({id:task.id,revision:u.searchParams.get('revision'),role:path.includes('/teacher/')?'teacher':'student',authorized:!!r.request().headers().authorization});
   return reply(r,{answer:task.answerKind==='ordered-table'?{kind:task.answerKind,spec:task.answerSpec,acceptedTables:[task===fixed?expected:[['A','B']]]}:{kind:'exact',accepted:['42']},solutions:[{title:'Разбор',blocks:[{type:'text',text:'Проверенное объяснение'}]}]});
  }
  if(task&&path.endsWith('/check')){
   const body=r.request().postDataJSON();checks.push({id:task.id,body,role:path.includes('/teacher/')?'teacher':'student',authorized:!!r.request().headers().authorization});
   const correct=task===fixed?JSON.stringify(body.rows)===JSON.stringify(expected):task===scalar?body.answer==='42':false;
   return reply(r,{kind:task.answerKind,correct});
  }
  if(task&&path.endsWith('/practice/tasks/'+task.id)){assert.equal(u.searchParams.get('revision'),String(task.revision));return reply(r,task);}
  if(r.request().method()==='POST'&&/\/practice\//.test(path))throw Error('Unexpected practice write '+path);
  return r.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
 if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
 if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
 const root=page.locator('[data-practice-role='+role+']');await root.waitFor();await root.getByRole('tab',{name:'Варианты',exact:true}).click();
 await root.getByRole('button',{name:'Открыть',exact:true}).click();await root.getByRole('button',{name:'Начать вариант',exact:true}).click();
 const input=(r,c)=>root.getByRole('textbox',{name:`Строка ${r}, столбец ${c}`,exact:true}),check=root.getByRole('button',{name:'Проверить',exact:true}),next=root.getByRole('button',{name:'Следующая →',exact:true}),prev=root.getByRole('button',{name:'← Предыдущая',exact:true});
 const number=root.locator('[data-practice-solve-number]');const waitSaved=()=>role==='student'?root.getByText('Сохранено',{exact:true}).waitFor():Promise.resolve();
 const add=root.getByRole('button',{name:'＋ Строка',exact:true});
 await input(1,1).waitFor();assert.equal(await number.textContent(),'№ 1');assert.equal(await root.locator('[data-practice-ordered-table] input').count(),6);
 assert.equal(await add.count(),0);assert.equal(await check.isDisabled(),true);assert.deepEqual(reveals,[]);
 await input(1,1).focus();await page.keyboard.press('Tab');assert.equal(await input(1,2).evaluate(el=>document.activeElement===el),true);
 assert.ok((await input(1,1).boundingBox()).height>=44);
 for(let i=0;i<3;i++)for(let j=0;j<2;j++){await input(i+1,j+1).fill(expected[i][j]);if(i===2&&j===0)assert.equal(await check.isDisabled(),true);}
 await waitSaved();assert.equal(await check.isEnabled(),true);
 if(screenshots&&(width===320||width===1440))await page.screenshot({path:screenshots+'/'+role+'-'+width+'-fixed.png'});
 await root.getByRole('button',{name:'Ответ',exact:true}).click();await root.getByRole('region',{name:'Таблица ответа',exact:true}).last().getByText('Третий', {exact:true}).waitFor();assert.equal(checks.length,0);
 assert.equal(reveals.length,1);assert.deepEqual(reveals[0],{id:fixed.id,revision:'4',role,authorized:true});
 await check.click();await root.getByText('Верно!',{exact:true}).waitFor();assert.deepEqual(checks[0],{id:fixed.id,body:{revision:4,rows:expected},role,authorized:true});
 await input(3,2).fill('4');assert.equal(await root.getByText('Верно!',{exact:true}).count(),0);
 await next.click();await number.filter({hasText:/^№ 2$/}).waitFor();await input(1,1).waitFor();assert.equal(await number.textContent(),'№ 2');assert.equal(await root.locator('[data-practice-ordered-table] input').count(),2);assert.equal(await add.isEnabled(),true);
 await input(1,1).fill('row1');await input(1,2).fill('10');await add.click();await input(2,1).waitFor();await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Строка 2, столбец 1');
 await waitSaved();assert.equal(await check.isEnabled(),true,'blank trailing row allowed');await input(2,1).fill('row2');assert.equal(await check.isDisabled(),true,'partial row prohibited');await input(2,2).fill('20');
 await add.click();await input(3,1).fill('row3');await input(3,2).fill('30');await input(2,1).fill('');await input(2,2).fill('');assert.equal(await check.isDisabled(),true,'interior blank row prohibited');
 await input(2,1).fill('row2');await input(2,2).fill('20');await root.getByRole('button',{name:'Удалить строку 3'}).click();await add.click();await waitSaved();assert.equal(await check.isEnabled(),true);
 await check.click();await root.getByText('Пока неверно. Можно попробовать ещё раз.',{exact:true}).waitFor();
 assert.deepEqual(checks[1],{id:variable.id,body:{revision:2,rows:[['row1','10'],['row2','20']]},role,authorized:true});
 await prev.click();await number.filter({hasText:/^№ 1$/}).waitFor();await input(3,2).waitFor();assert.equal(await number.textContent(),'№ 1');assert.equal(await input(3,2).inputValue(),'4');assert.equal(await root.getByText('Верно!',{exact:true}).count(),0);
 await next.click();await number.filter({hasText:/^№ 2$/}).waitFor();await input(3,1).waitFor();assert.equal(await number.textContent(),'№ 2');assert.equal(await input(2,2).inputValue(),'20');await root.getByText('Пока неверно. Можно попробовать ещё раз.',{exact:true}).waitFor();
 await next.click();await number.filter({hasText:/^№ 3$/}).waitFor();await input(1,8).waitFor();assert.equal(await number.textContent(),'№ 3');const region=root.getByRole('region',{name:'Таблица ответа',exact:true});
 const metrics=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 assert.ok(metrics.scroll<=width+1&&metrics.body<=width+1,JSON.stringify(metrics));
 const local=await region.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));if(width<=390)assert.ok(local.scroll>local.width);
 if(screenshots&&(width===320||width===1440))await page.screenshot({path:screenshots+'/'+role+'-'+width+'.png'});
 await next.click();const scalarInput=root.getByRole('textbox',{name:'Ваш ответ',exact:true});await scalarInput.waitFor();assert.equal(await number.textContent(),'№ 4');await scalarInput.fill('42');await check.click();await root.getByText('Верно!',{exact:true}).waitFor();assert.deepEqual(checks[2],{id:scalar.id,body:{revision:2,answer:'42'},role,authorized:true});
 await root.getByRole('button',{name:'← Назад',exact:true}).click();await root.getByRole('tab',{name:'Банк задач',exact:true}).click();const bankCard=root.locator('[data-practice-task='+fixed.id+']');await bankCard.waitFor();await bankCard.getByRole('button',{name:'Решать',exact:true}).click();await input(1,1).waitFor();assert.equal(await number.textContent(),'№ 20');
 assert.equal(reveals.length,1,'no implicit reveal');assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS',role,width,JSON.stringify(metrics),JSON.stringify(local),'fixed/variable, exact pins, explicit reveal, keyboard, 44px, draft, incorrect, scalar unchanged');
 await context.close();
}}finally{await browser.close();await fixture.close();}
